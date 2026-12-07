/**
 * 📅 Özel tarih kısıtları: kota yok (OZEL_GUN.KOTA = null), dönemin hafta içi mesaisine göre yüzde.
 *    Kota yeniden açılırsa (KOTA = 30) eski davranış: takvim yılı, en fazla 30 gün.
 *  - Yalnızca tüm gün (ya da mesainin tamamını kapatan) özel tarih / tarih aralığı sayılır
 *  - Hafta sonu, birkaç saatlik kısıtlar ve haftalık kısıtlar sayılmaz; aynı gün bir kez sayılır
 *  - Zamanı geçen özel tarihler silinmez, arşive taşınır ve kotada sayılır
 *  - Kotayı aşan talep gerekçe + yönetici onayı ister
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

const ARALIK = new Date(2026, 11, 1, 10, 0);   // 1 Aralık 2026 Salı

function app0(mutate, files) {
    const app = createApp({ now: ARALIK, files });
    const fx = buildFixture();
    if (mutate) mutate(fx);
    app.setDB(fx);
    app.raw('window.DB = DB;');
    return { app, fx, ad: fx.staff[0].name };
}

test('Sayım: tüm gün hafta içi günler; hafta sonu, birkaç saatlik kısıt ve tekrarlar sayılmaz', () => {
    const { app } = app0();
    const say = (k, yil = 2026) => app.run(`ozelGunTarihleri(${JSON.stringify(k)}, ${yil}).size`);
    assert.equal(say([{ startDate: '2026-12-07', endDate: '2026-12-18', allDay: true }]), 10, 'iki hafta = 10 hafta içi gün');
    assert.equal(say([{ date: '2026-12-12', allDay: true }]), 0, 'Cumartesi');
    assert.equal(say([{ date: '2026-12-10', start: '10:00', end: '12:00' }]), 0, 'birkaç saatlik kısıt');
    assert.equal(say([{ date: '2026-12-10', start: '08:00', end: '18:00' }]), 1, 'mesainin tamamı = tüm gün');
    assert.equal(say([{ date: '2026-12-10' }]), 1, 'saatsiz = tüm gün');
    assert.equal(say([{ startDate: '2026-12-07', endDate: '2026-12-11', allDay: true }, { date: '2026-12-09', allDay: true }]), 5, 'aynı gün bir kez');
    assert.equal(say([{ day: 1, allDay: true }]), 0, 'haftalık kısıt sayılmaz');
    assert.equal(say([{ startDate: '2026-12-28', endDate: '2027-01-08', allDay: true }], 2026), 4, 'yıl geçişi: 2026 kısmı');
    assert.equal(say([{ startDate: '2026-12-28', endDate: '2027-01-08', allDay: true }], 2027), 6, 'yıl geçişi: 2027 kısmı');
});

test('Zamanı geçen özel tarih silinmez, arşive taşınır ve kotada sayılır; haftalık kısıt arşive gitmez', () => {
    const { app, ad } = app0(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { startDate: '2026-03-02', endDate: '2026-03-13', allDay: true },   // geçti: 10 gün
            { date: '2026-11-30', allDay: true },                               // dün: 1 gün
            { date: '2026-12-15', allDay: true },                               // ileride: 1 gün
            { day: 2, start: '09:00', end: '11:00' }                            // haftalık
        ] };
    });
    assert.equal(app.run('zamaniGecmisKisitlariSil(new Date())'), 2);
    const etkin = app.run(`DB.constraints[${JSON.stringify(ad)}]`);
    assert.equal(etkin.length, 2, 'ileri tarihli ve haftalık kalır');
    const arsiv = app.run(`DB.kisitArsivi[${JSON.stringify(ad)}]`);
    assert.equal(arsiv.length, 2);
    assert.ok(arsiv.every(c => c.arsivT), 'arşiv zamanı yazılır');
    assert.equal(app.run(`ozelGunKullanimi(${JSON.stringify(ad)}, 2026)`), 12, 'arşiv + etkin');
    // Arşiv atamayı etkilemez
    assert.equal(app.run(`isAvailable(${JSON.stringify(ad)}, '2026-03-04', '10:00', 60)`), true);
});

test('Arşivde yalnızca bu yıl ve geçen yıl tutulur', () => {
    const { app, ad } = app0(fx => {
        fx.kisitArsivi = { [fx.staff[0].name]: [{ date: '2024-05-06', allDay: true }, { date: '2025-05-06', allDay: true }] };
        fx.constraints = { [fx.staff[0].name]: [{ date: '2026-11-30', allDay: true }] };
    });
    app.run('zamaniGecmisKisitlariSil(new Date())');
    assert.deepEqual(app.run(`DB.kisitArsivi[${JSON.stringify(ad)}].map(c => c.date)`), ['2025-05-06', '2026-11-30']);
});

test('Kota kontrolü: kota yokken hiçbir özel tarih onay istemez; kota açılırsa 30 günü aşan ister', () => {
    const { app, ad } = app0(fx => {
        fx.kisitArsivi = { [fx.staff[0].name]: [
            { startDate: '2026-02-02', endDate: '2026-02-27', allDay: true },   // 20 gün
            { startDate: '2026-03-02', endDate: '2026-03-06', allDay: true }    // 5 gün → toplam 25
        ] };
    });
    const k = (c) => app.run(`ozelGunKotaKontrol(${JSON.stringify(ad)}, ${JSON.stringify(c)})`);
    assert.equal(app.run('OZEL_GUN.KOTA'), null, 'kota yok');
    assert.equal(k({ startDate: '2026-12-07', endDate: '2026-12-31', allDay: true }).asiyor, false, 'kota yokken 40+ gün de serbest');
    app.raw('OZEL_GUN.KOTA = 30;');
    const tam = k({ startDate: '2026-12-07', endDate: '2026-12-11', allDay: true });     // +5 = 30
    assert.equal(tam.asiyor, false); assert.equal(tam.yillar[0].sonra, 30);
    const fazla = k({ startDate: '2026-12-07', endDate: '2026-12-14', allDay: true });   // +6 = 31
    assert.equal(fazla.asiyor, true); assert.equal(fazla.yillar[0].sonra, 31);
    assert.equal(k({ date: '2026-12-08', start: '10:00', end: '12:00' }).asiyor, false, 'birkaç saatlik kısıt kotaya girmez');
    assert.equal(k({ date: '2026-12-12', allDay: true }).asiyor, false, 'hafta sonu kotaya girmez');
    // Yeni yıl: kota sıfırlanır
    assert.equal(k({ startDate: '2027-01-04', endDate: '2027-01-29', allDay: true }).asiyor, false, '2027: 20 gün');
});

test('Yönetici onayı / reddi: onaylanınca eklenir, reddedilince eklenmez; kişiye bildirim gider', () => {
    const { app, ad } = app0(fx => {
        fx.ozelGunTalepleri = [
            { id: 'og_1', ad: fx.staff[0].name, staffId: fx.staff[0].id, kisit: { startDate: '2026-12-14', endDate: '2026-12-18', allDay: true }, yillar: [{ yil: 2026, once: 28, sonra: 33, yeni: 5 }], gerekce: 'Konferans', t: '2026-12-01T09:00:00Z' },
            { id: 'og_2', ad: fx.staff[0].name, staffId: fx.staff[0].id, kisit: { date: '2026-12-21', allDay: true }, yillar: [{ yil: 2026, once: 33, sonra: 34, yeni: 1 }], gerekce: 'Aile', t: '2026-12-01T09:00:00Z' }
        ];
    }, ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'raporlar.js']);
    app.raw(`showToast = () => {}; confirm = () => true; prompt = () => 'Sınav haftası'; window.openKisitYogunlukRaporu = () => {}; openKisitYogunlukRaporu = window.openKisitYogunlukRaporu;`);
    app.raw(`ozelGunTalebiniOnayla('og_1')`);
    const c = app.run(`DB.constraints[${JSON.stringify(ad)}]`);
    assert.ok(c.some(x => x.startDate === '2026-12-14' && x.kotaOnayi && x.kotaOnayi.onaylayan === 'Yönetici'), 'onaylanan eklendi, onay kaydıyla');
    app.raw(`ozelGunTalebiniReddet('og_2')`);
    assert.ok(!app.run(`DB.constraints[${JSON.stringify(ad)}]`).some(x => x.date === '2026-12-21'), 'reddedilen eklenmedi');
    assert.equal(app.run('DB.ozelGunTalepleri.length'), 0);
    const bcs = app.run('DB.adminBroadcasts.slice(0, 2)');
    assert.match(bcs[0].message, /Sınav haftası/);
    assert.match(bcs[1].title, /onaylandı/);
    assert.deepEqual(bcs[0].target, [String(app.run('DB.staff[0].id'))]);
});

test('Kişinin ekleme akışı ve rapor: (kota açılırsa) aşım onaya gider; raporda kullanım görünür', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const f = src.match(/async function handleProfileConstraintAdd\(\) \{[\s\S]*?\n}\n/)[0];
    assert.match(f, /ozelGunKotaKontrol\(staff\.name, newConstraint\)/);
    const onay = f.slice(f.indexOf('if (kontrol.asiyor || donduruldu)'));
    assert.ok(onay.indexOf('return;') < onay.indexOf('DB.constraints[staff.name].push'), 'onay talebinde kısıt eklenmez');
    assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /id="ozel-gun-kota"/);

    const { app, ad } = app0(fx => { fx.kisitArsivi = { [fx.staff[0].name]: [{ startDate: '2026-02-02', endDate: '2026-03-20', allDay: true }] }; });
    const k = app.run(`kisitYogunlukRaporu().kisiler.find(x => x.ad === ${JSON.stringify(ad)})`);
    assert.equal(k.ozelGun, 35); assert.equal(k.ozelGunAsan, false, 'kota yok: aşım işaretlenmez');
    app.raw('OZEL_GUN.KOTA = 30;');
    assert.equal(app.run(`kisitYogunlukRaporu().kisiler.find(x => x.ad === ${JSON.stringify(ad)}).ozelGunAsan`), true, 'kota açılırsa işaretlenir');
});

test('Özel tarih yüzdesi: dönemin hafta içi mesaisine göre; birkaç saatlik kısıt ve denk gelen sınav saati sayılır', () => {
    const { app, ad } = app0(fx => {
        fx.constraints = { [fx.staff[0].name]: [
            { date: '2026-12-10', allDay: true },                                 // Perşembe: 7 sa
            { startDate: '2026-12-14', endDate: '2026-12-18', allDay: true },     // 5 gün: 35 sa
            { date: '2026-12-22', start: '12:00', end: '14:00' },                 // 12:00–12:30 + 13:30–14:00 = 1 sa (öğle arası hariç)
            { date: '2026-12-26', allDay: true },                                 // Cumartesi: sayılmaz
            { date: '2026-05-04', allDay: true }                                  // başka dönem (Bahar): sayılmaz
        ] };
        fx.kisitArsivi = { [fx.staff[0].name]: [{ date: '2026-12-10', allDay: true }] };   // etkin ile aynı: bir kez
    });
    assert.deepEqual(app.run('donemTarihAraligi()'), { bas: '2026-09-14', bit: '2027-02-07', ad: '2026-2027 Güz' });
    const isGunu = app.run(`haftaIciIsGunleri('2026-09-14', '2027-02-07').length`);
    const o = app.run(`ozelTarihDegerlendirme(${JSON.stringify(ad)})`);
    assert.equal(o.girilenDk, (7 + 35 + 1) * 60);
    assert.ok(o.etkinDk >= o.girilenDk, 'etkin ≥ girilen (denk gelen sınav saati dahil)');
    assert.equal(o.gunSayisi, 7); assert.equal(o.tumGun, 6);
    assert.equal(o.toplamDk, isGunu * 7 * 60, 'dönemin iş günü × 7 saat');
    assert.equal(o.yuzde, Math.round(o.etkinDk / o.toplamDk * 1000) / 10);
    // Dönem tarih aralıkları
    assert.deepEqual(app.run(`donemTarihAraligi(new Date(2027, 2, 15))`), { bas: '2027-02-08', bit: '2027-07-10', ad: '2026-2027 Bahar' });
    assert.deepEqual(app.run(`donemTarihAraligi(new Date(2027, 7, 1))`), { bas: '2027-07-11', bit: '2027-09-13', ad: '2026-2027 Yaz' });
    // Raporda ve bölüm ortalamasında
    const r = app.run('kisitYogunlukRaporu()');
    const k = r.kisiler.find(x => x.ad === ad);
    assert.equal(k.ozelTarih.yuzde, o.yuzde);
    assert.equal(r.ozet.ortOzelTarihYuzde, Math.round(r.kisiler.reduce((t, x) => t + x.ozelTarih.yuzde, 0) / r.kisiler.length * 10) / 10);
    assert.equal(r.ozet.donem, '2026-2027 Güz');
});
