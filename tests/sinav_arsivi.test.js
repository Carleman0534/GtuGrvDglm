/** Geçmiş sınavları arşivleme: puanlar ve istatistikler değişmeden sınavlar sistemden kalkar */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness.js');

const oku = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NOW = new Date(2026, 11, 22, 11, 0);
const s = (id, date, time, pids, ek) => Object.assign({ id, name: `MATH ${100 + id} - Ders`, date, time, duration: 90, type: 'Vize', location: 'Amfi 2', lecturer: 'Dr. X', proctorIds: pids, proctorId: pids[0], durationConfirmed: true }, ek);
const veri = () => ({
    _rev: 5, _surum: 121, _surumRev: 5,
    staff: [{ id: 1, name: 'Ayşe Örnek', baseScore: 100, tabanElle: true }, { id: 2, name: 'Ali Örnek', baseScore: 50, tabanElle: true }],
    exams: [
        ...Array.from({ length: 30 }, (_, i) => s(i + 1, `2026-11-${String(i % 28 + 1).padStart(2, '0')}`, ['17:30', '10:00', '11:20', '13:40'][i % 4], i % 2 ? [1] : [1, 2])),
        s(40, '2026-07-01', '09:00', [2], { isNonExam: true, type: 'Diğer', name: 'Tanıtım' }),
        s(41, '2026-12-01', '16:30', [1, 2], { gozetmenSuresi_2: { sure: 120, saat: '16:45', onaylayan: 'Ali' }, actualDuration: 100 }),
        s(42, '2026-12-21', '14:00', [1], { durationConfirmed: undefined }),
        s(43, '2026-12-22', '09:00', [2]),
        s(44, '2027-01-05', '09:30', [1])
    ],
    constraints: {}, requests: [], auditLogs: []
});

async function kur(sunucu) {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'raporlar.js'] });
    const g = app.raw('globalThis');
    const d = { metin: JSON.stringify(sunucu), onay: 0 };
    g.AbortController = AbortController;
    g.Response = Response;
    g.setTimeout = (fn, ms, ...a) => setTimeout(fn, Math.min(ms || 0, 5), ...a);
    g.confirm = () => { d.onay++; return true; };
    g.fetch = async (url, o) => {
        if (o && o.method === 'PUT') { d.metin = o.body; return new Response('{}', { status: 200 }); }
        return new Response(d.metin, { status: 200, headers: { ETag: 'e' } });
    };
    g.sessionStorage.setItem('isAdmin', 'true');
    ['silme_koruma.js', 'sinav_arsivi.js', 'veri_koruma.js'].forEach(f => app.raw(oku(f)));
    await g.loadFromDataJSON();
    app.raw('recalculateAllScores()');
    return { app, g, d, sunucu: () => JSON.parse(d.metin) };
}
const tablo = app => app.run(`({ p: DB.staff.map(s => [s.id, s.totalScore, s.taskCount, s.nonExamScore, s.nonExamTaskCount]),
    ay: computeTimeScoreStats(), kat: getDetailedStats(), saglik: validateDatabaseIntegrity().scoreMismatches, saatler: sinavBaslangicSlotlari(), tahmin: FinalForecastEngine.calculateForecastData() })`);
const ARSIVLE = `JSON.parse(JSON.stringify(SinavArsivi.gecmisSinavlar(null, '2026-12-22').arsivlenecek))`;

test('Yalnızca bugünden önceki sınavlar seçilir; süresi onaylanmamış yeni sınav bekler', async () => {
    const { app } = await kur(veri());
    const r = app.run("SinavArsivi.gecmisSinavlar(null, '2026-12-22')");
    assert.strictEqual(r.arsivlenecek.length, 32);
    assert.deepStrictEqual(r.bekleyen.map(e => e.id), [42]);
});

test('Arşivleyince puan, istatistik ve tahmin aynı kalır; sınavlar sunucudan ve listeden kalkar', async () => {
    const { app, g, d, sunucu } = await kur(veri());
    const once = tablo(app);
    assert.deepStrictEqual(app.run(`SinavArsivi.kaldir(${ARSIVLE})`), { tamam: true, adet: 32 });
    assert.deepStrictEqual(tablo(app), once);
    await g.saveToBackend();
    const y = sunucu();
    assert.deepStrictEqual(y.exams.map(e => e.id), [42, 43, 44]);
    assert.strictEqual(y.sinavArsivi.length, 32);
    assert.strictEqual(y.silinenSinavlar, undefined, 'çöp kutusunda yer kaplamaz');
    assert.strictEqual(d.onay, 0, 'veri kaybı uyarısı çıkmaz');
    assert.ok(!('location' in y.sinavArsivi[0]) && !('lecturer' in y.sinavArsivi[0]));
    // Başka bir bilgisayar sayfayı açar
    const diger = await kur(y);
    assert.deepStrictEqual(tablo(diger.app), once);
});

test('Arşivlenmiş sınav geri gelirse puanı iki kez sayılmaz', async () => {
    const { app } = await kur(veri());
    const once = tablo(app).p;
    app.raw(`globalThis.__e = JSON.parse(JSON.stringify(DB.exams)); SinavArsivi.kaldir(${ARSIVLE}); DB.exams = __e; recalculateAllScores();`);
    assert.deepStrictEqual(tablo(app).p, once);
});

test('İndirmeden sonra sınav değiştiyse kaldırılmaz; yönetici olmayan arşivleyemez', async () => {
    const { app, g } = await kur(veri());
    app.raw(`globalThis.__l = ${ARSIVLE}; DB.exams.find(e => e.id === 41).duration = 95;`);
    assert.strictEqual(app.run('SinavArsivi.kaldir(__l)').degisti, true);
    assert.strictEqual(app.run('DB.exams.length'), 35);
    g.sessionStorage.setItem('isAdmin', 'false');
    assert.strictEqual(app.run(`SinavArsivi.kaldir(${ARSIVLE})`).tamam, false);
});

test('İndirilen JSON sınavların eksiksiz kopyasıdır; CSV her gözetmen için kendi süresini yazar', async () => {
    const { app } = await kur(veri());
    const j = JSON.parse(app.run(`SinavArsivi.jsonIcerik(${ARSIVLE})`));
    assert.deepStrictEqual(j.sinavlar, app.run(ARSIVLE));
    const satir = app.run(`SinavArsivi.csvIcerik(${ARSIVLE})`).split('\r\n').filter(x => x.includes('MATH 141'));
    assert.strictEqual(satir.length, 2);
    assert.match(satir[1], /"Ali Örnek";120;/);
});

test('Varsayılan sınır dönem başıdır: Eylül ve sonrası sistemde kalır; ileri tarih seçilse de bugün silinmez', async () => {
    const v = veri();
    v.exams.push(s(50, '2026-08-31', '10:00', [1]), s(51, '2026-09-01', '10:00', [2]));
    const { app } = await kur(v);
    assert.strictEqual(app.run('SinavArsivi.varsayilanSinir()'), '2026-09-01');
    assert.strictEqual(app.run('SinavArsivi.varsayilanSinir(new Date(2027, 0, 10))'), '2026-09-01');
    assert.strictEqual(app.run('SinavArsivi.varsayilanSinir(new Date(2027, 2, 10))'), '2027-02-01');
    assert.deepStrictEqual(app.run('SinavArsivi.gecmisSinavlar().arsivlenecek.map(e => e.id)'), [40, 50]);
    assert.ok(!app.run("SinavArsivi.gecmisSinavlar(null, '2027-12-31').arsivlenecek.map(e => e.id)").some(i => i === 43 || i === 44));
    const govde = app.run('SinavArsivi.govde()');
    assert.match(govde, /value="2026-09-01"/);
    assert.match(govde, /<strong>2 geçmiş sınav/);
});

test('Sayfa ve çevrimdışı önbellek modülü yükler', () => {
    const html = oku('index.html');
    assert.ok(html.indexOf('sinav_arsivi.js') > html.indexOf('logic.js?'));
    assert.ok(oku('sw.js').includes("'./sinav_arsivi.js'"));
});
