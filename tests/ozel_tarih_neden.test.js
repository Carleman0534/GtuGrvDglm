const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const oku = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Profilde özel tarih kısıtı neden seçilmeden kaydedilmez, düğme kapalıdır', () => {
    const h = oku('index.html');
    assert.match(h, /<button id="profile-constraint-ekle" disabled /);
    assert.match(h, /id="profile-constraint-neden"[^>]*onchange="document\.getElementById\('profile-constraint-ekle'\)\.disabled = !this\.value"/);
    assert.match(oku('app.js'), /if \(window\.KisitNeden && !newConstraint\.neden\) \{ alert\([^)]*\); return; \}/);
});
