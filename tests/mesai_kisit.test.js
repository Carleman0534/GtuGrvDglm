/**
 * ⏰ Mesai içi haftalık kısıt ve yeni personel başlangıç puanı.
 *   Pzt–Cum 09:00–17:00 (haftada 40 saat, öğle arası düşülmez); en fazla 25 saat (yönetici ayarı), fazlası kaydedilmez.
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

test('Mesai içi saat: yalnızca Pzt–Cum 09:00–17:00 (öğle arası dahil); çakışma, akşam, hafta sonu ve tarih kısıtı sayılmaz', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    // 2 + 3 + (13:30–17:00) 3.5 + (09:00–12:30) 3.5 + 2
    assert.equal(saat(app, ORNEK_15), 14);
    assert.equal(saat(app, [{ day: 1, start: '09:00', end: '12:00' }, { day: 1, start: '11:00', end: '13:00' }]), 4, 'çakışma bir kez sayılır');
    assert.equal(saat(app, [{ day: 1, start: '12:00', end: '14:00' }]), 2, 'öğle arası da mesaiye sayılır');
    assert.equal(saat(app, [{ day: 2, start: '17:00', end: '21:00' }]), 0, '17:00 sonrası mesai dışı');
    assert.equal(saat(app, [{ day: 2, start: '07:00', end: '09:00' }]), 0, '09:00 öncesi mesai dışı');
    assert.equal(saat(app, [{ day: 6, allDay: true }, { day: 0, start: '09:00', end: '17:00' }]), 0, 'hafta sonu');
    assert.equal(saat(app, [{ date: '2026-11-20', allDay: true }, { startDate: '2026-11-21', endDate: '2026-11-25', allDay: true }]), 0, 'tek seferlik tarihler');
    assert.equal(saat(app, [{ day: 1, allDay: true }]), 8, 'tüm gün = 8 sa mesai');
    assert.equal(saat(app, [1, 2, 3, 4, 5].map(day => ({ day, start: '00:00', end: '23:59' }))), 40);
    assert.equal(app.run('mesaiYuzdesi(14 * 60)'), 35, '14 saat = 40 saatin %35\'i');
    assert.equal(app.run('mesaiYuzdesi(40 * 60)'), 100);
});

test('Sınır: varsayılan yok; yönetici açarsa (ör. 25 / 40 saat) üstü sınır aşımı', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    app.raw('window.DB = DB;');
    const d = (sa) => app.run(`mesaiKisitDurumu(${sa * 60})`);
    [0, 25.5, 40].forEach(sa => assert.equal(d(sa), 'serbest', `varsayılan: ${sa} saat serbest`));
    assert.deepEqual(app.run('MESAI_KISIT'), { BAS: '09:00', BIT: '17:00', OGLE_BAS: null, OGLE_BIT: null, HAFTALIK_SAAT: 40, SINIR_SAAT: null, SINAV_DK: 120, SLOT_MIN_ADET: 5 });
    app.raw('DB.kisitKotalari = { haftalikSaat: 25, ozelGunDonem: 15 };');
    [0, 15, 24.5, 25].forEach(sa => assert.equal(d(sa), 'serbest', `${sa} saat`));
    assert.equal(d(25.5), 'onay', '25 saatin üstü sınır aşımı');
    assert.deepEqual(app.run('mesaiAraliklari()'), [[540, 1020]]);
    // Yönetici ayarı (DB.kisitKotalari)
    app.raw('DB.kisitKotalari = { haftalikSaat: 20, ozelGunDonem: 15 };');
    assert.equal(d(20), 'serbest'); assert.equal(d(20.5), 'onay');
    app.raw('DB.kisitKotalari = { haftalikSaat: null, ozelGunDonem: null };');
    assert.equal(d(40), 'serbest', 'boş = sınır yok');
    assert.equal(app.run('OZEL_GUN.DONEM_KOTA'), null);
    app.raw('delete DB.kisitKotalari;');
    assert.deepEqual(app.run('kisitKotalariniUygula()'), { haftalikSaat: null, ozelGunDonem: null }, 'ayar yoksa sınır yok');
});

test('Rapor: (sınır 25 saatken) aşan işaretlenir; mesai ve genel kısıt yüzdeleri hesaplanır', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.kisitKotalari = { haftalikSaat: 25, ozelGunDonem: 15 };
    const ad = (i) => fx.staff[i].name;
    const UC_GUN = [1, 2, 3].map(day => ({ day, allDay: true }));   // 24 sa: sınır içinde
    fx.constraints = {
        [ad(0)]: ORNEK_15,                                                         // 14: serbest
        [ad(1)]: [{ day: 1, allDay: true }, { day: 2, allDay: true }],             // 16: serbest
        [ad(2)]: UC_GUN,                                                           // 24: serbest
        [ad(3)]: [1, 2, 3, 4].map(day => ({ day, allDay: true })),                 // 32: sınır üstü
        [ad(4)]: UC_GUN                                                            // 24: serbest
    };
    fx.kisitGerekceleri = { [ad(3)]: { gerekce: 'Ders yükü' }, [ad(4)]: { gerekce: 'Ders yükü', onaylayan: 'Yönetici', dakika: 1620 } };
    app.setDB(fx);
    const r = app.run('kisitYogunlukRaporu()');
    const k = (i) => r.kisiler.find(x => x.ad === ad(i));
    assert.equal(k(0).mesaiGirilenDk, 840); assert.ok(k(0).mesaiDk >= 840, 'etkin ≥ girilen');
    assert.equal(k(0).mesaiGirilenYuzde, 35);
    assert.equal(k(1).mesaiDk, 960); assert.equal(k(1).mesaiYuzde, 40, 'iki tam gün = 16 sa = %40');
    assert.equal(k(2).mesaiYuzde, 60, 'üç tam gün = 24 sa = %60');
    [0, 1, 2, 4].forEach(i => { assert.equal(k(i).mesaiDurum, 'serbest'); assert.equal(k(i).mesaiEksik, false); });
    assert.equal(k(3).mesaiDurum, 'onay'); assert.equal(k(3).mesaiEksik, true, '32 sa: sınır üstü');
    assert.equal(r.ozet.mesaiAsan, 1);
    assert.equal(r.ozet.mesaiEksik, 1);
    // Genel kısıt: gelecek oturumların yüzde kaçına giremiyor (0–100)
    assert.ok(r.kisiler.every(x => x.genelKisitYuzde >= 0 && x.genelKisitYuzde <= 100));
    assert.ok(k(2).genelKisitYuzde >= k(0).genelKisitYuzde, 'daha çok kısıtlı → genel yüzde düşmez');
    // Bölüm ortalamaları
    const ort = Math.round(r.kisiler.reduce((t, x) => t + x.mesaiYuzde, 0) / r.kisiler.length * 10) / 10;
    assert.equal(r.ozet.ortMesaiYuzde, ort);
    assert.equal(typeof r.ozet.ortGenelKisitYuzde, 'number');
});

// ------------------------------------------------------------------ Etkin saat (kurnazlığa karşı)
const SLOT = "['08:30','09:30','10:00','10:30','11:00','13:30','14:00','15:00','15:30','17:00'].map(timeToMins)";
const etkin = (app, k) => app.run(`(() => { const r = mesaiEtkinDegerlendirme(${JSON.stringify(k)}, ${SLOT}); return { g: r.girilenDk / 60, e: r.etkinDk / 60, ek: r.ekler }; })()`);

test('Etkin saat: kısıtı bölmek avantaj sağlamaz (kısa boşluk ve denk gelen sınav saati sayılır)', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    // 13:30–14:00 + 15:00–16:30; 15:00 kısıtı 13:30 sınavına (13:30–15:30) denk gelir
    const bolunmus = etkin(app, [{ day: 2, start: '13:30', end: '14:00' }, { day: 2, start: '15:00', end: '16:30' }]);
    assert.equal(bolunmus.g, 2); assert.equal(bolunmus.e, 3, '13:30–16:30');
    const tek = etkin(app, [{ day: 2, start: '13:30', end: '16:30' }]);
    assert.equal(tek.g, 3); assert.equal(tek.e, 3, 'dürüst tek parça kısıt değişmez');
    assert.ok(bolunmus.e >= tek.e, 'bölünmüş hali daha az sayılmaz');
    // Saf boşluk kuralı (sınav saati listesi boş: yalnızca A kuralı)
    const bosluk = app.run(`(() => { const r = mesaiEtkinDegerlendirme([{ day: 1, start: '11:00', end: '11:30' }, { day: 1, start: '12:00', end: '12:30' }], []); return { e: r.etkinDk / 60, ek: r.ekler }; })()`);
    assert.equal(bosluk.e, 1.5, '11:00–12:30 (boşluk 30 dk < 120)');
    assert.ok(bosluk.ek.some(x => /kısa boşluk/.test(x.neden)));
    assert.equal(app.run(`mesaiEtkinDegerlendirme([{ day: 1, start: '09:00', end: '10:00' }, { day: 1, start: '12:00', end: '13:00' }], []).etkinDk`) / 60, 2, '120 dk boşluk sayılmaz');
});

test('Etkin saat: sınav saatinin hemen arkasından başlayan kısıt o sınav saatinden sayılır', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const sabah = etkin(app, [{ day: 3, start: '10:30', end: '12:30' }]);
    assert.equal(sabah.g, 2); assert.equal(sabah.e, 3, '09:30 sınavına denk geldiği için 09:30–12:30');
    assert.deepEqual(sabah.ek.map(x => [x.bas, x.bit]), [['09:30', '10:30']]);
    assert.match(sabah.ek[0].neden, /09:30 sınavına denk/);
    // 08:30 sınavına (08:30–10:30) denk gelir → mesai başı 09:00'dan
    assert.equal(etkin(app, [{ day: 3, start: '09:30', end: '12:30' }]).e, 3.5, '09:00–12:30');
    assert.equal(etkin(app, [{ day: 3, start: '08:30', end: '10:00' }]).e, 1, 'mesai 09:00\'da başlar');
    assert.equal(etkin(app, [{ day: 3, start: '13:30', end: '16:30' }]).e, 3, '13:30: öncesinde denk gelen sınav saati yok');
    // 16:00'da başlayan kısıt 14:30, 15:00 ve 15:30 sınavlarını engeller → 14:30'dan sayılır
    const ikindi = app.run(`(() => { const r = mesaiEtkinDegerlendirme([{ day: 5, start: '16:00', end: '17:00' }], ['13:30', '14:00', '14:30', '15:00', '15:30'].map(timeToMins)); return { g: r.girilenDk / 60, e: r.etkinDk / 60, ek: r.ekler }; })()`);
    assert.equal(ikindi.g, 1); assert.equal(ikindi.e, 2.5, '14:30–17:00');
    assert.deepEqual(ikindi.ek.map(x => [x.bas, x.bit]), [['14:30', '16:00']]);
    assert.match(ikindi.ek[0].neden, /14:30 sınavına denk/);
});

test('Etkin saat: akşamı boş kişinin mesai sonundaki kısa boşluğu sayılmaz; akşamı doluysa sayılır', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    assert.equal(etkin(app, [{ day: 4, start: '14:00', end: '16:30' }]).e, 3, '13:30–16:30; 16:30–17:00 boş (17:00 sınavına girebilir)');
    assert.equal(etkin(app, [{ day: 4, start: '14:00', end: '16:30' }, { day: 4, start: '17:30', end: '20:00' }]).e, 3.5, '17:00 sınavı da engelli → 13:30–17:00');
    assert.equal(etkin(app, [{ day: 6, allDay: true }]).e, 0, 'hafta sonu yine sayılmaz');
});

test('Sınav saatleri gerçek sınavlardan alınır; yeterli veri yoksa varsayılan saatler', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    app.setDB(fx);
    const slotlar = app.run('sinavBaslangicSlotlari()');
    assert.ok(slotlar.length >= 3 && slotlar.every(m => m >= 480 && m < 1020), '08:00–17:00 arasındaki başlangıçlar');
    const bos = createApp({ now: NOW });
    const fx2 = buildFixture(); fx2.exams = [];
    bos.setDB(fx2);
    assert.deepEqual(bos.run('sinavBaslangicSlotlari().length'), 11, 'varsayılan 11 sınav saati (14:30 dahil)');
});

test('Sınır, kayıt ve rapor etkin saati kullanır; parçalı kısıt raporda işaretlenir', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const f = src.match(/window\.vcgSaveAll = async function\(\) \{[\s\S]*?\n\};/)[0];
    assert.match(f, /const dk = mesaiEtkinKisitDakika\(haftalik\)/);
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    // Her gün sınav saatlerinin hemen arkasından başlayan kısa kısıtlar: girilen az, etkin çok
    fx.constraints = { [fx.staff[0].name]: [1, 2, 3, 4, 5].flatMap(day => [{ day, start: '10:30', end: '11:30' }, { day, start: '14:30', end: '15:30' }]) };
    app.setDB(fx);
    const k = app.run(`kisitYogunlukRaporu().kisiler.find(x => x.id === ${fx.staff[0].id})`);
    assert.ok(k.mesaiDk - k.mesaiGirilenDk >= 120, `etkin ${k.mesaiDk} girilen ${k.mesaiGirilenDk}`);
    assert.equal(k.parcali, true);
    assert.ok(k.mesaiEkler.length > 0);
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

test('"Bu kişilere haber ver": sınır kapalıyken kimseye gitmez; açıkken yalnızca aşıp onaylı olmayanlara, günde bir kez', () => {
    const UC_GUN = [1, 2, 3, 4].map(day => ({ day, allDay: true }));   // 32 sa
    const { app, fx } = yoneticiApp(fx => {
        fx.constraints = {
            [fx.staff[0].name]: UC_GUN,                                       // onaysız
            [fx.staff[1].name]: [1, 2].map(day => ({ day, allDay: true })),   // 16 sa: sınır içinde
            [fx.staff[2].name]: UC_GUN                                        // onaylı
        };
        fx.kisitGerekceleri = { [fx.staff[2].name]: { gerekce: 'Lab', onaylayan: 'Yönetici', dakika: 1920 } };
        fx.kisitKotalari = { haftalikSaat: null, ozelGunDonem: 15 };
    });
    app.raw('kisitSiniriHaberVer()');
    assert.equal(app.run(`(DB.adminBroadcasts || []).filter(b => b.kaynak === 'kisit_siniri').length`), 0, 'sınır kapalı: haber verilecek kimse yok');
    app.raw('DB.kisitKotalari = { haftalikSaat: 20, ozelGunDonem: 15 }; kisitSiniriHaberVer()');
    const bcs = app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'kisit_siniri')`);
    assert.equal(bcs.length, 1);
    assert.deepEqual(bcs[0].target, [String(fx.staff[0].id)]);
    assert.match(bcs[0].message, /sınırınız 20 saattir/);
    app.raw('kisitSiniriHaberVer()');
    assert.equal(app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'kisit_siniri').length`), 1, 'aynı gün ikinci kez gönderilmez');
});

test('Kişinin kaydı: sınır üstü kaydedilmez (onaya da gitmez); azaltan kayıt serbest; dondurma onayı sürer', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const m = src.match(/window\.vcgSaveAll = async function\(\) \{[\s\S]*?\n\};/);
    assert.ok(m, 'vcgSaveAll bulunamadı');
    const f = m[0];
    assert.match(f, /mesaiKisitDurumu\(dk\)/);
    const engel = f.indexOf("if (durum === 'onay' && dk > oncekiDk)");
    assert.ok(engel > 0, 'sınır üstü engeli');
    assert.match(f, /const oncekiDk = mesaiEtkinKisitDakika\(oldConstraints\.filter/);
    const blok = f.slice(engel);
    assert.ok(blok.indexOf('return;') < blok.indexOf('DB.constraints[staff.name] ='), 'engelde kısıtlar değişmez');
    assert.ok(blok.indexOf('return;') < blok.indexOf('kisitOnayBekleyen'), 'engelde onaya da gitmez');
    assert.match(f, /const sinirAsimi = false;/);
    // Dondurma dönemindeki ekleme yine onaya gider
    assert.match(f, /if \(dondurmaEk\)[\s\S]*?kisitGerekcesiIste\(dk, true/);
    assert.match(f, /DB\.kisitOnayBekleyen\[staff\.name\] = \{ staffId: staff\.id, kisitlar: haftalik/);
    // Formdan tek haftalık kısıt eklerken de sınır
    const h = src.match(/async function handleProfileConstraintAdd\(\) \{[\s\S]*?\n}\n/)[0];
    assert.match(h, /mesaiKisitDurumu\(sonra\) === 'onay' && sonra > once/);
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
    assert.match(f, /(?:const|let) haftalik = \[\.\.\.izgaraDisi, \.\.\.vcgHaftalikKisitlar\(\)\]/, 'kayıt ve onay talebi ızgara dışını da içerir');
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

test('Herkesin kısıt yüzdeleri tablosu: herkes görür, bölüm ortalaması ve kişinin kendi satırı', () => {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'sinav_duzenleme.js'] });
    const fx = buildFixture();
    fx.constraints = { [fx.staff[0].name]: [1, 2, 3].map(day => ({ day, allDay: true })) };   // 24 sa = %60
    app.setDB(fx);
    const kutu = app.addElement('kisit-yuzde-tablosu');
    kutu.classList.add('hidden');
    app.raw(`kisitYuzdeTablosuCiz(${fx.staff[0].id})`);
    assert.equal(kutu.classList.contains('hidden'), false);
    assert.match(kutu.innerHTML, /Herkesin kısıt yüzdeleri/);
    assert.match(kutu.innerHTML, /Bölüm ortalaması/);
    assert.match(kutu.innerHTML, /%60<\/strong> <span class="kyt-alt">\(24 sa\)/);
    assert.match(kutu.innerHTML, /class="kyt-ben"[\s\S]*?siz<\/span>/);
    assert.match(kutu.innerHTML, /haftalık 40 saatin/);
    assert.doesNotMatch(kutu.innerHTML, /öğle arası/);
    assert.match(kutu.innerHTML, /Özel tarihler \(dönem\)/, 'özel tarih sütunu');
    assert.match(kutu.innerHTML, /özel tarih %/, 'özetde özel tarih ortalaması');
});

test('Esneklik puanı = 100 − mesai içi kısıt yüzdesi (40 saat üzerinden)', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.constraints = { [fx.staff[0].name]: [1, 2].map(day => ({ day, allDay: true })) };   // 16 sa = %40
    app.setDB(fx);
    assert.equal(app.run(`calculateAvailabilityScore(${fx.staff[0].id})`), 60);
    assert.equal(app.run(`calculateAvailabilityScore(${fx.staff[1].id})`), 100, 'kısıtı yok');
});

test('İstatistikler: Esneklik yerine genel ve mesai saatlerinde görev gelme olasılığı', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.constraints = { [fx.staff[0].name]: [1, 2].map(day => ({ day, allDay: true })) };   // mesai %40 kısıtlı
    app.setDB(fx);
    const o = app.run(`gorevGelmeOlasiliklari(${fx.staff[0].id})`);
    assert.equal(o.mesai, 60, 'mesai: 100 − %40');
    const f = app.run(`getFutureBalanceMap()[String(${fx.staff[0].id})]`);
    assert.equal(o.genel, Math.round(f.oran * 100), 'genel: gelecek oturumların uygun olunan yüzdesi');
    assert.ok(o.genel < 100, 'Pazartesi/Salı kısıtı bazı oturumları engeller');
    assert.deepEqual(app.run(`gorevGelmeOlasiliklari(${fx.staff[1].id})`), { genel: 100, mesai: 100 }, 'kısıtsız');

    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const tablo = html.slice(html.indexOf('<table id="table-staff-stats">'), html.indexOf('</thead>', html.indexOf('<table id="table-staff-stats">')));
    assert.match(tablo, />Genel Görev Gelme Olasılığı</);
    assert.match(tablo, />Mesai Saatlerinde Görev Gelme Olasılığı</);
    assert.doesNotMatch(tablo, /Esneklik/);
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    assert.match(src, /const o = gorevGelmeOlasiliklari\(s\.id\);/);
    // Özel tarih sütunu: "%15,2 (16 gün, 112 sa)" biçimi
    assert.match(tablo, />Özel Tarih Kısıtı \(Dönem\)</);
    assert.match(src, /<td>\$\{ozelTarihHucresi\(s\.name\)\}<\/td>/);
    assert.match(src, /%\$\{v\(o\.yuzde\)\}<\/span> <span[^>]*>\(\$\{o\.gunSayisi\} gün, \$\{v\(o\.etkinDk \/ 60\)\} sa\)/);
});
