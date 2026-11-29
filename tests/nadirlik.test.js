/**
 * Az müsaitlik (nadirlik) önceliği: zamanının çoğu kısıtlı olan kişi, uygun olduğu nadir görevi alır.
 * Öncelik = görevin puanı × kısıtlı zaman oranı (logic.js nadirlikPayi / atamaSiraDegeri).
 * Saat: 8 Kasım 2026 Pazar 12:00 (yerel) — fixture.js; 13 Kasım 2026 Cuma.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const FILES = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'atama_gerekce.js'];
const CUMA = '2026-11-13';
const YALNIZ_CUMA = [0, 1, 2, 3, 4, 6].map(day => ({ day, start: '00:00', end: '23:59' }));

/** Gözetmenlik alanlar (canlı veri gibi), A = yalnızca Cuma müsait. A'nın puanı en düşükten "fark" kadar yüksek. */
function senaryo(fark) {
    const app = createApp({ now: NOW, files: FILES });
    const fx = buildFixture();
    fx.staff = fx.staff.filter(s => /Arş\. Gör\./.test(s.name));
    // Atanacak görev takvimde (gözetmensiz) — toplu atamadaki gibi; müsaitlik ölçümü atamadan önce ve sonra aynı
    fx.exams.push({ id: 'N1', name: 'CUMA SINAVI', type: 'Final', date: CUMA, time: '10:00', duration: 90, location: 'D1', proctorIds: [], proctorId: null });
    app.setDB(fx);
    app.raw('recalculateAllScores();');
    // En düşük dönem sonu beklenen puanlı kişi (B) ve A = başka biri; A'nın taban puanını B + fark olacak şekilde ayarla
    const sira = app.run(`(() => { const f = getFutureBalanceMap(); return getActiveProctorStaff(DB.staff)
        .map(s => ({ id: s.id, ad: s.name, d: projectedTermScore(s, f), t: s.totalScore, b: s.baseScore })).sort((a, b) => a.d - b.d); })()`);
    const B = sira[0], A = sira[sira.length - 1];
    fx.constraints[A.ad] = YALNIZ_CUMA;
    app.setDB(fx);
    app.raw('recalculateAllScores();');
    const f = app.run('getFutureBalanceMap()');
    const dA = app.run(`projectedTermScore(DB.staff.find(s => s.id === ${A.id}), getFutureBalanceMap())`);
    const dB = app.run(`projectedTermScore(DB.staff.find(s => s.id === ${B.id}), getFutureBalanceMap())`);
    // A'nın dönem sonu beklenen puanını B'den tam "fark" kadar yüksek yap
    app.raw(`DB.staff.find(s => s.id === ${A.id}).baseScore += ${dB + fark - dA}; recalculateAllScores();`);
    return { app, A: A.id, B: B.id, oranA: f[String(A.id)].oran };
}

test('nadirlikPayi: görev puanı × kısıtlı oran; tam müsaitse 0', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const pay = (oran, puan) => app.run(`nadirlikPayi({ id: 1 }, { '1': { oran: ${oran} } }, ${puan})`);
    assert.equal(pay(0.31, 120), 82.8);
    assert.equal(pay(1, 120), 0);
    assert.equal(pay(0, 90), 90);
    assert.equal(pay(0.5, 0), 0, 'puansız görevde öncelik yok');
    assert.equal(app.run(`nadirlikPayi({ id: 9 }, { '1': { oran: 0.2 } }, 120)`), 0, 'haritada olmayan kişi');
});

test('Tek görev: az müsait kişi, puanı öncelik payı kadar yüksek olsa da görevi alır', () => {
    const { app, A, oranA } = senaryo(40);
    assert.ok(oranA < 0.5, `A az müsait (oran ${oranA})`);
    const puan = app.run(`calculateScore(getSafeDate('${CUMA}', '10:00'), 90)`);
    assert.ok(puan * (1 - oranA) > 40, 'öncelik payı 40 puandan büyük');
    assert.equal(app.run(`findBestProctor('${CUMA}', '10:00', 90).id`), A, 'Cuma görevi A\'ya');
    assert.equal(app.run(`getRecommendedProctors('${CUMA}', '10:00', 90)[0].id`), A, 'öneri listesinde de ilk sırada');
});

test('Puanı öncelik payından çok yüksekse görev yine geride kalana gider', () => {
    const { app, A, B } = senaryo(400);
    const best = app.run(`findBestProctor('${CUMA}', '10:00', 90).id`);
    assert.notEqual(best, A);
    assert.equal(best, B);
});

test('Tam müsait kişiler arasında sıralama değişmez', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.staff = fx.staff.filter(s => /Arş\. Gör\./.test(s.name));
    app.setDB(fx);
    const r = app.run(`(() => { const f = getFutureBalanceMap(); const p = calculateScore(getSafeDate('${CUMA}', '10:00'), 90);
        return getActiveProctorStaff(DB.staff).every(s => atamaSiraDegeri(s, f, p) === projectedTermScore(s, f)); })()`);
    assert.equal(r, true);
});

test('Tek sınav girişi: karar anındaki sıralama, sınav takvime girdikten sonraki "Neden ben?" kaydıyla aynı', () => {
    // Sınav henüz takvimde yokken verilen karar, sınav eklendikten sonra alınan kayıtla çelişmemeli:
    // takvime giren sınav hem müsaitlik ölçümüne oturum ekler hem dönem sonu tahminini değiştirir.
    const celiskiler = [];
    for (let fark = 0; fark <= 120; fark += 5) {
        const app = createApp({ now: NOW, files: FILES });
        const fx = buildFixture();
        fx.staff = fx.staff.filter(s => /Arş\. Gör\./.test(s.name));
        app.setDB(fx);
        app.raw('recalculateAllScores();');
        const sira = app.run(`(() => { const f = getFutureBalanceMap(); return getActiveProctorStaff(DB.staff)
            .map(s => ({ id: s.id, ad: s.name, d: projectedTermScore(s, f) })).sort((a, b) => a.d - b.d); })()`);
        const B = sira[0], A = sira[sira.length - 1];
        fx.constraints[A.ad] = YALNIZ_CUMA;
        app.setDB(fx);
        app.raw('recalculateAllScores();');
        const dA = app.run(`projectedTermScore(DB.staff.find(s => s.id === ${A.id}), getFutureBalanceMap())`);
        const dB = app.run(`projectedTermScore(DB.staff.find(s => s.id === ${B.id}), getFutureBalanceMap())`);
        app.raw(`DB.staff.find(s => s.id === ${A.id}).baseScore += ${dB + fark - dA}; recalculateAllScores();`);

        // Karar: sınav takvimde DEĞİL (tek sınav girişi)
        const aday = { name: 'TEK SINAV', type: 'Final', date: CUMA, time: '10:00', duration: 90, location: 'D1' };
        const secilen = app.run(`findBestProctor('${CUMA}', '10:00', 90, null, false, '', ${JSON.stringify(aday)}).id`);
        // Sınav eklenir, kayıt alınır
        app.raw(`DB.exams.push(Object.assign(${JSON.stringify(aday)}, { id: 'T1', proctorIds: [${secilen}], proctorId: ${secilen} })); recalculateAllScores();`);
        const r = app.run(`atamaGerekcesiFotografi(DB.exams.find(e => e.id === 'T1'), ${secilen}, 'otomatik').r`);
        if (r !== 1) celiskiler.push({ fark, secilen, siraKayitta: r });
    }
    assert.deepEqual(celiskiler, [], 'karar ile kayıt çelişiyor: ' + JSON.stringify(celiskiler));
});

test('Gölge sınav hesaptan sonra geri alınır: takvim ve önbellek değişmez', () => {
    const app = createApp({ now: NOW });
    app.setDB(buildFixture());
    const once = app.run('DB.exams.length');
    app.run(`findBestProctor('${CUMA}', '10:00', 90, null, false, '', { name: 'Y', type: 'Final', date: '${CUMA}', time: '10:00', duration: 90 })`);
    app.run(`getRecommendedProctors('${CUMA}', '14:00', 120, null, false, '', { name: 'Z', type: 'Vize', date: '${CUMA}', time: '14:00', duration: 120 })`);
    assert.equal(app.run('DB.exams.length'), once);
    assert.equal(app.run(`DB.exams.some(e => e.id === '__aday_sinav__')`), false);
    // Hata olsa bile gölge kalmaz
    app.raw(`const _g = getFutureBalanceMap; getFutureBalanceMap = () => { throw new Error('deneme'); };`);
    assert.throws(() => app.raw(`adayIcinGelecekHaritasi('${CUMA}', '10:00', 90, { type: 'Final' })`));
    app.raw('getFutureBalanceMap = _g;');
    assert.equal(app.run('DB.exams.length'), once);
});

test('"Neden ben?" atamayla tutarlı: önceliği kaydeder, sıra 1 gösterir ve açıklar', () => {
    const { app, A } = senaryo(40);
    // Otomatik atama A'yı seçer; ardından "Neden ben?" fotoğrafı aynı sonucu göstermeli
    assert.equal(app.run(`findBestProctor('${CUMA}', '10:00', 90, 'N1').id`), A);
    app.raw(`const n1 = DB.exams.find(e => e.id === 'N1'); n1.proctorIds = [${A}]; n1.proctorId = ${A}; recalculateAllScores();`);
    const snap = app.run(`atamaGerekcesiFotografi(DB.exams.find(e => e.id === 'N1'), ${A}, 'otomatik')`);
    assert.ok(snap.np > 40, 'az müsaitlik önceliği kaydedildi');
    assert.equal(snap.r, 1, 'sıralamada ilk: önceliğiyle atamayla aynı sonuç');
    app.raw(`const e = DB.exams.find(x => x.id === 'N1'); e.atamaGerekce = { '${A}': atamaGerekcesiFotografi(e, ${A}, 'otomatik') };`);
    const html = app.run(`atamaGerekcesiHtml(DB.exams.find(e => e.id === 'N1'), ${A})`);
    assert.match(html, /az müsaitlik önceliği/);
    assert.match(html, /puan öncelik aldınız/);
});
