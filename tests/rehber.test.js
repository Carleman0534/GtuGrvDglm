/** Yönetici rehberi: düğmeler gerçekten var, arama Türkçe harflere takılmıyor, yalnızca yönetici görüyor */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const kur = () => { const app = createApp({}); app.raw(oku('rehber.js')); return app; };
const al = (app, ifade) => JSON.parse(app.raw(`JSON.stringify(${ifade})`));

test('Her konunun açtığı düğme ve sekme sayfada var; id\'ler tekrar etmiyor', () => {
    const h = oku('index.html'), l = al(kur(), 'Rehber.KONULAR');
    assert.equal(new Set(l.map(k => k.id)).size, l.length);
    l.forEach(k => {
        assert.ok(k.adim.length, k.id);
        if (k.planla) assert.ok(h.includes(`id="btn-cp-tab-${k.planla === "ai-solver" ? "ai" : k.planla}"`), k.id);
        else assert.ok(h.includes(`id="${k.ac}"`), `${k.id}: ${k.ac}`);
    });
    [...h.matchAll(/rehberAc\('([\w-]+)'\)/g)].forEach(m => assert.ok(l.some(k => k.id === m[1]), m[1]));
});

test('Rehberde geçen düğme adları kaynak kodda bulunuyor', () => {
    const kaynak = fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f) && f !== 'rehber.js').map(oku).join('\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
    const l = al(kur(), 'Rehber.KONULAR');
    const adlar = new Set(l.flatMap(k => [...k.adim, k.not || '']).flatMap(s => [...s.matchAll(/"([^"]+)"/g)].map(m => m[1])));
    const yok = [...adlar].filter(a => !kaynak.includes(a));
    assert.deepEqual(yok, []);
});

test('Arama: Türkçe karakter ve büyük harf fark etmez, bütün kelimeler aranır', () => {
    const app = kur(), ara = s => al(app, `Rehber.bul(${JSON.stringify(s)}).map(k => k.id)`);
    assert.ok(ara('bos derslik').includes('derslik-bul'));
    assert.ok(ara('YEDEK').includes('yedek'));
    assert.ok(ara('silinen').includes('sinav-degistir'));
    assert.deepEqual(ara('zzz'), []);
    assert.equal(ara('').length, al(app, 'Rehber.KONULAR.length'));
});

test('Yalnızca yönetici: menü düğmesi admin-only, sayfa yönetici değilse çizilmez', () => {
    assert.match(oku('index.html'), /<button id="btn-rehber" class="admin-only">/);
    assert.match(oku('rehber.js'), /if \(!s \|\| !yonetici\(\)\) return;/);
    assert.match(oku('app.js'), /key === 'rehber' && window\.Rehber/);
});
