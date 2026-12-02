'use strict';
/** Takasın puan dengesine etkisi: hesap, doğrudan takas önerileri ve akıllı takas sıralaması */
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./harness');

const DOSYALAR = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'swap_market.js'];

// Toplam puanlar: Bir 1500, İki 1450, Üç 1480, Dört 1520. Sınav puanları elle verilir (yeniden hesaplanmaz).
function yukle() {
    const app = createApp({ now: new Date(2026, 11, 2, 12, 0), files: DOSYALAR });
    app.setDB({
        staff: [
            { id: 1, name: 'Arş. Gör. Test Bir', totalScore: 1500, baseScore: 1400 },
            { id: 2, name: 'Arş. Gör. Test İki', totalScore: 1450, baseScore: 1400 },
            { id: 3, name: 'Arş. Gör. Test Üç', totalScore: 1480, baseScore: 1400 },
            { id: 4, name: 'Arş. Gör. Test Dört', totalScore: 1520, baseScore: 1400 }
        ],
        exams: [
            { id: 10, name: 'MATH 111 - Analysis I', type: 'Final', date: '2027-01-04', time: '09:30', duration: 120, score: 40, proctorIds: [1] },
            { id: 20, name: 'MATH 113 - Linear Algebra', type: 'Final', date: '2027-01-05', time: '09:30', duration: 120, score: 15, proctorIds: [2] },
            { id: 30, name: 'MATH 203 - Diff. Eq.', type: 'Final', date: '2027-01-06', time: '09:30', duration: 120, score: 30, proctorIds: [3] },
            { id: 40, name: 'MATH 209 - Algebra', type: 'Final', date: '2027-01-07', time: '09:30', duration: 120, score: 60, proctorIds: [4] },
            // Bir ile aynı saatte: Bir bu sınava gidemez → takas önerilmemeli
            { id: 50, name: 'MATH 211 - Analysis III', type: 'Final', date: '2027-01-04', time: '09:30', duration: 120, score: 20, proctorIds: [2] }
        ],
        requests: [], constraints: [], logs: [], notifications: [], isDraftMode: true
    }, { recalc: false });
    return app;
}

test('takasDengeEtkisi: iki kişinin toplamı ve aradaki fark doğru hesaplanır', () => {
    const app = yukle();
    // Bir (1500) 40'lık sınavını İki'nin (1450) 15'lik sınavıyla değişir: Bir 1475, İki 1475 → fark 50 → 0
    const e = app.run(`takasDengeEtkisi(DB.exams.find(e => e.id === 10), 1, DB.exams.find(e => e.id === 20), 2)`);
    assert.deepStrictEqual(e, { aOnce: 1500, aSonra: 1475, bOnce: 1450, bSonra: 1475, farkOnce: 50, farkSonra: 0, degisim: -50, durum: 'iyilesir' });
    // Bir (1500) 40'lık sınavını Dört'ün (1520) 60'lık sınavıyla değişir: 1520 / 1500 → fark 20 → 20
    assert.strictEqual(app.run(`takasDengeEtkisi(DB.exams.find(e => e.id === 10), 1, DB.exams.find(e => e.id === 40), 4).durum`), 'notr');
    // İki (1450) 15'lik sınavını Dört'ün (1520) 60'lık sınavıyla değişir: 1495 / 1475 → fark 70 → 20 (iyileşir);
    // tersine Dört düşük puanlıyı alsaydı fark büyürdü
    assert.strictEqual(app.run(`takasDengeEtkisi(DB.exams.find(e => e.id === 40), 4, DB.exams.find(e => e.id === 20), 2).durum`), 'iyilesir');
    // Puanı yüksek olan (Dört) daha yüksek puanlı sınavı alırsa fark büyür
    assert.strictEqual(app.run(`takasDengeEtkisi({ id: 1, score: 10 }, 4, { id: 2, score: 60 }, 2).durum`), 'bozar');
    assert.match(app.run(`takasDengeYazisi(takasDengeEtkisi(DB.exams.find(e => e.id === 10), 1, DB.exams.find(e => e.id === 20), 2))`),
        /^⚖️ Dengeyi iyileştirir · aradaki puan farkı 50 → 0$/);
});

test('takasDengeEtkisi: sınav dışı görevin puanı toplam puana sayılmaz', () => {
    const app = yukle();
    const e = app.run(`takasDengeEtkisi(Object.assign({}, DB.exams.find(e => e.id === 10), { isNonExam: true }), 1, DB.exams.find(e => e.id === 20), 2)`);
    assert.deepStrictEqual([e.aSonra, e.bSonra], [1515, 1435]);
});

test('Doğrudan takas önerileri: yalnızca uygun ve dengeyi iyileştirenler, en dengeli önce', () => {
    const app = yukle();
    const r = app.run(`SwapMarket.dengeliTakasOnerileri(DB.exams.find(e => e.id === 10), '1').map(o => [o.exam.id, o.staffId, o.etki.farkSonra])`);
    // 30 (Üç: 1490/1490, fark 0) ve 50 (İki: 1480/1470, fark 10) iyileştirir, en dengeli önce; 40 (Dört) nötr.
    // 20 dengeyi iyileştirse de İki, Bir'in sınavı saatinde 50'de görevli olduğu için önerilmez.
    assert.deepStrictEqual(r, [[30, '3', 0], [50, '2', 10]]);
});

test('Akıllı takas önerileri puan dengesine göre sıralanır', () => {
    const app = yukle();
    const r = app.run(`findSmartSwaps(4).map(m => [m.otherExam.id, m.denge.degisim])`);
    assert.ok(r.length >= 2, JSON.stringify(r));
    for (let i = 1; i < r.length; i++) assert.ok(r[i - 1][1] <= r[i][1] + 0.01, `sıralama bozuk: ${JSON.stringify(r)}`);
    // Dört (1520, 60 puan) ↔ İki'nin 50 sınavı (20 puan): 1480 / 1490 → fark 70 → 10 (en dengeli)
    assert.strictEqual(r[0][0], 50);
});
