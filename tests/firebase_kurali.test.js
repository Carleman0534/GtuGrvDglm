/** Yeni veritabanının kuralı: güncel sürüm kaydeder; eski sürüm, bayat kayıt ve silme reddedilir */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');
const { izinVar, yaz } = require('./kural.js');

const KOK = 'gizli_yol_gtu_admin_data';
const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const veri = ek => Object.assign({ _rev: 7, _surum: 125, _surumRev: 7, staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 0 }], exams: [], requests: [], constraints: {}, auditLogs: [] }, ek);
const izin = (eski, yeni) => izinVar(eski === null ? {} : { [KOK]: eski }, [KOK], yeni);

test('Ana kayıt: sıradaki _rev ve güncel sürüm kabul, diğerleri ret', () => {
    assert.ok(izin(veri(), veri({ _rev: 8, _surumRev: 8 })));
    assert.ok(izin(null, veri({ _rev: 1353, _surumRev: 1353 })), 'boş veritabanına ilk taşıma');
    assert.ok(!izin(veri(), veri()), 'aynı _rev (bayat kayıt)');
    assert.ok(!izin(veri(), veri({ _rev: 9, _surumRev: 9 })), 'atlanmış _rev');
    assert.ok(!izin(veri(), veri({ _rev: 8 })), 'eski sürüm _surumRev güncellemez');
    assert.ok(!izin(veri(), veri({ _rev: 8, _surumRev: 8, _surum: 123 })), 'düşük sürüm');
    assert.ok(!izin(veri(), null), 'tümünü silme');
    const p = veri({ _rev: 8, _surumRev: 8 }); delete p.staff;
    assert.ok(!izin(veri(), p), 'personelsiz veri');
});

test('Alt yollar: yalnızca aktif oturum kaydı yazılabilir', () => {
    const kok = { [KOK]: veri() };
    assert.ok(izinVar(kok, [KOK, 'aktifOturumlar', 'mabc1234xyz'], { ad: 'Ayşe', son: 1 }));
    assert.ok(izinVar(yaz(kok, [KOK, 'aktifOturumlar', 'mabc1234xyz'], { ad: 'A' }), [KOK, 'aktifOturumlar', 'mabc1234xyz'], null));
    assert.ok(!izinVar(kok, [KOK, 'aktifOturumlar', 'Kötü-Ad'], { ad: 'x' }));
    assert.ok(!izinVar({}, [KOK, 'aktifOturumlar', 'mabc1234xyz'], { ad: 'x' }), 'boş veritabanında oturum kaydı veri oluşturmaz');
    ['staff', 'exams', '_rev', '_surum'].forEach(a => assert.ok(!izinVar(kok, [KOK, a], 8), a));
    assert.ok(!izinVar(kok, ['baska'], 1));
});

async function kur(d) {
    const app = createApp({ now: new Date(2026, 11, 22, 12, 0) });
    const g = app.raw('globalThis');
    g.AbortController = AbortController;
    g.Response = Response;
    g.setTimeout = (fn, ms, ...a) => setTimeout(fn, Math.min(ms || 0, 5), ...a);
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') {
            if (d.once) { const f = d.once; d.once = null; f(); }
            if (o.headers['if-match'] && o.headers['if-match'] !== 'e' + d.kok[KOK]._rev + (d.ek || '')) return new Response('{}', { status: 412 });
            const y = JSON.parse(o.body);
            if (!izinVar(d.kok, [KOK], y)) { d.ret = (d.ret || 0) + 1; return new Response('{"error":"Permission denied"}', { status: 401 }); }
            d.kok = { [KOK]: y };
            return new Response(o.body, { status: 200 });
        }
        return new Response(JSON.stringify(d.kok[KOK]), { status: 200, headers: { ETag: 'e' + d.kok[KOK]._rev + (d.ek || '') } });
    };
    g.sessionStorage.setItem('isAdmin', 'true');
    ['silme_koruma.js', 'veri_koruma.js'].forEach(f => app.raw(oku(f)));
    await g.loadFromDataJSON();
    return { app, g };
}
const ekle = id => `DB.exams.push({ id: ${id}, name: 'S${id}', date: '2027-01-05', time: '10:00', duration: 60, proctorIds: [1], proctorId: 1 })`;

test('Site bu kuralla kaydeder; araya başkası girince iki kayıt da kalır', async () => {
    const d = { kok: { [KOK]: veri() } };
    const { app, g } = await kur(d);
    app.raw(ekle(1));
    await g.saveToBackend();
    assert.strictEqual(d.kok[KOK]._rev, 8);
    // İlk PUT'ta oturum sinyali etag'i değiştirir (412), ikinci PUT'tan hemen önce başkası kaydeder (kural reddeder)
    app.raw(ekle(2));
    d.once = () => {
        d.ek = 'x';
        d.once = () => { const b = d.kok[KOK]; d.kok = { [KOK]: Object.assign({}, b, { _rev: 9, _surumRev: 9, exams: b.exams.concat({ id: 3, name: 'S3', date: '2027-01-06', time: '10:00', duration: 60, proctorIds: [1], proctorId: 1 }) }) }; };
    };
    await g.saveToBackend();
    assert.strictEqual(d.ret, 1, 'kural araya giren kaydın üstüne yazmayı reddetti');
    assert.deepStrictEqual(d.kok[KOK].exams.map(e => e.id).sort(), [1, 2, 3]);
    assert.strictEqual(d.kok[KOK]._rev, 10);
});

test('Hiçbir dosya eski veritabanını kullanmaz', () => {
    const dosyalar = fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f)).concat('.github/scripts/sure-hatirlatma.mjs');
    dosyalar.forEach(f => assert.ok(!oku(f).includes('gtumath-db'), f));
    assert.ok(oku('logic.js').includes('const API_BASE_URL = "https://gtugztmnlk-default-rtdb.europe-west1.firebasedatabase.app"'));
});
