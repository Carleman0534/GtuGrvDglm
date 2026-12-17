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

test('Kalıcılık: arşiv yıl sınırıyla budanmaz; geçmiş kayıt sınırı yok ve neden saklanır', () => {
    const { app, fx, ad } = kur(fx => {
        fx.kisitArsivi = { [fx.staff[0].name]: [{ date: '2023-03-01', allDay: true, reason: 'Eski izin' }] };
        fx.constraints[fx.staff[0].name].push({ date: '2026-12-01', allDay: true, reason: 'Rapor' });
    });
    app.raw('zamaniGecmisKisitlariSil(new Date(2026, 11, 17, 10, 0));');
    const arsiv = app.run(`DB.kisitArsivi[${J(ad(0))}]`);
    assert.ok(arsiv.some(c => c.date === '2023-03-01'), '3 yıl önceki arşiv kaydı silinmez');
    assert.ok(arsiv.some(c => c.date === '2026-12-01' && c.reason === 'Rapor'), 'zamanı geçen arşive taşınır');
    assert.equal(app.run('KISIT_GECMIS_SINIRI'), null);
    app.raw(`DB.kisitGecmisi = []; for (let i = 0; i < 3005; i++) DB.kisitGecmisi.push({ t: '2026-01-01T00:00:00Z', ad: 'x', islem: 'eski', eklenen: [], cikarilan: [] });`);
    const k = app.run(`kisitDegisikligiKaydet(${J(ad(0))}, [], [{ date: '2026-12-24', allDay: true, reason: 'Yıllık izin' }], 'Kısıt Ayarlarım: özel tarih ekleme')`);
    assert.equal(app.run('DB.kisitGecmisi.length'), 3006, '3000 sınırında kesilmez');
    assert.deepEqual(k.eklenen, [{ date: '2026-12-24', allDay: true, reason: 'Yıllık izin' }], 'neden saklanır');
});

test('Personel silinince kısıtları geçmişe yazılır; arşivi korunur', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    const i = src.indexOf('// Personelin kisitlarini temizle');
    assert.ok(i > 0);
    const blok = src.slice(i, i + 600);
    assert.ok(blok.indexOf("kisitDegisikligiKaydet(staff.name, DB.constraints[staff.name], [], 'Personel silindi'") < blok.indexOf('delete DB.constraints[staff.name]'));
    assert.doesNotMatch(blok, /kisitArsivi/, 'arşive dokunulmaz');
});

test('Geçmiş sekmesi: özel tarihler (etkin + arşiv) ve değişiklik kaydı, kişiye göre süzülür', () => {
    const { app, fx, ad } = kur(fx => {
        fx.kisitGecmisi = [
            { t: '2026-12-01T09:00:00Z', ad: fx.staff[1].name, islem: 'Kısıt Ayarlarım: özel tarih ekleme', kim: fx.staff[1].name, eklenen: [{ date: '2026-12-10', start: '08:30', end: '17:30', reason: 'Doktor' }], cikarilan: [] },
            { t: '2026-12-14T09:00:00Z', ad: fx.staff[0].name, islem: 'Yönetici: kısıt silme', kim: 'Yönetici', eklenen: [], cikarilan: [{ day: 4, start: '13:30', end: '20:30' }] }
        ];
    });
    const oz = app.run('KisitTakvimi.ozelTarihKayitlari()');
    assert.ok(oz.some(x => x.ad === ad(4) && x.bas === '2026-12-10' && x.durum === 'geçmiş'), 'arşivdeki');
    assert.ok(oz.some(x => x.ad === ad(2) && x.bas === '2026-12-09' && x.bit === '2026-12-11' && x.neden === 'Konferans'));
    assert.ok(oz.every(x => x.bas), 'haftalıklar yok');
    assert.deepEqual(app.run(`KisitTakvimi.ozelTarihKayitlari(null, ${J(ad(1))}).map(x => x.ad)`), [ad(1)]);
    const kayit = app.run('KisitTakvimi.degisiklikKaydi()');
    assert.equal(kayit[0].ad, ad(0), 'en yeni önce');
    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi(); KisitTakvimi.gorunum('gecmis');`);
    assert.match(govde.innerHTML, /📅 Özel tarih kısıtları/);
    assert.match(govde.innerHTML, /＋ 10\.12\.2026 08:30–17:30 · Doktor/);
    assert.match(govde.innerHTML, /− Her Perşembe 13:30–20:30/);
    assert.match(govde.innerHTML, /\(Yönetici\)/);
    app.raw(`KisitTakvimi.kisiSec(${J(ad(1))});`);
    assert.match(govde.innerHTML, /kısıt geçmişi/);
    assert.doesNotMatch(govde.innerHTML, /Her Perşembe 13:30–20:30/, 'başka kişinin kaydı süzülür');
});

test('Kişi bazında istatistik: haftalık saat, özel tarih sayısı / günü, kaç kez girdi; sıralama ve vurgu', () => {
    const { app, fx, ad } = kur(fx => {
        fx.kisitGecmisi = [
            { t: '2026-12-02T09:00:00Z', ad: fx.staff[1].name, islem: 'ekleme', kim: fx.staff[1].name, eklenen: [{ date: '2026-12-10' }, { date: '2026-12-11' }], cikarilan: [] },
            { t: '2026-12-05T09:00:00Z', ad: fx.staff[1].name, islem: 'ekleme', kim: fx.staff[1].name, eklenen: [{ date: '2026-12-15' }], cikarilan: [] },
            { t: '2026-12-06T09:00:00Z', ad: fx.staff[1].name, islem: 'silme', kim: fx.staff[1].name, eklenen: [], cikarilan: [{ date: '2026-12-15' }] },
            { t: '2026-12-07T09:00:00Z', ad: fx.staff[0].name, islem: 'ekleme', kim: 'Yönetici', eklenen: [{ day: 4, start: '13:00', end: '18:00' }], cikarilan: [] }
        ];
    });
    const l = app.run('KisitTakvimi.kisiIstatistikleri()');
    const b = (i) => l.find(x => x.ad === ad(i));
    assert.equal(l.length, fx.staff.length);
    assert.equal(b(0).haftalikSaat, 4, 'Perşembe 13–18 → mesai içinde 4 saat');
    assert.equal(b(0).haftalikAdet, 1);
    assert.equal(b(3).haftalikSaat, 0, 'akşam kısıtı mesaiye değmez');
    assert.equal(b(2).ozelAdet, 1);
    assert.equal(b(2).ozelGun, 3, '9–11 Aralık: 3 hafta içi gün');
    assert.equal(b(4).ozelGun, 1, 'arşivdeki de sayılır');
    assert.deepEqual([b(1).girisSayisi, b(1).eklenen, b(1).cikarilan], [2, 3, 1]);
    assert.deepEqual([b(0).girisSayisi, b(0).eklenen], [1, 1]);
    assert.equal(b(5).girisSayisi, 0);

    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi(); KisitTakvimi.gorunum('gecmis');`);
    const h = () => govde.innerHTML;
    assert.match(h(), /📊 Kişi bazında kısıtlar/);
    const ilkSatir = () => (h().match(/<tbody>\s*<tr[^>]*><td><button[^>]*>([^<]+)</) || [])[1];
    assert.equal(ilkSatir(), ad(0), 'varsayılan: haftalık saate göre en çok olan üstte');
    app.raw(`KisitTakvimi.sirala('girisSayisi');`);
    assert.equal(ilkSatir(), ad(1), 'kaç kez girdi sütununa göre');
    assert.match(h(), /Kaç kez kısıt girdi ▼/);
    assert.match(h(), /kt-en-cok">2</, 'en yüksek değer vurgulanır');
    app.raw(`KisitTakvimi.sirala('girisSayisi');`);
    assert.match(h(), /Kaç kez kısıt girdi ▲/, 'ikinci tık ters çevirir');
});
