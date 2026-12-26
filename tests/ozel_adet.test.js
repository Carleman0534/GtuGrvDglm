const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('"Diğer/Özel" tarih kısıtı yılda en fazla 10 kez; önceki kayıtlar sayılmaz', () => {
    const ekli = (n, ek) => Array.from({ length: n }, (_, i) => Object.assign({ date: `2027-03-${String(i + 1).padStart(2, '0')}`, neden: 'ozel' }, ek));
    const w = { DB: { constraints: { A: ekli(9, { eklendi: '2026-12-27' }), B: ekli(20) }, kisitArsivi: {} } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const N = w.KisitNeden, yeni = { date: '2027-05-03', neden: 'ozel' };
    assert.equal(N.ozelAdetAsti('A', yeni), false, '10. ekleme serbest');
    w.DB.kisitArsivi.A = [{ date: '2027-01-05', neden: 'ozel', eklendi: '2026-12-27' }];
    assert.equal(N.ozelAdetAsti('A', yeni), true, '11. ekleme engellenir (arşiv dahil)');
    assert.equal(N.ozelAdetAsti('A', { date: '2028-01-05', neden: 'ozel' }), false, 'yeni yıl');
    assert.equal(N.ozelAdetAsti('A', { date: '2027-05-03', neden: 'rapor' }), false, 'hastalık sayılmaz');
    assert.equal(N.ozelAdetAsti('B', yeni), false, 'bu kuraldan önceki kayıtlar sayılmaz');
    assert.ok(['rapor', 'hastane', 'aile', 'vefat', 'dugun', 'sinavim'].every(k => N.KATEGORILER.some(x => x.k === k && x.tarihli && !x.haftalik)));
});
