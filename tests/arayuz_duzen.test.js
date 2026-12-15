'use strict';
/** Arayüz sadeleştirme: Dışa Aktar menüsü, filtre çubuğu, sıralama, "Sadece Benim", tekrarlayan düğmeler, Türkçe adlar */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('Sınav Programı: dışa aktarma tek menüde; "Tüm sınavlar (CSV)" korunur, ayrı düğme yok', () => {
    const html = oku('index.html');
    const menu = html.slice(html.indexOf('<details class="disa-aktar-menu"'), html.indexOf('</details>', html.indexOf('<details class="disa-aktar-menu"')));
    ['btn-export-schedule-ical', 'btn-export-schedule-excel', 'btn-export-schedule-csv', 'id="btn-export-schedule"', 'btn-export-schedule-pdf'].forEach(id => assert.ok(menu.includes(id), id));
    assert.match(menu, /onclick="exportScheduleToExcel\(\)"/, 'tüm sınavlar CSV menüde');
    assert.doesNotMatch(html, /Programı Excel Olarak İndir/, 'ayrı düğme kaldırıldı');
    assert.match(html, /<div class="program-filtre-cubugu">/);
    assert.match(html, /id="schedule-sort" onchange="setScheduleSort\(this\.value\)"/);
    assert.match(html, /id="toggle-personal-schedule" onchange="setPersonalScheduleToggle\(this\.checked\)"/);
});

test('Tekrarlayan "Bildirim Gönder" düğmeleri kaldırıldı; başlıktaki kaldı', () => {
    const html = oku('index.html');
    assert.match(html, /id="btn-header-admin-broadcast"/);
    assert.doesNotMatch(html, /id="btn-nav-broadcast-notif"/);
    const panel = html.slice(html.indexOf('<h2>Puan Dağılımı ve Sıralama</h2>'), html.indexOf('<h2>Puan Dağılımı ve Sıralama</h2>') + 900);
    assert.doesNotMatch(panel, /openAdminBroadcastModal/);
    assert.match(html, /<th title="Bölüm ortalamasına göre fark">Ortalamadan fark<\/th>/);
});

test('Ay ve gün adları Türkçe karakterli; "Sadece Benim" kimlik türünden bağımsız', () => {
    const app = oku('app.js');
    assert.doesNotMatch(app, /["'](Sali|Mayis|Kasim|Aralik)["']/);
    assert.doesNotMatch(oku('raporlar.js'), /["'](Mayis|Kasim|Aralik)["']/);
    assert.match(app, /if \(!pIds\.map\(String\)\.includes\(String\(myStaffId\)\)\) return;/);
    assert.match(app, /const tarihSirasi = typeof getScheduleSort === 'function' && getScheduleSort\(\) === 'tarih';/);
    assert.match(app, /if \(!tarihSirasi && grp\.key !== curGroupKey\)/, 'tarihe göre sıralamada sınıf başlıkları yok');
    assert.match(app, /tr\.classList\.add\('benim-satir'\)/);
});

test('arayuz_duzen.js sayfada ve önbellekte; sıralama ve "Sadece Benim" seçimi hatırlanır', () => {
    assert.match(oku('index.html'), /<script src="arayuz_duzen\.js\?v=\d{8}[a-z]?"><\/script>/);
    assert.ok(oku('sw.js').includes("'./arayuz_duzen.js'"));
    const app = createApp({ files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'arayuz_duzen.js'] });
    assert.equal(app.run('getScheduleSort()'), 'sinif', 'varsayılan sınıfa göre');
    app.run(`setScheduleSort('tarih')`);
    assert.equal(app.run('getScheduleSort()'), 'tarih');
    assert.equal(app.storage.local.getItem('programSiralama'), 'tarih');
    app.run('setPersonalScheduleToggle(true)');
    assert.equal(app.storage.local.getItem('programSadeceBenim'), '1');
});

test('"Uygulamayı yükle" şeridi kapatılınca 30 gün hatırlanır; önceki sınav etiketi açıklayıcı', () => {
    const m = oku('mobile_app_engine.js');
    assert.match(m, /function pwaSeridiKapali\(\)/);
    assert.match(m, /localStorage\.setItem\('pwa_banner_dismissed_at'/);
    assert.match(m, /proactive_notif_banner_dismissed'\) !== '1'\) pBanner\.classList\.remove\('hidden'\)/, 'kurulumdan sonra kapatılmış bildirim şeridi açılmaz');
    assert.match(oku('sinav_duzenleme.js'), /`Önceki \$\{String\(o\.type\)\.toLocaleLowerCase\('tr-TR'\)\}: \$\{o\.sure\} dk/);
});
