/**
 * SINAV DÜZENLEME YARDIMCILARI  (sinav_duzenleme.js)
 * logic.js'ten SONRA, app.js'ten ÖNCE yüklenir; app.js'teki listeler çizilirken bu fonksiyonları kullanır.
 *  - Önceki sınav süresi bilgisi ve aktif sınavlarda süre farkı uyarısı / "önceki süreyi uygula"
 *  - Sınav Programı tablosunda hücreye tıklayıp yerinde düzenleme
 *  - Sabit gözetmen (hoca talebi) rozeti ve sabitle / kaldır düğmesi
 * Hesaplar logic.js'tedir (oncekiSinavSuresi, aktifSureFarklari, oncekiSureyiUygula, sabitGozetmen*).
 */
'use strict';

/**
 * Sınav bilgisinin altına "Önceki sınav (Vize, 12.11.2026): 90 dk sürdü" satırı.
 * Süre bu sınavın süresinden farklıysa sarı gösterilir. kisa: tablolar için kısa biçim ("🕘 Vize: 90 dk ✓").
 */
function oncekiSureHtml(ex, kisa = false) {
    if (!ex || typeof oncekiSinavSuresi !== 'function') return '';
    const o = oncekiSinavSuresi(ex);
    if (!o) return '';
    const yazi = oncekiSureYazisi(ex);
    const farkli = ex.duration && parseInt(ex.duration, 10) !== o.sure;
    const renk = farkli ? '#fbbf24' : 'var(--text-muted)';
    // Kısa biçim: "Önceki vize: 90 dk" (başka bir sınavın süresi olduğu açık olsun)
    const metin = kisa ? `Önceki ${String(o.type).toLocaleLowerCase('tr-TR')}: ${o.sure} dk${o.teyitli ? ' ✓' : ''}` : yazi;
    return `<div class="onceki-sure" style="font-size:${kisa ? '0.68rem' : '0.75rem'}; color:${renk}; font-weight:600; margin-top:3px;" title="${yazi.replace(/"/g, '&quot;')}">🕘 ${metin}</div>`;
}
window.oncekiSureHtml = oncekiSureHtml;

/** Aktif sınavda süre önceki sınavdan farklıysa (yalnızca yönetici) "⏱️ 90 dk uygula" düğmesi */
function sureUygulaButonu(ex) {
    if (sessionStorage.getItem('isAdmin') !== 'true') return '';
    if (typeof sinavAktifMi !== 'function' || !sinavAktifMi(ex)) return '';
    const o = oncekiSinavSuresi(ex);
    if (!o || parseInt(ex.duration, 10) === o.sure) return '';
    return `<button type="button" class="admin-only" onclick="oncekiSureyiUygulaOnayli('${ex.id}')" title="Süreyi önceki sınavdaki gibi ${o.sure} dk yap" style="margin-top:3px; padding:1px 6px; font-size:0.65rem; border-radius:4px; cursor:pointer; background:rgba(251,191,36,0.15); border:1px solid rgba(251,191,36,0.4); color:#fbbf24; font-weight:600;">⏱️ ${o.sure} dk uygula</button>`;
}

// ---- Sınav Programı tablosunda hücreye tıklayıp yerinde düzenleme (yalnızca yönetici) ----
const PROGRAM_DUZENLENEBILIR = {
    lecturer: { tip: 'text', ad: 'Dersi veren' },
    capacity: { tip: 'number', ad: 'Sınıf mevcudu' },
    location: { tip: 'text', ad: 'Derslik / yer' },
    date: { tip: 'date', ad: 'Tarih' },
    time: { tip: 'time', ad: 'Saat' },
    duration: { tip: 'number', ad: 'Süre' }
};

/** Program satırının grup anahtarındaki (tür|ad|tarih|saat|yer) tüm sınav kayıtları */
function programGrubuSinavlari(grupAnahtari) {
    let parcalar;
    try { parcalar = decodeURIComponent(atob(grupAnahtari)).split('|'); } catch (e) { return []; }
    if (parcalar.length < 5) return [];
    const [type, , date, time] = parcalar;
    const location = parcalar[parcalar.length - 1];
    const name = parcalar.slice(1, parcalar.length - 3).join('|');
    return DB.exams.filter(e => (e.type || 'vize') === type && e.name === name && e.date === date &&
        e.time === time && (e.location || '-') === location);
}

/** Program hücresine "tıkla-düzenle" özellikleri (yönetici değilse boş) */
function programHucreAttr(alan, grupAnahtari) {
    if (sessionStorage.getItem('isAdmin') !== 'true') return '';
    return ` data-alan="${alan}" data-grup="${grupAnahtari}" title="${PROGRAM_DUZENLENEBILIR[alan].ad}: düzenlemek için tıklayın" style="cursor:pointer;"`;
}

/**
 * Girilen değeri doğrular ve updateExam verisine çevirir.
 * @returns {{veri?: object, hata?: string}}
 */
function programHucreVerisi(alan, ham, ex) {
    const v = String(ham == null ? '' : ham).trim();
    if (alan === 'duration') {
        const n = parseInt(v, 10);
        if (!/^\d+$/.test(v) || n < 5 || n > 600) return { hata: 'Süre 5–600 dakika arasında bir tam sayı olmalı.' };
        const veri = { duration: n };
        if (typeof sinavAktifMi === 'function' && sinavAktifMi(ex)) veri.scheduledDuration = n;
        if (ex.endTime && typeof bitisSaati === 'function') veri.endTime = bitisSaati(ex.time, n);
        return { veri };
    }
    if (alan === 'capacity') {
        if (!/^\d+$/.test(v)) return { hata: 'Sınıf mevcudu bir sayı olmalı.' };
        return { veri: { capacity: parseInt(v, 10) } };
    }
    if (alan === 'time') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return { hata: 'Saat SS:DD biçiminde olmalı (ör. 09:30).' };
        const veri = { time: v };
        if (ex.endTime && typeof bitisSaati === 'function') veri.endTime = bitisSaati(v, ex.duration);
        return { veri };
    }
    if (alan === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v + 'T12:00:00').getTime())) return { hata: 'Geçerli bir tarih seçin.' };
        return { veri: { date: v } };
    }
    if (alan === 'location' || alan === 'lecturer') {
        if (!v) return { hata: `${PROGRAM_DUZENLENEBILIR[alan].ad} boş bırakılamaz.` };
        return { veri: { [alan]: v } };
    }
    return { hata: 'Bu alan düzenlenemez.' };
}

function programHucresiniDuzenle(td) {
    if (!td || td.querySelector('.hucre-girdi')) return;
    const alan = td.dataset.alan;
    const tanim = PROGRAM_DUZENLENEBILIR[alan];
    const grup = programGrubuSinavlari(td.dataset.grup);
    if (!tanim || grup.length === 0) return;
    const ex = grup[0];
    const eskiHtml = td.innerHTML;
    const mevcut = ex[alan] === undefined || ex[alan] === null || ex[alan] === '-' ? '' : String(ex[alan]);

    const girdi = document.createElement('input');
    girdi.type = tanim.tip;
    girdi.className = 'hucre-girdi';
    girdi.value = mevcut;
    if (tanim.tip === 'number') { girdi.min = '0'; girdi.step = '1'; }
    girdi.style.cssText = 'width:100%; min-width:70px; box-sizing:border-box; padding:4px 6px; border-radius:6px; border:1px solid #38bdf8; background:rgba(0,0,0,0.35); color:inherit; font:inherit;';
    td.innerHTML = '';
    td.appendChild(girdi);
    girdi.focus();
    if (girdi.select && tanim.tip !== 'date' && tanim.tip !== 'time') girdi.select();

    let bitti = false;
    const geriAl = () => { td.innerHTML = eskiHtml; };
    const kaydet = () => {
        if (bitti) return;
        bitti = true;
        if (girdi.value.trim() === mevcut) { geriAl(); return; }
        const { veri, hata } = programHucreVerisi(alan, girdi.value, ex);
        if (hata) { alert('⚠️ ' + hata); geriAl(); return; }
        const gozetmenli = grup.some(e => (e.proctorIds && e.proctorIds.length) || e.proctorId);
        const bildirimGider = gozetmenli && !DB.isDraftMode && grup.some(e => !e.isDraft);
        if (bildirimGider && !confirm(`${ex.name}\n\n${tanim.ad}: ${mevcut || '-'} → ${girdi.value.trim()}\n\nAtanmış gözetmenlere değişiklik bildirimi ve e-postası gider. Onaylıyor musunuz?`)) {
            geriAl();
            return;
        }
        grup.forEach(e => {
            const kayitVerisi = alan === 'duration' || alan === 'time'
                ? (programHucreVerisi(alan, girdi.value, e).veri || veri)
                : veri;
            updateExam(e.id, kayitVerisi, true);
        });
        window._hasLocalEdits = true;
        DB.lastUpdated = new Date().toISOString();
        saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Sinav Programi Güncelleme', `${ex.name}: ${tanim.ad} "${mevcut || '-'}" → "${girdi.value.trim()}" (${grup.length} kayıt)`);
        sinavlariYenidenCiz();
        if (typeof updateNotificationBadge === 'function') updateNotificationBadge();
        if (typeof showToast === 'function') showToast(`✓ ${ex.name}: ${tanim.ad.toLowerCase()} güncellendi`, 'success');
    };
    girdi.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); kaydet(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); bitti = true; geriAl(); }
    });
    girdi.addEventListener('blur', kaydet);
    girdi.addEventListener('click', (ev) => ev.stopPropagation());
}

/** Program tablosuna tek seferlik tıklama dinleyicisi: data-alan taşıyan hücre tıklanınca düzenlenir */
function programDuzenlemeDinleyicisiKur() {
    const tbody = document.querySelector('#table-schedule tbody');
    if (!tbody || tbody.dataset.hucreDuzenleme === '1') return;
    tbody.dataset.hucreDuzenleme = '1';
    tbody.addEventListener('click', (ev) => {
        if (sessionStorage.getItem('isAdmin') !== 'true') return;
        if (ev.target.closest('button, a, input, .clickable-name')) return;
        const td = ev.target.closest('td[data-alan]');
        if (td && tbody.contains(td)) programHucresiniDuzenle(td);
    });
}

function sinavlariYenidenCiz() {
    if (typeof renderExams === 'function') renderExams();
    if (typeof renderSchedule === 'function') renderSchedule();
    if (typeof renderDashboard === 'function') renderDashboard();
}

window.oncekiSureyiUygulaOnayli = function (examId) {
    const ex = DB.exams.find(e => String(e.id) === String(examId));
    const o = ex && oncekiSinavSuresi(ex);
    if (!o) return;
    const gozetmenVar = (ex.proctorIds && ex.proctorIds.length) || ex.proctorId;
    const mesaj = `${ex.name}\n\nSüre ${ex.duration} dk → ${o.sure} dk olacak (${oncekiSureYazisi(ex)}).\n` +
        `Gözetmen puanları yeniden hesaplanır.` +
        (gozetmenVar && !ex.isDraft && !DB.isDraftMode ? `\nAtanmış gözetmenlere değişiklik bildirimi ve e-postası gider.` : '') +
        `\n\nOnaylıyor musunuz?`;
    if (!confirm(mesaj)) return;
    // Aynı sınavın (ad, tarih, saat) diğer salon kayıtları da birlikte güncellenir
    const kardesler = DB.exams.filter(e => e.name === ex.name && e.date === ex.date && e.time === ex.time);
    let n = 0;
    kardesler.forEach(e => { if (oncekiSureyiUygula(e.id, true)) n++; });
    if (n > 0) {
        saveToLocalStorage();
        if (typeof showToast === "function") showToast(`${ex.name}: süre ${o.sure} dk yapıldı`, 'success');
        sinavlariYenidenCiz();
    }
};

window.tumOncekiSureleriUygula = function () {
    const farklar = aktifSureFarklari();
    if (farklar.length === 0) return;
    const liste = farklar.map(x => `• ${x.ex.name} (${formatTarih(x.ex.date)}): ${x.ex.duration} → ${x.onceki.sure} dk`).join('\n');
    const mesaj = `${farklar.length} aktif sınavın süresi önceki sınavdaki süreye çekilecek:\n\n${liste}\n\n` +
        `Gözetmen puanları yeniden hesaplanır` +
        (DB.isDraftMode ? '.' : ', gözetmeni atanmış sınavlarda değişiklik bildirimi ve e-postası gider.') +
        `\n\nOnaylıyor musunuz?`;
    if (!confirm(mesaj)) return;
    let n = 0;
    farklar.forEach(x => { if (oncekiSureyiUygula(x.ex.id, true)) n++; });
    if (n > 0) {
        saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Sınav Güncelleme', `${n} aktif sınavın süresi önceki sınav süresine göre güncellendi.`);
        if (typeof showToast === "function") showToast(`${n} sınavın süresi güncellendi`, 'success');
    }
    sinavlariYenidenCiz();
};

/** Aktif Sınavlar sekmesinin üstünde: süresi önceki sınavdan farklı sınavlar için uyarı şeridi */
function sureFarkUyarisiCiz() {
    const tablo = document.getElementById('table-exams');
    const kap = tablo && tablo.closest('.table-container');
    if (!kap || !kap.parentElement) return;
    let kutu = document.getElementById('sure-fark-uyarisi');
    if (!kutu) {
        kutu = document.createElement('div');
        kutu.id = 'sure-fark-uyarisi';
        kap.parentElement.insertBefore(kutu, kap);
    }
    const farklar = (currentExamTab === 'active' && typeof aktifSureFarklari === 'function') ? aktifSureFarklari() : [];
    if (farklar.length === 0) { kutu.innerHTML = ''; kutu.style.display = 'none'; return; }
    const admin = sessionStorage.getItem('isAdmin') === 'true';
    const satirlar = farklar.map(x =>
        `<li>${x.ex.name} <span style="color:var(--text-muted);">(${formatTarih(x.ex.date)})</span>: şu an <strong>${x.ex.duration} dk</strong>, ${x.onceki.type.toLowerCase()}de <strong>${x.onceki.sure} dk</strong> sürdü${x.onceki.teyitli ? ' ✓' : ''}</li>`).join('');
    kutu.style.display = 'block';
    kutu.innerHTML = `
        <div style="background:rgba(251,191,36,0.08); border:1px solid rgba(251,191,36,0.35); border-radius:10px; padding:0.75rem 1rem; margin-bottom:1rem; font-size:0.82rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong style="color:#fbbf24;">⚠️ ${farklar.length} aktif sınavın süresi önceki sınavdakinden farklı</strong>
                ${admin ? `<button type="button" onclick="tumOncekiSureleriUygula()" style="padding:3px 10px; font-size:0.75rem; border-radius:6px; cursor:pointer; background:rgba(251,191,36,0.15); border:1px solid rgba(251,191,36,0.45); color:#fbbf24; font-weight:600;">⏱️ Tümüne önceki süreyi uygula</button>` : ''}
            </div>
            <details style="margin-top:4px;"><summary style="cursor:pointer; color:var(--text-muted);">Listeyi göster</summary>
                <ul style="margin:6px 0 0 1.1rem; padding:0; line-height:1.5;">${satirlar}</ul>
            </details>
        </div>`;
}

// ---- Sabit gözetmen (hoca talebi): adalet simülasyonu ve takas önerileri bu görevi taşımaz ----
function sabitRozetHtml(ex, staffId) {
    if (typeof sabitGozetmenBilgisi !== 'function') return '';
    const b = sabitGozetmenBilgisi(ex, staffId);
    if (!b) return '';
    const not = String(b.not || 'Sabit').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return ` <span class="sabit-rozet" title="Sabit gözetmen: ${not} — adalet simülasyonu bu görevi değiştirmez" style="font-size:0.7rem; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.4); padding:1px 6px; border-radius:4px; margin-left:4px; font-weight:700; white-space:nowrap;">📌 Sabit</span>`;
}

function sabitDugmeHtml(ex, staffId, ctx) {
    if (sessionStorage.getItem('isAdmin') !== 'true' || typeof sabitGozetmenMi !== 'function') return '';
    const sabit = sabitGozetmenMi(ex, staffId);
    const arg = encodeURIComponent(JSON.stringify(ctx || {})).replace(/'/g, '%27');
    return `<button class="btn-secondary" onclick="sabitGozetmenDegistir('${ex.id}', '${staffId}', '${arg}')" title="${sabit ? 'Sabitlemeyi kaldır' : 'Hocanın talebi: bu gözetmen bu sınavdan alınmasın (adalet simülasyonu dışında tutulur)'}" style="font-size:0.75rem; padding: 4px 8px; line-height: 1; border-color:#38bdf8; color:#38bdf8; background:${sabit ? 'rgba(56,189,248,0.15)' : 'none'};">${sabit ? '📌 Sabitlemeyi Kaldır' : '📌 Sabitle'}</button>`;
}

window.sabitGozetmenDegistir = function (examId, staffId, ctxArg) {
    const ex = DB.exams.find(e => String(e.id) === String(examId));
    const st = DB.staff.find(s => String(s.id) === String(staffId));
    if (!ex || !st) return;
    const sabit = sabitGozetmenMi(ex, staffId);
    let degisti;
    if (sabit) {
        if (!confirm(`${st.name} için "${ex.name}" sınavındaki sabitleme kaldırılsın mı?\n\nAdalet simülasyonu bu görevi yeniden değiştirebilir.`)) return;
        degisti = sabitGozetmenAyarla(examId, staffId, false);
    } else {
        const not = prompt(`${st.name} — "${ex.name}" sınavında sabit kalsın.\nAdalet simülasyonu ve takas önerileri bu görevi değiştirmez.\n\nNeden? (ör. Hoca talebi)`, 'Hoca talebi');
        if (not === null) return;
        degisti = sabitGozetmenAyarla(examId, staffId, true, not);
    }
    if (!degisti) return;
    if (typeof showToast === 'function') showToast(sabit ? `📌 ${st.name}: sabitleme kaldırıldı` : `📌 ${st.name} bu sınavda sabitlendi`, 'success');
    try {
        const c = JSON.parse(decodeURIComponent(ctxArg || '%7B%7D'));
        if (c.examName) window.showExamDetail(c.examName, c.date, c.time, c.location);
    } catch (e) { /* detay penceresi yenilenemedi */ }
    if (typeof renderExams === 'function') renderExams();
};

// ---- Herkesin kısıt yüzdeleri ("Kısıt Ayarlarım", tüm kullanıcılar görür) ----
/**
 * Her aktif gözetmen için:
 *   - Mesai içi kısıt: Pzt–Cum 09:00–17:00 haftada 40 saatin yüzdesi (sınava girilemeyen süre dahil)
 *   - Genel kısıt: gelecek sınav oturumlarının yüzde kaçına giremiyor
 * Bölüm ortalaması ilk satırda; kişinin kendi satırı vurgulanır.
 */
function kisitYuzdeTablosuCiz(benimId) {
    const kutu = document.getElementById('kisit-yuzde-tablosu');
    if (!kutu || typeof kisitYogunlukRaporu !== 'function') return;
    let r;
    try { r = kisitYogunlukRaporu(); } catch (e) { kutu.classList.add('hidden'); return; }
    if (!r || !r.kisiler || !r.kisiler.length) { kutu.classList.add('hidden'); return; }
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const n = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
    const M = MESAI_KISIT;
    const acik = kutu.open;
    const satirlar = r.kisiler.slice().sort((a, b) => b.mesaiYuzde - a.mesaiYuzde || a.ad.localeCompare(b.ad, 'tr'));
    const cubuk = (y, renk) => `<div class="kyt-cubuk"><span style="width:${Math.min(100, y)}%; background:${renk};"></span></div>`;
    const ekBilgi = (k) => {
        const ek = Math.max(0, k.mesaiDk - k.mesaiGirilenDk);
        if (!ek) return '';
        const liste = (k.mesaiEkler || []).map(x => `${['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum'][x.day]} ${x.bas}–${x.bit}: ${x.neden}`).join('\n');
        return `<div class="kyt-alt" title="${esc(liste)}">girilen ${n(k.mesaiGirilenDk / 60)} sa + sınava denk gelen ${n(ek / 60)} sa</div>`;
    };
    kutu.innerHTML = `
        <summary>📊 Herkesin kısıt yüzdeleri <span class="kyt-ozet">bölüm ortalaması: haftalık %${n(r.ozet.ortMesaiYuzde)} · özel tarih %${n(r.ozet.ortOzelTarihYuzde)} · genel %${n(r.ozet.ortGenelKisitYuzde)}</span></summary>
        <div class="kyt-not">Mesai içi: Pzt–Cum ${M.BAS}–${M.BIT}${M.OGLE_BAS ? ` (öğle arası ${M.OGLE_BAS}–${M.OGLE_BIT} hariç)` : ''} haftalık ${M.HAFTALIK_SAAT} saatin yüzde kaçında sınava girilemiyor. Kısıtın denk geldiği sınav saatleri (ör. 16:00 kısıtı 14:30 ve 15:00 sınavlarını engeller) ve ${M.SINAV_DK} dakikalık sınavın sığmadığı boşluklar da sayılır.
            Özel tarih: ${esc(r.ozet.donem)} döneminin hafta içi mesai saatlerinin (resmî tatiller hariç) yüzde kaçı özel tarih kısıtıyla kapalı (birkaç saatlik kısıtlar dahil; kota yok).
            Genel: dönemin kalan sınav oturumlarının yüzde kaçına girilemiyor (akşam, hafta sonu ve izin/rapor tarihleri dahil).</div>
        <div class="table-container"><table class="kyt-tablo">
            <thead><tr><th>Gözetmen</th><th>Haftalık kısıt (${M.HAFTALIK_SAAT} sa)</th><th>Özel tarihler (dönem)</th><th>Genel kısıt (sınav oturumları)</th></tr></thead>
            <tbody>
                <tr class="kyt-ort"><td><strong>Bölüm ortalaması</strong></td>
                    <td>%${n(r.ozet.ortMesaiYuzde)} ${cubuk(r.ozet.ortMesaiYuzde, '#64748b')}</td>
                    <td>%${n(r.ozet.ortOzelTarihYuzde)} ${cubuk(r.ozet.ortOzelTarihYuzde, '#64748b')}</td>
                    <td>%${n(r.ozet.ortGenelKisitYuzde)} ${cubuk(r.ozet.ortGenelKisitYuzde, '#64748b')}</td></tr>
                ${satirlar.map(k => `<tr class="${String(k.id) === String(benimId) ? 'kyt-ben' : ''}">
                    <td>${esc(k.ad)}${String(k.id) === String(benimId) ? ' <span class="kyt-sen">siz</span>' : ''}</td>
                    <td><strong>%${n(k.mesaiYuzde)}</strong> <span class="kyt-alt">(${n(k.mesaiDk / 60)} sa)</span>${cubuk(k.mesaiYuzde, '#f59e0b')}${ekBilgi(k)}</td>
                    <td><strong>%${n(k.ozelTarih.yuzde)}</strong> <span class="kyt-alt">(${k.ozelTarih.gun} gün${k.ozelTarih.tumGun ? `, ${k.ozelTarih.tumGun} tüm gün` : ''} · ${n(k.ozelTarih.dk / 60)} sa)</span>${cubuk(k.ozelTarih.yuzde, '#ef4444')}</td>
                    <td><strong>%${n(k.genelKisitYuzde)}</strong> <span class="kyt-alt">(${k.oturum - k.uygun}/${k.oturum} oturum)</span>${cubuk(k.genelKisitYuzde, '#6366f1')}</td>
                </tr>`).join('')}
            </tbody>
        </table></div>`;
    kutu.open = acik;
    kutu.classList.remove('hidden');
}
window.kisitYuzdeTablosuCiz = kisitYuzdeTablosuCiz;
