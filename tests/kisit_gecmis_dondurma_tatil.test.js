/**
 * 📜 Kısıt geçmişi · ❄️ dondurma · 📆 dönemlik haftalık kısıt · 🎌 resmî tatiller
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

const ARALIK = new Date(2026, 11, 1, 10, 0);   // 1 Aralık 2026 Salı

function app0(mutate) {
    const app = createApp({ now: ARALIK });
    const fx = buildFixture();
    if (mutate) mutate(fx);
    app.setDB(fx);
    app.raw('window.DB = DB;');
    return { app, fx, ad: fx.staff[0].name };
}

test('Geçmiş: fark eklenen/çıkarılanı verir, dönem damgası fark sayılmaz, kayıt en yeni önce', () => {
    const { app, ad } = app0();
    const f = app.run(`kisitFarki([{ day: 1, start: '09:00', end: '11:00' }, { date: '2026-12-10', allDay: true }],
                                 [{ day: 1, start: '09:00', end: '11:00', donem: 'X' }, { day: 3, start: '13:00', end: '14:00' }])`);
    assert.deepEqual(f.eklenen, [{ day: 3, start: '13:00', end: '14:00' }]);
    assert.deepEqual(f.cikarilan, [{ date: '2026-12-10', allDay: true }]);

    const A = JSON.stringify(ad);
    assert.equal(app.run(`kisitDegisikligiKaydet(${A}, [{ day: 1, start: '09:00', end: '11:00' }], [{ day: 1, start: '09:00', end: '11:00' }], 'kayıt', ${A})`), null, 'değişiklik yoksa kayıt yok');
    app.run(`kisitDegisikligiKaydet(${A}, [], [{ day: 2, start: '10:00', end: '12:00' }], 'ilk', ${A})`);
    app.run(`kisitDegisikligiKaydet(${A}, [{ day: 2, start: '10:00', end: '12:00' }], [], 'ikinci', 'Yönetici')`);
    app.run(`kisitDegisikligiKaydet('Başkası', [], [{ date: '2026-12-10' }], 'başka', 'Başkası')`);
    const g = app.run(`kisitGecmisi(${A})`);
    assert.equal(g.length, 2);
    assert.equal(g[0].islem, 'ikinci');
    assert.equal(g[0].kim, 'Yönetici');
    assert.equal(app.run(`kisitOkunur({ day: 2, start: '10:00', end: '12:00' })`), 'Her Salı 10:00–12:00');
    assert.equal(app.run(`kisitGecmisi(null).length`), 3);
});

test('Dondurma: taslak programda otomatik, elle de açılır; yalnızca yeni kapatılan süre onaya gider', () => {
    const { app } = app0();
    assert.equal(app.run('kisitDondurmaDurumu().aktif'), false);
    app.run(`DB.exams.push({ id: 'tsl1', date: '2026-12-14', time: '10:00', duration: 90, isDraft: true, course: 'Taslak', type: 'Vize' },
                           { id: 'tsl2', date: '2026-12-18', time: '13:00', duration: 90, isDraft: true, course: 'Taslak 2', type: 'Vize' })`);
    const d = app.run('kisitDondurmaDurumu()');
    assert.equal(d.aktif, true);
    assert.equal(d.bas, '2026-12-14');
    assert.equal(d.bit, '2026-12-18');
    // Tarih kısıtı yalnızca taslak aralığına düşüyorsa
    assert.equal(app.run(`tarihDondurmaKapsamindaMi({ date: '2026-12-16' })`), true);
    assert.equal(app.run(`tarihDondurmaKapsamindaMi({ date: '2027-01-05' })`), false);
    assert.equal(app.run(`tarihDondurmaKapsamindaMi({ startDate: '2026-12-10', endDate: '2026-12-14' })`), true);

    // Haftalık: daraltma/kaldırma serbest, genişletme ve yeni gün onaya gider
    const once = `[{ day: 1, start: '09:00', end: '12:00' }]`;
    assert.equal(app.run(`haftalikEklemeVarMi(${once}, [{ day: 1, start: '10:00', end: '11:00' }])`), false);
    assert.equal(app.run(`haftalikEklemeVarMi(${once}, [])`), false);
    assert.equal(app.run(`haftalikEklemeVarMi(${once}, [{ day: 1, start: '09:00', end: '10:00' }, { day: 1, start: '10:00', end: '12:00' }])`), false, 'aynı süre bölünerek');
    assert.equal(app.run(`haftalikEklemeVarMi(${once}, [{ day: 1, start: '09:00', end: '13:00' }])`), true);
    assert.equal(app.run(`haftalikEklemeVarMi(${once}, [{ day: 1, start: '09:00', end: '12:00' }, { day: 4, start: '09:00', end: '10:00' }])`), true);

    // Elle dondurma (taslak yokken): tüm tarihler kapsamda
    const { app: b } = app0();
    b.run(`DB.kisitDondurma = { aktif: true, neden: 'Final hazırlığı' }`);
    assert.equal(b.run('kisitDondurmaDurumu().neden'), 'Final hazırlığı');
    assert.equal(b.run(`tarihDondurmaKapsamindaMi({ date: '2027-03-01' })`), true);
});

test('Dönem: damgasız haftalık kısıtlar bu dönemle damgalanır, eski dönemden kalan işaretlenir ama silinmez', () => {
    const { app, ad } = app0(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { day: 1, start: '09:00', end: '11:00' },
            { day: 3, start: '13:00', end: '14:00', donem: 'ESKI-DONEM' },
            { date: '2026-12-10', allDay: true }
        ] };
    });
    const A = JSON.stringify(ad);
    const donem = app.run('simdikiDonem().key');
    assert.ok(donem);
    assert.equal(app.run('haftalikKisitlariDamgala()'), 1);
    const k = app.run(`DB.constraints[${A}]`);
    assert.equal(k[0].donem, donem);
    assert.equal(k[1].donem, 'ESKI-DONEM', 'var olan damga değişmez');
    assert.equal(k[2].donem, undefined, 'tarih kısıtı damgalanmaz');
    assert.equal(app.run('haftalikKisitlariDamgala()'), 0, 'ikinci geçişte iş yok');
    const eski = app.run(`eskiDonemHaftalik(${A})`);
    assert.equal(eski.length, 1);
    assert.equal(app.run(`DB.constraints[${A}].length`), 3, 'eski dönem kısıtı silinmez');
});

test('Resmî tatil: hafta içi tatildeki sınav hafta sonu katsayısı alır ve kotada sayılmaz', () => {
    const { app } = app0();
    const kat = () => app.run(`getKatsayi(new Date(2027, 3, 23, 10, 0), 120)`);   // 23 Nisan 2027 Cuma
    const normal = kat();
    assert.equal(app.run('sabitTatilleriEkle(2027)'), 7);
    assert.equal(app.run('sabitTatilleriEkle(2027)'), 0, 'tekrar eklenmez');
    assert.ok(app.run(`resmiTatilMi('2027-04-23')`));
    const tatil = kat();
    assert.ok(tatil > normal, `tatil katsayısı (${tatil}) > normal (${normal})`);
    assert.equal(tatil, app.run(`getKatsayi(new Date(2027, 3, 24, 10, 0), 120)`), 'Cumartesi ile aynı');
    assert.match(JSON.stringify(app.run(`puanDokumu(new Date(2027, 3, 23, 10, 0), 120)`)), /Resmî tatil \(Ulusal Egemenlik/);

    // 19–23 Nisan 2027: 5 hafta içi gün, 23'ü tatil → 4
    assert.equal(app.run(`ozelGunTarihleri([{ startDate: '2027-04-19', endDate: '2027-04-23', allDay: true }], 2027).size`), 4);
    // Elle eklenen dinî bayram da sayılmaz
    app.run(`DB.resmiTatiller.push({ tarih: '2027-03-10', ad: 'Ramazan Bayramı 1. gün' })`);
    assert.equal(app.run(`ozelGunTarihleri([{ date: '2027-03-10', allDay: true }], 2027).size`), 0);
});

test('GTÜ akademik takvimi: dinî bayramlar eklenir, tekrar eklenmez; Ramazan Bayramı kotada sayılmaz', () => {
    const { app } = app0();
    app.run('sabitTatilleriEkle(2027)');
    const n = app.run(`takvimTatilleriniEkle('2026-2027')`);
    assert.equal(n, 7, '2026-10-29 + 3 Ramazan + 3 Kurban (19 Mayıs zaten var)');
    assert.equal(app.run(`takvimTatilleriniEkle('2026-2027')`), 0);
    assert.match(app.run(`resmiTatilMi('2027-03-10').ad`), /Ramazan/);
    assert.equal(app.run(`resmiTatilMi('2027-03-08')`), null, 'arife eklenmez');
    // 8–12 Mart 2027: 5 hafta içi gün, 9–11 bayram → 2
    assert.equal(app.run(`ozelGunTarihleri([{ startDate: '2027-03-08', endDate: '2027-03-12', allDay: true }], 2027).size`), 2);
    // Simdiki dönem: GTÜ takvimine göre
    assert.equal(app.run(`simdikiDonem(new Date(2026, 8, 22)).key`), '2026-2027-guz', 'Güz ilk hafta');
    assert.equal(app.run(`simdikiDonem(new Date(2027, 1, 16)).key`), '2026-2027-bahar', 'Bahar ilk hafta');
});

test('Arayüz bağlantıları: geçmiş kaydı, dondurma, dönem damgası ve tatil ekranı', () => {
    const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const rap = fs.readFileSync(path.join(ROOT, 'raporlar.js'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const vcg = app.match(/window\.vcgSaveAll = async function\(\) \{[\s\S]*?\n\};/)[0];
    assert.match(vcg, /kisitDegisikligiKaydet\(staff\.name/);
    assert.match(vcg, /donem/);
    const ekle = app.match(/async function handleProfileConstraintAdd\(\) \{[\s\S]*?\n}\n/)[0];
    assert.match(ekle, /tarihDondurmaKapsamindaMi\(newConstraint, dondurma\)/);
    assert.match(ekle, /kisitDegisikligiKaydet\(/);
    for (const fn of ['kisitGecmisiGoster', 'kisitDondurmaDegistir', 'openResmiTatiller', 'resmiTatilEkle', 'resmiTatilSil', 'sabitTatilleriEkleDugme']) {
        assert.match(rap, new RegExp(`window\\.${fn} = function`), fn);
    }
    assert.match(rap, /kisitDegisikligiKaydet\(ad, DB\.constraints\[ad\] \|\| \[\], yeni, 'Yönetici onayı/);
    assert.match(rap, /kisitDegisikligiKaydet\(t\.ad, DB\.constraints\[t\.ad\]/);
    assert.match(html, /onclick="openResmiTatiller\(\)"/);
});

test('Dönem bitince haftalık ders kısıtları kalkar; izin vb. ve yeni döneme girilen kalır', () => {
    const { app, ad } = app0(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { day: 1, start: '09:00', end: '11:00', donem: '2026-2027-guz' },
            { day: 2, start: '09:00', end: '11:00', donem: '2026-2027-guz', neden: 'ders' },
            { day: 3, start: '09:00', end: '11:00', donem: '2026-2027-guz', neden: 'izin' },
            { day: 4, start: '09:00', end: '11:00', donem: '2026-2027-bahar' }
        ] };
    });
    app.raw(`globalThis.DonemHazirlik = window.DonemHazirlik = { AKADEMIK_TAKVIM: require === undefined ? null : null };`.replace('require === undefined ? null : null', JSON.stringify(require(path.join(ROOT, 'donem_hazirlik.js')).AKADEMIK_TAKVIM)));
    const A = JSON.stringify(ad);
    assert.equal(app.run(`donemiBitenDersKisitlariniKaldir(new Date(2026, 11, 24, 12))`), 0, '24 Aralık: dersler sürüyor');
    assert.equal(app.run(`dersKisitiGecersizMi({ day: 1, donem: '2026-2027-guz' }, '2027-01-04')`), true, 'final haftasında yok sayılır');
    assert.equal(app.run(`dersKisitiGecersizMi({ day: 1, donem: '2026-2027-guz' }, '2026-12-21')`), false);
    assert.equal(app.run(`dersKisitiGecersizMi({ day: 1, donem: '2026-2027-guz', neden: 'izin' }, '2027-01-04')`), false);
    assert.equal(app.run(`isAvailable(${A}, '2027-01-04', '09:30', 60)`), true, 'ocak finalinde güz pazartesi dersi engellemez');
    assert.equal(app.run(`isAvailable(${A}, '2026-12-21', '09:30', 60)`), false);
    assert.equal(app.run(`haftalikKisitDonemi(new Date(2026, 11, 24, 12))`), '2026-2027-guz');
    assert.equal(app.run(`haftalikKisitDonemi(new Date(2027, 0, 5))`), '2026-2027-bahar', 'dersler bitince yeni giriş sonraki döneme');
    assert.equal(app.run(`donemiBitenDersKisitlariniKaldir(new Date(2026, 11, 25, 9))`), 2);
    assert.deepEqual(app.run(`DB.constraints[${A}].map(c => c.day)`), [3, 4]);
    assert.equal(app.run(`DB.haftalikKisitArsivi[${A}].length`), 2, 'arşivde saklanır');
    assert.equal(app.run(`donemiBitenDersKisitlariniKaldir(new Date(2026, 11, 25, 9))`), 0);
});

test('Dönem sonunda yalnızca mesai içi silinir; akşam, sabah ve hafta sonu kalır', () => {
    const { app, ad } = app0(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { day: 1, start: '08:00', end: '19:00', donem: '2026-2027-guz', neden: 'ps' },
            { day: 2, start: '18:00', end: '21:00', donem: '2026-2027-guz', neden: 'lisansustu' },
            { day: 6, start: '10:00', end: '12:00', donem: '2026-2027-guz', neden: 'ps' },
            { day: 3, allDay: true, donem: '2026-2027-guz' }
        ] };
    });
    app.raw(`globalThis.DonemHazirlik = window.DonemHazirlik = { AKADEMIK_TAKVIM: ${JSON.stringify(require(path.join(ROOT, 'donem_hazirlik.js')).AKADEMIK_TAKVIM)} };`);
    const A = JSON.stringify(ad);
    // Silinmeden önce de final haftasında yalnızca mesai dışı parça engeller
    assert.equal(app.run(`isAvailable(${A}, '2027-01-04', '10:00', 60)`), true);
    assert.equal(app.run(`isAvailable(${A}, '2027-01-04', '17:30', 60)`), false);
    assert.equal(app.run(`donemiBitenDersKisitlariniKaldir(new Date(2026, 11, 25, 9))`), 2);
    assert.deepEqual(app.run(`DB.constraints[${A}].map(c => [c.day, c.start, c.end])`), [
        [1, '08:00', '09:00'], [1, '17:00', '19:00'], [2, '18:00', '21:00'], [6, '10:00', '12:00'],
        [3, '00:00', '09:00'], [3, '17:00', '23:59']
    ]);
    assert.deepEqual(app.run(`DB.haftalikKisitArsivi[${A}].map(c => [c.day, c.start, c.end])`), [[1, '09:00', '17:00'], [3, '09:00', '17:00']]);
    assert.equal(app.run(`donemiBitenDersKisitlariniKaldir(new Date(2026, 11, 26, 9))`), 0);
});