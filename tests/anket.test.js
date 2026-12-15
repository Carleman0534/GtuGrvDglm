/**
 * 🗳️ Anketler: herkes açar, son tarihe kadar anonim oy, sonra en çok oy alan kabul edilir.
 * Oy kimlikle birlikte saklanmaz; ara sonuç gizli; eşzamanlı oylar birleştirmede kaybolmaz.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { buildFixture } = require('./fixture');

const NOW = new Date(2026, 11, 15, 10, 0);
const DOSYALAR = ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'anket.js'];
const t0 = NOW.getTime();

function kur() {
    const app = createApp({ now: NOW, files: DOSYALAR });
    const fx = buildFixture();
    app.setDB(fx);
    app.raw('window.DB = DB;');
    return { app, fx };
}
const J = JSON.stringify;

function anketAc(app, fx, ek) {
    const r = app.run(`Anket.anketHazirla(${J(Object.assign({ soru: 'Cuma akşamı katsayı 2 olsun mu?', secenekler: 'Evet\nHayır\nKararsızım', bitis: new Date(t0 + 3 * 864e5).toISOString() }, ek || {}))}, DB.staff[0], ${t0})`);
    assert.ok(r.anket, r.hata);
    app.raw(`DB.anketler = DB.anketler || {}; DB.anketler[${J(r.anket.id)}] = ${J(r.anket)};`);
    return r.anket;
}

test('Anket doğrulama: soru, 2–6 farklı seçenek, son tarih 1 saat – 90 gün', () => {
    const { app } = kur();
    const h = (g) => app.run(`Anket.anketHazirla(${J(g)}, null, ${t0})`).hata || '';
    const ileri = (sa) => new Date(t0 + sa * 3600e3).toISOString();
    assert.match(h({ soru: 'Kısa', secenekler: 'A\nB', bitis: ileri(24) }), /en az 5/);
    assert.match(h({ soru: 'Uygun bir soru mu?', secenekler: 'Evet\nevet', bitis: ileri(24) }), /En az 2 farklı/);
    assert.match(h({ soru: 'Uygun bir soru mu?', secenekler: '1\n2\n3\n4\n5\n6\n7', bitis: ileri(24) }), /En fazla 6/);
    assert.match(h({ soru: 'Uygun bir soru mu?', secenekler: 'A\nB', bitis: ileri(0.5) }), /en az 1 saat/);
    assert.match(h({ soru: 'Uygun bir soru mu?', secenekler: 'A\nB', bitis: ileri(24 * 91) }), /en fazla 90 gün/);
    const ok = app.run(`Anket.anketHazirla(${J({ soru: ' Uygun bir soru mu? ', secenekler: 'Evet\n\n Hayır ', bitis: ileri(24) })}, DB.staff[1], ${t0})`);
    assert.deepEqual(ok.anket.secenekler, ['Evet', 'Hayır']);
    assert.equal(ok.anket.soru, 'Uygun bir soru mu?');
    assert.equal(ok.anket.olusturanId, app.run('DB.staff[1].id'));
});

test('Oy: kimlikle birlikte saklanmaz, bir kişi bir kez, süre dolunca kapanır', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx);
    const id = (i) => fx.staff[i].id;
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 0, ${J(id(0))}, ${t0})`), true);
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 1, ${J(id(0))}, ${t0})`), 'Bu ankette zaten oy kullandınız.');
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 1, ${J(id(1))}, ${t0})`), true);
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 0, ${J(id(2))}, ${t0})`), true);
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 9, ${J(id(3))}, ${t0})`), 'Geçersiz seçenek.');
    assert.equal(app.run(`Anket.oyVer(${J(a.id)}, 0, ${J(id(3))}, ${t0 + 4 * 864e5})`), 'Bu anketin süresi doldu.');
    // Gizlilik: oy anahtarlarında kişi kimliği / adı yok; katılımda seçim yok
    const oylar = app.run('DB.anketOylari');
    const katilim = app.run('DB.anketKatilim');
    assert.equal(Object.keys(oylar).length, 3);
    [0, 1, 2].forEach(i => {
        assert.ok(Object.keys(oylar).every(k => !k.endsWith('__' + id(i))), 'oy anahtarı kişi kimliği içermez');
        assert.ok(!JSON.stringify(oylar).includes(fx.staff[i].name));
    });
    assert.ok(Object.values(katilim).every(v => v === true), 'katılım kaydında seçim yok');
    // Açıkken: yalnızca katılım; kazanan yok
    const acik = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0})`);
    assert.equal(acik.acik, true); assert.equal(acik.katilim, 3); assert.equal(acik.kazanan, null);
    // Son tarihten sonra: en çok oy alan kabul
    const kapali = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0 + 4 * 864e5})`);
    assert.deepEqual(kapali.sayim, [2, 1, 0, 0], 'son: Benim önerim');
    assert.equal(kapali.kazanan, 0); assert.equal(kapali.berabere, false);
});

test('Sonuç: eşitlikte kazanan yok, oy yoksa kabul edilmez', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx);
    const sonra = t0 + 4 * 864e5;
    assert.deepEqual(app.run(`(() => { const d = Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${sonra}); return [d.toplam, d.kazanan, d.berabere]; })()`), [0, null, false]);
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[0].id)}, ${t0}); Anket.oyVer(${J(a.id)}, 1, ${J(fx.staff[1].id)}, ${t0});`);
    assert.deepEqual(app.run(`(() => { const d = Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${sonra}); return [d.toplam, d.kazanan, d.berabere]; })()`), [2, null, true]);
});

test('Profil kutusu: ara sonuç gizli, oy düğmeleri; süre dolunca kabul edilen seçenek', () => {
    const { app, fx } = kur();
    const kutu = app.addElement('anket-kutusu');
    const a = anketAc(app, fx);
    app.storage.local.setItem('myStaffId', String(fx.staff[5].id));
    app.raw(`Anket.oyVer(${J(a.id)}, 1, ${J(fx.staff[0].id)}, ${t0}); Anket.ciz();`);
    assert.match(kutu.innerHTML, /🗳️ Anketler/);
    assert.match(kutu.innerHTML, /1 oy bekliyor/);
    assert.match(kutu.innerHTML, /<form class="anket-oy-form"[^>]*onsubmit="event\.preventDefault\(\); Anket\.oyla/);
    assert.match(kutu.innerHTML, /type="radio"/);
    assert.match(kutu.innerHTML, /✍️ Benim önerim/, 'öneri seçeneği (varsayılan açık)');
    assert.match(kutu.innerHTML, /class="anket-yorum"/);
    assert.match(kutu.innerHTML, /anonimdir/);
    assert.doesNotMatch(kutu.innerHTML, /anket-sonuc/, 'açıkken sonuç yok');
    assert.match(kutu.innerHTML, /1 \/ \d+ kişi oy kullandı/);
    // Oy verdikten sonra
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[5].id)}, ${t0}); Anket.ciz();`);
    assert.match(kutu.innerHTML, /Oyunuzu kullandınız/);
    assert.doesNotMatch(kutu.innerHTML, /oy bekliyor/);
    // Son tarihten sonra
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.oyVer; Anket.ciz();`);
    assert.match(kutu.innerHTML, /Sonuçlandı/);
    assert.match(kutu.innerHTML, /oylar eşit|Oylar eşit/i);
});

test('Yönetici görünümünde oy verilemez (başkası adına oy olmasın)', () => {
    const { app, fx } = kur();
    const kutu = app.addElement('anket-kutusu');
    anketAc(app, fx);
    app.storage.local.setItem('myStaffId', String(fx.staff[2].id));
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); Anket.ciz();`);
    assert.doesNotMatch(kutu.innerHTML, /anket-oy-form/);
    assert.match(kutu.innerHTML, /Yönetici görünümünde oy kullanılamaz/);
});

test('Eşzamanlı oylar: veri birleştirmede (ayrı anahtarlar) ikisi de korunur', () => {
    // veri_koruma.js mergeDB ikinci düzeyde anahtar bazında birleştirir; oylar düz anahtar olduğu için kaybolmaz
    const src = fs.readFileSync(path.join(ROOT, 'veri_koruma.js'), 'utf8');
    assert.match(src, /function mergeObject\(b, l, r\)/);
    const a = fs.readFileSync(path.join(ROOT, 'anket.js'), 'utf8');
    assert.match(a, /db\.anketOylari\[k\] = y \? \{ s: secimler\[0\], y \} : secimler\[0\];/);
    assert.match(a, /db\.anketKatilim\[anketId \+ AYRAC \+ staffId\] = true;/);
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const ana = html.indexOf('id="profile-main-content"');
    const kutu = html.indexOf('id="anket-kutusu"');
    const hero = html.indexOf('class="profile-hero"', ana);
    assert.ok(ana > 0 && kutu > ana && kutu < hero, 'anket kutusu profilin en üstünde');
    assert.match(html, /<script src="anket\.js\?v=/);
    assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\.\/anket\.js'/);
});

test('Yorum ve "Benim önerim": adsız saklanır, öneri yazısız olmaz, son tarihe kadar gizli', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Evet\nHayır' });
    assert.equal(a.oneriAcik, true);
    assert.deepEqual(app.run(`(() => { const d = Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0}); return d.sayim; })()`), [0, 0, 0], 'Evet, Hayır, Benim önerim');
    const oy = (i, s, y) => app.run(`Anket.oyVer(${J(a.id)}, ${s}, ${J(fx.staff[i].id)}, ${t0}, ${J(y)})`);
    assert.equal(oy(0, 2, ''), 'Önerinizi yazın.');
    assert.equal(oy(0, 2, 'Cuma yalnız 17:30 sonrası 2 olsun'), true);
    assert.equal(oy(1, 0, '  Adil   olur  '), true);
    assert.equal(oy(2, 1, ''), true);
    assert.equal(oy(3, 0, 'x'.repeat(301)), 'Yorum en fazla 300 karakter olabilir.');
    const kayit = Object.values(app.run('DB.anketOylari'));
    assert.ok(kayit.some(v => v && v.s === 0 && v.y === 'Adil olur'), 'boşluklar sadeleşir');
    assert.ok(kayit.includes(1), 'yorumsuz oy sayı olarak kalır');
    assert.ok(!JSON.stringify(kayit).includes(fx.staff[0].name));
    // Açıkken yorumlar gizli
    assert.deepEqual(app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0}).yorumlar`), []);
    const d = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0 + 4 * 864e5})`);
    assert.deepEqual(d.sayim, [1, 1, 1]);
    assert.equal(d.yorumlar.length, 2);
    // Sonuç ekranı: öneriler ve yorumlar listelenir
    const kutu = app.addElement('anket-kutusu');
    app.storage.local.setItem('myStaffId', String(fx.staff[5].id));
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.ciz();`);
    assert.match(kutu.innerHTML, /✍️ Öneriler \(1\)[\s\S]*Cuma yalnız 17:30 sonrası 2 olsun/);
    assert.match(kutu.innerHTML, /💬 Yorumlar \(1\)[\s\S]*anket-yorum-etiket">Evet<\/span> Adil olur/);
});

test('Öneri kazanırsa hazır seçenek kabul edilmez; öneri kapalı ankette o seçenek yok', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Evet\nHayır' });
    ['A önerisi', 'B önerisi'].forEach((y, i) => app.raw(`Anket.oyVer(${J(a.id)}, 2, ${J(fx.staff[i].id)}, ${t0}, ${J(y)})`));
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[2].id)}, ${t0})`);
    const kutu = app.addElement('anket-kutusu');
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.ciz();`);
    assert.match(kutu.innerHTML, /En çok "kendi önerim" seçildi/);
    assert.doesNotMatch(kutu.innerHTML, /📌 Kabul edildi/);
    const b = anketAc(app, fx, { secenekler: 'Evet\nHayır', oneriAcik: false });
    assert.equal(b.oneriAcik, false);
    assert.equal(app.run(`Anket.oyVer(${J(b.id)}, 2, ${J(fx.staff[0].id)}, ${t0}, 'x y z')`), 'Geçersiz seçenek.');
});

test('Asgari katılım: sağlanmazsa kural kabul edilmez', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Evet\nHayır', asgariKatilim: 3 });
    assert.equal(a.asgariKatilim, 3);
    assert.match(app.run(`Anket.anketHazirla(${J({ soru: 'Uygun bir soru mu?', secenekler: 'A\nB', bitis: new Date(t0 + 864e5).toISOString(), asgariKatilim: -1 })}, null, ${t0})`).hata, /Asgari katılım/);
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[0].id)}, ${t0}); Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[1].id)}, ${t0});`);
    const sonra = t0 + 4 * 864e5;
    let d = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${sonra})`);
    assert.equal(d.yetersiz, true); assert.equal(d.kazanan, null);
    const kutu = app.addElement('anket-kutusu');
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.ciz();`);
    assert.match(kutu.innerHTML, /Yetersiz katılım: 2 kişi oy kullandı, en az 3 gerekiyordu/);
    assert.equal(app.run('Anket.kabulEdilenler(DB).length'), 0, 'kurallar listesine girmez');
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 + 864e5}).toISOString(); Anket.oyVer(${J(a.id)}, 1, ${J(fx.staff[2].id)}, ${t0});`);
    d = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${sonra})`);
    assert.equal(d.yetersiz, false); assert.equal(d.kazanan, 0);
});

test('Çoklu seçim: her seçenek ayrı sayılır, yüzde oy veren sayısına göre', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Pazartesi\nSalı\nÇarşamba', cokluSecim: true, oneriAcik: false });
    const oy = (i, s) => app.run(`Anket.oyVer(${J(a.id)}, ${J(s)}, ${J(fx.staff[i].id)}, ${t0})`);
    assert.equal(oy(0, [0, 1]), true);
    assert.equal(oy(1, [1, 1, 2]), true, 'tekrarlar birleşir');
    assert.equal(oy(2, []), 'Geçersiz seçenek.');
    assert.equal(oy(2, [5]), 'Geçersiz seçenek.');
    assert.equal(oy(2, 1), true, 'tek sayı da kabul');
    assert.ok(Object.values(app.run('DB.anketOylari')).some(v => v && Array.isArray(v.m) && v.m.join() === '1,2'));
    const d = app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB, ${t0 + 4 * 864e5})`);
    assert.deepEqual(d.sayim, [1, 3, 1]); assert.equal(d.toplam, 3); assert.equal(d.kazanan, 1);
    const kutu = app.addElement('anket-kutusu');
    app.storage.local.setItem('myStaffId', String(fx.staff[5].id));
    app.raw('Anket.ciz();');
    assert.match(kutu.innerHTML, /type="checkbox"/);
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.ciz();`);
    assert.match(kutu.innerHTML, /3 oy · %100/);
});

test('Hatırlatma: son 24 saatte yalnızca oy vermeyenlere, bir kez', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { bitis: new Date(t0 + 30 * 3600e3).toISOString() });
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[0].id)}, ${t0});`);
    assert.equal(app.run(`Anket.hatirlatmaKontrol(DB, ${t0})`), 0, '30 saat kala gitmez');
    assert.equal(app.run(`Anket.hatirlatmaKontrol(DB, ${t0 + 7 * 3600e3})`), 1);
    const bc = app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'anket')`);
    assert.equal(bc.length, 1);
    assert.ok(!bc[0].target.includes(String(fx.staff[0].id)), 'oy veren hedefte değil');
    assert.equal(bc[0].target.length, fx.staff.length - 1);
    assert.match(bc[0].message, /henüz oy kullanmadınız/);
    assert.equal(app.run(`Anket.hatirlatmaKontrol(DB, ${t0 + 8 * 3600e3})`), 0, 'ikinci kez gitmez');
    // Uzatılınca yeni son tarih için yeniden hatırlatılır
    assert.equal(app.run(`Anket.sureUzat(${J(a.id)}, 2, ${t0 + 8 * 3600e3})`), true);
    assert.equal(app.run(`Anket.hatirlatmaKontrol(DB, ${t0 + 8 * 3600e3})`), 0);
    assert.equal(app.run(`Anket.hatirlatmaKontrol(DB, ${t0 + 60 * 3600e3})`), 1);
    assert.equal(app.run(`DB.adminBroadcasts.filter(b => b.kaynak === 'anket').length`), 2);
});

test('Yönetici: süre uzat / erken kapat sınırları; kabul edilen kurallar listesi', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Evet\nHayır' });
    assert.equal(app.run(`Anket.sureUzat(${J(a.id)}, 0, ${t0})`), 'Uzatma 1–30 gün olmalı.');
    assert.equal(app.run(`Anket.sureUzat(${J(a.id)}, 3, ${t0})`), true);
    assert.equal(app.run(`DB.anketler[${J(a.id)}].uzatma`), 3);
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[0].id)}, ${t0})`);
    assert.equal(app.run(`Anket.erkenKapat(${J(a.id)}, ${t0 + 1000})`), true);
    assert.equal(app.run(`Anket.erkenKapat(${J(a.id)}, ${t0 + 2000})`), 'Anket zaten sonuçlanmış.');
    assert.equal(app.run(`Anket.sureUzat(${J(a.id)}, 3, ${t0 + 2000})`), 'Sonuçlanmış anket uzatılamaz.');
    const k = app.run(`Anket.kabulEdilenler(DB, ${t0 + 2000})`);
    assert.equal(k.length, 1); assert.equal(k[0].secenek, 'Evet'); assert.equal(k[0].oran, 100);
    const kutu = app.addElement('anket-kutusu');
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString(); Anket.ciz();`);
    assert.match(kutu.innerHTML, /📜 Anketle kabul edilen kurallar \(1\)[\s\S]*<b>Evet<\/b>/);
    assert.match(kutu.innerHTML, /yönetici erken kapattı/);
});

test('Yorum gizleme: herkese "gizlendi", yöneticiye üstü çizili; oy sayımı değişmez', () => {
    const { app, fx } = kur();
    const a = anketAc(app, fx, { secenekler: 'Evet\nHayır' });
    app.raw(`Anket.oyVer(${J(a.id)}, 0, ${J(fx.staff[0].id)}, ${t0}, 'uygunsuz söz'); Anket.oyVer(${J(a.id)}, 1, ${J(fx.staff[1].id)}, ${t0}, 'Makul yorum');`);
    app.raw(`DB.anketler[${J(a.id)}].bitis = new Date(${t0 - 1000}).toISOString();`);
    const k = app.run(`Object.keys(DB.anketOylari).find(k => DB.anketOylari[k].y === 'uygunsuz söz')`);
    app.raw(`sessionStorage.setItem('isAdmin', 'true'); confirm = () => true; window.confirm = confirm; Anket.yorumGizle(${J(k)});`);
    assert.equal(app.run(`DB.anketGizliYorumlar[${J(k)}]`), true);
    const kutu = app.addElement('anket-kutusu');
    app.raw('Anket.ciz();');
    assert.match(kutu.innerHTML, /<s>uygunsuz söz<\/s>/);
    assert.match(kutu.innerHTML, /👁️ Göster/);
    app.raw(`sessionStorage.setItem('isAdmin', 'false'); Anket.ciz();`);
    assert.doesNotMatch(kutu.innerHTML, /uygunsuz söz/);
    assert.match(kutu.innerHTML, /yönetici tarafından gizlendi/);
    assert.match(kutu.innerHTML, /Makul yorum/);
    assert.deepEqual(app.run(`Anket.anketDurumu(DB.anketler[${J(a.id)}], DB).sayim`), [1, 1, 0]);
});
