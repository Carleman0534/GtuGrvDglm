/** Derslik Planlama: konum okuma, boş derslik arama, liste temizliği, sekmeler */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../derslik_planlama.js');
const Y = require('../derslik_yardim.js');
const oku = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

const oda = (id, name, building, ek) => ({ id, name, building: building || 'Genel', capacity: null, aliases: [], active: true, ...ek });
const kur = () => {
    const db = { exams: [
        { id: 1, name: 'PHYS 113', date: '2099-01-07', time: '18:15', duration: 90, location: 'Havacılık ve Uzay  Fakültesi, Z03+Z04+Z05' },
        { id: 2, name: 'MATH 115', date: '2098-11-10', time: '10:00', duration: 90, location: 'A4 Harita Müh. Z01' },
        { id: 3, name: 'MATH 113', date: '2099-01-08', time: '10:00', duration: 90, location: 'Derslik 1 / Deslik 12' },
        { id: 4, name: 'Seminer', date: '2098-11-05', time: '10:00', duration: 60, location: 'Teams' }
    ] };
    E.ensureClassroomPlannerData(db);
    db.classrooms.push(oda('h', 'Harita Mühendisliği Bölümü Z01'), oda('h4', 'A4 Harita Müh. Z01', '', { capacity: 44 }), oda('d12', 'Deslik 12'), oda('t', 'Teams'), oda('z5', 'Z05', 'Elektronik Müh.'), oda('hv', 'Havacılık ve Uzay Fakültesi'));
    return db;
};

test('Bina adından sonra gelen kodlar o binanındır (Elektronik Müh. dolu sayılmaz)', () => {
    assert.deepEqual(E.parseLocationTokens('Havacılık ve Uzay  Fakültesi, Z03+Z04+Z05'), ['Z03', 'Z04', 'Z05'].map(z => 'Havacılık ve Uzay Fakültesi ' + z));
    assert.deepEqual(E.parseLocationTokens('Elektronik Müh. Z02+Z03'), ['Elektronik Müh. Z02', 'Elektronik Müh. Z03']);
    assert.deepEqual(E.parseLocationTokens('Uçak Mühendisliği'), ['Uçak Mühendisliği']);
    assert.deepEqual(E.parseLocationTokens('Yabancı Diller Bölümü Derslikleri, Mühendislik Fakültesi derslikleri ve Merkez Amfiler'), [], 'belirli bir derslik değil');
    const gun = E.getRoomGapsForDate(kur(), '2099-01-07');
    assert.equal(gun.classrooms.find(c => c.room.id === 'cls_em_z03').busyBlocks.length, 0);
});

test('Temizlik önerisi veriyi değiştirmez; uygulanınca eşleşme korunur, eski ad takma ad olur', () => {
    const db = kur(), once = JSON.stringify(db.classrooms);
    const l = Y.oneriler(db, '2098-12-01');
    assert.equal(JSON.stringify(db.classrooms), once);
    const s = Y.uygula(db, l.filter(o => o.secili).map(o => o.id), '2098-12-01');
    assert.equal(s.ok, true);
    const bul = t => E.matchClassroom(t, db.classrooms);
    assert.equal(bul('A4 Harita Müh. Z01').name, 'Harita Mühendisliği Bölümü Z01');
    assert.equal(bul('A4 Harita Müh. Z01').capacity, 44, 'girilmiş kapasite kaybolmaz');
    assert.equal(bul('Deslik 12').name, 'Derslik 12');
    assert.equal(bul('Teams').active, false, 'silinmez, kapatılır');
    assert.equal(bul('Havacılık ve Uzay Fakültesi Z05').id, 'z5');
    assert.equal(bul('Z03').name, 'Elektronik Müh. Z03');
    assert.deepEqual(E.getUnmatchedRoomTokens(db), []);
    assert.deepEqual(Y.oneriler(db, '2098-12-01').filter(o => o.secili), [], 'ikinci kez önerilmez');
});

test('Önümüzdeki sınavda yazan yer kendiliğinden kapatılmaz; işaretlenmeyen öneri uygulanmaz', () => {
    const db = kur();
    const t = Y.oneriler(db, '2098-01-01').find(o => o.baslik === 'Teams');
    assert.equal(t.secili, false);
    Y.uygula(db, [], '2098-12-01');
    assert.ok(db.classrooms.some(r => r.name === 'Deslik 12'));
});

test('Boş derslik arama: kapasitesi girilmeyen derslik de görünür, sınavın kendi yeri engel sayılmaz', () => {
    const db = kur();
    db.classrooms.find(r => r.id === 'cls_d2').capacity = 40;
    db.classrooms.find(r => r.id === 'cls_d3').capacity = 80;
    const q = { tarih: '2099-01-08', saat: '10:30', sure: 60, kisi: 50 };
    const s = Y.bosAra(db, q), ad = s.bos.map(b => b.oda.name);
    assert.equal(ad[0], 'Derslik 3', 'kapasitesi bilinen önce');
    assert.ok(ad.includes('Derslik 4'), 'kapasitesi bilinmeyen de listede');
    assert.ok(!ad.includes('Derslik 1'));
    assert.match(s.dolu.find(d => d.oda.name === 'Derslik 1').neden, /MATH 113 10:00–11:30/);
    assert.deepEqual(s.kucuk.map(k => k.oda.name).sort(), ['A4 Harita Müh. Z01', 'Derslik 2']);
    assert.ok(Y.bosAra(db, { ...q, sinavId: 3 }).bos.some(b => b.oda.name === 'Derslik 1'));
    assert.equal(Y.bosAra(db, { ...q, saat: '07:00' }).gunDisi, true);
    // Otomatik yerleştirme eskisi gibi yalnızca kapasitesi bilinenleri kullanır
    assert.deepEqual(E.findFreeRooms(db, '2099-01-08', 630, 690, 50).map(r => r.room.name), ['Derslik 3']);
});

test('"Ders programı yüklü değil" uyarısı yalnızca ders yapılan günlerde', () => {
    const db = { classroomPlannerSettings: { academicFrom: '2026-09-21', academicTo: '2026-12-31', examPeriodEnd: '2027-01-15' } };
    assert.equal(Y.dersGunuMu(db, '2026-12-24'), true);
    assert.equal(Y.dersGunuMu(db, '2026-12-26'), false, 'cumartesi');
    assert.equal(Y.dersGunuMu(db, '2027-01-07'), false, 'final haftası');
    assert.equal(Y.dersGunuMu({}, '2026-12-24'), true, 'takvim bilinmiyorsa uyar');
});

test('Sekmeler: beş ana sekme, arama önde; eski düğme id\'leri duruyor; yeni dosyalar yükleniyor', () => {
    const h = oku('index.html');
    const ust = h.slice(h.indexOf('id="cp-subtabs"'), h.indexOf('id="cp-takvim-sekmeleri"'));
    assert.deepEqual([...ust.matchAll(/id="(btn-cp-[\w-]+)"/g)].map(m => m[1]), ['btn-cp-tab-bul', 'btn-cp-grup-takvim', 'btn-cp-tab-ai', 'btn-cp-tab-rooms', 'btn-cp-tab-blocks']);
    ['timeline', 'weekly', 'heatmap'].forEach(t => assert.ok(h.includes(`id="btn-cp-tab-${t}"`), t));
    assert.ok(h.indexOf('derslik_planlama.js?v') < h.indexOf('derslik_yardim.js?v'));
    ['derslik_yardim.js', 'rehber.js'].forEach(f => assert.ok(oku('sw.js').includes(`'./${f}'`), f));
});

test('İşletme Fakültesi: Amfi 1–4 ve Derslik 1–17; "Amfi 1" Merkez Amfi 1 sayılmaz', () => {
    const db = { exams: [], classrooms: [oda('m1', 'Merkez Amfi 1', 'Merkez Amfiler'), oda('d1', 'Derslik 1', 'İşletme Fakültesi'), oda('d5', 'Derslik 5'), oda('k5', 'D5'), oda('d9', 'D9'), oda('d13', 'Derslik 13', '', { capacity: 40 })] };
    E.ensureClassroomPlannerData(db);
    assert.equal(Y.uygula(db, Y.oneriler(db).filter(o => o.secili).map(o => o.id)).ok, true);
    const isl = db.classrooms.filter(r => r.building === 'İşletme Fakültesi').map(r => r.name);
    assert.deepEqual([...isl].sort(), E.ISLETME_DERSLIKLERI.map(r => r.name).sort());
    assert.equal(isl.length, 21);
    const ad = t => E.matchClassroom(t, db.classrooms).name;
    assert.deepEqual(['Amfi 1', 'Amfi III', 'D17', 'D9', 'D5', 'Merkez Amfi 1'].map(ad), ['İşletme Fakültesi Amfi 1', 'İşletme Fakültesi Amfi 3', 'Derslik 17', 'Derslik 9', 'Derslik 5', 'Merkez Amfi 1']);
    assert.equal(db.classrooms.find(r => r.id === 'd13').capacity, 40);
    assert.deepEqual(Y.oneriler(db), []);
});
