'use strict';
/** Arayüz düzeni 3. tur: Sınavlar araç çubuğu ve satır simgeleri, Profilim satır menüsü, sapma grafiği, Cuma çizelgesi */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('Sınavlar araç çubuğu: Yeni Sınav birincil, içe aktarma tek menüde, Tümünü Ata ayrı; kimlikler korunur', () => {
    const html = oku('index.html');
    const i = html.indexOf('class="sinav-arac-cubugu"');
    const cubuk = html.slice(i, html.indexOf('<div class="profile-tabs"', i));
    assert.match(cubuk, /id="btn-add-exam" class="btn-primary admin-only sinav-arac-birincil"/);
    const menu = cubuk.slice(cubuk.indexOf('id="sinav-ice-aktar"'), cubuk.indexOf('</details>'));
    ['btn-import-exams-excel', 'btn-smart-pdf-import', 'openCourseCatalogPicker', 'openBatchExamPlanner'].forEach(k => assert.ok(menu.includes(k), k));
    assert.match(cubuk, /id="btn-batch-assign" class="btn-secondary admin-only sinav-arac-ata"/);
    assert.match(cubuk, /flex-wrap: wrap;/);
    assert.match(oku('app.js'), /if \(!confirm\(`\$\{unassignedExams\.length\} adet sinava otomatik gözetmen atansin mi\?`\)\)|confirm\(`\$\{unassignedExams\.length\}/, 'Tümünü Ata onay ister');
});

test('Sınavlar satırı: Düzenle / e-posta / Sil yan yana simge; derslik adı büyük harfle; süre iki katman', () => {
    const app = oku('app.js');
    const i = app.indexOf('<td class="sinav-islem">');
    assert.ok(i > 0);
    const satir = app.slice(i, app.indexOf('</td>', app.indexOf('ikon-sil', i)));
    assert.match(satir, /class="ikon-btn admin-only" onclick="showEditExamModal/);
    assert.match(satir, /class="ikon-btn ikon-sil admin-only" onclick="deleteExam\('\$\{ex\.id\}'\)"/);
    assert.doesNotMatch(satir, />Sil<\/button>|>Düzenle<\/button>/);
    assert.match(app, /<div class="sure-alt">\$\{alt\}<\/div>/);
    const buyut = (t) => t.replace(/(^|[\s+/,-])(\p{Ll})/gu, (m, a, h) => a + h.toLocaleUpperCase('tr-TR'));
    assert.equal(buyut('derslik 1+amfi 2'), 'Derslik 1+Amfi 2');
    assert.equal(buyut('işletme fakültesi'), 'İşletme Fakültesi');
    assert.match(app, /\$\{ex\.location \? derslikYazisi\(ex\.location\) : .-.\}/);
});

test('Silme her yerde onay ister; Düzenle/Sil düğmelerinin ortak stili var', () => {
    const app = oku('app.js');
    const d = app.slice(app.indexOf('window.deleteExam'), app.indexOf('window.deleteExam') + 1500);
    assert.match(d, /confirm\(/);
    const css = oku('style.css');
    assert.match(css, /\.btn-edit, \.btn-delete \{/);
    assert.match(css, /\.btn-delete \{ background: rgba\(239, 68, 68, 0\.1\)/);
});

test('Profilim satırı: Takvim + Takas görünür, kalanı ⋯ menüsünde; "Normal" yazmaz; puan tek biçim', () => {
    const app = oku('app.js');
    const i = app.indexOf('<td class="profil-islem">');
    const blok = app.slice(i - 400, app.indexOf('</details>', i));
    assert.match(blok, /\+\$\{\(Number\(ex\.score\) \|\| 0\)\.toFixed\(1\)\}/);
    assert.match(blok, /<td>\$\{statusBadge \|\| ''\}<\/td>/);
    assert.match(blok, /class="pi-btn pi-takvim"/);
    assert.match(blok, /class="pi-btn pi-takas"/);
    const menu = blok.slice(blok.indexOf('<details class="satir-menu">'));
    ['showAtamaGerekcesi', 'openUpdateDurationModal', 'openSwapEmailModal', 'initiateOpenSwap', 'openMarketEmailModal'].forEach(k => assert.ok(blok.includes(k), k));
    assert.ok(menu.includes('showAtamaGerekcesi') && menu.includes('openUpdateDurationModal'));
    assert.match(blok, /title="Takas: belirli bir hocayla/);
    assert.match(app, /class="yonetici-etiket"/);
});

test('Puan grafiği ortalamadan farkı gösterir (±), kendi çubuğu vurgulu', () => {
    const app = oku('app.js');
    const f = app.slice(app.indexOf('window.renderScoreChart'), app.indexOf('// Hook into dashboard rendering'));
    assert.match(f, /Math\.round\(\(Number\(s\.totalScore\) \|\| 0\) - ort\)/);
    assert.doesNotMatch(f, /beginAtZero: true/);
    assert.match(f, /afterDatasetsDraw/);
    assert.match(f, /benimMi\[i\] \? 'rgba\(250, 204, 21, 0\.9\)'/);

    // Chart sahte: verilen veriyi yakala
    const app2 = createApp({ files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js'] });
    app2.raw(`
        var yakalanan = null;
        window.Chart = function (ctx, cfg) { yakalanan = cfg; this.destroy = function () {}; };
        DB.staff = [{ id: 1, name: 'A', totalScore: 110 }, { id: 2, name: 'B', totalScore: 100 }, { id: 3, name: 'C', totalScore: 90 }];
        localStorage.setItem('myStaffId', '2');
        document.getElementById = (id) => id === 'score-distribution-chart' ? {} : null;
    `);
    app2.raw(f.replace('window.renderScoreChart = function()', 'window.renderScoreChart = function ()') + '; window.renderScoreChart();');
    const veri = app2.run('yakalanan.data.datasets[0].data');
    assert.deepEqual(veri, [10, 0, -10]);
    assert.equal(app2.run('yakalanan.data.datasets[0].backgroundColor[1]'), 'rgba(250, 204, 21, 0.9)');
});

test('Cuma katsayısı çizelgesi hesapla aynı; yeni sürüm şeridi altta; açıklama açılır panelde', () => {
    const html = oku('index.html');
    const app = createApp({ files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js'] });
    const kutular = [...html.matchAll(/<span class="cuma-dilim"[^>]*><b>(\d\d:\d\d)<\/b>×([\d.]+)<\/span>/g)];
    assert.equal(kutular.length, 13);
    kutular.forEach(([, saat, k]) => {
        const [h, m] = saat.split(':').map(Number);
        assert.equal(Number(app.run(`cumaDilimKatsayisi(${h * 60 + m})`)).toFixed(2), k, saat);
    });
    assert.match(oku('mobile_app_engine.js'), /bar\.className = 'guncelleme-seridi';/);
    assert.doesNotMatch(oku('mobile_app_engine.js'), /top:calc\(10px \+ env\(safe-area-inset-top/);
    assert.match(oku('app.js'), /<details class="tsd-aciklama"><summary>ⓘ Bu tablo nasıl hesaplanır\?<\/summary>/);
});
