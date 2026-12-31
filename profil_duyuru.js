/**
 * 📢 PROFİL DUYURULARI (profil_duyuru.js)
 *
 * Yönetici "Duyuru Yap" penceresinden duyuru yazar; herkesin profilinin en üstünde görünür. Kişi "Bu duyuruyu
 * okudum, anladım" düğmesine basınca o duyuru onda bir daha görünmez; yeni duyuru herkese yeniden görünür.
 *   DB.profilDuyurulari = { '<id>': { id, baslik, metin, t, kim, bitis: 'YYYY-AA-GG' | '' } }
 *     (hazır duyuru kaldırılınca { id, kaldirildi: true })
 *   DB.duyuruOkuma = { '<id>__<staffId>': ISO zaman }
 * Hazır yılbaşı uyarısı ayrıca profil açılır açılmaz tam ekran pencere olarak çıkar (uyariHtml).
 * İkisi de anahtarlı nesnedir: aynı anda basan iki kişinin kaydı birleştirmede (veri_koruma.js) kaybolmaz ve
 * duyuru kişinin bütün cihazlarında kapanır.
 */
(function () {
    'use strict';
    const AYRAC = '__', BASLIK_SINIR = 120, METIN_SINIR = 3000;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => window.DB || (typeof DB !== 'undefined' ? DB : null);
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };
    const profilId = () => { try { return localStorage.getItem('myStaffId'); } catch (e) { return null; } };
    const cihazId = () => (typeof getDeviceStaffId === 'function' ? getDeviceStaffId() : profilId());
    const el = (id) => document.getElementById(id);
    const gunYaz = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    // Hazır duyuru: yılbaşında kısıtların silinmesi. Son tarihi yoktur: siteye geç giren de okuyana kadar görür. Metin, silme anından sonra "silindi" diye değişir.
    const SILME = Date.parse('2026-12-31T23:59:00+03:00');
    function yilbasi(an) {
        const silindi = an >= SILME;
        return {
            id: 'kisit-yilbasi-2027', baslik: 'Önemli Uyarı', t: '2026-12-31T09:00:00+03:00', kim: 'Yönetici', bitis: '', hazir: true,
            vurgu: silindi
                ? '31 Aralık 23:59\'da tüm kısıtlar silindi. Lütfen yeni kısıtlarınızı giriniz.'
                : '31 Aralık 23:59\'da tüm kısıtlar silinecektir. Yeni kısıtlarınızı bu tarihten sonra giriniz.',
            metin: `Haftalık kısıtlarınızın yanı sıra ocak ayı ve sonrası için girdiğiniz özel tarihler de buna dâhildir.

İhtiyaç duyduğunuz kısıtları türüne ve nedenine göre yeniden girmenizi rica ederiz:

• Haftalık kısıtlar (her hafta tekrarlayanlar): PS dersi, lisansüstü ders, danışman hocayla görüşme ve benzeri durumlar. Hafta içi 09:00–17:00 dışındaki saatler için "(09:00–17:00 dışı)" nedenini seçebilirsiniz.
• Özel tarihler (belirli gün veya günler): izin, hastalık / rapor, hastane randevusu, konferans / toplantı, resmî görev, kendi sınavınız, ailevi durum ve benzeri durumlar.

Her kısıtta durumunuza uygun nedeni seçmeniz gerekir; neden seçilmeden kayıt yapılamaz.${silindi ? '' : '\n\nSilinmeden önce mevcut kısıtlarınızı not almanız işinizi kolaylaştırır.'}`
        };
    }

    /** Kaldırılmamış duyurular, en yeni önce (süresi dolanlar bitti: true) */
    function liste(an) {
        const t = an == null ? Date.now() : an, kayit = (getDB() || {}).profilDuyurulari || {}, bugun = gunYaz(new Date(t));
        return [yilbasi(t), ...Object.values(kayit).filter(d => d && d.id && d.metin)]
            .filter(d => !(kayit[d.id] || {}).kaldirildi)
            .map(d => ({ ...d, bitti: !!d.bitis && d.bitis < bugun }))
            .sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
    }
    const okuduMu = (id, staffId) => !!(((getDB() || {}).duyuruOkuma) || {})[id + AYRAC + staffId];
    /** Yönetici başkasının profiline bakarken onun adına onaylayamaz */
    const onaylayabilir = () => { const p = profilId(); return !!p && (!yonetici() || String(cihazId()) === String(p)); };

    /** Profildeki okunmamış duyurular ('' = yok) */
    function html(an) {
        const db = getDB(), id = profilId();
        if (!db || !Array.isArray(db.staff) || !id) return '';
        return liste(an).filter(d => !d.bitti && !okuduMu(d.id, id)).map(d => `<article class="profil-duyuru">
            <h3>${d.vurgu ? '⚠️' : '📢'} ${esc(d.baslik)}</h3>${d.vurgu ? `<p class="pd-vurgu">${esc(d.vurgu)}</p>` : ''}<div class="pd-metin">${esc(d.metin)}</div>
            ${onaylayabilir() ? `<button type="button" class="btn-primary" onclick="ProfilDuyuru.okudum('${esc(d.id)}')">✅ Bu duyuruyu okudum, anladım</button>` : '<p class="pd-alt">Bu kişi henüz okumadı. Yalnızca kendisi onaylayabilir.</p>'}</article>`).join('');
    }
    /** Yalnızca yöneticinin profil sayfasında: yayındaki her duyuruyu kaç kişi okudu, kim okumadı */
    function yoneticiOzeti(an) {
        const db = getDB();
        if (!yonetici() || !db || !Array.isArray(db.staff)) return '';
        const l = liste(an).filter(d => !d.bitti);
        if (!l.length) return '';
        const adlar = (k) => esc(k.map(s => s.name).join(', ')) || '–';
        return `<section class="pd-ozet"><div class="pd-ozet-ust"><b>👁️ Duyuruları kimler okudu?</b> <small>Yalnızca yönetici görür</small>
            <button type="button" class="btn-secondary" onclick="openProfilDuyuru()">📢 Duyuru Yap / Yönet</button></div>${l.map(d => {
            const okuyan = db.staff.filter(s => okuduMu(d.id, s.id)), kalan = db.staff.filter(s => !okuduMu(d.id, s.id));
            return `<details><summary>${esc(d.baslik)}: <b>${okuyan.length} / ${db.staff.length}</b> kişi okudu</summary>
                <p><b>Okuyanlar:</b> ${adlar(okuyan)}</p><p><b>Okumayanlar:</b> ${adlar(kalan)}</p></details>`;
        }).join('')}</section>`;
    }
    function ciz() {
        const k = el('profil-duyurulari');
        if (!k) return;
        const h = yoneticiOzeti() + html();
        if (k._html !== h) { k.innerHTML = h; k._html = h; }
        k.classList.toggle('hidden', !h);
        uyariCiz(k);
    }

    // Profil açılır açılmaz çıkan uyarı penceresi. "Sonra oku" yalnızca pencereyi kapatır: uyarı profilin üstünde
    // durur ve sayfa yeniden açılınca pencere yine çıkar. "Okudum, anladım" ikisini de kaldırır.
    let ertelenen = '';
    function uyariHtml(an) {
        const db = getDB(), id = profilId();
        if (!db || !Array.isArray(db.staff) || !id || !onaylayabilir()) return '';
        const d = liste(an).find(x => x.vurgu && !x.bitti && !okuduMu(x.id, id));
        if (!d || ertelenen === d.id + AYRAC + id) return '';
        return `<div class="pd-uyari-kutu" role="alertdialog" aria-modal="true" aria-labelledby="pd-uyari-baslik" aria-describedby="pd-uyari-metin">
            <div class="pd-uyari-simge" aria-hidden="true">⚠️</div><h2 id="pd-uyari-baslik">${esc(d.baslik)}</h2><p id="pd-uyari-metin">${esc(d.vurgu)}</p>
            <button type="button" class="btn-primary" onclick="ProfilDuyuru.okudum('${esc(d.id)}')">✅ Okudum, anladım</button>
            <button type="button" class="btn-secondary" onclick="ProfilDuyuru.ertele('${esc(d.id)}')">Sonra oku</button></div>`;
    }
    function uyariCiz(kutu) {
        const h = kutu.offsetParent !== null || el('pd-uyari') ? uyariHtml() : '';   // yalnızca profil sayfası açıkken
        let u = el('pd-uyari');
        if (!h) { if (u) u.remove(); return; }
        if (!u) { u = document.createElement('div'); u.id = 'pd-uyari'; u.className = 'pd-uyari'; document.body.appendChild(u); }
        if (u._html === h) return;
        u.innerHTML = h; u._html = h;
        const b = u.querySelector('button'); if (b && b.focus) b.focus();
    }
    function ertele(id) { ertelenen = id + AYRAC + profilId(); ciz(); }
    function kaydet() {
        window._hasLocalEdits = true;
        getDB().lastUpdated = new Date().toISOString();
        if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
    }
    function okudum(id) {
        const db = getDB(), kisi = profilId();
        if (!db || !onaylayabilir() || !(db.staff || []).some(s => String(s.id) === String(kisi)) || !liste().some(d => d.id === id)) return false;
        if (!okuduMu(id, kisi)) {
            if (!db.duyuruOkuma || typeof db.duyuruOkuma !== 'object') db.duyuruOkuma = {};
            db.duyuruOkuma[id + AYRAC + kisi] = new Date().toISOString();
            kaydet();
        }
        ciz();
        return true;
    }

    // ----- Yönetici penceresi -----
    /** Duyuruyu doğrular ve ekler: { hata } ya da { duyuru } */
    function ekle(g) {
        const db = getDB();
        if (!yonetici() || !db) return { hata: 'Duyuruyu yalnızca yönetici ekleyebilir.' };
        const baslik = String(g.baslik || '').trim(), metin = String(g.metin || '').trim(), bitis = String(g.bitis || '').trim();
        if (baslik.length < 3) return { hata: 'Başlık yazın.' };
        if (metin.length < 5) return { hata: 'Duyuru metnini yazın.' };
        if (baslik.length > BASLIK_SINIR || metin.length > METIN_SINIR) return { hata: `Başlık en fazla ${BASLIK_SINIR}, metin en fazla ${METIN_SINIR} karakter olabilir.` };
        if (bitis && (!/^\d{4}-\d{2}-\d{2}$/.test(bitis) || bitis < gunYaz(new Date()))) return { hata: 'Son gösterim günü geçmiş bir tarih olamaz.' };
        const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!db.profilDuyurulari || typeof db.profilDuyurulari !== 'object') db.profilDuyurulari = {};
        const duyuru = db.profilDuyurulari[id] = { id, baslik, metin, t: new Date().toISOString(), kim: 'Yönetici', bitis };
        if (typeof window.logAction === 'function') window.logAction('admin', 'Profil Duyurusu', `"${baslik}" duyurusu yayımlandı.`);
        kaydet();
        return { duyuru };
    }
    function kaldir(id) {
        const db = getDB(), d = liste().find(x => x.id === id);
        if (!yonetici() || !db || !d) return false;
        if (!confirm(`"${d.baslik}" duyurusu herkesin profilinden kaldırılsın mı?`)) return false;
        if (!db.profilDuyurulari || typeof db.profilDuyurulari !== 'object') db.profilDuyurulari = {};
        if (d.hazir) db.profilDuyurulari[id] = { id, kaldirildi: true }; else delete db.profilDuyurulari[id];
        Object.keys(db.duyuruOkuma || {}).filter(k => k.startsWith(id + AYRAC)).forEach(k => delete db.duyuruOkuma[k]);
        if (typeof window.logAction === 'function') window.logAction('admin', 'Profil Duyurusu', `"${d.baslik}" duyurusu kaldırıldı.`);
        kaydet();
        listeCiz(); ciz();
        return true;
    }
    function listeHtml() {
        const kisiler = (getDB() || {}).staff || [], l = liste();
        if (!l.length) return '<p class="pd-alt">Yayında duyuru yok.</p>';
        return l.map(d => {
            const kalan = kisiler.filter(s => !okuduMu(d.id, s.id));
            return `<div class="pd-satir"><div><b>${esc(d.baslik)}</b>
                <small>${esc(new Date(d.t).toLocaleDateString('tr-TR'))}${d.bitis ? ` · son gösterim ${esc(d.bitis.split('-').reverse().join('.'))}` : ''}${d.bitti ? ' · süresi doldu' : ''}</small>
                <details><summary>${kisiler.length - kalan.length} / ${kisiler.length} kişi okudu</summary><p>${kalan.length ? `Okumayanlar: ${esc(kalan.map(s => s.name).join(', '))}` : 'Herkes okudu.'}</p></details></div>
                <button type="button" class="btn-secondary" onclick="ProfilDuyuru.kaldir('${esc(d.id)}')">Kaldır</button></div>`;
        }).join('');
    }
    function listeCiz() { const k = el('pd-liste'); if (k) k.innerHTML = listeHtml(); }
    function pencere() {
        if (!yonetici()) return;
        let m = el('modal-profil-duyuru');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-profil-duyuru';
            m.className = 'modal hidden';
            document.body.appendChild(m);
            m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
        }
        m.innerHTML = `<div class="modal-content" style="max-width:640px;">
            <div class="modal-header"><h3>📢 Duyuru Yap</h3><button type="button" class="close-modal" onclick="document.getElementById('modal-profil-duyuru').classList.add('hidden')" aria-label="Kapat">&times;</button></div>
            <form id="pd-form" class="pd-form">
                <p class="pd-alt">Duyuru herkesin profil sayfasının en üstünde görünür. "Okudum, anladım" diyen kişide kapanır.</p>
                <label>Başlık<input type="text" id="pd-baslik" maxlength="${BASLIK_SINIR}" required></label>
                <label>Duyuru metni<textarea id="pd-metin" rows="7" maxlength="${METIN_SINIR}" required></textarea></label>
                <label>Son gösterim günü (isteğe bağlı; boş bırakırsanız herkes okuyana kadar durur)<input type="date" id="pd-bitis"></label>
                <div id="pd-hata" class="pd-hata" role="alert"></div>
                <button type="submit" class="btn-primary">Yayımla</button>
            </form>
            <h4>Duyurular</h4><div id="pd-liste"></div></div>`;
        el('pd-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const r = ekle({ baslik: el('pd-baslik').value, metin: el('pd-metin').value, bitis: el('pd-bitis').value });
            el('pd-hata').textContent = r.hata || '';
            if (r.hata) return;
            el('pd-baslik').value = ''; el('pd-metin').value = '';
            listeCiz(); ciz();
            if (typeof window.showToast === 'function') window.showToast('📢 Duyuru yayımlandı; herkes profilinde görecek.', 'success');
        });
        listeCiz();
        m.classList.remove('hidden');
    }

    function bagla() {
        const eski = window.renderProfile;
        if (typeof eski !== 'function' || eski.__profilDuyuru) return;
        const sar = function () { const r = eski.apply(this, arguments); try { ciz(); } catch (e) { console.warn('Duyurular çizilemedi', e); } return r; };
        sar.__profilDuyuru = true;
        window.renderProfile = sar;
    }
    window.ProfilDuyuru = { html, uyariHtml, ciz, okudum, ertele, okuduMu, liste, ekle, kaldir, listeHtml, yoneticiOzeti };
    window.openProfilDuyuru = pencere;
    bagla();
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('DOMContentLoaded', () => { bagla(); ciz(); });
    setInterval(() => { try { const k = el('profil-duyurulari'); if (k) ciz(); } catch (e) { /* sessiz */ } }, 60 * 1000);
})();
