/**
 * 📆 Kısıt Takvimi: gün gün kısıtlar (isAvailable ile aynı kural), gün özeti, sınav saatinde kısıtlı / müsait.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

const NOW = new Date(2026, 11, 17, 10, 0);
const DOSYALAR = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'kisit_takvimi.js'];
const J = JSON.stringify;

function kur(mutate) {
    const app = createApp({ now: NOW, files: DOSYALAR });
    const fx = buildFixture();
    const ad = (i) => fx.staff[i].name;
    fx.constraints = {
        [ad(0)]: [{ day: 4, start: '13:00', end: '18:00', reason: 'Ders' }],                       // her Perşembe
        [ad(1)]: [{ date: '2026-12-10', start: '08:30', end: '17:30' }],                            // tek gün
        [ad(2)]: [{ startDate: '2026-12-09', endDate: '2026-12-11', allDay: true, reason: 'Konferans' }],
        [ad(3)]: [{ day: 4, start: '18:00', end: '21:00' }]                                         // akşam: sınava değmez
    };
    fx.kisitArsivi = { [ad(4)]: [{ date: '2026-12-10', allDay: true, arsivT: '2026-12-11T00:00:00Z' }] };
    fx.exams = [
        { id: 1, name: 'MATH 203', date: '2026-12-10', time: '13:30', duration: 110, location: 'Amfi II', proctorIds: [fx.staff[5].id, fx.staff[6].id] },
        { id: 2, name: 'MATH 101', date: '2026-12-10', time: '09:00', duration: 60, isDraft: true, proctorIds: [] },
        { id: 3, name: 'Başka gün', date: '2026-12-11', time: '10:00', duration: 90 }
    ];
    if (mutate) mutate(fx);
    app.setDB(fx);
    app.raw('window.DB = DB;');
    return { app, fx, ad };
}

test('Gün kısıtları: haftalık, tek tarih, tarih aralığı ve arşiv aynı kuralla eşleşir', () => {
    const { app, ad } = kur();
    const k = app.run(`KisitTakvimi.gunKisitlari('2026-12-10')`);
    const bul = (i) => k.find(x => x.ad === ad(i));
    assert.deepEqual(bul(0).parcalar.map(p => [p.bas, p.bit, p.tur, p.neden]), [[780, 1080, 'haftalik', 'Ders']]);
    assert.deepEqual(bul(1).parcalar.map(p => [p.bas, p.bit, p.tur]), [[510, 1050, 'tarih']]);
    assert.equal(bul(2).parcalar[0].tumGun, true);
    assert.equal(bul(4).parcalar[0].arsiv, true, 'zamanı geçip arşive taşınan özel tarih geçmiş günde görünür');
    assert.ok(bul(3), 'akşam kısıtı da listede (çizelgede görünür)');
    // Başka gün: Cuma 11.12 → yalnızca aralık
    assert.deepEqual(app.run(`KisitTakvimi.gunKisitlari('2026-12-11').map(x => x.ad)`), [ad(2)]);
    // Bir hafta sonra Perşembe: haftalıklar sürer, tarihliler yok
    assert.deepEqual(app.run(`KisitTakvimi.gunKisitlari('2026-12-17').map(x => x.ad)`).sort(), [ad(0), ad(3)].sort());
});

test('Gün özeti: mesai içinde kısıtlı sayısı, özel tarih girenler, sınavlar', () => {
    const { app, ad, fx } = kur();
    const o = app.run(`KisitTakvimi.gunOzeti('2026-12-10')`);
    assert.equal(o.mesaideKisitli, 4, 'akşam kısıtı (18–21) mesai sayılmaz');
    assert.equal(o.kisiSayisi, fx.staff.length);
    assert.deepEqual(o.ozelTarih.sort(), [ad(1), ad(2), ad(4)].sort());
    assert.deepEqual(o.sinavlar.map(s => [s.ad, s.bas, s.bit, s.taslak]), [['MATH 101', 540, 600, true], ['MATH 203', 810, 920, false]]);
});

test('Sınav saati: kısıtlı ve müsait olanlar isAvailable ile tutarlı; görevliler işaretli', () => {
    const { app, fx } = kur();
    const d = app.run(`(() => { const s = KisitTakvimi.gununSinavlari('2026-12-10')[1]; return KisitTakvimi.sinavDurumu('2026-12-10', s); })()`);
    const kisitli = d.kisitli.map(x => x.ad), musait = d.musait.map(x => x.ad);
    assert.equal(kisitli.length + musait.length, fx.staff.length);
    fx.staff.forEach(s => {
        const uygun = app.run(`isAvailable(${J(s.name)}, '2026-12-10', '13:30', 110)`);
        // arşivdeki kısıt isAvailable'da yok (zamanı geçmiş); takvim geçmişi gösterdiği için onu ayrıca say
        if (s.name === fx.staff[4].name) { assert.ok(kisitli.includes(s.name)); return; }
        assert.equal(musait.includes(s.name), uygun, s.name);
    });
    assert.ok(d.musait.find(x => x.ad === fx.staff[5].name).gorevli, 'görevli işaretli');
    assert.match(d.kisitli.find(x => x.ad === fx.staff[0].name).metin, /13:00–18:00 \(haftalık\)/);
});

test('Pencere: ay ve hafta görünümü, gün ayrıntısı, kişi filtresi; yönetici dışında açılmaz', () => {
    const { app, fx } = kur();
    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`openKisitTakvimi('2026-12-10');`);
    assert.equal(govde.innerHTML, '', 'yönetici değil: açılmaz');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi('2026-12-10');`);
    const html = () => govde.innerHTML;
    assert.match(html(), /Aralık 2026/);
    assert.match(html(), /👥 4\/\d+ kısıtlı/);
    assert.match(html(), /📝 2 sınav/);
    assert.match(html(), /10 Aralık 2026 Perşembe/, 'gün ayrıntısı');
    assert.match(html(), /O saatte kısıtlı/);
    app.raw(`KisitTakvimi.gorunum('hafta');`);
    assert.match(html(), /7 Aralık – 13 Aralık 2026/);
    assert.match(html(), /kt-blok/);
    app.raw(`KisitTakvimi.kisiSec(${J(fx.staff[0].name)});`);
    assert.equal((html().match(/class="kt-hafta-satir"/g) || []).length, 1, 'yalnızca seçili kişi');
    app.raw(`KisitTakvimi.git(1);`);
    assert.match(html(), /14 Aralık – 20 Aralık 2026/);
});

test('Bağlantılar: yönetici araçlarında Kısıtlar grubunda, betik ve önbellek', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /id="btn-nav-kisit-takvimi"[^>]*onclick="openKisitTakvimi\(\)"/);
    assert.match(html, /<script src="kisit_takvimi\.js\?v=/);
    assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\.\/kisit_takvimi\.js'/);
    assert.match(fs.readFileSync(path.join(ROOT, 'arayuz_duzen.js'), 'utf8'), /'btn-nav-kisit-takvimi'/);
});
