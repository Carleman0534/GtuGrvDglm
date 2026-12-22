/**
 * 📦 GEÇMİŞ SINAVLARI ARŞİVLEME
 *
 * Yönetici geçmiş sınavların tamamını bilgisayarına indirir (JSON + Excel'de açılan CSV), sonra sistemden kaldırır.
 * Kaldırılan sınavların yalnızca puan hesabına yeten özeti DB.sinavArsivi'nde kalır (bkz. logic.js puanSinavlari),
 * bu yüzden puan tablosu değişmez. Kaldırmadan önce ve sonra puanlar karşılaştırılır; fark çıkarsa işlem geri alınır.
 */
(function () {
    'use strict';

    const BEKLEME_GUN = 14;   // süresi onaylanmamış sınav bu kadar gün listede tutulur (gözetmen süresini girebilsin)
    const dizi = x => (Array.isArray(x) ? x.filter(Boolean) : []);
    const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    const iki = n => String(n).padStart(2, '0');
    const gunStr = d => `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
    const tarih = x => String(x || '').split('-').reverse().join('.');
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };
    const pidler = e => (e.proctorIds || (e.proctorId ? [e.proctorId] : []));

    let _sinir = null;        // seçilen tarih: bundan önceki sınavlar arşivlenir
    let _indirilen = null;    // indirilen sınavların o andaki hali: kaldırırken değişiklik olmuşsa yeniden indirilir

    /** İçinde bulunulan dönemin başladığı ayın ilk günü (güz: 1 Eylül, bahar: 1 Şubat): bu dönem sistemde kalır */
    function varsayilanSinir(now) {
        return donemTarihAraligi(gunStr(now || new Date())).bas.slice(0, 8) + '01';
    }

    /** Sınır tarihinden önceki sınavlar (bugün ve sonrası asla seçilmez); son günlerde yapılıp süresi onaylanmamış olanlar "bekleyen"e ayrılır */
    function gecmisSinavlar(now, sinirTarihi) {
        const simdi = now || new Date();
        const secilen = sinirTarihi || _sinir || varsayilanSinir(simdi);
        const kesim = secilen < gunStr(simdi) ? secilen : gunStr(simdi);
        const sinir = gunStr(new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate() - BEKLEME_GUN));
        const r = { arsivlenecek: [], bekleyen: [] };
        dizi(DB.exams).forEach(e => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || e.date >= kesim) return;
            const onayBekliyor = e.date >= sinir && !e.durationConfirmed && pidler(e).some(p => !getProctorDurationRecord(e, p));
            r[onayBekliyor ? 'bekleyen' : 'arsivlenecek'].push(e);
        });
        const sira = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);
        r.arsivlenecek.sort(sira);
        r.bekleyen.sort(sira);
        return r;
    }

    const puanlar = () => dizi(DB.staff).map(s => [String(s.id), s.name, s.totalScore || 0, s.taskCount || 0, s.nonExamScore || 0, s.nonExamTaskCount || 0]);

    function jsonIcerik(l) {
        return JSON.stringify({
            aciklama: 'Sistemden kaldırılan geçmiş sınavların eksiksiz kopyası.',
            olusturma: new Date().toISOString(), sinavSayisi: l.length,
            puanlar: puanlar().map(p => ({ id: p[0], ad: p[1], puan: p[2], gorev: p[3], sinavDisiPuan: p[4], sinavDisiGorev: p[5] })),
            sinavlar: l
        }, null, 1);
    }

    function csvIcerik(l) {
        // = + - @ ile başlayan metni Excel formül sanmasın
        const m = x => '"' + String(x == null ? '' : x).replace(/^([=+\-@])(?=.)/, "'$1").replace(/"/g, '""') + '"';
        const s = x => String(Math.round((Number(x) || 0) * 100) / 100).replace('.', ',');
        const ad = p => { const k = DB.staff.find(z => String(z.id) === String(p)); return k ? k.name : `Silinmiş personel (${p})`; };
        const satir = [['Tarih', 'Saat', 'Sınav / Görev', 'Tür', 'Dersi Veren', 'Derslik', 'Süre (dk)', 'Gözetmen', 'Gözetmen Süresi (dk)', 'Gözetmen Puanı', 'Sınav Dışı Görev'].map(m).join(';')];
        l.forEach(e => {
            const p = pidler(e);
            const ortak = [m(tarih(e.date)), m(e.time), m(e.name), m(e.type), m(e.lecturer), m(e.location), s(e.duration)];
            const son = m(e.isNonExam ? 'Evet' : 'Hayır');
            if (!p.length) satir.push(ortak.concat(m('Atanmadı'), m(''), m(''), son).join(';'));
            p.forEach(x => satir.push(ortak.concat(m(ad(x)), s(getProctorExamDuration(e, x)), s(getProctorExamScore(e, x)), son).join(';')));
        });
        return '\ufeff' + satir.join('\r\n');
    }

    function dosyaIndir(ad, icerik, tur) {
        const url = URL.createObjectURL(new Blob([icerik], { type: tur }));
        const a = document.createElement('a');
        a.href = url;
        a.download = ad;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    /** Sınavları özetleyip listeden çıkarır. Puanlardan biri bile değişirse hiçbir şey yapmaz. */
    function kaldir(liste) {
        if (!yonetici()) return { tamam: false, neden: 'Bu işlem yalnızca yöneticiye açık.' };
        const idler = new Set(liste.map(e => String(e.id)));
        const guncel = dizi(DB.exams).filter(e => idler.has(String(e.id)));
        const eski = new Map(liste.map(e => [String(e.id), JSON.stringify(e)]));
        if (guncel.length !== idler.size || guncel.some(e => JSON.stringify(e) !== eski.get(String(e.id)))) {
            return { tamam: false, degisti: true, neden: 'İndirdikten sonra bu sınavlarda değişiklik oldu. Dosyaları yeniden indirin.' };
        }
        recalculateAllScores();
        const once = JSON.stringify(puanlar());
        const yedek = { exams: DB.exams, sinavArsivi: DB.sinavArsivi };
        if (typeof takeSnapshot === 'function') takeSnapshot('Geçmiş sınavları arşivleme');
        DB.sinavArsivi = dizi(DB.sinavArsivi).filter(a => !idler.has(String(a.id))).concat(guncel.map(arsivOzeti));
        DB.exams = DB.exams.filter(e => !e || !idler.has(String(e.id)));
        recalculateAllScores();
        if (JSON.stringify(puanlar()) !== once) {
            DB.exams = yedek.exams;
            if (yedek.sinavArsivi === undefined) delete DB.sinavArsivi; else DB.sinavArsivi = yedek.sinavArsivi;
            recalculateAllScores();
            return { tamam: false, neden: 'Puanlar aynı kalmayacağı için işlem yapılmadı; sınavlar yerinde duruyor.' };
        }
        window._hasLocalEdits = true;
        DB.lastUpdated = new Date().toISOString();
        if (typeof logAction === 'function') logAction('admin', 'Geçmiş Sınavları Arşivleme', `${guncel.length} geçmiş sınav bilgisayara indirilip sistemden kaldırıldı; puanlar değişmedi.`);
        saveToLocalStorage();
        return { tamam: true, adet: guncel.length };
    }

    // ---------- Pencere ----------
    function govde() {
        const g = gecmisSinavlar();
        const l = g.arsivlenecek;
        const kalan = dizi(DB.exams).length - l.length;
        const tarihSec = `<label class="arsiv-tarih">Bu tarihten önceki sınavlar: <input type="date" id="arsiv-sinir" value="${esc(_sinir || varsayilanSinir())}" max="${gunStr(new Date())}"></label>`;
        const bekleyen = g.bekleyen.length ? `<p class="arsiv-not">Süresi henüz onaylanmamış ${g.bekleyen.length} sınav şimdilik listede kalır: ${g.bekleyen.map(e => `${esc(e.name)} (${esc(tarih(e.date))})`).join(', ')}.</p>` : '';
        if (!l.length) return `${tarihSec}<p class="cop-bos">Arşivlenecek geçmiş sınav yok.</p>${bekleyen}`;
        const kb = Math.round((JSON.stringify(l).length - JSON.stringify(l.map(arsivOzeti)).length) / 1024);
        return `${tarihSec}<p><strong>${l.length} geçmiş sınav</strong> (${esc(tarih(l[0].date))} – ${esc(tarih(l[l.length - 1].date))}) sistemden kaldırılacak; yaklaşık ${kb} KB yer açılır. ${kalan} sınav sistemde kalır, puan tablosu değişmez.</p>
            ${bekleyen}
            <ol class="arsiv-adim">
                <li><button type="button" class="btn-primary" data-arsiv="indir">⬇️ Dosyaları indir</button><small>JSON eksiksiz yedektir, CSV Excel'de açılır.</small></li>
                <li><label><input type="checkbox" id="arsiv-onay" ${_indirilen ? '' : 'disabled'}> İki dosyanın da bilgisayarıma indiğini kontrol ettim</label></li>
                <li><button type="button" class="btn-secondary" id="arsiv-kaldir" data-arsiv="kaldir" disabled>📦 Sistemden kaldır</button><small>Derslik ve öğretim üyesi gibi ayrıntılar yalnızca indirdiğiniz dosyada kalır.</small></li>
            </ol>`;
    }

    async function tikla(ev) {
        const m = document.getElementById('modal-sinav-arsivi');
        if (ev.target === m || ev.target.closest('.close-modal')) { m.classList.add('hidden'); return; }
        const b = ev.target.closest('[data-arsiv]');
        if (!b) return;
        const bildir = (t, tur) => { if (typeof showToast === 'function') showToast(t, tur); };
        if (b.dataset.arsiv === 'indir') {
            const l = gecmisSinavlar().arsivlenecek;
            const ad = `Gecmis_Sinavlar_Arsivi_${gunStr(new Date())}`;
            dosyaIndir(ad + '.json', jsonIcerik(l), 'application/json');
            setTimeout(() => dosyaIndir(ad + '.csv', csvIcerik(l), 'text/csv;charset=utf-8'), 600);
            _indirilen = JSON.parse(JSON.stringify(l));
            document.getElementById('arsiv-onay').disabled = false;
            return;
        }
        if (!_indirilen || !document.getElementById('arsiv-onay').checked) return;
        b.disabled = true;
        const r = kaldir(_indirilen);
        _indirilen = null;
        if (r.tamam) {
            ['renderExams', 'renderSchedule', 'renderDashboard'].forEach(f => { try { if (typeof window[f] === 'function') window[f](); } catch (e) {} });
            bildir(`📦 ${r.adet} geçmiş sınav sistemden kaldırıldı; puanlar aynı.`, 'success');
            try { await window.saveToBackend(); } catch (e) { console.error('Arşivleme kaydı:', e); }
        } else bildir('⚠️ ' + r.neden, 'error');
        document.getElementById('arsiv-govde').innerHTML = govde();
    }

    window.openSinavArsivi = function () {
        if (!yonetici()) return;
        let m = document.getElementById('modal-sinav-arsivi');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-sinav-arsivi';
            m.className = 'modal hidden';
            m.innerHTML = '<div class="modal-content cop-pencere"><div class="modal-header"><h3>📦 Geçmiş Sınavları Arşivle</h3><button type="button" class="close-modal" aria-label="Kapat">&times;</button></div><div id="arsiv-govde"></div></div>';
            document.body.appendChild(m);
            m.addEventListener('click', tikla);
            m.addEventListener('change', ev => {
                if (ev.target.id === 'arsiv-sinir' && ev.target.value) {
                    _sinir = ev.target.value;
                    _indirilen = null;   // liste değişti: dosyalar yeniden indirilmeli
                    document.getElementById('arsiv-govde').innerHTML = govde();
                }
                if (ev.target.id === 'arsiv-onay') document.getElementById('arsiv-kaldir').disabled = !ev.target.checked;
            });
        }
        _sinir = null;
        _indirilen = null;
        document.getElementById('arsiv-govde').innerHTML = govde();
        m.classList.remove('hidden');
    };

    window.SinavArsivi = { gecmisSinavlar, varsayilanSinir, kaldir, jsonIcerik, csvIcerik, govde };
})();
