'use strict';
/** Sınav bilgisinde "Önceki sınav (Vize, ...): X dk sürdü" — aynı dersin bir önceki sınavının süresi */
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./harness');

const GECMIS = [
    // Eski kayıt biçimi: kod adın içinde, boşluksuz ve " - " ayırıcısız
    { id: 1, name: 'MATH111 Analysis I', type: 'Vize', date: '2026-04-10', time: '10:00', duration: 120 },
    { id: 2, name: 'MATH111 Analysis I', type: 'Vize', date: '2026-11-12', time: '09:30', duration: 90 },
    // Teyitli gerçek süre planlanandan farklı
    { id: 3, name: 'MATH 401 - Mathematical Statistics', type: 'Vize', date: '2026-11-09', time: '13:30',
      duration: 120, scheduledDuration: 120, actualDuration: 90, durationConfirmed: true },
    // Benzer kodlu başka ders karışmamalı
    { id: 4, name: 'MATH1110 Başka Ders', type: 'Vize', date: '2026-11-20', time: '10:00', duration: 45 },
    // Sınav olmayan kayıt sayılmaz
    { id: 5, code: 'MATH 111', name: 'MATH 111 Toplantı', isNonExam: true, date: '2026-12-01', time: '10:00', duration: 30 }
];

function yukle() {
    const app = createApp({ now: new Date(2026, 11, 2, 12, 0) });
    app.raw(`DB.exams = ${JSON.stringify(GECMIS)};`);
    return app;
}

test('dersKoduAnahtari: farklı yazımlar aynı derse eşlenir', () => {
    const app = yukle();
    const r = app.run(`[
        dersKoduAnahtari({ name: 'MATH 111 - Analysis I' }),
        dersKoduAnahtari({ name: 'MATH111 Analysis I' }),
        dersKoduAnahtari({ code: 'MATH 111', name: 'xx' }),
        dersKoduAnahtari({ name: 'MATH1110 Başka' }),
        dersKoduAnahtari({ name: 'Analysis I' })
    ]`);
    assert.deepStrictEqual(r, ['MATH111', 'MATH111', 'MATH111', 'MATH1110', '']);
});

test('oncekiSinavSuresi: aynı dersin en son önceki sınavı (vize) bulunur', () => {
    const app = yukle();
    const o = app.run(`oncekiSinavSuresi({ id: 99, code: 'MATH 111', name: 'MATH 111 - Analysis I', date: '2027-01-04', time: '09:30', duration: 110 })`);
    assert.deepStrictEqual(o, { date: '2026-11-12', time: '09:30', type: 'Vize', sure: 90, planlanan: 90, teyitli: false });
    assert.strictEqual(
        app.run(`oncekiSureYazisi({ id: 99, name: 'MATH 111 - Analysis I', date: '2027-01-04', time: '09:30' })`),
        'Önceki sınav (Vize, 12.11.2026): 90 dk sürdü');
});

test('oncekiSinavSuresi: hocanın teyit ettiği gerçek süre kullanılır', () => {
    const app = yukle();
    const y = app.run(`oncekiSureYazisi({ id: 98, name: 'MATH 401 - Mathematical Statistics', date: '2027-01-13', time: '13:30' })`);
    assert.strictEqual(y, 'Önceki sınav (Vize, 09.11.2026): 90 dk sürdü (teyitli)');
});

test('oncekiSinavSuresi: kendisi ve sonraki sınavlar sayılmaz, kayıt yoksa boş', () => {
    const app = yukle();
    // Vizenin kendisi için önceki sınav: Nisan vizesi
    assert.strictEqual(app.run(`oncekiSinavSuresi(DB.exams.find(e => e.id === 2)).date`), '2026-04-10');
    assert.strictEqual(app.run(`oncekiSinavSuresi(DB.exams.find(e => e.id === 1))`), null);
    assert.strictEqual(app.run(`oncekiSureYazisi({ name: 'PHYS 113 - Physics', date: '2027-01-07', time: '18:15' })`), '');
    assert.strictEqual(app.run(`oncekiSureYazisi({ name: 'Ortak Sınav', date: '2027-01-07' })`), '');
});
