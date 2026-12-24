/**
 * Derslik planlama geliştirmeleri: hata düzeltmeleri + yeni özellikler (derslik_planlama.js).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOT } = require('./harness');
const DP = require(path.join(ROOT, 'derslik_planlama.js'));

const room = (id, name, capacity, extra = {}) => ({ id, name, building: 'B', floor: 'Z', capacity, aliases: [], active: true, ...extra });
const settings = { dayStart: '09:00', dayEnd: '12:15', bufferMinutes: 15, minGapMinutes: 45 };

test('Hata: noktalı tarih (11.12.2026) saat sanılmaz', () => {
    const [b] = DP.parseExternalOccupancyText('11.12.2026 09:00-10:30 Matematik MATH 101 Merkez Amfi 1');
    assert.equal(b.date, '2026-12-11');
    assert.equal(b.time, '09:00');
    assert.equal(b.duration, 90);
    const [c] = DP.parseExternalOccupancyText('2026-12-11 14.30 Fizik PHYS 101 Merkez Amfi 2');
    assert.equal(c.time, '14:30');
});

test('Hata: süresiz sınav doluluk hesabında da 90 dk sayılır', () => {
    const db = { exams: [{ id: 1, date: '2026-12-14', time: '10:00', location: 'Derslik 1' }], classrooms: [room('d1', 'Derslik 1', 50)], classroomPlannerSettings: settings };
    const { byRoomId } = DP.getBusyBlocksForDate(db, '2026-12-14');
    const b = byRoomId.get('d1')[0];
    assert.equal(b.endMin - b.startMin, DP.DEFAULT_EXAM_MINUTES);
    assert.equal(DP.DEFAULT_EXAM_MINUTES, 90);
});

test('Hata: yerel tarih (UTC kayması yok)', () => {
    assert.equal(DP.todayLocalISO(new Date(2026, 11, 11, 0, 30)), '2026-12-11');
    assert.equal(DP.todayLocalISO(new Date(2026, 11, 11, 23, 59)), '2026-12-11');
});

test('Eşleşmeyen konum adları listelenir ve toplu kapasite uygulanır', () => {
    const db = {
        classrooms: [room('z02', 'Elektronik Müh. Z02', null)],
        exams: [{ id: 1, date: '2026-12-14', time: '10:00', location: 'Z05' }],
        externalRoomBlocks: [{ id: 'x', date: '2026-12-14', time: '10:00', roomName: 'Kongre Salonu' }],
        weeklyRoomBlocks: []
    };
    const un = DP.getUnmatchedRoomTokens(db).map(u => u.token).sort();
    assert.deepEqual(un, ['Kongre Salonu', 'Z05']);

    const res = DP.applyBulkCapacities(db.classrooms, 'Z02=60, Yok=10, bozuk');
    assert.equal(res.applied.length, 1);
    assert.equal(db.classrooms[0].capacity, 60);
    assert.deepEqual(res.notFound, ['Yok=10', 'bozuk']);
});

test('Sınav düzeni oranı: %50 ile 100 kişilik salon 50 kişi alır', () => {
    assert.equal(DP.resolveRoomCapacity(room('a', 'A', 100), { seatingRatio: 0.5 }), 50);
    assert.equal(DP.resolveRoomCapacity(room('a', 'A', 100, { examCapacity: 70 }), { seatingRatio: 0.5 }), 70);
    const db = { exams: [], classrooms: [room('a', 'Derslik 1', 100)], classroomPlannerSettings: { ...settings, seatingRatio: 0.5 } };
    const res = DP.autoPlaceExamsIntoGaps(db, [{ id: 'e', name: 'MATH 101', capacity: 60, duration: 90, year: 1 }], { startDate: '2026-12-14', endDate: '2026-12-14', allowMultiRoom: false });
    assert.equal(res.placements.length, 0, '60 kişi 50 kişilik sınav düzenine sığmaz');
    assert.match(res.unplaced[0].reason, /sığmıyor|bulunamadı/);
});

test('Özellik uyumu: lab gerektiren sınav labsız derslike yerleşmez', () => {
    const db = { exams: [], classrooms: [room('a', 'Derslik 1', 60), room('l', 'Lab 1', 60, { features: ['lab'] })], classroomPlannerSettings: settings };
    const res = DP.autoPlaceExamsIntoGaps(db, [{ id: 'e', name: 'CSE 101', capacity: 40, duration: 90, year: 1, requiresLab: true }], { startDate: '2026-12-14', endDate: '2026-12-14' });
    assert.equal(res.placements.length, 1);
    assert.equal(res.placements[0].rooms[0].id, 'l');
});

test('Ortak öğrenci verisi: courseConflicts olan dersler aynı saate konmaz', () => {
    const db = {
        exams: [{ id: 1, name: 'MATH 101', code: 'MATH101', date: '2026-12-14', time: '09:00', duration: 90, location: 'Derslik 1' }],
        classrooms: [room('a', 'Derslik 1', 60), room('b', 'Derslik 2', 60)],
        courseConflicts: [{ a: 'MATH101', b: 'PHYS101', count: 25 }],
        classroomPlannerSettings: settings
    };
    const cand = { id: 'p', name: 'PHYS 101', code: 'PHYS101', capacity: 40, duration: 90, year: 'Servis' };
    const c = DP.checkScheduleConflicts(db, cand, '2026-12-14', 9 * 60, 10 * 60 + 30);
    assert.equal(c.studentConflicts.length, 1);
    const res = DP.autoPlaceExamsIntoGaps(db, [cand], { startDate: '2026-12-14', endDate: '2026-12-14' });
    assert.equal(res.placements.length, 1);
    const p = res.placements[0];
    assert.ok(p.endMin <= 9 * 60 || p.startMin >= 10 * 60 + 30, `ortak öğrencili ders çakışan saate konmamalı (${p.time})`);
});

test('Öğrenci yükü: aynı gün ve komşu gün sınavları sayılır', () => {
    const db = {
        exams: [
            { id: 1, name: 'MATH 201', code: 'MATH201', date: '2026-12-14', time: '09:00', year: 2 },
            { id: 2, name: 'PHYS 201', code: 'PHYS201', date: '2026-12-15', time: '09:00', year: 2 },
            { id: 3, name: 'CHEM 101', code: 'CHEM101', date: '2026-12-14', time: '09:00', year: 1 }
        ]
    };
    const load = DP.computeStudentLoad(db, { id: 9, name: 'ENG 202', code: 'ENG202', year: 2 }, '2026-12-14');
    assert.equal(load.sameDay, 1);
    assert.equal(load.adjacentDay, 1);
});

test('Gözetmen ihtiyacı tahmini ve müsait gözetmen uyarısı', () => {
    const rooms = [room('a', 'A', 80), room('b', 'B', 80), room('c', 'C', 80)];
    assert.equal(DP.estimateProctorNeed(rooms.slice(0, 1), 40), 1);
    assert.ok(DP.estimateProctorNeed(rooms, 200) >= 4);
    const db = { exams: [], classrooms: [room('a', 'Derslik 1', 80)], classroomPlannerSettings: settings };
    const res = DP.autoPlaceExamsIntoGaps(db, [{ id: 'e', name: 'MATH 101', capacity: 70, duration: 90, year: 1 }],
        { startDate: '2026-12-14', endDate: '2026-12-14', countAvailableProctors: () => 0 });
    assert.equal(res.placements[0].proctorShortage, true);
    assert.ok(res.placements[0].warnings.some(w => /Gözetmen riski/.test(w)));
});

test('Onarım: yerleşemeyen sınav için başka sınav kaydırılarak yer açılır', () => {
    const db = {
        exams: [],
        classrooms: [room('r0', 'Derslik 1', 40), room('r1', 'Derslik 2', 80)],
        classroomPlannerSettings: settings
    };
    const exams = [
        { id: 'e0', name: 'MATH 101 X', capacity: 70, duration: 90, year: 2 },
        { id: 'e1', name: 'MATH 201 X', capacity: 30, duration: 90, year: 2 },
        { id: 'e2', name: 'MATH 301 X', capacity: 100, duration: 90, year: 2 },
        { id: 'e3', name: 'MATH 401 X', capacity: 70, duration: 90, year: 1 }
    ];
    const opts = { startDate: '2026-12-14', endDate: '2026-12-14', allowMultiRoom: false };
    const noRepair = DP.autoPlaceExamsIntoGaps(JSON.parse(JSON.stringify(db)), exams, { ...opts, repair: false });
    const withRepair = DP.autoPlaceExamsIntoGaps(JSON.parse(JSON.stringify(db)), exams, opts);
    assert.ok(withRepair.summary.placedCount > noRepair.summary.placedCount);
    assert.ok(withRepair.summary.repairedCount >= 1);

    // Çift rezervasyon yok: aynı derslikte çakışan iki yerleşim olmamalı
    const slots = [];
    withRepair.placements.forEach(p => p.rooms.forEach(r => slots.push({ room: r.id, s: p.startMin, e: p.endMin })));
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
        if (slots[i].room === slots[j].room) assert.ok(slots[i].e <= slots[j].s || slots[j].e <= slots[i].s, 'çakışma');
    }
});

test('Kilitli sınavlar atlanır; senaryolar üç strateji üretir', () => {
    const db = { exams: [], classrooms: [room('a', 'Derslik 1', 80), room('b', 'Derslik 2', 80)], classroomPlannerSettings: settings };
    const exams = [
        { id: 'e1', name: 'MATH 101', capacity: 50, duration: 90, year: 1, locked: true },
        { id: 'e2', name: 'MATH 201', capacity: 50, duration: 90, year: 2 }
    ];
    const res = DP.autoPlaceExamsIntoGaps(db, exams, { startDate: '2026-12-14', endDate: '2026-12-15' });
    assert.equal(res.skipped.length, 1);
    assert.equal(res.placements.length, 1);

    const sc = DP.generateScenarios(db, exams, { startDate: '2026-12-14', endDate: '2026-12-16' });
    assert.deepEqual(sc.map(s => s.id), ['balanced', 'compact', 'student']);
    sc.forEach(s => assert.equal(s.result.summary.placedCount, 1));
});

test('Isı haritası: gün × derslik doluluk ve kritik günler', () => {
    const db = {
        exams: [
            { id: 1, name: 'A', date: '2026-12-14', time: '09:00', duration: 180, location: 'Derslik 1' }
        ],
        classrooms: [room('a', 'Derslik 1', 60)],
        classroomPlannerSettings: { ...settings, dayStart: '09:00', dayEnd: '12:00' }
    };
    const hm = DP.getOccupancyHeatmap(db, '2026-12-14', '2026-12-15');
    assert.equal(hm.dates.length, 2);
    assert.equal(hm.rows[0].cells[0].pct, 100);
    assert.equal(hm.rows[0].cells[1].pct, 0);
    assert.deepEqual(hm.criticalDates, ['2026-12-14']);
});

test('Haftalık plan: rutin ders + sınav + dış doluluk aynı haftada derslik bazında birleşir', () => {
    const db = {
        classrooms: [room('a', 'Derslik 1', 60), room('b', 'Derslik 2', 60)],
        // 2026-12-14 Pazartesi
        weeklyRoomBlocks: [{ id: 'w', roomName: 'Derslik 1', dayOfWeek: 1, startTime: '09:00', endTime: '10:00', title: 'MATH 101', validFrom: '2026-12-01', validTo: '2027-01-15' }],
        exams: [{ id: 1, name: 'PHYS 101', date: '2026-12-16', time: '10:00', duration: 90, location: 'Derslik 1' }],
        externalRoomBlocks: [{ id: 'x', roomName: 'Derslik 1', date: '2026-12-17', time: '13:00', duration: 90, title: 'Dış' }],
        classroomPlannerSettings: { ...settings, dayStart: '09:00', dayEnd: '18:00' }
    };
    const wk = DP.getWeekOccupancy(db, '2026-12-16');   // haftanın ortasındaki bir gün
    assert.equal(wk.weekStart, '2026-12-14');
    assert.equal(wk.rooms.length, 1, 'bloğu olmayan derslik gizlenir');
    const r = wk.rooms[0];
    assert.equal(r.room.id, 'a');
    assert.deepEqual(r.days.map(d => d.blocks.map(b => b.kind)).slice(0, 4), [['weekly'], [], ['exam'], ['external']]);
    assert.equal(r.totalBlocks, 3);
    assert.equal(DP.getWeekOccupancy(db, '2026-12-16', { allRooms: true }).rooms.length, 2);
    // Ders süresi dışındaki hafta: rutin ders geçerlilik dışı -> boş
    assert.equal(DP.getWeekOccupancy(db, '2027-02-10').rooms.length, 0);
});

test('Haftalık plan: aynı odada üst üste binen bloklar çakışma olarak işaretlenir', () => {
    const db = {
        classrooms: [room('a', 'Derslik 1', 60)],
        weeklyRoomBlocks: [{ id: 'w', roomName: 'Derslik 1', dayOfWeek: 1, startTime: '09:00', endTime: '10:30', title: 'MATH 101 (1. sınıf)', validFrom: '2026-12-01', validTo: '2027-01-15' }],
        exams: [{ id: 1, name: 'PHYS 101', date: '2026-12-14', time: '10:00', duration: 90, location: 'Derslik 1', lecturer: 'Ali Hoca' }],
        classroomPlannerSettings: { ...settings, dayStart: '08:00', dayEnd: '18:00' }
    };
    const wk = DP.getWeekOccupancy(db, '2026-12-14');
    assert.equal(wk.overlapTotal, 1);
    assert.ok(wk.rooms[0].days[0].blocks.every(b => b.conflict));
    // filtre: hoca adı ve sınıf düzeyi
    assert.equal(DP.filterWeekOccupancy(wk, { text: 'ali' }).rooms[0].totalBlocks, 1);
    assert.equal(DP.filterWeekOccupancy(wk, { year: '1' }).rooms[0].totalBlocks, 2, 'PHYS 101 kodundan 1. sınıf çıkarılır');
    assert.equal(DP.filterWeekOccupancy(wk, { year: '3' }).rooms.length, 0);
    assert.equal(DP.filterWeekOccupancy(wk, { text: 'yok yok' }).rooms.length, 0);
});

test('Sınav döneminde rutin dersler dolu sayılmaz; süresiz bloklara toplu geçerlilik atanır', () => {
    const db = {
        classrooms: [room('a', 'Derslik 1', 60)],
        weeklyRoomBlocks: [{ id: 'w', roomName: 'Derslik 1', dayOfWeek: 1, startTime: '09:00', endTime: '10:00', title: 'Ders' }],
        classroomPlannerSettings: { ...settings, examPeriodStart: '2026-12-14', examPeriodEnd: '2026-12-25', suspendWeeklyInExamPeriod: true }
    };
    assert.equal(DP.countUnlimitedWeekly(db), 1);
    assert.equal(DP.getBusyBlocksForDate(db, '2026-12-14').byRoomId.get('a').length, 0, 'final haftasında gizli');
    assert.equal(DP.getBusyBlocksForDate(db, '2026-12-07').byRoomId.get('a').length, 1, 'dönem öncesi dolu');
    assert.equal(DP.setWeeklyValidityBulk(db, '2026-09-28', '2027-01-08'), 1);
    assert.equal(DP.countUnlimitedWeekly(db), 0);
    assert.equal(db.weeklyRoomBlocks[0].validTo, '2027-01-08');
});

test('Dönem kopyalama: yeni tarih aralığına kopyalar, tekrar atlar', () => {
    const db = { weeklyRoomBlocks: [{ id: 'w', roomName: 'Derslik 1', dayOfWeek: 2, startTime: '09:00', endTime: '10:00', title: 'Ders', validFrom: '2026-09-28', validTo: '2027-01-08' }] };
    const r1 = DP.cloneWeeklyBlocks(db, { fromValidFrom: '2026-09-28', fromValidTo: '2027-01-08', newFrom: '2027-02-15', newTo: '2027-06-04', term: '2027 Bahar' });
    assert.equal(r1.added, 1);
    assert.equal(db.weeklyRoomBlocks.length, 2);
    assert.equal(db.weeklyRoomBlocks[1].term, '2027 Bahar');
    const r2 = DP.cloneWeeklyBlocks(db, { fromValidFrom: '2026-09-28', fromValidTo: '2027-01-08', newFrom: '2027-02-15', newTo: '2027-06-04' });
    assert.equal(r2.added, 0);
    assert.equal(r2.skipped, 1);
    assert.ok(DP.cloneWeeklyBlocks(db, { newFrom: '2027-06-01', newTo: '2027-05-01' }).error);
});

test('Boş derslik arama: kapasite ve saat uygunluğu, en az israf önde', () => {
    const db = {
        classrooms: [room('a', 'Derslik 1', 60), room('b', 'Derslik 2', 120), room('c', 'Derslik 3', 80)],
        exams: [{ id: 1, date: '2026-12-14', time: '10:00', duration: 90, location: 'Derslik 3' }],
        classroomPlannerSettings: { ...settings, dayStart: '08:00', dayEnd: '18:00' }
    };
    const res = DP.findFreeRooms(db, '2026-12-14', 10 * 60, 11 * 60 + 30, 50);
    assert.deepEqual(res.map(r => r.room.id), ['a', 'b'], 'dolu oda yok, israf az olan önde');
    assert.equal(DP.findFreeRooms(db, '2026-12-14', 10 * 60, 11 * 60 + 30, 100).length, 1);
});

test('Bina mesafesi: gözetmenin bina geçişine yetişmeyen ardışık sınav uyarılır', () => {
    const dist = DP.parseBuildingDistances('Bina A|Bina B=10');
    assert.equal(dist['Bina B|Bina A'], 10);
    const db = {
        classrooms: [room('a', 'Derslik 1', 60, { building: 'Bina A' }), room('b', 'Derslik 2', 60, { building: 'Bina B' })],
        exams: [{ id: 1, name: 'X', date: '2026-12-14', time: '09:00', duration: 90, location: 'Derslik 1', proctorIds: [7] }],
        buildingDistances: dist
    };
    const cand = { id: 2, name: 'Y', proctorIds: [7] };
    const rb = db.classrooms[1];
    // 10:30'da biten sınavdan 5 dk sonra, başka binada
    assert.equal(DP.findTravelConflicts(db, cand, '2026-12-14', 10 * 60 + 35, 12 * 60, [rb]).length, 1);
    assert.equal(DP.findTravelConflicts(db, cand, '2026-12-14', 10 * 60 + 45, 12 * 60, [rb]).length, 0);
});

test('Geçmiş tercih ve mevcut tahmini: aynı ders önceki derslik / sayıyı hatırlar', () => {
    const db = {
        classrooms: [room('a', 'Derslik 1', 90), room('b', 'Derslik 2', 90)],
        exams: [{ id: 1, name: 'MATH 101 Vize', code: 'MATH101', date: '2026-11-02', time: '10:00', duration: 90, location: 'Derslik 2', capacity: 85 }],
        classroomPlannerSettings: settings
    };
    const cand = { id: 'n', name: 'MATH 101 Final', code: 'MATH101', duration: 90, year: 1 };
    assert.deepEqual([...DP.getPreviousRoomsForCourse(db, cand)], ['b']);
    assert.equal(DP.estimateEnrollment(db, cand), 85);
    const res = DP.autoPlaceExamsIntoGaps(db, [cand], { startDate: '2026-12-14', endDate: '2026-12-14' });
    assert.equal(res.placements[0].neededCap, 85, 'mevcut otomatik tahmin edildi');
    assert.equal(res.placements[0].rooms[0].id, 'b', 'önceki derslik tercih edildi');
});

test('Haftalık birleşik görünüm: çok derslikli sınav tek blok, aynı saattekiler yan yana', () => {
    const b = (id, s, e) => ({ kind: 'exam', id, startMin: s, endMin: e });
    const gun = (l) => [{ blocks: l }, null, null, null, null, null, null];
    const g = DP.mergeWeekRooms([
        { room: { name: 'D1' }, days: gun([b(1, 600, 700), b(3, 700, 760)]) },
        { room: { name: 'D3' }, days: gun([b(1, 600, 700), b(2, 630, 690)]) }
    ])[0];
    assert.deepEqual(g.map(x => [x.id, x.odalar.join('+'), x.serit, x.seritSayisi]), [[1, 'D1+D3', 0, 2], [2, 'D3', 1, 2], [3, 'D1', 0, 1]]);
});
