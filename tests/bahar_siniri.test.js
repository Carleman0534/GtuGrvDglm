const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

test('Bahar döneminde 15 hafta içi günden fazla özel tarih kaydedilmez', () => {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'donem_hazirlik.js'] });
    const fx = buildFixture();
    const ad = fx.staff[0].name;
    // 15 Şubat – 5 Mart 2027: 15 hafta içi gün
    fx.constraints[ad] = [{ startDate: '2027-02-15', endDate: '2027-03-05', allDay: true }];
    app.setDB(fx);
    const asiyor = (c) => app.run(`baharSiniriAsiyorMu(${JSON.stringify(ad)}, ${JSON.stringify(c)})`);
    assert.equal(asiyor({ date: '2027-03-15', allDay: true }), true, '16. gün');
    assert.equal(asiyor({ date: '2027-03-15', start: '10:00', end: '12:00' }), true, 'birkaç saat de günü kullanır');
    assert.equal(asiyor({ date: '2027-03-01', allDay: true }), false, 'zaten sayılan gün');
    assert.equal(asiyor({ date: '2027-03-13', allDay: true }), false, 'hafta sonu');
    assert.equal(asiyor({ date: '2027-03-15', start: '18:00', end: '20:00' }), false, 'mesai dışı');
    assert.equal(asiyor({ date: '2026-12-01', allDay: true }), false, 'güz dönemi');
    const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
    assert.match(src, /asiyor \|\| baharSiniriAsiyorMu\(staff\.name, newConstraint\)/);
});
