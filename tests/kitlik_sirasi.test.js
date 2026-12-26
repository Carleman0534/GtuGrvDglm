/**
 * Toplu atamada "kıt sınav önce" sıralaması (logic.js → atamaSirasi).
 * Saat: 8 Kasım 2026 Pazar 12:00 (yerel) — fixture.js; 13 Kasım 2026 Cuma.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const CUMA = '2026-11-13';

// Kıt sınav X (Cuma 10:00, 60 dk): yalnızca A uygun. Çakışan Y (10:30, 120 dk, daha yüksek puan): herkes uygun.
function kitSenaryo() {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    // Canlı veride olduğu gibi: personel listesi yalnızca gözetmenlik alanlar
    fx.staff = fx.staff.filter(s => /Arş\. Gör\./.test(s.name));
    app.setDB(fx);
    // A: dönem sonu beklenen puanı en düşük aktif gözetmen (her sınavda ilk tercih)
    const A = app.run(`(() => { const f = getFutureBalanceMap(); return getActiveProctorStaff(DB.staff)
        .sort((a, b) => projectedTermScore(a, f) - projectedTermScore(b, f))[0].id; })()`);
    // A dışındaki herkes Cuma 09:30–10:00 kısıtlı (Y'ye 30 dk pay kalır): X'e (10:00) yalnızca A uygun, Y'ye (10:30) herkes
    const Aad = app.run(`DB.staff.find(s => s.id === ${A}).name`);
    app.run('DB.staff.map(s => s.name)').filter(n => n !== Aad).forEach(n => { fx.constraints[n] = [{ day: 5, start: '09:30', end: '10:00' }]; });
    fx.exams.push(
        { id: 'X', name: 'KIT X', type: 'Final', date: CUMA, time: '10:00', duration: 60, location: 'D1', proctorIds: [], proctorId: null },
        { id: 'Y', name: 'BOL Y', type: 'Final', date: CUMA, time: '10:30', duration: 120, location: 'D2', proctorIds: [], proctorId: null }
    );
    app.setDB(fx);
    return { app, A };
}

test('Kıt sınav önce sıralanır; kıt olmayanlar eskisi gibi puanı yüksek önce', () => {
    const { app } = kitSenaryo();
    const sira = app.run(`atamaSirasi(DB.exams.filter(e => e.id === 'X' || e.id === 'Y')).map(e => e.id)`);
    assert.deepEqual(sira, ['X', 'Y'], 'X tek kişiye kıt: önce');
    // Kıtlık yoksa: puanı yüksek önce (eski davranış)
    const app2 = createApp({ now: NOW });
    const fx = buildFixture();
    fx.exams.push(
        { id: 'K', name: 'Kısa', date: CUMA, time: '10:00', duration: 60, proctorIds: [] },
        { id: 'U', name: 'Uzun', date: CUMA, time: '14:00', duration: 150, proctorIds: [] }
    );
    app2.setDB(fx);
    assert.deepEqual(app2.run(`atamaSirasi(DB.exams.filter(e => e.id === 'K' || e.id === 'U')).map(e => e.id)`), ['U', 'K']);
});

test('AI Optimizasyon: kıt sınav, çakışan yüksek puanlı sınav yüzünden gözetmensiz kalmaz', () => {
    const { app, A } = kitSenaryo();
    // Eski sıralama (puan önce): Y önce işlenir, A'yı alır; X için kimse kalmaz
    const eski = kitSenaryo().app;
    eski.raw(`atamaSirasi = (exams) => [...exams].sort((a, b) => calculateScore(getSafeDate(b.date, b.time), b.duration) - calculateScore(getSafeDate(a.date, a.time), a.duration));`);
    eski.run('runGlobalOptimization()');
    assert.equal(eski.run(`DB.exams.find(e => e.id === 'X').proctorIds.length`), 0, 'eski sıralamada X gözetmensiz kalıyordu');

    const res = app.run('runGlobalOptimization()');
    const X = app.run(`DB.exams.find(e => e.id === 'X')`);
    const Y = app.run(`DB.exams.find(e => e.id === 'Y')`);
    assert.deepEqual(X.proctorIds, [A], 'X tek uygun kişiye (A) gider');
    assert.equal(Y.proctorIds.length, 1);
    assert.notEqual(Y.proctorIds[0], A, 'Y başka birine');
    assert.equal(res.failed, 0);
});
