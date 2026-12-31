/**
 * ⚖️ Kısıt kotaları: varsayılan kapalı; yönetici açarsa (öneri) haftalık en fazla 25 / 40 saat,
 *    güz ve bahar döneminde en fazla 15 hafta içi gün özel tarih.
 * Dönemler akademik takvimden (donem_hazirlik.js AKADEMIK_TAKVIM); sınırı aşan kayıt engellenir.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

const ARALIK = new Date(2026, 11, 15, 10, 0);   // 15 Aralık 2026 Salı (Güz dönemi)
const DOSYALAR = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'donem_hazirlik.js'];

function kur(mutate) {
    const app = createApp({ now: ARALIK, files: DOSYALAR });
    const fx = buildFixture();
    fx.kisitKotalari = { haftalikSaat: 25, ozelGunDonem: 15 };   // yönetici kotaları açmış
    if (mutate) mutate(fx);
    app.setDB(fx);
    app.raw('window.DB = DB;');
    return { app, ad: fx.staff[0].name, fx };
}

test('Varsayılan: kotalar kapalı (anketle belirlenecek); hiçbir ekleme engellenmez', () => {
    const { app, ad } = kur(fx => {
        delete fx.kisitKotalari;
        fx.constraints = { [fx.staff[0].name]: [{ startDate: '2026-11-02', endDate: '2026-11-27', allDay: true }, ...[1, 2, 3, 4].map(day => ({ day, allDay: true }))] };
    });
    assert.deepEqual(app.run('kisitKotalariniUygula()'), { haftalikSaat: null, ozelGunDonem: null });
    assert.equal(app.run('MESAI_KISIT.SINIR_SAAT'), null);
    assert.equal(app.run(`ozelGunDonemKontrol(${J(ad)}, ${J({ date: '2026-12-01', allDay: true })}).asiyor`), false, '20 gün + 1: serbest');
    assert.equal(app.run(`kisitKotaAsimMetni(${J(ad)}, ${J({ day: 5, allDay: true })})`), '', '32 + 8 saat: serbest');
    assert.equal(app.run(`ozelGunDonemDurumu(${J(ad)}).kota`), null);
    assert.deepEqual(app.run('KISIT_KOTA_ONERI'), { haftalikSaat: 25, ozelGunDonem: 15 });
});
const J = JSON.stringify;

test('Dönemler akademik takvimden: Güz ders başı → sınav sonu, Bahar aynı şekilde', () => {
    const { app } = kur();
    const d = app.run('akademikDonemler()');
    const guz = d.find(x => /Güz/.test(x.ad)), bahar = d.find(x => /Bahar/.test(x.ad));
    assert.equal(guz.bas, '2026-09-21'); assert.equal(guz.bit, '2027-01-15');
    assert.equal(bahar.bas, '2027-02-15'); assert.equal(bahar.bit, '2027-06-18');
});

test('Gün sayımı: hafta sonu, resmî tatil, mesai dışı saat ve dönem dışı tarih sayılmaz; aynı gün bir kez', () => {
    const { app, ad } = kur(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { startDate: '2026-12-14', endDate: '2026-12-20', allDay: true },   // Pzt–Paz: 5 hafta içi gün
            { date: '2026-12-16', start: '10:00', end: '11:00' },                // aynı gün: tekrar sayılmaz
            { date: '2026-12-21', start: '15:00', end: '16:00' },                // birkaç saat: 1 gün
            { date: '2026-12-22', start: '18:00', end: '21:00' },                // akşam: sayılmaz
            { date: '2027-01-01', allDay: true },                                // yılbaşı tatili: sayılmaz
            { date: '2027-02-01', allDay: true },                                // dönem arası: sayılmaz
            { day: 1, allDay: true }                                             // haftalık: sayılmaz
        ] };
        fx.kisitArsivi = { [fx.staff[0].name]: [{ date: '2026-10-01', allDay: true }] };   // geçmiş: sayılır
        fx.resmiTatiller = [{ tarih: '2027-01-01', ad: 'Yılbaşı' }];
    });
    const dd = app.run(`ozelGunDonemDurumu(${J(ad)})`);
    assert.match(dd.ad, /Güz/);
    assert.equal(dd.kullanilan, 7);
    assert.equal(dd.kota, 15); assert.equal(dd.kalan, 8);
});

test('Kota: 15 günü aşan özel tarih engellenir; sınırda kalan ve dönem dışı serbest', () => {
    const { app, ad } = kur(fx => {
        // 2 hafta (10 hafta içi gün) + 1 hafta (5) = 15
        fx.constraints = { [fx.staff[0].name]: [
            { startDate: '2026-11-02', endDate: '2026-11-13', allDay: true },
            { startDate: '2026-11-16', endDate: '2026-11-19', allDay: true }    // 4 gün → 14
        ] };
    });
    const k = (c) => app.run(`ozelGunDonemKontrol(${J(ad)}, ${J(c)})`);
    assert.equal(k({ date: '2026-11-20', allDay: true }).asiyor, false, '15. gün serbest');
    const asim = k({ startDate: '2026-11-20', endDate: '2026-11-23', allDay: true });   // Cuma + Pzt = 2 gün → 16
    assert.equal(asim.asiyor, true);
    assert.deepEqual(asim.donemler.map(x => [x.once, x.sonra, x.yeni]), [[14, 16, 2]]);
    assert.equal(k({ date: '2026-11-21', allDay: true }).asiyor, false, 'Cumartesi gün kullanmaz');
    assert.equal(k({ date: '2026-11-10', allDay: true }).asiyor, false, 'zaten sayılmış gün yeni gün değil');
    assert.equal(k({ date: '2027-07-05', allDay: true }).asiyor, false, 'yaz: dönem dışı');
    assert.match(app.run(`kisitKotaAsimMetni(${J(ad)}, ${J({ startDate: '2026-11-20', endDate: '2026-11-23', allDay: true })})`), /16 gün özel tarih olur; dönem kotası 15 gün/);
    // Yönetici kotayı kapatırsa serbest
    app.raw('DB.kisitKotalari = { haftalikSaat: 25, ozelGunDonem: null };');
    assert.equal(k({ startDate: '2026-11-20', endDate: '2026-11-23', allDay: true }).asiyor, false);
});

test('Haftalık kota metni: 25 saati aşan ekleme için açıklama, azaltan/sınırdaki için boş', () => {
    const { app, ad } = kur(fx => { fx.constraints = { [fx.staff[0].name]: [1, 2, 3].map(day => ({ day, allDay: true })) }; });   // 24 sa
    assert.match(app.run(`kisitKotaAsimMetni(${J(ad)}, ${J({ day: 4, start: '09:00', end: '12:00' })})`), /sınır 25 saat/);
    assert.equal(app.run(`kisitKotaAsimMetni(${J(ad)}, ${J({ day: 4, start: '19:00', end: '21:00' })})`), '', 'akşam sayılmaz');
});

test('Ekleme akışları: kişi engellenir (onaya gitmez), yönetici uyarıyla istisna tanıyabilir', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const h = src.match(/async function handleProfileConstraintAdd\(\) \{[\s\S]*?\n}\n/)[0];
    const i = h.indexOf('ozelGunDonemKontrol(staff.name, newConstraint)');
    assert.ok(i > 0);
    const blok = h.slice(i);
    assert.ok(blok.indexOf('return;') < blok.indexOf('ozelGunTalepleri'), 'kota aşımı onaya gitmeden durur');
    assert.ok(blok.indexOf('return;') < blok.indexOf('DB.constraints[staff.name].push'));
    assert.equal((src.match(/kisitKotaAsimMetni\(staffName, newConstraint\)/g) || []).length, 2, 'iki yönetici ekleme yolu');
});

test('Yönetici penceresi: değer doğrulama, kayıt ve araç düğmesi', () => {
    const app = createApp({ now: ARALIK, files: [...DOSYALAR, 'kisit_kota.js'] });
    const fx = buildFixture();
    app.setDB(fx);
    app.raw('window.DB = DB;');
    assert.deepEqual(app.run(`KisitKota.degerOku('20', 40)`), { deger: 20 });
    assert.deepEqual(app.run(`KisitKota.degerOku('12,5', 40)`), { deger: 12.5 });
    assert.deepEqual(app.run(`KisitKota.degerOku('', 40)`), { deger: null });
    assert.ok(app.run(`KisitKota.degerOku('50', 40)`).hata);
    assert.ok(app.run(`KisitKota.degerOku('-3', 40)`).hata);
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /id="btn-nav-kisit-kotalari"[^>]*onclick="openKisitKotalari\(\)"/);
    assert.match(html, /<script src="kisit_kota\.js\?v=/);
    assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\.\/kisit_kota\.js'/);
    assert.match(fs.readFileSync(path.join(ROOT, 'arayuz_duzen.js'), 'utf8'), /'btn-nav-kisit-kotalari'/, 'Kısıtlar araç grubunda');
});

test('Özel tarih toplam sınırı: 2027 için 80 gün; 2026 sayılmaz, ret iletisinde sayı yok', () => {
    const app = createApp({ now: new Date(2026, 11, 22, 10, 0) });
    const fx = buildFixture();
    const ad = fx.staff[0].name;
    fx.constraints = { [ad]: [{ startDate: '2027-01-01', endDate: '2027-04-21', allDay: true }] };   // 79 hafta içi gün
    app.setDB(fx);
    app.raw('window.DB = DB;');
    const k = (c) => app.run(`ozelTarihSiniriKontrol(${JSON.stringify(ad)}, ${JSON.stringify(c)})`);
    assert.equal(k({ date: '2027-04-28' }).asiyor, false, '80. gün serbest');
    assert.equal(k({ startDate: '2027-04-28', endDate: '2027-04-29' }).asiyor, true, '81. gün reddedilir');
    assert.equal(k({ startDate: '2026-12-23', endDate: '2026-12-31' }).asiyor, false);
    assert.equal(k({ startDate: '2028-01-01', endDate: '2028-05-01' }).asiyor, false);
    assert.equal(k({ date: '2027-01-05' }).asiyor, false, 'yeni gün eklemiyor');
    assert.match(app.run(`kisitKotaAsimMetni(${JSON.stringify(ad)}, { startDate: '2027-04-28', endDate: '2027-04-29' })`), /sınır 80 gün/);
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    assert.match(src, /alert\('⛔ Kısıt kaydedilemedi\.\\n\\nTalebiniz onaylanmadı\.'\)/);
});

test('Yönetici sebepleri ve kotaları değiştirebilir: yeni sebep, sınır, istisna, kaldırma', () => {
    const app = createApp({ now: ARALIK, files: [...DOSYALAR, 'kisit_neden.js', 'kisit_kota.js'] });
    const fx = buildFixture();
    const [a, b] = fx.staff;
    app.setDB(fx);
    app.raw('window.DB = DB;');
    const denet = (ad, l) => app.run(`KisitNeden.denetle(${J(ad)}, ${J(l)}, [])`);
    const lab = [{ day: 1, start: '09:00', end: '13:00', neden: 'lab' }];
    assert.equal(denet(a.name, lab).eksik, true, 'tanımsız sebep seçilemez');
    const taslak = app.run('KisitNeden.KATEGORILER').map(x => ({ ...x, pasif: x.k === 'danisman', saat: x.k === 'ps' ? '8' : x.saat }));
    taslak.push({ k: 'lab', ad: 'Laboratuvar <b>', simge: '🧪', haftalik: true, tarihli: false, saat: '3', istisna: [String(b.id)] });
    const s = app.run(`KisitKota.nedenleriDogrula(${J(taslak)})`);
    assert.equal(s.hata, undefined);
    assert.match(app.run(`KisitKota.nedenFarki(KisitNeden.KATEGORILER, ${J(s.liste)})`), /6 sa → 8 sa[\s\S]*haftalıktan kaldırıldı[\s\S]*yeni sebep/);
    app.raw(`DB.kisitKotalari = { nedenler: ${J(s.liste)}, toplamTarih: { bas: '2027-01-01', bit: '2027-06-30', gun: 2 } };`);
    assert.equal(denet(a.name, lab).eksik, false);
    assert.deepEqual(denet(a.name, lab).asimlar.map(x => [x.k, x.sinir]), [['lab', 3]]);
    assert.equal(denet(b.name, lab).asimlar.length, 0, 'istisna kişi');
    assert.equal(denet(a.name, [{ day: 1, start: '09:00', end: '17:00', neden: 'ps' }]).asimlar.length, 0, 'PS sınırı 8 saat oldu');
    assert.equal(app.run(`KisitNeden.haftalikNedenMi('danisman')`), false, 'kaldırılan sebep yeni kısıtta seçilemez');
    assert.match(app.run(`KisitNeden.etiket('danisman')`), /Danışman/, 'eski kısıtta adı görünür');
    assert.equal(app.run(`KisitNeden.etiket('lab')`), '🧪 Laboratuvar b');
    assert.equal(app.run(`ozelTarihSiniriKontrol(${J(a.name)}, { startDate: '2027-03-01', endDate: '2027-03-03' }).asiyor`), true);
    app.raw(`DB.kisitKotalari = { nedenler: DB.kisitKotalari.nedenler, toplamTarih: { bas: '2027-01-01', bit: '2027-06-30' } };`);
    assert.equal(app.run(`ozelTarihSiniriKontrol(${J(a.name)}, { startDate: '2027-01-01', endDate: '2027-06-30' }).asiyor`), false, 'gün boşsa sınır yok');
    // Hatalı girişler
    const bozuk = (d) => app.run(`KisitKota.nedenleriDogrula(${J(d)})`).hata;
    assert.match(bozuk([{ k: 'x', ad: ' ', haftalik: true }]), /boş/);
    assert.match(bozuk([{ k: 'x', ad: 'A', haftalik: true, tarihli: true }, { k: 'y', ad: 'a', haftalik: true }]), /iki kez/);
    assert.match(bozuk([{ k: 'x', ad: 'A', tarihli: true }]), /en az bir sebep/);
    app.raw('delete DB.kisitKotalari;');
    assert.equal(app.run(`KisitNeden.KATEGORILER.length`), 17, 'ayar yoksa varsayılan liste');
});

test('Haftalık (saat) ve özel tarih (gün) kotaları birbirinden ayrı', () => {
    const app = createApp({ now: ARALIK, files: [...DOSYALAR, 'kisit_neden.js', 'kisit_kota.js'] });
    const fx = buildFixture();
    const [a, b] = fx.staff;
    fx.kisitArsivi = { [a.name]: [{ date: '2027-02-01', neden: 'izin' }] };
    fx.constraints = { [a.name]: [{ date: '2027-03-01', neden: 'rapor' }] };
    app.setDB(fx);
    app.raw('window.DB = DB;');
    const temel = { simge: 'x', istisna: [], istisnaGun: [] };
    const l = [
        { ...temel, k: 'ps', ad: 'PS', haftalik: true, tarihli: true, saat: '4', gun: '2', istisnaGun: [String(b.id)] },
        { ...temel, k: 'izin', ad: 'İzin', tarihli: true, saat: '20', gun: '3' }
    ];
    const s = app.run(`KisitKota.nedenleriDogrula(${J(l)})`);
    assert.deepEqual(s.liste.map(x => [x.k, x.saat, x.gun, x.pasif]), [['ps', 4, 2, false], ['izin', null, 3, false]], 'özel tarih sebebinde saat tutulmaz');
    app.raw(`DB.kisitKotalari = { nedenler: ${J(s.liste)}, toplamTarih: { bas: '2027-01-01', bit: '2027-12-31', gun: 80 } };`);
    const tarih = (ad, c) => app.run(`ozelTarihSiniriKontrol(${J(ad)}, ${J(c)})`).asiyor;
    assert.equal(tarih(a.name, { startDate: '2027-04-01', endDate: '2027-04-02', neden: 'izin' }), false, 'arşivdeki 1 + 2 = 3 gün');
    assert.equal(tarih(a.name, { startDate: '2027-04-01', endDate: '2027-04-05', neden: 'izin' }), true, '4. gün');
    assert.equal(tarih(a.name, { startDate: '2027-04-01', endDate: '2027-04-05', neden: 'ps' }), true);
    assert.equal(tarih(b.name, { startDate: '2027-04-01', endDate: '2027-04-05', neden: 'ps' }), false, 'gün istisnası');
    assert.match(app.run(`kisitKotaAsimMetni(${J(a.name)}, { startDate: '2027-04-01', endDate: '2027-04-05', neden: 'izin' })`), /İzin nedeniyle 4 gün.*sınır 3 gün/);
    const hafta = [{ day: 1, start: '09:00', end: '14:00', neden: 'ps' }];
    [a, b].forEach(k => assert.equal(app.run(`KisitNeden.denetle(${J(k.name)}, ${J(hafta)}, [])`).asimlar.length, 1, 'gün istisnası haftalık saati etkilemez'));
    // Eskiden saat olarak yazılmış özel tarih kotası yalnızca öneri olur
    const o = app.run(`KisitKota.taslakSebep({ k: 'izin', haftalik: false, tarihli: true, saat: 20, gun: null })`);
    assert.deepEqual([o.saat, o.gun, o.oneri], [null, 20, true]);
    app.raw(`DB.kisitKotalari = { nedenler: [{ k: 'izin', ad: 'İzin', tarihli: true, saat: 1 }] };`);
    assert.equal(tarih(a.name, { startDate: '2027-04-01', endDate: '2027-04-09', neden: 'izin' }), false, 'kaydedilmeden gün sınırı sayılmaz');
});

test('Özel tarih sınırları: hafta sonu ve resmî tatil hiçbirinde sayılmaz', () => {
    const app = createApp({ now: ARALIK, files: [...DOSYALAR, 'kisit_neden.js', 'kisit_kota.js'] });
    const fx = buildFixture();
    const a = fx.staff[0].name;
    fx.constraints = { [a]: [] };
    fx.kisitArsivi = {};
    fx.resmiTatiller = [{ tarih: '2027-04-23', ad: '23 Nisan' }];
    app.setDB(fx);
    app.raw('window.DB = DB;');
    app.raw(`DB.kisitKotalari = { nedenler: [{ k: 'izin', ad: 'İzin', tarihli: true, gun: 2 }], toplamTarih: { bas: '2027-01-01', bit: '2027-12-31', gun: 3 } };`);
    const k = (c) => app.run(`ozelTarihSiniriKontrol(${J(a)}, ${J(c)})`);
    assert.equal(k({ startDate: '2027-03-05', endDate: '2027-03-08', neden: 'izin' }).asiyor, false, 'cuma–pazartesi 2 gün');
    assert.equal(k({ startDate: '2027-03-05', endDate: '2027-03-09', neden: 'izin' }).asiyor, true, 'cuma–salı 3 gün');
    assert.deepEqual([k({ startDate: '2027-03-04', endDate: '2027-03-09' }).sonra, k({ startDate: '2027-03-04', endDate: '2027-03-09' }).asiyor], [4, true], 'toplam sınır');
    assert.equal(k({ startDate: '2027-04-22', endDate: '2027-04-25' }).sonra, 1, '23 Nisan cuma tatil');
    assert.equal(k({ date: '2027-03-06' }).sonra, 0);
    // "Diğer/Özel" yıllık kayıt sınırı
    const kur = (gun) => app.raw(`DB.constraints[${J(a)}] = Array.from({ length: 10 }, () => ({ date: '${gun}', neden: 'ozel', eklendi: '2027-01-01' }));`);
    const ast = (gun) => app.run(`KisitNeden.ozelAdetAsti(${J(a)}, { date: '${gun}', neden: 'ozel' })`);
    kur('2027-03-06'); assert.equal(ast('2027-03-08'), false, 'hafta sonu kayıtları sayılmaz');
    kur('2027-03-08'); assert.equal(ast('2027-03-09'), true); assert.equal(ast('2027-03-13'), false, 'hafta sonu kaydı engellenmez');
});
