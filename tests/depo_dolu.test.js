/**
 * Tarayıcı deposu doluyken veri kaybı olmamalı.
 * 22.12.2026: deposu dolu bir tarayıcı günler öncesinin yerel kopyasına dönüp onu sunucuya yazmış,
 * yeni eklenen sınavlar ve kısıtlar silinmişti.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');

const KASA = 'gozetmenlik_snapshot_vault_v1';
const sinav = (id, name) => ({ id, name, date: '2026-12-29', time: '13:00', duration: 120, location: 'Amfi 2', proctorIds: [1], proctorId: 1 });
const veri = (ek) => Object.assign({
    _rev: 5,
    staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 0 }, { id: 2, name: 'Ali Örnek', baseScore: 0 }],
    exams: [sinav(10, 'MATH 101')], constraints: {}, requests: [],
    auditLogs: Array.from({ length: 120 }, (_, i) => ({ id: i + 1, action: 'Kayıt ' + i, details: 'x' }))
}, ek);

/** sigar(anahtar, metin) false döndürürse yazma kota hatası verir */
function kur({ sunucuVerisi, eski, sigar, tamponYukle }) {
    const app = createApp({ now: new Date(2026, 11, 22, 9, 0) });
    const g = app.raw('globalThis');
    const s = { metin: JSON.stringify(sunucuVerisi), yazma: 0 };
    g.AbortController = AbortController;
    g.Response = Response;
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') { s.yazma++; s.metin = o.body; return new Response('{}', { status: 200 }); }
        return new Response(s.metin, { status: 200, headers: { ETag: 'e' } });
    };
    const DB_KEY = app.raw('DB_KEY');
    const ls = g.localStorage;
    if (eski) ls.setItem(DB_KEY, JSON.stringify(eski));
    if (tamponYukle) tamponYukle(ls);
    const asil = ls.setItem;
    ls.setItem = (k, v) => {
        if (!sigar(k, String(v), ls, DB_KEY)) { const e = new Error('kota'); e.name = 'QuotaExceededError'; throw e; }
        asil(k, v);
    };
    app.raw(fs.readFileSync(path.join(ROOT, 'veri_koruma.js'), 'utf8'));
    return { app, g, ls, DB_KEY, s, sunucu: () => JSON.parse(s.metin) };
}

const yeniSunucu = () => veri({
    exams: [sinav(10, 'MATH 101'), sinav(11, 'MATH 215')],
    constraints: { 'Ali Örnek': [{ date: '2026-12-25', start: '10:00', end: '13:00' }] }
});

test('Depo doluyken yükleme sunucudaki veriyi kullanır, eski kopya sunucuya yazılmaz', async () => {
    const k = kur({ sunucuVerisi: yeniSunucu(), eski: veri(), sigar: (a, v, ls, key) => a !== key });
    await k.g.loadFromDataJSON();
    assert.strictEqual(k.app.run('DB.exams.length'), 2);
    k.app.raw("DB.exams[0].location = 'Amfi 3'");
    await k.g.saveToBackend();
    const son = k.sunucu();
    assert.ok(k.s.yazma > 0, 'kayıt yine de sunucuya ulaşmalı');
    assert.deepStrictEqual(son.exams.map(e => e.id), [10, 11]);
    assert.strictEqual(son.exams[0].location, 'Amfi 3');
    assert.strictEqual(son.constraints['Ali Örnek'].length, 1);
    assert.strictEqual(k.ls.getItem(k.DB_KEY), null, 'güncellenemeyen eski kopya depoda kalmamalı');
});

test('Yükleyici başka bir hatayla eski kopyaya dönerse de sunucu verisi korunur', async () => {
    const k = kur({ sunucuVerisi: yeniSunucu(), eski: veri(), sigar: () => true });
    // Yüklemenin ortasında bir kez hata üret
    k.app.raw('var __asil = recalculateAllScores, __n = 0; recalculateAllScores = function () { if (__n++ === 0) throw new Error("deneme"); return __asil(); };');
    // Yerel kopya, yükleyici yazdıktan sonra bile eski kalsın
    const eski = JSON.stringify(veri());
    const al = k.ls.getItem;
    k.ls.getItem = (a) => (a === k.DB_KEY ? eski : al(a));
    await k.g.loadFromDataJSON();
    assert.strictEqual(k.app.run('DB.exams.length'), 2);
    assert.strictEqual(k.app.run('window.isFallbackOfflineMode'), false);
    await k.g.saveToBackend();
    assert.deepStrictEqual(k.sunucu().exams.map(e => e.id), [10, 11]);
});

test('Yer açmak için önce eski anlık yedekler silinir', () => {
    const toplam = (ls, a, v) => v.length + (a === KASA ? 0 : (ls.getItem(KASA) || '').length);
    const k = kur({
        sunucuVerisi: veri(), sigar: (a, v, ls, key) => a !== key || toplam(ls, a, v) < 25000,
        tamponYukle: ls => ls.setItem(KASA, JSON.stringify([1, 2, 3, 4].map(id => ({ id, d: 'y'.repeat(8000) }))))
    });
    k.app.setDB(veri());
    assert.strictEqual(k.app.raw('yerelKopyaYaz(DB)'), true);
    const kasa = JSON.parse(k.ls.getItem(KASA));
    assert.ok(kasa.length >= 1 && kasa.length < 4);
    assert.strictEqual(kasa[0].id, 1, 'en yeni yedek kalmalı');
});

test('Depo dolduğunda işlem geçmişi silinmez ve logAction hata vermez', () => {
    const k = kur({ sunucuVerisi: veri(), sigar: () => false });
    k.app.setDB(veri());
    k.app.raw('saveToLocalStorage()');
    assert.strictEqual(k.app.run('DB.auditLogs.length'), 120);
    k.app.raw("logAction('admin', 'Deneme', 'x')");
    assert.strictEqual(k.app.run('DB.auditLogs.length'), 121);
});

test('Büyük veride de işlem geçmişi kırpılmaz', () => {
    const k = kur({ sunucuVerisi: veri(), sigar: () => true });
    k.app.setDB(veri({ dolgu: 'z'.repeat(2.2 * 1024 * 1024) }));
    k.app.raw('saveToLocalStorage()');
    assert.strictEqual(k.app.run('DB.auditLogs.length'), 120);
});

test('Tarayıcıda en fazla 2 tam yedek tutulur; eskiden kalan 8 yedek ilk kayıtta kısalır', () => {
    const eskiler = Array.from({ length: 8 }, (_, i) => ({ id: 1000 - i, examCount: 1, staffCount: 2, data: {} }));
    const k = kur({ sunucuVerisi: veri(), sigar: () => true, tamponYukle: ls => ls.setItem(KASA, JSON.stringify(eskiler)) });
    k.app.setDB(veri());
    k.app.raw('saveToLocalStorage()');
    const kasa = JSON.parse(k.ls.getItem(KASA));
    assert.strictEqual(kasa.length, 2);
    assert.strictEqual(kasa[0].data.exams.length, 1, 'en yeni yedek güncel veri olmalı');
    assert.strictEqual(kasa[1].id, 1000);
});
