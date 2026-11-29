/**
 * app.js'ten ayrılan modüller (raporlar.js, duyuru_hatirlatma.js, adalet_simulator.js, paylasim.js):
 * doğru sırada yüklenir, tek başına hatasız çalışır ve fonksiyonları app.js'te tekrar tanımlanmaz.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const MODULLER = ['raporlar.js', 'duyuru_hatirlatma.js', 'adalet_simulator.js'];

test('Modüller app.js\'ten hemen sonra, paylasim.js\'ten önce ve sırayla yüklenir', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sira = [...html.matchAll(/<script src="([^"?:]+\.js)/g)].map(m => m[1]);
    const i = sira.indexOf('app.js');
    assert.ok(i >= 0);
    assert.deepEqual(sira.slice(i, i + 5), ['app.js', ...MODULLER, 'paylasim.js']);
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    MODULLER.forEach(m => assert.ok(sw.includes(`'./${m}'`), `${m} çevrimdışı önbellekte`));
});

test('Modüller logic.js ile birlikte hatasız yüklenir ve ana fonksiyonlarını tanımlar', () => {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', ...MODULLER] });
    app.setDB(buildFixture());
    for (const ad of ['openKisitYogunlukRaporu', 'puanDokumuGoster', 'openAdminBroadcastModal', 'openTomorrowReminderModal', 'openFairnessSimulatorModal']) {
        assert.equal(app.run(`typeof window.${ad}`), 'function', ad);
    }
});

test('app.js küçüldü ve taşınan bölümler orada kalmadı', () => {
    const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    assert.ok(app.split(/\r?\n/).length < 16000, 'app.js 16.000 satırın altında');
    for (const ad of ['openKisitYogunlukRaporu', 'puanDokumuGoster', 'openAdminBroadcastModal', 'openTomorrowReminderModal', 'generateSchedulePDFBlob']) {
        assert.doesNotMatch(app, new RegExp(`(window\\.${ad}\\s*=|function ${ad}\\s*\\()`), `${ad} app.js'te tekrar tanımlanmamalı`);
    }
});
