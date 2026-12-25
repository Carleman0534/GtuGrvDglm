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

    const KATEGORILER = [
        { k: 'ps', ad: 'PS dersim var', simge: '📝' },
        { k: 'lisansustu', ad: 'Lisansüstü dersim var', simge: '🎒' },
        { k: 'danisman', ad: 'Danışman hoca ile görüşmem var', simge: '🤝' },
        { k: 'ozel', ad: 'Özel', simge: '🔒' },
        { k: 'mesaidisi', ad: 'Mesai dışı', simge: '🌙' },
        { k: 'ders', ad: 'Ders', simge: '📚' },
        { k: 'izin', ad: 'İzin', simge: '🏖️' },
        { k: 'rapor', ad: 'Rapor / sağlık', simge: '🩺' },
        { k: 'konferans', ad: 'Konferans / toplantı', simge: '🎤' },
        { k: 'gorev', ad: 'Resmî görev', simge: '🏛️' },
        { k: 'egitim', ad: 'Kendi dersim / eğitim', simge: '🎓' },
        { k: 'diger', ad: 'Diğer', simge: '✏️' }
    ];
    const BELIRSIZ = { k: '', ad: 'Belirtilmemiş', simge: '❔' };
    const bul = (k) => KATEGORILER.find(x => x.k === k) || null;

    /** "📚 Ders" ya da '' (kategori yoksa) */
    function etiket(k) { const x = bul(k); return x ? `${x.simge} ${x.ad}` : ''; }

    /** Formdaki seçimi kısıta yazar (seçim yoksa dokunmaz) */
    function uygula(kisit, selectId) {
        const el = typeof document !== 'undefined' ? document.getElementById(selectId) : null;
        const v = el && el.value;
        if (kisit && v && bul(v)) kisit.neden = v;
        return kisit;
    }

    // Haftalık (tekrarlayan) kısıtta yalnızca bunlar seçilebilir; izin, rapor, konferans, resmî görev vb. özel tarih olarak girilir
    const HAFTALIK_NEDENLER = ['ps', 'lisansustu', 'danisman', 'ozel', 'mesaidisi'];
    const haftalikNedenMi = (k) => HAFTALIK_NEDENLER.includes(k);
    // Haftalık saat sınırları. Gözetmenlere gösterilmez (hata iletisinde sayı ve istisna belirtilmez).
    const SINIR_SAAT = { ps: 6, lisansustu: 12, danisman: 10, ozel: 4 };
    const SINIRSIZ = { lisansustu: ['serdal çömlek', 'aysel şahin', 'ömer demir'] };

    const haftalikMi = (c) => !!c && c.day !== undefined && c.day !== null && c.day !== '';
    const dk = (t, yoksa) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : yoksa; };
    const aralik = (c) => c.allDay ? [0, 1440] : [dk(c.start, 0), c.end === '23:59' ? 1440 : dk(c.end, 1440)];
    const saatMetni = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    /** [b,e] aralığından verilen aralığı çıkarır */
    const cikar = (parcalar, [p, q]) => parcalar.flatMap(([b, e]) => (q <= b || p >= e) ? [[b, e]] : [[b, Math.max(b, p)], [Math.min(e, q), e]].filter(z => z[1] > z[0]));

    /** Haftalık ızgara: eski kısıtların kapladığı süre kendi nedeninde kalır; yeni eklenen süre ızgaranın seçimini alır */
    function haftalikUygula(eskiler, yeniler, selectId) {
        const eski = (eskiler || []).filter(haftalikMi);
        const el = typeof document !== 'undefined' ? document.getElementById(selectId || 'vcg-neden') : null;
        const secim = el && bul(el.value) ? el.value : '';
        return (yeniler || []).flatMap(c => {
            let kalan = [aralik(c)];
            const parcalar = [];
            eski.filter(o => String(o.day) === String(c.day)).forEach(o => {
                const [p, q] = aralik(o);
                kalan.forEach(([b, e]) => { if (Math.max(b, p) < Math.min(e, q)) parcalar.push({ b: Math.max(b, p), e: Math.min(e, q), n: o.neden || '' }); });
                kalan = cikar(kalan, [p, q]);
            });
            kalan.forEach(([b, e]) => parcalar.push({ b, e, n: c.neden || secim }));
            parcalar.sort((x, y) => x.b - y.b);
            const birlesik = parcalar.reduce((l, x) => { const son = l[l.length - 1]; if (son && son.e === x.b && son.n === x.n) son.e = x.e; else l.push({ ...x }); return l; }, []);
            return birlesik.map(x => {
                const k = birlesik.length === 1 ? Object.assign({}, c) : Object.assign({}, c, { start: saatMetni(x.b), end: saatMetni(x.e) });
                if (x.n) k.neden = x.n;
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
        const isim = String(kisiAdi || '').toLocaleLowerCase('tr-TR');
        const asimlar = Object.keys(SINIR_SAAT).map(k => {
            if ((SINIRSIZ[k] || []).some(x => isim.includes(x))) return null;
            const yeni = haftalikDakika(yeniler, k);
            if (yeni <= SINIR_SAAT[k] * 60 || yeni <= haftalikDakika(eski, k)) return null;
            return { k, ad: bul(k).ad, saat: yeni / 60, sinir: SINIR_SAAT[k] };
        }).filter(Boolean);
        const mesaide = haftalikDakika(yeniler, 'mesaidisi') > haftalikDakika(eski, 'mesaidisi');
        return { eksik, mesaide, asimlar };
    }

    const MESAIDE_ILETI = '"Mesai dışı" yalnızca hafta içi 09:00\'dan önce, 17:00\'den sonra ve hafta sonu için seçilebilir. Seçtiğiniz saatlerin bir kısmı mesaiye denk geliyor.';

    /** Gözetmene gösterilecek ret iletisi ('' = uygun). Sınır ve istisna bilgisi içermez. */
    function kisiUyarisi(kisiAdi, yeniler, eskiler) {
        const r = denetle(kisiAdi, yeniler, eskiler);
        if (r.eksik) return '⛔ Kısıt kaydedilmedi.\n\nHaftalık tekrarlayan kısıtta neden olarak PS dersim, lisansüstü dersim, danışman görüşmem, Özel ya da Mesai dışı seçilmelidir. İzin, rapor, konferans ve resmî görev için özel tarih girin.';
        if (r.mesaide) return `⛔ Kısıt kaydedilmedi.\n\n${MESAIDE_ILETI}\n\nMesai içindeki saatleri ayrı kaydedin ve onlar için başka bir neden seçin.`;
        if (r.asimlar.length) return `⛔ Kısıt kaydedilmedi.\n\n"${r.asimlar.map(a => a.ad).join('", "')}" için bu haftalık süre kabul edilmiyor. Süreyi azaltın ya da yöneticiyle görüşün.`;
        return '';
    }

    /** Yönetici eklemesi: neden zorunlu; saat sınırı aşımı yönetici onayıyla geçilebilir. true = eklenebilir */
    function yoneticiOnayi(kisiAdi, kisit, mevcut) {
        if (!haftalikMi(kisit)) return true;
        const eski = (mevcut || []).filter(haftalikMi);
        const r = denetle(kisiAdi, [...eski, kisit], eski);
        if (r.eksik) { alert('Haftalık tekrarlayan kısıt için neden seçin: PS, lisansüstü ders, danışman görüşmesi, Özel ya da Mesai dışı. Diğer nedenler özel tarih olarak girilir.'); return false; }
        if (r.mesaide) { alert(`${MESAIDE_ILETI}\n\nMesai içindeki saatler için başka bir neden seçin.`); return false; }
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
        return [...KATEGORILER, BELIRSIZ].filter(x => say.has(x.k))
            .map(x => ({ k: x.k, ad: x.ad, simge: x.simge, adet: say.get(x.k).adet, kisi: say.get(x.k).kisiler.size }))
            .sort((a, b) => (a.k === '') - (b.k === '') || b.adet - a.adet);
    }

    function secenekleriDoldur() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        document.querySelectorAll('select.kisit-neden-sec').forEach(sel => {
            if (sel.options && sel.options.length) return;
            const varsayilan = sel.getAttribute('data-varsayilan') || '';
            sel.innerHTML = `<option value="">— Seçiniz —</option>` + KATEGORILER.filter(x => !(x.k === 'mesaidisi' && sel.hasAttribute && sel.hasAttribute('data-tarih'))).filter(x => !sel.hasAttribute || !sel.hasAttribute('data-haftalik') || haftalikNedenMi(x.k)).map(x => `<option value="${x.k}"${x.k === varsayilan ? ' selected' : ''}>${x.simge} ${x.ad}</option>`).join('');
        });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', secenekleriDoldur);
        else secenekleriDoldur();
    }

    window.KisitNeden = { KATEGORILER, BELIRSIZ, etiket, uygula, haftalikUygula, dagilim, secenekleriDoldur, haftalikNedenMi, haftalikDakika, denetle, kisiUyarisi, yoneticiOnayi };
})();
