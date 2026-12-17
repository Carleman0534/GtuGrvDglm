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

    /** Haftalık ızgara: aynı gün + saatteki eski kısıtın nedeni korunur; yenilere ızgaranın seçimi yazılır */
    function haftalikUygula(eskiler, yeniler, selectId) {
        const anahtar = (c) => [c.day, c.start, c.end].join('|');
        const eski = new Map();
        (eskiler || []).forEach(c => { if (c && c.neden && c.day !== undefined && c.day !== null && c.day !== '') eski.set(anahtar(c), c.neden); });
        const el = typeof document !== 'undefined' ? document.getElementById(selectId || 'vcg-neden') : null;
        const secim = el && bul(el.value) ? el.value : '';
        return (yeniler || []).map(c => {
            const n = eski.get(anahtar(c)) || c.neden || secim;
            return n ? Object.assign({}, c, { neden: n }) : c;
        });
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
            sel.innerHTML = `<option value="">— Seçiniz —</option>` + KATEGORILER.map(x => `<option value="${x.k}"${x.k === varsayilan ? ' selected' : ''}>${x.simge} ${x.ad}</option>`).join('');
        });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', secenekleriDoldur);
        else secenekleriDoldur();
    }

    window.KisitNeden = { KATEGORILER, BELIRSIZ, etiket, uygula, haftalikUygula, dagilim, secenekleriDoldur };
})();
