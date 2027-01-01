const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('"Diğer/Özel" tarih kısıtı yılda en fazla 10 kez; önceki kayıtlar sayılmaz', () => {
    const ekli = (n, ek) => Array.from({ length: n }, (_, i) => Object.assign({ date: `2027-03-${String(i + 1).padStart(2, '0')}`, neden: 'ozel' }, ek));
    const w = { DB: { constraints: { A: ekli(9, { eklendi: '2026-12-27' }), B: ekli(20) }, kisitArsivi: {} } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const N = w.KisitNeden, yeni = { date: '2027-05-03', neden: 'ozel' };
    assert.equal(N.ozelAdetAsti('A', yeni), false, '10. ekleme serbest');
    w.DB.kisitArsivi.A = [{ date: '2027-01-05', neden: 'ozel', eklendi: '2026-12-27' }];
    assert.equal(N.ozelAdetAsti('A', yeni), true, '11. ekleme engellenir (arşiv dahil)');
    assert.equal(N.ozelAdetAsti('A', { date: '2028-01-05', neden: 'ozel' }), false, 'yeni yıl');
    assert.equal(N.ozelAdetAsti('A', { date: '2027-05-03', neden: 'rapor' }), false, 'hastalık sayılmaz');
    assert.equal(N.ozelAdetAsti('B', yeni), false, 'bu kuraldan önceki kayıtlar sayılmaz');
    assert.ok(['rapor', 'hastane', 'aile', 'vefat', 'dugun', 'sinavim'].every(k => N.KATEGORILER.some(x => x.k === k && x.tarihli && !x.haftalik)));
});

test('Seminer: tek günlük, yılda birden çok olabilir ama aynı ayda bir kez', () => {
    const w = { DB: { constraints: { A: [{ date: '2027-03-10', neden: 'ders' }] }, kisitArsivi: {}, kisitKotalari: { nedenler: [{ k: 'ders', ad: 'Seminerim var', tarihli: true }] } } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const engel = (y) => w.KisitNeden.seminerEngeli('A', Object.assign({ neden: 'ders' }, y));
    assert.equal(engel({ date: '2027-03-24' }), true, 'aynı ayda ikinci');
    assert.equal(engel({ date: '2027-04-07' }), false, 'başka ayda olur');
    assert.equal(engel({ startDate: '2027-05-03', endDate: '2027-05-05' }), true, 'birden fazla gün');
    assert.equal(engel({ startDate: '2027-05-03', endDate: '2027-05-03' }), false);
    assert.equal(w.KisitNeden.seminerEngeli('A', { neden: 'rapor', date: '2027-03-24' }), false);
});

test('Yıllık izin dönem içinde girilemez', () => {
    const w = { akademikDonemler: () => [{ bas: '2027-02-15', bit: '2027-06-18' }], DB: { kisitKotalari: { nedenler: [{ k: 'izin', ad: 'Yıllık İzin', tarihli: true }] } } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const engel = (y, neden = 'izin') => w.KisitNeden.izinEngeli(Object.assign({ neden }, y));
    assert.equal(engel({ date: '2027-03-01' }), true);
    assert.equal(engel({ startDate: '2027-06-15', endDate: '2027-07-05' }), true, 'bir günü bile döneme denk gelirse');
    assert.equal(engel({ startDate: '2027-07-05', endDate: '2027-07-23' }), false, 'yaz');
    assert.equal(engel({ date: '2027-03-01' }, 'rapor'), false, 'başka neden');
});

test('Kendi sınavım: yalnızca dönem içi; yazın girilemez', () => {
    const w = { akademikDonemler: () => [{ bas: '2027-02-15', bit: '2027-06-18' }], DB: { kisitKotalari: { nedenler: [{ k: 'sinavim', ad: 'Kendi sınavım var', tarihli: true }] } } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const engel = (y) => w.KisitNeden.sinavimEngeli(Object.assign({ neden: 'sinavim' }, y));
    assert.equal(engel({ date: '2027-04-06' }), false, 'dönem içi');
    assert.equal(engel({ date: '2027-07-13' }), true, 'yaz');
    assert.equal(engel({ date: '2027-02-01' }), true, 'yarıyıl tatili');
    assert.equal(engel({ startDate: '2027-06-17', endDate: '2027-06-25' }), true, 'dönem dışına taşan aralık');
    assert.equal(engel({ date: '2027-11-09' }), false, 'takvimi henüz girilmemiş güz');
});

test('Yıllık izin hakkı: hafta içi günler sayılır, kalan hesaplanır, aşım reddedilir', () => {
    const w = { DB: { staff: [{ id: 1, name: 'Arş. Gör. Cansu Şahin' }, { id: 2, name: 'Ali Veli' }], constraints: { 'Arş. Gör. Cansu Şahin': [{ startDate: '2027-07-05', endDate: '2027-07-23', neden: 'izin' }] } } };
    new Function('window', 'document', fs.readFileSync(path.join(__dirname, '..', 'kisit_neden.js'), 'utf8'))(w, undefined);
    const N = w.KisitNeden, ad = 'Arş. Gör. Cansu Şahin';
    assert.equal(N.izinDurumu(ad, null) && N.izinDurumu(ad, { date: '2027-08-02', neden: 'izin' }).kalan, 5, '15 hafta içi gün kullanılmış');
    assert.equal(N.izinDurumu(ad, { startDate: '2027-08-02', endDate: '2027-08-08', neden: 'izin' }).asiyor, false, '5 gün + hafta sonu');
    assert.equal(N.izinDurumu(ad, { startDate: '2027-08-02', endDate: '2027-08-09', neden: 'izin' }).asiyor, true);
    assert.equal(N.izinHakkiGecerli(ad, 20), true);
    assert.equal(N.izinHakkiGecerli(ad, 21), false, '20 günlükler fazlasını giremez');
    assert.deepEqual([19, 20, 30, 31].map(v => N.izinHakkiGecerli('Ali Veli', v)), [false, true, true, false]);
    w.DB.yillikIzinHakki = { 2: 30 };
    assert.equal(N.izinHakki('Ali Veli'), 30);
});
