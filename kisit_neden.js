/**
 * 🏷️ Kısıt neden kategorileri
 *
 * Kısıt girilirken neden seçilir ve kısıtta `neden` alanında saklanır (kategori anahtarı).
 * Formlar: Profil → özel tarih / gün ekleme, Profil → haftalık ızgara, yönetici Kısıtlar sayfası, yönetici kısıt penceresi.
 * Haftalık ızgara her kayıtta kısıtları yeniden oluşturur: aynı gün ve saatteki eski kısıtın nedeni korunur,
 * yeni eklenen parçalar ızgaranın altındaki seçimi alır.
 */
(function () {
    'use strict';

    // Varsayılan sebepler. Yönetici "Kısıt Kotaları" penceresinden değiştirirse DB.kisitKotalari.nedenler geçerli olur.
    //   haftalik / tarihli: hangi formlarda seçilebilir; saat: haftalık sınır (null = yok, yalnızca Pzt–Cum 09:00–17:00 sayılır)
    //   gun: özel tarihte kişi başı en fazla gün (null = yok; toplam özel tarih sınırının tarih aralığında sayılır), istisnaGun: gün sınırı uygulanmayanlar
    //   istisna: saat sınırının uygulanmadığı kişilerin id'leri (istisnaAd: varsayılan listede ad parçası); pasif: kaldırılmış, eski kısıtlarda adı görünür
    const VARSAYILAN = [
        { k: 'ps', ad: 'PS dersim var', simge: '📝', haftalik: true, tarihli: true, saat: 6 },
        { k: 'lisansustu', ad: 'Lisansüstü dersim var', simge: '🎒', haftalik: true, tarihli: true, saat: 12, istisnaAd: ['serdal çömlek', 'aysel şahin', 'ömer demir'] },
        { k: 'danisman', ad: 'Danışman hoca ile görüşmem var', simge: '🤝', haftalik: true, tarihli: true, saat: 10 },
        { k: 'ozel', ad: 'Diğer/Özel', simge: '🔒', haftalik: true, tarihli: true, saat: 4 },
        { k: 'mesaidisi', ad: 'Mesai dışı', simge: '🌙', haftalik: true, tarihli: false },
        { k: 'ders', ad: 'Ders', simge: '📚', haftalik: false, tarihli: true },
        { k: 'izin', ad: 'İzin', simge: '🏖️', haftalik: false, tarihli: true },
        { k: 'rapor', ad: 'Hastalık / rapor', simge: '🩺', haftalik: false, tarihli: true },
        { k: 'hastane', ad: 'Hastane randevusu', simge: '🏥', haftalik: false, tarihli: true },
        { k: 'aile', ad: 'Ailevi durum', simge: '👪', haftalik: false, tarihli: true },
        { k: 'vefat', ad: 'Vefat / cenaze', simge: '🕊️', haftalik: false, tarihli: true },
        { k: 'dugun', ad: 'Düğün / nikâh', simge: '💍', haftalik: false, tarihli: true },
        { k: 'sinavim', ad: 'Kendi sınavım', simge: '🖊️', haftalik: false, tarihli: true },
        { k: 'konferans', ad: 'Konferans / toplantı', simge: '🎤', haftalik: false, tarihli: true },
        { k: 'gorev', ad: 'Resmî görev', simge: '🏛️', haftalik: false, tarihli: true },
        { k: 'egitim', ad: 'Kendi dersim / eğitim', simge: '🎓', haftalik: false, tarihli: true },
        { k: 'diger', ad: 'Diğer', simge: '✏️', haftalik: false, tarihli: true, pasif: true }   // 'ozel' ile birleşti; eski kayıtlarda adı görünür
    ];
    const getDB = () => window.DB || (typeof DB !== 'undefined' ? DB : null);
    const temiz = (v, n) => String(v == null ? '' : v).replace(/[<>"&`]/g, '').trim().slice(0, n);
    const mesaiAdi = (k, ad) => k === 'mesaidisi' && !ad.includes('09:00') ? ` (09:00–17:00 dışı)` : ad;
    const duzenle = (x) => ({
        k: x.k, ad: x.k === 'ozel' && temiz(x.ad, 60) === 'Özel' ? 'Diğer/Özel' : x.k === 'rapor' && temiz(x.ad, 60) === 'Rapor / sağlık' ? 'Hastalık / rapor' : mesaiAdi(x.k, temiz(x.ad, 60) || x.k), simge: temiz(x.simge, 8) || '🏷️', haftalik: !!x.haftalik, tarihli: x.k !== 'mesaidisi' && !!x.tarihli,
        saat: x.k !== 'mesaidisi' && Number(x.saat) > 0 ? Number(x.saat) : null,
        gun: x.k !== 'mesaidisi' && Number(x.gun) > 0 ? Number(x.gun) : null, istisnaGun: (Array.isArray(x.istisnaGun) ? x.istisnaGun : []).map(String),
        istisna: (Array.isArray(x.istisna) ? x.istisna : []).map(String), istisnaAd: Array.isArray(x.istisnaAd) ? x.istisnaAd : [], pasif: !!x.pasif || x.k === 'diger'
    });
    const VARSAYILAN_LISTE = VARSAYILAN.map(duzenle);
    let onbellek = { kaynak: null, liste: VARSAYILAN_LISTE };
    /** Geçerli sebepler (kaldırılanlar pasif: true ile dahil) */
    function nedenler() {
        const db = getDB(), kaynak = db && db.kisitKotalari && db.kisitKotalari.nedenler;
        if (!Array.isArray(kaynak) || !kaynak.length) return VARSAYILAN_LISTE;
        if (onbellek.kaynak !== kaynak) {
            const l = kaynak.filter(x => x && /^[\w-]{1,40}$/.test(String(x.k || ''))).map(duzenle);
            onbellek = { kaynak, liste: [...l, ...VARSAYILAN_LISTE.filter(v => !l.some(x => x.k === v.k))] };
        }
        return onbellek.liste;
    }
    const BELIRSIZ = { k: '', ad: 'Belirtilmemiş', simge: '❔' };
    const bul = (k) => nedenler().find(x => x.k === k) || null;
    /** Sebebin saat sınırı bu kişiye uygulanmaz mı? */
    function muafMi(x, kisiAdi) {
        const isim = String(kisiAdi || '').toLocaleLowerCase('tr-TR');
        if (x.istisnaAd.some(p => isim.includes(p))) return true;
        if (!x.istisna.length) return false;
        const s = (((getDB() || {}).staff) || []).find(p => p && p.name === kisiAdi);
        return !!s && x.istisna.includes(String(s.id));
    }

    /** Özel tarihte bu nedenle girilebilecek gün sayısı (sınır yoksa ya da kişi istisnaysa null) */
    function gunSiniri(k, kisiAdi) {
        const x = bul(k);
        if (!x || !x.gun || !x.tarihli || x.pasif) return null;
        const s = (((getDB() || {}).staff) || []).find(p => p && p.name === kisiAdi);
        return s && x.istisnaGun.includes(String(s.id)) ? null : x.gun;
    }

    /** "📚 Ders" ya da '' (kategori yoksa) */
    function etiket(k) { const x = bul(k); return x ? `${x.simge} ${x.ad}` : ''; }

    /** Formdaki seçimi kısıta yazar (seçim yoksa dokunmaz) */
    function uygula(kisit, selectId) {
        const el = typeof document !== 'undefined' ? document.getElementById(selectId) : null;
        const v = el && el.value;
        if (kisit && v && bul(v)) kisit.neden = v;
        // Profilden eklenen "Diğer/Özel" tarih kısıtları sayılır: ekleme günü damgalanır (öncekiler sayılmaz)
        if (kisit && v === 'ozel' && selectId === 'profile-constraint-neden') kisit.eklendi = new Date().toISOString().slice(0, 10);
        return kisit;
    }

    // Haftalık (tekrarlayan) kısıtta yalnızca "haftalik" işaretli sebepler seçilebilir; izin, rapor vb. özel tarih olarak girilir.
    // Saat sınırları gözetmenlere gösterilmez (hata iletisinde sayı ve istisna belirtilmez).
    const haftalikNedenMi = (k) => { const x = bul(k); return !!x && x.haftalik && !x.pasif; };
    const haftalikAdlar = () => nedenler().filter(x => haftalikNedenMi(x.k)).map(x => `"${x.ad}"`).join(', ');

    const haftalikMi = (c) => !!c && c.day !== undefined && c.day !== null && c.day !== '';
    const dk = (t, yoksa) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : yoksa; };
    const aralik = (c) => c.allDay ? [0, 1440] : [dk(c.start, 0), c.end === '23:59' ? 1440 : dk(c.end, 1440)];
    const saatMetni = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    /** [b,e] aralığından verilen aralığı çıkarır */
    const cikar = (parcalar, [p, q]) => parcalar.flatMap(([b, e]) => (q <= b || p >= e) ? [[b, e]] : [[b, Math.max(b, p)], [Math.min(e, q), e]].filter(z => z[1] > z[0]));

    /** Haftalık ızgara: eski kısıtların kapladığı süre kendi nedeninde kalır; yeni eklenen süre ızgaranın seçimini alır */
    function haftalikUygula(eskiler, yeniler, selectId) {
        secenekleriDoldur();   // yönetici sebepleri değiştirmiş olabilir
        const eski = (eskiler || []).filter(haftalikMi);
        const el = typeof document !== 'undefined' ? document.getElementById(selectId || 'vcg-neden') : null;
        const secim = el && bul(el.value) ? el.value : '';
        return (yeniler || []).flatMap(c => {
            let kalan = [aralik(c)];
            const parcalar = [];
            eski.filter(o => String(o.day) === String(c.day)).forEach(o => {
                const [p, q] = aralik(o);
                kalan.forEach(([b, e]) => { if (Math.max(b, p) < Math.min(e, q)) parcalar.push({ b: Math.max(b, p), e: Math.min(e, q), n: c.neden || o.neden || '', a: c.aciklama || (!c.neden || c.neden === o.neden ? o.aciklama : '') || '' }); });   // hücrede seçilen neden eskisinin önüne geçer
                kalan = cikar(kalan, [p, q]);
            });
            kalan.forEach(([b, e]) => parcalar.push({ b, e, n: c.neden || secim, a: c.aciklama || '' }));
            parcalar.sort((x, y) => x.b - y.b);
            const birlesik = parcalar.reduce((l, x) => { const son = l[l.length - 1]; if (son && son.e === x.b && son.n === x.n && son.a === x.a) son.e = x.e; else l.push({ ...x }); return l; }, []);
            return birlesik.map(x => {
                const k = birlesik.length === 1 ? Object.assign({}, c) : Object.assign({}, c, { start: saatMetni(x.b), end: saatMetni(x.e) });
                if (x.n) k.neden = x.n;
                if (x.a) k.aciklama = x.a; else delete k.aciklama;
                return k;
            });
        });
    }

    // Saat sınırları yalnızca hafta içi (Pzt–Cum) bu aralığa düşen süreyi sayar; hafta sonu ve diğer saatler serbesttir
    const haftaIciMi = (c) => Number(c.day) >= 1 && Number(c.day) <= 5;
    const SINIR_PENCERE = [9 * 60, 17 * 60];

    /** Kişinin bir nedene ayırdığı, sınıra sayılan haftalık dakika (Pzt–Cum 09:00–17:00; aynı gün çakışan süre bir kez) */
    function haftalikDakika(liste, neden) {
        const gunler = {};
        (liste || []).filter(c => haftalikMi(c) && haftaIciMi(c) && c.neden === neden).forEach(c => {
            const g = String(c.day);
            const [b, e] = aralik(c);
            const p = Math.max(b, SINIR_PENCERE[0]), q = Math.min(e, SINIR_PENCERE[1]);
            if (q > p) gunler[g] = cikar(gunler[g] || [], [p, q]).concat([[p, q]]);
        });
        return Object.values(gunler).reduce((t, l) => t + l.reduce((s, [b, e]) => s + Math.max(0, e - b), 0), 0);
    }

    /**
     * Yeni haftalık liste kurallara uyuyor mu? Daha önce kayıtlı süre (nedensiz olsa da) geçerli sayılır.
     * mesaide: "Mesai dışı" seçilmiş ama yeni süre hafta içi 09:00–17:00'ye taşıyor (kotadan kaçış olmasın diye kabul edilmez)
     * @returns {{ eksik: boolean, mesaide: boolean, asimlar: Array<{ k, ad, saat, sinir }> }}
     */
    function denetle(kisiAdi, yeniler, eskiler) {
        const eski = (eskiler || []).filter(haftalikMi);
        const eksik = (yeniler || []).filter(haftalikMi).some(c => {
            if (haftalikNedenMi(c.neden)) return false;
            let kalan = [aralik(c)];
            eski.filter(o => String(o.day) === String(c.day) && (o.neden || '') === (c.neden || '')).forEach(o => { kalan = cikar(kalan, aralik(o)); });
            return kalan.length > 0;
        });
        const asimlar = nedenler().map(x => {
            if (!x.saat || !x.haftalik || muafMi(x, kisiAdi)) return null;
            const yeni = haftalikDakika(yeniler, x.k);
            if (yeni <= x.saat * 60 || yeni <= haftalikDakika(eski, x.k)) return null;
            return { k: x.k, ad: x.ad, saat: yeni / 60, sinir: x.saat };
        }).filter(Boolean);
        const mesaide = haftalikDakika(yeniler, 'mesaidisi') > haftalikDakika(eski, 'mesaidisi');
        return { eksik, mesaide, asimlar };
    }

    const MESAIDE_ILETI = () => `"${(bul('mesaidisi') || {}).ad}" yalnızca hafta içi 09:00'dan önce, 17:00'den sonra ve hafta sonu için seçilebilir. Seçtiğiniz saatlerin bir kısmı mesaiye denk geliyor.`;

    /** Gözetmene gösterilecek ret iletisi ('' = uygun). Sınır ve istisna bilgisi içermez. */
    function kisiUyarisi(kisiAdi, yeniler, eskiler) {
        const r = denetle(kisiAdi, yeniler, eskiler);
        if (r.eksik) return `⛔ Kısıt kaydedilmedi.\n\nHaftalık tekrarlayan kısıtta şu nedenlerden biri seçilmelidir: ${haftalikAdlar()}. Diğer nedenler için özel tarih girin.`;
        if (r.mesaide) return `⛔ Kısıt kaydedilmedi.\n\n${MESAIDE_ILETI()}\n\nMesai içindeki saatleri ayrı kaydedin ve onlar için başka bir neden seçin.`;
        if (r.asimlar.length) return `⛔ Kısıt kaydedilmedi.\n\n"${r.asimlar.map(a => a.ad).join('", "')}" için bu haftalık süre kabul edilmiyor. Süreyi azaltın ya da yöneticiyle görüşün.`;
        return '';
    }

    /** Yönetici eklemesi: neden zorunlu; saat sınırı aşımı yönetici onayıyla geçilebilir. true = eklenebilir */
    function yoneticiOnayi(kisiAdi, kisit, mevcut) {
        if (!haftalikMi(kisit)) return true;
        const eski = (mevcut || []).filter(haftalikMi);
        const r = denetle(kisiAdi, [...eski, kisit], eski);
        if (r.eksik) { alert(`Haftalık tekrarlayan kısıt için şu nedenlerden birini seçin: ${haftalikAdlar()}. Diğer nedenler özel tarih olarak girilir.`); return false; }
        if (r.mesaide) { alert(`${MESAIDE_ILETI()}\n\nMesai içindeki saatler için başka bir neden seçin.`); return false; }
        if (!r.asimlar.length) return true;
        return confirm(`⚠️ Haftalık sınır aşılıyor\n\n${r.asimlar.map(a => `${a.ad}: ${String(a.saat).replace('.', ',')} sa (sınır ${a.sinir} sa, hafta içi 09:00–17:00 arası)`).join('\n')}\n\nYine de eklensin mi?`);
    }
    /** Kısıt listelerinden kategori dağılımı: [{ k, ad, simge, adet, kisi }] (adet çoktan aza; belirtilmemiş sonda) */
    function dagilim(listeler) {
        const say = new Map();
        Object.keys(listeler || {}).forEach(ad => (listeler[ad] || []).forEach(c => {
            if (!c) return;
            const k = bul(c.neden) ? c.neden : '';
            const x = say.get(k) || { adet: 0, kisiler: new Set() };
            x.adet++; x.kisiler.add(ad); say.set(k, x);
        }));
        return [...nedenler(), BELIRSIZ].filter(x => say.has(x.k))
            .map(x => ({ k: x.k, ad: x.ad, simge: x.simge, adet: say.get(x.k).adet, kisi: say.get(x.k).kisiler.size }))
            .sort((a, b) => (a.k === '') - (b.k === '') || b.adet - a.adet);
    }

    // Bir takvim yılındaki tarihler için "Diğer/Özel" nedeniyle en fazla bu kadar ekleme yapılır (kişilere gösterilmez)
    const OZEL_EKLEME_SINIRI = 10;
    function ozelAdetAsti(kisiAdi, yeni) {
        const yil = String((yeni && (yeni.date || yeni.startDate)) || '').slice(0, 4);
        if (!yeni || yeni.neden !== 'ozel' || haftalikMi(yeni) || !yil) return false;
        // Yalnızca hafta sonuna ya da resmî tatile denk gelen kayıt hiçbir özel tarih sınırında sayılmaz
        const sayilir = (c) => typeof window.ozelTarihGunleri !== 'function' || window.ozelTarihGunleri([c.startDate ? c : { date: c.date }], { bas: '0000', bit: '9999' }).size > 0;
        if (!sayilir(yeni)) return false;
        const db = getDB() || {};
        const eski = [].concat((db.constraints || {})[kisiAdi] || [], (db.kisitArsivi || {})[kisiAdi] || []);
        return eski.filter(c => c && c.neden === 'ozel' && c.eklendi && !haftalikMi(c) && sayilir(c) && String(c.date || c.startDate).slice(0, 4) === yil).length >= OZEL_EKLEME_SINIRI;
    }
    const SEMINER_ILETI = 'Seminer için yalnızca tek gün girilebilir ve aynı ayda birden fazla seminer kaydı olamaz.';
    // Kurallar sebebin adına bakar: yönetici sebepleri yeniden adlandırabilir
    const nedenAdi = (k) => String((bul(k) || {}).ad || '').toLocaleLowerCase('tr-TR');
    const seminerMi = (k) => nedenAdi(k).includes('seminer');
    const yillikIzinMi = (k) => k === 'izin' || nedenAdi(k).includes('yıllık izin');
    const IZIN_ILETI = 'Yıllık izin dönem içinde (ders ve sınav haftalarında) girilemez.';
    /** Yıllık izin güz / bahar döneminin hiçbir gününe denk gelemez */
    function izinEngeli(yeni) {
        if (!yeni || !yillikIzinMi(yeni.neden)) return false;
        const bas = String(yeni.date || yeni.startDate || ''), bit = String(yeni.date || yeni.endDate || bas);
        const donemler = typeof window.akademikDonemler === 'function' ? window.akademikDonemler() : [];
        return !!bas && donemler.some(d => bas <= d.bit && (bit || bas) >= d.bas);
    }
    const SINAVIM_ILETI = 'Kendi sınavınız için yalnızca dönem içindeki (ders ve sınav haftaları) tarihler girilebilir.';
    /** Kişinin kendi sınavı: tarihin tamamı bir dönemin içinde olmalı. Takvimde henüz olmayan ileri tarihler yaz değilse kabul edilir. */
    function sinavimEngeli(yeni) {
        if (!yeni || !nedenAdi(yeni.neden).includes('kendi sınavım')) return false;
        const bas = String(yeni.date || yeni.startDate || ''), bit = String(yeni.date || yeni.endDate || bas) || bas;
        const donemler = typeof window.akademikDonemler === 'function' ? window.akademikDonemler() : [];
        if (!bas || !donemler.length || donemler.some(d => bas >= d.bas && bit <= d.bit)) return false;
        const son = donemler.reduce((m, d) => d.bit > m ? d.bit : m, '');
        return !(bas > son && !['06', '07', '08'].includes(bas.slice(5, 7)));
    }
    // Yıllık izin: takvim yılında kişinin toplam hakkı kadar hafta içi gün (resmî tatil sayılmaz).
    // Toplam hakkı kişi girer (20–30); aşağıdakilerin hakkı 20 gündür, 20'den fazlasını giremez.
    const YIRMI_GUNLUKLER = ['cansu şahin', 'oğuzhan selçuk', 'aysel şahin', 'çağla özatar', 'serkan ayrıca', 'serdal çömlek'];
    const yirmiGunlukMu = (ad) => { const a = String(ad || '').toLocaleLowerCase('tr-TR'); return YIRMI_GUNLUKLER.some(x => a.includes(x)); };
    const izinHakkiGecerli = (ad, v) => Number.isInteger(Number(v)) && Number(v) >= (yirmiGunlukMu(ad) ? 1 : 20) && Number(v) <= (yirmiGunlukMu(ad) ? 20 : 30);
    const kisiId = (ad) => String(((((getDB() || {}).staff) || []).find(p => p && p.name === ad) || {}).id || ad);
    function izinHakki(ad) {
        const v = ((getDB() || {}).yillikIzinHakki || {})[kisiId(ad)];
        return izinHakkiGecerli(ad, v) ? Number(v) : 20;
    }
    /** Verilen yılda yıllık izne denk gelen hafta içi günler */
    function izinGunleri(liste, yil) {
        const gunler = new Set();
        (liste || []).forEach(c => {
            if (!c || haftalikMi(c) || !yillikIzinMi(c.neden)) return;
            const bas = String(c.date || c.startDate || ''), bit = String(c.date || c.endDate || bas) || bas;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(bas)) return;
            for (let d = new Date(`${bas}T12:00:00Z`), i = 0; i < 400; d.setUTCDate(d.getUTCDate() + 1), i++) {
                const g = d.toISOString().slice(0, 10);
                if (g > bit) break;
                const hafta = d.getUTCDay();
                if (g.slice(0, 4) !== yil || hafta === 0 || hafta === 6) continue;
                if (typeof window.resmiTatilMi === 'function' && window.resmiTatilMi(new Date(`${g}T12:00:00`))) continue;
                gunler.add(g);
            }
        });
        return gunler;
    }
    /** { yil, hak, kalan, asiyor }: yeni kayıt o yılın hakkını aşıyor mu? */
    function izinDurumu(ad, yeni) {
        const db = getDB() || {};
        const eski = [].concat((db.constraints || {})[ad] || [], (db.kisitArsivi || {})[ad] || []);
        const bas = String((yeni && (yeni.date || yeni.startDate)) || new Date().toISOString()).slice(0, 4);
        const bit = String((yeni && (yeni.date || yeni.endDate)) || bas).slice(0, 4);
        const hak = izinHakki(ad);
        let yil = bas, asiyor = false;
        for (const y of [...new Set([bas, bit])]) {
            const once = izinGunleri(eski, y).size, sonra = izinGunleri(eski.concat(yeni ? [yeni] : []), y).size;
            if (sonra > once && sonra > hak) { asiyor = true; yil = y; }
        }
        return { yil, hak, kalan: Math.max(0, hak - izinGunleri(eski, yil).size), asiyor };
    }
    function izinHakkiAsimi(ad, yeni) {
        if (!yeni || !yillikIzinMi(yeni.neden) || !(yeni.date || yeni.startDate)) return '';
        const d = izinDurumu(ad, yeni);
        return d.asiyor ? `${d.yil} yılı için ${d.kalan} gün yıllık izniniz kaldı; bu kayıt bunu aşıyor.` : '';
    }
    /** Yıllık izin seçiliyken toplam hak kutusu ve kalan gün */
    function izinKutusu(s, secili, yeni) {
        const kutu = document.getElementById('profile-izin'), giris = document.getElementById('profile-izin-hak'), yazi = document.getElementById('profile-izin-kalan');
        if (!kutu || !giris || !yazi) return false;
        const acik = !!s && yillikIzinMi(secili);
        kutu.classList.toggle('hidden', !acik);
        if (!acik) return false;
        if (giris.dataset.kisi !== String(s.id)) { giris.dataset.kisi = String(s.id); giris.value = izinHakki(s.name); }
        const gecersiz = !izinHakkiGecerli(s.name, giris.value);
        const d = izinDurumu(s.name, yeni.date || yeni.startDate ? yeni : null);
        yazi.textContent = gecersiz ? '⛔ Geçerli yıllık izin günü girin.' : `${d.yil} yılı için ${d.kalan} gün yıllık izniniz kaldı.`;
        return gecersiz;
    }
    /** Kişinin girdiği toplam hak geçerliyse saklanır */
    function izinHakkiKaydet() {
        const giris = document.getElementById('profile-izin-hak'), db = getDB();
        const s = db && (db.staff || []).find(p => String(p.id) === String(localStorage.getItem('myStaffId')));
        if (!giris || !s || !izinHakkiGecerli(s.name, giris.value)) return;
        if (!db.yillikIzinHakki) db.yillikIzinHakki = {};
        db.yillikIzinHakki[String(s.id)] = Number(giris.value);
        window._hasLocalEdits = true;
        if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
    }

    /** Sebebe özel kural ihlali varsa açıklaması, yoksa '' */
    const kuralIletisi = (kisiAdi, yeni) => seminerEngeli(kisiAdi, yeni) ? SEMINER_ILETI : izinEngeli(yeni) ? IZIN_ILETI : izinHakkiAsimi(kisiAdi, yeni) ? izinHakkiAsimi(kisiAdi, yeni) : sinavimEngeli(yeni) ? SINAVIM_ILETI : '';
    /** Seminer: tek günlük; yıl içinde tekrarlanabilir ama aynı ayda ikincisi kabul edilmez */
    function seminerEngeli(kisiAdi, yeni) {
        if (!yeni || !seminerMi(yeni.neden)) return false;
        const bas = String(yeni.date || yeni.startDate || ''), bit = String(yeni.date || yeni.endDate || bas);
        if (bit && bit !== bas) return true;
        const db = getDB() || {};
        const eski = [].concat((db.constraints || {})[kisiAdi] || [], (db.kisitArsivi || {})[kisiAdi] || []);
        return !!bas && eski.some(c => c && seminerMi(c.neden) && !haftalikMi(c) && String(c.date || c.startDate).slice(0, 7) === bas.slice(0, 7));
    }
    /** "+ Ekle" düğmesi: neden seçilmeden ve "Diğer/Özel" hakkı dolmuşken açılmaz */
    function dugmeGuncelle() {
        const al = (id) => document.getElementById(id), dugme = al('profile-constraint-ekle'), sec = al('profile-constraint-neden');
        if (!dugme || !sec) return;
        const s = (((getDB() || {}).staff) || []).find(p => String(p.id) === String(localStorage.getItem('myStaffId')));
        const aralik = (al('profile-constraint-type') || {}).value === 'daterange';
        const deger = (id) => (al(id) || {}).value || '';
        const yeni = aralik ? { neden: sec.value, startDate: deger('profile-constraint-daterange-start'), endDate: deger('profile-constraint-daterange-end') }
            : { neden: sec.value, date: deger('profile-constraint-date') };
        const dolu = !!s && ozelAdetAsti(s.name, Object.assign({}, yeni, yeni.date || yeni.startDate ? {} : { date: new Date().toISOString().slice(0, 10) }));
        const kural = s ? kuralIletisi(s.name, yeni) : '';
        const hakGecersiz = izinKutusu(s, sec.value, yeni);
        dugme.disabled = !sec.value || dolu || !!kural || hakGecersiz;
        dugme.title = !sec.value ? 'Önce kısıtın nedenini seçin' : kural ? kural : dolu ? 'Bu nedenle yeni kısıt eklenemiyor' : '';
        const not = al('profile-constraint-not');
        if (not) not.textContent = kural ? `⛔ ${kural}` : '';
    }
    function secenekleriDoldur() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const imza = JSON.stringify(nedenler());
        document.querySelectorAll('select.kisit-neden-sec').forEach(sel => {
            if (sel._imza === imza) return;
            const eski = sel.value || sel.getAttribute('data-varsayilan') || '';
            const uygun = (x) => !x.pasif && (sel.hasAttribute('data-haftalik') ? x.haftalik : sel.hasAttribute('data-tarih') ? x.tarihli : (x.haftalik || x.tarihli));
            sel.innerHTML = `<option value="">— Seçiniz —</option>` + nedenler().filter(uygun).map(x => `<option value="${x.k}"${x.k === eski ? ' selected' : ''}>${x.simge} ${x.ad}</option>`).join('');
            sel._imza = imza;
        });
        const not = document.getElementById('vcg-mesaidisi-not'), m = bul('mesaidisi');
        if (not) not.textContent = haftalikNedenMi('mesaidisi') ? `${m.simge} ${m.ad}: hafta içi 09:00 öncesi, 17:00 sonrası ve hafta sonu için.` : '';
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', secenekleriDoldur);
        else secenekleriDoldur();
        // Veri sonradan yüklenir / yönetici sebepleri değiştirir: liste açılırken güncellenir
        // Neden, tarih ya da hızlı seçim değişince düğme yeniden değerlendirilir
        ['change', 'click'].forEach(o => document.addEventListener(o, () => setTimeout(dugmeGuncelle, 0)));
        ['pointerdown', 'focusin'].forEach(o => document.addEventListener(o, (e) => { if (e.target && e.target.closest && e.target.closest('select.kisit-neden-sec')) secenekleriDoldur(); }, true));
    }

    window.KisitNeden = { get KATEGORILER() { return nedenler(); }, BELIRSIZ, muafMi, gunSiniri, etiket, uygula, haftalikUygula, dagilim, secenekleriDoldur, haftalikNedenMi, haftalikDakika, denetle, kisiUyarisi, yoneticiOnayi, ozelAdetAsti, seminerEngeli, izinEngeli, sinavimEngeli, kuralIletisi, izinHakki, izinHakkiGecerli, izinDurumu, izinHakkiKaydet };
})();

/**
 * Haftalık ızgarada her hücre kendi nedenini tutar: neden seçip işaretlenen saat o nedeni alır, seçim değiştirilip
 * devam edilir. Nedensiz işaretlenen saatler ilk seçilen nedeni alır. Hücre durumu: undefined = açık,
 * null = yeni ve nedensiz, '' = kayıtlı ama nedensiz (dokunulmaz), 'ps' vb.
 */
(function () {
    'use strict';
    const RENK = { ps: 'rgba(59,130,246,0.5)', lisansustu: 'rgba(168,85,247,0.5)', danisman: 'rgba(20,184,166,0.55)', ozel: 'rgba(236,72,153,0.5)', mesaidisi: 'rgba(100,116,139,0.6)' };
    let hucre = [], not = [], yeni = [];   // hücrenin nedeni, yazılan sebebi, bu oturumda mı işaretlendi
    const dk = (t, yoksa) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : yoksa; };
    const kutu = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
    const secim = () => (kutu('vcg-neden') || {}).value || '';
    const yazi = () => String((kutu('vcg-aciklama') || {}).value || '').replace(/[<>"&`]/g, '').trim().slice(0, 80);

    function boya(td, di, si) {
        const hucreEl = td && td.querySelector && td.querySelector('.vcg-cell');
        const k = (hucre[di] || [])[si];
        const x = k && window.KisitNeden ? window.KisitNeden.KATEGORILER.find(n => n.k === k) : null;
        const a = (not[di] || [])[si];
        if (td) td.title = x ? x.ad + (a ? ': ' + a : '') : '';
        if (!hucreEl || k === undefined) return;
        hucreEl.textContent = x ? x.simge : '🔴';
        hucreEl.style.background = RENK[k] || 'rgba(239,68,68,0.35)';
    }
    const hucreler = () => typeof document !== 'undefined' && document.querySelectorAll ? [...document.querySelectorAll('#vcg-body td[data-day]')] : [];

    /** Kayıtlı haftalık kısıtlardan hücre nedenlerini kurar */
    function yukle(kisitlar, gunler, saatler) {
        hucre = gunler.map(() => []);
        not = gunler.map(() => []);
        yeni = gunler.map(() => []);
        const metin = kutu('vcg-aciklama');
        if (metin) metin.value = '';
        (kisitlar || []).forEach(c => {
            const di = c ? gunler.indexOf(c.day) : -1;
            if (di < 0) return;
            const tumGun = c.allDay || (!c.start && !c.end);
            const b = tumGun ? 0 : dk(c.start, 0), e = tumGun ? 1440 : dk(c.end, 1440);
            saatler.slice(0, -1).forEach((s, si) => { if (dk(s) >= b && dk(saatler[si + 1]) <= e) { hucre[di][si] = hucre[di][si] || c.neden || ''; not[di][si] = not[di][si] || c.aciklama || ''; } });
        });
        hucreler().forEach(td => boya(td, +td.dataset.day, +td.dataset.slot));
    }
    function isaretle(di, si, td, kapali) {
        [hucre, not, yeni].forEach(t => { if (!t[di]) t[di] = []; });
        if (kapali) { hucre[di][si] = secim() || null; not[di][si] = secim() === 'ozel' ? yazi() : ''; yeni[di][si] = true; }
        else { delete hucre[di][si]; delete not[di][si]; delete yeni[di][si]; }
        boya(td, di, si);
    }
    /** Neden seçildiğinde, henüz nedeni olmayan yeni hücreler onu alır */
    function firca() {
        const v = secim();
        if (!v) return;
        const metin = kutu('vcg-aciklama');
        if (metin && v !== 'ozel') metin.value = '';
        hucre.forEach(gun => gun.forEach((k, si) => { if (k === null) gun[si] = v; }));
        hucreler().forEach(td => boya(td, +td.dataset.day, +td.dataset.slot));
    }
    /** Kişi kendi sebebini yazınca neden "Özel" olur (saat sınırı Özel için geçerlidir) */
    function yazildi() {
        const a = yazi(), sec = kutu('vcg-neden');
        if (!a || !sec) return;
        sec.value = 'ozel';
        if (sec.value !== 'ozel') return;
        hucre.forEach((gun, di) => gun.forEach((k, si) => {
            if (k === null || (k === 'ozel' && yeni[di][si] && !not[di][si])) { gun[si] = 'ozel'; not[di][si] = a; }
        }));
        hucreler().forEach(td => boya(td, +td.dataset.day, +td.dataset.slot));
    }
    /** Hücrelerden haftalık kısıt listesi: aynı nedenli ardışık saatler birleşir */
    function liste(gunler, saatler) {
        const out = [];
        gunler.forEach((gun, di) => {
            let son = null;
            saatler.slice(0, -1).forEach((s, si) => {
                const k = (hucre[di] || [])[si];
                if (k === undefined) { son = null; return; }
                const a = (not[di] || [])[si] || '';
                if (son && son.k === (k || '') && son.a === a) { son.c.end = saatler[si + 1]; return; }
                const c = Object.assign({ day: gun, start: s, end: saatler[si + 1] }, k ? { neden: k } : {}, a ? { aciklama: a } : {});
                out.push(c);
                son = { k: k || '', a, c };
            });
        });
        return out;
    }
    window.KisitIzgara = { yukle, isaretle, firca, yazildi, liste };
})();
