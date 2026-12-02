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

// ---- Aktif sınavlarda süre farkı uyarısı ve önceki süreyi uygulama ----
function yukleAktif() {
    const app = createApp({ now: new Date(2026, 11, 2, 12, 0) });
    app.setDB({
        staff: [{ id: 1, name: 'Arş. Gör. Test Bir', baseScore: 0 }, { id: 2, name: 'Arş. Gör. Test İki', baseScore: 0 }],
        exams: [
            { id: 1, name: 'MATH111 Analysis I', type: 'Vize', date: '2026-11-12', time: '09:30', duration: 90, proctorIds: [1] },
            { id: 2, name: 'MATH 111 - Analysis I', code: 'MATH 111', type: 'Final', date: '2027-01-04', time: '09:30',
              endTime: '11:20', duration: 110, scheduledDuration: 110, proctorIds: [2] },
            { id: 3, name: 'MATH209 Algebra I', type: 'Vize', date: '2026-11-18', time: '13:30', duration: 120, proctorIds: [1] },
            { id: 4, name: 'MATH 209 - Algebra I', type: 'Final', date: '2027-01-04', time: '13:30', duration: 120, proctorIds: [1] },
            // Geçmiş (bitmiş) sınav: süresi önceki sınavdan farklı olsa da aktif değil
            { id: 5, name: 'MATH211 Analysis III', type: 'Vize', date: '2026-04-10', time: '09:30', duration: 120, proctorIds: [1] },
            { id: 6, name: 'MATH211 Analysis III', type: 'Vize', date: '2026-11-16', time: '09:30', duration: 90, proctorIds: [1] }
        ],
        requests: [], constraints: [], logs: [], notifications: [], isDraftMode: true
    });
    return app;
}

test('aktifSureFarklari: yalnızca bitmemiş ve süresi farklı sınavlar listelenir', () => {
    const app = yukleAktif();
    const r = app.run(`aktifSureFarklari().map(x => [x.ex.id, x.ex.duration, x.onceki.sure])`);
    assert.deepStrictEqual(r, [[2, 110, 90]], 'MATH 209 aynı süre, MATH 211 vizesi geçmişte');
});

test('oncekiSureyiUygula: süre, planlanan süre, bitiş saati ve puan güncellenir', () => {
    const app = yukleAktif();
    const once = app.run(`DB.exams.find(e => e.id === 2).score`);
    assert.strictEqual(app.run(`oncekiSureyiUygula(2)`), true);
    const ex = app.run(`DB.exams.find(e => e.id === 2)`);
    assert.deepStrictEqual([ex.duration, ex.scheduledDuration, ex.endTime], [90, 90, '11:00']);
    assert.ok(ex.score < once, `puan düşmeli (${once} → ${ex.score})`);
    assert.deepStrictEqual(app.run(`aktifSureFarklari()`), [], 'uygulandıktan sonra uyarı kalmamalı');
    // Tekrar uygulamak ve geçmiş/aynı süreli sınava uygulamak değişiklik yapmaz
    assert.strictEqual(app.run(`oncekiSureyiUygula(2)`), false);
    assert.strictEqual(app.run(`oncekiSureyiUygula(4)`), false);
    assert.strictEqual(app.run(`oncekiSureyiUygula(6)`), false);
});
