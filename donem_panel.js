/**
 * Paneldeki puan tabloları için dönem seçimi: Güz | Bahar | Yaz (ve akademik yıl).
 * Hesap logic.js'teki donemPuanlari()'ndadır; burası yalnızca hangi dönemin gösterileceğini belirler.
 */
(function () {
    'use strict';
    const TUR = [['Güz', '🍂'], ['Bahar', '🌱'], ['Yaz', '☀️']];
    let secili = null;   // { yil: akademik yılın başladığı yıl, tur: 0|1|2 }; null = içinde bulunulan dönem

    const bugun = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const tr = (t) => String(t).split('-').reverse().join('.');
    const coz = (a) => ({ yil: Number(a.ad.slice(0, 4)), tur: TUR.findIndex(t => a.ad.endsWith(t[0])) });
    /** Seçimin tarih aralığı: dönemin ortasındaki bir gün donemTarihAraligi'na sorulur (sınırlar tek yerde durur) */
    const aralik = ({ yil, tur }) => donemTarihAraligi([new Date(yil, 10, 1), new Date(yil + 1, 3, 1), new Date(yil + 1, 7, 1)][tur]);

    function ilkTarih() {
        return puanSinavlari(DB).reduce((m, e) => (e && /^\d{4}-/.test(e.date || '') && e.date < m ? e.date : m), bugun());
    }
    /** Gösterilebilir dönemler: ilk sınavın döneminden, içinde bulunulan akademik yılın sonuna kadar */
    function donemler() {
        const ilk = ilkTarih(), son = coz(donemTarihAraligi()).yil, out = [];
        for (let yil = coz(donemTarihAraligi(ilk + 'T12:00:00')).yil; yil <= son; yil++) {
            TUR.forEach((_, tur) => { const a = aralik({ yil, tur }); if (a.bit >= ilk) out.push({ yil, tur, a }); });
        }
        return out;
    }
    function panelDonemi() { return secili ? aralik(secili) : donemTarihAraligi(); }

    function aciklama(a) {
        const g = bugun(), sure = `${tr(a.bas)} – ${tr(a.bit)}`;
        if (g < a.bas) return `${sure} · Henüz başlamadı. Şimdiki duruma göre devredecek puanlar görünüyor; önceki dönem kapanınca kesinleşir.`;
        return `${sure} · ${g > a.bit ? 'Kapanmış dönem. ' : ''}Dönem başında en düşük toplam 0 kabul edildi, aradaki farklar devretti. Ayrıntı için puanın üzerine gelin.`;
    }
    function ciz() {
        const el = document.getElementById('panel-donem');
        if (!el) return;
        const liste = donemler(), a = panelDonemi(), s = coz(a);
        const yillar = [...new Set(liste.map(d => d.yil))];
        el.innerHTML = `<div class="panel-donem-ust">
                <div class="panel-donem-sekmeler" role="group" aria-label="Dönem">${liste.filter(d => d.yil === s.yil).map(d =>
        `<button type="button" class="audit-tab${d.tur === s.tur ? ' active' : ''}" aria-pressed="${d.tur === s.tur}" onclick="panelDonemSec(${d.yil}, ${d.tur})">${TUR[d.tur][1]} ${TUR[d.tur][0]}</button>`).join('')}</div>
                ${yillar.length > 1 ? `<select aria-label="Akademik yıl" onchange="panelDonemSec(Number(this.value))">${yillar.map(y => `<option value="${y}"${y === s.yil ? ' selected' : ''}>${y}-${y + 1}</option>`).join('')}</select>` : `<span>${s.yil}-${s.yil + 1}</span>`}
            </div><p>${aciklama(a)}</p>`;
    }
    /** tur verilmezse o yılın: içinde bulunulan yılsa şimdiki, geçmiş yılsa son dönemi */
    function panelDonemSec(yil, tur) {
        const simdi = coz(donemTarihAraligi());
        const t = tur !== undefined ? tur : yil === simdi.yil ? simdi.tur : 2;
        secili = yil === simdi.yil && t === simdi.tur ? null : { yil, tur: t };
        renderDashboard();
    }
    const ipucu = (devir, donem) => `Devir ${devir.toLocaleString('tr-TR')} + bu dönem ${donem.toLocaleString('tr-TR')}`;

    Object.assign(window, { panelDonemi, panelDonemSec, panelDonemCiz: ciz, panelPuanIpucu: ipucu, PanelDonem: { donemler, aciklama } });
})();
