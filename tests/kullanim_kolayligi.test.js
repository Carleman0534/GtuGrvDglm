/**
 * Kullanım kolaylığı düzenlemeleri:
 *  2. Görev Pazarı bildirimleri ('pending' durumundaki pazar talepleri)
 *  5. "Puanım nasıl hesaplandı?" — puan dökümü, puanla birebir aynı toplam
 *  7. Süre teyidinde mobilde tek dokunuşla onay
 *  8. Kısıt Ayarlarım: hızlı seçimler, tam tarihle kayıt
 * Saat: 8 Kasım 2026 Pazar 12:00 (yerel) — fixture.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ------------------------------------------------------------------ 5. Puan dökümü
test('Puan dökümünün toplamı calculateScore ile birebir aynı (farklı saat ve günlerde)', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const durumlar = [
        ['2026-11-10', '09:00', 120],  // hafta içi, erken saat eki
        ['2026-11-10', '16:30', 120],  // 17:00'yi aşan
        ['2026-11-10', '19:45', 150],  // kademeli akşam
        ['2026-11-14', '10:00', 90],   // Cumartesi gündüz
        ['2026-11-15', '16:00', 180],  // Pazar, akşama taşan
        ['2026-11-11', '07:30', 60]    // 08:30 öncesi
    ];
    for (const [tarih, saat, sure] of durumlar) {
        const r = app.run(`(() => { const d = getSafeDate('${tarih}', '${saat}');
            return { dok: puanDokumu(d, ${sure}), puan: calculateScore(d, ${sure}) }; })()`);
        assert.equal(r.dok.toplam, r.puan, `${tarih} ${saat}`);
        assert.equal(r.dok.satirlar.reduce((a, s) => a + s.dk, 0), sure, 'dakikalar eksiksiz dağıtılır');
        const satirToplami = r.dok.satirlar.reduce((a, s) => a + s.puan, 0);
        assert.ok(Math.abs(satirToplami - r.puan) < 0.05, 'satırların toplamı puana eşit (yuvarlama hariç)');
    }
});

test('Puan dökümü: satırlar saat aralığı, katsayı ve nedeni doğru gösterir', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const dok = app.run(`puanDokumu(getSafeDate('2026-11-10', '16:30'), 120)`); // Salı
    assert.equal(dok.haftaSonu, false);
    assert.deepEqual(dok.satirlar.map(s => [s.bas, s.bit, s.dk, s.katsayi]), [
        ['16:30', '17:00', 30, 1], ['17:00', '18:00', 60, 1.5], ['18:00', '18:30', 30, 1.65]
    ]);
    assert.match(dok.satirlar[2].aciklama, /akşam 1\.5 \+ geç saat 0\.15/);
    assert.equal(dok.toplam, 30 + 90 + 49.5);
});

test('Gözetmenin dökümü Puan Karnesi\'ndeki puanla aynı (kendi süresi varsa ondan)', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.exams.push({ id: 9901, name: 'Deneme', date: '2026-11-06', time: '13:30', duration: 120, proctorIds: [1, 2], proctorId: 1 });
    app.setDB(fx);
    app.raw(`DB.exams.find(e => e.id === 9901).gozetmenSuresi_1 = { sure: 150, saat: '16:00', onaylayan: 'A' }; recalculateAllScores();`);
    for (const pid of [1, 2]) {
        const r = app.run(`(() => { const ex = DB.exams.find(e => e.id === 9901);
            return { dok: gozetmenPuanDokumu(ex, ${pid}), karne: getProctorExamScore(ex, ${pid}) }; })()`);
        assert.equal(r.dok.toplam, r.karne, `gözetmen ${pid}`);
    }
    const a = app.run('gozetmenPuanDokumu(DB.exams.find(e => e.id === 9901), 1)');
    assert.equal(a.saat, '16:00'); assert.equal(a.sure, 150); assert.equal(a.kendiKaydi, true);
    const b = app.run('gozetmenPuanDokumu(DB.exams.find(e => e.id === 9901), 2)');
    assert.equal(b.saat, '13:30'); assert.equal(b.sure, 120); assert.equal(b.kendiKaydi, false);
});

test('Puan Karnesi\'nde her sınav puanı dökümü açar', () => {
    const src = oku('raporlar.js');   // Puan Karnesi ve döküm app.js'ten taşındı
    assert.match(src, /class="puan-dokumu-btn" onclick="puanDokumuGoster\(/);
    assert.match(src, /window\.puanDokumuGoster = function \(examId\)[\s\S]*?gozetmenPuanDokumu\(ex, pid\)/);
});

// ------------------------------------------------------------------ 2. Görev Pazarı bildirimleri
test('Pazar bildirimi: yeni (pending) pazar talepleri görünür; takas, kendi, gizlenen ve başlamış olanlar görünmez', () => {
    const src = oku('app.js');
    const m = src.match(/function isOpenMarketRequestForMe\([\s\S]*?\n}\n/);
    assert.ok(m, 'isOpenMarketRequestForMe bulunamadı');
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.exams = [
        { id: 'e1', name: 'İleride', date: '2026-11-12', time: '10:00', duration: 90, proctorIds: [1] },
        { id: 'e2', name: 'Başladı', date: '2026-11-08', time: '11:00', duration: 90, proctorIds: [1] },
        { id: 'e3', name: 'Benim', date: '2026-11-12', time: '14:00', duration: 90, proctorIds: [5] }
    ];
    app.setDB(fx, { recalc: false });
    app.raw(`function isStaffProctorById(ex, id) { return (ex.proctorIds || []).map(String).includes(String(id)); }`);
    app.raw(m[0]);
    app.storage.local.setItem('dismissed_requests_5', JSON.stringify(['r6']));
    const goster = (r) => app.run(`isOpenMarketRequestForMe(${JSON.stringify(r)}, 5)`);
    assert.equal(goster({ id: 'r1', type: 'market', status: 'pending', receiverId: null, initiatorId: 1, examId: 'e1' }), true, 'yeni pazar talebi');
    assert.equal(goster({ id: 'r2', status: 'open', initiatorId: 1, examId: 'e1' }), true, 'eski biçim (open)');
    assert.equal(goster({ id: 'r3', type: 'direct_swap', status: 'pending', receiverId: 5, initiatorId: 1, examId: 'e1' }), false, 'takas değil');
    assert.equal(goster({ id: 'r4', type: 'market', status: 'pending', receiverId: null, initiatorId: 5, examId: 'e1' }), false, 'kendi talebi');
    assert.equal(goster({ id: 'r5', type: 'market', status: 'approved', receiverId: 3, initiatorId: 1, examId: 'e1' }), false, 'alınmış');
    assert.equal(goster({ id: 'r6', type: 'market', status: 'pending', receiverId: null, initiatorId: 1, examId: 'e1' }), false, 'gizlenmiş');
    assert.equal(goster({ id: 'r7', type: 'market', status: 'pending', receiverId: null, initiatorId: 1, examId: 'e2' }), false, 'sınav başladı');
    assert.equal(goster({ id: 'r8', type: 'market', status: 'pending', receiverId: null, initiatorId: 1, examId: 'e3' }), false, 'zaten gözetmeni');
    // Bildirim listesi bu kuralı kullanır (eski 'open' süzgeci kalmadı)
    const g = src.match(/function getNotifications\(\) \{[\s\S]*?\nfunction renderNotifications/)[0];
    assert.match(g, /filter\(r => isOpenMarketRequestForMe\(r, myStaffId\)\)/);
    assert.doesNotMatch(g, /r\.status === 'open' &&/);
});

// ------------------------------------------------------------------ 7. Mobilde tek dokunuşla onay
test('Süre teyidi: üç yerde de onay düğmesi mobilde tam genişlik ve büyük', () => {
    assert.match(oku('app.js'), /class="sure-onay-eylem"[\s\S]{0,200}class="btn-primary sure-onay-btn"/, 'profil kartı');
    assert.match(oku('notification_engine.js'), /class="sure-onay-eylem"[\s\S]{0,120}class="btn-primary sure-onay-btn"/, 'giriş penceresi');
    assert.match(oku('takas_onay.js'), /class="to-eylem sure-onay-eylem"[\s\S]{0,120}sure-onay-btn/, 'yapmanız gerekenler');
    const css = oku('mobil.css');
    const bolum = css.slice(css.indexOf('10. ⏱️ SÜRE TEYİDİ'));
    assert.match(bolum, /grid-template-columns: 1fr !important/);
    assert.match(bolum, /\.pending-duration-card \.sure-onay-btn[\s\S]*?min-height: 52px !important/);
});

// ------------------------------------------------------------------ 8. Kısıt hızlı seçimleri
test('Kısıt hızlı seçimleri doğru tarih ve saatleri verir', () => {
    const app = createApp({ now: NOW }); // 8 Kasım 2026 Pazar
    const s = (kod, t) => app.run(`kisitHizliSecim('${kod}'${t ? `, new Date(${t.getTime()})` : ''})`);
    assert.deepEqual(s('bugun'), { tip: 'date', tarih: '2026-11-08' });
    assert.deepEqual(s('yarin'), { tip: 'date', tarih: '2026-11-09' });
    assert.deepEqual(s('buHafta'), { tip: 'date', tarih: '2026-11-08' }, 'Pazar: bu hafta yalnızca bugün');
    assert.deepEqual(s('gelecekHafta'), { tip: 'daterange', bas: '2026-11-09', bit: '2026-11-15' });
    const carsamba = new Date(2026, 10, 11, 9, 0);
    assert.deepEqual(s('buHafta', carsamba), { tip: 'daterange', bas: '2026-11-11', bit: '2026-11-15' });
    assert.deepEqual(s('gelecekHafta', carsamba), { tip: 'daterange', bas: '2026-11-16', bit: '2026-11-22' });
    const yilSonu = new Date(2026, 11, 31, 9, 0); // Perşembe
    assert.deepEqual(s('yarin', yilSonu), { tip: 'date', tarih: '2027-01-01' });
    assert.deepEqual(s('tumGun'), { saatBas: '00:00', saatBit: '23:59' });
    assert.deepEqual(s('ogleden'), { saatBas: '13:00', saatBit: '17:30' });
    assert.equal(s('yok'), null);
    const html = oku('index.html');
    for (const kod of ['bugun', 'yarin', 'buHafta', 'gelecekHafta', 'tumGun', 'sabah', 'ogleden', 'aksam']) {
        assert.match(html, new RegExp(`applyConstraintQuickPick\\('${kod}', this\\)`), kod);
    }
});

test('Belirli gün kısıtı tam tarihle kaydedilir; eski yılsız kayıt yıl başında anında silinmez', () => {
    const src = oku('app.js');
    const h = src.match(/function handleProfileConstraintAdd\(\) \{[\s\S]*?\n}\n/)[0];
    assert.match(h, /newConstraint\.date = dateVal;/);
    assert.doesNotMatch(h, /parts\[1\]\}-\$\{parts\[2\]/, 'yılsız AA-GG kaydı kalmadı');

    const aralik = new Date(2026, 11, 20, 10, 0); // 20 Aralık 2026
    const app = createApp({ now: aralik });
    const gecti = (c) => app.run(`kisitSuresiGectiMi(${JSON.stringify(c)}, new Date())`);
    assert.equal(gecti({ date: '01-05', allDay: true }), false, 'Aralık\'ta girilen "05.01" gelecek Ocak sayılır');
    assert.equal(gecti({ date: '12-19', allDay: true }), true, 'dün geçti');
    assert.equal(gecti({ date: '2027-01-05', allDay: true }), false, 'tam tarih');
    // Tam tarihli özel gün kısıtı çakışma kontrolünde yine çalışır
    const app2 = createApp({ now: NOW });
    const fx = buildFixture();
    fx.constraints = { [fx.staff[0].name]: [{ date: '2026-11-12', start: '09:00', end: '12:00' }] };
    app2.setDB(fx);
    assert.equal(app2.run(`isAvailable('${fx.staff[0].name}', '2026-11-12', '10:00', 60)`), false);
    assert.equal(app2.run(`isAvailable('${fx.staff[0].name}', '2026-11-13', '10:00', 60)`), true);
});
