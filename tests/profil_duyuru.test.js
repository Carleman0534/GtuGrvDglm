/** 📢 Profil duyuruları: yönetici yazar, herkes görür, okuyan kişide yeni duyuruya kadar görünmez */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

function kur() {
    const app = createApp({ now: new Date(2026, 11, 31, 12, 0), files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'profil_duyuru.js'] });
    const fx = buildFixture();
    app.setDB(fx);
    app.raw('window.DB = DB; confirm = () => true; window.confirm = confirm;');
    return {
        app, fx,
        gir: (id) => app.raw(`sessionStorage.removeItem('isAdmin'); localStorage.setItem('myStaffId', '${id}');`),
        yonet: () => app.raw(`sessionStorage.setItem('isAdmin', 'true');`),
        html: (t) => app.run(`ProfilDuyuru.html(${t || ''})`)
    };
}
const YB = 'kisit-yilbasi-2027';

test('Yılbaşı duyurusu: okuyan kişide kapanır, başkasında kalır, silmeden sonra metin değişir, son tarihi yoktur', () => {
    const { app, fx, gir, html } = kur();
    const [a, b] = fx.staff;
    gir(a.id);
    assert.match(html(), /silinecektir/);
    assert.doesNotMatch(html(), /Final sınav|3 Ocak/);
    assert.match(html(Date.parse('2027-01-01T09:00:00+03:00')), /tüm kısıtlar silindi/);
    // Profil açılınca çıkan pencere: ertelenirse duyuru yukarıda kalır, okununca ikisi de gider
    const uyari = () => app.run('ProfilDuyuru.uyariHtml()');
    assert.match(uyari(), /Önemli Uyarı[\s\S]*31 Aralık 23:59&#39;da tüm kısıtlar silinecektir\. Yeni kısıtlarınızı bu tarihten sonra giriniz\./);
    app.run(`ProfilDuyuru.ertele('${YB}')`);
    assert.equal(uyari(), '');
    assert.match(html(), /Önemli Uyarı/);
    gir(b.id); assert.match(uyari(), /Önemli Uyarı/, 'erteleme yalnızca o kişi için'); gir(a.id);
    assert.equal(app.run(`ProfilDuyuru.okudum('${YB}')`), true);
    assert.equal(html(), ''); assert.equal(uyari(), '');
    assert.deepEqual(Object.keys(app.run('DB.duyuruOkuma')), [`${YB}__${a.id}`]);
    gir(b.id);
    assert.match(html(), /okudum, anladım/);
    ['2027-01-08', '2027-03-15'].forEach(g => assert.match(html(Date.parse(g + 'T12:00:00+03:00')), /tüm kısıtlar silindi[\s\S]*okudum, anladım/, 'haftalar sonra giren de görür'));
});

test('Yönetici duyurusu: okuyana yeni duyuruya kadar görünmez; gözetmen ekleyemez; metin HTML olarak çalışmaz', () => {
    const { app, fx, gir, yonet, html } = kur();
    const [a, b] = fx.staff;
    const ekle = (g) => app.run(`ProfilDuyuru.ekle(${JSON.stringify(g)})`);
    gir(a.id);
    assert.match(ekle({ baslik: 'Toplantı', metin: 'Pazartesi 10:00' }).hata, /yalnızca yönetici/);
    app.run(`ProfilDuyuru.okudum('${YB}')`);
    yonet();
    assert.match(ekle({ baslik: '', metin: 'Pazartesi' }).hata, /Başlık/);
    assert.match(ekle({ baslik: 'Toplantı', metin: 'Pazartesi', bitis: '2026-12-01' }).hata, /geçmiş/);
    const d1 = ekle({ baslik: 'Toplantı', metin: 'Pazartesi <img src=x> 10:00', bitis: '2027-01-10' }).duyuru;
    gir(a.id);
    assert.match(html(), /Toplantı/);
    assert.ok(!html().includes('<img') && !html().includes('Önemli Uyarı'), 'okuduğu eski duyuru geri gelmez');
    app.run(`ProfilDuyuru.okudum('${d1.id}')`);
    assert.equal(html(), '');
    yonet();
    ekle({ baslik: 'İkinci', metin: 'Yeni duyuru', bitis: '' });
    gir(a.id);
    assert.match(html(), /İkinci/); assert.ok(!html().includes('Toplantı'));
    assert.ok(html(Date.parse('2027-01-11T12:00:00+03:00')).includes('İkinci'), 'son günü boş duyuru kalkmaz');
    // Yönetici: okuyanlar listesi; başkasının adına onaylayamaz; kaldırınca kimsede görünmez
    yonet();
    app.raw(`localStorage.setItem('myStaffId', '${b.id}'); localStorage.setItem('myDeviceStaffId', '${a.id}');`);
    assert.ok(!html().includes('<button'));
    assert.equal(app.run(`ProfilDuyuru.okudum('${d1.id}')`), false);
    assert.ok(app.run('ProfilDuyuru.listeHtml()').includes(`1 / ${fx.staff.length} kişi okudu`));
    const ozet = app.run('ProfilDuyuru.yoneticiOzeti()');
    assert.match(ozet, new RegExp(`Toplantı: <b>1 / ${fx.staff.length}</b> kişi okudu`));
    assert.ok(ozet.includes(`Okuyanlar:</b> ${a.name}</p>`), 'okuyanın adı yöneticiye görünür');
    gir(b.id); assert.equal(app.run('ProfilDuyuru.yoneticiOzeti()'), '', 'gözetmen göremez'); yonet();
    app.run(`ProfilDuyuru.kaldir('${d1.id}')`); app.run(`ProfilDuyuru.kaldir('${YB}')`);
    app.raw(`localStorage.removeItem('myDeviceStaffId');`);
    gir(b.id);
    assert.ok(!html().includes('Toplantı') && !html().includes('Önemli Uyarı') && html().includes('İkinci'));
    const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(oku('index.html').includes('id="profil-duyurulari"') && oku('sw.js').includes("'./profil_duyuru.js'"));
});
