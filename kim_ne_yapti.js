/**
 * 🕵️ KİM NE YAPTI? (yalnızca sistem sahibi)
 *
 * Dağınık kayıtları tarih sırasıyla tek listede gösterir:
 *   - DB.kisitGecmisi   kısıt ekleme / silme
 *   - DB.auditLogs      takas, devir, süre, derslik, sınav, anket …
 *   - aktifOturumlar    siteye girişler (aktif_kullanicilar.js yazar, 30 gün saklanır)
 * Düğme yalnızca sahibin Google hesabıyla (GTU_SAHIP_EPOSTA) giriş yapılmışsa eklenir. Bu ekranı gizler;
 * veritabanı okuması herkese açık olduğu sürece verinin kendisini gizlemez.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined') return;

    // Sahibin hesabı auth_google.js'te tanımlıdır (GTU_SAHIP_EPOSTA)
    const TURLER = [
        { k: 'kisit', ad: 'Kısıt', simge: '🚫' },
        { k: 'takas', ad: 'Takas / devir', simge: '🔄' },
        { k: 'bildirim', ad: 'Süre / derslik', simge: '⏱️' },
        { k: 'giris', ad: 'Giriş', simge: '🔑' },
        { k: 'sinav', ad: 'Sınav', simge: '📝' },
        { k: 'diger', ad: 'Diğer', simge: '📌' }
    ];
    const ILK_ADET = 100;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => window.DB || (typeof DB !== 'undefined' ? DB : {});
    const D = { kisi: '', tur: '', gun: 7, adet: ILK_ADET, oturumlar: {}, hata: '' };

    function sahipMi() {
        try {
            if (sessionStorage.getItem('isAdmin') !== 'true' && localStorage.getItem('isAdmin') !== 'true') return false;
            if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return false;
            const u = firebase.auth().currentUser;
            return !!u && !!window.GTU_SAHIP_EPOSTA && String(u.email || '').toLocaleLowerCase('en-US').trim() === window.GTU_SAHIP_EPOSTA;
        } catch (e) { return false; }
    }

    function turBul(islem) {
        const m = String(islem || '').toLocaleLowerCase('tr-TR');
        if (/kısıt|kisit|özel gün/.test(m)) return 'kisit';
        if (/giriş/.test(m) && !/süre/.test(m)) return 'giris';
        if (/süre|derslik bildirimi|derslik düzeltme/.test(m)) return 'bildirim';
        if (/takas|devir|devri|devral|pazar|talep|talebi/.test(m)) return 'takas';
        if (/sınav|sinav/.test(m)) return 'sinav';
        return 'diger';
    }

    function kisitMetni(c) {
        const N = window.KisitNeden, etiket = N && c.neden ? N.etiket(c.neden) : '';
        return (typeof kisitOkunur === 'function' ? kisitOkunur(c) : '') + (etiket ? ` (${etiket}${c.aciklama ? ': ' + c.aciklama : ''})` : '');
    }
    const kisalt = (l) => l.slice(0, 5).map(kisitMetni).join('; ') + (l.length > 5 ? ` ve ${l.length - 5} kısıt daha` : '');

    /** Bütün kaynaklardan tek liste, en yeni üstte: [{ t, kisi, tur, islem, detay }]. Sistemin kendi işleri alınmaz. */
    function olaylar(db, oturumlar) {
        const l = [];
        (Array.isArray(db.kisitGecmisi) ? db.kisitGecmisi : []).forEach(k => {
            const t = k && Date.parse(k.t);
            if (!t || k.kim === 'Sistem') return;
            const ek = k.eklenen || [], cik = k.cikarilan || [], kisi = k.yapan || k.kim || k.ad;
            const islem = ek.length && cik.length ? 'Kısıtlarını değiştirdi' : ek.length ? 'Kısıt ekledi' : 'Kısıt kaldırdı';
            const detay = [ek.length ? `Eklenen: ${kisalt(ek)}` : '', cik.length ? `Kaldırılan: ${kisalt(cik)}` : ''].filter(Boolean).join(' · ');
            l.push({ t, kisi, tur: 'kisit', islem: kisi === k.ad ? islem : `${k.ad} için: ${islem.replace('Kısıtlarını', 'Kısıtlarda').replace('değiştirdi', 'değişiklik yaptı')}`, detay });
        });
        (Array.isArray(db.auditLogs) ? db.auditLogs : []).forEach(k => {
            if (!k) return;
            const rol = auditRoleOf(k), t = auditTimeOf(k);
            if (!t || rol === 'sistem') return;
            const kisi = auditPersonOf(k);
            l.push({ t, kisi: kisi === '—' ? (rol === 'admin' ? 'Yönetici' : 'Bilinmiyor') : kisi, tur: turBul(k.action), islem: k.action || '', detay: k.details || '' });
        });
        const girisler = [], hepsi = Object.values(oturumlar || {}).filter(Boolean);
        hepsi.filter(o => o.tur === 'giris' && o.t).forEach(o => girisler.push({ t: o.t, kisi: o.ad, cihaz: o.cihaz, sayfalar: Object.values(o.sayfalar || {}) }));
        // Giriş kaydı tutulmadan önce açılmış oturumlar
        hepsi.filter(o => o.tur !== 'giris' && o.ilk && o.ad).forEach(o => {
            if (!girisler.some(g => g.kisi === o.ad && Math.abs(g.t - o.ilk) < 10 * 60000)) girisler.push({ t: o.ilk, kisi: o.ad, cihaz: o.cihaz });
        });
        girisler.forEach(g => l.push({ t: g.t, kisi: g.kisi || 'Bilinmiyor', tur: 'giris', islem: 'Siteye girdi',
            detay: [g.cihaz, (g.sayfalar || []).length ? `Gezdiği sayfalar: ${g.sayfalar.join(', ')}` : ''].filter(Boolean).join(' · ') }));
        l.forEach(o => { if (o.kisi === 'Ders sorumlusu') o.kisi = 'Ders Sorumlusu'; });
        return l.sort((a, b) => b.t - a.t);
    }

    function ciz() {
        const govde = document.querySelector('#modal-kim-ne-yapti .kny-govde');
        if (!govde || !sahipMi()) return;
        const sinir = D.gun ? Date.now() - D.gun * 86400000 : 0;
        const donem = olaylar(getDB(), D.oturumlar).filter(o => o.t >= sinir);
        const kisiler = [...new Set(donem.map(o => o.kisi).concat(D.kisi || []))].sort((a, b) => a.localeCompare(b, 'tr'));
        const kisinin = donem.filter(o => !D.kisi || o.kisi === D.kisi);
        const liste = kisinin.filter(o => !D.tur || o.tur === D.tur);
        const sekme = (k, ad, n) => `<button type="button" class="audit-tab${D.tur === k ? ' active' : ''}" data-tur="${k}">${ad} <span class="audit-count">${n}</span></button>`;
        let gun = '';
        const satirlar = liste.slice(0, D.adet).map(o => {
            const d = new Date(o.t), g = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
            const bas = g !== gun ? `<div class="kny-gun">${esc(g)}</div>` : '';
            gun = g;
            const tur = TURLER.find(x => x.k === o.tur);
            return `${bas}<div class="kny-satir"><span class="kny-saat">${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
                <div><b>${esc(o.kisi)}</b> · ${tur.simge} ${esc(o.islem)}${o.detay ? `<div class="kny-detay">${esc(o.detay)}</div>` : ''}</div></div>`;
        }).join('');
        govde.innerHTML = `<div class="audit-filters">
                <div class="audit-tabs">${sekme('', 'Tümü', kisinin.length)}${TURLER.map(x => sekme(x.k, `${x.simge} ${x.ad}`, kisinin.filter(o => o.tur === x.k).length)).join('')}</div>
                <div class="audit-tools">
                    <select data-alan="kisi" aria-label="Kişi"><option value="">👥 Herkes</option>${kisiler.map(a => `<option value="${esc(a)}"${a === D.kisi ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>
                    <select data-alan="gun" aria-label="Dönem">${[[1, 'Son 24 saat'], [7, 'Son 7 gün'], [30, 'Son 30 gün'], [0, 'Tüm zamanlar']].map(([v, ad]) => `<option value="${v}"${v === D.gun ? ' selected' : ''}>${ad}</option>`).join('')}</select>
                </div>
            </div>
            ${D.hata ? `<p class="kny-bos">⚠️ Girişler alınamadı: ${esc(D.hata)}</p>` : ''}
            ${satirlar || '<p class="kny-bos">Bu seçime uyan kayıt yok.</p>'}
            ${liste.length > D.adet ? `<button type="button" class="btn-secondary" data-daha style="margin-top:12px;">Daha fazla göster (${liste.length - D.adet})</button>` : ''}
            <p class="kny-not">Giriş kayıtları 30 gün saklanır. Aynı cihazda iki saatten kısa aralar tek giriş sayılır.</p>`;
    }

    window.openKimNeYapti = async function () {
        if (!sahipMi()) return;
        let m = document.getElementById('modal-kim-ne-yapti');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-kim-ne-yapti';
            m.className = 'modal hidden';
            m.innerHTML = `<div class="modal-content"><div class="modal-header"><h3>🕵️ Kim Ne Yaptı?</h3>
                <button class="close-modal" type="button" data-kapat aria-label="Kapat">&times;</button></div><div class="modal-body kny-govde"></div></div>`;
            m.addEventListener('click', (e) => {
                const tur = e.target.closest('[data-tur]');
                if (e.target === m || e.target.closest('[data-kapat]')) m.classList.add('hidden');
                else if (tur) { D.tur = tur.dataset.tur; D.adet = ILK_ADET; ciz(); }
                else if (e.target.closest('[data-daha]')) { D.adet += ILK_ADET; ciz(); }
            });
            m.addEventListener('change', (e) => {
                const alan = e.target.dataset.alan;
                if (!alan) return;
                D[alan] = alan === 'gun' ? Number(e.target.value) : e.target.value;
                D.adet = ILK_ADET;
                ciz();
            });
            document.body.appendChild(m);
        }
        m.classList.remove('hidden');
        ciz();
        try { D.oturumlar = (await window.AktifKullanicilar.kayitlariGetir()).data; D.hata = ''; }
        catch (e) { D.hata = e.message; }
        ciz();
    };

    /** Düğme yalnızca sahibin ekranına eklenir; hesap değişirse kalkar */
    function dugmeyiAyarla() {
        const var_ = document.getElementById('btn-kim-ne-yapti'), sahip = sahipMi();
        if (!sahip) [var_, document.getElementById('modal-kim-ne-yapti')].forEach(el => { if (el) el.remove(); });
        const yan = document.getElementById('btn-audit');
        if (var_ || !sahip || !yan) return;
        const b = document.createElement('button');
        b.id = 'btn-kim-ne-yapti';
        b.type = 'button';
        b.className = 'admin-tool-pill tool-audit';
        b.title = 'Kişilerin sistemde yaptıkları (yalnızca siz görürsünüz)';
        b.innerHTML = '<span class="icon" style="margin:0; margin-right:4px;">🕵️</span>Kim Ne Yaptı?';
        b.addEventListener('click', window.openKimNeYapti);
        yan.after(b);
    }
    if (typeof document !== 'undefined' && document.addEventListener) setInterval(dugmeyiAyarla, 3000);

    window.KimNeYapti = { olaylar, turBul, sahipMi, dugmeyiAyarla };
})();
