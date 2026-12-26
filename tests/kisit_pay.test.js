const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('Kısıt ile sınav arasında en az 30 dakika olmalı (önce ve sonra)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'logic.js'), 'utf8').replace(/\r\n/g, '\n');
    const kod = src.match(/const KISIT_PAY_DK = \d+;\n\nfunction isAvailable\([\s\S]*?\n\}\n/)[0];
    const timeToMins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const isAvailable = new Function('getConstraintsForStaff', 'tarihteGecerliKisitler', 'timeToMins', kod + 'return isAvailable;')(
        () => [{ date: '2027-01-12', start: '13:30', end: '15:30' }], (l) => l, timeToMins);
    const uygun = (saat, sure) => isAvailable('A', '2027-01-12', saat, sure);
    assert.equal(uygun('11:30', 90), true, '13:00 biter, tam 30 dk var');
    assert.equal(uygun('11:30', 100), false, '13:10 biter, derse yetişemez');
    assert.equal(uygun('16:00', 60), true, 'kısıt 15:30 bitti, 30 dk sonra');
    assert.equal(uygun('15:45', 60), false);
});
