/**
 * 📄 DERS PROGRAMI PDF OKUYUCU (ders_programi_okuyucu.js)
 *
 * Bölümlerin haftalık ders programı PDF'lerini okuyup Derslik Planlayıcı'nın haftalık doluluk
 * kayıtlarına (DB.weeklyRoomBlocks) çevirir. İki biçim tanınır:
 *   1) Izgara (tablo): üstte gün başlıkları (Pazartesi … Cuma), solda saat dilimleri (08:30-09:20 …),
 *      hücrede ders kodu / adı / hoca / derslik. Art arda gelen aynı ders + derslik tek blok olur.
 *   2) Liste: "Ders Kodu | Ders Adı | Öğretim Üyesi | Günü | Saati (| Derslik)" satırları.
 * Sayfa notları ("MATH 435 dersi 15.00'te başlayacaktır") uyarı olarak döner ve başlangıcı düzeltir.
 * Yalnızca metin katmanı olan PDF'ler okunur (taranmış / resim PDF okunamaz).
 *
 * Ayrıştırma (programiAyristir) saf fonksiyondur: pdf.js getTextContent öğelerinden üretilen
 * { str, x, y, w, h } listesiyle çalışır; Node testlerinde de kullanılır.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.DersProgramiOkuyucu = Object.assign(root.DersProgramiOkuyucu || {}, api);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    const GUNLER = { pazartesi: 1, sali: 2, carsamba: 3, persembe: 4, cuma: 5, cumartesi: 6, pazar: 7, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5 };
    const GUN_ADLARI = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
    const KOD_RE = /^([A-ZÇĞİÖŞÜ]{2,5})\s*-?\s*(\d{3,4}[A-Z]?)\s*(?:[-–]?\s*\d{1,2})?(?:\s*-?\s*\((?:UYG|LAB|UYGULAMA|PS)\))?/;
    const HOCA_RE = /^(Prof\.?|Doç\.?|Doc\.?|Dr\.?|Öğr\.?|Ogr\.?|Arş\.?|Ars\.?|Araş\.?|Öğretim Elemanı)/i;
    const DERSLIK_RE = /(amfi|derslik|salon|lab|labç|laboratuvar|online|çevrim\s*içi|uzaktan|^z\s*-?\d|\bd\s*-?\d{1,2}\b|sınıf|sinif|atölye|stüdyo|kongre)/i;
    const ONLINE_RE = /^(online|çevrim\s*içi|cevrimici|uzaktan|uzem)$/i;

    const ascii = (s) => String(s == null ? '' : s).toLocaleLowerCase('tr-TR')
        .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
    const pad = (n) => String(n).padStart(2, '0');
    const dk = (t) => { const m = String(t || '').match(/(\d{1,2})[:.](\d{2})/); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : NaN; };
    const ss = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    const merkezX = (it) => it.x + (it.w || 0) / 2;

    /** Aynı satırdaki (y farkı ≤ tol) öğeleri soldan sağa birleştirir; "-" ve "(" parçalarını boşluksuz bağlar */
    function satirlaraBol(items, tol = 2.5) {
        const sirali = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
        const satirlar = [];
        sirali.forEach(it => {
            const s = satirlar.find(r => Math.abs(r.y - it.y) <= tol);
            if (s) s.items.push(it); else satirlar.push({ y: it.y, items: [it] });
        });
        satirlar.forEach(r => {
            r.items.sort((a, b) => a.x - b.x);
            let metin = '', sonBitis = null;
            r.items.forEach(it => {
                const p = String(it.str).trim();
                if (!p) return;
                // PDF bazen bir kelimeyi parçalara böler ("Me" + "rkez"): aralarında boşluk yoksa bitişik yazılır
                const bitisik = sonBitis !== null && it.w && (it.x - sonBitis) < Math.max(0.6, (it.h || 8) * 0.12) && !/\s$/.test(it.str) && /[\wÇĞİÖŞÜçğıöşü]$/.test(metin) && /^[\wÇĞİÖŞÜçğıöşü]/.test(p);
                if (!metin) metin = p;
                else if (bitisik || p === '-' || p === '–' || metin.endsWith('-') || metin.endsWith('(') || /^[)\].,]/.test(p)) metin += p;
                else metin += ' ' + p;
                sonBitis = it.w ? it.x + it.w : null;
            });
            r.metin = metin.replace(/\s+/g, ' ').trim();
        });
        return satirlar.filter(r => r.metin).sort((a, b) => b.y - a.y);
    }

    /** "08:30-09:20", "08:30 - 09:20", "09.30-12.20" → { bas, bit } (dakika) */
    function saatAraligi(metin) {
        const m = String(metin || '').match(/(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})/);
        if (!m) return null;
        const bas = parseInt(m[1], 10) * 60 + parseInt(m[2], 10), bit = parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
        return bit > bas ? { bas, bit } : null;
    }

    function gunNo(metin) {
        const k = ascii(metin).replace(/[^a-z]/g, '');
        return GUNLER[k] || null;
    }

    /** Sayfa başlığından dönem / sınıf bilgisi */
    function sayfaBilgisi(satirlar) {
        const ust = satirlar.slice(0, 8).map(s => s.metin).join(' ');
        const a = ascii(ust);
        const donem = /bahar|spring/.test(a) ? 'Bahar' : (/guz|fall|autumn/.test(a) ? 'Güz' : (/yaz|summer/.test(a) ? 'Yaz' : null));
        const yil = (ust.match(/(20\d{2})\s*[-–]\s*(20\d{2})/) || [])[0] || null;
        const sinifM = a.match(/(\d)\s*\.\s*sinif/) || a.match(/(\d)(?:st|nd|rd|th)\s*(?:year|grade)/);
        const lisansustu = /lisansustu|yuksek lisans|doktora|graduate|anabilim dali/.test(a);
        return { donem, yil: yil ? yil.replace(/\s+/g, '').replace('–', '-') : null, sinif: sinifM ? parseInt(sinifM[1], 10) : (lisansustu ? 'Lisansüstü' : null) };
    }

    /** Hücre satırlarını ders kodu / adı / hoca / derslik olarak yorumlar */
    function hucreYorumla(metinler) {
        const s = metinler.filter(Boolean);
        if (!s.length) return null;
        const kodIdx = s.findIndex(x => KOD_RE.test(x));
        if (kodIdx < 0) return null;
        const kodHam = s[kodIdx].match(KOD_RE)[0];
        const kod = kodHam.replace(/\s+/g, ' ').replace(/\s*-\s*\(/, ' (').replace(/^([A-ZÇĞİÖŞÜ]{2,5})\s*(\d)/, '$1 $2').trim();
        let derslik = '';
        let son = s.length - 1;
        if (son > kodIdx && (DERSLIK_RE.test(s[son]) && !HOCA_RE.test(s[son]))) { derslik = s[son]; son--; }
        const kalan = s.slice(kodIdx + 1, son + 1);
        // Kod satırında kodun devamı ders adı olabilir ("PHYS113-(UYG) Physics ...")
        const kodSatiriDevami = s[kodIdx].slice(kodHam.length).trim();
        const hocaIdx = kalan.findIndex(x => HOCA_RE.test(x));
        const adParca = hocaIdx >= 0 ? kalan.slice(0, hocaIdx) : kalan;
        const hocaParca = hocaIdx >= 0 ? kalan.slice(hocaIdx) : [];
        const ad = [kodSatiriDevami, ...adParca].filter(Boolean).join(' ').trim();
        return { kod, ad, hoca: hocaParca.join(' ').trim(), derslik: derslik.trim(), online: ONLINE_RE.test(derslik.trim()) };
    }

    /** Sayfa notları: "MATH 435 dersi 15.00'te başlayacaktır" */
    function notlariBul(satirlar) {
        const notlar = [];
        satirlar.forEach(r => {
            if (!/^not\b|^\*|başlayacak|baslayacak|bitecek|iptal|yapılmayacak/i.test(r.metin)) return;
            const m = r.metin.match(/([A-ZÇĞİÖŞÜ]{2,5}\s*\d{3,4})\s+dersi\s+(\d{1,2})[:.](\d{2})['’]?\s*(?:te|ta|de|da)?\s+başla/i);
            notlar.push({ metin: r.metin, kod: m ? m[1].replace(/\s+/g, ' ').replace(/^([A-ZÇĞİÖŞÜ]+)\s*(\d)/, '$1 $2') : null, bas: m ? parseInt(m[2], 10) * 60 + parseInt(m[3], 10) : null });
        });
        return notlar;
    }

    // ------------------------------------------------------------------ Izgara biçimi
    function izgaraAyristir(items, satirlar, bilgi, sayfaNo) {
        // Gün başlıkları: aynı satırda en az 3 gün adı
        const gunSatiri = satirlar.find(r => r.items.filter(it => gunNo(it.str)).length >= 3);
        if (!gunSatiri) return null;
        const basliklar = gunSatiri.items.filter(it => gunNo(it.str)).map(it => ({ gun: gunNo(it.str), x: merkezX(it) })).sort((a, b) => a.x - b.x);
        // Saat satırları: başlık satırının altında, solda saat aralığı yazan satırlar
        const ilkGunSol = basliklar[0].x - (basliklar.length > 1 ? (basliklar[1].x - basliklar[0].x) / 2 : 60);
        const saatSatirlari = satirlar
            .filter(r => r.y < gunSatiri.y - 1)
            .map(r => {
                const sol = r.items.filter(it => merkezX(it) < ilkGunSol);
                const aralik = saatAraligi(satirlaraBol(sol, 1)[0] ? sol.sort((a, b) => a.x - b.x).map(i => i.str).join('') : '');
                return aralik ? { y: r.y, ...aralik } : null;
            })
            .filter(Boolean)
            .sort((a, b) => b.y - a.y);
        if (saatSatirlari.length < 2) return null;

        // Sütun ve satır sınırları (orta noktalar)
        const sutunSiniri = (x) => {
            if (x < ilkGunSol) return null;
            let en = null, fark = Infinity;
            basliklar.forEach(b => { const f = Math.abs(x - b.x); if (f < fark) { fark = f; en = b.gun; } });
            return en;
        };
        // Son satırın alt sınırı: tipik satır yüksekliği kadar (sayfa altındaki notlar hücreye karışmasın)
        const araliklar = saatSatirlari.slice(1).map((s, i) => saatSatirlari[i].y - s.y).sort((a, b) => a - b);
        const tipikYukseklik = araliklar.length ? araliklar[Math.floor(araliklar.length / 2)] : 40;
        const enAlt = saatSatirlari[saatSatirlari.length - 1].y - tipikYukseklik * 0.6;
        const satirSiniri = (y) => {
            if (y >= gunSatiri.y - 1 || y < enAlt) return null;
            let en = null, fark = Infinity;
            saatSatirlari.forEach((s, i) => {
                const ust = i === 0 ? gunSatiri.y : (saatSatirlari[i - 1].y + s.y) / 2;
                const alt = i === saatSatirlari.length - 1 ? -Infinity : (s.y + saatSatirlari[i + 1].y) / 2;
                if (y <= ust && y > alt) { const f = Math.abs(y - s.y); if (f < fark) { fark = f; en = i; } }
            });
            return en;
        };

        // Hücrelere dağıt
        const hucreler = new Map();   // `${gun}|${satir}` → items
        const notSatirYlari = new Set(satirlar.filter(r => /^not\b/i.test(r.metin)).map(r => r.y));
        items.forEach(it => {
            if (!String(it.str).trim()) return;
            if ([...notSatirYlari].some(y => Math.abs(y - it.y) <= 2.5)) return;   // "Not: …" satırları hücre değildir
            const gun = sutunSiniri(merkezX(it));
            const satir = satirSiniri(it.y);
            if (!gun || satir === null) return;
            const k = `${gun}|${satir}`;
            if (!hucreler.has(k)) hucreler.set(k, []);
            hucreler.get(k).push(it);
        });

        // Kod satırı üst dilime taşmış hücreler (ör. 4 satırlık hücrenin ilk satırı öğle arası satırına düşer):
        // üstteki hücrede yalnızca ders kodu varsa ve alttaki hücrede kod yoksa birleştir
        const kodVar = (its) => satirlaraBol(its).some(r => KOD_RE.test(r.metin));
        [...hucreler.keys()].forEach(k => {
            const [gun, satir] = k.split('|').map(Number);
            const ustK = `${gun}|${satir - 1}`;
            if (!hucreler.has(ustK) || !hucreler.has(k)) return;
            const ust = hucreler.get(ustK), alt = hucreler.get(k);
            const ustSatirlar = satirlaraBol(ust);
            if (!kodVar(alt) && ustSatirlar.length <= 2 && kodVar(ust) && !ustSatirlar.some(r => DERSLIK_RE.test(r.metin) && !KOD_RE.test(r.metin))) {
                hucreler.set(k, [...ust, ...alt]);
                hucreler.delete(ustK);
            }
        });

        // Hücreleri yorumla
        const dilimler = [];
        hucreler.forEach((its, k) => {
            const [gun, satir] = k.split('|').map(Number);
            const h = hucreYorumla(satirlaraBol(its).map(r => r.metin));
            if (!h) return;
            dilimler.push({ gun, satir, ...saatSatirlari[satir], ...h });
        });

        // Art arda aynı ders + derslik → tek blok
        dilimler.sort((a, b) => a.gun - b.gun || a.bas - b.bas);
        const bloklar = [];
        dilimler.forEach(d => {
            const onceki = bloklar[bloklar.length - 1];
            if (onceki && onceki.gun === d.gun && onceki.kod === d.kod && onceki.derslik === d.derslik && onceki._sonSatir === d.satir - 1) {
                onceki.bit = d.bit; onceki._sonSatir = d.satir;
            } else {
                bloklar.push({ gun: d.gun, bas: d.bas, bit: d.bit, kod: d.kod, ad: d.ad, hoca: d.hoca, derslik: d.derslik, online: d.online, sinif: bilgi.sinif, sayfa: sayfaNo, bicim: 'izgara', _sonSatir: d.satir });
            }
        });
        bloklar.forEach(b => delete b._sonSatir);
        return bloklar;
    }

    // ------------------------------------------------------------------ Liste biçimi
    function listeAyristir(items, satirlar, bilgi, sayfaNo) {
        const baslik = satirlar.find(r => /gun|gün|day/i.test(ascii(r.metin)) && /saat|time|hour/i.test(ascii(r.metin)));
        if (!baslik) return null;
        const sutun = (re) => { const it = baslik.items.find(i => re.test(ascii(i.str))); return it ? it.x : null; };
        const kolonlar = [
            { ad: 'kod', x: sutun(/kod|code/) },
            { ad: 'ad', x: sutun(/ders adi|course name|^adi$|ders adı/) },
            { ad: 'hoca', x: sutun(/ogretim|instructor|lecturer/) },
            { ad: 'gun', x: sutun(/^gun|^günü|^day/) },
            { ad: 'saat', x: sutun(/^saat|^time/) },
            { ad: 'derslik', x: sutun(/derslik|sinif|room|salon|^yer/) }
        ].filter(k => k.x !== null).sort((a, b) => a.x - b.x);
        if (!kolonlar.find(k => k.ad === 'gun') || !kolonlar.find(k => k.ad === 'saat')) return null;
        // Sütun sınırı: iki başlığın arasının %65'i (veri sola hizalı da ortalanmış da olsa doğru sütuna düşer)
        const sinirlar = kolonlar.map((k, i) => i === 0 ? -Infinity : kolonlar[i - 1].x + (k.x - kolonlar[i - 1].x) * 0.65);
        const kolonu = (x) => { let s = null; kolonlar.forEach((k, i) => { if (x >= sinirlar[i]) s = k.ad; }); return s; };

        // Bir kaydın çapası: gün + saat aralığı içeren satır
        const altlar = satirlar.filter(r => r.y < baslik.y - 1);
        const capalar = altlar.filter(r => r.items.some(i => gunNo(i.str)) && saatAraligi(r.metin));
        const bloklar = [];
        capalar.forEach((c, i) => {
            const ust = i === 0 ? baslik.y - 1 : (capalar[i - 1].y + c.y) / 2;
            const alt = i === capalar.length - 1 ? c.y - 14 : (c.y + capalar[i + 1].y) / 2;
            const alan = items.filter(it => it.y < ust && it.y >= alt && String(it.str).trim());
            const kol = {};
            alan.forEach(it => { const k = kolonu(it.x); if (k) (kol[k] = kol[k] || []).push(it); });
            const metin = (k) => kol[k] ? satirlaraBol(kol[k]).map(r => r.metin).join(' ').trim() : '';
            const gun = gunNo(metin('gun'));
            const aralik = saatAraligi(metin('saat'));
            const kodM = metin('kod').match(KOD_RE);
            if (!gun || !aralik || !kodM) return;
            const derslik = metin('derslik');
            bloklar.push({
                gun, bas: aralik.bas, bit: aralik.bit, kod: kodM[0].replace(/\s+/g, ' ').trim(), ad: metin('ad'), hoca: metin('hoca'),
                derslik, online: ONLINE_RE.test(derslik), sinif: bilgi.sinif, sayfa: sayfaNo, bicim: 'liste'
            });
        });
        return bloklar.length ? bloklar : null;
    }

    /**
     * @param sayfalar Array<Array<{ str, x, y, w, h }>>  (pdf.js: x = transform[4], y = transform[5])
     * @returns {{ bloklar, uyarilar: string[], donem, yil, sayfalar: Array<{ no, bicim, sinif, blok }> }}
     */
    function programiAyristir(sayfalar) {
        const sonuc = { bloklar: [], uyarilar: [], donem: null, yil: null, sayfalar: [] };
        (sayfalar || []).forEach((items, i) => {
            const no = i + 1;
            const temiz = (items || []).filter(it => it && String(it.str || '').trim());
            if (!temiz.length) { sonuc.uyarilar.push(`Sayfa ${no}: metin yok (taranmış/resim PDF olabilir; bu sayfa okunamadı).`); sonuc.sayfalar.push({ no, bicim: 'okunamadı', blok: 0 }); return; }
            const satirlar = satirlaraBol(temiz);
            const bilgi = sayfaBilgisi(satirlar);
            sonuc.donem = sonuc.donem || bilgi.donem;
            sonuc.yil = sonuc.yil || bilgi.yil;
            let bloklar = izgaraAyristir(temiz, satirlar, bilgi, no);
            let bicim = 'izgara';
            if (!bloklar || !bloklar.length) { bloklar = listeAyristir(temiz, satirlar, bilgi, no); bicim = 'liste'; }
            if (!bloklar || !bloklar.length) { sonuc.uyarilar.push(`Sayfa ${no}: ders programı tablosu tanınamadı.`); sonuc.sayfalar.push({ no, bicim: 'tanınamadı', blok: 0 }); return; }
            // Notlar: başlangıç saati düzeltmesi
            notlariBul(satirlar).forEach(n => {
                const hedef = n.kod ? bloklar.filter(b => b.kod.replace(/\s+/g, '') === n.kod.replace(/\s+/g, '')) : [];
                if (hedef.length && n.bas !== null) {
                    hedef.forEach(b => { if (n.bas < b.bit) { b.notBas = ss(b.bas); b.bas = n.bas; } });
                    sonuc.uyarilar.push(`Sayfa ${no} notu uygulandı: "${n.metin}" → ${n.kod} ${ss(n.bas)}'te başlıyor (bitiş tablodaki gibi; kontrol edin).`);
                } else {
                    sonuc.uyarilar.push(`Sayfa ${no} notu: "${n.metin}" (otomatik uygulanmadı; kontrol edin).`);
                }
            });
            const derslikSiz = bloklar.filter(b => !b.derslik).length;
            if (derslikSiz) sonuc.uyarilar.push(`Sayfa ${no}: ${derslikSiz} dersin derslik bilgisi yok; bunlar dersliğe işlenemez.`);
            sonuc.bloklar.push(...bloklar);
            sonuc.sayfalar.push({ no, bicim, sinif: bilgi.sinif, blok: bloklar.length });
        });
        sonuc.bloklar.forEach(b => { b.basSaat = ss(b.bas); b.bitSaat = ss(b.bit); b.gunAdi = GUN_ADLARI[b.gun]; });
        return sonuc;
    }

    /** pdf.js textContent öğelerini { str, x, y, w, h } biçimine çevirir */
    function pdfjsOgeleri(textContent) {
        return (textContent && textContent.items || []).map(it => ({
            str: it.str, x: it.transform ? it.transform[4] : 0, y: it.transform ? it.transform[5] : 0,
            w: it.width || 0, h: it.height || Math.abs(it.transform ? it.transform[3] : 0)
        }));
    }

    /** Dönemin varsayılan ders geçerlilik aralığı (Güz: 14 Eylül – 25 Aralık; Bahar başlangıcı 8 Şubat, bitişi girilmeli) */
    function varsayilanGecerlilik(donem, yil) {
        const m = String(yil || '').match(/(20\d{2})-(20\d{2})/);
        const y1 = m ? parseInt(m[1], 10) : new Date().getFullYear(), y2 = m ? parseInt(m[2], 10) : y1 + 1;
        if (donem === 'Bahar') return { bas: `${y2}-02-08`, bit: '' };
        if (donem === 'Yaz') return { bas: `${y2}-07-11`, bit: '' };
        return { bas: `${y1}-09-14`, bit: `${y1}-12-25` };
    }

    return { programiAyristir, pdfjsOgeleri, satirlaraBol, saatAraligi, hucreYorumla, notlariBul, sayfaBilgisi, varsayilanGecerlilik, GUN_ADLARI };
});

// ================================================================== Arayüz (yalnızca tarayıcı)
(function () {
    'use strict';
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const O = window.DersProgramiOkuyucu;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => (typeof DB !== 'undefined' ? DB : window.DB);
    const motor = () => window.DerslikPlanlamaEngine;
    const durum = { onizleme: null, dosyalar: [], kutuId: 'cp-pdf-okuyucu' };

    async function pdfSayfalari(file) {
        if (!window.pdfjsLib) throw new Error('PDF okuyucu (pdf.js) yüklenemedi.');
        if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }
        const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
        const sayfalar = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            sayfalar.push(O.pdfjsOgeleri(await page.getTextContent()));
        }
        return sayfalar;
    }

    /** Okunan derslik adını envanterdeki dersliğe eşler (Amfi 2 → İşletme Fakültesi Amfi 2 gibi) */
    function derslikEsle(ham) {
        const db = getDB(), E = motor();
        if (!ham || !E || !db) return { ad: ham, eslesti: false };
        if (typeof E.ensureClassroomPlannerData === 'function') E.ensureClassroomPlannerData(db);
        const r = E.matchClassroom(ham, db.classrooms || []);
        return r ? { ad: r.name, eslesti: true } : { ad: ham, eslesti: false };
    }

    async function dosyalariOku(files) {
        const tum = { bloklar: [], uyarilar: [], donem: null, yil: null };
        for (const f of files) {
            try {
                let s;
                if (/\.json$/i.test(f.name)) {
                    // Önceden hazırlanmış haftalık program (weeklyRoomBlocks biçimi)
                    const liste = JSON.parse(await f.text());
                    (Array.isArray(liste) ? liste : []).forEach(w => tum.bloklar.push({
                        gun: Number(w.dayOfWeek), bas: NaN, bit: NaN, basSaat: w.startTime, bitSaat: w.endTime,
                        gunAdi: O.GUN_ADLARI[Number(w.dayOfWeek)] || '-', kod: '', ad: w.title || '', hoca: '', derslik: w.roomName || '',
                        online: false, sinif: null, dosya: f.name, hazirGecerlilik: { bas: w.validFrom || '', bit: w.validTo || '' }
                    }));
                    continue;
                }
                s = O.programiAyristir(await pdfSayfalari(f));
                s.bloklar.forEach(b => { b.dosya = f.name; });
                tum.bloklar.push(...s.bloklar);
                tum.uyarilar.push(...s.uyarilar.map(u => `${f.name}: ${u}`));
                tum.donem = tum.donem || s.donem; tum.yil = tum.yil || s.yil;
            } catch (e) {
                tum.uyarilar.push(`${f.name}: okunamadı (${e.message}).`);
            }
        }
        tum.bloklar.forEach((b, i) => {
            b.idx = i;
            const e = derslikEsle(b.derslik);
            b.derslikEslesen = b.online || !b.derslik ? '' : e.ad;
            b.eslesti = e.eslesti;
            b.secili = !!b.derslik && !b.online;
        });
        return tum;
    }

    function panelCiz() {
        const kutu = document.getElementById(durum.kutuId);
        if (!kutu) return;
        const o = durum.onizleme;
        const gec0 = o ? O.varsayilanGecerlilik(o.donem, o.yil) : O.varsayilanGecerlilik('Güz', null);
        const ayar = (getDB() && getDB().classroomPlannerSettings) || {};
        const gec = { bas: ayar.academicFrom || gec0.bas, bit: ayar.academicTo || gec0.bit };
        let html = `
            <h3>📄 Ders Programı PDF'ten Oku</h3>
            <p class="cp-sub-text">Bölümlerin haftalık ders programı PDF'lerini seçin (birden fazla olabilir). Tablo ve liste biçimli programlar okunur; taranmış (resim) PDF okunamaz. Kaydetmeden önce önizleme gösterilir.</p>
            <input type="file" id="dpo-dosya" accept=".pdf,.json" multiple class="cp-input" style="width:100%; margin:0.4rem 0;" onchange="DersProgramiOkuyucu.dosyaSecildi(event)">`;
        if (o) {
            const secili = o.bloklar.filter(b => b.secili).length;
            html += `
            <div class="cp-form-row cp-form-4" style="margin-top:0.4rem;">
                <label class="cp-sub-text">Dönem<br><select id="dpo-donem" class="cp-input"><option ${o.donem === 'Güz' ? 'selected' : ''}>Güz</option><option ${o.donem === 'Bahar' ? 'selected' : ''}>Bahar</option><option ${o.donem === 'Yaz' ? 'selected' : ''}>Yaz</option></select></label>
                <label class="cp-sub-text">Bölüm<br><input id="dpo-bolum" class="cp-input" value="${esc(durum.bolum || '')}" placeholder="ör. Matematik"></label>
                <label class="cp-sub-text">Dersler başlıyor<br><input type="date" id="dpo-bas" class="cp-input" value="${esc(durum.bas || gec.bas)}"></label>
                <label class="cp-sub-text">Dersler bitiyor<br><input type="date" id="dpo-bit" class="cp-input" value="${esc(durum.bit || gec.bit)}"></label>
            </div>
            <p class="cp-sub-text" style="margin:0.3rem 0;">Dersler yalnızca bu tarihler arasında dersliği meşgul eder; final ve bütünleme haftalarında sayılmaz.</p>
            ${o.uyarilar.length ? `<div class="dpo-uyari"><strong>⚠️ ${o.uyarilar.length} not</strong><ul>${o.uyarilar.map(u => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}
            <div class="table-container" style="max-height:340px; overflow:auto; margin-top:0.4rem;">
                <table class="dpo-tablo"><thead><tr><th><input type="checkbox" onchange="DersProgramiOkuyucu.tumunuSec(this.checked)" ${secili === o.bloklar.length ? 'checked' : ''}></th><th>Gün</th><th>Saat</th><th>Ders</th><th>Derslik (PDF)</th><th>Planlayıcıdaki derslik</th><th>Kaynak</th></tr></thead>
                <tbody>${o.bloklar.map(b => `<tr class="${b.secili ? '' : 'dpo-pasif'}">
                    <td><input type="checkbox" ${b.secili ? 'checked' : ''} ${!b.derslik || b.online ? 'disabled' : ''} onchange="DersProgramiOkuyucu.sec(${b.idx}, this.checked)"></td>
                    <td>${esc(b.gunAdi)}</td><td style="white-space:nowrap;">${esc(b.basSaat)}–${esc(b.bitSaat)}${b.notBas ? ` <span title="Tabloda ${esc(b.notBas)}; sayfa notuyla düzeltildi">📝</span>` : ''}</td>
                    <td><strong>${esc(b.kod)}</strong> ${esc(b.ad)}${b.sinif ? ` <span class="cp-sub-text">(${esc(b.sinif)}${typeof b.sinif === 'number' ? '. sınıf' : ''})</span>` : ''}</td>
                    <td>${b.online ? 'Online (sayılmaz)' : esc(b.derslik || '— yok')}</td>
                    <td>${b.online || !b.derslik ? '—' : `<input class="cp-input dpo-derslik" value="${esc(b.derslikEslesen)}" onchange="DersProgramiOkuyucu.derslikDegistir(${b.idx}, this.value)"> ${b.eslesti ? '✅' : '<span title="Envanterde yok; kaydedilince yeni derslik olarak görünür">🆕</span>'}`}</td>
                    <td class="cp-sub-text">${esc(b.dosya)}${b.sayfa ? ` s.${b.sayfa}` : ''}</td></tr>`).join('')}</tbody></table>
            </div>
            <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:0.5rem;">
                <button type="button" class="btn-secondary" onclick="DersProgramiOkuyucu.vazgec()">Vazgeç</button>
                <button type="button" class="btn-primary" ${secili ? '' : 'disabled'} onclick="DersProgramiOkuyucu.kaydet()">✅ ${secili} dersi haftalık programa kaydet</button>
            </div>`;
        }
        kutu.innerHTML = html;
    }

    function formuOku() {
        durum.bolum = (document.getElementById('dpo-bolum') || {}).value || durum.bolum || '';
        durum.bas = (document.getElementById('dpo-bas') || {}).value || durum.bas || '';
        durum.bit = (document.getElementById('dpo-bit') || {}).value || durum.bit || '';
        durum.donem = (document.getElementById('dpo-donem') || {}).value || (durum.onizleme && durum.onizleme.donem) || 'Güz';
    }

    O.dosyaSecildi = async function (e) {
        const files = Array.from((e.target && e.target.files) || []);
        if (!files.length) return;
        const kutu = document.getElementById(durum.kutuId);
        if (kutu) kutu.insertAdjacentHTML('beforeend', '<p class="cp-sub-text">⏳ Okunuyor…</p>');
        durum.bas = ''; durum.bit = '';
        durum.onizleme = await dosyalariOku(files);
        panelCiz();
    };
    O.sec = function (idx, v) { const b = durum.onizleme && durum.onizleme.bloklar[idx]; if (b) b.secili = v; formuOku(); panelCiz(); };
    O.tumunuSec = function (v) { (durum.onizleme ? durum.onizleme.bloklar : []).forEach(b => { if (b.derslik && !b.online) b.secili = v; }); formuOku(); panelCiz(); };
    O.derslikDegistir = function (idx, v) { const b = durum.onizleme && durum.onizleme.bloklar[idx]; if (b) { b.derslikEslesen = String(v || '').trim(); const e = derslikEsle(b.derslikEslesen); b.eslesti = e.eslesti; } };
    O.vazgec = function () { durum.onizleme = null; panelCiz(); };
    O.kaydet = function () {
        formuOku();
        const db = getDB();
        if (!db || !durum.onizleme) return;
        if (!durum.bas || !durum.bit || durum.bit < durum.bas) { alert('⚠️ Derslerin başlama ve bitiş tarihlerini girin (bitiş, başlangıçtan önce olamaz).'); return; }
        if (!Array.isArray(db.weeklyRoomBlocks)) db.weeklyRoomBlocks = [];
        const anahtar = (w) => [w.dayOfWeek, w.startTime, w.endTime, String(w.roomName).toLocaleLowerCase('tr-TR'), w.validFrom, w.validTo].join('|');
        const mevcut = new Set(db.weeklyRoomBlocks.map(anahtar));
        let eklenen = 0, tekrar = 0;
        const eklenenBloklar = [];
        durum.onizleme.bloklar.filter(b => b.secili && b.derslikEslesen).forEach((b, i) => {
            const w = {
                id: `wk_pdf_${Date.now()}_${i}`, dayOfWeek: b.gun, startTime: b.basSaat, endTime: b.bitSaat,
                roomName: b.derslikEslesen, title: [b.kod, b.ad].filter(Boolean).join(' — ') + (b.sinif && typeof b.sinif === 'number' ? ` (${b.sinif}. sınıf)` : ''),
                department: durum.bolum || '', term: durum.donem, validFrom: (b.hazirGecerlilik && b.hazirGecerlilik.bas) || durum.bas,
                validTo: (b.hazirGecerlilik && b.hazirGecerlilik.bit) || durum.bit, kaynak: b.dosya || ''
            };
            if (mevcut.has(anahtar(w))) { tekrar++; return; }
            mevcut.add(anahtar(w));
            db.weeklyRoomBlocks.push(w);
            eklenenBloklar.push(w);
            eklenen++;
        });
        window._hasLocalEdits = true;
        db.lastUpdated = new Date().toISOString();
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Ders Programı İçe Aktarma', `${durum.bolum || 'Bölüm'} ${durum.donem}: ${eklenen} haftalık ders bloğu eklendi (${durum.bas} – ${durum.bit})${tekrar ? `, ${tekrar} tekrar atlandı` : ''}.`);
        if (typeof window.showToast === 'function') window.showToast(`✅ ${eklenen} ders bloğu kaydedildi${tekrar ? ` (${tekrar} zaten vardı)` : ''}.`, 'success');
        durum.onizleme = null;
        if (durum.kutuId !== 'cp-pdf-okuyucu') { if (window.DonemHazirlik && window.DonemHazirlik.render) window.DonemHazirlik.render(); return; }
        // Kaydedilen programı hemen haftalık planda göster (rutin dersler + o haftadaki sınavlar)
        if (eklenenBloklar.length && typeof window.focusWeeklyPlan === 'function') {
            window.focusWeeklyPlan({
                roomNames: eklenenBloklar.map(w => w.roomName),
                validFrom: durum.bas, validTo: durum.bit
            });
        } else if (typeof window.renderClassroomPlanner === 'function') window.renderClassroomPlanner(); else panelCiz();
    };
    O.panelCiz = function (kutuId) { durum.kutuId = kutuId || 'cp-pdf-okuyucu'; panelCiz(); };
})();
