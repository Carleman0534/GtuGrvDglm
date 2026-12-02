'use strict';
/** Sabit gözetmen (hoca talebi): adalet simülasyonu ve takas önerileri bu görevleri taşımaz */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

function yukle(mutate) {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    if (mutate) mutate(fx);
    app.setDB(fx);
    return app;
}

/** Bir öneri, verilen (sınav, kişi) görevini kişiden alıyor mu? */
const tasiyorMu = (a, examId, staffId) => a.type === 'transfer'
    ? String(a.examId) === String(examId) && String(a.fromStaff.id) === String(staffId)
    : (String(a.examFromA.id) === String(examId) && String(a.staffA.id) === String(staffId)) ||
      (String(a.examFromB.id) === String(examId) && String(a.staffB.id) === String(staffId));

const gorevleri = (a) => a.type === 'transfer'
    ? [[a.examId, a.fromStaff.id]]
    : [[a.examFromA.id, a.staffA.id], [a.examFromB.id, a.staffB.id]];

test('sabitGozetmenAyarla: yalnızca sınavdaki gözetmen sabitlenir, kaldırılabilir', () => {
    const app = yukle();
    const [examId, pid, yabanci] = app.run(`(() => {
        const ex = DB.exams.find(e => sinavAktifMi(e) && (e.proctorIds || []).length);
        const yok = DB.staff.find(s => !(ex.proctorIds || []).map(String).includes(String(s.id)));
        return [ex.id, ex.proctorIds[0], yok.id];
    })()`);
    assert.equal(app.run(`sabitGozetmenAyarla(${examId}, ${yabanci}, true)`), false, 'sınavda olmayan kişi sabitlenemez');
    assert.equal(app.run(`sabitGozetmenAyarla(${examId}, ${pid}, true, 'Hoca talebi')`), true);
    assert.equal(app.run(`sabitGozetmenMi(DB.exams.find(e => e.id === ${examId}), ${pid})`), true);
    assert.equal(app.run(`sabitGozetmenBilgisi(DB.exams.find(e => e.id === ${examId}), ${pid}).not`), 'Hoca talebi');
    assert.equal(app.run(`sabitGorevler().length`), 1);
    // Gözetmen başka yolla sınavdan çıkarılırsa artık sabit sayılmaz
    assert.equal(app.run(`sabitGozetmenMi(Object.assign({}, DB.exams.find(e => e.id === ${examId}), { proctorIds: [], proctorId: null }), ${pid})`), false);
    assert.equal(app.run(`sabitGozetmenAyarla(${examId}, ${pid}, false)`), true);
    assert.equal(app.run(`DB.exams.find(e => e.id === ${examId}).sabitGozetmenler`), undefined);
});

test('Adalet simülasyonu sabit görevleri taşımaz, diğerlerini dengelemeye devam eder', () => {
    const serbest = yukle().run(`simulateFairnessOptimization(10, 'exam').suggestedActions`);
    assert.ok(serbest.length > 0, 'fixture dengesiz olmalı');

    // Simülasyonun taşıdığı tüm görevleri sabitle → o görevler bir daha önerilmemeli
    const sabitler = serbest.flatMap(gorevleri);
    const app = yukle((fx) => {
        sabitler.forEach(([eid, sid]) => {
            const ex = fx.exams.find(e => String(e.id) === String(eid));
            ex.sabitGozetmenler = Object.assign(ex.sabitGozetmenler || {}, { [String(sid)]: { not: 'Hoca talebi' } });
        });
    });
    const sonuc = app.run(`simulateFairnessOptimization(10, 'exam')`);
    for (const a of sonuc.suggestedActions) {
        for (const [eid, sid] of sabitler) assert.ok(!tasiyorMu(a, eid, sid), `sabit görev taşındı: sınav ${eid}, kişi ${sid}`);
    }
    assert.equal(sonuc.sabitGorevSayisi, app.run('sabitGorevler().length'));
    assert.ok(sonuc.sabitGorevSayisi > 0);
});

test('Akıllı takas önerileri sabit görevleri önermez', () => {
    const app = yukle();
    const oneri = app.run(`(() => {
        for (const s of DB.staff) { const m = findSmartSwaps(s.id); if (m.length) return { sid: s.id, my: m[0].myExam.id, other: m[0].otherExam.id, oid: m[0].otherStaff.id }; }
        return null;
    })()`);
    assert.ok(oneri, 'fixture en az bir akıllı takas önermeli');
    app.run(`sabitGozetmenAyarla(${oneri.other}, ${oneri.oid}, true)`);
    app.run(`sabitGozetmenAyarla(${oneri.my}, ${oneri.sid}, true)`);
    const sonra = app.run(`findSmartSwaps(${oneri.sid})`);
    assert.ok(!sonra.some(m => String(m.myExam.id) === String(oneri.my)), 'kendi sabit görevim önerilmemeli');
    assert.ok(!sonra.some(m => String(m.otherExam.id) === String(oneri.other) && String(m.otherStaff.id) === String(oneri.oid)),
        'karşı tarafın sabit görevi önerilmemeli');
});

test('sinav_duzenleme.js logic.js ile hatasız yüklenir; sabit rozeti yalnızca sabit görevde çıkar', () => {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'sinav_duzenleme.js'] });
    app.setDB(buildFixture());
    for (const ad of ['oncekiSureHtml', 'sureUygulaButonu', 'programHucreVerisi', 'sabitRozetHtml', 'sabitDugmeHtml']) {
        assert.equal(app.run(`typeof ${ad}`), 'function', ad);
    }
    const [examId, pid] = app.run(`(() => { const ex = DB.exams.find(e => sinavAktifMi(e) && (e.proctorIds || []).length); return [ex.id, ex.proctorIds[0]]; })()`);
    assert.equal(app.run(`sabitRozetHtml(DB.exams.find(e => e.id === ${examId}), ${pid})`), '');
    app.run(`sabitGozetmenAyarla(${examId}, ${pid}, true, 'Hoca talebi')`);
    assert.match(app.run(`sabitRozetHtml(DB.exams.find(e => e.id === ${examId}), ${pid})`), /📌 Sabit/);
});
