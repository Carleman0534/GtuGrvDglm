const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');

test('Kayıt türü: gruplar, elle yazılanı hatırlama, koddan öneri ve lisansüstü tahmini', () => {
    const E = require(path.join(ROOT, 'derslik_planlama.js'));
    const db = {
        weeklyRoomBlocks: [
            { id: 1, title: 'MATH 545 - Cebir' }, { id: 2, title: 'MAT 111 Ders' }, { id: 3, title: 'Bölüm toplantısı' },
            { id: 4, title: 'Savunma', tur: 'Tez savunması' }, { id: 5, title: 'MATH 601', tur: 'Seminer' }
        ],
        externalRoomBlocks: [{ id: 6, title: 'ENG 111 Vize', source: 'manuel' }, { id: 7, title: 'FIZ 102', source: 'pdf' }]
    };
    assert.deepEqual(E.turSecenekleri(db), ['Lisans dersi', 'Lisansüstü dersi', 'Seminer', 'Tez savunması']);
    assert.deepEqual(E.turOnerileri(db).map(x => [x.ad, x.tur]), [['MATH 545 - Cebir', 'Lisansüstü dersi'], ['MAT 111 Ders', 'Lisans dersi']]);
    assert.deepEqual([{ kind: 'exam' }, { tur: 'Seminer' }, { tur: 'Tez savunması' }, {}].map(E.turGrubu), ['sinav', 'seminer', 'diger', 'yok']);

    const TP = require(path.join(ROOT, 'donem_hazirlik.js'));
    const ders = (title, tur) => ({ title, tur, dayOfWeek: 1, startTime: '09:00', endTime: '12:00' });
    const r = TP.lisansustuTahmini({
        weeklyRoomBlocks: [ders('Topoloji', 'Lisansüstü dersi'), ders('MATH 545', 'Seminer'), ders('MATH 511')],
        constraints: { Ali: [{ day: 1, start: '09:00', end: '12:00', neden: 'lisansustu' }] }
    }, '2026-10-01');
    assert.deepEqual(r[0].adaylar.map(a => a.ders).sort(), ['MATH 511', 'Topoloji']);
});

test('Dersler dönem boyunca haftalık: dönem bulunur, hafta sayısı ve ilk ders günü hesaplanır', () => {
    const Y = require(path.join(ROOT, 'derslik_yardim.js'));
    const db = { classroomPlannerSettings: { academicFrom: '2027-02-08', academicTo: '2027-05-14' } };
    assert.deepEqual(Y.donemBul(db, '2027-03-02'), { bas: '2027-02-08', bit: '2027-05-14' });
    assert.deepEqual(Y.donemBul(db, '2027-01-20'), { bas: '2027-02-08', bit: '2027-05-14' }, 'dönem öncesinde sıradaki dönem');
    // 2 Mart 2027 Salı: dönemin ilk salısı 9 Şubat, 14 hafta
    assert.deepEqual(Y.donemHaftalari(Y.donemBul(db, '2027-03-02'), '2027-03-02'), { ilk: '2027-02-09', hafta: 14 });
    assert.deepEqual(['Lisans dersi', 'Lisansüstü dersi', 'Seminer', 'Tez savunması', ''].map(Y.donemlikTur), [true, true, false, false, false]);
});
