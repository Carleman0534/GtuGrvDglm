/** İşlem geçmişi en yeniden eskiye durur; Aktif listesi çıkış yapanı 24 saat gösterir */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');
const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const kayit = id => ({ id, timestamp: 'x', action: 'İşlem ' + id, details: '' });

test('500 sınırında listenin sonundaki değil en eski kayıt düşer', () => {
    const app = createApp({ now: new Date(2026, 11, 22, 12, 0) });
    const d = app.raw('DB');
    d.auditLogs = Array.from({ length: 500 }, (_, i) => kayit(1000 + i));   // ters sırada: en yenisi sonda
    app.raw("logAction('system', 'Yeni', '')");
    const l = app.raw('DB').auditLogs;
    assert.strictEqual(l.length, 500);
    assert.strictEqual(l[0].action, 'Yeni');
    assert.strictEqual(l[1].id, 1499);
    assert.ok(!l.some(k => k.id === 1000));
});

test('Başkasının kaydıyla birleşince işlem geçmişi yeniden eskiye sıralı kalır', async () => {
    const app = createApp({ now: new Date(2026, 11, 22, 12, 0) });
    const g = app.raw('globalThis');
    let sunucu = { _rev: 1, _surum: 125, _surumRev: 1, staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 0 }], exams: [], requests: [], constraints: {}, auditLogs: [kayit(20), kayit(10)] };
    g.AbortController = AbortController; g.Response = Response;
    g.setTimeout = (fn, ms, ...a) => setTimeout(fn, Math.min(ms || 0, 5), ...a);
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') { sunucu = JSON.parse(o.body); return new Response(o.body, { status: 200 }); }
        return new Response(JSON.stringify(sunucu), { status: 200, headers: { ETag: 'e' + sunucu._rev } });
    };
    g.sessionStorage.setItem('isAdmin', 'true');
    ['silme_koruma.js', 'veri_koruma.js'].forEach(f => app.raw(oku(f)));
    await g.loadFromDataJSON();
    app.raw("DB.auditLogs.unshift({ id: 40, timestamp: 'x', action: 'Bizim', details: '' })");
    sunucu = Object.assign({}, sunucu, { _rev: 2, _surumRev: 2, auditLogs: [kayit(30), kayit(20), kayit(10)] });
    await g.saveToBackend();
    assert.deepStrictEqual(sunucu.auditLogs.map(k => k.id).filter(i => i <= 40), [40, 30, 20, 10]);
});

test('İşlem Geçmişi ekranı kayıtları zamana göre sıralar', () => {
    const s = oku('app.js');
    const govde = s.slice(s.indexOf('function renderAuditLogs()'), s.indexOf('function renderAuditLogs()') + 500);
    assert.match(govde, /auditTimeOf\(b\) - auditTimeOf\(a\)/);
    assert.match(oku('veri_koruma.js'), /section-audit[\s\S]{0,200}renderAuditLogs/);
});

test('Aktif: çıkış yapan arka planda değil, son 24 saatte görünür', () => {
    const app = createApp({ now: new Date(2026, 11, 22, 12, 0) });
    app.raw(oku('aktif_kullanicilar.js'));
    const simdi = 1e12, x = (son, ek) => Object.assign({ ad: 'A', son: simdi - son, gorunur: false }, ek);
    const g = app.raw('AktifKullanicilar').grupla({ cikan: x(60000, { cikti: true }), arka: x(60000), acik: x(1000, { gorunur: true }), eski: x(25 * 3600e3, { cikti: true }) }, simdi);
    assert.deepStrictEqual([g.aktif, g.bosta, g.bugun].map(l => Array.from(l, k => k.id).join()), ['acik', 'arka', 'cikan']);
    assert.deepStrictEqual(Array.from(g.eski), ['eski']);
});
