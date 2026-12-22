/**
 * 🧯 SİLME KORUMASI + ÇÖP KUTUSU  (veri_koruma.js'den ÖNCE yüklenir)
 *
 * Sunucuya yazılmadan hemen önce, sunucudaki veriyle yazılacak veri karşılaştırılır. Kullanıcının
 * bilerek silmediği (izni kaydedilmemiş) bir sınav, personel, kısıt ya da geçmiş kaydı eksiliyorsa
 * o kayıt geri konur; kaydın geri kalanı normal biçimde yapılır.
 * Bilerek silinen sınavlar 30 gün çöp kutusunda (DB.silinenSinavlar) durur.
 *
 * Yeni bir silme özelliği yazılırsa silmeden önce SilmeKoruma.sinavSilindi(...) gibi bir çağrıyla izin
 * bildirilmelidir; bildirilmezse silinen kayıt geri gelir (veri kaybetmektense güvenli taraf budur).
 */
(function () {
    'use strict';

    const IZIN_KEY = 'gozetmenlik_silme_izni_v1';
    const SAKLAMA_MS = 30 * 24 * 60 * 60 * 1000;
    const GUNLUK_SINIRI = 500;

    const bos = () => ({ sinav: {}, personel: {}, kisit: {}, gunluk: 0, hepsi: 0 });
    let izin = bos();
    try { izin = Object.assign(bos(), JSON.parse(localStorage.getItem(IZIN_KEY) || '{}')); } catch (e) {}

    // Günler önce verilmiş ve kullanılmamış izin, sonraki bir kaybı gizlemesin
    const TAZE_MS = 24 * 60 * 60 * 1000;
    ['sinav', 'personel', 'kisit'].forEach(k => {
        izin[k] = Object.fromEntries(Object.entries(izin[k] || {}).filter(([, t]) => Date.now() - t < TAZE_MS));
    });
    ['gunluk', 'hepsi'].forEach(k => { if (!(Date.now() - izin[k] < TAZE_MS)) izin[k] = 0; });

    const kopya = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
    const dizi = x => (Array.isArray(x) ? x.filter(Boolean) : []);
    const bosMu = () => !izin.hepsi && !izin.gunluk && !['sinav', 'personel', 'kisit'].some(k => Object.keys(izin[k]).length);

    function izinYaz() {
        try {
            if (bosMu()) localStorage.removeItem(IZIN_KEY);
            else localStorage.setItem(IZIN_KEY, JSON.stringify(izin));
        } catch (e) { /* depo dolu: izin bu oturumda bellekte kalır */ }
    }

    /** Kısıtın kimliği yalnızca gün / tarih / saat alanlarıdır (dönem damgası ve neden sonradan eklenebilir) */
    function kisitImza(c) {
        const v = x => (x === undefined || x === null ? '' : String(x));
        return [v(c.day), v(c.date), v(c.startDate), v(c.endDate), v(c.start), v(c.end), c.allDay ? 1 : ''].join('|');
    }
    const gecmisImza = k => [k.t, k.ad, k.islem].join('|');
    const gunlukImza = k => [k.id, k.timestamp, k.action, k.details].join('|');

    // ---------- İzinler ----------
    function sinavSilindi(idler) { [].concat(idler).forEach(id => { izin.sinav[String(id)] = Date.now(); }); izinYaz(); }
    function personelSilindi(id) { izin.personel[String(id)] = Date.now(); izinYaz(); }
    function kisitSilindi(ad, cikarilan) {
        dizi(cikarilan).forEach(c => { izin.kisit[ad + '¦' + kisitImza(c)] = Date.now(); });
        izinYaz();
    }
    function gunlukSilindi() { izin.gunluk = Date.now(); izinYaz(); }
    /** Yedeğe dönme / geri alma: verinin tamamı bilerek değiştirildi */
    function hepsiDegisti() { izin.hepsi = Date.now(); izinYaz(); }

    /** Kayıt sunucuya ulaştı: kayda giren izinler düşer, kayıt sürerken verilenler kalır */
    function izinleriTemizle(gorulen) {
        if (!gorulen) return;
        ['sinav', 'personel', 'kisit'].forEach(k => Object.keys(gorulen[k]).forEach(id => {
            if (izin[k][id] === gorulen[k][id]) delete izin[k][id];
        }));
        if (izin.gunluk === gorulen.gunluk) izin.gunluk = 0;
        if (izin.hepsi === gorulen.hepsi) izin.hepsi = 0;
        izinYaz();
    }

    // ---------- Karşılaştırma ----------
    /**
     * yeni nesnesini yerinde düzeltir.
     * @returns {{sinav:string[], personel:string[], kisit:string[], gecmis:number, gunluk:number, toplam:number}} geri konanlar
     */
    function uygula(uzak, yeni, base, secenek) {
        const s = secenek || {};
        const now = s.now || Date.now();
        const r = { sinav: [], personel: [], kisit: [], gecmis: 0, gunluk: 0, toplam: 0 };
        if (!uzak || !yeni) return r;

        // Sınavlar: izinliyse çöp kutusuna, değilse yerine
        const kalan = new Set(dizi(yeni.exams).map(e => String(e.id)));
        const cope = [];
        // Arşivlenen sınav silinmiş sayılmaz: puan özeti yeni.sinavArsivi'nde durur, ayrıntısı indirilen dosyadadır
        const arsivde = new Set(dizi(yeni.sinavArsivi).map(a => String(a.id)));
        dizi(uzak.exams).forEach(e => {
            const id = String(e.id);
            if (kalan.has(id) || arsivde.has(id)) return;
            if (izin.hepsi || izin.sinav[id]) { cope.push({ id: e.id, t: new Date(now).toISOString(), kim: s.kim || '', veri: kopya(e) }); return; }
            if (!Array.isArray(yeni.exams)) yeni.exams = [];
            yeni.exams.push(kopya(e));
            kalan.add(id);
            r.sinav.push(`${e.name || 'Sınav'} (${String(e.date || '').split('-').reverse().join('.')})`);
        });
        const eskiCop = new Map();
        dizi(uzak.silinenSinavlar).concat(dizi(yeni.silinenSinavlar)).concat(cope).forEach(c => eskiCop.set(String(c.id), c));
        const cop = [...eskiCop.values()].filter(c => !kalan.has(String(c.id)) && now - Date.parse(c.t) < SAKLAMA_MS);
        if (cop.length) yeni.silinenSinavlar = kopya(cop); else delete yeni.silinenSinavlar;

        if (!izin.hepsi) {
            const personel = new Set(dizi(yeni.staff).map(p => String(p.id)));
            dizi(uzak.staff).forEach(p => {
                if (personel.has(String(p.id)) || izin.personel[String(p.id)]) return;
                yeni.staff.push(kopya(p));
                r.personel.push(p.name);
            });

            const gectiMi = c => (typeof kisitSuresiGectiMi === 'function' ? kisitSuresiGectiMi(c, new Date(now)) : false);
            Object.entries(uzak.constraints || {}).forEach(([ad, liste]) => {
                const varOlan = new Set(dizi((yeni.constraints || {})[ad]).map(kisitImza));
                const eksik = dizi(liste).filter(c => !varOlan.has(kisitImza(c)) && !gectiMi(c) && !izin.kisit[ad + '¦' + kisitImza(c)]);
                if (!eksik.length) return;
                if (!yeni.constraints) yeni.constraints = {};
                yeni.constraints[ad] = dizi(yeni.constraints[ad]).concat(kopya(eksik));
                r.kisit.push(`${ad} (${eksik.length})`);
            });
        }

        // Kısıt geçmişi yalnızca büyür: iki kişi aynı anda kaydederse ikisinin kaydı da kalır
        const gecmis = new Set(dizi(yeni.kisitGecmisi).map(gecmisImza));
        const eksikGecmis = dizi(uzak.kisitGecmisi).filter(k => !gecmis.has(gecmisImza(k)));
        if (eksikGecmis.length) {
            yeni.kisitGecmisi = dizi(yeni.kisitGecmisi).concat(kopya(eksikGecmis)).sort((a, b) => String(a.t).localeCompare(String(b.t)));
            r.gecmis = eksikGecmis.length;
        }

        // İşlem geçmişi: yalnızca "Geçmişi Temizle" boşaltabilir; en eski kayıtlar sınırda düşer
        if (!izin.gunluk) {
            const gunluk = new Set(dizi(yeni.auditLogs).map(gunlukImza));
            const eksik = dizi(uzak.auditLogs).filter(k => !gunluk.has(gunlukImza(k)));
            if (eksik.length) {
                const sinir = Math.max(GUNLUK_SINIRI, dizi(yeni.auditLogs).length);
                const once = dizi(yeni.auditLogs).length;
                yeni.auditLogs = dizi(yeni.auditLogs).concat(kopya(eksik)).sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0)).slice(0, sinir);
                r.gunluk = Math.max(0, yeni.auditLogs.length - once);
            }
        }

        r.toplam = r.sinav.length + r.personel.length + r.kisit.length;
        return r;
    }

    // ---------- Çöp kutusu ----------
    const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    const tarih = x => String(x || '').split('-').reverse().join('.');
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };

    function copListesi() {
        return dizi(DB.silinenSinavlar).filter(c => c.veri && Date.now() - Date.parse(c.t) < SAKLAMA_MS)
            .sort((a, b) => String(b.t).localeCompare(String(a.t)));
    }

    /** Sınavı çöp kutusundan aynı kimlikle geri koyar */
    function geriYukle(id) {
        if (!yonetici()) return false;
        const c = dizi(DB.silinenSinavlar).find(x => String(x.id) === String(id));
        if (!c || !c.veri || dizi(DB.exams).some(e => String(e.id) === String(id))) return false;
        const ex = kopya(c.veri);
        // Bu arada silinmiş personel görevli olarak geri gelmesin
        const gecerli = dizi(ex.proctorIds || (ex.proctorId ? [ex.proctorId] : [])).filter(p => DB.staff.some(s => String(s.id) === String(p)));
        ex.proctorIds = gecerli;
        ex.proctorId = gecerli.length ? gecerli[0] : null;
        ex.proctorName = gecerli.length ? gecerli.map(p => DB.staff.find(s => String(s.id) === String(p)).name).join(', ') : 'Atanmadı';
        DB.exams.push(ex);
        DB.silinenSinavlar = dizi(DB.silinenSinavlar).filter(x => String(x.id) !== String(id));
        delete izin.sinav[String(id)];
        izinYaz();
        if (typeof recalculateAllScores === 'function') recalculateAllScores();
        window._hasLocalEdits = true;
        DB.lastUpdated = new Date().toISOString();
        saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Sınav Geri Yükleme', `${ex.name} (${tarih(ex.date)}) çöp kutusundan geri yüklendi.`);
        return true;
    }

    function govde() {
        const l = copListesi();
        if (!l.length) return '<p class="cop-bos">Çöp kutusu boş. Silinen sınavlar burada 30 gün saklanır.</p>';
        const ad = p => { const s = DB.staff.find(x => String(x.id) === String(p)); return s ? s.name : 'silinmiş personel'; };
        return l.map(c => {
            const e = c.veri;
            const kalan = Math.max(1, Math.ceil((SAKLAMA_MS - (Date.now() - Date.parse(c.t))) / 86400000));
            return `<div class="cop-satir"><div><strong>${esc(e.name)}</strong>
                <span>${esc(tarih(e.date))} ${esc(e.time)} · ${esc(e.location)} · ${esc(dizi(e.proctorIds).map(ad).join(', ') || 'Atanmadı')}</span>
                <small>${esc(new Date(c.t).toLocaleString('tr-TR'))} tarihinde ${esc(c.kim || 'bilinmeyen kullanıcı')} sildi · ${kalan} gün sonra kalıcı silinir</small></div>
                <button type="button" class="btn-secondary" data-cop-id="${esc(c.id)}">↩️ Geri yükle</button></div>`;
        }).join('');
    }

    function copKutusuAc() {
        if (!yonetici()) return;
        let m = document.getElementById('modal-cop-kutusu');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-cop-kutusu';
            m.className = 'modal hidden';
            m.innerHTML = '<div class="modal-content cop-pencere"><div class="modal-header"><h3>🗑️ Silinen Sınavlar</h3><button type="button" class="close-modal" aria-label="Kapat">&times;</button></div><div id="cop-govde"></div></div>';
            document.body.appendChild(m);
            m.addEventListener('click', ev => {
                if (ev.target === m || ev.target.closest('.close-modal')) { m.classList.add('hidden'); return; }
                const b = ev.target.closest('[data-cop-id]');
                if (!b) return;
                const tamam = geriYukle(b.dataset.copId);
                if (typeof showToast === 'function') showToast(tamam ? '✅ Sınav geri yüklendi.' : '⚠️ Sınav geri yüklenemedi.', tamam ? 'success' : 'error');
                document.getElementById('cop-govde').innerHTML = govde();
                ['renderExams', 'renderSchedule', 'renderDashboard'].forEach(f => { try { if (typeof window[f] === 'function') window[f](); } catch (e) {} });
            });
        }
        document.getElementById('cop-govde').innerHTML = govde();
        m.classList.remove('hidden');
    }

    window.SilmeKoruma = {
        sinavSilindi, personelSilindi, kisitSilindi, gunlukSilindi, hepsiDegisti,
        uygula, izinleriTemizle, izinler: () => kopya(izin), kisitImza, copListesi, geriYukle, copKutusuAc, govde
    };
    window.openCopKutusu = copKutusuAc;
})();
