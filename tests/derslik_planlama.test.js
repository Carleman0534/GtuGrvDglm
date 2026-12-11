/**
 * Akıllı Derslik & Boşluk Planlama Sistemi testleri (derslik_planlama.js).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');
const DP = require(path.join(ROOT, 'derslik_planlama.js'));

test('parseLocationTokens: çoklu derslik ve bina ön eklerini doğru ayırır', () => {
    assert.deepEqual(DP.parseLocationTokens('Derslik 1 / Derslik 3'), ['Derslik 1', 'Derslik 3']);
    assert.deepEqual(
        DP.parseLocationTokens('Elektronik Müh. Z02+Z03+Z09 (Ek bilgilendirme yapılacaktır)'),
        ['Elektronik Müh. Z02', 'Elektronik Müh. Z03', 'Elektronik Müh. Z09']
    );
    assert.deepEqual(DP.parseLocationTokens('Merkez Amfiler'), []);
    assert.deepEqual(DP.parseLocationTokens('Belirtilmedi'), []);
    assert.deepEqual(DP.parseLocationTokens('-'), []);
});

test('getRoomGapsForDate: sınavlar, dış doluluklar ve haftalık rutin bloklardan boşlukları çıkarır', () => {
    const db = {
        classrooms: [
            { id: 'ma1', name: 'Merkez Amfi 1', building: 'Merkez Amfiler', capacity: 120, aliases: ['Amfi 1'], active: true },
            { id: 'd1', name: 'Derslik 1', building: 'Matematik', capacity: 60, aliases: [], active: true }
        ],
        exams: [
            { id: 1, name: 'MATH 111 - Analiz I', date: '2026-11-16', time: '10:00', duration: 90, location: 'Amfi 1' }
        ],
        externalRoomBlocks: [
            { id: 'ext1', roomName: 'Merkez Amfi 1', date: '2026-11-16', time: '14:00', duration: 90, title: 'FİZİK 101' }
        ],
        weeklyRoomBlocks: [
            // 2026-11-16 Pazartesi (1)
            { id: 'wk1', roomName: 'Derslik 1', dayOfWeek: 1, startTime: '09:00', endTime: '12:00', title: 'Rutin Ders' }
        ],
        classroomPlannerSettings: { dayStart: '08:30', dayEnd: '20:00', bufferMinutes: 15, minGapMinutes: 45 }
    };

    const res = DP.getRoomGapsForDate(db, '2026-11-16');
    const ma1 = res.classrooms.find(c => c.room.id === 'ma1');
    const d1 = res.classrooms.find(c => c.room.id === 'd1');

    // Merkez Amfi 1: 08:30-09:45 (75 dk), 11:45-13:45 (120 dk), 15:45-20:00 (255 dk)
    assert.equal(ma1.gaps.length, 3);
    assert.deepEqual(ma1.gaps.map(g => [DP.minsToTime(g.startMin), DP.minsToTime(g.endMin)]), [
        ['08:30', '09:45'],
        ['11:45', '13:45'],
        ['15:45', '20:00']
    ]);

    // Derslik 1: 08:30-08:45 (15 dk < 45 dk atlanır), 12:15-20:00 (465 dk)
    assert.equal(d1.gaps.length, 1);
    assert.equal(DP.minsToTime(d1.gaps[0].startMin), '12:15');
    assert.equal(DP.minsToTime(d1.gaps[0].endMin), '20:00');
});

test('recommendExamsForGap: süreye, kapasiteye ve sınıf düzeyi çakışmasına göre sıralar', () => {
    const db = {
        classrooms: [
            { id: 'z02', name: 'Elektronik Müh. Z02', building: 'Elektronik Müh.', floor: 'Zemin', capacity: 55, active: true },
            { id: 'z03', name: 'Elektronik Müh. Z03', building: 'Elektronik Müh.', floor: 'Zemin', capacity: 55, active: true },
            { id: 'ma1', name: 'Merkez Amfi 1', building: 'Merkez Amfiler', floor: 'Zemin', capacity: 120, active: true }
        ],
        courseCatalog: [
            { code: 'MAT 211', name: 'Analiz III', year: 2 },
            { code: 'MAT 213', name: 'Diferansiyel Denklemler', year: 2 },
            { code: 'MAT 311', name: 'Soyut Cebir', year: 3 }
        ],
        exams: [
            // Aynı saatte başka bir 2. sınıf sınavı Merkez Amfi 1'de var
            { id: 10, name: 'MAT 211 - Analiz III', date: '2026-11-17', time: '13:30', duration: 90, location: 'Merkez Amfi 1', capacity: 90 }
        ],
        externalRoomBlocks: [],
        weeklyRoomBlocks: []
    };

    const gap = { roomId: 'z02', date: '2026-11-17', startMin: 13 * 60 + 30, endMin: 16 * 60, duration: 150 };
    const candidates = [
        { id: 101, name: 'MAT 311 - Soyut Cebir', capacity: 48, duration: 90 },     // 3. sınıf, tek oda Z02'ye ideal sığar
        { id: 102, name: 'MAT 213 - Diferansiyel Denklemler', capacity: 50, duration: 90 }, // 2. sınıf çakışmalı!
        { id: 103, name: 'MAT 305 - Uzun Sınav', capacity: 50, duration: 180 },    // 180 dk > 150 dk boşluk (elenmeli)
        { id: 104, name: 'MAT 401 - Büyük Ders', capacity: 95, duration: 90 }       // Z02 + Z03 birleştirme ile sığmalı!
    ];

    const recs = DP.recommendExamsForGap(db, gap, candidates, { allowMultiRoom: true, avoidSameYearConflict: true });
    assert.equal(recs.some(r => r.exam.id === 103), false, 'süreyi aşan sınav önerilmemeli');
    assert.equal(recs[0].exam.id, 101, 'çakışmasız ve ideal doluluklu 3. sınıf sınavı birinci olmalı');
    assert.equal(recs[0].feasible, true);

    const comboRec = recs.find(r => r.exam.id === 104);
    assert.ok(comboRec, '95 kişilik sınav aynı binadaki Z02 + Z03 birleştirilerek önerilmeli');
    assert.equal(comboRec.rooms.length, 2);
    assert.equal(comboRec.feasible, true);

    const conflictRec = recs.find(r => r.exam.id === 102);
    assert.ok(conflictRec);
    assert.equal(conflictRec.feasible, false, '2. sınıf çakışması varsa uygun değil işaretlenmeli');
});

test('autoPlaceExamsIntoGaps: dersliksiz ve çoklu sınıf gerektiren sınavları boşluklara otomatik yerleştirir', () => {
    const db = {
        classrooms: [
            { id: 'ma1', name: 'Merkez Amfi 1', building: 'Merkez Amfiler', floor: 'Zemin', capacity: 120, active: true },
            { id: 'z02', name: 'Elektronik Müh. Z02', building: 'Elektronik Müh.', floor: 'Zemin', capacity: 55, active: true },
            { id: 'z03', name: 'Elektronik Müh. Z03', building: 'Elektronik Müh.', floor: 'Zemin', capacity: 55, active: true },
            { id: 'd1', name: 'Derslik 1', building: 'Matematik', floor: '1. Kat', capacity: 60, active: true }
        ],
        courseCatalog: [
            { code: 'MAT 111', name: 'Analiz I', year: 1 },
            { code: 'MAT 113', name: 'Lineer Cebir I', year: 1 },
            { code: 'MAT 211', name: 'Analiz III', year: 2 }
        ],
        exams: [
            // 16 Kasım 09:30'da Merkez Amfi 1 dolu ve 1. sınıf dersi var
            { id: 1, name: 'MAT 111 - Analiz I', date: '2026-11-16', time: '09:30', duration: 90, location: 'Merkez Amfi 1', capacity: 110 }
        ],
        externalRoomBlocks: [],
        weeklyRoomBlocks: []
    };

    const targets = [
        // 1. sınıf: 09:30'a konmamalı (MAT 111 ile çakışır), 105 kişi için Z02+Z03 veya başka slot seçmeli
        { id: 'q1', name: 'MAT 113 - Lineer Cebir I', capacity: 105, duration: 90, date: '2026-11-16' },
        // 2. sınıf: 45 kişi, Derslik 1 veya Z02'ye yerleşebilir
        { id: 'q2', name: 'MAT 211 - Analiz III', capacity: 45, duration: 90, date: '2026-11-16' }
    ];

    const plan = DP.autoPlaceExamsIntoGaps(db, targets, {
        startDate: '2026-11-16',
        endDate: '2026-11-16',
        allowMultiRoom: true,
        avoidSameYearConflict: true
    });

    assert.equal(plan.summary.placedCount, 2);
    assert.equal(plan.summary.unplacedCount, 0);

    const p1 = plan.placements.find(p => p.exam.id === 'q1');
    assert.notEqual(p1.time, '09:30', 'MAT 113, aynı 1. sınıf sınavı MAT 111 ile çakışan 09:30 saatine konmamalı');
    assert.ok(p1.totalCap >= 105);

    const p2 = plan.placements.find(p => p.exam.id === 'q2');
    assert.ok(p2.totalCap >= 45);
});

test('parseExternalOccupancyText: TBF servis metninden dış bölüm doluluklarını ayrıştırır', () => {
    const sample = `
        Fizik 26 ENG 111 English for Business Life Vize 23 Kasım 2026 Pazartesi 18:15 Merkez Amfi 1 Öğr. Gör. Zeynep
        Kimya 32 TUR 101 Turkish I Vize 25 Kasım 2026 Çarşamba 18:15 Merkez Amfi 2 Öğr. Gör. Benan
    `;
    const blocks = DP.parseExternalOccupancyText(sample);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].date, '2026-11-23');
    assert.equal(blocks[0].time, '18:15');
    assert.equal(blocks[0].roomName, 'Merkez Amfi 1');
    assert.equal(blocks[1].date, '2026-11-25');
    assert.equal(blocks[1].roomName, 'Merkez Amfi 2');
});

test('Entegrasyon: logic.js + derslik_planlama.js harness içinde hatasız yüklenir', () => {
    const app = createApp({
        now: NOW,
        files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'final_forecast_engine.js', 'derslik_planlama.js']
    });
    app.setDB(buildFixture());
    assert.equal(app.run('typeof window.DerslikPlanlamaEngine'), 'object');
    assert.equal(app.run('typeof window.renderClassroomPlanner'), 'function');
    const gapCount = app.run(`
        DerslikPlanlamaEngine.ensureClassroomPlannerData(DB);
        DerslikPlanlamaEngine.getRoomGapsForDate(DB, '2026-11-10').classrooms.length;
    `);
    assert.ok(gapCount >= 10);
});

// ---- Gönderim öncesi düzeltmeler ----
test('Varsayılan derslikler: uydurma kapasite yok; "Amfi 2 / Amfi II / Amfi2" İşletme Fakültesi Amfi 2', () => {
    const E = require('../derslik_planlama.js');
    assert.ok(E.DEFAULT_CLASSROOMS.every(r => r.capacity === null), 'kapasiteler yönetici tarafından girilir');
    const db = { exams: [] };
    E.ensureClassroomPlannerData(db);
    const ad = (t) => (E.matchClassroom(t, db.classrooms) || {}).name || null;
    ['Amfi 2', 'Amfi II', 'Amfi2'].forEach(t => assert.equal(ad(t), 'İşletme Fakültesi Amfi 2', t));
    assert.equal(ad('Merkez Amfi 2'), 'Merkez Amfi 2', 'Merkez Amfi 2 ayrı derslik');
    assert.equal(ad('MA2'), 'Merkez Amfi 2');
    // Keşfedilen dersliğe tahmini kapasite yazılmaz
    const k = E.discoverClassroomsFromExams({ exams: [{ location: 'Kongre Merkezi' }], classrooms: db.classrooms });
    assert.ok(k.length === 1 && k[0].capacity === null);
    // Kapasitesi girilmeyen derslik çoklu derslik önerisine katılmaz
    assert.deepEqual(E.findMultiRoomCombinations([{ id: 'a', capacity: null }, { id: 'b', capacity: null }], 40), []);
});

test('Derslik bekleyen sınavlar: "Ortak / Havuz Sınavı" ve not yazılmış konumlar dahil, geçmiş sınavlar hariç', () => {
    const E = require('../derslik_planlama.js');
    ['Ortak / Havuz Sınavı', 'dışardan gözet.ve derslik isteyelim', 'Belirtilmedi', '-'].forEach(t => assert.equal(E.isGenericLocation(t), true, t));
    ['Derslik 1', 'Amfi II + D1', 'Merkez Amfi 2'].forEach(t => assert.equal(E.isGenericLocation(t), false, t));
    const db = { exams: [
        { id: 1, name: 'Geçmiş', date: '2020-01-06', time: '09:30', duration: 90, location: 'Belirtilmedi' },
        { id: 2, name: 'MATH 115', date: '2099-01-05', time: '13:30', duration: 90, capacity: 197, location: 'Ortak / Havuz Sınavı' },
        { id: 3, name: 'Yerli', date: '2099-01-06', time: '09:30', duration: 90, capacity: 30, location: 'Derslik 1' },
        { id: 4, name: 'Görev', date: '2099-01-06', time: '09:30', duration: 60, location: 'Belirtilmedi', isNonExam: true }
    ] };
    E.ensureClassroomPlannerData(db);
    assert.deepEqual(E.getUnplacedOrConflictingExams(db).map(e => e.id), [2]);
});

test('Derslik 1–4 İşletme Fakültesi binasında; tarayıcıda kalmış eski varsayılan düzeltilir', () => {
    const E = require('../derslik_planlama.js');
    const db = { exams: [] };
    E.ensureClassroomPlannerData(db);
    ['Derslik 1', 'D3', 'İşletme Derslik 2', 'İşletme Fakültesi Derslik 4'].forEach(t => {
        const r = E.matchClassroom(t, db.classrooms);
        assert.ok(r && r.building === 'İşletme Fakültesi', t);
    });
    // Aynı bina: Amfi 2 ile Derslik 1 birlikte önerilebilir
    assert.equal(E.matchClassroom('Amfi 2', db.classrooms).building, 'İşletme Fakültesi');
    const eski = { exams: [], classrooms: [{ id: 'cls_d1', name: 'Derslik 1', building: 'Temel Bilimler / Matematik', capacity: 60, aliases: ['D1'] }] };
    E.ensureClassroomPlannerData(eski);
    assert.equal(eski.classrooms[0].building, 'İşletme Fakültesi');
    assert.equal(eski.classrooms[0].capacity, 60, 'girilmiş kapasite korunur');
});
