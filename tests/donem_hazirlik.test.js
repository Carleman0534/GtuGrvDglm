/**
 * Dönem Hazırlık Paneli (donem_hazirlik.js): kontrol motoru, bağlantılar ve dosya yerleşimi.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./harness');
const TP = require(path.join(ROOT, 'donem_hazirlik.js'));
const DP = require(path.join(ROOT, 'derslik_planlama.js'));

const byId = (res, id) => res.items.find(i => i.id === id);
const today = '2026-12-12';

function baseDb(extra = {}) {
    return {
        staff: [{ id: 1, name: 'Arş. Gör. Ali Veli', email: 'a@x.edu', totalScore: 0, baseScore: 0 }],
        exams: [], constraints: {},
        classrooms: [{ id: 'a', name: 'Derslik 1', building: 'B', capacity: 60, active: true, aliases: [] }],
        weeklyRoomBlocks: [], externalRoomBlocks: [],
        classroomPlannerSettings: { dayStart: '08:30', dayEnd: '21:30', bufferMinutes: 15, minGapMinutes: 45 },
        ...extra
    };
}

test('Boş/yeni sistem: yedek, tarih ve ders programı eksikleri yakalanır', () => {
    const res = TP.runChecks(baseDb(), { today, DP });
    assert.equal(byId(res, 'backup').level, 'bad');
    assert.equal(byId(res, 'term-dates').level, 'bad');
    assert.equal(byId(res, 'weekly').level, 'warn');
    assert.equal(res.summary.ready, false);
    assert.ok(res.summary.todo >= TP.MANUAL_ITEMS.length);
    assert.equal(byId(res, 'backup').action.name, 'backup');
});

test('Yedek tazeliği: bugün ok, 10 gün warn, 30 gün bad', () => {
    const lvl = (d) => byId(TP.runChecks(baseDb(), { today, lastBackupDate: d }), 'backup').level;
    assert.equal(lvl('2026-12-12'), 'ok');
    assert.equal(lvl('2026-12-02'), 'warn');
    assert.equal(lvl('2026-11-12'), 'bad');
    // en yenisi geçerli: otomatik eski, elle yeni
    assert.equal(byId(TP.runChecks(baseDb(), { today, lastBackupDate: '2026-10-01', lastManualBackupDate: '2026-12-11' }), 'backup').level, 'ok');
});

test('Dönem tarihleri: eksik/ters sırada bad, tam ise ok ve kalan gün yazılır', () => {
    const mk = (ps) => baseDb({ classroomPlannerSettings: { ...baseDb().classroomPlannerSettings, ...ps } });
    assert.equal(byId(TP.runChecks(mk({ academicFrom: '2027-02-15' }), { today }), 'term-dates').level, 'bad');
    assert.equal(byId(TP.runChecks(mk({ academicFrom: '2027-06-01', academicTo: '2027-02-15', examPeriodStart: '2027-06-07', examPeriodEnd: '2027-06-20' }), { today }), 'term-dates').level, 'bad');
    const ok = TP.runChecks(mk({ academicFrom: '2027-02-15', academicTo: '2027-05-28', examPeriodStart: '2027-06-07', examPeriodEnd: '2027-06-20' }), { today });
    assert.equal(byId(ok, 'term-dates').level, 'ok');
    assert.match(byId(ok, 'term-dates').title, /65 gün/);
    assert.equal(byId(ok, 'suspend-weekly').level, 'warn', 'sınav döneminde ders gizleme kapalıysa uyarır');
});

test('Derslik: kapasitesiz derslik bad; süresiz blok ve eski dönem programı yakalanır', () => {
    const ps = { dayStart: '08:30', dayEnd: '21:30', academicFrom: '2027-02-15', academicTo: '2027-05-28', examPeriodStart: '2027-06-07', examPeriodEnd: '2027-06-20' };
    const db = baseDb({
        classrooms: [{ id: 'a', name: 'Derslik 1', capacity: null, active: true, aliases: [] }, { id: 'b', name: 'Derslik 2', capacity: 50, active: true, aliases: [] }],
        weeklyRoomBlocks: [
            { id: 'w1', roomName: 'Derslik 2', dayOfWeek: 1, startTime: '09:00', endTime: '10:00', title: 'Güz', validFrom: '2026-09-28', validTo: '2027-01-08' },
            { id: 'w2', roomName: 'Derslik 2', dayOfWeek: 2, startTime: '09:00', endTime: '10:00', title: 'Süresiz' }
        ],
        classroomPlannerSettings: ps
    });
    const res = TP.runChecks(db, { today, DP });
    assert.equal(byId(res, 'rooms').level, 'bad');
    assert.match(byId(res, 'rooms').title, /1 aktif dersliğin/);
    assert.equal(byId(res, 'unlimited').level, 'warn');
    assert.equal(byId(res, 'unlimited').action.name, 'apply-validity', 'tarihler varsa tek tıkla atanır');
    // süresiz blok yeni dönemi de kapsar -> weekly-term ok; yalnızca eski dönem kalırsa bad
    assert.equal(byId(res, 'weekly-term').level, 'ok');
    db.weeklyRoomBlocks.pop();
    assert.equal(byId(TP.runChecks(db, { today, DP }), 'weekly-term').level, 'bad');
});

test('Personel/sınav: e-postasız personel, eski dönem kısıtı, gözetmensiz sınav, eşleşmeyen derslik', () => {
    const db = baseDb({
        staff: [{ id: 1, name: 'Ali Veli', email: '' }, { id: 2, name: 'Ayşe Kaya', email: 'k@x.edu', totalScore: 50, baseScore: 0 }],
        exams: [
            { id: 1, name: 'MATH 101', date: '2027-03-01', time: '10:00', duration: 90, location: 'Z99' },
            { id: 2, name: 'Eski', date: '2026-11-01', time: '10:00', duration: 90, location: 'Derslik 1', proctorIds: [1] }
        ],
        constraints: { 'Ayrılmış Kişi': [{ day: 1, start: '09:00', end: '10:00' }] }
    });
    const res = TP.runChecks(db, { today, DP, oldTermWeekly: (n) => (n === 'Ali Veli' ? [{ day: 1 }, { day: 2 }] : []) });
    assert.equal(byId(res, 'staff-mail').level, 'warn');
    assert.match(byId(res, 'old-weekly').title, /1 kişide eski dönemden kalan 2/);
    assert.equal(byId(res, 'no-proctor').level, 'warn');
    assert.equal(byId(res, 'unmatched').level, 'warn');
    assert.equal(byId(res, 'orphan-constraints').level, 'info');
    assert.equal(byId(res, 'scores').level, 'info');
    assert.equal(byId(res, 'past-exams').level, 'info');
});

test('Elle onay maddeleri işaretlenince todo -> ok olur; her şey tamamsa ready', () => {
    const ps = { dayStart: '08:30', dayEnd: '21:30', academicFrom: '2027-02-15', academicTo: '2027-05-28', examPeriodStart: '2027-06-07', examPeriodEnd: '2027-06-20', suspendWeeklyInExamPeriod: true };
    const db = baseDb({
        classroomPlannerSettings: ps,
        weeklyRoomBlocks: [{ id: 'w', roomName: 'Derslik 1', dayOfWeek: 1, startTime: '09:00', endTime: '10:00', title: 'Ders', validFrom: '2027-02-15', validTo: '2027-05-28' }],
        exams: [{ id: 1, name: 'MATH 101', date: '2027-03-01', time: '10:00', duration: 90, location: 'Derslik 1', proctorIds: [1] }],
        resmiTatiller: [{ tarih: '2027-03-10', ad: 'Bayram' }],
        termPrep: { checked: {} }
    });
    let res = TP.runChecks(db, { today, DP, lastBackupDate: today, snapshotCount: 3 });
    assert.equal(res.summary.bad, 0);
    assert.equal(res.summary.warn, 0, JSON.stringify(res.items.filter(i => i.level === 'warn')));
    assert.equal(res.summary.ready, false, 'elle onaylar bekliyor');
    TP.MANUAL_ITEMS.forEach(m => { db.termPrep.checked[m.id] = true; });
    res = TP.runChecks(db, { today, DP, lastBackupDate: today, snapshotCount: 3 });
    assert.equal(res.summary.ready, true);
    assert.equal(res.summary.readinessPct, 100);
});

test('Metin raporu gruplara ayrılır ve sonuçları içerir', () => {
    const txt = TP.toTextReport(TP.runChecks(baseDb(), { today, DP }), '2026-2027 Bahar');
    assert.match(txt, /DÖNEM HAZIRLIK RAPORU — 2026-2027 Bahar/);
    assert.match(txt, /YEDEK VE VERİ GÜVENLİĞİ/);
    assert.match(txt, /\[EKSİK\] Yedek kaydı bulunamadı/);
});

test('Entegrasyon: sayfa, gezinme, önbellek ve senkron koruması bağlı', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /id="btn-term-prep" class="admin-only"/);
    assert.match(html, /id="section-term-prep"/);
    const order = [...html.matchAll(/<script src="([^"?:]+\.js)/g)].map(m => m[1]);
    assert.ok(order.indexOf('donem_hazirlik.js') > order.indexOf('derslik_planlama.js'), 'derslik motorundan sonra yüklenir');
    assert.ok(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes("'./donem_hazirlik.js'"));
    const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    assert.match(app, /navButtons\.termPrep = document\.getElementById\('btn-term-prep'\)/);
    assert.match(app, /key === 'termPrep' && window\.DonemHazirlik/);
    assert.match(app, /'buildingDistances', 'courseConflicts', 'courseEnrollments', 'termPrep', 'haftalikKisitArsivi'/);
});

test('Akademik takvim: bahar 2027 tarihleri uygulanır, bayramlar tekrarsız eklenir', () => {
    const db = baseDb({ resmiTatiller: [{ tarih: '2027-03-09', ad: 'elle girilmiş' }] });
    const r = TP.applyAcademicTerm(db, '2026-2027-bahar');
    const s = db.classroomPlannerSettings;
    assert.equal(s.academicFrom, '2027-02-15');
    assert.equal(s.academicTo, '2027-06-04', 'telafi haftası sonuna kadar rutin dersler geçerli');
    assert.equal(s.examPeriodStart, '2027-06-07');
    assert.equal(s.examPeriodEnd, '2027-06-18', 'bütünleme dahil değil');
    assert.equal(s.suspendWeeklyInExamPeriod, true);
    assert.equal(r.holidaysAdded, 5, '09 Mart zaten vardı');
    assert.equal(db.resmiTatiller.length, 6);
    assert.equal(db.termPrep.termName, '2026-2027 Bahar');
    assert.equal(TP.applyAcademicTerm(db, '2026-2027-bahar').holidaysAdded, 0, 'ikinci uygulama tekrar eklemez');
    assert.ok(TP.applyAcademicTerm(db, 'yok').error);
});

test('Akademik takvim: takvim verisi tutarlı; öneri bitmemiş dönemi seçer', () => {
    TP.AKADEMIK_TAKVIM.terms.forEach(t => {
        assert.ok(t.academicFrom < t.dersSonu && t.dersSonu < t.academicTo && t.academicTo < t.examPeriodStart && t.examPeriodStart < t.examPeriodEnd, t.id);
        assert.ok(t.finalExams[0] >= t.examPeriodStart && t.finalExams[1] === t.examPeriodEnd, t.id);
    });
    assert.equal(TP.suggestTerm('2026-12-12').id, '2026-2027-guz', 'güz finalleri sürerken güz');
    assert.equal(TP.suggestTerm('2027-02-01').id, '2026-2027-bahar');
    // tarihler uygulanınca hazırlık kontrolü tarih maddesini ok görür
    const db = baseDb();
    TP.applyAcademicTerm(db, '2026-2027-bahar');
    const res = TP.runChecks(db, { today: '2026-12-12', DP });
    assert.equal(byId(res, 'term-dates').level, 'ok');
    assert.match(byId(res, 'term-dates').title, /65 gün/);
    assert.equal(byId(res, 'holidays').level, 'ok');
});

test('Bölüm ders programları: panel PDF okuyucu ve elle giriş alanı içerir, okuyucu kutu seçebilir', () => {
    const src = fs.readFileSync(path.join(ROOT, 'donem_hazirlik.js'), 'utf8');
    assert.match(src, /id="tp-pdf-okuyucu"/);
    assert.match(src, /addManualCourse/);
    const rd = fs.readFileSync(path.join(ROOT, 'ders_programi_okuyucu.js'), 'utf8');
    assert.match(rd, /O\.panelCiz = function \(kutuId\)/);
});

test('Lisansüstü ders tahmini: kısıt saatiyle örtüşen 500+ dersler aday olur', () => {
    const db = baseDb({
        weeklyRoomBlocks: [
            { dayOfWeek: 1, startTime: '09:30', endTime: '12:20', roomName: 'A', title: 'MATH 541 — Analiz' },
            { dayOfWeek: 2, startTime: '09:30', endTime: '12:20', roomName: 'A', title: 'MATH 542 — Cebir' },
            { dayOfWeek: 1, startTime: '09:30', endTime: '12:20', roomName: 'B', title: 'MATH 101 — Lisans' }
        ],
        constraints: { 'Ali Veli': [{ day: 1, start: '09:00', end: '12:00', neden: 'lisansustu' }], 'Ayşe': [{ day: 2, start: '09:00', end: '12:00', neden: 'ps' }] }
    });
    const r = TP.lisansustuTahmini(db, today);
    assert.equal(r.length, 1);
    assert.equal(r[0].ad, 'Ali Veli');
    assert.deepEqual(r[0].adaylar.map(a => a.ders), ['MATH 541 — Analiz']);
    assert.equal(r[0].adaylar[0].oran, 88);
});
