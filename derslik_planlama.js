/**
 * 🏫 YAPAY ZEKA DESTEKLİ DERSLİK & BOŞLUK PLANLAMA SİSTEMİ (derslik_planlama.js)
 *
 * Sınav döneminde dersliklerdeki mevcut dolulukları (DB.exams + diğer bölümlerin
 * dış dolulukları + haftalık rutin ders saatleri) analiz ederek boş zaman aralıklarını
 * tespit eder ve iki yönlü AI optimizasyonu sunar:
 *   1. Boşluktan Sınava: Takvimdeki boş bir sınıf aralığına tıklayınca sığan sınavları puanlar.
 *   2. Sınavdan Boşluğa: Dersliği/saati belirsiz sınavları kapasite, çoklu derslik
 *      birleştirme (aynı bina önceliği) ve sınıf düzeyi çakışma kurallarıyla yerleştirir.
 *
 * UMD-benzeri yapı: Hem tarayıcıda (window.DerslikPlanlamaEngine) hem Node testlerinde çalışır.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.DerslikPlanlamaEngine = api;
    }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    const DEFAULT_SETTINGS = Object.freeze({
        dayStart: '08:30',
        dayEnd: '21:30',
        bufferMinutes: 15,
        minGapMinutes: 45
    });

    // Kapasiteler yönetici tarafından girilir (null = girilmedi; kapasitesi girilmeyen derslik önerilere katılmaz).
    // Bölüm kayıtlarındaki "Amfi 2", "Amfi II", "Amfi2" İşletme Fakültesi Amfi 2'dir (Merkez Amfi 2 ayrı derslik).
    const DEFAULT_CLASSROOMS = [
        { id: 'cls_isl_amfi2', name: 'İşletme Fakültesi Amfi 2', building: 'İşletme Fakültesi', floor: '-', capacity: null, type: 'Amfi', aliases: ['Amfi 2', 'Amfi II', 'Amfi2', 'Amfi-2'], active: true, notes: '' },
        { id: 'cls_ma1', name: 'Merkez Amfi 1', building: 'Merkez Amfiler', floor: 'Zemin', capacity: null, type: 'Amfi', aliases: ['MA1', 'MA-1'], active: true, notes: 'Geniş merkezi amfi' },
        { id: 'cls_ma2', name: 'Merkez Amfi 2', building: 'Merkez Amfiler', floor: 'Zemin', capacity: null, type: 'Amfi', aliases: ['MA2', 'MA-2'], active: true, notes: 'Geniş merkezi amfi' },
        { id: 'cls_ma3', name: 'Merkez Amfi 3', building: 'Merkez Amfiler', floor: '1. Kat', capacity: null, type: 'Amfi', aliases: ['MA3', 'MA-3'], active: true, notes: '' },
        { id: 'cls_ma4', name: 'Merkez Amfi 4', building: 'Merkez Amfiler', floor: '1. Kat', capacity: null, type: 'Amfi', aliases: ['MA4', 'MA-4'], active: true, notes: '' },
        { id: 'cls_em_z02', name: 'Elektronik Müh. Z02', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z02', 'Z-02'], active: true, notes: '' },
        { id: 'cls_em_z03', name: 'Elektronik Müh. Z03', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z03', 'Z-03'], active: true, notes: '' },
        { id: 'cls_em_z04', name: 'Elektronik Müh. Z04', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z04', 'Z-04'], active: true, notes: '' },
        { id: 'cls_em_z07', name: 'Elektronik Müh. Z07', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z07', 'Z-07'], active: true, notes: '' },
        { id: 'cls_em_z09', name: 'Elektronik Müh. Z09', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z09', 'Z-09'], active: true, notes: '' },
        { id: 'cls_em_z16', name: 'Elektronik Müh. Z16', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z16', 'Z-16'], active: true, notes: '' },
        { id: 'cls_em_z40', name: 'Elektronik Müh. Z40', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z40', 'Z-40'], active: true, notes: '' },
        { id: 'cls_em_z42', name: 'Elektronik Müh. Z42', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z42', 'Z-42'], active: true, notes: '' },
        { id: 'cls_em_z46', name: 'Elektronik Müh. Z46', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z46', 'Z-46'], active: true, notes: '' },
        { id: 'cls_em_z50', name: 'Elektronik Müh. Z50', building: 'Elektronik Müh.', floor: 'Zemin', capacity: null, type: 'Derslik', aliases: ['Z50', 'Z-50'], active: true, notes: '' },
        { id: 'cls_d1', name: 'Derslik 1', building: 'İşletme Fakültesi', floor: '-', capacity: null, type: 'Derslik', aliases: ['D1', 'D-1', 'İşletme Derslik 1', 'İşletme Fakültesi Derslik 1'], active: true, notes: '' },
        { id: 'cls_d2', name: 'Derslik 2', building: 'İşletme Fakültesi', floor: '-', capacity: null, type: 'Derslik', aliases: ['D2', 'D-2', 'İşletme Derslik 2', 'İşletme Fakültesi Derslik 2'], active: true, notes: '' },
        { id: 'cls_d3', name: 'Derslik 3', building: 'İşletme Fakültesi', floor: '-', capacity: null, type: 'Derslik', aliases: ['D3', 'D-3', 'İşletme Derslik 3', 'İşletme Fakültesi Derslik 3'], active: true, notes: '' },
        { id: 'cls_d4', name: 'Derslik 4', building: 'İşletme Fakültesi', floor: '-', capacity: null, type: 'Derslik', aliases: ['D4', 'D-4', 'İşletme Derslik 4', 'İşletme Fakültesi Derslik 4'], active: true, notes: '' }
    ];

    const MONTH_MAP = {
        'ocak': '01', 'şubat': '02', 'subat': '02', 'mart': '03', 'nisan': '04',
        'mayıs': '05', 'mayis': '05', 'haziran': '06', 'temmuz': '07', 'ağustos': '08',
        'agustos': '08', 'eylül': '09', 'eylul': '09', 'ekim': '10', 'kasım': '11',
        'kasim': '11', 'aralık': '12', 'aralik': '12'
    };

    const STANDARD_EXAM_TIMES = ['09:00', '09:30', '10:00', '11:00', '13:30', '14:00', '15:30', '16:00', '18:00', '18:15'];

    // ------------------------------------------------------------------ Yardımcılar
    function normalizeRoomKey(str) {
        return String(str == null ? '' : str)
            .toLocaleLowerCase('tr-TR')
            .replace(/ı/g, 'i')
            .replace(/ğ/g, 'g')
            .replace(/ü/g, 'u')
            .replace(/ş/g, 's')
            .replace(/ö/g, 'o')
            .replace(/ç/g, 'c')
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    }

    function compactRoomKey(str) {
        return normalizeRoomKey(str).replace(/\s+/g, '');
    }

    function parseTimeToMins(timeStr) {
        if (timeStr == null) return NaN;
        const firstPart = String(timeStr).split(/[-–—]/)[0].trim();
        let m = firstPart.match(/^(\d{1,2})[:.](\d{2})/);
        if (!m) m = firstPart.match(/^(\d{2})(\d{2})$/);
        if (!m) return NaN;
        const h = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        if (isNaN(h) || isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return NaN;
        return h * 60 + min;
    }

    function minsToTime(mins) {
        const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
        const h = Math.floor(clamped / 60);
        const m = clamped % 60;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }

    function isoDayOfWeek(dateStr) {
        if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 0;
        const d = new Date(dateStr + 'T12:00:00');
        if (isNaN(d.getTime())) return 0;
        const js = d.getDay(); // 0=Paz..6=Cts
        return js === 0 ? 7 : js; // 1=Pzt..7=Paz
    }

    function addDaysISO(dateStr, delta) {
        const d = new Date(dateStr + 'T12:00:00');
        if (isNaN(d.getTime())) return dateStr;
        d.setDate(d.getDate() + delta);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function enumerateDates(startDate, endDate, includeWeekends = true) {
        const out = [];
        if (!startDate) return out;
        const end = endDate && endDate >= startDate ? endDate : startDate;
        let cur = startDate;
        let guard = 0;
        while (cur <= end && guard < 45) {
            const dow = isoDayOfWeek(cur);
            if (includeWeekends || (dow >= 1 && dow <= 5)) out.push(cur);
            cur = addDaysISO(cur, 1);
            guard++;
        }
        return out;
    }

    function isGenericLocation(loc) {
        const clean = normalizeRoomKey(loc);
        if (!clean) return true;
        if (['-', 'belirtilmedi', 'bilinmiyor', 'atanmadi', 'yok', 'merkez amfiler', 'amfiler', 'derslikler', 'ortak', 'havuz sinavi', 'havuz'].includes(clean)) return true;
        // "Ortak / Havuz Sınavı" ve derslik yerine yazılmış notlar ("dışardan gözet. ve derslik isteyelim")
        const ascii = clean.replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
        return /ortak\s*\/?\s*havuz/.test(ascii) || /istey|istenecek|belirlenecek|bildirilecek|gozet/.test(ascii);
    }

    /**
     * Karma derslik ifadelerini tekil derslik adlarına ayırır.
     * Örn:
     *   "Derslik 1 / Derslik 3" -> ["Derslik 1", "Derslik 3"]
     *   "Elektronik Müh. Z02+Z03+Z09 (Ek bilgilendirme...)" ->
     *       ["Elektronik Müh. Z02", "Elektronik Müh. Z03", "Elektronik Müh. Z09"]
     */
    function parseLocationTokens(locationStr) {
        if (!locationStr || isGenericLocation(locationStr)) return [];
        const raw = String(locationStr)
            .replace(/\([^)]*\)/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!raw || isGenericLocation(raw)) return [];

        const parts = raw.split(/\s*[\/,;+]\s*/).map(p => p.trim()).filter(Boolean);
        const out = [];
        let lastPrefix = '';

        parts.forEach(part => {
            if (isGenericLocation(part)) return;
            // "Elektronik Müh. Z02" gibi bina + oda kodu varsa ön eki sonraki kısa kodlara (+Z03+Z09) taşı
            const mPref = part.match(/^(.+?)\s+([A-ZÇĞİÖŞÜ]?\s*-?\s*\d{1,3}[A-Za-z]?)$/);
            if (mPref && !/^(merkez\s+amfi|amfi|derslik|salon|lab)/i.test(part)) {
                lastPrefix = mPref[1].trim();
                out.push(`${lastPrefix} ${mPref[2].replace(/\s+/g, '')}`);
            } else if (lastPrefix && /^[A-ZÇĞİÖŞÜ]?-?\d{1,3}[A-Za-z]?$/i.test(part)) {
                out.push(`${lastPrefix} ${part}`);
            } else {
                // "Merkez Amfi 1" vb. gelirse önceki bina ön ekini sıfırla
                if (!/^[A-ZÇĞİÖŞÜ]?-?\d{1,3}[A-Za-z]?$/i.test(part)) {
                    lastPrefix = '';
                }
                out.push(part);
            }
        });

        const seen = new Set();
        return out.filter(tok => {
            const k = compactRoomKey(tok);
            if (!k || seen.has(k)) return false;
            seen.add(k);
            return true;
        });
    }

    function ensureClassroomPlannerData(db) {
        if (!db || typeof db !== 'object') return null;
        if (!Array.isArray(db.classrooms) || db.classrooms.length === 0) {
            db.classrooms = DEFAULT_CLASSROOMS.map(c => ({
                ...c,
                aliases: Array.isArray(c.aliases) ? [...c.aliases] : []
            }));
        }
        // Eski varsayılan: Derslik 1–4 "Temel Bilimler / Matematik" yazılmıştı; doğrusu İşletme Fakültesi
        db.classrooms.forEach(r => {
            if (r && /^cls_d[1-4]$/.test(r.id) && r.building === 'Temel Bilimler / Matematik') r.building = 'İşletme Fakültesi';
        });
        if (!Array.isArray(db.externalRoomBlocks)) db.externalRoomBlocks = [];
        if (!Array.isArray(db.weeklyRoomBlocks)) db.weeklyRoomBlocks = [];
        if (!db.classroomPlannerSettings || typeof db.classroomPlannerSettings !== 'object') {
            db.classroomPlannerSettings = { ...DEFAULT_SETTINGS };
        } else {
            db.classroomPlannerSettings = Object.assign({}, DEFAULT_SETTINGS, db.classroomPlannerSettings);
        }
        return db;
    }

    function matchClassroom(token, classrooms) {
        const key = compactRoomKey(token);
        if (!key || !Array.isArray(classrooms)) return null;

        // 1. Tam ad veya takma ad (alias) eşleşmesi
        for (const room of classrooms) {
            if (compactRoomKey(room.name) === key) return room;
            if (Array.isArray(room.aliases)) {
                for (const al of room.aliases) {
                    if (compactRoomKey(al) === key) return room;
                }
            }
        }

        // 2. Belirsiz olmayan son ek eşleşmesi (ör. "Z02" -> "Elektronik Müh. Z02")
        const suffixMatches = classrooms.filter(room => {
            const rk = compactRoomKey(room.name);
            return rk.endsWith(key) && key.length >= 2;
        });
        if (suffixMatches.length === 1) return suffixMatches[0];

        return null;
    }

    function discoverClassroomsFromExams(db) {
        ensureClassroomPlannerData(db);
        const known = db.classrooms;
        const discovered = [];
        const seenKeys = new Set();

        const inspect = (locStr) => {
            parseLocationTokens(locStr).forEach(tok => {
                const k = compactRoomKey(tok);
                if (!k || seenKeys.has(k)) return;
                if (matchClassroom(tok, known)) return;
                seenKeys.add(k);

                let building = 'Genel';
                let type = 'Derslik';
                const capacity = null;   // tahmin yazılmaz: yönetici girer
                if (/amfi/i.test(tok)) {
                    type = 'Amfi';
                    if (/merkez/i.test(tok)) building = 'Merkez Amfiler';
                } else if (/elektronik/i.test(tok) || /^z\d+/i.test(tok)) {
                    building = 'Elektronik Müh.';
                } else if (/kongre/i.test(tok)) {
                    building = 'Kongre Merkezi';
                    type = 'Salon';
                } else if (/lab/i.test(tok)) {
                    type = 'Lab';
                }

                discovered.push({
                    id: 'cls_' + k + '_' + Math.floor(Math.random() * 1000),
                    name: tok,
                    building,
                    floor: 'Zemin',
                    capacity,
                    type,
                    aliases: [],
                    active: true,
                    notes: 'Kayıtlı sınavlardan keşfedildi'
                });
            });
        };

        (db.exams || []).forEach(ex => inspect(ex.location));
        (db.externalRoomBlocks || []).forEach(b => inspect(b.roomName));
        return discovered;
    }

    function getCourseCodeKey(examOrCourse) {
        if (!examOrCourse) return '';
        const src = String(examOrCourse.code || examOrCourse.courseCode || examOrCourse.name || '').toLocaleUpperCase('tr-TR');
        const m = src.match(/([A-ZÇĞİÖŞÜ]{2,5})\s*-?\s*(\d{3,4}[A-Z]?)/);
        return m ? (m[1] + m[2]) : '';
    }

    function getCourseYearLevel(examOrCourse, catalog) {
        if (!examOrCourse) return null;
        if (examOrCourse.year !== undefined && examOrCourse.year !== null && examOrCourse.year !== '') {
            return examOrCourse.year;
        }
        const codeKey = getCourseCodeKey(examOrCourse);
        const nameLower = String(examOrCourse.name || '').toLowerCase();
        if (Array.isArray(catalog)) {
            const match = catalog.find(c => {
                const ck = getCourseCodeKey(c);
                return (codeKey && ck === codeKey) || (nameLower && c.name && nameLower.includes(c.name.toLowerCase()));
            });
            if (match && match.year !== undefined) return match.year;
        }
        if (codeKey) {
            const mNum = codeKey.match(/(\d{3})/);
            if (mNum) {
                const firstDigit = parseInt(mNum[1][0], 10);
                if (firstDigit >= 1 && firstDigit <= 4) return firstDigit;
                if (firstDigit >= 5) return 'Lisansüstü';
            }
        }
        return null;
    }

    function getExamCapacityNum(ex) {
        if (!ex) return 0;
        const n = parseInt(String(ex.capacity || '').replace(/[^\d]/g, ''), 10);
        return isNaN(n) ? 0 : n;
    }

    // ------------------------------------------------------------------ Doluluk ve Boşluk Hesabı
    function getBusyBlocksForDate(db, dateStr, opts = {}) {
        ensureClassroomPlannerData(db);
        const excludeIds = new Set((opts.excludeExamIds || []).map(String));
        const includeDrafts = opts.includeDrafts !== false;
        const byRoomId = new Map();
        const unmatchedBlocks = [];

        db.classrooms.forEach(r => byRoomId.set(r.id, []));

        // 1. DB.exams
        (db.exams || []).forEach(ex => {
            if (!ex || ex.date !== dateStr) return;
            if (excludeIds.has(String(ex.id))) return;
            if (!includeDrafts && ex.isDraft) return;
            const startMin = parseTimeToMins(ex.time);
            if (isNaN(startMin)) return;
            const dur = parseInt(ex.duration, 10) || 60;
            const endMin = startMin + dur;
            const tokens = parseLocationTokens(ex.location);
            if (tokens.length === 0) return;

            tokens.forEach(tok => {
                const room = matchClassroom(tok, db.classrooms);
                const block = {
                    kind: 'exam',
                    id: ex.id,
                    title: ex.name || 'Sınav',
                    type: ex.type || 'Sınav',
                    lecturer: ex.lecturer || '',
                    capacity: getExamCapacityNum(ex),
                    isDraft: !!ex.isDraft,
                    roomToken: tok,
                    startMin,
                    endMin
                };
                if (room) {
                    byRoomId.get(room.id).push(block);
                } else {
                    unmatchedBlocks.push(block);
                }
            });
        });

        // 2. Dış doluluklar (diğer bölümlerin sınavları vb.)
        (db.externalRoomBlocks || []).forEach(b => {
            if (!b || b.date !== dateStr) return;
            const startMin = parseTimeToMins(b.time);
            if (isNaN(startMin)) return;
            const dur = parseInt(b.duration, 10) || 60;
            const endMin = startMin + dur;
            const tokens = parseLocationTokens(b.roomName);
            tokens.forEach(tok => {
                const room = matchClassroom(tok, db.classrooms);
                const block = {
                    kind: 'external',
                    id: b.id,
                    title: b.title || 'Dış Sınav / Etkinlik',
                    department: b.department || '',
                    roomToken: tok,
                    startMin,
                    endMin
                };
                if (room) byRoomId.get(room.id).push(block);
                else unmatchedBlocks.push(block);
            });
        });

        // 3. Haftalık rutin ders programı
        const dow = isoDayOfWeek(dateStr);
        if (dow > 0) {
            (db.weeklyRoomBlocks || []).forEach(w => {
                if (!w || Number(w.dayOfWeek) !== dow) return;
                if (w.validFrom && dateStr < w.validFrom) return;
                if (w.validTo && dateStr > w.validTo) return;
                const startMin = parseTimeToMins(w.startTime);
                const endMin = parseTimeToMins(w.endTime);
                if (isNaN(startMin) || isNaN(endMin) || endMin <= startMin) return;
                const tokens = parseLocationTokens(w.roomName);
                tokens.forEach(tok => {
                    const room = matchClassroom(tok, db.classrooms);
                    const block = {
                        kind: 'weekly',
                        id: w.id,
                        title: w.title || 'Rutin Ders',
                        roomToken: tok,
                        startMin,
                        endMin
                    };
                    if (room) byRoomId.get(room.id).push(block);
                    else unmatchedBlocks.push(block);
                });
            });
        }

        byRoomId.forEach(list => list.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin));
        return { byRoomId, unmatchedBlocks };
    }

    function mergeIntervals(intervals) {
        if (!intervals || intervals.length === 0) return [];
        const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const merged = [sorted[0].slice()];
        for (let i = 1; i < sorted.length; i++) {
            const cur = sorted[i];
            const prev = merged[merged.length - 1];
            if (cur[0] <= prev[1]) {
                prev[1] = Math.max(prev[1], cur[1]);
            } else {
                merged.push(cur.slice());
            }
        }
        return merged;
    }

    function getRoomGapsForDate(db, dateStr, opts = {}) {
        ensureClassroomPlannerData(db);
        const settings = Object.assign({}, db.classroomPlannerSettings, opts);
        const dayStart = parseTimeToMins(settings.dayStart);
        const dayEnd = parseTimeToMins(settings.dayEnd);
        const buffer = Math.max(0, parseInt(settings.bufferMinutes, 10) || 0);
        const minGap = Math.max(15, parseInt(settings.minGapMinutes, 10) || 45);

        const { byRoomId, unmatchedBlocks } = getBusyBlocksForDate(db, dateStr, opts);

        const rooms = db.classrooms.filter(r => {
            if (opts.onlyActive !== false && r.active === false) return false;
            if (opts.building && opts.building !== 'all' && r.building !== opts.building) return false;
            if (opts.minCapacity && (Number(r.capacity) || 0) < Number(opts.minCapacity)) return false;
            return true;
        });

        const totalDaySpan = Math.max(1, dayEnd - dayStart);
        const results = rooms.map(room => {
            const busyBlocks = byRoomId.get(room.id) || [];
            // Tamponlu aralıklar (yeni sınav yerleştirmek için güvenli boşluklar)
            const buffered = busyBlocks
                .map(b => [Math.max(dayStart, b.startMin - buffer), Math.min(dayEnd, b.endMin + buffer)])
                .filter(([s, e]) => e > s);
            const mergedBusy = mergeIntervals(buffered);

            const gaps = [];
            let cursor = dayStart;
            mergedBusy.forEach(([bs, be]) => {
                if (bs - cursor >= minGap) {
                    gaps.push({
                        roomId: room.id,
                        roomName: room.name,
                        building: room.building,
                        capacity: Number(room.capacity) || 0,
                        date: dateStr,
                        startMin: cursor,
                        endMin: bs,
                        duration: bs - cursor
                    });
                }
                cursor = Math.max(cursor, be);
            });
            if (dayEnd - cursor >= minGap) {
                gaps.push({
                    roomId: room.id,
                    roomName: room.name,
                    building: room.building,
                    capacity: Number(room.capacity) || 0,
                    date: dateStr,
                    startMin: cursor,
                    endMin: dayEnd,
                    duration: dayEnd - cursor
                });
            }

            // Gerçek doluluk yüzdesi (tamponsuz)
            const rawMerged = mergeIntervals(
                busyBlocks
                    .map(b => [Math.max(dayStart, b.startMin), Math.min(dayEnd, b.endMin)])
                    .filter(([s, e]) => e > s)
            );
            const occupiedMins = rawMerged.reduce((acc, [s, e]) => acc + (e - s), 0);
            const totalFreeMinutes = gaps.reduce((acc, g) => acc + g.duration, 0);

            return {
                room,
                busyBlocks,
                gaps,
                occupiedMins,
                totalFreeMinutes,
                occupancyPct: Math.min(100, Math.round((occupiedMins / totalDaySpan) * 100))
            };
        });

        return {
            date: dateStr,
            dayStart,
            dayEnd,
            bufferMinutes: buffer,
            minGapMinutes: minGap,
            classrooms: results,
            unmatchedBlocks
        };
    }

    // ------------------------------------------------------------------ Çoklu Derslik & Çakışma Analizi
    function isRoomFreeAt(roomGapsEntry, startMin, endMin) {
        if (!roomGapsEntry || !Array.isArray(roomGapsEntry.gaps)) return false;
        return roomGapsEntry.gaps.some(g => g.startMin <= startMin && g.endMin >= endMin);
    }

    /**
     * Verilen zaman penceresinde müsait dersliklerden kapasiteye göre en iyi tek veya çoklu (aynı bina) kombinasyonları üretir.
     */
    function findMultiRoomCombinations(freeRooms, neededCapacity, opts = {}) {
        const capNeed = Math.max(1, parseInt(neededCapacity, 10) || 1);
        const allowMulti = opts.allowMultiRoom !== false;
        const maxRooms = opts.maxRooms || 4;
        const anchorRoomId = opts.anchorRoomId || null;

        const validRooms = (freeRooms || []).filter(r => (Number(r.capacity) || 0) > 0);
        const candidates = [];

        // 1. Tek derslik seçenekleri
        validRooms.forEach(r => {
            if (anchorRoomId && r.id !== anchorRoomId) return;
            const cap = Number(r.capacity) || 0;
            if (cap >= capNeed) {
                const util = capNeed / cap;
                const waste = cap - capNeed;
                candidates.push({
                    rooms: [r],
                    totalCapacity: cap,
                    sameBuilding: true,
                    sameFloor: true,
                    utilization: util,
                    waste,
                    penalty: waste * 0.12
                });
            }
        });

        if (!allowMulti || validRooms.length < 2) {
            return candidates.sort((a, b) => a.penalty - b.penalty);
        }

        // 2. Aynı bina içinde 2..maxRooms kombinasyonları
        const byBuilding = new Map();
        validRooms.forEach(r => {
            const b = r.building || 'Genel';
            if (!byBuilding.has(b)) byBuilding.set(b, []);
            byBuilding.get(b).push(r);
        });

        const anchorRoom = anchorRoomId ? validRooms.find(r => r.id === anchorRoomId) : null;

        byBuilding.forEach((bRooms, bName) => {
            if (anchorRoom && bName !== (anchorRoom.building || 'Genel')) return;
            if (bRooms.length < 2) return;
            // Büyük kapasiteli odalar önde olacak şekilde sınırla (kombinasyon patlamasını önle)
            const pool = [...bRooms].sort((a, b) => (Number(b.capacity) || 0) - (Number(a.capacity) || 0)).slice(0, 10);

            function searchCombo(startIdx, chosen, sumCap) {
                if (chosen.length >= 2 && sumCap >= capNeed) {
                    if (!anchorRoom || chosen.some(x => x.id === anchorRoom.id)) {
                        const waste = sumCap - capNeed;
                        const floors = new Set(chosen.map(x => x.floor || ''));
                        const sameFloor = floors.size <= 1;
                        candidates.push({
                            rooms: chosen.slice(),
                            totalCapacity: sumCap,
                            sameBuilding: true,
                            sameFloor,
                            utilization: capNeed / sumCap,
                            waste,
                            penalty: (chosen.length - 1) * 10 + waste * 0.1 + (sameFloor ? 0 : 4)
                        });
                    }
                    return; // Daha fazla oda eklemeye gerek yok (minimal subset)
                }
                if (chosen.length >= maxRooms) return;
                for (let i = startIdx; i < pool.length; i++) {
                    chosen.push(pool[i]);
                    searchCombo(i + 1, chosen, sumCap + (Number(pool[i].capacity) || 0));
                    chosen.pop();
                }
            }
            searchCombo(0, [], 0);
        });

        // 3. Eğer aynı bina yetmediyse (ör. 350 kişilik dev sınav), farklı binalardan açgözlü kombinasyon
        if (candidates.length === 0) {
            const sortedAll = [...validRooms].sort((a, b) => (Number(b.capacity) || 0) - (Number(a.capacity) || 0));
            const picked = [];
            if (anchorRoom) picked.push(anchorRoom);
            let sum = picked.reduce((a, r) => a + (Number(r.capacity) || 0), 0);
            for (const r of sortedAll) {
                if (picked.some(x => x.id === r.id)) continue;
                picked.push(r);
                sum += Number(r.capacity) || 0;
                if (sum >= capNeed || picked.length >= 6) break;
            }
            if (sum >= capNeed) {
                candidates.push({
                    rooms: picked,
                    totalCapacity: sum,
                    sameBuilding: false,
                    sameFloor: false,
                    utilization: capNeed / sum,
                    waste: sum - capNeed,
                    penalty: (picked.length - 1) * 14 + 22 + (sum - capNeed) * 0.1
                });
            }
        }

        return candidates.sort((a, b) => a.penalty - b.penalty);
    }

    function checkScheduleConflicts(db, candidateExam, dateStr, startMin, endMin, opts = {}) {
        const excludeIds = new Set((opts.excludeExamIds || []).map(String));
        if (candidateExam && candidateExam.id != null) excludeIds.add(String(candidateExam.id));

        const catalog = opts.catalog || db.courseCatalog || [];
        const candYear = getCourseYearLevel(candidateExam, catalog);
        const candCode = getCourseCodeKey(candidateExam);
        const candLecturer = normalizeRoomKey(candidateExam && candidateExam.lecturer);
        const candProctors = new Set(
            Array.isArray(candidateExam && candidateExam.proctorIds)
                ? candidateExam.proctorIds.map(String)
                : (candidateExam && candidateExam.proctorId ? [String(candidateExam.proctorId)] : [])
        );

        const sameYearConflicts = [];
        const lecturerConflicts = [];
        const proctorConflicts = [];

        (db.exams || []).forEach(ex => {
            if (!ex || ex.date !== dateStr) return;
            if (excludeIds.has(String(ex.id))) return;
            const s2 = parseTimeToMins(ex.time);
            if (isNaN(s2)) return;
            const e2 = s2 + (parseInt(ex.duration, 10) || 60);
            if (!(startMin < e2 && endMin > s2)) return;

            const exCode = getCourseCodeKey(ex);
            const exYear = getCourseYearLevel(ex, catalog);
            if (candYear && exYear && String(candYear) === String(exYear) && candYear !== 'Servis') {
                // Aynı dersin farklı oturumları çakışma sayılmaz
                if (!candCode || !exCode || candCode !== exCode) {
                    sameYearConflicts.push({ id: ex.id, name: ex.name, time: ex.time, year: exYear });
                }
            }

            const exLecturer = normalizeRoomKey(ex.lecturer);
            if (candLecturer && exLecturer && candLecturer !== '-' && exLecturer === candLecturer) {
                lecturerConflicts.push({ id: ex.id, name: ex.name, time: ex.time });
            }

            if (candProctors.size > 0) {
                const p2 = Array.isArray(ex.proctorIds) ? ex.proctorIds.map(String) : (ex.proctorId ? [String(ex.proctorId)] : []);
                const overlap = p2.filter(pid => candProctors.has(pid));
                if (overlap.length > 0) {
                    proctorConflicts.push({ id: ex.id, name: ex.name, time: ex.time, proctorIds: overlap });
                }
            }
        });

        return { sameYearConflicts, lecturerConflicts, proctorConflicts };
    }

    function evaluatePlacement(db, candidateExam, dateStr, startMin, rooms, opts = {}) {
        const dur = parseInt(candidateExam && candidateExam.duration, 10) || 90;
        const endMin = startMin + dur;
        const neededCap = getExamCapacityNum(candidateExam) || 30;
        const totalCap = (rooms || []).reduce((acc, r) => acc + (Number(r.capacity) || 0), 0);
        const utilization = totalCap > 0 ? Math.min(1.5, neededCap / totalCap) : 0;
        const utilizationPct = totalCap > 0 ? Math.round((neededCap / totalCap) * 100) : 0;

        const conflicts = checkScheduleConflicts(db, candidateExam, dateStr, startMin, endMin, opts);
        const buildings = new Set((rooms || []).map(r => r.building || 'Genel'));
        const sameBuilding = buildings.size <= 1;

        let score = 100;
        const reasons = [];
        const warnings = [];

        // Kapasite puanı
        if (totalCap < neededCap) {
            const deficit = neededCap - totalCap;
            score -= Math.min(55, 25 + deficit);
            warnings.push(`Kapasite yetersiz (${totalCap} / ${neededCap} kişi)`);
        } else if (utilization >= 0.70 && utilization <= 1.0) {
            reasons.push(`✓ İdeal doluluk (%${utilizationPct})`);
        } else if (utilization >= 0.45) {
            score -= Math.round((0.70 - utilization) * 35);
            reasons.push(`✓ Kapasite uygun (%${utilizationPct})`);
        } else {
            score -= Math.min(28, Math.round((0.55 - utilization) * 50));
            warnings.push(`Büyük salon israfı (%${utilizationPct} doluluk)`);
        }

        // Derslik sayısı / bina bütünlüğü
        if (rooms.length === 1) {
            reasons.push('✓ Tek derslikte çözülür');
        } else if (sameBuilding) {
            score -= (rooms.length - 1) * 5;
            reasons.push(`✓ Aynı binada ${rooms.length} derslik`);
        } else {
            score -= (rooms.length - 1) * 9 + 12;
            warnings.push(`Farklı binalarda ${rooms.length} derslik`);
        }

        // Çakışma cezaları
        if (conflicts.sameYearConflicts.length > 0) {
            score -= opts.avoidSameYearConflict !== false ? 45 : 18;
            const c0 = conflicts.sameYearConflicts[0];
            warnings.push(`${c0.year}. sınıf çakışması: ${c0.name} (${c0.time})`);
        } else {
            const yr = getCourseYearLevel(candidateExam, opts.catalog || db.courseCatalog);
            if (yr) reasons.push(`✓ ${yr === 'Lisansüstü' || yr === 'Servis' ? yr : yr + '. sınıf'} çakışması yok`);
        }

        if (conflicts.lecturerConflicts.length > 0) {
            score -= 22;
            warnings.push(`Hoca çakışması: ${conflicts.lecturerConflicts[0].name}`);
        }
        if (conflicts.proctorConflicts.length > 0) {
            score -= 30;
            warnings.push(`Gözetmen çakışması: ${conflicts.proctorConflicts[0].name}`);
        }

        // Boşluk kenar hizalama (bin-packing: boşluğu ortadan bölme)
        if (opts.gapStartMin !== undefined && opts.gapEndMin !== undefined) {
            const leftSlack = startMin - opts.gapStartMin;
            const rightSlack = opts.gapEndMin - endMin;
            if (leftSlack === 0 || rightSlack === 0) {
                score += 4;
                reasons.push('✓ Boşluğu bölmeden yaslanır');
            } else if (leftSlack >= 45 && rightSlack >= 45) {
                score -= 2;
            }
        }

        return {
            score: Math.max(0, Math.min(100, Math.round(score))),
            feasible: totalCap >= neededCap && conflicts.proctorConflicts.length === 0 &&
                (opts.avoidSameYearConflict === false || conflicts.sameYearConflicts.length === 0),
            totalCap,
            neededCap,
            utilizationPct,
            sameBuilding,
            conflicts,
            reasons,
            warnings
        };
    }

    // ------------------------------------------------------------------ YÖN 1: BOŞLUKTAN SINAVA ÖNERİ
    function pickBestStartInGap(gap, duration, preferredTimes) {
        const candidates = [gap.startMin];
        (preferredTimes || STANDARD_EXAM_TIMES).forEach(tStr => {
            const m = parseTimeToMins(tStr);
            if (!isNaN(m) && m >= gap.startMin && m + duration <= gap.endMin) {
                candidates.push(m);
            }
        });
        // İlk olarak tam boşluk başı veya standart saatleri dene; standart saat kenara yakınsa öncelik ver
        const uniq = [...new Set(candidates)];
        const std = uniq.find(m => m !== gap.startMin && (m - gap.startMin) <= 30);
        return std !== undefined ? std : gap.startMin;
    }

    function recommendExamsForGap(db, gap, candidateExams, opts = {}) {
        ensureClassroomPlannerData(db);
        const daySchedule = opts._daySchedule || getRoomGapsForDate(db, gap.date, opts);
        const clickedEntry = daySchedule.classrooms.find(c => c.room.id === gap.roomId);
        if (!clickedEntry) return [];

        const clickedRoom = clickedEntry.room;
        const allowMulti = opts.allowMultiRoom !== false;
        const recommendations = [];

        (candidateExams || []).forEach(exam => {
            const dur = parseInt(exam.duration, 10) || 90;
            if (dur > gap.duration) return; // Süre boşluğa sığmıyor

            const startMin = pickBestStartInGap(gap, dur, opts.preferredTimes);
            const endMin = startMin + dur;
            const neededCap = getExamCapacityNum(exam) || 30;

            let chosenRooms = [clickedRoom];
            if (neededCap > (Number(clickedRoom.capacity) || 0) && allowMulti) {
                const freeAtWindow = daySchedule.classrooms
                    .filter(c => isRoomFreeAt(c, startMin, endMin))
                    .map(c => c.room);
                const combos = findMultiRoomCombinations(freeAtWindow, neededCap, {
                    allowMultiRoom: true,
                    anchorRoomId: clickedRoom.id,
                    maxRooms: opts.maxRooms || 4
                });
                if (combos.length > 0) {
                    chosenRooms = combos[0].rooms;
                }
            }

            const evalRes = evaluatePlacement(db, exam, gap.date, startMin, chosenRooms, {
                ...opts,
                gapStartMin: gap.startMin,
                gapEndMin: gap.endMin
            });

            recommendations.push({
                exam,
                date: gap.date,
                startMin,
                endMin,
                time: minsToTime(startMin),
                rooms: chosenRooms,
                locationStr: chosenRooms.map(r => r.name).join(' / '),
                ...evalRes
            });
        });

        return recommendations.sort((a, b) => {
            if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
            return b.score - a.score;
        });
    }

    // ------------------------------------------------------------------ YÖN 2: SINAVDAN BOŞLUĞA OTOMATİK AI DAĞITIM
    function autoPlaceExamsIntoGaps(db, targetExams, opts = {}) {
        ensureClassroomPlannerData(db);
        const startDate = opts.startDate || new Date().toISOString().slice(0, 10);
        const endDate = opts.endDate || addDaysISO(startDate, 6);
        const includeWeekends = opts.includeWeekends !== false;
        const allowMultiRoom = opts.allowMultiRoom !== false;
        const avoidSameYear = opts.avoidSameYearConflict !== false;
        const respectFixedDate = opts.respectFixedDate !== false;
        const respectFixedTime = opts.respectFixedTime !== false;
        const preferredTimes = (opts.preferredTimes && opts.preferredTimes.length) ? opts.preferredTimes : STANDARD_EXAM_TIMES;

        // Sanal çalışma kopyası (yerleştirilen sınavlar bir sonraki sınavın boşluklarını anında daraltır)
        const workingDb = {
            ...db,
            exams: (db.exams || []).map(e => ({ ...e }))
        };

        const datePool = enumerateDates(startDate, endDate, includeWeekends);
        const dayExamCounts = new Map();
        datePool.forEach(d => {
            dayExamCounts.set(d, workingDb.exams.filter(e => e.date === d).length);
        });

        // MRV Sıralaması: Sabit tarih+saat -> Sabit tarih -> Yüksek kapasite -> Uzun süre -> Sınıf düzeyi
        const queue = [...(targetExams || [])].sort((a, b) => {
            const aFixedDT = (respectFixedDate && a.date && respectFixedTime && a.time) ? 1 : 0;
            const bFixedDT = (respectFixedDate && b.date && respectFixedTime && b.time) ? 1 : 0;
            if (aFixedDT !== bFixedDT) return bFixedDT - aFixedDT;

            const aFixedD = (respectFixedDate && a.date) ? 1 : 0;
            const bFixedD = (respectFixedDate && b.date) ? 1 : 0;
            if (aFixedD !== bFixedD) return bFixedD - aFixedD;

            const capDiff = (getExamCapacityNum(b) || 30) - (getExamCapacityNum(a) || 30);
            if (capDiff !== 0) return capDiff;
            return (parseInt(b.duration, 10) || 90) - (parseInt(a.duration, 10) || 90);
        });

        const placements = [];
        const unplaced = [];

        queue.forEach(exam => {
            const dur = parseInt(exam.duration, 10) || 90;
            const neededCap = getExamCapacityNum(exam) || 30;
            const fixedDate = (respectFixedDate && exam.date && /^\d{4}-\d{2}-\d{2}$/.test(exam.date)) ? exam.date : null;
            const fixedStart = (respectFixedTime && exam.time && !isNaN(parseTimeToMins(exam.time))) ? parseTimeToMins(exam.time) : null;

            const candidateDates = fixedDate ? [fixedDate] : datePool;
            const excludeIds = exam.id != null ? [exam.id] : [];

            let bestChoice = null;

            candidateDates.forEach(dateStr => {
                const daySched = getRoomGapsForDate(workingDb, dateStr, {
                    ...opts,
                    excludeExamIds: excludeIds
                });

                // Aday başlangıç dakikaları belirle
                const timeSet = new Set();
                if (fixedStart !== null) {
                    timeSet.add(fixedStart);
                } else {
                    preferredTimes.forEach(tStr => {
                        const m = parseTimeToMins(tStr);
                        if (!isNaN(m) && m >= daySched.dayStart && m + dur <= daySched.dayEnd) {
                            timeSet.add(m);
                        }
                    });
                    daySched.classrooms.forEach(c => {
                        c.gaps.forEach(g => {
                            if (g.duration >= dur) timeSet.add(g.startMin);
                        });
                    });
                }

                timeSet.forEach(startMin => {
                    const endMin = startMin + dur;
                    const freeRooms = daySched.classrooms
                        .filter(c => isRoomFreeAt(c, startMin, endMin))
                        .map(c => c.room);
                    if (freeRooms.length === 0) return;

                    const combos = findMultiRoomCombinations(freeRooms, neededCap, {
                        allowMultiRoom,
                        maxRooms: opts.maxRooms || 4
                    });

                    // En iyi ilk 3 derslik kombinasyonunu değerlendir
                    combos.slice(0, 3).forEach(combo => {
                        // Boşluğa hizalama bilgisini çıkar
                        const primaryEntry = daySched.classrooms.find(c => c.room.id === combo.rooms[0].id);
                        const matchingGap = primaryEntry && primaryEntry.gaps.find(g => g.startMin <= startMin && g.endMin >= endMin);

                        const evalRes = evaluatePlacement(workingDb, exam, dateStr, startMin, combo.rooms, {
                            ...opts,
                            avoidSameYearConflict: avoidSameYear,
                            excludeExamIds: excludeIds,
                            gapStartMin: matchingGap ? matchingGap.startMin : undefined,
                            gapEndMin: matchingGap ? matchingGap.endMin : undefined
                        });

                        if (avoidSameYear && evalRes.conflicts.sameYearConflicts.length > 0) return;
                        if (evalRes.conflicts.proctorConflicts.length > 0) return;
                        if (combo.totalCapacity < neededCap) return;

                        // Günlük denge bonusu (sınavları haftaya yay)
                        const dayLoad = dayExamCounts.get(dateStr) || 0;
                        const spreadBonus = fixedDate ? 0 : Math.max(-10, 6 - dayLoad * 2);
                        const totalRankScore = evalRes.score + spreadBonus;

                        if (!bestChoice || totalRankScore > bestChoice.rankScore) {
                            bestChoice = {
                                rankScore: totalRankScore,
                                exam,
                                date: dateStr,
                                startMin,
                                endMin,
                                time: minsToTime(startMin),
                                rooms: combo.rooms,
                                locationStr: combo.rooms.map(r => r.name).join(' / '),
                                ...evalRes
                            };
                        }
                    });
                });
            });

            if (bestChoice) {
                placements.push(bestChoice);
                dayExamCounts.set(bestChoice.date, (dayExamCounts.get(bestChoice.date) || 0) + 1);

                // Sanal çalışma DB'sini güncelle
                const idx = exam.id != null ? workingDb.exams.findIndex(e => String(e.id) === String(exam.id)) : -1;
                if (idx >= 0) {
                    workingDb.exams[idx] = {
                        ...workingDb.exams[idx],
                        date: bestChoice.date,
                        time: bestChoice.time,
                        location: bestChoice.locationStr
                    };
                } else {
                    workingDb.exams.push({
                        ...exam,
                        id: exam.id || ('virtual_' + placements.length),
                        date: bestChoice.date,
                        time: bestChoice.time,
                        location: bestChoice.locationStr
                    });
                }
            } else {
                unplaced.push({
                    exam,
                    reason: neededCap > 0
                        ? `Seçili aralıkta ${neededCap} kişilik ve ${dur} dk boş/çakışmasız derslik bulunamadı.`
                        : `Seçili aralıkta ${dur} dk uygun boşluk bulunamadı.`
                });
            }
        });

        const avgScore = placements.length
            ? Math.round(placements.reduce((a, p) => a + p.score, 0) / placements.length)
            : 0;
        const avgUtil = placements.length
            ? Math.round(placements.reduce((a, p) => a + p.utilizationPct, 0) / placements.length)
            : 0;

        return {
            placements,
            unplaced,
            summary: {
                total: queue.length,
                placedCount: placements.length,
                unplacedCount: unplaced.length,
                avgScore,
                avgUtil,
                multiRoomCount: placements.filter(p => p.rooms.length > 1).length
            }
        };
    }

    // ------------------------------------------------------------------ Dış Doluluk Metin / Excel Ayrıştırıcı
    function parseTurkishDateToISO(dateStr) {
        if (!dateStr) return null;
        const mIso = String(dateStr).match(/(\d{4})-(\d{2})-(\d{2})/);
        if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;

        const m = String(dateStr).match(/(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})/);
        if (m) {
            const day = String(m[1]).padStart(2, '0');
            const month = MONTH_MAP[m[2].toLocaleLowerCase('tr-TR')] || '01';
            return `${m[3]}-${month}-${day}`;
        }
        const mNum = String(dateStr).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
        if (mNum) {
            return `${mNum[3]}-${String(mNum[2]).padStart(2, '0')}-${String(mNum[1]).padStart(2, '0')}`;
        }
        return null;
    }

    function parseExternalOccupancyText(rawText, classrooms = DEFAULT_CLASSROOMS) {
        if (!rawText || !String(rawText).trim()) return [];
        const lines = String(rawText).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const blocks = [];

        lines.forEach((line, idx) => {
            // Başlık satırlarını atla
            if (/^(programı|tarih|dersin kodu|derslik)/i.test(line) && !/\d{4}/.test(line)) return;

            // CSV / Tab ayrılmış satırlar veya düz metin
            const dateISO = parseTurkishDateToISO(line);
            const mTime = line.match(/(\d{1,2}[:.]\d{2})(?:\s*[-–—]\s*(\d{1,2}[:.]\d{2}))?/);
            if (!dateISO || !mTime) return;

            const startMin = parseTimeToMins(mTime[1]);
            if (isNaN(startMin)) return;
            let duration = 90;
            if (mTime[2]) {
                const endMin = parseTimeToMins(mTime[2]);
                if (!isNaN(endMin) && endMin > startMin) duration = endMin - startMin;
            } else {
                const mDur = line.match(/\b(\d{2,3})\s*(?:dk|dakika)\b/i);
                if (mDur) duration = parseInt(mDur[1], 10);
            }

            // Derslik eşleştirme: satır içinde bilinen dersliklerden veya regex desenlerinden ara
            let matchedRooms = [];
            const mExplicitLoc = line.match(/(Merkez Amfi\s*\d+(?:\s*[\/+,]\s*(?:Merkez Amfi\s*)?\d+)*|Elektronik Müh\.?\s*[A-Z]?\d+(?:\s*[\/+,]\s*[A-Z]?\d+)*|Derslik\s*\d+(?:\s*[\/+,]\s*(?:Derslik\s*)?\d+)*|Amfi\s*\d+)/i);
            if (mExplicitLoc) {
                matchedRooms = parseLocationTokens(mExplicitLoc[1]);
            }
            if (matchedRooms.length === 0 && Array.isArray(classrooms)) {
                const normLine = compactRoomKey(line);
                classrooms.forEach(r => {
                    const rk = compactRoomKey(r.name);
                    if (rk && normLine.includes(rk)) matchedRooms.push(r.name);
                    else if (Array.isArray(r.aliases)) {
                        const hit = r.aliases.find(a => compactRoomKey(a).length >= 2 && normLine.includes(compactRoomKey(a)));
                        if (hit) matchedRooms.push(r.name);
                    }
                });
            }
            if (matchedRooms.length === 0) return;

            // Başlık / Bölüm çıkarma
            const mDept = line.match(/^(Matematik|Fizik|Kimya|Moleküler Biyoloji ve\s*Genetik|Veri Bilimi ve Analitiği|Bilgisayar|Biyomühendislik|Elektronik|Çevre|İşletme|Mimarlık)/i);
            const department = mDept ? mDept[1].trim() : 'Diğer Bölüm';

            const mCode = line.match(/\b([A-ZÇĞİÖŞÜ]{2,5}\s*\d{3}[A-Z]?)\b/);
            const title = mCode ? `${mCode[1]} (${department})` : line.slice(0, 48);

            matchedRooms.forEach(roomName => {
                blocks.push({
                    id: `ext_${Date.now()}_${idx}_${compactRoomKey(roomName)}`,
                    roomName,
                    date: dateISO,
                    time: minsToTime(startMin),
                    duration,
                    title,
                    department,
                    source: 'import'
                });
            });
        });

        return blocks;
    }

    // ------------------------------------------------------------------ Tarayıcı UI Katmanı
    let _cpState = {
        activeTab: 'timeline',
        selectedDate: '',
        buildingFilter: 'all',
        minCapacityFilter: 0,
        lastAiPlan: null,
        customQueue: [],
        gapModalData: null,
        parsedImportPreview: [],
        extPasteText: '',
        aiStartDate: '',
        aiEndDate: ''
    };

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function getDefaultPlannerDate() {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const today = new Date().toISOString().slice(0, 10);
        if (db && Array.isArray(db.exams) && db.exams.length) {
            const upcoming = db.exams
                .filter(e => e.date && e.date >= today)
                .map(e => e.date)
                .sort();
            if (upcoming.length > 0) return upcoming[0];
            const latest = db.exams.map(e => e.date).filter(Boolean).sort().pop();
            if (latest) return latest;
        }
        return today;
    }

    function getUnplacedOrConflictingExams(db) {
        const list = [];
        const locConflicts = typeof getLocationConflicts === 'function' ? getLocationConflicts() : new Set();
        const bugun = new Date();
        const bugunStr = `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, '0')}-${String(bugun.getDate()).padStart(2, '0')}`;
        const simdiDk = bugun.getHours() * 60 + bugun.getMinutes();
        (db.exams || []).forEach(ex => {
            if (!ex || ex.isNonExam) return;
            // Geçmiş / başlamış sınavlar planlamaya girmez
            if (ex.date && ex.date < bugunStr) return;
            if (ex.date === bugunStr && !isNaN(parseTimeToMins(ex.time)) && parseTimeToMins(ex.time) <= simdiDk) return;
            const tokens = parseLocationTokens(ex.location);
            const isGen = isGenericLocation(ex.location) || tokens.length === 0;
            const hasConflict = locConflicts.has(ex.id);
            const matchedCap = tokens.reduce((sum, tok) => {
                const r = matchClassroom(tok, db.classrooms);
                return sum + (r ? (Number(r.capacity) || 0) : 0);
            }, 0);
            const needCap = getExamCapacityNum(ex);
            const capShort = needCap > 0 && matchedCap > 0 && matchedCap < needCap;

            if (isGen || hasConflict || capShort) {
                list.push({
                    ...ex,
                    _issue: hasConflict ? 'Derslik Çakışması' : (capShort ? `Kapasite Yetersiz (${matchedCap}/${needCap})` : 'Derslik Belirsiz')
                });
            }
        });
        return list;
    }

    function renderClassroomPlanner() {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        if (!db) return;
        ensureClassroomPlannerData(db);

        if (!_cpState.selectedDate) {
            _cpState.selectedDate = getDefaultPlannerDate();
        }

        const sec = document.getElementById('section-classroom-planner');
        if (!sec) return;

        const activeRooms = db.classrooms.filter(r => r.active !== false);
        const totalSeats = activeRooms.reduce((a, r) => a + (Number(r.capacity) || 0), 0);
        const kapasitesiz = activeRooms.filter(r => !(Number(r.capacity) > 0)).length;
        const daySched = getRoomGapsForDate(db, _cpState.selectedDate, {
            building: _cpState.buildingFilter,
            minCapacity: _cpState.minCapacityFilter
        });
        const totalGapCount = daySched.classrooms.reduce((a, c) => a + c.gaps.length, 0);
        const totalFreeHours = Math.round(daySched.classrooms.reduce((a, c) => a + c.totalFreeMinutes, 0) / 6) / 10;
        const needingRooms = getUnplacedOrConflictingExams(db);

        // KPI Şeridi
        const kpiEl = document.getElementById('cp-kpi-strip');
        if (kpiEl) {
            kpiEl.innerHTML = `
                <div class="cp-kpi-card">
                    <span class="cp-kpi-label">Aktif Derslik</span>
                    <strong class="cp-kpi-val">${activeRooms.length}</strong>
                    <span class="cp-kpi-sub">${new Set(activeRooms.map(r => r.building)).size} farklı bina</span>
                </div>
                <div class="cp-kpi-card">
                    <span class="cp-kpi-label">Toplam Sınav Kapasitesi</span>
                    <strong class="cp-kpi-val">${totalSeats.toLocaleString('tr-TR')}</strong>
                    <span class="cp-kpi-sub">${kapasitesiz ? `⚠️ ${kapasitesiz} dersliğin kapasitesi girilmedi (önerilere katılmaz)` : 'eşzamanlı öğrenci'}</span>
                </div>
                <div class="cp-kpi-card cp-kpi-green">
                    <span class="cp-kpi-label">Seçili Gün Boşlukları</span>
                    <strong class="cp-kpi-val">${totalGapCount} <small>aralık</small></strong>
                    <span class="cp-kpi-sub">${totalFreeHours} saat müsait slot</span>
                </div>
                <div class="cp-kpi-card ${needingRooms.length > 0 ? 'cp-kpi-amber' : 'cp-kpi-green'}">
                    <span class="cp-kpi-label">Derslik Bekleyen / Çakışan</span>
                    <strong class="cp-kpi-val">${needingRooms.length + _cpState.customQueue.length}</strong>
                    <span class="cp-kpi-sub">${needingRooms.length} sistem · ${_cpState.customQueue.length} kuyruk</span>
                </div>
            `;
        }

        // Sekme içeriklerini güncelle
        if (_cpState.activeTab === 'timeline') renderTimelineTab(db, daySched, needingRooms);
        else if (_cpState.activeTab === 'ai-solver') renderAiSolverTab(db, needingRooms);
        else if (_cpState.activeTab === 'rooms') renderRoomsTab(db);
        else if (_cpState.activeTab === 'blocks') renderBlocksTab(db);
    }

    function renderTimelineTab(db, daySched, needingRooms) {
        const container = document.getElementById('cp-tab-timeline');
        if (!container) return;

        const buildings = ['all', ...new Set(db.classrooms.map(r => r.building || 'Genel'))];
        const startM = daySched.dayStart;
        const endM = daySched.dayEnd;
        const span = Math.max(1, endM - startM);

        // Saat başı işaretleri
        const ticks = [];
        for (let m = Math.ceil(startM / 60) * 60; m <= endM; m += 120) {
            const leftPct = ((m - startM) / span) * 100;
            ticks.push(`<span class="cp-time-tick" style="left:${leftPct.toFixed(2)}%;">${minsToTime(m)}</span>`);
        }

        const rowsHtml = daySched.classrooms.length === 0
            ? `<div class="cp-empty">Seçili filtreye uygun aktif derslik bulunamadı. "Derslik Havuzu" sekmesinden derslik ekleyebilirsiniz.</div>`
            : daySched.classrooms.map(entry => {
                const { room, busyBlocks, gaps, occupancyPct } = entry;
                const blocksHtml = busyBlocks.map(b => {
                    const s = Math.max(startM, b.startMin);
                    const e = Math.min(endM, b.endMin);
                    if (e <= s) return '';
                    const left = ((s - startM) / span) * 100;
                    const width = ((e - s) / span) * 100;
                    const cls = b.kind === 'exam' ? (b.isDraft ? 'cp-block-draft' : 'cp-block-exam') : (b.kind === 'external' ? 'cp-block-external' : 'cp-block-weekly');
                    const titleAttr = `${b.title} (${minsToTime(b.startMin)}–${minsToTime(b.endMin)})`;
                    return `<div class="cp-slot-block ${cls}" style="left:${left.toFixed(2)}%; width:${Math.max(2, width).toFixed(2)}%;" title="${esc(titleAttr)}">
                        <span class="cp-slot-text">${esc(b.title)}</span>
                        <span class="cp-slot-time">${minsToTime(b.startMin)}–${minsToTime(b.endMin)}</span>
                    </div>`;
                }).join('');

                const gapsHtml = gaps.map(g => {
                    const left = ((g.startMin - startM) / span) * 100;
                    const width = ((g.endMin - g.startMin) / span) * 100;
                    return `<button type="button" class="cp-slot-gap" style="left:${left.toFixed(2)}%; width:${Math.max(3, width).toFixed(2)}%;"
                        onclick="openGapRecommendModal('${esc(room.id)}','${esc(g.date)}',${g.startMin},${g.endMin})"
                        title="Boşluk: ${minsToTime(g.startMin)}–${minsToTime(g.endMin)} (${g.duration} dk). Uygun sınavları görmek için tıklayın!">
                        <span>+ ${g.duration} dk</span>
                    </button>`;
                }).join('');

                return `
                    <div class="cp-timeline-row">
                        <div class="cp-room-meta">
                            <div class="cp-room-title">
                                <strong>${esc(room.name)}</strong>
                                <span class="cp-cap-pill">${Number(room.capacity) > 0 ? room.capacity + ' kişi' : 'kapasite girilmedi'}</span>
                            </div>
                            <div class="cp-room-sub">${esc(room.building)} · %${occupancyPct} dolu · ${gaps.length} boşluk</div>
                        </div>
                        <div class="cp-track">
                            ${gapsHtml}
                            ${blocksHtml}
                        </div>
                    </div>
                `;
            }).join('');

        const unmatchedNote = daySched.unmatchedBlocks.length > 0
            ? `<div class="cp-alert-banner">⚠️ Bu tarihte derslik havuzuyla eşleşmeyen <b>${daySched.unmatchedBlocks.length}</b> kayıt var (${daySched.unmatchedBlocks.slice(0, 3).map(b => esc(b.roomToken)).join(', ')}). "Derslik Havuzu"ndan tek tıkla keşfedebilirsiniz.</div>`
            : '';

        container.innerHTML = `
            <div class="cp-toolbar">
                <div class="cp-toolbar-group">
                    <button type="button" class="btn-secondary" onclick="shiftPlannerDate(-1)" title="Önceki Gün">◀</button>
                    <input type="date" id="cp-date-input" value="${esc(_cpState.selectedDate)}" onchange="setPlannerDate(this.value)" class="cp-input">
                    <button type="button" class="btn-secondary" onclick="shiftPlannerDate(1)" title="Sonraki Gün">▶</button>
                </div>
                <div class="cp-toolbar-group">
                    <select id="cp-building-filter" onchange="setPlannerBuilding(this.value)" class="cp-input">
                        ${buildings.map(b => `<option value="${esc(b)}" ${_cpState.buildingFilter === b ? 'selected' : ''}>${b === 'all' ? 'Tüm Binalar' : esc(b)}</option>`).join('')}
                    </select>
                    <select id="cp-mincap-filter" onchange="setPlannerMinCap(this.value)" class="cp-input">
                        <option value="0" ${_cpState.minCapacityFilter == 0 ? 'selected' : ''}>Tüm Kapasiteler</option>
                        <option value="45" ${_cpState.minCapacityFilter == 45 ? 'selected' : ''}>45+ kişi</option>
                        <option value="60" ${_cpState.minCapacityFilter == 60 ? 'selected' : ''}>60+ kişi</option>
                        <option value="100" ${_cpState.minCapacityFilter == 100 ? 'selected' : ''}>100+ kişi (Amfi)</option>
                    </select>
                </div>
                <div class="cp-legend">
                    <span><i class="cp-dot cp-dot-gap"></i> Boşluk (Tıkla → AI Öner)</span>
                    <span><i class="cp-dot cp-dot-exam"></i> Sınav</span>
                    <span><i class="cp-dot cp-dot-ext"></i> Dış Bölüm</span>
                    <span><i class="cp-dot cp-dot-wk"></i> Rutin Ders</span>
                </div>
            </div>
            ${unmatchedNote}
            ${needingRooms.length > 0 ? `<div class="cp-info-banner">💡 Sistemde dersliği belirsiz veya çakışan <b>${needingRooms.length}</b> sınav var. Yeşil boşluklara tıklayarak bu sınavları hemen yerleştirebilir veya <b>"AI Otomatik Yerleştirme"</b> sekmesini kullanabilirsiniz.</div>` : ''}
            <div class="cp-timeline-wrap">
                <div class="cp-timeline-header">
                    <div class="cp-room-meta"><strong>Derslik / Kapasite</strong></div>
                    <div class="cp-time-axis">${ticks.join('')}</div>
                </div>
                ${rowsHtml}
            </div>
        `;
    }

    function renderAiSolverTab(db, needingRooms) {
        const container = document.getElementById('cp-tab-ai-solver');
        if (!container) return;

        const catalog = (typeof getCourseCatalog === 'function' ? getCourseCatalog() : db.courseCatalog) || [];
        const startDate = _cpState.aiStartDate || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = _cpState.aiEndDate || addDaysISO(startDate, 6);

        const combinedTargets = [
            ...needingRooms.map(e => ({ ...e, _source: 'db' })),
            ..._cpState.customQueue.map(e => ({ ...e, _source: 'queue' }))
        ];

        const queueRows = combinedTargets.length === 0
            ? `<tr><td colspan="7" class="cp-empty-cell">Yerleştirilecek sınav kuyruğu boş. Yukarıdan müfredat derslerini ekleyin veya dersliği belirsiz sınavlar burada otomatik listelenir.</td></tr>`
            : combinedTargets.map((ex, i) => `
                <tr>
                    <td>
                        <span class="cp-badge ${ex._source === 'db' ? 'cp-badge-amber' : 'cp-badge-indigo'}">${esc(ex._issue || 'Yeni Taslak')}</span>
                    </td>
                    <td><strong>${esc(ex.name)}</strong><div class="cp-sub-text">${esc(ex.lecturer || '-')}</div></td>
                    <td>${getExamCapacityNum(ex) || 50} kişi</td>
                    <td>${parseInt(ex.duration, 10) || 90} dk</td>
                    <td>${ex.date ? esc(ex.date) : '<span class="cp-muted">AI Seçsin</span>'}</td>
                    <td>${ex.time ? esc(ex.time) : '<span class="cp-muted">AI Seçsin</span>'}</td>
                    <td style="text-align:right;">
                        ${ex._source === 'queue'
                            ? `<button type="button" class="btn-delete" style="padding:3px 8px; font-size:0.75rem;" onclick="removeFromPlannerQueue('${esc(ex.id)}')">Çıkar</button>`
                            : `<span class="cp-muted" style="font-size:0.75rem;">Sistem Sınavı</span>`}
                    </td>
                </tr>
            `).join('');

        let planHtml = '';
        if (_cpState.lastAiPlan) {
            const plan = _cpState.lastAiPlan;
            const s = plan.summary;
            planHtml = `
                <div class="cp-plan-result">
                    <div class="cp-plan-header">
                        <div>
                            <h3>🧠 AI Yerleştirme Önerisi Hazır</h3>
                            <p class="cp-sub-text">${s.placedCount}/${s.total} sınav yerleştirildi · Ortalama AI Uyum Skoru: <b>%${s.avgScore}</b> · Ortalama Kapasite Doluluğu: <b>%${s.avgUtil}</b> · Çoklu derslik: <b>${s.multiRoomCount}</b></p>
                        </div>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                            <button type="button" class="btn-secondary" onclick="clearAiPlanPreview()">Temizle</button>
                            ${plan.placements.length > 0 ? `<button type="button" class="btn-primary" style="background:linear-gradient(135deg,#10b981,#059669);" onclick="applyClassroomAiPlan()">✅ Planı Programa İşle (${plan.placements.length})</button>` : ''}
                        </div>
                    </div>
                    <div class="table-container" style="margin-top:0.75rem;">
                        <table>
                            <thead>
                                <tr>
                                    <th>AI Skor</th>
                                    <th>Sınav</th>
                                    <th>Tarih & Saat</th>
                                    <th>Önerilen Derslik(ler)</th>
                                    <th>Doluluk</th>
                                    <th>Gerekçe & Uyarılar</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${plan.placements.map(p => `
                                    <tr>
                                        <td><span class="cp-score-pill ${p.score >= 85 ? 'high' : (p.score >= 65 ? 'mid' : 'low')}">%${p.score}</span></td>
                                        <td><strong>${esc(p.exam.name)}</strong><div class="cp-sub-text">${p.neededCap} kişi · ${parseInt(p.exam.duration, 10) || 90} dk</div></td>
                                        <td><strong>${esc(p.date)}</strong><div class="cp-sub-text">${esc(p.time)}–${minsToTime(p.endMin)}</div></td>
                                        <td><strong>${esc(p.locationStr)}</strong><div class="cp-sub-text">Toplam ${p.totalCap} koltuk</div></td>
                                        <td>
                                            <div class="cp-util-bar"><span style="width:${Math.min(100, p.utilizationPct)}%;"></span></div>
                                            <small>%${p.utilizationPct}</small>
                                        </td>
                                        <td>
                                            <div class="cp-reason-tags">
                                                ${p.reasons.map(r => `<span class="cp-tag-ok">${esc(r)}</span>`).join('')}
                                                ${p.warnings.map(w => `<span class="cp-tag-warn">⚠️ ${esc(w)}</span>`).join('')}
                                            </div>
                                        </td>
                                    </tr>
                                `).join('')}
                                ${plan.unplaced.map(u => `
                                    <tr class="cp-row-unplaced">
                                        <td><span class="cp-score-pill low">Yerleşmedi</span></td>
                                        <td><strong>${esc(u.exam.name)}</strong></td>
                                        <td colspan="4" style="color:var(--accent-red);">${esc(u.reason)}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        }

        container.innerHTML = `
            <div class="cp-solver-grid">
                <div class="cp-card">
                    <h3>1. Kuyruğa Sınav Ekle</h3>
                    <div class="cp-form-row">
                        <div class="form-group">
                            <label>Katalogdan Ders Seç (${catalog.length})</label>
                            <select id="cp-q-course" class="cp-input">
                                <option value="">-- Özel Sınav Adı Yaz veya Seç --</option>
                                ${catalog.map((c, idx) => `<option value="${idx}">${esc(c.code)} - ${esc(c.name)} (${esc(c.year)})</option>`).join('')}
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Sınav / Ders Adı</label>
                            <input type="text" id="cp-q-name" class="cp-input" placeholder="Örn: MATH 211 - Analysis III">
                        </div>
                    </div>
                    <div class="cp-form-row cp-form-4">
                        <div class="form-group">
                            <label>Öğrenci Mevcudu</label>
                            <input type="number" id="cp-q-cap" class="cp-input" value="75" min="1" max="1000">
                        </div>
                        <div class="form-group">
                            <label>Süre (dk)</label>
                            <input type="number" id="cp-q-dur" class="cp-input" value="90" min="30" max="300" step="5">
                        </div>
                        <div class="form-group">
                            <label>Sabit Tarih (Ops.)</label>
                            <input type="date" id="cp-q-date" class="cp-input">
                        </div>
                        <div class="form-group">
                            <label>Sabit Saat (Ops.)</label>
                            <input type="time" id="cp-q-time" class="cp-input">
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:0.5rem;">
                        <button type="button" class="btn-primary" onclick="addCustomExamToPlannerQueue()">+ Kuyruğa Ekle</button>
                    </div>
                </div>

                <div class="cp-card">
                    <h3>2. AI Optimizasyon Ayarları</h3>
                    <div class="cp-form-row">
                        <div class="form-group">
                            <label>Dönem Başlangıcı</label>
                            <input type="date" id="cp-ai-start" class="cp-input" value="${esc(startDate)}" onchange="setAiDateRange()">
                        </div>
                        <div class="form-group">
                            <label>Dönem Bitişi</label>
                            <input type="date" id="cp-ai-end" class="cp-input" value="${esc(endDate)}" onchange="setAiDateRange()">
                        </div>
                    </div>
                    <div class="cp-checkbox-list">
                        <label><input type="checkbox" id="cp-opt-multi" checked> Tek derslik yetmezse aynı binadaki sınıfları birleştir (Z02 + Z03)</label>
                        <label><input type="checkbox" id="cp-opt-year" checked> Aynı sınıf düzeyi (1., 2., 3., 4. sınıf) çakışmasını engelle</label>
                        <label><input type="checkbox" id="cp-opt-weekends"> Hafta sonlarını (Cts/Paz) da yerleştirme havuzuna kat</label>
                        <label><input type="checkbox" id="cp-opt-proctor"> Yerleştirilen yeni sınavlara AI ile gözetmen de öner/ata</label>
                    </div>
                    <button type="button" class="btn-primary cp-ai-run-btn" onclick="runClassroomAiSolver()">🧠 Yapay Zeka ile En Uygun Derslikleri Bul</button>
                </div>
            </div>

            <div class="cp-card" style="margin-top:1rem;">
                <h3>Yerleştirilecek Sınav Kuyruğu (${combinedTargets.length})</h3>
                <div class="table-container" style="margin-top:0.5rem;">
                    <table>
                        <thead>
                            <tr>
                                <th>Durum</th>
                                <th>Sınav / Hoca</th>
                                <th>Mevcut</th>
                                <th>Süre</th>
                                <th>Tarih</th>
                                <th>Saat</th>
                                <th style="text-align:right;">İşlem</th>
                            </tr>
                        </thead>
                        <tbody>${queueRows}</tbody>
                    </table>
                </div>
            </div>
            ${planHtml}
        `;

        const courseSel = document.getElementById('cp-q-course');
        if (courseSel) {
            courseSel.addEventListener('change', () => {
                const c = catalog[parseInt(courseSel.value, 10)];
                if (c) {
                    const nameEl = document.getElementById('cp-q-name');
                    if (nameEl) nameEl.value = `${c.code} - ${c.name}`;
                }
            });
        }
    }

    function renderRoomsTab(db) {
        const container = document.getElementById('cp-tab-rooms');
        if (!container) return;

        const rows = db.classrooms.map(r => `
            <tr>
                <td><strong>${esc(r.name)}</strong>${r.aliases && r.aliases.length ? `<div class="cp-sub-text">Takma adlar: ${esc(r.aliases.join(', '))}</div>` : ''}</td>
                <td>${esc(r.building || 'Genel')}</td>
                <td>${esc(r.floor || '-')}</td>
                <td>${Number(r.capacity) > 0 ? `<strong>${Number(r.capacity)}</strong> kişi` : '<span style="color:#f59e0b; font-weight:700;" title="Kapasitesi girilmeyen derslik önerilere katılmaz">⚠️ girilmedi</span>'}</td>
                <td>${esc(r.type || 'Derslik')}</td>
                <td>
                    <label class="switch" style="margin:0;">
                        <input type="checkbox" ${r.active !== false ? 'checked' : ''} onchange="togglePlannerRoomActive('${esc(r.id)}', this.checked)">
                        <span class="slider round"></span>
                    </label>
                </td>
                <td style="text-align:right;">
                    <button type="button" class="btn-secondary" style="padding:3px 8px; font-size:0.75rem;" onclick="editPlannerRoomCap('${esc(r.id)}')">Kapasite</button>
                    <button type="button" class="btn-delete" style="padding:3px 8px; font-size:0.75rem;" onclick="deletePlannerRoom('${esc(r.id)}')">Sil</button>
                </td>
            </tr>
        `).join('');

        container.innerHTML = `
            <div class="cp-card">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <h3>Yeni Derslik Ekle</h3>
                    <button type="button" class="btn-secondary" onclick="discoverAndAddRoomsFromExams()">🔍 Kayıtlı Sınavlardan Derslikleri Keşfet</button>
                </div>
                <div class="cp-form-row cp-form-5" style="margin-top:0.75rem;">
                    <input type="text" id="cp-room-name" class="cp-input" placeholder="Derslik Adı (ör. Amfi 5)">
                    <input type="text" id="cp-room-building" class="cp-input" placeholder="Bina (ör. Merkez Amfiler)">
                    <input type="text" id="cp-room-floor" class="cp-input" placeholder="Kat (ör. Zemin)">
                    <input type="number" id="cp-room-cap" class="cp-input" placeholder="Kapasite" value="60" min="5" max="1000">
                    <button type="button" class="btn-primary" onclick="addPlannerRoom()">+ Derslik Ekle</button>
                </div>
                <div style="margin-top:0.5rem;">
                    <input type="text" id="cp-room-aliases" class="cp-input" placeholder="Takma adlar (virgülle ayırın, ör: A5, Amfi-5)" style="width:100%;">
                </div>
            </div>
            <div class="table-container" style="margin-top:1rem;">
                <table>
                    <thead>
                        <tr>
                            <th>Derslik</th>
                            <th>Bina</th>
                            <th>Kat</th>
                            <th>Sınav Kapasitesi</th>
                            <th>Tür</th>
                            <th>Aktif</th>
                            <th style="text-align:right;">İşlem</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        `;
    }

    function renderBlocksTab(db) {
        const container = document.getElementById('cp-tab-blocks');
        if (!container) return;

        const dayNames = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
        const extRows = (db.externalRoomBlocks || []).map(b => `
            <tr>
                <td>${esc(b.date)}</td>
                <td>${esc(b.time)} (${b.duration || 90} dk)</td>
                <td><strong>${esc(b.roomName)}</strong></td>
                <td>${esc(b.title)}</td>
                <td style="text-align:right;"><button type="button" class="btn-delete" style="padding:2px 8px; font-size:0.75rem;" onclick="deleteExternalRoomBlock('${esc(b.id)}')">Sil</button></td>
            </tr>
        `).join('') || `<tr><td colspan="5" class="cp-empty-cell">Henüz dış bölüm sınavı veya etkinlik doluluğu eklenmemiş.</td></tr>`;

        const wkRows = (db.weeklyRoomBlocks || []).map(w => `
            <tr>
                <td>${dayNames[Number(w.dayOfWeek)] || '-'}</td>
                <td>${esc(w.startTime)}–${esc(w.endTime)}</td>
                <td><strong>${esc(w.roomName)}</strong></td>
                <td>${esc(w.title)}${w.department ? ` <span class="cp-sub-text">· ${esc(w.department)}</span>` : ''}</td>
                <td class="cp-sub-text" style="white-space:nowrap;">${w.validFrom || w.validTo ? `${esc(w.validFrom || '…')} – ${esc(w.validTo || '…')}` : '<span title="Geçerlilik tarihi yok: final haftalarında da dolu sayılır">süresiz ⚠️</span>'}</td>
                <td style="text-align:right;"><button type="button" class="btn-delete" style="padding:2px 8px; font-size:0.75rem;" onclick="deleteWeeklyRoomBlock('${esc(w.id)}')">Sil</button></td>
            </tr>
        `).join('') || `<tr><td colspan="6" class="cp-empty-cell">Henüz haftalık rutin ders saati eklenmemiş.</td></tr>`;

        container.innerHTML = `
            <div class="cp-card" id="cp-pdf-okuyucu" style="margin-bottom:1rem;"></div>
            <div class="cp-solver-grid">
                <div class="cp-card">
                    <h3>📥 Dış Bölüm Sınavlarını / Doluluklarını İçe Aktar</h3>
                    <p class="cp-sub-text">Fakülte sınav programı metnini yapıştırın veya Excel (.xlsx/.csv) / PDF yükleyin; derslikler bu saatlerde dolu işaretlenir.</p>
                    <div style="display:flex; gap:8px; margin:0.5rem 0; flex-wrap:wrap;">
                        <input type="file" id="cp-ext-file" accept=".xlsx,.xls,.csv,.pdf,.txt" onchange="handleExternalOccupancyFile(event)" class="cp-input" style="flex:1;">
                    </div>
                    <textarea id="cp-ext-paste" rows="4" class="cp-input" style="width:100%;" oninput="syncExtPasteText(this.value)" placeholder="Örn: Fizik 26 ENG 111 Vize 23 Kasım 2026 Pazartesi 18:15 Merkez Amfi 1">${esc(_cpState.extPasteText)}</textarea>
                    <div style="display:flex; gap:8px; margin-top:0.5rem; justify-content:flex-end;">
                        <button type="button" class="btn-secondary" onclick="previewExternalOccupancyPaste()">🔍 Ayrıştır & Önizle</button>
                        ${_cpState.parsedImportPreview.length > 0 ? `<button type="button" class="btn-primary" onclick="commitExternalOccupancyPreview()">✅ ${_cpState.parsedImportPreview.length} Doluluğu Kaydet</button>` : ''}
                    </div>
                </div>

                <div class="cp-card">
                    <h3>🔁 Haftalık Rutin Ders Programı Ekle</h3>
                    <p class="cp-sub-text">Dönem içi haftalık rutin ders saatlerini ekleyerek sadece ders aralarındaki boşlukları görün.</p>
                    <div class="cp-form-row cp-form-4" style="margin-top:0.5rem;">
                        <select id="cp-wk-room" class="cp-input">
                            ${db.classrooms.map(r => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('')}
                        </select>
                        <select id="cp-wk-day" class="cp-input">
                            <option value="1">Pazartesi</option>
                            <option value="2">Salı</option>
                            <option value="3">Çarşamba</option>
                            <option value="4">Perşembe</option>
                            <option value="5">Cuma</option>
                        </select>
                        <input type="time" id="cp-wk-start" class="cp-input" value="09:30">
                        <input type="time" id="cp-wk-end" class="cp-input" value="12:20">
                    </div>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <input type="text" id="cp-wk-title" class="cp-input" placeholder="Ders / Açıklama (ör. MAT 111 Ders)">
                        <button type="button" class="btn-primary" onclick="addWeeklyRoomBlock()">+ Rutin Blok Ekle</button>
                    </div>
                </div>
            </div>

            <div class="cp-solver-grid" style="margin-top:1rem;">
                <div class="cp-card">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <h3>Dış Doluluklar (${(db.externalRoomBlocks || []).length})</h3>
                        ${(db.externalRoomBlocks || []).length ? `<button type="button" class="btn-delete" style="padding:3px 8px; font-size:0.75rem;" onclick="clearAllExternalRoomBlocks()">Tümünü Temizle</button>` : ''}
                    </div>
                    <div class="table-container" style="margin-top:0.5rem; max-height:280px; overflow:auto;">
                        <table><thead><tr><th>Tarih</th><th>Saat</th><th>Derslik</th><th>Açıklama</th><th></th></tr></thead><tbody>${extRows}</tbody></table>
                    </div>
                </div>
                <div class="cp-card">
                    <h3>Haftalık Rutin Bloklar (${(db.weeklyRoomBlocks || []).length})</h3>
                    <div class="table-container" style="margin-top:0.5rem; max-height:280px; overflow:auto;">
                        <table><thead><tr><th>Gün</th><th>Saat</th><th>Derslik</th><th>Ders</th><th>Geçerlilik</th><th></th></tr></thead><tbody>${wkRows}</tbody></table>
                    </div>
                </div>
            </div>
        `;
        if (typeof window !== 'undefined' && window.DersProgramiOkuyucu && typeof window.DersProgramiOkuyucu.panelCiz === 'function') window.DersProgramiOkuyucu.panelCiz();
    }

    // ------------------------------------------------------------------ Etkileşim İşleyicileri
    if (typeof window !== 'undefined') {
    window.renderClassroomPlanner = renderClassroomPlanner;
    window.openClassroomPlannerSection = function () {
        const btn = document.getElementById('btn-classroom-planner');
        if (btn) {
            btn.click();
        } else {
            document.querySelectorAll('.content-section').forEach(s => s.classList.add('hidden'));
            const sec = document.getElementById('section-classroom-planner');
            if (sec) sec.classList.remove('hidden');
            renderClassroomPlanner();
        }
    };

    window.switchClassroomPlannerTab = function (tabName, btnEl) {
        _cpState.activeTab = tabName || 'timeline';
        document.querySelectorAll('#cp-subtabs .tab-btn').forEach(b => b.classList.remove('active'));
        if (btnEl) btnEl.classList.add('active');
        ['timeline', 'ai-solver', 'rooms', 'blocks'].forEach(t => {
            const pane = document.getElementById('cp-tab-' + t);
            if (pane) pane.classList.toggle('hidden', t !== _cpState.activeTab);
        });
        renderClassroomPlanner();
    };

    window.setPlannerDate = function (val) {
        if (val) _cpState.selectedDate = val;
        renderClassroomPlanner();
    };

    window.shiftPlannerDate = function (delta) {
        if (!_cpState.selectedDate) _cpState.selectedDate = getDefaultPlannerDate();
        _cpState.selectedDate = addDaysISO(_cpState.selectedDate, delta);
        renderClassroomPlanner();
    };

    window.setPlannerBuilding = function (val) {
        _cpState.buildingFilter = val || 'all';
        renderClassroomPlanner();
    };

    window.setPlannerMinCap = function (val) {
        _cpState.minCapacityFilter = parseInt(val, 10) || 0;
        renderClassroomPlanner();
    };

    window.openGapRecommendModal = function (roomId, dateStr, startMin, endMin) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        if (!db) return;
        ensureClassroomPlannerData(db);

        const gap = { roomId, date: dateStr, startMin, endMin, duration: endMin - startMin };
        const needing = getUnplacedOrConflictingExams(db);
        const candidates = [...needing, ..._cpState.customQueue];
        const recs = recommendExamsForGap(db, gap, candidates, { allowMultiRoom: true, avoidSameYearConflict: true });

        _cpState.gapModalData = { gap, recs };
        const modal = document.getElementById('modal-cp-gap-recommend');
        const body = document.getElementById('cp-gap-modal-body');
        if (!modal || !body) return;

        const room = db.classrooms.find(r => r.id === roomId);
        const titleEl = document.getElementById('cp-gap-modal-title');
        if (titleEl) {
            titleEl.textContent = `✨ ${room ? room.name : ''} (${room && Number(room.capacity) > 0 ? room.capacity + ' kişi' : 'kapasite girilmedi'}) · ${dateStr} · ${minsToTime(startMin)}–${minsToTime(endMin)} (${gap.duration} dk boş)`;
        }

        const recsHtml = recs.length === 0
            ? `<div class="cp-empty">Bu boşluğa (${gap.duration} dk) sığabilecek bekleyen/kuyruk sınavı bulunamadı. Aşağıdan doğrudan bu boşluğa yeni bir sınav tanımlayabilirsiniz.</div>`
            : recs.map((r, idx) => `
                <div class="cp-rec-item">
                    <div class="cp-rec-main">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <span class="cp-score-pill ${r.score >= 85 ? 'high' : (r.score >= 65 ? 'mid' : 'low')}">AI %${r.score}</span>
                            <strong>${esc(r.exam.name)}</strong>
                            <span class="cp-sub-text">${r.neededCap} kişi · ${parseInt(r.exam.duration, 10) || 90} dk</span>
                        </div>
                        <div class="cp-sub-text" style="margin-top:4px;">
                            📍 <strong>${esc(r.locationStr)}</strong> (${r.totalCap} koltuk, %${r.utilizationPct} doluluk) · 🕒 ${esc(r.time)}–${minsToTime(r.endMin)}
                        </div>
                        <div class="cp-reason-tags" style="margin-top:4px;">
                            ${r.reasons.map(x => `<span class="cp-tag-ok">${esc(x)}</span>`).join('')}
                            ${r.warnings.map(x => `<span class="cp-tag-warn">⚠️ ${esc(x)}</span>`).join('')}
                        </div>
                    </div>
                    <button type="button" class="btn-primary" onclick="placeRecommendedExamInGap(${idx})">Bu Boşluğa Yerleştir</button>
                </div>
            `).join('');

        body.innerHTML = `
            <div class="cp-rec-list">${recsHtml}</div>
            <div class="cp-quick-create">
                <h4>Veya Doğrudan Bu Boşluğa Yeni Sınav Ekle</h4>
                <div class="cp-form-row cp-form-4" style="margin-top:0.5rem;">
                    <input type="text" id="cp-gap-new-name" class="cp-input" placeholder="Sınav Adı (ör. MAT 113 - Lineer Cebir)">
                    <input type="number" id="cp-gap-new-cap" class="cp-input" value="${room ? room.capacity : 50}" min="1" max="1000" placeholder="Mevcut">
                    <input type="time" id="cp-gap-new-time" class="cp-input" value="${minsToTime(startMin)}">
                    <input type="number" id="cp-gap-new-dur" class="cp-input" value="${Math.min(90, gap.duration)}" min="30" max="${gap.duration}">
                </div>
                <div style="display:flex; justify-content:flex-end; margin-top:0.5rem;">
                    <button type="button" class="btn-primary" style="background:linear-gradient(135deg,#10b981,#059669);" onclick="createExamDirectlyInGap()">+ Oluştur ve Yerleştir</button>
                </div>
            </div>
        `;

        modal.classList.remove('hidden');
    };

    window.closeGapRecommendModal = function () {
        const modal = document.getElementById('modal-cp-gap-recommend');
        if (modal) modal.classList.add('hidden');
    };

    window.placeRecommendedExamInGap = function (recIdx) {
        const data = _cpState.gapModalData;
        if (!data || !data.recs[recIdx]) return;
        const rec = data.recs[recIdx];
        const db = typeof DB !== 'undefined' ? DB : window.DB;

        const existing = (db.exams || []).find(e => String(e.id) === String(rec.exam.id));
        if (existing && typeof updateExam === 'function') {
            updateExam(existing.id, { date: rec.date, time: rec.time, location: rec.locationStr });
        } else if (typeof addExam === 'function') {
            addExam({
                ...rec.exam,
                id: undefined,
                date: rec.date,
                time: rec.time,
                location: rec.locationStr,
                allowUnassigned: true,
                isDraft: db.isDraftMode
            });
            _cpState.customQueue = _cpState.customQueue.filter(q => String(q.id) !== String(rec.exam.id));
        }

        if (typeof logAction === 'function') {
            logAction('admin', 'Derslik Planlama', `${rec.exam.name} → ${rec.locationStr} (${rec.date} ${rec.time}) boşluğa yerleştirildi.`);
        }
        if (typeof showToast === 'function') showToast(`✅ ${rec.exam.name} → ${rec.locationStr} yerleştirildi.`, 'success');
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
        closeGapRecommendModal();
        renderClassroomPlanner();
    };

    window.createExamDirectlyInGap = function () {
        const data = _cpState.gapModalData;
        if (!data) return;
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const room = db.classrooms.find(r => r.id === data.gap.roomId);
        const name = (document.getElementById('cp-gap-new-name')?.value || '').trim();
        if (!name) {
            if (typeof showToast === 'function') showToast('Lütfen bir sınav adı girin.', 'error');
            return;
        }
        const cap = parseInt(document.getElementById('cp-gap-new-cap')?.value, 10) || (room ? room.capacity : 50);
        const time = document.getElementById('cp-gap-new-time')?.value || minsToTime(data.gap.startMin);
        const duration = parseInt(document.getElementById('cp-gap-new-dur')?.value, 10) || 90;

        if (typeof addExam === 'function') {
            addExam({
                name,
                type: 'Vize',
                capacity: cap,
                date: data.gap.date,
                time,
                duration,
                location: room ? room.name : 'Belirtilmedi',
                allowUnassigned: true,
                isDraft: db.isDraftMode
            });
        }
        if (typeof showToast === 'function') showToast(`✅ ${name} (${room ? room.name : ''}) eklendi.`, 'success');
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
        closeGapRecommendModal();
        renderClassroomPlanner();
    };

    window.addCustomExamToPlannerQueue = function () {
        const name = (document.getElementById('cp-q-name')?.value || '').trim();
        if (!name) {
            if (typeof showToast === 'function') showToast('Lütfen sınav/ders adı girin.', 'error');
            return;
        }
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const catalog = (typeof getCourseCatalog === 'function' ? getCourseCatalog() : db.courseCatalog) || [];
        const courseIdx = parseInt(document.getElementById('cp-q-course')?.value, 10);
        const catItem = !isNaN(courseIdx) ? catalog[courseIdx] : null;

        _cpState.customQueue.push({
            id: 'q_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            name,
            type: 'Vize',
            lecturer: (catItem && catItem.lecturer) || '-',
            year: catItem ? catItem.year : undefined,
            capacity: parseInt(document.getElementById('cp-q-cap')?.value, 10) || 60,
            duration: parseInt(document.getElementById('cp-q-dur')?.value, 10) || 90,
            date: document.getElementById('cp-q-date')?.value || '',
            time: document.getElementById('cp-q-time')?.value || ''
        });
        renderClassroomPlanner();
    };

    window.removeFromPlannerQueue = function (id) {
        _cpState.customQueue = _cpState.customQueue.filter(q => String(q.id) !== String(id));
        renderClassroomPlanner();
    };

    window.runClassroomAiSolver = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        if (!db) return;
        const startDate = document.getElementById('cp-ai-start')?.value || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = document.getElementById('cp-ai-end')?.value || addDaysISO(startDate, 6);
        const allowMultiRoom = !!document.getElementById('cp-opt-multi')?.checked;
        const avoidSameYearConflict = !!document.getElementById('cp-opt-year')?.checked;
        const includeWeekends = !!document.getElementById('cp-opt-weekends')?.checked;

        const targets = [
            ...getUnplacedOrConflictingExams(db),
            ..._cpState.customQueue
        ];
        if (targets.length === 0) {
            if (typeof showToast === 'function') showToast('Yerleştirilecek sınav bulunamadı.', 'info');
            return;
        }

        _cpState.lastAiPlan = autoPlaceExamsIntoGaps(db, targets, {
            startDate,
            endDate,
            allowMultiRoom,
            avoidSameYearConflict,
            includeWeekends
        });
        renderClassroomPlanner();
    };

    window.clearAiPlanPreview = function () {
        _cpState.lastAiPlan = null;
        renderClassroomPlanner();
    };

    window.applyClassroomAiPlan = function () {
        const plan = _cpState.lastAiPlan;
        if (!plan || !plan.placements.length) return;
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const assignProctor = !!document.getElementById('cp-opt-proctor')?.checked;

        if (typeof saveAutoSnapshot === 'function') {
            saveAutoSnapshot(db, 'AI Derslik Planı Öncesi');
        }

        let updatedCount = 0;
        let createdCount = 0;

        plan.placements.forEach(p => {
            const existing = (db.exams || []).find(e => String(e.id) === String(p.exam.id));
            if (existing && typeof updateExam === 'function') {
                updateExam(existing.id, { date: p.date, time: p.time, location: p.locationStr }, true);
                updatedCount++;
            } else if (typeof addExam === 'function') {
                addExam({
                    ...p.exam,
                    id: undefined,
                    date: p.date,
                    time: p.time,
                    location: p.locationStr,
                    allowUnassigned: !assignProctor,
                    isDraft: db.isDraftMode
                }, true, true);
                createdCount++;
                _cpState.customQueue = _cpState.customQueue.filter(q => String(q.id) !== String(p.exam.id));
            }
        });

        if (typeof recalculateAllScores === 'function') recalculateAllScores();
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') {
            logAction('admin', 'AI Derslik Planlama', `${updatedCount} sınav güncellendi, ${createdCount} yeni sınav derslik boşluklarına yerleştirildi.`);
        }
        if (typeof showToast === 'function') {
            showToast(`✅ ${updatedCount + createdCount} sınav programa işlendi!`, 'success');
        }
        _cpState.lastAiPlan = null;
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
        renderClassroomPlanner();
    };

    // Derslik Havuzu CRUD
    window.addPlannerRoom = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        const name = (document.getElementById('cp-room-name')?.value || '').trim();
        if (!name) return;
        const building = (document.getElementById('cp-room-building')?.value || 'Genel').trim();
        const floor = (document.getElementById('cp-room-floor')?.value || 'Zemin').trim();
        const capacityNum = parseInt(document.getElementById('cp-room-cap')?.value, 10);
        const capacity = capacityNum > 0 ? capacityNum : null;   // boş bırakılırsa "girilmedi"
        const aliases = (document.getElementById('cp-room-aliases')?.value || '')
            .split(',').map(s => s.trim()).filter(Boolean);

        db.classrooms.push({
            id: 'cls_' + compactRoomKey(name) + '_' + Date.now(),
            name,
            building,
            floor,
            capacity,
            type: /amfi/i.test(name) ? 'Amfi' : 'Derslik',
            aliases,
            active: true,
            notes: ''
        });
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.togglePlannerRoomActive = function (roomId, checked) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const r = (db.classrooms || []).find(x => x.id === roomId);
        if (r) {
            r.active = !!checked;
            if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
            renderClassroomPlanner();
        }
    };

    window.editPlannerRoomCap = function (roomId) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const r = (db.classrooms || []).find(x => x.id === roomId);
        if (!r) return;
        const next = prompt(`${r.name} için sınav kapasitesi (sınav düzeninde oturabilecek öğrenci sayısı):`, r.capacity ? String(r.capacity) : '');
        if (next === null) return;
        const num = parseInt(next, 10);
        if (!isNaN(num) && num > 0) {
            r.capacity = num;
            if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
            renderClassroomPlanner();
        }
    };

    window.deletePlannerRoom = function (roomId) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        db.classrooms = (db.classrooms || []).filter(r => r.id !== roomId);
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.discoverAndAddRoomsFromExams = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const found = discoverClassroomsFromExams(db);
        if (found.length === 0) {
            if (typeof showToast === 'function') showToast('Tüm sınav derslikleri zaten havuzda tanımlı.', 'info');
            return;
        }
        db.classrooms.push(...found);
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') showToast(`✅ ${found.length} yeni derslik keşfedilip eklendi.`, 'success');
        renderClassroomPlanner();
    };

    // Dış Doluluk & Haftalık Rutin İşlemleri
    window.setAiDateRange = function () {
        _cpState.aiStartDate = document.getElementById('cp-ai-start')?.value || '';
        _cpState.aiEndDate = document.getElementById('cp-ai-end')?.value || '';
    };

    window.syncExtPasteText = function (val) {
        _cpState.extPasteText = val || '';
    };

    window.previewExternalOccupancyPaste = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const text = document.getElementById('cp-ext-paste')?.value || _cpState.extPasteText || '';
        _cpState.extPasteText = text;
        const parsed = parseExternalOccupancyText(text, db.classrooms);
        _cpState.parsedImportPreview = parsed;
        if (typeof showToast === 'function') {
            showToast(parsed.length > 0 ? `🔍 ${parsed.length} doluluk kaydı ayrıştırıldı.` : 'Ayrıştırılabilir tarih/saat/derslik bulunamadı.', parsed.length ? 'success' : 'error');
        }
        renderClassroomPlanner();
    };

    window.commitExternalOccupancyPreview = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        if (!_cpState.parsedImportPreview.length) return;
        db.externalRoomBlocks.push(..._cpState.parsedImportPreview);
        const count = _cpState.parsedImportPreview.length;
        _cpState.parsedImportPreview = [];
        _cpState.extPasteText = '';
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') showToast(`✅ ${count} dış doluluk bloğu eklendi.`, 'success');
        renderClassroomPlanner();
    };

    window.handleExternalOccupancyFile = async function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const name = file.name.toLowerCase();
        const area = document.getElementById('cp-ext-paste');
        try {
            let text = '';
            if (name.endsWith('.pdf') && window.pdfjsLib) {
                if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
                    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
                }
                const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);
                    const tc = await page.getTextContent();
                    text += tc.items.map(it => it.str).join(' ') + '\n';
                }
            } else if ((name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) && window.XLSX) {
                const wb = window.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
                text = window.XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
            } else {
                text = await file.text();
            }
            if (area) area.value = text;
            previewExternalOccupancyPaste();
        } catch (err) {
            if (typeof showToast === 'function') showToast('Dosya okuma hatası: ' + err.message, 'error');
        }
    };

    window.deleteExternalRoomBlock = function (id) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        db.externalRoomBlocks = (db.externalRoomBlocks || []).filter(b => b.id !== id);
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.clearAllExternalRoomBlocks = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        db.externalRoomBlocks = [];
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.addWeeklyRoomBlock = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        const roomName = document.getElementById('cp-wk-room')?.value || '';
        const dayOfWeek = parseInt(document.getElementById('cp-wk-day')?.value, 10) || 1;
        const startTime = document.getElementById('cp-wk-start')?.value || '09:30';
        const endTime = document.getElementById('cp-wk-end')?.value || '12:20';
        const title = (document.getElementById('cp-wk-title')?.value || 'Rutin Ders').trim();
        if (!roomName || parseTimeToMins(endTime) <= parseTimeToMins(startTime)) return;

        db.weeklyRoomBlocks.push({
            id: 'wk_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            roomName,
            dayOfWeek,
            startTime,
            endTime,
            title
        });
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.deleteWeeklyRoomBlock = function (id) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        db.weeklyRoomBlocks = (db.weeklyRoomBlocks || []).filter(w => w.id !== id);
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };
    }

    return {
        DEFAULT_CLASSROOMS,
        DEFAULT_SETTINGS,
        STANDARD_EXAM_TIMES,
        normalizeRoomKey,
        compactRoomKey,
        parseTimeToMins,
        minsToTime,
        isGenericLocation,
        parseLocationTokens,
        ensureClassroomPlannerData,
        matchClassroom,
        discoverClassroomsFromExams,
        getCourseCodeKey,
        getCourseYearLevel,
        getBusyBlocksForDate,
        getRoomGapsForDate,
        findMultiRoomCombinations,
        checkScheduleConflicts,
        evaluatePlacement,
        recommendExamsForGap,
        autoPlaceExamsIntoGaps,
        parseExternalOccupancyText,
        getUnplacedOrConflictingExams
    };
});
