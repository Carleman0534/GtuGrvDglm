'use strict';
/** Sınav programı e-postası: gözetmen şablonundaki takas cümlesi ve öğretim üyelerine bilgilendirme e-postası */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

function paylasimApp(secim = 'faculty') {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'paylasim.js'] });
    const fx = buildFixture();
    fx.staff.forEach(s => { s.email = `kisi${s.id}@ornek.edu.tr`; });
    app.setDB(fx, { recalc: false });
    app.raw(`window.DB = DB; window.getSystemUrl = () => 'https://ornek.github.io/sistem/';
        document.getElementsByName = () => [{ value: '${secim}', checked: true }];`);
    return app;
}

test('Gözetmen e-postası takas/devirde dersin öğretim üyesini bilgilendirme ricasını içerir', () => {
    const metin = paylasimApp('assigned_proctors').run('gozetmenMailMetni()');
    assert.match(metin, /sınav görevleriniz verilmiştir\./);
    assert.match(metin, /takas veya görev devri yapmanız durumunda, ilgili dersi veren öğretim üyesini de bilgilendirmenizi rica ederiz/);
});

test('Öğretim üyesi e-postası güncel görevli bağlantısını içerir, gözetmen cümlesi eklenmez', () => {
    const app = paylasimApp();
    const metin = app.run('ogretimUyesiMailMetni()');
    assert.match(metin, /^Sayın Hocalarım,/);
    assert.match(metin, /olası bir bildirim eksikliğine karşı/);
    assert.match(metin, /https:\/\/ornek\.github\.io\/sistem\//);
    assert.equal(app.run(`paylasimGovdesi(${JSON.stringify(metin)}, 'faculty')`), metin, 'öğretim üyesi metnine zorunlu gözetmen cümlesi eklenmemeli');
    assert.match(app.run(`paylasimGovdesi('Merhaba', 'assigned_proctors')`), /^Güncel sınav programındaki sınav görevleriniz verilmiştir\./);
});

test('Öğretim üyeleri alıcısı: varsayılan liste adresi adıyla birlikte, kayıtlı adres önce gelir', () => {
    const app = paylasimApp();
    const a = app.run('getResolvedShareRecipients()');
    assert.equal(a.length, 1);
    assert.equal(a[0].email, 'retimyeleri@gtu.edu.tr');
    assert.equal(a[0].tam, '"matematik öğretim üyeleri" <retimyeleri@gtu.edu.tr>');
    assert.deepEqual(a[0].exams, []);

    app.raw(`DB.paylasimAyarlari = { ogretimUyeleriAdresi: '"Öğretim Üyeleri" <liste@ornek.edu.tr>' };`);
    assert.equal(app.run('getResolvedShareRecipients()[0].email'), 'liste@ornek.edu.tr');
    app.raw(`DB.paylasimAyarlari = { ogretimUyeleriAdresi: 'bozuk adres' };`);
    assert.equal(app.run('getResolvedShareRecipients()[0].email'), 'retimyeleri@gtu.edu.tr', 'geçersiz kayıtta varsayılana dönülür');
});

test('mailAdresiAyristir: adlı ve adsız adresler, geçersizler reddedilir', () => {
    const app = paylasimApp();
    assert.deepEqual(app.run(`mailAdresiAyristir('"matematik öğretim üyeleri" <retimyeleri@gtu.edu.tr>')`),
        { ad: 'matematik öğretim üyeleri', email: 'retimyeleri@gtu.edu.tr', tam: '"matematik öğretim üyeleri" <retimyeleri@gtu.edu.tr>' });
    assert.deepEqual(app.run(`mailAdresiAyristir(' liste@gtu.edu.tr ')`), { ad: '', email: 'liste@gtu.edu.tr', tam: 'liste@gtu.edu.tr' });
    for (const bozuk of ['', 'liste', '"Ad" <liste>', 'a@b']) {
        assert.equal(app.run(`mailAdresiAyristir(${JSON.stringify(bozuk)})`), null, bozuk);
    }
});
