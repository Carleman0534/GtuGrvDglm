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
const DOSYALAR = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'kisit_neden.js', 'kisit_takvimi.js'];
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

// ---------------------------------------------------------------- Riskler / müsaitlik
function riskKur() {
    return kur(fx => {
        const id = (i) => fx.staff[i].id;
        fx.constraints[fx.staff[6].name] = [{ date: '2026-12-24', start: '13:00', end: '16:00', neden: 'rapor' }];   // atandıktan sonra girilmiş
        fx.exams.push(
            { id: 10, name: 'MATH 301', date: '2026-12-24', time: '14:00', duration: 90, proctorIds: [id(5), id(6)] },
            { id: 11, name: 'MATH 101', date: '2026-12-24', time: '09:00', duration: 60, proctorIds: [id(7)] },
            { id: 12, name: 'Taslak', date: '2026-12-24', time: '09:00', duration: 60, isDraft: true, proctorIds: [] }
        );
    });
}

test('Bu saatte sınav olsa: müsait / kısıtlı / başka görevde (isAvailable ve 15 dk ara payıyla)', () => {
    const { app, fx, ad } = riskKur();
    const d = app.run(`KisitTakvimi.saatDurumu('2026-12-24', '13:30', 120)`);
    const adlar = (l) => l.map(x => x.ad);
    assert.ok(adlar(d.kisitli).includes(ad(0)), 'Perşembe 13–18 haftalık');
    assert.ok(adlar(d.kisitli).includes(ad(6)), 'özel tarih');
    assert.ok(!adlar(d.kisitli).includes(ad(3)), 'akşam kısıtı değmez');
    assert.deepEqual(d.mesgul.map(x => [x.ad, x.sinav]), [[ad(5), 'MATH 301 14:00']], 'aynı saatte başka görev');
    const havuz = app.run('getActiveProctorStaff(DB.staff).map(s => s.name)');
    assert.equal(d.musait.length + d.kisitli.length + d.mesgul.length, havuz.length, 'yalnızca aktif gözetmenler');
    fx.staff.filter(s => havuz.includes(s.name)).forEach(s => {
        if (adlar(d.mesgul).includes(s.name)) return;
        assert.equal(adlar(d.musait).includes(s.name), app.run(`isAvailable(${J(s.name)}, '2026-12-24', '13:30', 120)`), s.name);
    });
    assert.match(d.kisitli.find(x => x.ad === ad(6)).metin, /13:00–16:00 \(özel tarih\) 🩺 Hastalık/);
    // 10:00 başlayan 60 dk: 09:00–10:00 sınavının görevlisi 15 dk ara payı yüzünden meşgul
    assert.ok(app.run(`KisitTakvimi.saatDurumu('2026-12-24', '10:00', 60)`).mesgul.some(x => x.ad === ad(7)));
    assert.ok(!app.run(`KisitTakvimi.saatDurumu('2026-12-24', '10:30', 60)`).mesgul.some(x => x.ad === ad(7)));
    const saatler = app.run(`KisitTakvimi.gunSaatleri('2026-12-24', 120)`);
    assert.equal(saatler.length, 18);
    assert.equal(saatler.find(x => x.saat === '13:30').musait, d.musait.length);
});

test('Sınav riski: görevli sonradan kısıtlıysa ⛔; yaklaşan riskler önce; taslak sayılmaz; ay ve gün görünümünde işaret', () => {
    const { app, ad } = riskKur();
    const r = app.run(`KisitTakvimi.sinavRiski(DB.exams.find(e => e.id === 10))`);
    assert.equal(r.seviye, 'cakisma');
    assert.equal(r.gereken, 2);
    assert.deepEqual(r.gorevliKisitli.map(x => x.ad), [ad(6)]);
    const y = app.run('KisitTakvimi.yaklasanRiskler()');
    assert.deepEqual(y.map(x => x.id), [10, 11], 'geçmiş ve taslak sınav yok; riskli önce');
    assert.equal(y[1].seviye, 'iyi');
    assert.ok(y[1].yedek >= 2);
    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi('2026-12-24');`);
    assert.match(govde.innerHTML, /⚠️ 1<\/b>/, 'ay hücresinde riskli sınav sayısı');
    assert.match(govde.innerHTML, /⛔ Görevli artık kısıtlı/, 'gün ayrıntısında rozet');
    app.raw(`KisitTakvimi.riskSinav('2026-12-24', '13:30', 120);`);
    assert.match(govde.innerHTML, /Bu saatte sınav olsa kim müsait/);
    assert.match(govde.innerHTML, /1 riskli \/ 2 sınav/);
    assert.match(govde.innerHTML, /MATH 301/);
    assert.doesNotMatch(govde.innerHTML, /<td>MATH 101/, 'riskli olmayan varsayılan olarak gizli');
    app.raw(`KisitTakvimi.riskTum(true);`);
    assert.match(govde.innerHTML, /<td>MATH 101/);
    app.raw(`KisitTakvimi.riskAyar('saat', '10:30'); KisitTakvimi.riskAyar('sure', '60');`);
    assert.equal(app.run('KisitTakvimi._durum.risk.saat'), '10:30');
    assert.equal(app.run('KisitTakvimi._durum.risk.sure'), 60);
});

// ---------------------------------------------------------------- Kısıt yüzünden kayan görevler
test('Kayan görevler: atama gerekçesinde atanandan önde olup kısıtlı olanlar; kişi istatistiğine yansır', () => {
    const { app, ad, fx } = kur(fx => {
        const id = (i) => fx.staff[i].id;
        fx.exams[0].score = 12.5;
        fx.exams[0].atamaGerekce = {
            [id(5)]: { y: 'otomatik', sk: 100, l: [[id(0), 'k', 90, 80, 'Per (her hafta) 13:00–18:00'], [id(1), 'k', 120, 110, '10.12 08:30–17:30'], [id(2), 'u', 95, 90], [id(6), 'b', 99, 90]] },
            [id(6)]: { y: 'otomatik', sk: 105, l: [[id(0), 'k', 90, 80, 'Per (her hafta) 13:00–18:00'], [id(3), 'k', 101, 95]] },
            '999': null
        };
    });
    const k = app.run('KisitTakvimi.kayanGorevler()');
    assert.equal(k.length, 1);
    assert.deepEqual(k[0].atlananlar.map(a => a.ad), [ad(0), ad(3)], 'aynı sınavda bir kez; sıralamada geride olan (120) sayılmaz');
    assert.deepEqual(k[0].alanlar.sort(), [ad(5), ad(6)].sort());
    assert.equal(k[0].atlananlar[0].metin, 'Per (her hafta) 13:00–18:00');
    const st = app.run('KisitTakvimi.kisiIstatistikleri()');
    const b = (i) => st.find(x => x.ad === ad(i));
    assert.deepEqual([b(0).kayanGorev, b(0).kayanPuan, b(0).devralinan], [1, app.run('Number(DB.exams[0].score)'), 0]);
    assert.deepEqual([b(5).kayanGorev, b(5).devralinan], [0, 1]);
    assert.equal(b(1).kayanGorev, 0);
    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi(); KisitTakvimi.gorunum('gecmis');`);
    assert.match(govde.innerHTML, /🔀 Kısıt yüzünden kaçan görevler \(1 sınav\)/);
    assert.match(govde.innerHTML, /Kısıtı yüzünden kaçan görev/);
    app.raw(`KisitTakvimi.kisiSec(${J(fx.staff[8].name)});`);
    assert.match(govde.innerHTML, /kaçan görevler \(0 sınav\)/, 'kişiye göre süzülür');
});

// ---------------------------------------------------------------- Neden kategorileri
test('Neden kategorileri: formdan kısıta yazılır, haftalık ızgarada korunur, dağılım ve geçmişte görünür', () => {
    const { app, fx, ad } = kur(fx => {
        fx.constraints[fx.staff[0].name][0].neden = 'ders';
        fx.constraints[fx.staff[1].name][0].neden = 'rapor';
    });
    assert.equal(app.run(`KisitNeden.etiket('rapor')`), '🩺 Hastalık / rapor');
    assert.equal(app.run(`KisitNeden.etiket('yok')`), '');
    const sec = app.addElement('profile-constraint-neden');
    sec.value = 'izin';
    assert.deepEqual(app.run(`KisitNeden.uygula({ date: '2026-12-30' }, 'profile-constraint-neden')`), { date: '2026-12-30', neden: 'izin' });
    sec.value = 'uydurma';
    assert.deepEqual(app.run(`KisitNeden.uygula({ date: '2026-12-30' }, 'profile-constraint-neden')`), { date: '2026-12-30' }, 'geçersiz seçim yazılmaz');
    const vcg = app.addElement('vcg-neden');
    vcg.value = 'egitim';
    const h = app.run(`KisitNeden.haftalikUygula([{ day: 1, start: '09:00', end: '11:00', neden: 'ders' }], [{ day: 1, start: '09:00', end: '11:00' }, { day: 2, start: '09:00', end: '10:00' }], 'vcg-neden')`);
    assert.deepEqual(h.map(c => c.neden), ['ders', 'egitim'], 'eski korunur, yeniye seçim');
    const dag = app.run(`KisitNeden.dagilim(DB.constraints)`);
    assert.deepEqual(dag.map(x => [x.k, x.adet]), [['ders', 1], ['rapor', 1], ['', 2]].sort((a, b) => (a[0] === '') - (b[0] === '')));
    assert.equal(dag[dag.length - 1].ad, 'Belirtilmemiş');
    // Takvim ve geçmiş kaydı
    assert.equal(app.run(`KisitTakvimi.gunKisitlari('2026-12-10').find(x => x.ad === ${J(ad(1))}).parcalar[0].neden`), '🩺 Hastalık / rapor');
    assert.equal(app.run(`KisitTakvimi.gunKisitlari('2026-12-10').find(x => x.ad === ${J(ad(2))}).parcalar[0].neden`), 'Konferans', 'eski serbest metin de gösterilir');
    const k = app.run(`kisitDegisikligiKaydet(${J(ad(0))}, [], [{ date: '2026-12-31', allDay: true, neden: 'izin' }], 'test')`);
    assert.equal(k.eklenen[0].neden, 'izin');
});

test('Neden seçimi bağlantıları: dört form, kaydetme yolları, betik ve önbellek', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ['profile-constraint-neden', 'vcg-neden', 'constraint-neden', 'admin-constraint-neden'].forEach(id =>
        assert.match(html, new RegExp(`<select id="${id}" class="kisit-neden-sec"`), id));
    assert.ok(html.indexOf('kisit_neden.js') < html.indexOf('kisit_takvimi.js'));
    const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    ['constraint-neden', 'admin-constraint-neden', 'profile-constraint-neden'].forEach(id => assert.match(app, new RegExp(`KisitNeden\\.uygula\\(newConstraint, '${id}'\\)`), id));
    assert.match(app, /KisitNeden\.haftalikUygula\(oldConstraints, haftalik, 'vcg-neden'\)/);
    assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\.\/kisit_neden\.js'/);
});

test('Planlama haritası: girilmemiş sınav için gün × saat müsait sayısı, gereken gözetmene göre risk, en iyi zamanlar', () => {
    const { app } = riskKur();
    assert.deepEqual(app.run(`[1, 2, 3, 4].map(m => KisitTakvimi.riskSeviyesi(m, 2))`), ['yetersiz', 'yedeksiz', 'dar', 'iyi']);
    const h = app.run(`KisitTakvimi.planHaritasi(null, { bas: '2026-12-21', gun: 7, sure: 120, gereken: 2 })`);
    assert.deepEqual(h.gunler.map(g => g.tarih), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'], 'hafta sonu yok');
    assert.equal(h.saatler.length, 18);
    const hucre = (t, sa) => h.gunler.find(g => g.tarih === t).hucreler.find(x => x.saat === sa);
    const tek = app.run(`KisitTakvimi.saatDurumu('2026-12-24', '13:30', 120)`);
    assert.equal(hucre('2026-12-24', '13:30').musait, tek.musait.length, 'tek saat sorgusuyla aynı');
    assert.equal(hucre('2026-12-24', '13:30').seviye, app.run(`KisitTakvimi.riskSeviyesi(${tek.musait.length}, 2)`));
    assert.ok(hucre('2026-12-24', '13:30').musait < hucre('2026-12-23', '13:30').musait, 'kısıtlı/görevli Perşembe daha az');
    assert.equal(h.enIyi.length, 8);
    assert.ok(h.enIyi.every((x, i, l) => i === 0 || l[i - 1].musait >= x.musait), 'en çok müsait önce');
    const hs = app.run(`KisitTakvimi.planHaritasi(null, { bas: '2026-12-21', gun: 7, haftaSonu: true })`);
    assert.equal(hs.gunler.length, 7);

    app.addElement('modal-kisit-takvimi');
    const govde = app.addElement('kt-govde');
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); openKisitTakvimi(); KisitTakvimi.gorunum('risk'); KisitTakvimi.planAyar('bas', '2026-12-21'); KisitTakvimi.planAyar('gun', '7'); KisitTakvimi.riskAyar('gereken', '3');`);
    assert.match(govde.innerHTML, /🗺️ Yeni sınav nereye konursa\? \(120 dk, 3 gözetmen\)/);
    assert.match(govde.innerHTML, /Per 24\.12/);
    assert.equal((govde.innerHTML.match(/class="kt-plan-h /g) || []).length, 5 * 18);
    assert.match(govde.innerHTML, /🏆 En çok gözetmenin müsait olduğu zamanlar/);
    app.raw(`KisitTakvimi.riskSinav('2026-12-23', '11:00');`);
    assert.equal(app.run('KisitTakvimi._durum.risk.tarih'), '2026-12-23');
    assert.match(govde.innerHTML, /kt-plan-h [^"]* secili/, 'seçili hücre işaretli');
});

test('Haftalık neden kuralları: zorunlu seçim, PS 6 / lisansüstü 12 / danışman 10 saat, istisnalar, gizli sınır', () => {
    const src = fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8');
    const w = {};
    new Function('window', src)(w);
    const N = w.KisitNeden;
    const b = (day, start, end, neden) => ({ day, start, end, neden });
    assert.equal(N.denetle('Ali', [b(1, '09:00', '11:00')], []).eksik, true, 'nedensiz yeni kısıt');
    assert.equal(N.denetle('Ali', [b(1, '09:00', '11:00', 'ders')], []).eksik, true, 'genel "Ders" haftalıkta seçilemez');
    assert.equal(N.denetle('Ali', [b(1, '09:00', '11:00')], [b(1, '09:00', '11:00')]).eksik, false, 'eski nedensiz kayıt kalır');
    assert.equal(N.denetle('Ali', [b(1, '09:00', '15:00', 'ps')], []).asimlar.length, 0);
    assert.equal(N.denetle('Ali', [b(1, '09:00', '15:00', 'ps'), b(2, '09:00', '10:00', 'ps')], []).asimlar[0].k, 'ps');
    const lu = [b(1, '09:00', '17:00', 'lisansustu'), b(2, '09:00', '14:00', 'lisansustu')];
    assert.equal(N.denetle('Arş. Gör. Ali', lu, []).asimlar.length, 1);
    assert.equal(N.denetle('Arş. Gör. Serdal ÇÖMLEKCİ', lu, []).asimlar.length, 0);
    assert.equal(N.denetle('Arş. Gör. Aysel ŞAHİN', lu, []).asimlar.length, 0);
    const da = [b(1, '09:00', '17:00', 'danisman'), b(2, '09:00', '12:00', 'danisman')];
    assert.equal(N.denetle('Ali', da, []).asimlar[0].k, 'danisman');
    assert.doesNotMatch(N.kisiUyarisi('Ali', da, []), /\d|Serdal|Aysel/, 'iletide sayı / istisna yok');
    // Bitişik yeni blok eski nedeni ezmez
    const r = N.haftalikUygula([b(1, '09:00', '11:00', 'ps')], [{ day: 1, start: '09:00', end: '13:00', neden: undefined }].map(x => ({ day: x.day, start: x.start, end: x.end })), 'yok');
    assert.deepEqual(r.map(x => [x.start, x.end, x.neden || '']), [['09:00', '11:00', 'ps'], ['11:00', '13:00', '']]);
});

test('"Özel" nedeni: haftalık en fazla 4 saat, herkes için', () => {
    const w = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w);
    const N = w.KisitNeden;
    const b = (day, start, end) => ({ day, start, end, neden: 'ozel' });
    assert.equal(N.haftalikNedenMi('ozel'), true);
    assert.equal(N.denetle('Ali', [b(1, '09:00', '13:00')], []).asimlar.length, 0);
    assert.equal(N.denetle('Arş. Gör. Ömer DEMİR', [b(1, '09:00', '13:00'), b(2, '09:00', '10:00')], []).asimlar[0].k, 'ozel');
});

test('"Diğer" haftalık kısıtta seçilemez; eski "Diğer" kaydı kalır, tarihli kısıtta seçilebilir', () => {
    const w = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w);
    const N = w.KisitNeden;
    const eski = [{ day: 1, start: '09:00', end: '10:00', neden: 'diger' }];
    assert.equal(N.haftalikNedenMi('diger'), false);
    assert.equal(N.denetle('Ali', [{ day: 2, start: '09:00', end: '10:00', neden: 'diger' }], []).eksik, true);
    assert.equal(N.denetle('Ali', eski, eski).eksik, false);
    assert.equal(N.denetle('Ali', [{ date: '2027-03-01', neden: 'diger' }], []).eksik, false);
    assert.equal(N.etiket('diger'), '✏️ Diğer');
});

test('"Mesai dışı" nedeni: gerçekten mesai dışıysa kotasız, mesaiye taşarsa kaydedilmez', () => {
    const w = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w);
    const N = w.KisitNeden;
    const b = (day, start, end) => ({ day, start, end, neden: 'mesaidisi' });
    const disi = [...[1, 2, 3, 4, 5].flatMap(g => [b(g, '07:00', '09:00'), b(g, '17:00', '23:59')]), b(6, '09:00', '17:00'), b(0, '09:00', '17:00')];
    assert.equal(N.kisiUyarisi('Ali', disi, []), '');
    assert.match(N.kisiUyarisi('Ali', [b(1, '16:30', '18:00')], []), /mesaiye denk geliyor/);
    assert.equal(N.denetle('Ali', [b(1, '08:00', '09:30')], []).mesaide, true);
    assert.equal(N.denetle('Ali', [{ day: 1, allDay: true, neden: 'mesaidisi' }], []).mesaide, true);
    // Genel haftalık kota: 17:00'de başlayan kısıt 15:30 sınavına denk geldiği için sayılıyordu
    const { app } = kur();
    assert.equal(app.run(`mesaiEtkinDegerlendirme(${J(disi)}, [930]).etkinDk`), 0);
    assert.equal(app.run(`mesaiEtkinDegerlendirme(${J([{ day: 1, start: '15:00', end: '17:00', neden: 'ps' }, b(1, '17:00', '20:00')])}, []).etkinDk`), 120, 'mesai içi kısıt sayılmaya devam eder');
    assert.equal(app.run(`mesaiEtkinDegerlendirme(${J([b(1, '16:00', '19:00')])}, []).etkinDk`), 60, 'mesaiye taşan kısım yine sayılır');
});

test('Haftalıkta yalnızca PS, lisansüstü, danışman, Özel ve Mesai dışı seçilebilir', () => {
    const w = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w);
    const N = w.KisitNeden;
    assert.deepEqual(N.KATEGORILER.filter(x => N.haftalikNedenMi(x.k)).map(x => x.k).sort(), ['danisman', 'lisansustu', 'mesaidisi', 'ozel', 'ps']);
    ['izin', 'rapor', 'konferans', 'gorev'].forEach(k => assert.equal(N.denetle('Ali', [{ day: 1, start: '09:00', end: '10:00', neden: k }], []).eksik, true, k));
});

test('Saat sınırları yalnızca 09:00–17:00 arasını sayar; dışı serbest', () => {
    const w = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'kisit_neden.js'), 'utf8'))(w);
    const N = w.KisitNeden;
    const b = (day, start, end, neden) => ({ day, start, end, neden });
    const aksam = [1, 2, 3, 4, 5].map(g => b(g, '17:00', '23:00', 'ozel'));
    assert.equal(N.haftalikDakika(aksam, 'ozel'), 0);
    assert.equal(N.denetle('Ali', aksam, []).asimlar.length, 0);
    assert.equal(N.haftalikDakika([b(1, '07:00', '10:00', 'ps'), b(2, '16:00', '20:00', 'ps')], 'ps'), 120);
    assert.equal(N.haftalikDakika([{ day: 1, allDay: true, neden: 'ps' }], 'ps'), 480);
    assert.equal(N.denetle('Ali', [...aksam, b(1, '09:00', '14:00', 'ozel')], []).asimlar[0].k, 'ozel');
    const hs = [0, 6].map(g => b(g, '09:00', '17:00', 'ozel'));
    assert.equal(N.haftalikDakika(hs, 'ozel'), 0, 'hafta sonu sınıra sayılmaz');
    assert.equal(N.denetle('Ali', hs, []).asimlar.length, 0);
    assert.equal(N.denetle('Ali', [b(1, '18:00', '20:00')], []).eksik, true, 'neden akşam da zorunlu');
});