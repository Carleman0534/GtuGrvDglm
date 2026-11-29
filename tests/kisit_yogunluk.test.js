/**
 * 📊 Kısıt Yoğunluğu raporu (yönetici)
 * Rapor, atama sıralamasının kullandığı "dönem sonu beklenen puan" hesabından gelir.
 * Saat: 8 Kasım 2026 12:00 (yerel) — fixture.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const TUM_GUN = (gunler) => gunler.map(d => ({ day: d, start: '00:00', end: '23:59' }));

function rapor(mutate) {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    if (mutate) mutate(fx);
    app.setDB(fx);
    return { app, r: app.run('kisitYogunlukRaporu()'), fx };
}

test('Kısıtı olmayan bölümde herkes normal, pay açığı yok', () => {
    const { r } = rapor();
    assert.ok(r.kisiler.length > 0);
    assert.ok(r.kisiler.every(k => k.durum === 'normal' && k.payAcigi === 0 && k.oran === 1));
    assert.equal(r.ozet.kisitli, 0);
    assert.equal(r.ozet.yetisemiyor, 0);
});

test('Çok kısıtlı kişi: müsaitliği düşük, adil payın altında, açığı raporlanır', () => {
    const { r, fx } = rapor(fx => { fx.constraints[fx.staff[0].name] = TUM_GUN([0, 1, 2, 3, 4, 5]); }); // yalnızca Cumartesi
    const k = r.kisiler.find(x => x.id === fx.staff[0].id);
    assert.ok(k.oran < 0.5, 'müsaitlik düşük');
    assert.equal(k.uygun, Math.round(k.oran * k.oturum), 'uygun oturum sayısı oranla tutarlı');
    assert.equal(k.kisitli, true);
    assert.ok(k.payAcigi > 0 && k.beklenen < k.adil, 'adil paydan eksik');
    assert.ok(Math.abs(k.haftalikSaat - 6 * 23.98) < 0.2, 'haftalık kapalı saat');
    assert.equal(r.kisiler[0].id, k.id, 'en kısıtlı kişi listenin başında');
    assert.equal(r.ozet.toplamPayAcigi, r.kisiler.reduce((a, x) => a + x.payAcigi, 0));
});

test('Durum: az müsait + ortalamanın altında → yetişemiyor; az müsait + önde → az müsait', () => {
    const { r } = rapor(fx => {
        fx.constraints[fx.staff[0].name] = TUM_GUN([0, 1, 2, 3, 4, 5]);
        fx.constraints[fx.staff[1].name] = TUM_GUN([0, 1, 2, 3, 4, 5]);
    });
    const kisitlilar = r.kisiler.filter(k => k.kisitli);
    assert.equal(kisitlilar.length, 2);
    kisitlilar.forEach(k => assert.equal(k.durum, k.sapma < 0 ? 'yetisemiyor' : 'az_musait'));
    assert.equal(r.ozet.yetisemiyor, kisitlilar.filter(k => k.sapma < 0).length);
    // sapma = dönem sonu - ortalama; toplamı ~0
    const toplam = r.kisiler.reduce((a, k) => a + k.sapma, 0);
    assert.ok(Math.abs(toplam) <= r.kisiler.length, 'sapmalar ortalama etrafında');
});

test('Rapordaki beklenen pay, atama sıralamasının kullandığıyla aynı', () => {
    const { app, r, fx } = rapor(fx => { fx.constraints[fx.staff[2].name] = TUM_GUN([1, 2, 3]); });
    const fut = app.run('getFutureBalanceMap()');
    r.kisiler.forEach(k => {
        assert.equal(k.beklenen, Math.round(fut[String(k.id)].beklenen));
        assert.equal(k.donemSonu, Math.round(app.run(`projectedTermScore(DB.staff.find(s => s.id === ${k.id}))`)));
    });
});

test('Geçmiş tarih kısıtı sayılmaz, gelecektekiler sayılır', () => {
    const { r, fx } = rapor(fx => {
        fx.constraints[fx.staff[3].name] = [
            { date: '2026-11-01', allDay: true },                       // geçti
            { date: '2026-11-20', allDay: true },                       // gelecek
            { startDate: '2026-11-25', endDate: '2026-11-27', allDay: true }
        ];
    });
    assert.equal(r.kisiler.find(k => k.id === fx.staff[3].id).tarihKisiti, 2);
});

test('Yönetici araçlarında düğme var ve pencereyi açar', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /id="btn-nav-kisit-yogunluk"[^>]*onclick="openKisitYogunlukRaporu\(\)"/);
    const src = fs.readFileSync(path.join(ROOT, 'raporlar.js'), 'utf8');   // app.js'ten taşındı
    assert.match(src, /window\.openKisitYogunlukRaporu = function \(\) \{[\s\S]*?kisitYogunlukRaporu\(\)/);
});
