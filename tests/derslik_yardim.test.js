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

test('Otomatik yerleştirme: saat sabit, kalabalık önce, aynı derslik iki kez verilmez, veri değişmez', () => {
    const db = { exams: [
        { id: 1, name: 'MATH 111 - Final', date: '2099-01-08', time: '10:00', duration: 90, capacity: 40, location: 'Belirtilmedi' },
        { id: 2, name: 'MATH 113 - Final', date: '2099-01-08', time: '10:30', duration: 90, capacity: 100, location: '-' },
        { id: 3, name: 'MATH 115 - Final', date: '2099-01-08', time: '10:00', duration: 90, location: '-' },
        { id: 4, name: 'MATH 203 - Final', date: '2099-01-09', time: '10:00', duration: 90, location: '-' },
        { id: 5, name: 'MATH 203 - Vize', date: '2098-11-09', time: '10:00', duration: 90, location: 'Derslik 9' },
        { id: 6, name: 'MATH 305', date: '2099-01-08', time: '10:00', duration: 90, capacity: 500, location: '-' }
    ] };
    E.ensureClassroomPlannerData(db);
    db.classrooms.find(r => r.id === 'cls_d1').capacity = 60;
    db.classrooms.find(r => r.id === 'cls_d3').capacity = 50;
    db.classrooms.find(r => r.id === 'cls_ma1').capacity = 45;
    const once = JSON.stringify(db);
    const l = Y.dagit(db, [1, 2, 3, 4, 6]), al = id => l.find(o => o.id === id);
    assert.equal(JSON.stringify(db), once);
    assert.deepEqual(l.map(o => o.id), [1, 2, 3, 4, 6]);
    assert.equal(al(2).yer.split(' + ').sort().join(), 'Derslik 1,Derslik 3', 'kalabalık sınav aynı binada iki derslik alır');
    assert.equal(al(1).yer, 'Merkez Amfi 1');
    assert.match(al(3).neden, /Öğrenci sayısı yazılmamış/);
    assert.equal(al(4).yer, 'Derslik 9', 'kapasite yoksa dersin önceki dersliği');
    assert.match(al(4).uyari, /Kapasite girilmediği/);
    assert.match(al(6).neden, /yetmiyor/);
    assert.equal(Y.dagit(db, [3], { 3: 45 })[0].yer, 'Merkez Amfi 1', 'elle yazılan öğrenci sayısı kullanılır');
});

test('Yerleştirilecekler: geçmiş, görev ve kilitli sınavlar yok; sorun nedeni yazar', () => {
    const db = { exams: [
        { id: 1, name: 'A', date: '2099-01-08', time: '10:00', location: '-' },
        { id: 2, name: 'B', date: '2099-01-08', time: '12:00', location: 'Derslik 1' },
        { id: 3, name: 'C', date: '2020-01-08', time: '12:00', location: '-' },
        { id: 4, name: 'D', date: '2099-01-08', time: '12:00', location: '-', locked: true },
        { id: 5, name: 'E', date: '2099-01-08', time: '12:00', location: '-', isNonExam: true }
    ] };
    E.ensureClassroomPlannerData(db);
    assert.deepEqual(Y.yerlesecekler(db).map(x => [x.sinav.id, x.sorun]), [[1, 'Derslik Belirsiz'], [2, '']]);
});

test('Takvimden ekleme: dersin bilinenleri gelir, haftalık tekrarda dolu haftalar bulunur', () => {
    const db = { exams: [
        { id: 1, name: 'MATH 111 - Vize', date: '2099-01-08', time: '10:00', duration: 100, capacity: 40, lecturer: 'Dr. Deneme', location: 'Derslik 1' }
    ] };
    E.ensureClassroomPlannerData(db);
    assert.deepEqual(Y.dersBilgisi(db, 'MATH 111 - Analysis I', []), { hoca: 'Dr. Deneme', kisi: 40, sure: 100 });
    assert.deepEqual(Y.dersBilgisi(db, 'Toplantı', []), { hoca: '', kisi: 0, sure: 0 });
    const q = { tarih: '2099-01-01', saat: '10:30', sure: 60 };
    const l = Y.doluHaftalar(db, q, ['cls_d1', 'cls_d3'], 3);
    assert.deepEqual(l.map(x => x.tarih), ['2099-01-08']);
    assert.match(l[0].neden, /Derslik 1: MATH 111/);
});

test('Takvimde boş saate tıklamak tarayıcı kutusu değil katalog penceresi açar', () => {
    const fs = require('fs'), path = require('path');
    const k = fs.readFileSync(path.join(__dirname, '..', 'derslik_planlama.js'), 'utf8');
    const govde = k.slice(k.indexOf('window.weeklyColClick'), k.indexOf('window.weeklyJump'));
    assert.match(govde, /DerslikYardim\.takvimEkle/);
    assert.doesNotMatch(govde, /prompt\(/);
    const y = fs.readFileSync(path.join(__dirname, '..', 'derslik_yardim.js'), 'utf8');
    assert.match(y, /openCourseCatalogPicker\('te-ad'/);
});

test('Elle yazılan saat okunur', () => {
    const c = { '9': '09:00', '930': '09:30', '1215': '12:15', '12.15': '12:15', '12:15': '12:15', ' 8:05 ': '08:05', '24:00': '', '12:75': '', '12:1': '', 'abc': '', '': '' };
    Object.entries(c).forEach(([k, v]) => assert.equal(Y.saatOku(k), v, k));
});

test('Yer metni: seçim ekler/çıkarır, elle yazılan ad korunur, benzer adlar karışmaz', () => {
    const db = { exams: [] };
    E.ensureClassroomPlannerData(db);
    assert.equal(Y.yerDegistir(db, 'Belirtilmedi', 'cls_d1', true), 'Derslik 1');
    assert.equal(Y.yerDegistir(db, 'D1 + Uzay Salonu X', 'cls_d3', true), 'D1 + Uzay Salonu X + Derslik 3');
    assert.equal(Y.yerDegistir(db, 'D1 + Uzay Salonu X', 'cls_d1', false), 'Uzay Salonu X');
    assert.deepEqual(Y.yerCoz(db, 'D1 + Uzay Salonu X'), { idler: ['cls_d1'], ek: ['Uzay Salonu X'] });
    assert.equal(Y.ayniDerslik(db, 'D1', 'Amfi II + Derslik 1'), true);
    assert.equal(Y.ayniDerslik(db, 'Derslik 1', 'Derslik 10'), false);
    assert.equal(Y.ayniDerslik(db, 'Belirtilmedi', '-'), false);
});

test('Düzenlenen kayıt kendi dersliğini kapatmaz', () => {
    const db = { exams: [{ id: 7, name: 'MATH 111', date: '2099-01-08', time: '10:00', duration: 90, location: 'Derslik 1' }] };
    E.ensureClassroomPlannerData(db);
    const q = { tarih: '2099-01-08', saat: '10:30', sure: 60 };
    assert.equal(Y.doluHaftalar(db, q, ['cls_d1'], 1).length, 1);
    assert.equal(Y.doluHaftalar(Y.kayitsiz(db, 'exam', '7'), q, ['cls_d1'], 1).length, 0);
    assert.equal(db.exams.length, 1);
});

test('Derslik takvimine eklenen ders/seminerin türü seçilir ya da elle yazılır ve saklanır', () => {
    const oku = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
    const yardim = oku('derslik_yardim.js'), plan = oku('derslik_planlama.js');
    for (const src of [yardim, plan]) for (const tur of ['Lisans dersi', 'Lisansüstü dersi', 'Seminer']) assert.ok(src.includes(`<option value="${tur}">`), tur);
    assert.equal((yardim.match(/tur: tDeger\('te-kayit-tur'\)/g) || []).length, 3, 'tek sefer, haftalık ve düzenleme');
    assert.match(plan, /tur: w\.tur \|\| ''/);
    assert.match(plan, /tur: b\.tur \|\| ''/);
});