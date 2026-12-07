'use strict';
/**
 * Cuma katsayısı (7 Aralık 2026 ve sonrası):
 *   13:30'a kadar normal; 13:30–20:00 30 dk dilimlerle 1.25 → 2.00; 20:00 sonrası en az 2.00.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./harness');

function yukle() {
    const app = createApp({ now: new Date(2026, 11, 7, 12, 0) });
    app.raw('DB.requests = [];');
    return app;
}
const puan = (app, tarih, saat, dk) => app.run(`puanDokumu(getSafeDate('${tarih}', '${saat}'), ${dk}).toplam`);

test('Cuma dilim katsayıları: 13:30–20:00 30 dk dilimlerle 1.25 → 2.00', () => {
    const app = yukle();
    const k = (s, d) => app.run(`cumaDilimKatsayisi(${s * 60 + d})`);
    assert.equal(k(13, 0), null, '13:30 öncesi Cuma kuralı yok');
    assert.equal(k(13, 30), 1.25);
    assert.equal(k(13, 59), 1.25, 'dilim içinde sabit');
    assert.equal(k(14, 0), 1.3125);
    assert.equal(k(16, 30), 1.625);
    assert.equal(k(17, 0), 1.6875);
    assert.equal(k(19, 0), 1.9375);
    assert.equal(k(19, 30), 2.0, '19:30–20:00 dilimi 2.00');
    assert.equal(k(21, 0), 2.0);
    // 13 dilim, eşit adım 0.0625
    const dilimler = Array.from({ length: 13 }, (_, i) => k(13, 30 + i * 30));
    dilimler.slice(1).forEach((v, i) => assert.equal(v - dilimler[i], 0.0625));
});

test('Cuma puanı: 13:30 öncesi normal, sonrası artar', () => {
    const app = yukle();
    // Cuma 8 Ocak 2027 ile Perşembe 7 Ocak 2027 karşılaştırması
    assert.equal(puan(app, '2027-01-08', '09:30', 120), puan(app, '2027-01-07', '09:30', 120), '13:30 öncesi aynı');
    assert.equal(puan(app, '2027-01-08', '11:30', 120), puan(app, '2027-01-07', '11:30', 120), '11:30–13:30 aynı');
    // 14:30–16:30: 30×(1.375 + 1.4375 + 1.5 + 1.5625) = 176.25
    assert.equal(puan(app, '2027-01-08', '14:30', 120), 176.25);
    assert.equal(puan(app, '2027-01-07', '14:30', 120), 120);
    // 13:00–14:00: 30 dk normal (×1) + 30 dk ×1.25
    assert.equal(puan(app, '2027-01-08', '13:00', 60), 67.5);
    // 13:30–20:00: 13 dilim, ortalama 1.625 → 13 × 30 × 1.625 = 633.75
    assert.equal(puan(app, '2027-01-08', '13:30', 390), 633.75);
    // 20:00 sonrası en az 2.00; normal akşam (21:00'den sonra 2.10, 2.25) daha yüksekse o
    assert.equal(puan(app, '2027-01-08', '20:00', 150), 30 * 2 + 30 * 2 + 30 * 2.1 + 30 * 2.1 + 30 * 2.25);
});

test('Cuma hiçbir saatte normal hafta içinden az puan vermez', () => {
    const app = yukle();
    for (let dk = 8 * 60; dk <= 22 * 60; dk += 15) {
        const saat = `${String(Math.floor(dk / 60)).padStart(2, '0')}:${String(dk % 60).padStart(2, '0')}`;
        assert.ok(puan(app, '2027-01-08', saat, 90) >= puan(app, '2027-01-07', saat, 90), `Cuma ${saat}`);
    }
});

test('Geçmiş Cuma sınavları ve resmî tatile denk gelen Cuma değişmez', () => {
    const app = yukle();
    // 4 Aralık 2026 Cuma (kural öncesi) = Perşembe 3 Aralık ile aynı
    assert.equal(puan(app, '2026-12-04', '14:30', 120), puan(app, '2026-12-03', '14:30', 120));
    assert.equal(app.run(`cumaKatsayisiGecerliMi(getSafeDate('2026-12-04', '14:30'))`), false);
    assert.equal(app.run(`cumaKatsayisiGecerliMi(getSafeDate('2027-01-08', '14:30'))`), true);
    assert.equal(app.run(`cumaKatsayisiGecerliMi(getSafeDate('2027-01-07', '14:30'))`), false, 'Perşembe');
    // Döküm satırları toplamla tutarlı (Puanım nasıl hesaplandı?)
    const d = app.run(`puanDokumu(getSafeDate('2027-01-08', '16:00'), 150)`);
    const toplamSatir = Math.round(d.satirlar.reduce((a, s) => a + s.puan, 0) * 100) / 100;
    assert.ok(Math.abs(toplamSatir - d.toplam) < 0.05, `${toplamSatir} ≈ ${d.toplam}`);
    assert.equal(d.cuma, true);
});
