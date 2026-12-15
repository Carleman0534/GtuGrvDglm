'use strict';
/** Arayüz düzeni 2. tur: hazır duyurular korunur, Türkçe karakter, takas kartı, personel menüsü, derslik haritası, Dönem Hazırlık */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createApp, ROOT } = require('./harness');
const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// app.js içindeki hazır duyuru bloğunu tek başına çalıştırır
function varsayilanDuyurulariUygula(DB) {
    const src = oku('app.js').replace(/\r\n/g, '\n');
    const i = src.indexOf('    const VARSAYILAN_DUYURU_SURUM');
    const j = src.indexOf('    });\n', src.indexOf('    defaultAnnouncements.forEach(def => {', i)) + 8;
    assert.ok(i > 0 && j > i, 'blok bulundu');
    vm.runInNewContext(src.slice(i, j), { DB });
    return DB;
}

test('Hazır duyurular: sabit tarih, Türkçe karakter; her açılışta üzerine yazılmaz', () => {
    const DB = varsayilanDuyurulariUygula({ announcements: [] });
    assert.equal(DB.announcements.length, 9);
    const tarih = DB.announcements[0].updatedAt;
    assert.ok(DB.announcements.every(a => a.updatedAt === tarih && a.varsayilan === true));
    assert.match(DB.announcements[0].text, /Kısıt Ayarlarım Sistemi Ne Zaman Kullanılmalıdır\?/);
    assert.match(DB.announcements[0].text, /Toplantılar:/);
    assert.doesNotMatch(DB.announcements.map(a => a.text).join(' '), /\b(Kisit|sinav|aninda|Artik|yalnizca)\b/);
    // İkinci açılış: aynı nesneler kalır
    const ilk = JSON.stringify(DB.announcements);
    varsayilanDuyurulariUygula(DB);
    assert.equal(JSON.stringify(DB.announcements), ilk);
});

test('Eski sürüm (her açılışta yazılan) bir kez güncellenir; yöneticinin düzenlediği ve sildiği korunur', () => {
    const DB = {
        announcements: [
            { id: 1, text: 'Kisit eski', isImportant: true, updatedAt: '2026-12-15T15:35:56Z' },          // eski hazır → güncellenir
            { id: 2, text: 'Yöneticinin metni', isImportant: false, updatedAt: '2026-12-01T10:00:00Z', varsayilan: false, surum: 1 }, // düzenlenmiş → dokunulmaz
            { id: 777, text: 'Yeni duyuru', updatedAt: '2026-12-10T10:00:00Z' }
        ],
        silinenVarsayilanDuyurular: ['3']
    };
    varsayilanDuyurulariUygula(DB);
    const bul = (id) => DB.announcements.find(a => a.id === id);
    assert.match(bul(1).text, /Kısıt Ayarlarım/);
    assert.equal(bul(2).text, 'Yöneticinin metni');
    assert.equal(bul(3), undefined, 'silinen hazır duyuru geri gelmez');
    assert.ok(bul(777));
    const app = oku('app.js');
    assert.match(app, /if \(ann\.varsayilan\) ann\.varsayilan = false;/);
    assert.match(app, /DB\.silinenVarsayilanDuyurular = \[\.\.\.new Set\(/);
});

test('Takas kartı: bekleyen yokken tek satır; onay ayarları Sistem Ayarları menüsünde', () => {
    const sm = oku('swap_market.js');
    assert.match(sm, /card\.classList\.toggle\('swap-admin-bos', !pending\.length\)/);
    assert.match(sm, /function openSettingsModal\(\)/);
    assert.match(sm, /setSetting, openSettingsModal, closeModal/);
    assert.doesNotMatch(sm.slice(sm.indexOf('function renderAdminPanel'), sm.indexOf('function adminApprove')), /type="checkbox"/, 'onay kutuları kartta değil');
    assert.match(oku('index.html'), /onclick="SwapMarket\.openSettingsModal\(\)">🔁 Takas \/ Devir Onay Ayarları<\/button>/);
});

test('Takılan işler kapalıyken ilk 3 iş görünür', () => {
    const t = oku('takilan_isler.js');
    assert.match(t, /sonListe\.slice\(0, 3\)/);
    assert.match(oku('style.css'), /\.ti-kutu\[open\] \+ \.ti-onizleme \{ display: none; \}/);
});

test('Personel: Düzenle/Sil ⋮ menüsünde, silme onay ister; kısıtlar tek biçimde; başlıklar sıralanır', () => {
    const app = oku('app.js');
    const i = app.indexOf('function renderStaff()');
    const satir = app.slice(i, app.indexOf('tbody.appendChild(tr)', i));
    assert.match(satir, /<details class="satir-menu">/);
    assert.match(satir, /deleteStaff\(\$\{s\.id\}\)">🗑️ Sil…/);
    assert.doesNotMatch(satir, /class="btn-edit"|class="btn-delete"/);
    assert.match(satir, /personelSirala\(filteredStaff\)/);
    assert.match(app, /if \(confirm\(`"\$\{staff\.name\}" personelini silmek istediğinize emin misiniz\?/);
    assert.match(app, /const kisitYazisi = \(c\) =>/);

    const ui = createApp({ files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'arayuz_duzen.js'] });
    ui.raw(`window.calculateAvailabilityScore = (id) => ({1: 40, 2: 90, 3: 10})[id];`);
    const liste = () => JSON.stringify(ui.run(`(() => { const l = [{id:1,name:'Zeynep',totalScore:5,taskCount:3},{id:2,name:'Çağla',totalScore:9,taskCount:1},{id:3,name:'Ali',totalScore:7,taskCount:2}]; personelSirala(l); return l.map(x => x.id); })()`));
    assert.equal(liste(), '[1,2,3]', 'seçim yokken sıra korunur');
    ui.run(`setPersonelSiralama('puan')`);
    assert.equal(liste(), '[2,3,1]', 'puan büyükten küçüğe');
    ui.run(`setPersonelSiralama('puan')`);
    assert.equal(liste(), '[1,3,2]', 'ikinci tıklama ters çevirir');
    ui.run(`setPersonelSiralama('isim')`);
    assert.equal(liste(), '[3,2,1]', 'isim Türkçe alfabe: Ali, Çağla, Zeynep');
    ui.run(`setPersonelSiralama('esneklik')`);
    assert.equal(liste(), '[2,1,3]');
});

test('Derslik Planlama: kapasite uyarısı tek şerit, derslikler binaya göre, boşlar kapalı; saat başlığı yapışkan', () => {
    const dp = oku('derslik_planlama.js');
    const i = dp.indexOf('function renderTimelineTab');
    const f = dp.slice(i, dp.indexOf('function renderAiSolverTab', i));
    assert.doesNotMatch(f, /'kapasite girilmedi'/);
    assert.match(f, /dersliğin kapasitesi girilmemiş/);
    assert.match(f, /<details class="cp-bina" open>/);
    assert.match(f, /<details class="cp-bos-derslikler">/);
    assert.match(oku('style.css'), /\.cp-timeline-header \{ position: sticky; top: 0;/);
});

test('Dönem Hazırlık: özet sayıları maddeye götürür; dönem seçilince tarihler dolar; düğme açıklamalı', () => {
    const d = oku('donem_hazirlik.js');
    assert.match(d, /onclick="DonemHazirlik\.ilkeGit\('\$\{lv\}'\)"/);
    assert.match(d, /ilkeGit\(seviye\) \{/);
    assert.match(d, /class="tp-madde" data-seviye=/);
    assert.match(d, /id="tp-term-pick" style="width:auto;" onchange="DonemHazirlik\.applyTerm\(\)"/);
    assert.match(d, /Kaydet ve tarihsiz derslere uygula/);
    assert.doesNotMatch(d, /Kaydet \+ süresiz bloklara uygula/);
});

test('Ortak genişlik ve sakin tablo başlıkları', () => {
    const css = oku('style.css');
    assert.match(css, /section\.content-section \{ max-width: 1240px;/);
    assert.match(css, /body\.dark-theme th, body\.dark-theme \.table-container th/);
    assert.match(css, /\.important-badge \{ display: inline-block; background: #dc2626;/);
});
