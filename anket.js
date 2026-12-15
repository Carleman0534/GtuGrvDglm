/**
 * 🗳️ ANKETLER (anket.js)
 * Herkes (giriş yapmış her profil) tek soruluk anket açabilir; bir son tarih (deadline) verilir.
 * Herkes kendi profilinin en üstündeki kutudan oy kullanır. Son tarihten sonra en çok oy alan seçenek
 * "kabul edildi" sayılır (asgari katılım sağlandıysa) ve planlama buna göre yapılır.
 *
 * Gizlilik:
 *  - Oy, kişinin adı / kimliğiyle birlikte SAKLANMAZ. Oylar rastgele anahtarlı ayrı bir listede durur:
 *      DB.anketOylari = { '<anketId>__<rastgele>': kayıt }
 *      kayıt: secenekNo | { s: secenekNo, y: 'yorum' } | { m: [secenekNo, ...], y?: 'yorum' } (çoklu seçim)
 *      (secenekNo = secenekler.length → "✍️ Benim önerim"; seçilirse yazı zorunludur ve öneri sayılır)
 *  - Kimin oy kullandığı (ne verdiği değil) yalnızca ikinci kez oy vermeyi önlemek ve hatırlatma için tutulur:
 *      DB.anketKatilim = { '<anketId>__<staffId>': true }
 *  - Ara sonuçlar, yorumlar ve öneriler son tarihe kadar kimseye (yöneticiye de) gösterilmez.
 *  - Oy değiştirilemez (kimin neye oy verdiği bilinmediği için eski oy geri alınamaz).
 * Anket tanımları: DB.anketler = { '<anketId>': { id, soru, aciklama, secenekler[], oneriAcik, cokluSecim,
 *     asgariKatilim, olusturan, olusturanId, olusturma, bitis, hatirlatma?, kapatan?, uzatma? } }
 * Yöneticinin gizlediği yorumlar: DB.anketGizliYorumlar = { '<oy anahtarı>': true } (oy sayımı değişmez).
 * Oylar düz anahtarlar olarak tutulur ki veri_koruma.js'in birleştirmesi eşzamanlı oyları kaybetmesin.
 * Son tarihe 24 saat kala oy vermemiş kişilere bildirim kutusundan bir kez hatırlatma gider.
 */
(function () {
    'use strict';

    const AYRAC = '__';
    const KAPALI_GOSTER_GUN = 14;     // sonuçlanan anket profilde 14 gün daha üstte görünür
    const EN_UZUN_GUN = 90;
    const YORUM_EN_UZUN = 300;
    const HATIRLATMA_SAAT = 24;
    const ONERI_ETIKET = '✍️ Benim önerim';

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };
    const benimId = () => { try { return localStorage.getItem('myStaffId'); } catch (e) { return null; } };
    const simdi = () => Date.now();

    function tarihYaz(iso, saatsiz) {
        const d = new Date(iso);
        if (isNaN(d)) return '';
        const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
        return `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()}` + (saatsiz ? '' : ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    }
    function kalanYaz(ms) {
        if (ms <= 0) return 'süre doldu';
        const dk = Math.ceil(ms / 60000);
        if (dk < 60) return `${dk} dk kaldı`;
        const sa = Math.floor(dk / 60);
        if (sa < 48) return `${sa} saat kaldı`;
        return `${Math.floor(sa / 24)} gün kaldı`;
    }
    function rastgele() {
        try {
            const a = new Uint32Array(2);
            (window.crypto || globalThis.crypto).getRandomValues(a);
            return a[0].toString(36) + a[1].toString(36);
        } catch (e) { return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
    }

    /** Oy kaydını çözer: { secimler: [no...], y } (eski kayıtlar yalnızca sayı) */
    function oyCoz(v) {
        if (Number.isInteger(v)) return { secimler: [v], y: '' };
        if (v && typeof v === 'object') {
            const y = typeof v.y === 'string' ? v.y : '';
            if (Number.isInteger(v.s)) return { secimler: [v.s], y };
            if (Array.isArray(v.m) && v.m.length && v.m.every(Number.isInteger)) return { secimler: [...new Set(v.m)], y };
        }
        return null;
    }
    /** Ekranda gösterilen seçenekler (öneri açıksa sonda "Benim önerim") */
    const tumSecenekler = (anket) => anket.oneriAcik ? [...anket.secenekler, ONERI_ETIKET] : anket.secenekler.slice();
    const oneriNo = (anket) => anket.oneriAcik ? anket.secenekler.length : -1;

    function anketListesi(db) {
        const a = (db && db.anketler && typeof db.anketler === 'object') ? db.anketler : {};
        return Object.values(a).filter(x => x && x.id && x.soru && Array.isArray(x.secenekler));
    }

    /**
     * Anketin durumu: { acik, sayim[], toplam (oy veren), kazanan (no | null), berabere, katilim,
     *   asgari, yetersiz, oneriKazandi, yorumlar[{ k, secimler, y, oneri, gizli }] }
     */
    function anketDurumu(anket, db, an) {
        db = db || getDB() || {};
        const t = an == null ? simdi() : an;
        const acik = t < Date.parse(anket.bitis);
        const etiketSayisi = tumSecenekler(anket).length;
        const sayim = new Array(etiketSayisi).fill(0);
        const yorumlar = [];
        let toplam = 0;
        const onek = anket.id + AYRAC;
        const gizli = db.anketGizliYorumlar || {};
        Object.entries(db.anketOylari || {}).sort((a, b) => a[0].localeCompare(b[0])).forEach(([k, v]) => {
            if (k.indexOf(onek) !== 0) return;
            const o = oyCoz(v);
            if (!o) return;
            const secimler = o.secimler.filter(s => s >= 0 && s < etiketSayisi);
            if (!secimler.length) return;
            toplam++;
            secimler.forEach(s => sayim[s]++);
            if (o.y) yorumlar.push({ k, secimler, y: o.y.slice(0, YORUM_EN_UZUN), oneri: secimler.includes(oneriNo(anket)), gizli: !!gizli[k] });
        });
        const katilim = Object.keys(db.anketKatilim || {}).filter(k => k.indexOf(onek) === 0).length;
        const asgari = Math.max(0, parseInt(anket.asgariKatilim, 10) || 0);
        const yetersiz = !acik && toplam > 0 && toplam < asgari;
        const enCok = Math.max(0, ...sayim);
        const ustler = sayim.map((n, i) => n === enCok ? i : -1).filter(i => i >= 0);
        const kazanan = (!acik && toplam > 0 && !yetersiz && ustler.length === 1) ? ustler[0] : null;
        return {
            acik, sayim, toplam, kazanan, berabere: !acik && toplam > 0 && !yetersiz && ustler.length > 1, katilim,
            asgari, yetersiz, oneriKazandi: kazanan !== null && kazanan === oneriNo(anket),
            // Yorumlar son tarihe kadar gizli (ara sonuç sızdırmasın)
            yorumlar: acik ? [] : yorumlar
        };
    }

    function oyVerdiMi(anketId, staffId, db) {
        db = db || getDB() || {};
        return !!(db.anketKatilim || {})[anketId + AYRAC + staffId];
    }

    /** Sonuçlanıp bir seçeneği kabul edilen anketler (en yeni önce): [{ anket, secenek, oran, oy, toplam }] */
    function kabulEdilenler(db, an) {
        db = db || getDB() || {};
        return anketListesi(db).map(a => {
            const d = anketDurumu(a, db, an);
            if (d.acik || d.kazanan === null || d.oneriKazandi) return null;
            return { anket: a, secenek: a.secenekler[d.kazanan], oy: d.sayim[d.kazanan], toplam: d.toplam, oran: Math.round(d.sayim[d.kazanan] / d.toplam * 100) };
        }).filter(Boolean).sort((x, y) => Date.parse(y.anket.bitis) - Date.parse(x.anket.bitis));
    }

    /** Yeni anketi doğrular: { anket } ya da { hata } */
    function anketHazirla(girdi, olusturan, an) {
        const t = an == null ? simdi() : an;
        const soru = String(girdi.soru || '').trim();
        if (soru.length < 5) return { hata: 'Soru en az 5 karakter olmalı.' };
        if (soru.length > 300) return { hata: 'Soru en fazla 300 karakter olabilir.' };
        const secenekler = String(girdi.secenekler || '').split('\n').map(s => s.trim()).filter(Boolean)
            .filter((s, i, d) => d.findIndex(x => x.toLocaleLowerCase('tr') === s.toLocaleLowerCase('tr')) === i);
        if (secenekler.length < 2) return { hata: 'En az 2 farklı seçenek yazın (her satıra bir tane).' };
        if (secenekler.length > 6) return { hata: 'En fazla 6 seçenek olabilir.' };
        if (secenekler.some(s => s.length > 120)) return { hata: 'Seçenekler en fazla 120 karakter olabilir.' };
        const bitis = Date.parse(girdi.bitis);
        if (isNaN(bitis)) return { hata: 'Son tarih seçin.' };
        if (bitis < t + 60 * 60 * 1000) return { hata: 'Son tarih en az 1 saat sonrası olmalı.' };
        if (bitis > t + EN_UZUN_GUN * 864e5) return { hata: `Son tarih en fazla ${EN_UZUN_GUN} gün sonrası olabilir.` };
        const ak = girdi.asgariKatilim == null || girdi.asgariKatilim === '' ? 0 : Number(girdi.asgariKatilim);
        if (!Number.isInteger(ak) || ak < 0 || ak > 1000) return { hata: 'Asgari katılım 0 ya da pozitif bir tam sayı olmalı.' };
        const id = 'a' + t.toString(36) + rastgele().slice(0, 6);
        return {
            anket: {
                id, soru, aciklama: String(girdi.aciklama || '').trim().slice(0, 600), secenekler,
                oneriAcik: girdi.oneriAcik !== false, cokluSecim: !!girdi.cokluSecim, asgariKatilim: ak,
                olusturan: olusturan ? olusturan.name : 'Yönetici', olusturanId: olusturan ? olusturan.id : null,
                olusturma: new Date(t).toISOString(), bitis: new Date(bitis).toISOString()
            }
        };
    }

    function kaydet() {
        window._hasLocalEdits = true;
        const db = getDB();
        if (db) db.lastUpdated = new Date().toISOString();
        if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
    }
    const bildir = (m, tip) => { if (typeof window.showToast === 'function') window.showToast(m, tip || 'info'); };

    /**
     * Oy verir. Kimlik ile oy AYRI anahtarlarda saklanır. Dönüş: true | hata metni
     * secenek: tek seçimde sayı, çoklu seçimde sayı dizisi
     */
    function oyVer(anketId, secenek, staffId, an, yorum) {
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        if (!anket) return 'Anket bulunamadı.';
        if (staffId == null || staffId === '') return 'Oy vermek için profilinize giriş yapın.';
        if (!anketDurumu(anket, db, an).acik) return 'Bu anketin süresi doldu.';
        const n = tumSecenekler(anket).length;
        const gecerli = (s) => Number.isInteger(s) && s >= 0 && s < n;
        let secimler;
        if (anket.cokluSecim) {
            const dizi = Array.isArray(secenek) ? secenek : [secenek];
            secimler = [...new Set(dizi)].sort((a, b) => a - b);
            if (!secimler.length || !secimler.every(gecerli)) return 'Geçersiz seçenek.';
        } else {
            if (!gecerli(secenek)) return 'Geçersiz seçenek.';
            secimler = [secenek];
        }
        const y = String(yorum == null ? '' : yorum).replace(/\s+/g, ' ').trim();
        if (y.length > YORUM_EN_UZUN) return `Yorum en fazla ${YORUM_EN_UZUN} karakter olabilir.`;
        if (secimler.includes(oneriNo(anket)) && y.length < 3) return 'Önerinizi yazın.';
        if (oyVerdiMi(anketId, staffId, db)) return 'Bu ankette zaten oy kullandınız.';
        if (!db.anketOylari || typeof db.anketOylari !== 'object') db.anketOylari = {};
        if (!db.anketKatilim || typeof db.anketKatilim !== 'object') db.anketKatilim = {};
        let k;
        do { k = anketId + AYRAC + rastgele(); } while (db.anketOylari[k] !== undefined);
        if (anket.cokluSecim) db.anketOylari[k] = y ? { m: secimler, y } : { m: secimler };
        else db.anketOylari[k] = y ? { s: secimler[0], y } : secimler[0];
        db.anketKatilim[anketId + AYRAC + staffId] = true;
        try { localStorage.setItem(`anketOyum_${staffId}_${anketId}`, JSON.stringify(secimler)); } catch (e) { /* yalnızca bu cihazda hatırlatma */ }
        return true;
    }

    // ------------------------------------------------------------------ Hatırlatma
    /**
     * Son tarihe 24 saat (ya da daha az) kalan açık anketlerde oy vermemiş kişilere bir kez bildirim.
     * Bildirim kimliği ankete özgü olduğu için iki sekme aynı anda çalışsa da tekrar gitmez.
     * Dönüş: gönderilen bildirim sayısı (değişiklik varsa çağıran kaydeder).
     */
    function hatirlatmaKontrol(db, an) {
        db = db || getDB();
        if (!db) return 0;
        const t = an == null ? simdi() : an;
        let degisti = 0;
        anketListesi(db).forEach(a => {
            const kalan = Date.parse(a.bitis) - t;
            if (kalan <= 0 || kalan > HATIRLATMA_SAAT * 3600e3 || a.hatirlatma) return;
            const bcId = `bc_anket_${a.id}_${Date.parse(a.bitis)}`;
            if (!Array.isArray(db.adminBroadcasts)) db.adminBroadcasts = [];
            const hedef = (db.staff || []).filter(s => s && s.id != null && !oyVerdiMi(a.id, s.id, db)).map(s => String(s.id));
            a.hatirlatma = new Date(t).toISOString();
            degisti++;
            if (!hedef.length || db.adminBroadcasts.some(b => b && b.id === bcId)) return;
            db.adminBroadcasts.unshift({
                id: bcId, title: '🗳️ Anket için son 24 saat',
                message: `"${a.soru}" anketi ${tarihYaz(a.bitis)} tarihinde kapanıyor ve henüz oy kullanmadınız. Profilim sayfasının en üstünden anonim olarak oy verebilirsiniz.`,
                priority: 'normal', target: hedef, pushToDevice: true, senderName: 'Anket sistemi', senderRole: 'admin', kaynak: 'anket',
                createdAt: new Date(t).toISOString(), timestamp: t
            });
        });
        return degisti;
    }

    // ------------------------------------------------------------------ Yönetici işlemleri
    function anketSil(anketId) {
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        if (!anket) return;
        const d = anketDurumu(anket, db);
        const sahibi = String(anket.olusturanId) === String(benimId());
        if (!yonetici() && !(sahibi && d.katilim === 0)) { bildir('Anketi yalnızca yönetici ya da (henüz oy yokken) açan kişi silebilir.', 'error'); return; }
        if (!confirm(`"${anket.soru}" anketi ve ${d.katilim} oy silinsin mi?`)) return;
        delete db.anketler[anketId];
        const onek = anketId + AYRAC;
        ['anketOylari', 'anketKatilim'].forEach(alan => Object.keys(db[alan] || {}).forEach(k => { if (k.indexOf(onek) === 0) delete db[alan][k]; }));
        Object.keys(db.anketGizliYorumlar || {}).forEach(k => { if (k.indexOf(onek) === 0) delete db.anketGizliYorumlar[k]; });
        if (typeof window.logAction === 'function') window.logAction(yonetici() ? 'admin' : 'user', 'Anket Silindi', anket.soru);
        kaydet();
        anketKutusuCiz();
        bildir('Anket silindi.', 'success');
    }

    /** Süreyi gün olarak uzatır (yalnızca açık anket, yönetici). Dönüş: true | hata metni */
    function sureUzat(anketId, gun, an) {
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        if (!anket) return 'Anket bulunamadı.';
        const t = an == null ? simdi() : an;
        if (Date.parse(anket.bitis) <= t) return 'Sonuçlanmış anket uzatılamaz.';
        const g = Number(gun);
        if (!Number.isInteger(g) || g < 1 || g > 30) return 'Uzatma 1–30 gün olmalı.';
        const yeni = Date.parse(anket.bitis) + g * 864e5;
        if (yeni > t + EN_UZUN_GUN * 864e5) return `Son tarih en fazla ${EN_UZUN_GUN} gün sonrası olabilir.`;
        anket.uzatma = (anket.uzatma || 0) + g;
        anket.bitis = new Date(yeni).toISOString();
        delete anket.hatirlatma;      // yeni son tarihten 24 saat önce yeniden hatırlatılır
        return true;
    }

    /** Anketi şimdi kapatır (yönetici). */
    function erkenKapat(anketId, an) {
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        if (!anket) return 'Anket bulunamadı.';
        const t = an == null ? simdi() : an;
        if (Date.parse(anket.bitis) <= t) return 'Anket zaten sonuçlanmış.';
        anket.ilkBitis = anket.ilkBitis || anket.bitis;
        anket.bitis = new Date(t).toISOString();
        anket.kapatan = 'Yönetici';
        return true;
    }

    function uzatUI(anketId) {
        if (!yonetici()) return;
        const g = prompt('Süre kaç gün uzatılsın? (1–30)', '3');
        if (g == null) return;
        const r = sureUzat(anketId, parseInt(g, 10));
        if (r !== true) { bildir(r, 'error'); return; }
        const a = getDB().anketler[anketId];
        if (typeof window.logAction === 'function') window.logAction('admin', 'Anket Uzatıldı', `${a.soru} → ${tarihYaz(a.bitis)}`);
        kaydet(); anketKutusuCiz();
        bildir(`⏩ Yeni son tarih: ${tarihYaz(a.bitis)}`, 'success');
    }
    function kapatUI(anketId) {
        if (!yonetici()) return;
        const a = getDB().anketler[anketId];
        if (!a || !confirm(`"${a.soru}" anketi şimdi kapatılsın mı?\n\nSonuç hemen açıklanır ve bundan sonra oy verilemez.`)) return;
        const r = erkenKapat(anketId);
        if (r !== true) { bildir(r, 'error'); return; }
        if (typeof window.logAction === 'function') window.logAction('admin', 'Anket Erken Kapatıldı', a.soru);
        kaydet(); anketKutusuCiz();
        bildir('⏹ Anket kapatıldı.', 'success');
    }
    function yorumGizle(oyAnahtari) {
        if (!yonetici()) return;
        const db = getDB();
        if (!db.anketGizliYorumlar || typeof db.anketGizliYorumlar !== 'object') db.anketGizliYorumlar = {};
        if (db.anketGizliYorumlar[oyAnahtari]) delete db.anketGizliYorumlar[oyAnahtari];
        else {
            if (!confirm('Bu yorum herkesten gizlensin mi? (Oy sayımı değişmez; istediğiniz zaman yeniden gösterebilirsiniz.)')) return;
            db.anketGizliYorumlar[oyAnahtari] = true;
        }
        if (typeof window.logAction === 'function') window.logAction('admin', 'Anket Yorumu', db.anketGizliYorumlar[oyAnahtari] ? 'Bir yorum gizlendi' : 'Bir yorum yeniden gösterildi');
        kaydet(); anketKutusuCiz();
    }

    // ------------------------------------------------------------------ Görünüm
    function benimSecimim(staffId, anketId) {
        try {
            const v = localStorage.getItem(`anketOyum_${staffId}_${anketId}`);
            if (v == null) return null;
            const p = JSON.parse(v);
            return Array.isArray(p) ? p : (Number.isInteger(p) ? [p] : null);
        } catch (e) { return null; }
    }

    function kartHtml(anket, db, staffId) {
        const d = anketDurumu(anket, db);
        const etiketler = tumSecenekler(anket);
        const verdi = staffId != null && oyVerdiMi(anket.id, staffId, db);
        const benim = benimSecimim(staffId, anket.id);
        const personelSayisi = (db.staff || []).length;
        const sahibi = String(anket.olusturanId) === String(staffId);
        const silinebilir = yonetici() || (sahibi && d.katilim === 0);
        const aid = esc(anket.id);
        const etiketYaz = [anket.cokluSecim ? '☑️ çoklu seçim' : '', d.asgari ? `asgari katılım ${d.asgari} kişi` : '', anket.uzatma ? `${anket.uzatma} gün uzatıldı` : '', anket.kapatan ? 'yönetici erken kapattı' : ''].filter(Boolean).join(' · ');
        const ust = `<div class="anket-ust">
            <span class="anket-durum ${d.acik ? 'acik' : 'kapali'}">${d.acik ? `🟢 Açık · ${kalanYaz(Date.parse(anket.bitis) - simdi())}` : '🔒 Sonuçlandı'}</span>
            <span class="anket-meta">${esc(anket.olusturan)} açtı · son tarih ${esc(tarihYaz(anket.bitis))} · ${d.katilim}${personelSayisi ? ` / ${personelSayisi}` : ''} kişi oy kullandı${etiketYaz ? ` · ${esc(etiketYaz)}` : ''}</span>
            ${yonetici() && d.acik ? `<button type="button" class="anket-yon-btn" title="Son tarihi uzat" onclick="Anket.uzat('${aid}')">⏩ Uzat</button><button type="button" class="anket-yon-btn" title="Anketi şimdi kapat ve sonucu açıkla" onclick="Anket.kapat('${aid}')">⏹ Kapat</button>` : ''}
            ${silinebilir ? `<button type="button" class="anket-sil" title="Anketi sil" aria-label="Anketi sil" onclick="Anket.sil('${aid}')">🗑️</button>` : ''}
        </div>`;
        const baslik = `<h4 class="anket-soru">${esc(anket.soru)}</h4>${anket.aciklama ? `<p class="anket-aciklama">${esc(anket.aciklama)}</p>` : ''}`;
        let govde;
        if (d.acik) {
            const katilimNotu = d.asgari && d.katilim < d.asgari ? `<p class="anket-not">👥 Sonucun geçerli olması için en az ${d.asgari} kişinin oy kullanması gerekiyor (şu an ${d.katilim}).</p>` : '';
            if (verdi) {
                const secYazi = benim && benim.every(i => etiketler[i] !== undefined) ? benim.map(i => etiketler[i]).join(', ') : '';
                govde = `<p class="anket-oy-tamam">✅ Oyunuzu kullandınız${secYazi ? ` (<b>${esc(secYazi)}</b>, bunu yalnızca bu cihazda siz görürsünüz)` : ''}. Sonuçlar son tarihte açıklanır.</p>${katilimNotu}`;
            } else if (yonetici()) {
                govde = `<p class="anket-not">👑 Yönetici görünümünde oy kullanılamaz (başkası adına oy verilmesin diye). Kendi oyunuz için kişisel şifrenizle normal girişte oy verin. Ara sonuçlar son tarihe kadar gizli.</p>${katilimNotu}`;
            } else if (staffId == null) {
                govde = `<p class="anket-not">Oy vermek için profilinize giriş yapın.</p>`;
            } else {
                const tip = anket.cokluSecim ? 'checkbox' : 'radio';
                govde = `<form class="anket-oy-form" data-anket="${aid}" onsubmit="event.preventDefault(); Anket.oyla('${aid}')" onchange="Anket.secimDegisti('${aid}')">
                    ${anket.cokluSecim ? '<p class="anket-not">☑️ Birden fazla seçenek işaretleyebilirsiniz.</p>' : ''}
                    <div class="anket-secenekler" role="${anket.cokluSecim ? 'group' : 'radiogroup'}" aria-label="Seçenekler">${etiketler.map((s, i) =>
                        `<label class="anket-secenek ${i === oneriNo(anket) ? 'anket-oneri-secenek' : ''}"><input type="${tip}" name="anket-${aid}" value="${i}"><span>${esc(s)}</span></label>`).join('')}</div>
                    <textarea class="anket-yorum" id="anket-yorum-${aid}" rows="2" maxlength="${YORUM_EN_UZUN}" placeholder="💬 Yorum (isteğe bağlı): neden bu seçeneği seçtiniz?"></textarea>
                    <div class="anket-oy-alt"><button type="submit" class="btn-primary anket-gonder" disabled>Oyu gönder</button>
                    <span class="anket-not">🔒 Oyunuz ve yorumunuz anonimdir: kimse (yönetici dahil) kimin neye oy verdiğini göremez. Oy değiştirilemez. Ara sonuçlar ve yorumlar son tarihte açıklanır.</span></div>
                </form>${katilimNotu}`;
            }
        } else {
            const satirlar = etiketler.map((s, i) => {
                const y = d.toplam ? Math.round(d.sayim[i] / d.toplam * 100) : 0;
                return `<div class="anket-sonuc ${d.kazanan === i ? 'kazanan' : ''}"><div class="anket-sonuc-ust"><span>${d.kazanan === i ? '✅ ' : ''}${esc(s)}</span><b>${d.sayim[i]} oy · %${y}</b></div><div class="anket-cubuk"><span style="width:${y}%"></span></div></div>`;
            }).join('');
            const karar = d.toplam === 0 ? '⚪ Hiç oy kullanılmadı; kural kabul edilmedi.'
                : d.yetersiz ? `⚪ Yetersiz katılım: ${d.toplam} kişi oy kullandı, en az ${d.asgari} gerekiyordu. Kural kabul edilmedi.`
                    : d.berabere ? '⚖️ Oylar eşit çıktı; karar yöneticiye kaldı.'
                        : d.oneriKazandi ? '✍️ En çok "kendi önerim" seçildi: hazır seçeneklerin hiçbiri kabul edilmedi. Aşağıdaki öneriler incelenip yönetici karar verir (gerekirse yeni anket açılır).'
                            : `📌 Kabul edildi: <b>${esc(etiketler[d.kazanan])}</b>. Planlama bundan sonra buna göre yapılır.`;
            const yorumLi = (x, etiketli) => {
                const gizliMetin = '<em class="anket-gizli">(yönetici tarafından gizlendi)</em>';
                const metin = x.gizli ? (yonetici() ? `<s>${esc(x.y)}</s> ${gizliMetin}` : gizliMetin) : esc(x.y);
                const dugme = yonetici() ? ` <button type="button" class="anket-yon-btn anket-gizle" onclick="Anket.yorumGizle('${esc(x.k)}')">${x.gizli ? '👁️ Göster' : '🙈 Gizle'}</button>` : '';
                const etiket = etiketli ? `<span class="anket-yorum-etiket">${esc(x.secimler.filter(s => s !== oneriNo(anket)).map(s => etiketler[s]).join(', '))}</span> ` : '';
                return `<li>${etiket}${metin}${dugme}</li>`;
            };
            const oneriler = d.yorumlar.filter(x => x.oneri);
            const yorumlar = d.yorumlar.filter(x => !x.oneri);
            const liste = (bas, dizi, etiketli, acikMi) => dizi.length ? `<details class="anket-yorumlar" ${acikMi ? 'open' : ''}><summary>${bas} (${dizi.length})</summary><ul>${dizi.map(x => yorumLi(x, etiketli)).join('')}</ul></details>` : '';
            govde = `<div class="anket-karar">${karar}</div>${satirlar}${liste('✍️ Öneriler', oneriler, false, true)}${liste('💬 Yorumlar', yorumlar, true, false)}`;
        }
        return `<article class="anket-kart ${d.acik ? (verdi ? 'oy-verildi' : 'bekliyor') : 'sonuclandi'}">${ust}${baslik}${govde}</article>`;
    }

    function kurallarHtml(db) {
        const k = kabulEdilenler(db);
        if (!k.length) return '';
        return `<details class="anket-kurallar"><summary>📜 Anketle kabul edilen kurallar (${k.length})</summary><ol>${k.map(x =>
            `<li><b>${esc(x.secenek)}</b> <span class="anket-kural-soru">← ${esc(x.anket.soru)}</span><span class="anket-kural-meta">${esc(tarihYaz(x.anket.bitis, true))} · %${x.oran} (${x.oy} / ${x.toplam} oy)</span></li>`).join('')}</ol></details>`;
    }

    function anketKutusuCiz() {
        const kutu = document.getElementById('anket-kutusu');
        if (!kutu) return;
        const db = getDB();
        if (!db) return;
        const staffId = benimId();
        // Hatırlatmalar: yalnızca giriş yapmış kullanıcının sekmesi gönderir (misafir ziyareti veri yazmasın)
        if ((staffId != null || yonetici()) && hatirlatmaKontrol(db)) kaydet();
        const t = simdi();
        const hepsi = anketListesi(db).sort((a, b) => Date.parse(a.bitis) - Date.parse(b.bitis));
        const acik = hepsi.filter(a => Date.parse(a.bitis) > t);
        const yeniKapanan = hepsi.filter(a => Date.parse(a.bitis) <= t && t - Date.parse(a.bitis) < KAPALI_GOSTER_GUN * 864e5).reverse();
        const eski = hepsi.filter(a => t - Date.parse(a.bitis) >= KAPALI_GOSTER_GUN * 864e5).reverse();
        const bekleyen = staffId == null || yonetici() ? 0 : acik.filter(a => !oyVerdiMi(a.id, staffId, db)).length;
        kutu.classList.remove('hidden');
        kutu.innerHTML = `
            <div class="anket-baslik">
                <h3>🗳️ Anketler ${bekleyen ? `<span class="anket-rozet" title="Oy vermediğiniz açık anket">${bekleyen} oy bekliyor</span>` : ''}</h3>
                <button type="button" class="btn-primary anket-yeni" onclick="Anket.yeni()">＋ Anket aç</button>
            </div>
            ${!acik.length && !yeniKapanan.length ? `<p class="anket-bos">Şu an açık anket yok. Sistemde değişmesini istediğiniz bir kural varsa anket açıp herkesin oyuna sunabilirsiniz.</p>` : ''}
            <div class="anket-liste">${acik.map(a => kartHtml(a, db, staffId)).join('')}${yeniKapanan.map(a => kartHtml(a, db, staffId)).join('')}</div>
            ${eski.length ? `<details class="anket-gecmis"><summary>Geçmiş anketler (${eski.length})</summary><div class="anket-liste">${eski.map(a => kartHtml(a, db, staffId)).join('')}</div></details>` : ''}
            ${kurallarHtml(db)}`;
    }

    function yeniAnketPenceresi() {
        const staffId = benimId();
        const db = getDB();
        if (!db) return;
        if (!yonetici() && staffId == null) { bildir('Anket açmak için profilinize giriş yapın.', 'error'); return; }
        let m = document.getElementById('modal-anket-yeni');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-anket-yeni';
            m.className = 'modal';
            document.body.appendChild(m);
            m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
        }
        const v = new Date(simdi() + 7 * 864e5);
        v.setHours(17, 0, 0, 0);
        const yerel = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const kisi = (db.staff || []).length;
        const varsayilanAsgari = Math.ceil(kisi / 2);
        m.innerHTML = `<div class="modal-content" style="max-width:560px;">
            <div class="modal-header"><h3>🗳️ Yeni anket</h3><button class="close-modal" aria-label="Kapat" onclick="document.getElementById('modal-anket-yeni').classList.add('hidden')">&times;</button></div>
            <form id="anket-form" class="anket-form">
                <label>Soru<input type="text" id="anket-soru" maxlength="300" required placeholder="Ör. Cuma 17:00 sonrası sınavlarda katsayı 2 olsun mu?"></label>
                <label>Açıklama <small>(isteğe bağlı)</small><textarea id="anket-aciklama" rows="2" maxlength="600" placeholder="Neden öneriyorsunuz? Kabul edilirse ne değişir?"></textarea></label>
                <label>Seçenekler <small>(her satıra bir tane, 2–6)</small><textarea id="anket-secenekler" rows="3">Evet\nHayır</textarea></label>
                <label class="anket-onay-kutu"><input type="checkbox" id="anket-oneri" checked> <span>✍️ "Benim önerim" seçeneği olsun <small>(oy veren kendi önerisini yazabilir)</small></span></label>
                <label class="anket-onay-kutu"><input type="checkbox" id="anket-coklu"> <span>☑️ Birden fazla seçenek işaretlenebilsin <small>(ör. "hangi günler uygun?")</small></span></label>
                <div class="anket-form-satir">
                    <label>Son tarih<input type="datetime-local" id="anket-bitis" value="${yerel(v)}" min="${yerel(new Date(simdi() + 3600e3))}" max="${yerel(new Date(simdi() + EN_UZUN_GUN * 864e5))}" required></label>
                    <label>Asgari katılım <small>(kişi; ${kisi} kişiden)</small><input type="number" id="anket-asgari" min="0" max="${Math.max(kisi, 1000)}" step="1" value="${varsayilanAsgari}"></label>
                </div>
                <p class="anket-not">Son tarihten sonra en çok oy alan seçenek kabul edilmiş sayılır; asgari katılım sağlanmazsa kural kabul edilmez. Son 24 saatte oy vermeyenlere hatırlatma gider. Oylar ve yorumlar anonimdir; ara sonuçlar son tarihe kadar kimseye gösterilmez. Anketi açanın adı görünür.</p>
                <div id="anket-hata" class="kota-hata" role="alert"></div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                    <button type="button" class="btn-secondary" onclick="document.getElementById('modal-anket-yeni').classList.add('hidden')">Vazgeç</button>
                    <button type="submit" class="btn-primary">Anketi aç</button>
                </div>
            </form></div>`;
        m.querySelector('#anket-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const staff = (db.staff || []).find(s => String(s.id) === String(staffId));
            const asgariMetin = document.getElementById('anket-asgari').value.trim();
            const sonuc = anketHazirla({
                soru: document.getElementById('anket-soru').value,
                aciklama: document.getElementById('anket-aciklama').value,
                secenekler: document.getElementById('anket-secenekler').value,
                bitis: document.getElementById('anket-bitis').value,
                oneriAcik: document.getElementById('anket-oneri').checked,
                cokluSecim: document.getElementById('anket-coklu').checked,
                asgariKatilim: asgariMetin === '' ? 0 : Number(asgariMetin)
            }, yonetici() ? null : staff);
            if (sonuc.hata) { document.getElementById('anket-hata').textContent = sonuc.hata; return; }
            if (!db.anketler || typeof db.anketler !== 'object') db.anketler = {};
            db.anketler[sonuc.anket.id] = sonuc.anket;
            if (typeof window.logAction === 'function') window.logAction(yonetici() ? 'admin' : 'user', 'Anket Açıldı', `${sonuc.anket.olusturan}: ${sonuc.anket.soru}`);
            kaydet();
            m.classList.add('hidden');
            anketKutusuCiz();
            bildir('🗳️ Anket açıldı; herkes profilinin en üstünde görecek.', 'success');
        });
        m.classList.remove('hidden');
        setTimeout(() => { const s = document.getElementById('anket-soru'); if (s) s.focus(); }, 50);
    }

    function formSecimleri(form) {
        return [...form.querySelectorAll('input[type=radio]:checked, input[type=checkbox]:checked')].map(x => Number(x.value));
    }

    /** Seçim değişince: öneri seçildiyse yorum kutusu "önerinizi yazın" olur; gönder düğmesi açılır */
    function secimDegisti(anketId) {
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        const form = document.querySelector(`form.anket-oy-form[data-anket="${anketId}"]`);
        if (!anket || !form) return;
        const sec = formSecimleri(form);
        const oneri = sec.includes(oneriNo(anket));
        const ta = form.querySelector('.anket-yorum');
        ta.placeholder = oneri ? '✍️ Önerinizi yazın (zorunlu): hangi kural / düzen olsun?' : '💬 Yorum (isteğe bağlı): neden bu seçeneği seçtiniz?';
        ta.classList.toggle('zorunlu', oneri);
        form.querySelector('.anket-gonder').disabled = !sec.length;
        if (oneri) ta.focus();
    }

    function oyla(anketId, secenekVer) {
        if (yonetici()) { bildir('Yönetici görünümünde oy kullanılamaz.', 'error'); return; }
        const db = getDB();
        const anket = db && db.anketler && db.anketler[anketId];
        if (!anket) return;
        const form = document.querySelector(`form.anket-oy-form[data-anket="${anketId}"]`);
        const secimler = secenekVer != null ? [].concat(secenekVer) : (form ? formSecimleri(form) : []);
        if (!secimler.length) { bildir('Bir seçenek işaretleyin.', 'error'); return; }
        const yorum = form ? form.querySelector('.anket-yorum').value.trim() : '';
        const oneri = secimler.includes(oneriNo(anket));
        if (oneri && yorum.length < 3) { bildir('Önerinizi yazın.', 'error'); return; }
        const etiketler = tumSecenekler(anket);
        if (!confirm(`Oyunuz: "${secimler.map(i => etiketler[i]).join('", "')}"${yorum ? `\n${oneri ? 'Öneriniz' : 'Yorumunuz'}: "${yorum}"` : ''}\n\nOy anonimdir ve sonradan değiştirilemez. Onaylıyor musunuz?`)) return;
        const r = oyVer(anketId, anket.cokluSecim ? secimler : secimler[0], benimId(), undefined, yorum);
        if (r !== true) { bildir(r, 'error'); anketKutusuCiz(); return; }
        kaydet();
        anketKutusuCiz();
        bildir('✅ Oyunuz kaydedildi.', 'success');
    }

    // Profil her çizildiğinde anket kutusu da yenilenir
    function profilBagla() {
        const eski = window.renderProfile;
        if (typeof eski !== 'function' || eski.__anket) return;
        const sar = function () { const r = eski.apply(this, arguments); try { anketKutusuCiz(); } catch (e) { console.warn('Anket kutusu çizilemedi', e); } return r; };
        sar.__anket = true;
        window.renderProfile = sar;
    }
    if (typeof window !== 'undefined') {
        window.Anket = {
            anketDurumu, oyVerdiMi, anketHazirla, oyVer, kabulEdilenler, hatirlatmaKontrol, sureUzat, erkenKapat,
            ciz: anketKutusuCiz, yeni: yeniAnketPenceresi, oyla, secimDegisti, sil: anketSil,
            uzat: uzatUI, kapat: kapatUI, yorumGizle, AYRAC
        };
        profilBagla();
        if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('DOMContentLoaded', () => { profilBagla(); anketKutusuCiz(); });
        // Açık sekmede kalan süre / sonuçlanma / hatırlatma kendiliğinden güncellensin
        setInterval(() => { try { const k = document.getElementById('anket-kutusu'); if (k && k.offsetParent !== null) anketKutusuCiz(); } catch (e) { /* sessiz */ } }, 60 * 1000);
    }
})();
