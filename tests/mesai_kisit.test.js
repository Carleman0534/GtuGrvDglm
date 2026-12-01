/**
 * ⏰ Mesai içi haftalık kısıt sınırı ve yeni personel başlangıç puanı.
 *   Pzt–Cum 08:30–17:30: ≤15 sa serbest, >15 sa gerekçe, >20 sa gerekçe + yönetici onayı.
 * Saat: 8 Kasım 2026 12:00 (yerel) — fixture.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const saat = (app, k) => app.run(`mesaiIciKisitDakika(${JSON.stringify(k)})`) / 60;
const ORNEK_15 = [   // 4 sa ders verme + 9 sa kendi dersleri + 2 sa danışman = 15 sa
    { day: 1, start: '09:00', end: '11:00' }, { day: 2, start: '09:00', end: '12:00' },
    { day: 3, start: '13:30', end: '17:30' }, { day: 4, start: '08:30', end: '12:30' }, { day: 5, start: '10:00', end: '12:00' }
];

test('Mesai içi saat: yalnızca Pzt–Cum 08:30–17:30; çakışma, akşam, hafta sonu ve tarih kısıtı sayılmaz', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    assert.equal(saat(app, ORNEK_15), 15);
    assert.equal(saat(app, [{ day: 1, start: '09:00', end: '12:00' }, { day: 1, start: '11:00', end: '13:00' }]), 4, 'çakışma bir kez');
    assert.equal(saat(app, [{ day: 2, start: '17:00', end: '21:00' }]), 0.5, 'yalnızca 17:00–17:30');
    assert.equal(saat(app, [{ day: 2, start: '07:00', end: '09:00' }]), 0.5, 'yalnızca 08:30–09:00');
    assert.equal(saat(app, [{ day: 6, allDay: true }, { day: 0, start: '09:00', end: '17:00' }]), 0, 'hafta sonu');
    assert.equal(saat(app, [{ date: '2026-11-20', allDay: true }, { startDate: '2026-11-21', endDate: '2026-11-25', allDay: true }]), 0, 'tek seferlik tarihler');
    assert.equal(saat(app, [{ day: 1, allDay: true }]), 9, 'tüm gün = 9 sa mesai');
    assert.equal(saat(app, [1, 2, 3, 4, 5].map(day => ({ day, start: '00:00', end: '23:59' }))), 45);
});

test('Tek sınır 20 saat: 20 saate kadar serbest, üstü gerekçe + yönetici onayı', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const d = (sa) => app.run(`mesaiKisitDurumu(${sa * 60})`);
    assert.equal(d(0), 'serbest'); assert.equal(d(15), 'serbest'); assert.equal(d(19.5), 'serbest');
    assert.equal(d(20), 'serbest', 'tam 20 saat sınırın içinde');
    assert.equal(d(20.5), 'onay');
    assert.deepEqual(app.run('MESAI_KISIT'), { BAS: '08:30', BIT: '17:30', SINIR_SAAT: 20 });
});

test('Rapor: 20 saat sınırını aşan ve onaylı olmayan kişiler işaretlenir', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    const ad = (i) => fx.staff[i].name;
    const UC_GUN = [1, 2, 3].map(day => ({ day, allDay: true }));   // 27 sa
    fx.constraints = {
        [ad(0)]: ORNEK_15,                                                         // 15: serbest
        [ad(1)]: [{ day: 1, allDay: true }, { day: 2, allDay: true }],             // 18: serbest
        [ad(2)]: UC_GUN,                                                           // 27: onaysız
        [ad(3)]: UC_GUN,                                                           // 27: yalnızca gerekçe (onay yok)
        [ad(4)]: UC_GUN                                                            // 27: onaylı
    };
    fx.kisitGerekceleri = { [ad(3)]: { gerekce: 'Ders yükü' }, [ad(4)]: { gerekce: 'Ders yükü', onaylayan: 'Yönetici', dakika: 1620 } };
    app.setDB(fx);
    const r = app.run('kisitYogunlukRaporu()');
    const k = (i) => r.kisiler.find(x => x.ad === ad(i));
    assert.equal(k(0).mesaiDk, 900); assert.equal(k(0).mesaiEksik, false);
    assert.equal(k(1).mesaiDurum, 'serbest'); assert.equal(k(1).mesaiEksik, false, '18 saat sınırın içinde');
    assert.equal(k(2).mesaiDurum, 'onay'); assert.equal(k(2).mesaiEksik, true);
    assert.equal(k(3).mesaiEksik, true, 'gerekçe tek başına yetmez; onay gerekir');
    assert.equal(k(4).mesaiEksik, false); assert.equal(k(4).gerekceOnayli, true);
    assert.equal(r.ozet.mesaiAsan, 3);
    assert.equal(r.ozet.mesaiEksik, 2);
});

// raporlar.js'i gerçekten çalıştırır (onay / ret / haber ver)
function yoneticiApp(mutate) {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'raporlar.js'] });
    const fx = buildFixture();
    if (mutate) mutate(fx);
    app.setDB(fx);
    app.raw(`window.DB = DB; showToast = () => {}; confirm = () => true; window.openKisitYogunlukRaporu = () => {}; openKisitYogunlukRaporu = window.openKisitYogunlukRaporu;`);
    return { app, fx };
}

test('Yönetici onayı: talep uygulanır, tarih kısıtları korunur, kişiye bildirim gider', () => {
    const ADI = 'Arş. Gör. TestC Kişi';
    const istenen = [1, 2, 3].map(day => ({ day, start: '08:30', end: '17:30' }));
    const { app } = yoneticiApp(fx => {
        fx.constraints = { [ADI]: [{ day: 1, start: '09:00', end: '10:00' }, { date: '2026-11-20', allDay: true }] };
        fx.kisitOnayBekleyen = { [ADI]: { staffId: 3, kisitlar: istenen, dakika: 1620, gerekce: 'Bu dönem 3 gün ders', t: '2026-11-08T09:00:00Z' } };
    });
    app.raw(`kisitTalebiniOnayla(${JSON.stringify(ADI)})`);
    const c = app.run(`DB.constraints[${JSON.stringify(ADI)}]`);
    assert.equal(c.filter(x => x.date).length, 1, 'tarih kısıtı korunur');
    assert.deepEqual(c.filter(x => x.day !== undefined), istenen, 'haftalık kısıtlar talepteki gibi');
    assert.equal(app.run(`DB.kisitOnayBekleyen[${JSON.stringify(ADI)}]`), undefined);
    assert.equal(app.run(`DB.kisitGerekceleri[${JSON.stringify(ADI)}].onaylayan`), 'Yönetici');
    const bc = app.run('DB.adminBroadcasts[0]');
    assert.deepEqual(bc.target, ['3']); assert.match(bc.title, /onaylandı/);
    assert.equal(app.run(`kisitYogunlukRaporu().kisiler.find(k => k.id === 3).mesaiEksik`), false);
});

test('Yönetici reddi: kısıtlar değişmez, neden kişiye iletilir', () => {
    const ADI = 'Arş. Gör. TestC Kişi';
    const eski = [{ day: 1, start: '09:00', end: '10:00' }];
    const { app } = yoneticiApp(fx => {
        fx.constraints = { [ADI]: eski };
        fx.kisitOnayBekleyen = { [ADI]: { staffId: 3, kisitlar: [{ day: 2, allDay: true }], dakika: 1620, gerekce: 'x', t: '2026-11-08T09:00:00Z' } };
    });
    app.raw(`prompt = () => 'Ders programınızla uyuşmuyor'; kisitTalebiniReddet(${JSON.stringify(ADI)})`);
    assert.deepEqual(app.run(`DB.constraints[${JSON.stringify(ADI)}]`), eski);
    assert.equal(app.run(`DB.kisitOnayBekleyen[${JSON.stringify(ADI)}]`), undefined);
    const bc = app.run('DB.adminBroadcasts[0]');
    assert.deepEqual(bc.target, ['3']); assert.match(bc.message, /Ders programınızla uyuşmuyor/);
});

test('"Bu kişilere haber ver": yalnızca sınırı aşıp onaylı olmayanlara, günde bir kez', () => {
    const UC_GUN = [1, 2, 3].map(day => ({ day, allDay: true }));   // 27 sa
    const { app, fx } = yoneticiApp(fx => {
        fx.constraints = {
            [fx.staff[0].name]: UC_GUN,                                       // onaysız
            [fx.staff[1].name]: [1, 2].map(day => ({ day, allDay: true })),   // 18 sa: sınır içinde
            [fx.staff[2].name]: UC_GUN                                        // onaylı
        };
        fx.kisitGerekceleri = { [fx.staff[2].name]: { gerekce: 'Lab', onaylayan: 'Yönetici', dakika: 1620 } };
    });
    app.raw('kisitSiniriHaberVer()');
    const bcs = app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'kisit_siniri')`);
    assert.equal(bcs.length, 1);
    assert.deepEqual(bcs[0].target, [String(fx.staff[0].id)]);
    assert.match(bcs[0].message, /sınırınız 20 saattir/);
    app.raw('kisitSiniriHaberVer()');
    assert.equal(app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'kisit_siniri').length`), 1, 'aynı gün ikinci kez gönderilmez');
});

test('Kişinin kaydı: 20 saat üstü gerekçeyle onaya gider ve eski kısıtları değiştirmez', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const m = src.match(/window\.vcgSaveAll = async function\(\) \{[\s\S]*?\n\};/);
    assert.ok(m, 'vcgSaveAll bulunamadı');
    const f = m[0];
    assert.match(f, /mesaiKisitDurumu\(dk\)/);
    assert.match(f, /if \(durum === 'onay' && !onayliSinirIcinde\)[\s\S]*?kisitGerekcesiIste\(dk, true/);
    // Onay talebinde DB.constraints yazılmadan önce return
    const onay = f.slice(f.indexOf("if (durum === 'onay' && !onayliSinirIcinde)"));
    assert.ok(onay.indexOf('return;') < onay.indexOf('DB.constraints[staff.name] ='), 'onay talebinde kısıtlar değişmez');
    assert.match(f, /DB\.kisitOnayBekleyen\[staff\.name\] = \{ staffId: staff\.id, kisitlar: haftalik/);
    // Yöneticinin onayladığı süreyi aşmayan değişiklik yeniden onaya gitmez
    assert.match(f, /onayliSinirIcinde = durum === 'onay' && onayli && onayli\.onaylayan && dk <= \(onayli\.dakika \|\| 0\)/);
    // Kişiye gösterilen kısa metin
    assert.match(src, /Ders saatiniz, kendi dersleriniz ve danışman görüşmeleriniz hesaba katılarak sınırınız \$\{M\.SINIR_SAAT\} saattir/);
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /id="kisit-mesai-ozet"/, 'Kısıt Ayarlarım\'da canlı sayaç');
});

test('Izgaradan kaydedince 08:00–18:30 dışındaki haftalık kısıtlar korunur', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const p = (k) => app.run(`izgaraDisiParcalar(${JSON.stringify(k)})`);
    assert.deepEqual(p([{ day: 2, start: '19:00', end: '21:00', reason: 'Akşam dersi' }]), [{ day: 2, start: '19:00', end: '21:00', reason: 'Akşam dersi' }], 'tamamen dışarıda');
    assert.deepEqual(p([{ day: 3, start: '17:00', end: '20:00' }]), [{ day: 3, start: '18:30', end: '20:00' }], 'taşan akşam kısmı');
    assert.deepEqual(p([{ day: 1, start: '07:00', end: '09:00' }]), [{ day: 1, start: '07:00', end: '08:00' }], 'taşan sabah kısmı');
    assert.deepEqual(p([{ day: 4, start: '09:00', end: '12:00' }]), [], 'ızgara içindekiler ızgaradan gelir');
    assert.deepEqual(p([{ day: 6, allDay: true }]), [{ day: 6, start: '00:00', end: '08:00' }, { day: 6, start: '18:30', end: '23:59' }], 'tüm gün');
    assert.deepEqual(p([{ date: '2026-11-20', start: '19:00', end: '21:00' }]), [], 'tarih kısıtları ayrıca korunur');
    // Akşam parçaları mesai sınırına sayılmaz
    assert.equal(app.run(`mesaiIciKisitDakika(izgaraDisiParcalar([{ day: 2, start: '06:00', end: '23:00' }]))`), 0);

    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const f = src.match(/window\.vcgSaveAll = async function\(\) \{[\s\S]*?\n\};/)[0];
    assert.match(f, /const haftalik = \[\.\.\.izgaraDisi, \.\.\.vcgHaftalikKisitlar\(\)\]/, 'kayıt ve onay talebi ızgara dışını da içerir');
    const t = src.match(/window\.vcgClearAll = function\(\) \{[\s\S]*?\n\};/)[0];
    assert.match(t, /\.\.\.izgaraDisi\]/, '"Tümünü Temizle" ızgarada görünmeyenleri silmez');
});

test('Yeni personel: en düşük puandan başlar; yöneticinin girdiği taban puanı korunur', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const enDusuk = app.run('Math.min(...getActiveProctorStaff(DB.staff).filter(s => s.totalScore > 0).map(s => s.totalScore))');
    assert.equal(app.run('yeniPersonelBaslangicPuani()'), Math.round(enDusuk * 10) / 10);
    // Sabit tabloda (BASE_MAP) adı olan kişi: elle girilen taban puanı yeniden hesapta ezilmez
    app.raw(`DB.staff.push({ id: 777, name: 'Serdal Çömlekçi', baseScore: 1234, totalScore: 1234, taskCount: 0, tabanElle: true, role: 'assistant' }); recalculateAllScores();`);
    assert.equal(app.run('DB.staff.find(s => s.id === 777).baseScore'), 1234);
    app.raw(`DB.staff.push({ id: 778, name: 'Serdal Çömlekçi', baseScore: 1, totalScore: 1, taskCount: 0 }); recalculateAllScores();`);
    assert.equal(app.run('DB.staff.find(s => s.id === 778).baseScore'), 600, 'işaret yoksa sabit tablo geçerli (eski davranış)');
    // Yeni kişi en düşük puanla gelince görev yağmuru olmaz: bir sonraki görevi en düşük ile eşit sırada
    app.raw(`DB.staff = DB.staff.filter(s => s.id < 700); DB.staff.push({ id: 900, name: 'Arş. Gör. Yeni Kişi', baseScore: ${enDusuk}, totalScore: ${enDusuk}, taskCount: 0, tabanElle: true, role: 'assistant' }); recalculateAllScores();`);
    assert.ok(app.run('getActiveProctorStaff(DB.staff).some(s => s.id === 900)'), 'aktif havuzda');
    assert.equal(app.run('DB.staff.find(s => s.id === 900).totalScore'), enDusuk);
});
