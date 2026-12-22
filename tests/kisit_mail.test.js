/** Toplu kısıt e-postasının hazır metni */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');

const kaynak = fs.readFileSync(path.join(ROOT, 'swap_email.js'), 'utf8').replace(/\r\n/g, '\n');
const parca = kaynak.slice(kaynak.indexOf('window.kisitMailMetni ='), kaynak.indexOf('window.renderBulkConstraintEmailContent ='));
function kur() {
    const app = createApp();
    app.raw(fs.readFileSync(path.join(ROOT, 'donem_hazirlik.js'), 'utf8'));
    app.setDB({ staff: [{ id: 1, name: 'Ayşe Örnek' }], exams: [], requests: [], constraints: {} });
    app.raw(parca);
    return app;
}
const metin = (app, gun) => app.run(`kisitMailMetni('https://ornek.test/', new Date('${gun}T12:00:00')).metin`);

test('Sıfırlanma tarihi içinde bulunulan dönemin son ders günüdür, dönem bitince sonraki döneme geçer', () => {
    const app = kur();
    assert.match(metin(app, '2026-12-23'), /bu dönem için 25 Aralık 2026/);
    assert.match(metin(app, '2027-03-01'), /bu dönem için 28 Mayıs 2027/);
    assert.doesNotMatch(metin(app, '2030-03-01'), /bu dönem için|null|Invalid/);
});

test('İmza cihazın sahibinden gelir, görüntülenen profilden değil; bağlantı ve kısıt notları metinde', () => {
    const app = kur();
    assert.match(metin(app, '2026-12-23'), /Sınav Koordinatörlüğü$/);
    app.run("localStorage.setItem('myStaffId', '2')");
    assert.match(metin(app, '2026-12-23'), /Sınav Koordinatörlüğü$/);
    app.run("localStorage.setItem('myDeviceStaffId', '1')");
    const m = metin(app, '2026-12-23');
    assert.match(m, /İyi çalışmalar,\nAyşe Örnek$/);
    assert.match(m, /https:\/\/ornek\.test\//);
    assert.match(m, /hafta içi 09:00–17:00/);
    assert.doesNotMatch(m, /keyf/i);
});
