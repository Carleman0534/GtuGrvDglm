/** "Kim Ne Yaptı?" sayfası, giriş kayıtları ve yönetici adı */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');
const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const T = Date.parse('2026-12-22T10:00:00Z');

function kur() {
    const app = createApp({ now: new Date(2026, 11, 23, 12, 0) });
    const a = oku('app.js');
    app.raw(a.slice(a.indexOf('const AUDIT_ROLLER'), a.indexOf('const auditEsc')).replace('const AUDIT_ROLLER', 'var AUDIT_ROLLER'));
    app.raw('var setInterval = () => 0;');
    ['kisit_neden.js', 'kim_ne_yapti.js'].forEach(f => app.raw(oku(f)));
    return app;
}
const olaylar = (app, db, o) => JSON.parse(app.raw(`JSON.stringify(KimNeYapti.olaylar(${JSON.stringify(db)}, ${JSON.stringify(o || {})}))`));

test('Kısıt, takas ve girişler tek listede, en yeni üstte; sistemin kendi işleri görünmez', () => {
    const l = olaylar(kur(), {
        kisitGecmisi: [
            { t: new Date(T).toISOString(), ad: 'Ayşe', kim: 'Ayşe', eklenen: [{ date: '2027-01-12', start: '08:30', end: '17:30', neden: 'diger' }], cikarilan: [] },
            { t: new Date(T + 1000).toISOString(), ad: 'Ayşe', kim: 'Yönetici', yapan: 'Can', cikarilan: [{ day: 1, start: '09:00', end: '10:00' }] },
            { t: new Date(T + 2000).toISOString(), ad: 'Ayşe', kim: 'Sistem', cikarilan: [{ day: 1 }] }
        ],
        auditLogs: [{ id: T + 5000, rol: 'gozetmen', kisi: 'Ali', action: 'Takas Talebi', details: 'x' }, { id: T + 6000, rol: 'sistem', kisi: 'Sistem', action: 'Giriş' }]
    }, { g1: { tur: 'giris', t: T + 9000, ad: 'Ali', cihaz: 'Android' }, cihaz1: { ad: 'Ali', ilk: T + 5000, son: T + 99000 }, cihaz2: { ad: 'Ece', ilk: T - 5000, son: T } });
    assert.deepStrictEqual(l.map(x => [x.kisi, x.tur, x.islem]), [
        ['Ali', 'giris', 'Siteye girdi'], ['Ali', 'takas', 'Takas Talebi'], ['Can', 'kisit', 'Ayşe için: Kısıt kaldırdı'],
        ['Ayşe', 'kisit', 'Kısıt ekledi'], ['Ece', 'giris', 'Siteye girdi']]);
    assert.match(l[3].detay, /2027.*08:30–17:30/);
});

test('İşlem türleri doğru gruba düşer', () => {
    const app = kur(), tur = m => app.raw(`KimNeYapti.turBul(${JSON.stringify(m)})`);
    assert.deepStrictEqual(['Kısıt Onay Talebi', 'Görev Devri', 'Görev Pazara Çıkarıldı', 'Gözetmen Gerçekleşen Sınav Süresi Girişi', 'Derslik Bildirimi', 'Sınav Ekleme', 'Sinav Silme', 'Anket Açıldı'].map(tur),
        ['kisit', 'takas', 'takas', 'bildirim', 'bildirim', 'sinav', 'sinav', 'diger']);
});

test('Sayfa yalnızca sahibin Google hesabıyla açılır', () => {
    const app = kur();
    app.raw("window.GTU_SAHIP_EPOSTA = 'sahip@ornek.test'");
    const dene = (admin, hesap) => app.raw(`sessionStorage.setItem('isAdmin', '${admin}'); var firebase = { apps: [1], auth: () => ({ currentUser: ${hesap ? `{ email: '${hesap}' }` : 'null'} }) }; KimNeYapti.sahipMi()`);
    assert.strictEqual(dene(true, 'Sahip@ornek.test'), true);
    assert.strictEqual(dene(true, 'baska@ornek.test'), false);
    assert.strictEqual(dene(true, ''), false, 'şifreyle giren yönetici göremez');
    assert.strictEqual(dene(false, 'sahip@ornek.test'), false);
    app.raw('window.GTU_SAHIP_EPOSTA = undefined');
    assert.strictEqual(dene(true, ''), false);
    assert.match(oku('auth_google.js'), /window\.GTU_SAHIP_EPOSTA = ADMIN_EMAILS\[1\]/);
});

test('Yönetici işlemlerinde cihaz sahibinin adı yazılır, bakılan profilin değil', () => {
    const app = kur();
    app.setDB({ staff: [{ id: 1, name: 'Ayşe Örnek' }, { id: 2, name: 'Can Örnek' }], exams: [], requests: [], constraints: {} });
    app.run("sessionStorage.setItem('isAdmin', 'true'); localStorage.setItem('myStaffId', '1')");
    assert.strictEqual(app.run("detectAuditActor('admin').kisi"), 'Yönetici');
    app.run("localStorage.setItem('myDeviceStaffId', '2')");
    assert.strictEqual(app.run("detectAuditActor('admin').kisi"), 'Can Örnek');
    assert.strictEqual(app.run("kisitDegisikligiKaydet('Ayşe Örnek', [], [{ day: 1, start: '09:00', end: '10:00' }], 'x', 'Yönetici').yapan"), 'Can Örnek');
});

test('Giriş kaydı: iki saatlik arada bir kez yazılır, izinli yola gider, Aktif listesine karışmaz', async () => {
    const app = createApp({ now: new Date(2026, 11, 23, 12, 0) });
    const g = app.raw('globalThis'), yazilan = [];
    g.fetch = async (url, o) => { if (o && o.method === 'PUT') yazilan.push([url, JSON.parse(o.body)]); return new Response('{}'); };
    app.raw("DB.staff = [{ id: 1, name: 'Ayşe Örnek' }]; localStorage.setItem('myStaffId', '1'); sessionStorage.setItem('isLoggedIn', 'true'); var navigator = { userAgent: 'Android' }; document.readyState = 'loading';");
    app.raw(oku('aktif_kullanicilar.js'));
    await app.raw('AktifKullanicilar.sinyalGonder(true)');
    await app.raw('AktifKullanicilar.sinyalGonder(true)');
    const girisler = () => yazilan.filter(y => y[1].tur === 'giris');
    assert.strictEqual(girisler().length, 1);
    assert.match(girisler()[0][0], /aktifOturumlar\/[a-z0-9]{8,40}\.json$/);
    assert.strictEqual(girisler()[0][1].ad, 'Ayşe Örnek');
    app.raw("localStorage.setItem('gtu_giris_kaydi', JSON.stringify({ ad: 'Ayşe Örnek', t: Date.now() - 3 * 3600000 }))");
    await app.raw('AktifKullanicilar.sinyalGonder(true)');
    assert.strictEqual(girisler().length, 2);
    const A = app.raw('AktifKullanicilar'), gr = A.grupla({ g1: { tur: 'giris', t: T, ad: 'A' } }, T);
    assert.strictEqual(gr.aktif.length + gr.bosta.length + gr.bugun.length + gr.eski.length, 0);
    assert.deepStrictEqual(Array.from(A.eskiGirisler({ g1: { tur: 'giris', t: T }, g2: { tur: 'giris', t: T - 31 * 86400000 }, c: { son: 1 } }, T)), ['g2']);
});

test('Başkasının ana veri kaydı, araya giren giriş kaydını silmez', async () => {
    const app = createApp({ now: new Date(2026, 11, 22, 12, 0) });
    const g = app.raw('globalThis');
    let sunucu = { _rev: 1, _surum: 125, _surumRev: 1, staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 0 }], exams: [], requests: [], constraints: {}, auditLogs: [], aktifOturumlar: { eskikayit1: { ad: 'A', son: 1 } } };
    g.AbortController = AbortController; g.Response = Response;
    g.setTimeout = (fn, ms, ...a) => setTimeout(fn, Math.min(ms || 0, 5), ...a);
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') { sunucu = JSON.parse(o.body); return new Response(o.body, { status: 200 }); }
        return new Response(JSON.stringify(sunucu), { status: 200, headers: { ETag: 'e' + sunucu._rev } });
    };
    g.sessionStorage.setItem('isAdmin', 'true');
    ['silme_koruma.js', 'veri_koruma.js'].forEach(f => app.raw(oku(f)));
    await g.loadFromDataJSON();
    sunucu.aktifOturumlar.gyenigiris1 = { tur: 'giris', t: T, ad: 'B' };
    app.raw("DB.auditLogs.unshift({ id: 40, action: 'Bizim' })");
    await g.saveToBackend();
    assert.ok(sunucu.auditLogs.some(k => k.action === 'Bizim'));
    assert.ok(sunucu.aktifOturumlar.gyenigiris1 && sunucu.aktifOturumlar.eskikayit1);
});

test('Gezilen sayfalar aynı giriş kaydına bir kez eklenir ve sayfada görünür', async () => {
    const app = createApp({ now: new Date(2026, 11, 23, 12, 0) });
    const g = app.raw('globalThis'), yazilan = [];
    g.fetch = async (url, o) => { yazilan.push([o.method, url, JSON.parse(o.body)]); return new Response('{}'); };
    app.raw("DB.staff = [{ id: 1, name: 'Ayşe Örnek' }]; localStorage.setItem('myStaffId', '1'); sessionStorage.setItem('isLoggedIn', 'true'); var navigator = { userAgent: 'Android' }; document.readyState = 'loading'; var sayfa = 'Profilim'; document.getElementById = (id) => id === 'btn-dashboard' ? { classList: { contains: () => true }, cloneNode: () => ({ querySelectorAll: () => [], textContent: sayfa }) } : null;");
    app.raw(oku('aktif_kullanicilar.js'));
    await app.raw('AktifKullanicilar.sinyalGonder(true)');
    for (const s of ['Takas', 'Profilim', 'Takas', 'Panel']) app.raw(`sayfa = '${s}'; AktifKullanicilar.sayfaNotu()`);
    await app.raw('AktifKullanicilar.sinyalGonder(true)');
    await app.raw('AktifKullanicilar.sayfalariGonder()');
    const giris = yazilan.find(y => y[2].tur === 'giris'), ek = yazilan.filter(y => y[0] === 'PATCH');
    assert.strictEqual(ek.length, 1);
    assert.strictEqual(ek[0][1], giris[1]);
    assert.deepStrictEqual(ek[0][2], { sayfalar: ['Profilim', 'Takas', 'Panel'] });
    const l = olaylar(kur(), {}, { g1: Object.assign({}, giris[2], ek[0][2], { t: T }) });
    assert.strictEqual(l[0].detay, 'Android · Gezdiği sayfalar: Profilim, Takas, Panel');
});

test('Şifre değişikliği kaydedilir ama şifre kayda girmez', () => {
    const app = kur();
    app.setDB({ staff: [{ id: 1, name: 'Ayşe Örnek', staffPassword: 'cokgizli' }], exams: [], requests: [], constraints: {}, auditLogs: [] });
    app.run("localStorage.setItem('myStaffId', '1'); sifreKaydiYaz(DB.staff[0]); sifreKaydiYaz(DB.staff[0], true)");
    const l = app.run('JSON.stringify(DB.auditLogs)');
    assert.match(l, /değiştirildi/); assert.match(l, /varsayılana döndürüldü/); assert.match(l, /"kisi":"Ayşe Örnek"/);
    assert.ok(!l.includes('cokgizli'));
    assert.strictEqual((oku('app.js').match(/delete staff\.passwordHash;/g) || []).length, (oku('app.js').match(/delete staff\.passwordHash; sifreKaydiYaz\(/g) || []).length);
});
