/** Silme koruması, çöp kutusu ve eski sürüm engeli (silme_koruma.js + veri_koruma.js), sahte sunucuyla */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');

const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sinav = (id, name) => ({ id, name, date: '2026-12-29', time: '13:00', duration: 120, location: 'Amfi 2', proctorIds: [1], proctorId: 1 });
const K1 = { date: '2026-12-25', start: '10:00', end: '13:00' };
const K2 = { startDate: '2027-01-11', endDate: '2027-01-22', start: '08:30', end: '17:30' };
const ESKI = { date: '2026-12-10', start: '10:00', end: '13:00' };
const veri = (ek) => Object.assign({
    _rev: 5, _surum: 121, _surumRev: 5,
    staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 0 }, { id: 2, name: 'Ali Örnek', baseScore: 0 }],
    exams: [sinav(10, 'MATH 101'), sinav(11, 'MATH 215')],
    constraints: { 'Ali Örnek': [K1, K2] }, requests: [],
    kisitGecmisi: [{ t: '2026-12-20T10:00:00.000Z', ad: 'Ali Örnek', islem: 'x', eklenen: [K1], cikarilan: [] }],
    auditLogs: [{ id: 2, timestamp: 'b', action: 'B', details: '' }, { id: 1, timestamp: 'a', action: 'A', details: '' }]
}, ek);

async function kur(sunucu, { yukle = true } = {}) {
    const app = createApp({ now: new Date(2026, 11, 22, 9, 0) });
    const g = app.raw('globalThis');
    const s = { metin: JSON.stringify(sunucu), yazma: 0, yenileme: 0 };
    g.AbortController = AbortController;
    g.Response = Response;
    g.location.reload = () => { s.yenileme++; };
    g.setTimeout = (fn, ms, ...a) => { const t = setTimeout(fn, Math.min(ms || 0, 5), ...a); return t; };
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') { s.yazma++; s.metin = o.body; return new Response('{}', { status: 200 }); }
        return new Response(s.metin, { status: 200, headers: { ETag: 'e' } });
    };
    g.sessionStorage.setItem('isAdmin', 'true');
    app.raw(oku('silme_koruma.js'));
    app.raw(oku('veri_koruma.js'));
    if (yukle) await g.loadFromDataJSON();
    return { app, g, s, sunucu: () => JSON.parse(s.metin), kaydet: () => g.saveToBackend() };
}
const idler = db => db.exams.map(e => e.id).sort();

test('İzinsiz eksilen tek sınav, personel ve kısıt geri konur; diğer değişiklik kaydedilir', async () => {
    const k = await kur(veri());
    k.app.raw("DB.exams = DB.exams.filter(e => e.id !== 11); DB.staff = DB.staff.filter(s => s.id !== 2); DB.constraints['Ali Örnek'] = DB.constraints['Ali Örnek'].slice(0, 1); DB.exams[0].location = 'D1'");
    await k.kaydet();
    const d = k.sunucu();
    assert.deepStrictEqual(idler(d), [10, 11]);
    assert.strictEqual(d.exams.find(e => e.id === 10).location, 'D1');
    assert.strictEqual(d.staff.length, 2);
    assert.strictEqual(d.constraints['Ali Örnek'].length, 2);
    assert.strictEqual(d.silinenSinavlar, undefined);
    assert.strictEqual(k.app.run('DB.exams.length'), 2, 'ekrandaki veri de düzelmeli');
});

test('Bilerek silinen sınav silinir, çöp kutusuna girer ve geri yüklenebilir', async () => {
    const k = await kur(veri());
    k.app.raw('SilmeKoruma.sinavSilindi(11); DB.exams = DB.exams.filter(e => e.id !== 11)');
    await k.kaydet();
    let d = k.sunucu();
    assert.deepStrictEqual(idler(d), [10]);
    assert.strictEqual(d.silinenSinavlar[0].veri.name, 'MATH 215');
    assert.strictEqual(d.silinenSinavlar[0].kim, 'Yönetici');
    assert.deepStrictEqual(k.app.run('SilmeKoruma.izinler().sinav'), {}, 'izin tek kullanımlık');
    assert.strictEqual(k.app.raw('SilmeKoruma.geriYukle(11)'), true);
    await k.kaydet();
    d = k.sunucu();
    assert.deepStrictEqual(idler(d), [10, 11]);
    assert.strictEqual(d.silinenSinavlar, undefined);
    assert.ok(d.auditLogs.some(a => a.action === 'Sınav Geri Yükleme'));
});

test('Çöp kutusu 30 günü geçenleri atar; yönetici olmayan geri yükleyemez', async () => {
    const cop = (id, t) => ({ id, t, kim: 'Y', veri: sinav(id, 'S' + id) });
    const k = await kur(veri({ silinenSinavlar: [cop(50, '2026-11-01T00:00:00Z'), cop(51, '2026-12-15T00:00:00Z')] }));
    k.app.raw("DB.exams[0].location = 'D2'");
    await k.kaydet();
    assert.deepStrictEqual(k.sunucu().silinenSinavlar.map(c => c.id), [51]);
    k.g.sessionStorage.setItem('isAdmin', 'false');
    assert.strictEqual(k.app.raw('SilmeKoruma.geriYukle(51)'), false);
});

test('Kısıtı kullanıcı silerse silinir; yalnızca o kısıt için izin verilir', async () => {
    const k = await kur(veri());
    k.app.raw("(() => { const once = DB.constraints['Ali Örnek'].slice(); DB.constraints['Ali Örnek'] = []; kisitDegisikligiKaydet('Ali Örnek', once, once.slice(1), 'silme', 'Ali Örnek'); })()");
    await k.kaydet();
    assert.deepStrictEqual(k.sunucu().constraints['Ali Örnek'], [K2]);
});

test('Süresi geçmiş kısıt geri konmaz', async () => {
    const k = await kur(veri());
    const r = k.app.run(`(() => { const u = ${JSON.stringify(veri({ constraints: { 'Ali Örnek': [ESKI, K1] } }))}; const y = JSON.parse(JSON.stringify(u)); y.constraints = {}; SilmeKoruma.uygula(u, y); return y.constraints['Ali Örnek']; })()`);
    assert.deepStrictEqual(r, [K1]);
});

test('Aynı anda iki kişi kaydederse kısıt geçmişi ve işlem geçmişi kaybolmaz', async () => {
    const k = await kur(veri());
    const baska = veri({ _rev: 6, _surumRev: 6 });
    baska.kisitGecmisi.push({ t: '2026-12-22T05:00:00.000Z', ad: 'Ayşe Örnek', islem: 'y', eklenen: [K1], cikarilan: [] });
    baska.auditLogs.unshift({ id: 3, timestamp: 'c', action: 'C', details: '' });
    k.s.metin = JSON.stringify(baska);
    k.app.raw("kisitDegisikligiKaydet('Ali Örnek', [], [{ date: '2027-01-05', start: '09:00', end: '10:00' }], 'z', 'Ali Örnek'); DB.auditLogs = []");
    await k.kaydet();
    const d = k.sunucu();
    assert.deepStrictEqual(d.kisitGecmisi.map(x => x.islem), ['x', 'y', 'z']);
    assert.deepStrictEqual(d.auditLogs.map(a => a.id), [3, 2, 1]);
});

test('"Geçmişi Temizle" izni işlem geçmişini boşaltabilir', async () => {
    const k = await kur(veri());
    k.app.raw('SilmeKoruma.gunlukSilindi(); DB.auditLogs = []');
    await k.kaydet();
    assert.strictEqual((k.sunucu().auditLogs || []).length, 0);
});

test('DB habersizce eski kopyayla değişirse sunucuya yazılmaz; yedeğe dönme izinliyse yazılır', async () => {
    const eski = veri({ _rev: 3, exams: [sinav(10, 'ESKİ')] });
    const k = await kur(veri());
    k.app.raw(`DB = ${JSON.stringify(eski)}`);
    await k.kaydet();
    assert.strictEqual(k.s.yazma, 0);
    assert.strictEqual(k.app.run('DB.exams.length'), 2);
    k.app.raw(`SilmeKoruma.hepsiDegisti(); DB = ${JSON.stringify(eski)}`);
    await k.kaydet();
    const d = k.sunucu();
    assert.deepStrictEqual(idler(d), [10]);
    assert.strictEqual(d._rev, 6);
    assert.deepStrictEqual(d.silinenSinavlar.map(c => c.id), [11]);
});

test('Geri Al, geri alınan eklemeyi siler', async () => {
    const k = await kur(veri());
    k.app.raw("takeSnapshot('ekleme'); DB.exams.push(Object.assign({}, DB.exams[0], { id: 12, name: 'YENİ' }))");
    await k.kaydet();
    assert.deepStrictEqual(idler(k.sunucu()), [10, 11, 12]);
    k.app.raw('undoLastAction()');
    await k.kaydet();
    assert.deepStrictEqual(idler(k.sunucu()), [10, 11]);
});

test('Kayıt sürüm damgası taşır; daha yeni sürüm varsa eski sekme yazmaz, yenilenir ve değişikliği saklar', async () => {
    const k = await kur(veri());
    k.app.raw("DB.exams[0].location = 'D3'");
    await k.kaydet();
    const d = k.sunucu();
    assert.strictEqual(d._surumRev, d._rev);
    assert.ok(d._surum >= 121);
    k.s.metin = JSON.stringify(Object.assign(d, { _surum: 9999 }));
    const once = k.s.yazma;
    k.app.raw("DB.exams[0].location = 'D4'");
    await k.kaydet();
    await new Promise(r => setTimeout(r, 30));
    assert.strictEqual(k.s.yazma, once);
    assert.strictEqual(k.s.yenileme, 1);
    assert.match(k.g.localStorage.getItem('gozetmenlik_pending_changes_v1'), /D4/);
});

test('Çevrimiçi kaydı gibi küçük güncellemelerden sonra da normal kayıt çalışır', async () => {
    const k = await kur(veri());
    k.app.raw("DB.exams[0].location = 'D5'");
    await k.kaydet();
    k.app.raw("DB.exams[1].location = 'D6'");
    await k.kaydet();
    assert.strictEqual(k.s.yazma, 2);
    assert.strictEqual(k.sunucu().exams.find(e => e.id === 11).location, 'D6');
});

test('Bağlantılar: yükleme sırası, sw.js ve silme yapan yerlerin izin bildirmesi', () => {
    const html = oku('index.html'), app = oku('app.js');
    assert.ok(html.indexOf('silme_koruma.js') > 0 && html.indexOf('silme_koruma.js') < html.indexOf('src="veri_koruma.js'));
    assert.match(html, /openCopKutusu\(\)/);
    assert.match(oku('sw.js'), /silme_koruma\.js/);
    assert.strictEqual((app.match(/SilmeKoruma\.sinavSilindi\(/g) || []).length, 3);
    ['personelSilindi', 'gunlukSilindi', 'hepsiDegisti'].forEach(f => assert.ok(app.includes('SilmeKoruma.' + f), f));
    // Yeni bir sınav silme satırı eklenirse izin bildirimi de eklenmeli
    assert.strictEqual((app.match(/DB\.exams\.splice\(|DB\.exams = DB\.exams\.filter/g) || []).length, 3);
});
