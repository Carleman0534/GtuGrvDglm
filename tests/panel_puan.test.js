/** Dönemlik puan: dönem başında en düşük 0, farklar devreder, dönem içinde sınav puanı olduğu gibi eklenir */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');
const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

const sinav = (id, pid, date, ek) => Object.assign({ id, name: 'S' + id, date, time: '10:00', duration: 90, proctorIds: [pid], proctorId: pid }, ek);
const TEMEL = [sinav(1, 1, '2026-05-05'), sinav(2, 2, '2026-10-06')];
function kur(exams, now = new Date(2026, 11, 22, 12, 0)) {
    const app = createApp({ now });
    app.setDB({ staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 100, tabanElle: true }, { id: 2, name: 'Ali Örnek', baseScore: 150, tabanElle: true }, { id: 3, name: 'Can Örnek', baseScore: 120, tabanElle: true }], exams, requests: [], constraints: {} });
    app.run('recalculateAllScores()');
    return app;
}
const puan = (app, gun) => app.run(`JSON.stringify((m => DB.staff.map(s => m.get(String(s.id))))(donemPuanlari(${gun ? `donemTarihAraligi('${gun}T12:00:00')` : ''})))`);
const oz = (app, gun, alan = 'puan') => JSON.parse(puan(app, gun)).map(k => k[alan]);

test('Dönem başında en düşük 0 olur, farklar devreder; toplam puan değişmez', () => {
    const app = kur(TEMEL);
    // Güz başı toplamları: 190, 150, 120 → devir 70, 30, 0
    assert.deepStrictEqual(oz(app, null, 'devir'), [70, 30, 0]);
    assert.deepStrictEqual(oz(app), [70, 120, 0]);
    assert.deepStrictEqual(oz(app, null, 'gorev'), [0, 1, 0]);
    assert.deepStrictEqual(app.run('DB.staff.map(s => s.totalScore)'), [190, 240, 120]);
});

test('Dönem içinde 90 puanlık sınav, en alttaki değişse bile alanın puanını tam 90 artırır', () => {
    const once = oz(kur(TEMEL)), sonra = oz(kur(TEMEL.concat(sinav(3, 3, '2026-12-30'))));
    assert.deepStrictEqual(sonra.map((p, i) => p - once[i]), [0, 0, 90]);
});

test('Yeni dönemde önceki dönemin farkları devreder, kişiler arası fark hiç değişmez', () => {
    const l = TEMEL.concat(sinav(3, 3, '2026-12-30'), sinav(4, 1, '2027-03-10'));
    const app = kur(l, new Date(2027, 2, 15, 12, 0));
    assert.deepStrictEqual(oz(app, null, 'devir'), [0, 50, 20]);
    assert.deepStrictEqual(oz(app), [90, 50, 20]);
    const t = app.run('DB.staff.map(s => s.totalScore)'), p = oz(app);
    p.forEach((x, i) => assert.strictEqual(x - p[0], t[i] - t[0]));
    // Kapanan güz, sonradan eklenen bahar sınavından etkilenmez
    assert.deepStrictEqual(oz(app, '2026-12-22'), oz(kur(TEMEL.concat(sinav(3, 3, '2026-12-30')))));
});

test('Sınav dışı görev ayrı toplanır ve sınav puanına karışmaz', () => {
    const app = kur(TEMEL.concat(sinav(5, 1, '2026-08-20', { isNonExam: true }), sinav(6, 2, '2026-11-03', { isNonExam: true })));
    assert.deepStrictEqual(oz(app), [70, 120, 0]);
    assert.deepStrictEqual(oz(app, null, 'disiPuan'), [90, 90, 0]);
    assert.deepStrictEqual(oz(app, null, 'disiGorev'), [0, 1, 0]);
});

test('Arşivlenen eski sınavlar devir puanını değiştirmez', () => {
    const app = kur(TEMEL);
    const once = puan(app);
    app.run('DB.sinavArsivi = [arsivOzeti(DB.exams[0])]; DB.exams = [DB.exams[1]]; recalculateAllScores()');
    assert.strictEqual(puan(app), once);
});

test('donemPuani önbelleği puan değişince yenilenir', () => {
    const app = kur(TEMEL);
    assert.strictEqual(app.run('donemPuani(DB.staff[2])'), 0);
    app.run(`DB.exams.push(${JSON.stringify(sinav(7, 3, '2026-12-30'))}); recalculateAllScores()`);
    assert.strictEqual(app.run('donemPuani(DB.staff[2])'), 90);
});

test('Panel dönemleri: ilk sınavın döneminden bu akademik yılın yazına kadar', () => {
    const app = kur(TEMEL);
    app.raw(oku('donem_panel.js'));
    assert.deepStrictEqual(Array.from(app.raw('PanelDonem').donemler(), d => d.a.ad), ['2025-2026 Bahar', '2025-2026 Yaz', '2026-2027 Güz', '2026-2027 Bahar', '2026-2027 Yaz']);
    assert.match(app.raw("PanelDonem.aciklama(donemTarihAraligi('2027-03-01'))"), /Henüz başlamadı/);
    ['app.js', 'logic.js', 'index.html'].forEach(f => assert.ok(!/panelPuanSiralamasi|panel-puan-notu/.test(oku(f)), f));
});
