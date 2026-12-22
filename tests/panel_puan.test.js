/** Paneldeki sınav puanı tablosu: en düşük toplam 0 gösterilir, gerçek puan ve sıra değişmez */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('./harness.js');

const sirala = l => createApp().run(`panelPuanSiralamasi(${JSON.stringify(l)})`);

test('En alttaki 0 alır; sıra ve aradaki farklar gerçek puanla aynıdır', () => {
    const l = [{ id: 1, totalScore: 4474 }, { id: 2, totalScore: 4604.63 }, { id: 3, totalScore: 4581.25 }, { id: 4, totalScore: 4580.56 }];
    const r = sirala(l);
    assert.deepStrictEqual(r.satirlar.map(x => [x.s.id, x.puan]), [[2, 130.63], [3, 107.25], [4, 106.56], [1, 0]]);
    assert.strictEqual(r.taban, 4474);
    r.satirlar.forEach(x => assert.strictEqual(x.s.totalScore, l.find(s => s.id === x.s.id).totalScore));
});

test('Eşit en düşük puanlar 0 olur; boş liste ve puansız personel hata vermez', () => {
    assert.deepStrictEqual(sirala([{ id: 1, totalScore: 10 }, { id: 2, totalScore: 10 }]).satirlar.map(x => x.puan), [0, 0]);
    assert.deepStrictEqual(sirala([]), { taban: 0, satirlar: [] });
    assert.deepStrictEqual(sirala([{ id: 1 }, { id: 2, totalScore: 5 }]).satirlar.map(x => x.puan), [5, 0]);
});
