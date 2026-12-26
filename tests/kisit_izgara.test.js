const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function kur() {
    const w = {};
    const select = { value: '' };
    const doc = { getElementById: (id) => (id === 'vcg-neden' ? select : null), querySelectorAll: () => [], addEventListener: () => {}, readyState: 'complete' };
    new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w, doc);
    return { w, select, I: w.KisitIzgara };
}
const GUNLER = [1, 2, 3];
const SAATLER = ['09:00', '09:30', '10:00', '10:30', '11:00'];
const ozet = (l) => l.map(c => [c.day, c.start, c.end, c.neden || '']);

test('Izgara: her saat işaretlendiği sıradaki nedeni alır', () => {
    const { I, select } = kur();
    I.yukle([], GUNLER, SAATLER);
    select.value = 'ps';
    I.isaretle(0, 0, null, true);
    I.isaretle(0, 1, null, true);
    select.value = 'danisman';
    I.firca();
    I.isaretle(0, 2, null, true);
    assert.deepEqual(ozet(I.liste(GUNLER, SAATLER)), [[1, '09:00', '10:00', 'ps'], [1, '10:00', '10:30', 'danisman']]);
});

test('Izgara: önce işaretleyip sonra neden seçmek çalışır; kayıtlı hücreler değişmez', () => {
    const { I, select } = kur();
    I.yukle([{ day: 2, start: '09:00', end: '10:00' }, { day: 3, start: '09:00', end: '10:00', neden: 'ozel' }], GUNLER, SAATLER);
    I.isaretle(0, 0, null, true);
    select.value = 'ps';
    I.firca();
    assert.deepEqual(ozet(I.liste(GUNLER, SAATLER)), [[1, '09:00', '09:30', 'ps'], [2, '09:00', '10:00', ''], [3, '09:00', '10:00', 'ozel']]);
});

test('Izgara: silip başka nedenle yeniden işaretlenen saat yeni nedeni alır', () => {
    const { I, w, select } = kur();
    const eski = [{ day: 1, start: '09:00', end: '10:00', neden: 'ps' }];
    I.yukle(eski, GUNLER, SAATLER);
    I.isaretle(0, 1, null, false);
    select.value = 'danisman';
    I.isaretle(0, 1, null, true);
    const kayit = w.KisitNeden.haftalikUygula(eski, I.liste(GUNLER, SAATLER), 'vcg-neden');
    assert.deepEqual(ozet(kayit), [[1, '09:00', '09:30', 'ps'], [1, '09:30', '10:00', 'danisman']]);
});

test('Izgara: kişinin yazdığı sebep "Özel" sayılır ve saklanır', () => {
    const w = {}, sec = { value: '' }, metin = { value: '' };
    const doc = { getElementById: (id) => ({ 'vcg-neden': sec, 'vcg-aciklama': metin }[id] || null), querySelectorAll: () => [], addEventListener: () => {}, readyState: 'complete' };
    new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w, doc);
    const I = w.KisitIzgara;
    I.yukle([], GUNLER, SAATLER);
    I.isaretle(0, 0, null, true);
    metin.value = 'Çocuğu <okuldan> alma';
    I.yazildi();
    I.isaretle(0, 1, null, true);
    sec.value = 'ps';
    I.firca();
    assert.equal(metin.value, '', 'başka neden seçilince yazı temizlenir');
    I.isaretle(0, 2, null, true);
    const kayit = w.KisitNeden.haftalikUygula([], I.liste(GUNLER, SAATLER), 'vcg-neden');
    assert.deepEqual(kayit.map(c => [c.start, c.end, c.neden, c.aciklama]), [['09:00', '10:00', 'ozel', 'Çocuğu okuldan alma'], ['10:00', '10:30', 'ps', undefined]]);
    I.yukle(kayit, GUNLER, SAATLER);
    assert.equal(I.liste(GUNLER, SAATLER)[0].aciklama, 'Çocuğu okuldan alma', 'yeniden açınca korunur');
});
