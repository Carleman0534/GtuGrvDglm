/**
 * ⚖️ KISIT KOTALARI (kisit_kota.js)
 * Yönetici iki sınırı ayarlar; değerler DB.kisitKotalari'nda saklanır, hesap logic.js'tedir:
 *   - haftalikSaat: Pzt–Cum 09:00–17:00 (haftada 40 saat) içinde en fazla kaç saat haftalık kısıt (öneri 25)
 *   - ozelGunDonem: güz / bahar döneminin her birinde en fazla kaç hafta içi gün özel tarih kısıtı (öneri 15)
 * Varsayılan: ikisi de kapalı (sınır yok). Boş bırakılan sınır kapalıdır. Sınırı aşan kayıt kişinin kendisi için engellenir; yönetici istisna tanıyabilir.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined') return;

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => window.DB || (typeof DB !== 'undefined' ? DB : null);
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };

    /** Ayar değerini doğrular: boş → null (sınır kapalı), aksi halde aralıkta pozitif sayı */
    function degerOku(metin, enFazla) {
        const t = String(metin == null ? '' : metin).trim().replace(',', '.');
        if (t === '') return { deger: null };
        const n = Number(t);
        if (!isFinite(n) || n <= 0) return { hata: 'Pozitif bir sayı girin ya da boş bırakın (sınır yok).' };
        if (n > enFazla) return { hata: `En fazla ${enFazla} olabilir.` };
        return { deger: Math.round(n * 2) / 2 };   // yarım saat / gün hassasiyeti
    }

    /** Sınırları aşan kişiler (bilgi için): [{ ad, haftalikSa, ozelGun }] */
    function asanlar(db) {
        const sonuc = [];
        if (!db || !Array.isArray(db.staff)) return sonuc;
        const donemDurum = (ad) => (typeof window.ozelGunDonemDurumu === 'function' ? window.ozelGunDonemDurumu(ad) : null);
        db.staff.forEach(s => {
            const liste = ((db.constraints || {})[s.name]) || [];
            const dk = typeof window.mesaiEtkinKisitDakika === 'function'
                ? window.mesaiEtkinKisitDakika(liste.filter(c => c.day !== undefined && c.day !== null && c.day !== '')) : 0;
            const haftalikAsim = window.MESAI_KISIT && window.MESAI_KISIT.SINIR_SAAT && dk / 60 > window.MESAI_KISIT.SINIR_SAAT + 1e-9;
            const d = donemDurum(s.name);
            const ozelAsim = d && d.kota && d.kullanilan > d.kota;
            if (haftalikAsim || ozelAsim) sonuc.push({ ad: s.name, haftalikSa: Math.round(dk / 6) / 10, ozelGun: d ? d.kullanilan : 0, donem: d ? d.ad : '' });
        });
        return sonuc;
    }

    window.openKisitKotalari = function () {
        if (!yonetici()) return;
        const db = getDB();
        if (!db) return;
        const k = typeof window.kisitKotalariniUygula === 'function' ? window.kisitKotalariniUygula(db) : { haftalikSaat: null, ozelGunDonem: null };
        const oneri = window.KISIT_KOTA_ONERI || { haftalikSaat: 25, ozelGunDonem: 15 };
        const M = window.MESAI_KISIT || { BAS: '09:00', BIT: '17:00', HAFTALIK_SAAT: 40 };
        const donemler = typeof window.akademikDonemler === 'function' ? window.akademikDonemler() : [];
        const liste = asanlar(db);
        let m = document.getElementById('modal-kisit-kotalari');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-kisit-kotalari';
            m.className = 'modal';
            document.body.appendChild(m);
            m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
        }
        m.innerHTML = `<div class="modal-content" style="max-width:560px;">
            <div class="modal-header"><h3>⚖️ Kısıt Kotaları</h3><button class="close-modal" onclick="document.getElementById('modal-kisit-kotalari').classList.add('hidden')" aria-label="Kapat">&times;</button></div>
            <form id="kisit-kota-form" class="kota-form">
                <label class="kota-alan">
                    <span><b>Haftalık kısıt sınırı (saat)</b><small>Pzt–Cum ${esc(M.BAS)}–${esc(M.BIT)}, haftada ${esc(M.HAFTALIK_SAAT)} saat üzerinden. Sınava girilemeyen kısa boşluklar da sayılır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="decimal" id="kota-haftalik" value="${k.haftalikSaat == null ? '' : esc(String(k.haftalikSaat).replace('.', ','))}" placeholder="sınır yok (öneri ${esc(oneri.haftalikSaat)})"> / ${esc(M.HAFTALIK_SAAT)} sa</span>
                </label>
                <label class="kota-alan">
                    <span><b>Dönem başına özel tarih kotası (gün)</b><small>Güz ve bahar döneminin her birinde, hafta içi günler (resmî tatil hariç). Mesaiye denk gelen birkaç saatlik kısıt da o günü kullanır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="numeric" id="kota-ozel" value="${k.ozelGunDonem == null ? '' : esc(k.ozelGunDonem)}" placeholder="sınır yok (öneri ${esc(oneri.ozelGunDonem)})"> gün</span>
                </label>
                <p class="kota-not">Dönemler (akademik takvim): ${donemler.length ? donemler.map(d => `${esc(d.ad)} ${esc(d.bas.split('-').reverse().join('.'))} – ${esc(d.bit.split('-').reverse().join('.'))}`).join(' · ') : 'tanımlı dönem yok (özel tarih kotası uygulanamaz)'}.</p>
                <p class="kota-not">Sınırı aşan kayıt kişinin kendisi için <b>engellenir</b>. Sınırı zaten aşmış kişi kısıtını yalnızca azaltabilir; mevcut kısıtları silinmez. Yönetici, kişi adına eklerken uyarıyı görüp istisna tanıyabilir. Boş bırakılan sınır kapalıdır (şu an ${k.haftalikSaat == null && k.ozelGunDonem == null ? '<b>ikisi de kapalı</b>' : 'açık olan var'}).</p>
                <div id="kota-hata" class="kota-hata" role="alert"></div>
                ${liste.length ? `<details class="kota-asanlar"><summary>⚠️ Şu an sınırı aşan ${liste.length} kişi</summary><ul>${liste.map(x => `<li>${esc(x.ad)}: haftalık ${String(x.haftalikSa).replace('.', ',')} sa${x.donem ? ` · ${esc(x.donem)} özel tarih ${x.ozelGun} gün` : ''}</li>`).join('')}</ul></details>` : ''}
                <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:0.8rem;">
                    <button type="button" class="btn-secondary" onclick="document.getElementById('modal-kisit-kotalari').classList.add('hidden')">Vazgeç</button>
                    <button type="submit" class="btn-primary">Kaydet</button>
                </div>
            </form></div>`;
        m.querySelector('#kisit-kota-form').addEventListener('submit', (e) => { e.preventDefault(); kaydet(); });
        m.classList.remove('hidden');
    };

    function kaydet() {
        if (!yonetici()) return;
        const db = getDB();
        const hata = document.getElementById('kota-hata');
        const h = degerOku(document.getElementById('kota-haftalik').value, (window.MESAI_KISIT && window.MESAI_KISIT.HAFTALIK_SAAT) || 40);
        const o = degerOku(document.getElementById('kota-ozel').value, 120);
        if (h.hata || o.hata) { hata.textContent = h.hata ? `Haftalık sınır: ${h.hata}` : `Özel tarih kotası: ${o.hata}`; return; }
        const once = Object.assign({}, db.kisitKotalari || {});
        db.kisitKotalari = { haftalikSaat: h.deger, ozelGunDonem: o.deger };
        if (typeof window.kisitKotalariniUygula === 'function') window.kisitKotalariniUygula(db);
        const yaz = (v, birim) => v == null ? 'sınır yok' : `${String(v).replace('.', ',')} ${birim}`;
        if (typeof window.logAction === 'function') window.logAction('admin', 'Kısıt Kotaları', `Haftalık: ${yaz(once.haftalikSaat, 'sa')} → ${yaz(h.deger, 'sa')}; dönem özel tarih: ${yaz(once.ozelGunDonem, 'gün')} → ${yaz(o.deger, 'gün')}`);
        window._hasLocalEdits = true;
        db.lastUpdated = new Date().toISOString();
        if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
        document.getElementById('modal-kisit-kotalari').classList.add('hidden');
        if (typeof window.showToast === 'function') window.showToast('⚖️ Kısıt kotaları kaydedildi.', 'success');
        try { if (typeof window.renderProfileConstraints === 'function') window.renderProfileConstraints(); } catch (e) { /* isteğe bağlı */ }
    }

    window.KisitKota = { degerOku, asanlar };
})();
