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
        minGapMinutes: 45,
        seatingRatio: 1,          // Oturma kapasitesinin sınavda kullanılabilir oranı (0.5 = bir sıra boş). Dersliğin kendi examCapacity değeri bunu ezer.
        studentsPerProctor: 40    // Gözetmen ihtiyacı tahmini için
    });

    // (varsayılan ayarlar yukarıda; dönem ayarları: suspendWeeklyInExamPeriod, examPeriodStart, examPeriodEnd)
    // Süresi girilmemiş sınav için TEK varsayılan (doluluk, yerleştirme ve içe aktarma aynı değeri kullanır)
    const DEFAULT_EXAM_MINUTES = 90;

    // Gün-içi ve ardışık gün öğrenci yükü cezaları
    const SAME_DAY_LOAD_PENALTY = 6;
    const ADJACENT_DAY_LOAD_PENALTY = 3;

    function todayLocalISO(d) {
        const x = d || new Date();
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    }

    let _idSeq = 0;
    function uniqueId(prefix) {
        _idSeq = (_idSeq + 1) % 1000000;
        return `${prefix}_${Date.now().toString(36)}_${_idSeq.toString(36)}`;
    }

    // Derslikte sınavda fiilen kullanılabilir kapasite
    function effCap(room) {
        if (!room) return 0;
        if (room.effectiveCapacity !== undefined && room.effectiveCapacity !== null) return Number(room.effectiveCapacity) || 0;
        const own = Number(room.examCapacity);
        if (own > 0) return own;
        return Number(room.capacity) || 0;
    }

    function resolveRoomCapacity(room, settings) {
        const own = Number(room && room.examCapacity);
        if (own > 0) return own;
        const cap = Number(room && room.capacity) || 0;
        if (cap <= 0) return 0;
        const ratio = Number(settings && settings.seatingRatio);
        const r = ratio > 0 && ratio <= 1 ? ratio : 1;
        return Math.max(1, Math.floor(cap * r));
    }

    function normalizeFeatures(list) {
        const arr = Array.isArray(list) ? list : (typeof list === 'string' ? list.split(/[,;]/) : []);
        return arr.map(s => normalizeRoomKey(s)).filter(Boolean);
    }

    function roomHasFeatures(room, required) {
        const need = normalizeFeatures(required);
        if (need.length === 0) return true;
        const have = new Set(normalizeFeatures(room && room.features));
        if (room && room.type) have.add(normalizeRoomKey(room.type));
        return need.every(f => have.has(f));
    }

    function getRequiredFeatures(exam) {
        const f = normalizeFeatures(exam && exam.requiredFeatures);
        if (exam && exam.requiresLab && !f.includes('lab')) f.push('lab');
        return f;
    }

    // İşletme Fakültesi: Amfi 1–4 ve Derslik 1–17. Kayıtlarda yalnız "Amfi 1" yazan yer burasıdır; Merkez Amfi 1 ayrıdır.
    const isletmeOda = (id, name, type, aliases) => ({ id, name, building: 'İşletme Fakültesi', floor: '-', capacity: null, type, aliases, active: true, notes: '' });
    const ISLETME_DERSLIKLERI = [
        ...['I', 'II', 'III', 'IV'].map((r, i) => isletmeOda(`cls_isl_amfi${i + 1}`, `İşletme Fakültesi Amfi ${i + 1}`, 'Amfi', [`Amfi ${i + 1}`, `Amfi ${r}`, `Amfi${i + 1}`, `Amfi-${i + 1}`])),
        ...Array.from({ length: 17 }, (_, i) => i + 1).map(n => isletmeOda(`cls_d${n}`, `Derslik ${n}`, 'Derslik', [`D${n}`, `D-${n}`, `İşletme Derslik ${n}`, `İşletme Fakültesi Derslik ${n}`]))
    ];

    // Kapasiteler yönetici tarafından girilir (null = girilmedi; kapasitesi girilmeyen derslik önerilere katılmaz).
    // Bölüm kayıtlarındaki "Amfi 2", "Amfi II", "Amfi2" İşletme Fakültesi Amfi 2'dir (Merkez Amfi 2 ayrı derslik).
    const DEFAULT_CLASSROOMS = [
        ...ISLETME_DERSLIKLERI.filter(r => r.type === 'Amfi'),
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
        ...ISLETME_DERSLIKLERI.filter(r => r.type === 'Derslik')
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
        return /ortak\s*\/?\s*havuz/.test(ascii) || /istey|istenecek|belirlenecek|bildirilecek|gozet|derslikleri/.test(ascii);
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
        const KISA_KOD = /^[A-ZÇĞİÖŞÜ]?-?\d{1,3}[A-Za-z]?$/i;

        parts.forEach((part, i) => {
            if (isGenericLocation(part)) return;
            // "Havacılık ve Uzay Fakültesi, Z03+Z04": ilk parça yalnızca bina adıdır, sonraki kodlar o binanındır
            if (/(fakültesi|enstitüsü|yüksekokulu|bölümü|mühendisliği|müh\.?)$/i.test(part) && parts[i + 1] && KISA_KOD.test(parts[i + 1])) {
                lastPrefix = part;
                return;
            }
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
                } else {
                    const bina = tok.match(/^(.*(?:fakültesi|enstitüsü|yüksekokulu|bölümü|mühendisliği|müh\.?))\s+\S+$/i);
                    if (bina) building = bina[1];
                }

                discovered.push({
                    id: uniqueId('cls_' + k),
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
        (db.weeklyRoomBlocks || []).forEach(w => inspect(w.roomName));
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
            const dur = parseInt(ex.duration, 10) || DEFAULT_EXAM_MINUTES;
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
                    year: getCourseYearLevel(ex, db.courseCatalog || []),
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
            const dur = parseInt(b.duration, 10) || DEFAULT_EXAM_MINUTES;
            const endMin = startMin + dur;
            const tokens = parseLocationTokens(b.roomName);
            tokens.forEach(tok => {
                const room = matchClassroom(tok, db.classrooms);
                const block = {
                    kind: 'external',
                    tur: b.tur || '',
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
        const ps = db.classroomPlannerSettings || {};
        const inExamPeriod = !!(ps.suspendWeeklyInExamPeriod && ps.examPeriodStart && ps.examPeriodEnd &&
            dateStr >= ps.examPeriodStart && dateStr <= ps.examPeriodEnd);
        if (dow > 0 && !inExamPeriod) {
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
                        tur: w.tur || '',
                        id: w.id,
                        title: w.title || 'Rutin Ders',
                        department: w.department || '',
                        year: w.year != null ? w.year : ((String(w.title || '').match(/\((\d)\.\s*sınıf\)/i) || [])[1] || null),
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

        const rooms = db.classrooms
            .map(r => ({ ...r, effectiveCapacity: resolveRoomCapacity(r, settings) }))
            .filter(r => {
                if (opts.onlyActive !== false && r.active === false) return false;
                if (opts.building && opts.building !== 'all' && r.building !== opts.building) return false;
                if (opts.minCapacity && effCap(r) < Number(opts.minCapacity)) return false;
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
                        capacity: effCap(room),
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
                    capacity: effCap(room),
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

        const validRooms = (freeRooms || []).filter(r => effCap(r) > 0);
        const candidates = [];

        // 1. Tek derslik seçenekleri
        validRooms.forEach(r => {
            if (anchorRoomId && r.id !== anchorRoomId) return;
            const cap = effCap(r);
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
            const pool = [...bRooms].sort((a, b) => effCap(b) - effCap(a)).slice(0, 10);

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
                    searchCombo(i + 1, chosen, sumCap + effCap(pool[i]));
                    chosen.pop();
                }
            }
            searchCombo(0, [], 0);
        });

        // 3. Eğer aynı bina yetmediyse (ör. 350 kişilik dev sınav), farklı binalardan açgözlü kombinasyon
        if (candidates.length === 0) {
            const sortedAll = [...validRooms].sort((a, b) => effCap(b) - effCap(a));
            const picked = [];
            if (anchorRoom) picked.push(anchorRoom);
            let sum = picked.reduce((a, r) => a + effCap(r), 0);
            for (const r of sortedAll) {
                if (picked.some(x => x.id === r.id)) continue;
                picked.push(r);
                sum += effCap(r);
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
        const studentConflicts = [];

        // Ortak öğrenci verisi: db.courseConflicts = [{ a: 'MATH101', b: 'PHYS101', count: 34 }]
        const pairSet = new Map();
        (db.courseConflicts || []).forEach(p => {
            if (!p) return;
            const a = getCourseCodeKey({ code: p.a }), b = getCourseCodeKey({ code: p.b });
            if (!a || !b) return;
            const n = Number(p.count) || 1;
            pairSet.set(a + '|' + b, n);
            pairSet.set(b + '|' + a, n);
        });

        (db.exams || []).forEach(ex => {
            if (!ex || ex.date !== dateStr) return;
            if (excludeIds.has(String(ex.id))) return;
            const s2 = parseTimeToMins(ex.time);
            if (isNaN(s2)) return;
            const e2 = s2 + (parseInt(ex.duration, 10) || DEFAULT_EXAM_MINUTES);
            if (!(startMin < e2 && endMin > s2)) return;

            const exCode = getCourseCodeKey(ex);
            const exYear = getCourseYearLevel(ex, catalog);
            if (candCode && exCode && pairSet.has(candCode + '|' + exCode)) {
                studentConflicts.push({ id: ex.id, name: ex.name, time: ex.time, shared: pairSet.get(candCode + '|' + exCode) });
            }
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

        return { sameYearConflicts, lecturerConflicts, proctorConflicts, studentConflicts };
    }

    /**
     * Öğrenci yükü: aynı sınıf düzeyinde (farklı ders) aynı gün ve komşu gün sınavları.
     * Çakışan saatler checkScheduleConflicts'te; burada çakışmayan ama yoğunluk yaratanlar sayılır.
     */
    function computeStudentLoad(db, candidateExam, dateStr, opts = {}) {
        const excludeIds = new Set((opts.excludeExamIds || []).map(String));
        if (candidateExam && candidateExam.id != null) excludeIds.add(String(candidateExam.id));
        const catalog = opts.catalog || db.courseCatalog || [];
        const year = getCourseYearLevel(candidateExam, catalog);
        const code = getCourseCodeKey(candidateExam);
        const res = { sameDay: 0, adjacentDay: 0, year };
        if (!year || year === 'Servis') return res;
        const prev = addDaysISO(dateStr, -1), next = addDaysISO(dateStr, 1);
        (db.exams || []).forEach(ex => {
            if (!ex || !ex.date || excludeIds.has(String(ex.id)) || ex.isNonExam) return;
            if (ex.date !== dateStr && ex.date !== prev && ex.date !== next) return;
            const exYear = getCourseYearLevel(ex, catalog);
            if (!exYear || String(exYear) !== String(year)) return;
            const exCode = getCourseCodeKey(ex);
            if (code && exCode && code === exCode) return;
            if (ex.date === dateStr) res.sameDay++; else res.adjacentDay++;
        });
        return res;
    }

    /**
     * Gözetmen ihtiyacı tahmini: her derslikte öğrenci sayısına göre gözetmen + her 3 derslik için 1 gezici.
     */
    function estimateProctorNeed(rooms, studentCount, opts = {}) {
        const per = Math.max(10, Number(opts.studentsPerProctor) || DEFAULT_SETTINGS.studentsPerProctor);
        const list = rooms || [];
        if (list.length === 0) return 0;
        const totalCap = list.reduce((a, r) => a + effCap(r), 0) || 1;
        let need = 0;
        list.forEach(r => {
            const share = Math.ceil((studentCount || 0) * (effCap(r) / totalCap));
            need += Math.max(1, Math.ceil(share / per));
        });
        if (list.length >= 3) need += Math.floor(list.length / 3);
        return need;
    }

    function evaluatePlacement(db, candidateExam, dateStr, startMin, rooms, opts = {}) {
        const dur = parseInt(candidateExam && candidateExam.duration, 10) || DEFAULT_EXAM_MINUTES;
        const endMin = startMin + dur;
        const neededCap = getExamCapacityNum(candidateExam) || 30;
        const W = Object.assign({ multiRoom: 1, waste: 1, load: 1 }, opts.weights || {});
        const totalCap = (rooms || []).reduce((acc, r) => acc + effCap(r), 0);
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
            score -= Math.min(28, Math.round((0.55 - utilization) * 50 * W.waste));
            warnings.push(`Büyük salon israfı (%${utilizationPct} doluluk)`);
        }

        // Derslik sayısı / bina bütünlüğü
        if (rooms.length === 1) {
            reasons.push('✓ Tek derslikte çözülür');
        } else if (sameBuilding) {
            score -= Math.round((rooms.length - 1) * 5 * W.multiRoom);
            reasons.push(`✓ Aynı binada ${rooms.length} derslik`);
        } else {
            score -= Math.round(((rooms.length - 1) * 9 + 12) * W.multiRoom);
            warnings.push(`Farklı binalarda ${rooms.length} derslik`);
        }

        // Özellik uyumu (laboratuvar, projeksiyon, engelli erişimi...)
        const reqFeatures = getRequiredFeatures(candidateExam);
        const featureOk = (rooms || []).every(r => roomHasFeatures(r, reqFeatures));
        if (!featureOk) {
            score -= 40;
            warnings.push(`Gerekli özellik eksik: ${reqFeatures.join(', ')}`);
        }

        // Öğrenci yükü (aynı gün / ardışık gün)
        const load = computeStudentLoad(db, candidateExam, dateStr, opts);
        if (load.sameDay > 0) {
            score -= Math.min(24, load.sameDay * SAME_DAY_LOAD_PENALTY * W.load);
            warnings.push(`Aynı gün ${load.year}. sınıfın ${load.sameDay} başka sınavı var`);
        }
        if (load.adjacentDay > 0) {
            score -= Math.min(12, load.adjacentDay * ADJACENT_DAY_LOAD_PENALTY * W.load);
        }
        if (load.sameDay === 0 && load.adjacentDay === 0 && load.year && load.year !== 'Servis') {
            reasons.push('✓ Öğrenci yükü dengeli');
        }

        // Geçmiş tercih: aynı ders daha önce aynı derslikte yapıldıysa küçük bonus
        const prevRooms = getPreviousRoomsForCourse(db, candidateExam, opts.excludeExamIds);
        const prevRoomMatch = prevRooms.size > 0 && (rooms || []).some(r => prevRooms.has(r.id));
        if (prevRoomMatch) {
            score += 5;
            reasons.push('✓ Bu ders daha önce de bu derslikte yapılmış');
        }

        // Gözetmen bina arası yürüme süresi
        const travel = findTravelConflicts(db, candidateExam, dateStr, startMin, endMin, rooms, opts);
        if (travel.length > 0) {
            score -= 15;
            warnings.push(`Gözetmen bina geçişi yetişmez: ${travel[0].name} (${travel[0].gap} dk var, ${travel[0].need} dk gerek)`);
        }

        // Gözetmen ihtiyacı ve müsaitlik
        const proctorNeed = estimateProctorNeed(rooms, neededCap, { studentsPerProctor: opts.studentsPerProctor });
        let proctorShortage = false;
        if (typeof opts.countAvailableProctors === 'function') {
            const avail = opts.countAvailableProctors(dateStr, startMin, endMin);
            if (Number.isFinite(avail)) {
                if (avail < proctorNeed) {
                    proctorShortage = true;
                    score -= Math.min(30, 10 + (proctorNeed - avail) * 4);
                    warnings.push(`Gözetmen riski: ~${proctorNeed} gerekli, ${avail} müsait`);
                } else {
                    reasons.push(`✓ Gözetmen yeterli (~${proctorNeed} gerekli, ${avail} müsait)`);
                }
            }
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
        if (conflicts.studentConflicts.length > 0) {
            score -= 40;
            const sc = conflicts.studentConflicts[0];
            warnings.push(`Ortak öğrenci çakışması: ${sc.name} (${sc.shared} öğrenci)`);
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
            feasible: totalCap >= neededCap && conflicts.proctorConflicts.length === 0 && featureOk &&
                (opts.avoidSameYearConflict === false || (conflicts.sameYearConflicts.length === 0 && conflicts.studentConflicts.length === 0)),
            totalCap,
            neededCap,
            load,
            prevRoomMatch,
            proctorNeed,
            proctorShortage,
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
            if (neededCap > effCap(clickedRoom) && allowMulti) {
                const reqF = getRequiredFeatures(exam);
                const freeAtWindow = daySchedule.classrooms
                    .filter(c => isRoomFreeAt(c, startMin, endMin) && roomHasFeatures(c.room, reqF))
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
    function diagnoseUnplaced(db, exam, opts) {
        const neededCap = getExamCapacityNum(exam) || 30;
        const dur = parseInt(exam.duration, 10) || DEFAULT_EXAM_MINUTES;
        const settings = Object.assign({}, db.classroomPlannerSettings, opts);
        const reqF = getRequiredFeatures(exam);
        const active = (db.classrooms || []).filter(r => r.active !== false)
            .map(r => ({ ...r, effectiveCapacity: resolveRoomCapacity(r, settings) }))
            .filter(r => effCap(r) > 0);
        if (active.length === 0) return 'Kapasitesi girilmiş aktif derslik yok. "Derslikler ve Kapasite" sekmesinden kapasite girin.';
        const eligible = active.filter(r => roomHasFeatures(r, reqF));
        if (reqF.length && eligible.length === 0) return `Gerekli özelliğe (${reqF.join(', ')}) sahip derslik yok.`;
        const total = eligible.reduce((a, r) => a + effCap(r), 0);
        if (total < neededCap) return `Tüm uygun derslikler toplamı bile ${total} kişi; ${neededCap} kişi sığmıyor.`;
        return `Seçili aralıkta ${neededCap} kişilik ve ${dur} dk boş/çakışmasız derslik bulunamadı.`;
    }

    function autoPlaceExamsIntoGaps(db, targetExams, opts = {}) {
        ensureClassroomPlannerData(db);
        const startDate = opts.startDate || todayLocalISO();
        const endDate = opts.endDate || addDaysISO(startDate, 6);
        const includeWeekends = opts.includeWeekends !== false;
        const allowMultiRoom = opts.allowMultiRoom !== false;
        const avoidSameYear = opts.avoidSameYearConflict !== false;
        const respectFixedDate = opts.respectFixedDate !== false;
        const respectFixedTime = opts.respectFixedTime !== false;
        const preferredTimes = (opts.preferredTimes && opts.preferredTimes.length) ? opts.preferredTimes : STANDARD_EXAM_TIMES;
        const weights = Object.assign({ spread: 1, multiRoom: 1, waste: 1, load: 1, early: 0 }, opts.weights || {});
        const doRepair = opts.repair !== false;

        // Sanal çalışma kopyası (yerleştirilen sınavlar bir sonraki sınavın boşluklarını anında daraltır)
        const workingDb = {
            ...db,
            exams: (db.exams || []).map(e => ({ ...e }))
        };
        const originalRecords = new Map(workingDb.exams.map(e => [String(e.id), { ...e }]));

        const datePool = enumerateDates(startDate, endDate, includeWeekends);
        const dayExamCounts = new Map();
        datePool.forEach(d => {
            dayExamCounts.set(d, workingDb.exams.filter(e => e.date === d).length);
        });

        const keyOf = new Map(); // exam nesnesi -> kararlı anahtar
        const keyFor = (exam) => {
            if (!keyOf.has(exam)) keyOf.set(exam, exam.id != null ? String(exam.id) : uniqueId('virtual'));
            return keyOf.get(exam);
        };
        const isFixedDT = (a) => !!(respectFixedDate && a.date && respectFixedTime && a.time);

        const skipped = [];
        // Mevcudu girilmemiş sınavlar için otomatik tahmin (katalog / geçmiş sınavlar)
        const enriched = (targetExams || []).map(e => {
            if (!e || getExamCapacityNum(e) > 0) return e;
            const est = estimateEnrollment(db, e, opts.catalog);
            return est > 0 ? { ...e, capacity: est, _capacityEstimated: true } : e;
        });
        const sourceList = enriched.filter(e => {
            if (e && e.locked) { skipped.push({ exam: e, reason: 'Kilitli sınav (derslik değiştirilmez).' }); return false; }
            return true;
        });

        // MRV Sıralaması: Sabit tarih+saat -> Sabit tarih -> Yüksek kapasite -> Uzun süre
        const queue = [...sourceList].sort((a, b) => {
            const aFixedDT = isFixedDT(a) ? 1 : 0;
            const bFixedDT = isFixedDT(b) ? 1 : 0;
            if (aFixedDT !== bFixedDT) return bFixedDT - aFixedDT;

            const aFixedD = (respectFixedDate && a.date) ? 1 : 0;
            const bFixedD = (respectFixedDate && b.date) ? 1 : 0;
            if (aFixedD !== bFixedD) return bFixedD - aFixedD;

            const capDiff = (getExamCapacityNum(b) || 30) - (getExamCapacityNum(a) || 30);
            if (capDiff !== 0) return capDiff;
            return (parseInt(b.duration, 10) || DEFAULT_EXAM_MINUTES) - (parseInt(a.duration, 10) || DEFAULT_EXAM_MINUTES);
        });

        function bestChoiceFor(exam, extraExclude) {
            const key = keyFor(exam);
            const dur = parseInt(exam.duration, 10) || DEFAULT_EXAM_MINUTES;
            const neededCap = getExamCapacityNum(exam) || 30;
            const reqF = getRequiredFeatures(exam);
            const fixedDate = (respectFixedDate && exam.date && /^\d{4}-\d{2}-\d{2}$/.test(exam.date)) ? exam.date : null;
            const fixedStart = (respectFixedTime && exam.time && !isNaN(parseTimeToMins(exam.time))) ? parseTimeToMins(exam.time) : null;
            const candidateDates = fixedDate ? [fixedDate] : datePool;
            const excludeIds = [key, ...(extraExclude || [])];
            let bestChoice = null;

            candidateDates.forEach(dateStr => {
                const daySched = getRoomGapsForDate(workingDb, dateStr, { ...opts, excludeExamIds: excludeIds });

                const timeSet = new Set();
                if (fixedStart !== null) {
                    timeSet.add(fixedStart);
                } else {
                    preferredTimes.forEach(tStr => {
                        const m = parseTimeToMins(tStr);
                        if (!isNaN(m) && m >= daySched.dayStart && m + dur <= daySched.dayEnd) timeSet.add(m);
                    });
                    daySched.classrooms.forEach(c => {
                        c.gaps.forEach(g => { if (g.duration >= dur) timeSet.add(g.startMin); });
                    });
                }

                timeSet.forEach(startMin => {
                    const endMin = startMin + dur;
                    const freeRooms = daySched.classrooms
                        .filter(c => isRoomFreeAt(c, startMin, endMin) && roomHasFeatures(c.room, reqF))
                        .map(c => c.room);
                    if (freeRooms.length === 0) return;

                    const combos = findMultiRoomCombinations(freeRooms, neededCap, {
                        allowMultiRoom,
                        maxRooms: opts.maxRooms || 4
                    });

                    combos.slice(0, 3).forEach(combo => {
                        const primaryEntry = daySched.classrooms.find(c => c.room.id === combo.rooms[0].id);
                        const matchingGap = primaryEntry && primaryEntry.gaps.find(g => g.startMin <= startMin && g.endMin >= endMin);

                        const evalRes = evaluatePlacement(workingDb, exam, dateStr, startMin, combo.rooms, {
                            ...opts,
                            weights,
                            avoidSameYearConflict: avoidSameYear,
                            excludeExamIds: excludeIds,
                            gapStartMin: matchingGap ? matchingGap.startMin : undefined,
                            gapEndMin: matchingGap ? matchingGap.endMin : undefined
                        });

                        if (avoidSameYear && (evalRes.conflicts.sameYearConflicts.length > 0 || evalRes.conflicts.studentConflicts.length > 0)) return;
                        if (evalRes.conflicts.proctorConflicts.length > 0) return;
                        if (!evalRes.feasible && opts.requireFeasible !== false && evalRes.totalCap < neededCap) return;
                        if (combo.totalCapacity < neededCap) return;

                        const dayLoad = dayExamCounts.get(dateStr) || 0;
                        const spreadBonus = fixedDate ? 0 : Math.max(-10, 6 - dayLoad * 2) * weights.spread;
                        const dayIdx = Math.max(0, datePool.indexOf(dateStr));
                        const earlyBonus = fixedDate || !weights.early ? 0 : weights.early * (1 - dayIdx / Math.max(1, datePool.length)) * 8;
                        // Skor 100'de kırpıldığı için geçmiş derslik tercihi sıralamada ayrıca ağırlık alır
                        const totalRankScore = evalRes.score + spreadBonus + earlyBonus + (evalRes.prevRoomMatch ? 3 : 0);

                        if (!bestChoice || totalRankScore > bestChoice.rankScore) {
                            bestChoice = {
                                key,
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
            return bestChoice;
        }

        function applyChoice(choice) {
            const idx = workingDb.exams.findIndex(e => String(e.id) === choice.key);
            if (idx >= 0) {
                workingDb.exams[idx] = { ...workingDb.exams[idx], date: choice.date, time: choice.time, location: choice.locationStr };
            } else {
                workingDb.exams.push({ ...choice.exam, id: choice.key, date: choice.date, time: choice.time, location: choice.locationStr });
            }
            dayExamCounts.set(choice.date, (dayExamCounts.get(choice.date) || 0) + 1);
        }

        function removeChoice(choice) {
            const idx = workingDb.exams.findIndex(e => String(e.id) === choice.key);
            if (idx >= 0) {
                const orig = originalRecords.get(choice.key);
                if (orig) workingDb.exams[idx] = { ...orig, location: '' };
                else workingDb.exams.splice(idx, 1);
            }
            dayExamCounts.set(choice.date, Math.max(0, (dayExamCounts.get(choice.date) || 1) - 1));
        }

        let placements = [];
        let unplaced = [];

        queue.forEach(exam => {
            const choice = bestChoiceFor(exam);
            if (choice) {
                placements.push(choice);
                applyChoice(choice);
            } else {
                unplaced.push({ exam, reason: diagnoseUnplaced(db, exam, opts) });
            }
        });

        // Onarım (ejection zinciri): yerleşemeyen sınav için başka bir yerleşeni kaydırıp ikisini de yerleştirmeyi dene
        let repairedCount = 0;
        if (doRepair && unplaced.length > 0 && placements.length > 0) {
            const stillUnplaced = [];
            unplaced.forEach(u => {
                let solved = false;
                const uCap = getExamCapacityNum(u.exam) || 30;
                const uFixedDate = (respectFixedDate && u.exam.date) ? u.exam.date : null;
                const victims = placements
                    .filter(p => !isFixedDT(p.exam) && (!uFixedDate || p.date === uFixedDate))
                    .sort((a, b) => Math.abs(a.neededCap - uCap) - Math.abs(b.neededCap - uCap))
                    .slice(0, 40);
                for (const p of victims) {
                    removeChoice(p);
                    const newU = bestChoiceFor(u.exam, [p.key]);
                    if (!newU) { applyChoice(p); continue; }
                    applyChoice(newU);
                    const newP = bestChoiceFor(p.exam);
                    if (newP) {
                        applyChoice(newP);
                        placements = placements.filter(x => x !== p);
                        newP.repaired = true;
                        newU.repaired = true;
                        placements.push(newU, newP);
                        repairedCount++;
                        solved = true;
                        break;
                    }
                    removeChoice(newU);
                    applyChoice(p);
                }
                if (!solved) stillUnplaced.push(u);
            });
            unplaced = stillUnplaced;
        }

        // Orijinal kuyruk sırasına göre sırala (okunabilirlik)
        const order = new Map(queue.map((e, i) => [keyFor(e), i]));
        placements.sort((a, b) => (order.get(a.key) || 0) - (order.get(b.key) || 0));

        const avgScore = placements.length
            ? Math.round(placements.reduce((a, p) => a + p.score, 0) / placements.length)
            : 0;
        const avgUtil = placements.length
            ? Math.round(placements.reduce((a, p) => a + p.utilizationPct, 0) / placements.length)
            : 0;

        return {
            placements,
            unplaced,
            skipped,
            summary: {
                total: queue.length,
                placedCount: placements.length,
                unplacedCount: unplaced.length,
                avgScore,
                avgUtil,
                multiRoomCount: placements.filter(p => p.rooms.length > 1).length,
                repairedCount,
                proctorNeedTotal: placements.reduce((a, p) => a + (p.proctorNeed || 0), 0),
                loadWarningCount: placements.filter(p => p.load && p.load.sameDay > 0).length,
                skippedLocked: skipped.length
            }
        };
    }

    /**
     * Üç farklı strateji ile plan üretir; kullanıcı yan yana karşılaştırıp seçer.
     */
    const SCENARIO_PRESETS = [
        { id: 'balanced', name: 'Dengeli', desc: 'Günlere yayar, kapasite ve bina bütünlüğünü dengeler.', weights: { spread: 1, multiRoom: 1, waste: 1, load: 1, early: 0 } },
        { id: 'compact', name: 'Kompakt / Erken', desc: 'Sınavları erken günlerde toplar, tek derslik tercih eder.', weights: { spread: 0.2, multiRoom: 1.8, waste: 0.6, load: 0.6, early: 1.5 } },
        { id: 'student', name: 'Öğrenci Dostu', desc: 'Öğrenci yükünü ve günlük yoğunluğu en aza indirir.', weights: { spread: 1.6, multiRoom: 0.8, waste: 1, load: 2.2, early: 0 } }
    ];

    function generateScenarios(db, targetExams, opts = {}) {
        return SCENARIO_PRESETS.map(sc => {
            const result = autoPlaceExamsIntoGaps(db, targetExams, { ...opts, weights: sc.weights });
            return { id: sc.id, name: sc.name, desc: sc.desc, result };
        });
    }

    /**
     * Gün × derslik doluluk ısı haritası verisi.
     */
    function getOccupancyHeatmap(db, startDate, endDate, opts = {}) {
        ensureClassroomPlannerData(db);
        const dates = enumerateDates(startDate, endDate, opts.includeWeekends !== false);
        const days = dates.map(d => getRoomGapsForDate(db, d, opts));
        const roomsMap = new Map();
        days.forEach(day => day.classrooms.forEach(c => {
            if (!roomsMap.has(c.room.id)) roomsMap.set(c.room.id, c.room);
        }));
        const rows = [...roomsMap.values()].map(room => {
            const cells = days.map(day => {
                const e = day.classrooms.find(c => c.room.id === room.id);
                return e ? { date: day.date, pct: e.occupancyPct, free: e.totalFreeMinutes } : { date: day.date, pct: 0, free: 0 };
            });
            return { room, cells, avgPct: cells.length ? Math.round(cells.reduce((a, c) => a + c.pct, 0) / cells.length) : 0 };
        });
        const dayTotals = days.map(day => {
            const list = day.classrooms;
            return {
                date: day.date,
                avgPct: list.length ? Math.round(list.reduce((a, c) => a + c.occupancyPct, 0) / list.length) : 0,
                unmatched: day.unmatchedBlocks.length
            };
        });
        const critical = dayTotals.filter(d => d.avgPct >= 70).map(d => d.date);
        return { dates, rows, dayTotals, criticalDates: critical };
    }

    // ------------------------------------------------------------------ Çakışma, filtre, arama, dönem kopyalama
    /** Aynı derslikte üst üste binen blokları işaretler (b.conflict = true) ve çakışan çift sayısını döndürür. */
    function markOverlaps(blocks) {
        let pairs = 0;
        const list = [...blocks].sort((a, b) => a.startMin - b.startMin);
        list.forEach(b => { b.conflict = false; });
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length && list[j].startMin < list[i].endMin; j++) {
                list[i].conflict = list[j].conflict = true;
                pairs++;
            }
        }
        return pairs;
    }

    /** Hafta verisini metne (başlık/hoca/bölüm) ve sınıf düzeyine göre süzer; blok kalmayan derslikler çıkar. */
    // ---- Kayıt türü (lisans, lisansüstü, seminer ya da elle yazılan)
    const TUR_GRUP = { 'Lisans dersi': 'lisans', 'Lisansüstü dersi': 'lisansustu', 'Seminer': 'seminer' };
    const TUR_AD = { sinav: 'Sınav', lisans: 'Lisans dersi', lisansustu: 'Lisansüstü dersi', seminer: 'Seminer', diger: 'Diğer tür', yok: 'Türü yok' };
    const turGrubu = (b) => b.kind === 'exam' ? 'sinav' : !b.tur ? 'yok' : TUR_GRUP[b.tur] || 'diger';
    /** Hazır türler ve daha önce elle yazılanlar */
    function turSecenekleri(db) {
        const hazir = Object.keys(TUR_GRUP);
        const elle = [...(db.weeklyRoomBlocks || []), ...(db.externalRoomBlocks || [])].map(b => String((b && b.tur) || '').trim()).filter(t => t && !hazir.includes(t));
        return hazir.concat([...new Set(elle)].sort((a, b) => a.localeCompare(b, 'tr')));
    }
    /** Türü boş ders kayıtları için ders koduna göre öneri (500 ve üstü lisansüstü). Sınav yazan kayıtlar atlanır. */
    function turOnerileri(db) {
        const l = [...(db.weeklyRoomBlocks || []), ...(db.externalRoomBlocks || []).filter(b => b && b.source === 'manuel')];
        return l.map(b => {
            const ad = String((b && b.title) || '');
            if (!b || b.tur || /vize|final|sınav|büt|mazeret/i.test(ad)) return null;
            const m = ad.match(/(?<![A-ZÇĞİÖŞÜ])[A-ZÇĞİÖŞÜ]{2,5}\s*-?\s*([1-9]\d{2})(?!\d)/);
            return m ? { kayit: b, ad, tur: Number(m[1]) >= 500 ? 'Lisansüstü dersi' : 'Lisans dersi' } : null;
        }).filter(Boolean);
    }

    function filterWeekOccupancy(wk, filter = {}) {
        const text = normalizeRoomKey(filter.text || '');
        const year = filter.year && filter.year !== 'all' ? String(filter.year) : '';
        const tur = filter.tur && filter.tur !== 'all' ? String(filter.tur) : '';
        if (!text && !year && !tur) return wk;
        const span = Math.max(1, wk.dayEnd - wk.dayStart);
        const keep = (b) => {
            if (year && String(b.year == null ? '' : b.year) !== year) return false;
            if (tur && turGrubu(b) !== tur) return false;
            if (text) {
                const hay = normalizeRoomKey([b.title, b.tur, b.lecturer, b.department].filter(Boolean).join(' '));
                if (!hay.includes(text)) return false;
            }
            return true;
        };
        const rooms = wk.rooms.map(r => {
            const days = r.days.map(d => {
                if (!d) return d;
                const blocks = d.blocks.filter(keep);
                const mins = blocks.reduce((a, b) => a + Math.max(0, Math.min(wk.dayEnd, b.endMin) - Math.max(wk.dayStart, b.startMin)), 0);
                return { ...d, blocks, pct: Math.min(100, Math.round(mins / span * 100)) };
            });
            const wd = days.slice(0, 5).filter(Boolean);
            return { ...r, days, totalBlocks: days.reduce((a, d) => a + (d ? d.blocks.length : 0), 0), avgPct: wd.length ? Math.round(wd.reduce((a, d) => a + d.pct, 0) / wd.length) : 0 };
        }).filter(r => r.totalBlocks > 0);
        return { ...wk, rooms, filtered: true };
    }

    /**
     * Birden çok dersliğin haftası tek takvimde: gün başına bloklar. Çok derslikli sınav tek blok olur (odalar birleşir);
     * aynı saate denk gelenler yan yana şeritlere (serit / seritSayisi) ayrılır.
     */
    function mergeWeekRooms(rooms) {
        return Array.from({ length: 7 }, (_, i) => {
            const tek = new Map();
            rooms.forEach(r => ((r.days[i] && r.days[i].blocks) || []).forEach(b => {
                const k = `${b.kind}|${b.id}`, v = tek.get(k);
                if (v) { v.odalar.push(r.room.name); v.conflict = v.conflict || b.conflict; }
                else tek.set(k, { ...b, odalar: [r.room.name] });
            }));
            const l = [...tek.values()].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
            let grup = [], son = -1;
            const kapat = () => { const n = Math.max(0, ...grup.map(b => b.serit + 1)); grup.forEach(b => { b.seritSayisi = n; }); grup = []; };
            l.forEach(b => {
                if (b.startMin >= son) kapat();
                const dolu = new Set(grup.filter(x => x.endMin > b.startMin).map(x => x.serit));
                b.serit = 0; while (dolu.has(b.serit)) b.serit++;
                grup.push(b); son = grup.length === 1 ? b.endMin : Math.max(son, b.endMin);
            });
            kapat();
            return l;
        });
    }

    /** Belirli gün/saat aralığında, en az `minCap` kişilik boş derslikler (tamponlu boşluklar üzerinden). */
    function findFreeRooms(db, dateStr, startMin, endMin, minCap, opts = {}) {
        const day = getRoomGapsForDate(db, dateStr, opts);
        const need = Math.max(0, parseInt(minCap, 10) || 0);
        const reqF = normalizeFeatures(opts.features);
        return day.classrooms
            .filter(c => isRoomFreeAt(c, startMin, endMin) && (effCap(c.room) > 0 ? effCap(c.room) >= need : !!opts.kapasitesizDahil) && roomHasFeatures(c.room, reqF))
            .map(c => ({ room: c.room, capacity: effCap(c.room), waste: effCap(c.room) - need, occupancyPct: c.occupancyPct }))
            .sort((a, b) => (b.capacity > 0) - (a.capacity > 0) || a.waste - b.waste);
    }

    /** Bir dönemin haftalık ders bloklarını yeni tarih aralığına kopyalar (aynı blok varsa atlar). */
    function cloneWeeklyBlocks(db, opts) {
        ensureClassroomPlannerData(db);
        const { fromValidFrom, fromValidTo, newFrom, newTo, term } = opts || {};
        if (!newFrom || !newTo || newTo < newFrom) return { added: 0, skipped: 0, error: 'Yeni başlangıç/bitiş tarihi geçersiz.' };
        const key = (w) => [w.dayOfWeek, w.startTime, w.endTime, compactRoomKey(w.roomName), w.validFrom, w.validTo].join('|');
        const have = new Set(db.weeklyRoomBlocks.map(key));
        const src = db.weeklyRoomBlocks.filter(w => (!fromValidFrom || w.validFrom === fromValidFrom) && (!fromValidTo || w.validTo === fromValidTo));
        let added = 0, skipped = 0;
        src.forEach(w => {
            const c = { ...w, id: uniqueId('wk'), validFrom: newFrom, validTo: newTo, term: term || w.term, kaynak: 'dönem kopyası' };
            if (have.has(key(c))) { skipped++; return; }
            have.add(key(c));
            db.weeklyRoomBlocks.push(c);
            added++;
        });
        return { added, skipped, sourceCount: src.length };
    }

    /** Geçerlilik tarihi olmayan haftalık blokları sayar / toplu tarih atar. */
    function countUnlimitedWeekly(db) {
        return (db.weeklyRoomBlocks || []).filter(w => w && !w.validFrom && !w.validTo).length;
    }
    function setWeeklyValidityBulk(db, from, to) {
        let n = 0;
        (db.weeklyRoomBlocks || []).forEach(w => {
            if (w && !w.validFrom && !w.validTo) { w.validFrom = from || undefined; w.validTo = to || undefined; n++; }
        });
        return n;
    }

    /** "İşletme Fakültesi|Merkez Amfiler=8" satırlarını {a|b: dk} sözlüğüne çevirir (iki yönlü). */
    function parseBuildingDistances(text) {
        const out = {};
        String(text || '').split(/\n|;/).map(s => s.trim()).filter(Boolean).forEach(line => {
            const m = line.match(/^(.+?)\s*\|\s*(.+?)\s*[=:]\s*(\d{1,3})$/);
            if (!m) return;
            out[m[1].trim() + '|' + m[2].trim()] = parseInt(m[3], 10);
            out[m[2].trim() + '|' + m[1].trim()] = parseInt(m[3], 10);
        });
        return out;
    }

    function getExamBuildings(exam, classrooms) {
        const set = new Set();
        parseLocationTokens(exam && exam.location).forEach(tok => {
            const r = matchClassroom(tok, classrooms);
            if (r) set.add(r.building || 'Genel');
        });
        return [...set];
    }

    /** Aynı gözetmenin aynı gün art arda iki farklı binada, yürüme süresine yetmeyen aralıkla görevlendirilmesi. */
    function findTravelConflicts(db, candidateExam, dateStr, startMin, endMin, rooms, opts = {}) {
        const dist = db.buildingDistances;
        const ids = Array.isArray(candidateExam && candidateExam.proctorIds) ? candidateExam.proctorIds.map(String)
            : (candidateExam && candidateExam.proctorId ? [String(candidateExam.proctorId)] : []);
        if (!dist || ids.length === 0) return [];
        const excludeIds = new Set((opts.excludeExamIds || []).map(String));
        if (candidateExam.id != null) excludeIds.add(String(candidateExam.id));
        const myB = [...new Set((rooms || []).map(r => r.building || 'Genel'))];
        const out = [];
        (db.exams || []).forEach(ex => {
            if (!ex || ex.date !== dateStr || excludeIds.has(String(ex.id))) return;
            const p2 = Array.isArray(ex.proctorIds) ? ex.proctorIds.map(String) : (ex.proctorId ? [String(ex.proctorId)] : []);
            if (!p2.some(p => ids.includes(p))) return;
            const s2 = parseTimeToMins(ex.time);
            if (isNaN(s2)) return;
            const e2 = s2 + (parseInt(ex.duration, 10) || DEFAULT_EXAM_MINUTES);
            const gap = s2 >= endMin ? s2 - endMin : (startMin >= e2 ? startMin - e2 : -1);
            if (gap < 0) return;   // çakışma ayrıca proctorConflicts'te
            const otherB = getExamBuildings(ex, db.classrooms);
            let need = 0;
            myB.forEach(a => otherB.forEach(b => { if (a !== b) need = Math.max(need, Number(dist[a + '|' + b]) || 0); }));
            if (need > gap) out.push({ id: ex.id, name: ex.name, gap, need });
        });
        return out;
    }

    /** Aynı ders daha önce hangi derslik(ler)de yapıldı? (başka sınav kayıtlarından) */
    function getPreviousRoomsForCourse(db, exam, excludeIds) {
        const code = getCourseCodeKey(exam);
        if (!code) return new Set();
        const ex = new Set((excludeIds || []).map(String));
        if (exam.id != null) ex.add(String(exam.id));
        const rooms = new Set();
        (db.exams || []).forEach(e => {
            if (!e || ex.has(String(e.id)) || getCourseCodeKey(e) !== code) return;
            parseLocationTokens(e.location).forEach(tok => {
                const r = matchClassroom(tok, db.classrooms);
                if (r) rooms.add(r.id);
            });
        });
        return rooms;
    }

    /** Öğrenci mevcudu tahmini: katalog.studentCount > db.courseEnrollments > aynı dersin son sınav kaydı. */
    function estimateEnrollment(db, exam, catalog) {
        const code = getCourseCodeKey(exam);
        if (!code) return 0;
        const cat = (catalog || db.courseCatalog || []).find(c => getCourseCodeKey(c) === code);
        const fromCat = parseInt(cat && (cat.studentCount || cat.enrollment), 10);
        if (fromCat > 0) return fromCat;
        const fromMap = parseInt(db.courseEnrollments && db.courseEnrollments[code], 10);
        if (fromMap > 0) return fromMap;
        let best = 0, bestDate = '';
        (db.exams || []).forEach(e => {
            if (!e || (exam.id != null && String(e.id) === String(exam.id))) return;
            if (getCourseCodeKey(e) !== code) return;
            const c = getExamCapacityNum(e);
            if (c > 0 && (e.date || '') >= bestDate) { best = c; bestDate = e.date || ''; }
        });
        return best;
    }

    function getWeekStartISO(dateStr) {
        const dow = isoDayOfWeek(dateStr) || 1;
        return addDaysISO(dateStr, -(dow - 1));
    }

    /**
     * Haftalık doluluk: verilen tarihin haftası (Pzt–Paz), derslik bazında; rutin ders + sınav + dış doluluk birlikte.
     */
    function getWeekOccupancy(db, anyDate, opts = {}) {
        ensureClassroomPlannerData(db);
        const weekStart = getWeekStartISO(anyDate);
        const dates = Array.from({ length: 7 }, (_, i) => addDaysISO(weekStart, i));
        const days = dates.map(d => getRoomGapsForDate(db, d, opts));
        const byRoom = new Map();
        days.forEach((day, di) => day.classrooms.forEach(c => {
            if (!byRoom.has(c.room.id)) byRoom.set(c.room.id, { room: c.room, days: new Array(7).fill(null), totalBlocks: 0 });
            const r = byRoom.get(c.room.id);
            const blocks = c.busyBlocks.map(b => ({ ...b, date: day.date, roomId: c.room.id }));
            const overlaps = markOverlaps(blocks);
            r.days[di] = { date: day.date, blocks, pct: c.occupancyPct, free: c.totalFreeMinutes, overlaps };
            r.totalBlocks += blocks.length;
            r.overlapCount = (r.overlapCount || 0) + overlaps;
        }));
        let rooms = [...byRoom.values()].map(r => {
            const wd = r.days.slice(0, 5).filter(Boolean);
            return { ...r, overlapCount: r.overlapCount || 0, avgPct: wd.length ? Math.round(wd.reduce((a, d) => a + d.pct, 0) / wd.length) : 0 };
        });
        if (!opts.allRooms) rooms = rooms.filter(r => r.totalBlocks > 0);
        return {
            weekStart, dates, rooms,
            overlapTotal: rooms.reduce((a, r) => a + r.overlapCount, 0),
            dayStart: days[0] ? days[0].dayStart : parseTimeToMins(DEFAULT_SETTINGS.dayStart),
            dayEnd: days[0] ? days[0].dayEnd : parseTimeToMins(DEFAULT_SETTINGS.dayEnd),
            unmatched: days.reduce((a, d) => a + d.unmatchedBlocks.length, 0)
        };
    }

    /**
     * "Z02=60, MA1=300, Derslik 3=45" biçimli toplu kapasite metnini ayrıştırır ve uygular.
     */
    function applyBulkCapacities(classrooms, text) {
        const applied = [], notFound = [];
        String(text || '').split(/[\n;,]+/).map(s => s.trim()).filter(Boolean).forEach(part => {
            const m = part.match(/^(.+?)\s*[=:]\s*(\d{1,4})$/);
            if (!m) { notFound.push(part); return; }
            const room = matchClassroom(m[1].trim(), classrooms);
            const cap = parseInt(m[2], 10);
            if (!room || !(cap > 0)) { notFound.push(part); return; }
            room.capacity = cap;
            applied.push({ id: room.id, name: room.name, capacity: cap });
        });
        return { applied, notFound };
    }

    /**
     * Havuzla eşleşmeyen konum adları (sınavlar + dış doluluklar + haftalık bloklar).
     */
    function getUnmatchedRoomTokens(db) {
        ensureClassroomPlannerData(db);
        const seen = new Map();
        const inspect = (loc, source) => {
            parseLocationTokens(loc).forEach(tok => {
                if (matchClassroom(tok, db.classrooms)) return;
                const k = compactRoomKey(tok);
                if (!seen.has(k)) seen.set(k, { token: tok, count: 0, sources: new Set() });
                const e = seen.get(k);
                e.count++;
                e.sources.add(source);
            });
        };
        (db.exams || []).forEach(e => inspect(e.location, 'sınav'));
        (db.externalRoomBlocks || []).forEach(b => inspect(b.roomName, 'dış doluluk'));
        (db.weeklyRoomBlocks || []).forEach(w => inspect(w.roomName, 'haftalık'));
        return [...seen.values()].map(e => ({ token: e.token, count: e.count, sources: [...e.sources] }));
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
            // Tarih parçası saat sanılmasın ("11.12.2026" -> "11.12" hatası): saat aramadan önce tarihleri çıkar
            const lineNoDate = line
                .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
                .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b/g, ' ')
                .replace(/\b\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4}\b/g, ' ');
            const mTime = lineNoDate.match(/(\d{1,2}[:.]\d{2})(?:\s*[-–—]\s*(\d{1,2}[:.]\d{2}))?/);
            if (!dateISO || !mTime) return;

            const startMin = parseTimeToMins(mTime[1]);
            if (isNaN(startMin)) return;
            let duration = DEFAULT_EXAM_MINUTES;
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
        activeTab: 'bul',
        selectedDate: '',
        buildingFilter: 'all',
        minCapacityFilter: 0,
        lastAiPlan: null,
        scenarios: null,
        lastApplied: null,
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
        const today = todayLocalISO();   // UTC değil yerel gün (TR'de 00:00–03:00 arası bir önceki güne düşmesin)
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
            if (!ex || ex.isNonExam || ex.locked) return;   // kilitli sınavların dersliğine dokunulmaz
            // Geçmiş / başlamış sınavlar planlamaya girmez
            if (ex.date && ex.date < bugunStr) return;
            if (ex.date === bugunStr && !isNaN(parseTimeToMins(ex.time)) && parseTimeToMins(ex.time) <= simdiDk) return;
            const tokens = parseLocationTokens(ex.location);
            const isGen = isGenericLocation(ex.location) || tokens.length === 0;
            const hasConflict = locConflicts.has(ex.id);
            const matchedCap = tokens.reduce((sum, tok) => {
                const r = matchClassroom(tok, db.classrooms);
                return sum + (r ? resolveRoomCapacity(r, db.classroomPlannerSettings) : 0);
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
        const totalSeats = activeRooms.reduce((a, r) => a + resolveRoomCapacity(r, db.classroomPlannerSettings), 0);
        const kapasitesiz = activeRooms.filter(r => !(Number(r.capacity) > 0)).length;
        const daySched = getRoomGapsForDate(db, _cpState.selectedDate, {
            building: _cpState.buildingFilter,
            minCapacity: _cpState.minCapacityFilter
        });
        const needingRooms = getUnplacedOrConflictingExams(db);

        // KPI Şeridi
        const kpiEl = document.getElementById('cp-kpi-strip');
        if (kpiEl) {
            kpiEl.innerHTML = `
                <span><b>${activeRooms.length}</b> aktif derslik</span>
                <span class="${kapasitesiz ? 'cp-ozet-uyari' : ''}">${kapasitesiz ? `<b>${kapasitesiz}</b> dersliğin kapasitesi girilmedi` : `toplam <b>${totalSeats.toLocaleString('tr-TR')}</b> kişilik yer`}</span>
                <span class="${needingRooms.length ? 'cp-ozet-uyari' : ''}"><b>${needingRooms.length}</b> sınav derslik bekliyor</span>
                <span><b>${(db.weeklyRoomBlocks || []).length}</b> haftalık ders saati kayıtlı</span>
            `;
        }

        // Sekme içeriklerini güncelle
        if (_cpState.activeTab === 'bul') { if (window.DerslikYardim) window.DerslikYardim.bulCiz(); }
        else if (_cpState.activeTab === 'timeline') renderTimelineTab(db, daySched, needingRooms);
        else if (_cpState.activeTab === 'ai-solver') renderAiSolverTab(db, needingRooms);
        else if (_cpState.activeTab === 'weekly') renderWeeklyTab(db);
        else if (_cpState.activeTab === 'heatmap') renderHeatmapTab(db);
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

        const satirHtml = (entry) => {
                const { room, busyBlocks, gaps, occupancyPct } = entry;
                const blocksHtml = busyBlocks.map(b => {
                    const s = Math.max(startM, b.startMin);
                    const e = Math.min(endM, b.endMin);
                    if (e <= s) return '';
                    const left = ((s - startM) / span) * 100;
                    const width = ((e - s) / span) * 100;
                    const cls = b.kind === 'exam' ? (b.isDraft ? 'cp-block-draft' : 'cp-block-exam') : (b.kind === 'external' ? 'cp-block-external' : 'cp-block-weekly');
                    const turCls = b.kind !== 'exam' && b.tur ? ' cp-tur-' + turGrubu(b) : '';
                    const titleAttr = `${b.tur ? b.tur + ': ' : ''}${b.title} (${minsToTime(b.startMin)}–${minsToTime(b.endMin)})`;
                    return `<div class="cp-slot-block ${cls}${turCls}" role="button" tabindex="0" onkeydown="if(event.key==='Enter')this.click()" onclick="DerslikYardim.blokAc('${b.kind}','${esc(String(b.id).replace(/'/g, ''))}','${esc(_cpState.selectedDate)}')" style="left:${left.toFixed(2)}%; width:${Math.max(2, width).toFixed(2)}%;" title="${esc(titleAttr)}">
                        <span class="cp-slot-text">${esc(b.title)}</span>
                        <span class="cp-slot-time">${minsToTime(b.startMin)}–${minsToTime(b.endMin)}</span>
                    </div>`;
                }).join('');

                const gapsHtml = gaps.map(g => {
                    const left = ((g.startMin - startM) / span) * 100;
                    const width = ((g.endMin - g.startMin) / span) * 100;
                    return `<button type="button" class="cp-slot-gap" style="left:${left.toFixed(2)}%; width:${Math.max(3, width).toFixed(2)}%;"
                        onclick="DerslikYardim.gunTikla(event,'${esc(room.id)}','${esc(g.date)}',${g.startMin},${g.endMin})"
                        title="Boşluk: ${minsToTime(g.startMin)}–${minsToTime(g.endMin)} (${g.duration} dk). Eklemek istediğiniz saate tıklayın.">
                        <span>+ ${g.duration} dk</span>
                    </button>`;
                }).join('');

                return `
                    <div class="cp-timeline-row">
                        <div class="cp-room-meta">
                            <div class="cp-room-title">
                                <strong>${esc(room.name)}</strong>
                                ${effCap(room) > 0 ? `<span class="cp-cap-pill">${effCap(room) + ' kişi' + (effCap(room) !== Number(room.capacity) ? ' (sınav düzeni)' : '')}</span>` : ''}${Array.isArray(room.features) && room.features.length ? `<span class="cp-sub-text" title="Özellikler"> · ${esc(room.features.join(', '))}</span>` : ''}
                            </div>
                            <div class="cp-room-sub">${esc(room.building)} · %${occupancyPct} dolu · ${gaps.length} boşluk</div>
                        </div>
                        <div class="cp-track">
                            ${gapsHtml}
                            ${blocksHtml}
                        </div>
                    </div>
                `;
        };
        // Binaya göre gruplar; o gün hiç kullanılmayan derslikler grubun sonunda kapalı bir satırda toplanır
        const binaGruplari = new Map();
        daySched.classrooms.forEach(entry => {
            const b = entry.room.building || 'Genel';
            if (!binaGruplari.has(b)) binaGruplari.set(b, []);
            binaGruplari.get(b).push(entry);
        });
        const rowsHtml = daySched.classrooms.length === 0
            ? `<div class="cp-empty">Seçili filtreye uygun aktif derslik bulunamadı. "Derslikler ve Kapasite" sekmesinden derslik ekleyebilirsiniz.</div>`
            : [...binaGruplari.entries()].map(([bina, list]) => {
                const dolu = list.filter(e => e.busyBlocks.length > 0);
                const bos = list.filter(e => e.busyBlocks.length === 0);
                return `<details class="cp-bina" open>
                    <summary class="cp-bina-baslik">🏢 ${esc(bina)} <span>${list.length} derslik · ${dolu.length} kullanımda · ${bos.length} tamamen boş</span></summary>
                    ${dolu.map(satirHtml).join('')}
                    ${bos.length ? `<details class="cp-bos-derslikler"><summary>🟩 ${bos.length} derslik bu gün tamamen boş (göstermek için tıklayın)</summary>${bos.map(satirHtml).join('')}</details>` : ''}
                </details>`;
            }).join('');
        const kapasitesiz = daySched.classrooms.filter(e => !(effCap(e.room) > 0)).length;
        const kapasiteNotu = kapasitesiz > 0
            ? `<div class="cp-alert-banner">⚠️ <b>${kapasitesiz}</b> dersliğin kapasitesi girilmemiş; öneriler bu derslikler için kapasiteyi kontrol edemez.
                <button type="button" class="btn-secondary" style="padding:3px 10px; font-size:0.78rem; margin-left:8px;" onclick="switchClassroomPlannerTab('rooms', document.getElementById('btn-cp-tab-rooms'))">Kapasiteleri gir →</button></div>`
            : '';

        const allUnmatched = getUnmatchedRoomTokens(db);
        const unmatchedNote = (daySched.unmatchedBlocks.length > 0 || allUnmatched.length > 0)
            ? `<div class="cp-alert-banner">⚠️ ${daySched.unmatchedBlocks.length > 0 ? `Bu tarihte derslik havuzuyla eşleşmeyen <b>${daySched.unmatchedBlocks.length}</b> kayıt var (${daySched.unmatchedBlocks.slice(0, 3).map(b => esc(b.roomToken)).join(', ')}) — bu odalar şu an <b>boş görünür</b>, çift rezervasyon riski.` : ''}
                ${allUnmatched.length > 0 ? `Tüm kayıtlarda havuzda olmayan <b>${allUnmatched.length}</b> konum adı: ${allUnmatched.slice(0, 5).map(u => esc(u.token)).join(', ')}${allUnmatched.length > 5 ? '…' : ''}.` : ''}
                <button type="button" class="btn-secondary" style="padding:3px 10px; font-size:0.78rem; margin-left:8px;" onclick="discoverAndAddRoomsFromExams()">➕ Havuza tek tıkla ekle</button></div>`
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
                    <span><i class="cp-dot cp-dot-gap"></i> Boş (tıklayıp ekleyin)</span>
                    <span><i class="cp-dot cp-dot-exam"></i> Sınav</span>
                    <span><i class="cp-dot cp-dot-ext"></i> Dış Bölüm</span>
                    <span><i class="cp-dot cp-dot-wk"></i> Rutin Ders</span>
                </div>
            </div>
            ${kapasiteNotu}
            ${unmatchedNote}
            ${needingRooms.length > 0 ? `<div class="cp-info-banner">💡 Sistemde dersliği belirsiz veya çakışan <b>${needingRooms.length}</b> sınav var. Bunları <b>"Derslik Yerleştir"</b> sekmesinden yerleştirebilirsiniz.</div>` : ''}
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
        if (window.DerslikYardim) window.DerslikYardim.yerlestirCiz();
        const container = document.getElementById('cp-ai-gelismis');
        if (!container) return;

        const catalog = (typeof getCourseCatalog === 'function' ? getCourseCatalog() : db.courseCatalog) || [];
        const startDate = _cpState.aiStartDate || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = _cpState.aiEndDate || addDaysISO(startDate, 6);

        // Var olan sınavların dersliği üstteki bölümde verilir; burası tarihi henüz belli olmayan yeni sınavlar içindir
        const combinedTargets = [
            ..._cpState.customQueue.map(e => ({ ...e, _source: 'queue' }))
        ];

        const queueRows = combinedTargets.length === 0
            ? `<tr><td colspan="7" class="cp-empty-cell">Yerleştirilecek sınav kuyruğu boş. Yukarıdan ders ekleyin.</td></tr>`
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

        let scenarioHtml = '';
        if (_cpState.scenarios && _cpState.scenarios.length) {
            scenarioHtml = `
                <div class="cp-card" style="margin-top:1rem;">
                    <h3>🔀 Senaryo Karşılaştırma</h3>
                    <p class="cp-sub-text">Aynı kuyruk üç farklı stratejiyle çözüldü. Birini seçince aşağıda ayrıntısı açılır.</p>
                    <div class="cp-solver-grid" style="margin-top:0.5rem;">
                        ${_cpState.scenarios.map((sc, i) => {
                            const s = sc.result.summary;
                            return `<div class="cp-card" style="border:1px solid var(--border-color, #cbd5e1);">
                                <h4>${esc(sc.name)}</h4>
                                <p class="cp-sub-text">${esc(sc.desc)}</p>
                                <ul class="cp-sub-text" style="margin:6px 0 8px 16px;">
                                    <li>Yerleşen: <b>${s.placedCount}/${s.total}</b>${s.unplacedCount ? ` (${s.unplacedCount} yerleşmedi)` : ''}</li>
                                    <li>Ort. skor: <b>%${s.avgScore}</b> · Ort. doluluk: <b>%${s.avgUtil}</b></li>
                                    <li>Çoklu derslik: <b>${s.multiRoomCount}</b> · Gözetmen ~<b>${s.proctorNeedTotal}</b></li>
                                    <li>Öğrenci yükü uyarısı: <b>${s.loadWarningCount}</b></li>
                                </ul>
                                <button type="button" class="btn-primary" onclick="selectClassroomScenario(${i})">Bu Senaryoyu Seç</button>
                            </div>`;
                        }).join('')}
                    </div>
                </div>`;
        }

        const undoHtml = _cpState.lastApplied
            ? `<div class="cp-info-banner">↩️ Son uygulanan AI planı (${_cpState.lastApplied.updated.length + _cpState.lastApplied.created.length} sınav) geri alınabilir. <button type="button" class="btn-secondary" style="padding:3px 10px; font-size:0.78rem;" onclick="undoClassroomAiPlan()">Geri Al</button></div>`
            : '';

        let planHtml = '';
        if (_cpState.lastAiPlan) {
            const plan = _cpState.lastAiPlan;
            const s = plan.summary;
            planHtml = `
                <div class="cp-plan-result">
                    <div class="cp-plan-header">
                        <div>
                            <h3>🧠 AI Yerleştirme Önerisi Hazır</h3>
                            <p class="cp-sub-text">${s.placedCount}/${s.total} sınav yerleştirildi · Ortalama AI Uyum Skoru: <b>%${s.avgScore}</b> · Ortalama Kapasite Doluluğu: <b>%${s.avgUtil}</b> · Çoklu derslik: <b>${s.multiRoomCount}</b>${s.repairedCount ? ` · Onarım ile kurtarılan: <b>${s.repairedCount}</b>` : ''} · Tahmini gözetmen ihtiyacı: <b>${s.proctorNeedTotal}</b>${s.loadWarningCount ? ` · Öğrenci yükü uyarısı: <b>${s.loadWarningCount}</b>` : ''}${s.skippedLocked ? ` · Kilitli atlanan: <b>${s.skippedLocked}</b>` : ''}</p>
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
                                        <td><strong>${esc(p.exam.name)}</strong>${p.repaired ? ' <span class="cp-badge cp-badge-indigo" title="Başka bir sınav kaydırılarak yer açıldı">🔁 onarıldı</span>' : ''}<div class="cp-sub-text">${p.neededCap} kişi · ${parseInt(p.exam.duration, 10) || DEFAULT_EXAM_MINUTES} dk · ~${p.proctorNeed} gözetmen</div></td>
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
                    <button type="button" class="btn-secondary" style="margin-top:6px;" onclick="runClassroomScenarios()">🔀 3 Senaryoyu Karşılaştır</button>
                </div>
            </div>
            ${undoHtml}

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
            ${scenarioHtml}
            ${planHtml}
        `;

        const courseSel = document.getElementById('cp-q-course');
        if (courseSel) {
            courseSel.addEventListener('change', () => {
                const c = catalog[parseInt(courseSel.value, 10)];
                if (c) {
                    const nameEl = document.getElementById('cp-q-name');
                    if (nameEl) nameEl.value = `${c.code} - ${c.name}`;
                    // Mevcudu otomatik doldur (katalog / önceki sınav kayıtları)
                    const est = estimateEnrollment(db, { code: c.code, name: c.name }, catalog);
                    const capEl = document.getElementById('cp-q-cap');
                    if (capEl && est > 0) { capEl.value = est; capEl.title = 'Otomatik tahmin (katalog / geçmiş sınav) — gerekirse değiştirin'; }
                }
            });
        }
    }

    function renderWeeklyTab(db) {
        const container = document.getElementById('cp-tab-weekly');
        if (!container) return;
        const anchor = _cpState.weeklyDate || _cpState.selectedDate || getDefaultPlannerDate();
        // Bütün derslikler listelenir (o hafta boş olanlar da); "Gün" görünümündeki bina seçimi burayı etkilemez
        const wkAll = getWeekOccupancy(db, anchor, { allRooms: true });
        const wk = filterWeekOccupancy(wkAll, { text: _cpState.weeklyFilterText, year: _cpState.weeklyFilterYear, tur: _cpState.weeklyFilterTur });
        const turEksik = turOnerileri(db).length;
        const dayNames = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
        const showWeekend = wk.rooms.some(r => [5, 6].some(i => r.days[i] && r.days[i].blocks.length));
        const nCols = showWeekend ? 7 : 5;

        const binaAdi = (o) => o.building || 'Genel';
        const secim = String(_cpState.weeklyRoomId || 'all'), bulunan = wkAll.rooms.find(r => r.room.id === secim);
        const bina = !bulunan && secim.startsWith('bina:') ? secim.slice(5) : '';
        const grup = bina ? wk.rooms.filter(r => binaAdi(r.room) === bina) : wk.rooms;
        const bosHafta = (r) => ({ ...r, totalBlocks: 0, days: r.days.map(d => d && { ...d, blocks: [], pct: 0, overlaps: 0 }) });
        const sel = !wkAll.rooms.length ? null : bulunan ? (wk.rooms.find(r => r.room.id === secim) || bosHafta(bulunan)) : {
            coklu: true, room: { id: '', name: bina || 'Bütün derslikler' }, totalBlocks: grup.reduce((a, r) => a + r.totalBlocks, 0),
            days: mergeWeekRooms(grup).map(blocks => ({ blocks }))
        };
        const sayac = new Map(wk.rooms.map(r => [r.room.id, r.totalBlocks]));
        const binalar = [...new Set(wkAll.rooms.map(r => binaAdi(r.room)))].sort((a, b) => a.localeCompare(b, 'tr'));
        const secenek = (v, ad) => `<option value="${esc(v)}" ${(sel && !sel.coklu ? sel.room.id : bina ? 'bina:' + bina : 'all') === v ? 'selected' : ''}>${esc(ad)}</option>`;
        const odaSecimi = secenek('all', 'Bütün derslikler') + binalar.map(b => {
            const l = wkAll.rooms.filter(r => binaAdi(r.room) === b).sort((x, y) => x.room.name.localeCompare(y.room.name, 'tr', { numeric: true }));
            return `<optgroup label="${esc(b)}">${l.length > 1 ? secenek('bina:' + b, `${b} (hepsi)`) : ''}${l.map(r => { const n = sayac.get(r.room.id) || 0; return secenek(r.room.id, `${r.room.name} ${n ? `(${n} kayıt)` : '(boş)'}`); }).join('')}</optgroup>`;
        }).join('');
        const PX = 0.9; // dakika başına piksel
        const span = Math.max(60, wk.dayEnd - wk.dayStart);
        const TUR_RENK = { lisans: '#bfdbfe', lisansustu: '#ddd6fe', seminer: '#bbf7d0', diger: '#fbcfe8' };
        const color = (b) => b.kind === 'exam' ? (b.isDraft ? '#fed7aa' : '#fecaca') : TUR_RENK[turGrubu(b)] || (b.kind === 'external' ? '#fde68a' : '#e2e8f0');
        const label = (b) => b.kind === 'weekly' ? 'Ders' : (b.kind === 'external' ? 'Dış' : 'Sınav');
        const yearOpts = ['all', '1', '2', '3', '4', 'Lisansüstü'];

        let gridHtml = '';
        if (!sel) {
            gridHtml = '<div class="cp-empty">Aktif derslik yok. "Derslikler ve Kapasite" sekmesinden ekleyin.</div>';
        } else {
            const hours = [];
            for (let m = Math.ceil(wk.dayStart / 60) * 60; m < wk.dayEnd; m += 60) hours.push(m);
            const cols = [];
            for (let i = 0; i < nCols; i++) {
                const d = sel.days[i];
                const date = wk.dates[i];
                const blocks = (d ? d.blocks : []).map(b => {
                    const top = (Math.max(wk.dayStart, b.startMin) - wk.dayStart) * PX;
                    const h = Math.max(14, (Math.min(wk.dayEnd, b.endMin) - Math.max(wk.dayStart, b.startMin)) * PX - 1);
                    const tip = `${b.tur || label(b)}: ${b.title} (${minsToTime(b.startMin)}–${minsToTime(b.endMin)})${b.lecturer ? ' · ' + b.lecturer : ''}${b.conflict ? ' · ÇAKIŞMA!' : ''}`;
                    const bid = String(b.id).replace(/'/g, '');
                    const n = b.seritSayisi || 1, yer = n > 1 ? `left:calc(${(100 * b.serit / n).toFixed(2)}% + 1px); width:calc(${(100 / n).toFixed(2)}% - 2px);` : 'left:2px; right:2px;';
                    return `<div ${sel.coklu ? '' : `draggable="true" ondragstart="weeklyDragStart(event,'${b.kind}','${esc(bid)}',${PX})"`} onclick="DerslikYardim.blokAc('${b.kind}','${esc(bid)}','${esc(date)}')" title="${esc(tip)}${b.odalar ? ' · ' + esc(b.odalar.join(' + ')) : ''} · Düzenlemek için tıklayın"
                        style="position:absolute; box-sizing:border-box; ${yer} top:${top.toFixed(1)}px; height:${h.toFixed(1)}px; background:${color(b)}; border-radius:4px; font-size:0.68rem; line-height:1.15; padding:2px 4px; overflow:hidden; color:#1e293b; cursor:pointer; border:${b.conflict ? '2px solid #dc2626' : '1px solid rgba(0,0,0,0.12)'}; ${b.conflict ? 'box-shadow:0 0 0 2px rgba(220,38,38,0.25);' : ''}">
                        ${b.conflict ? '⚠️ ' : ''}<b>${esc(b.title)}</b>${b.tur ? `<br><small>${esc(b.tur)}</small>` : ''}<br>${minsToTime(b.startMin)}–${minsToTime(b.endMin)}${b.odalar ? `<br>${esc(b.odalar.join(' + '))}` : ''}</div>`;
                }).join('');
                const lines = hours.map(m => `<div style="pointer-events:none; position:absolute; left:0; right:0; top:${((m - wk.dayStart) * PX).toFixed(1)}px; border-top:1px dashed rgba(100,116,139,0.25);"></div>`).join('');
                cols.push(`<div onclick="weeklyColClick(event,'${esc(date)}','${esc(sel.room.id)}',${wk.dayStart},${PX})" ${sel.coklu ? '' : `ondragover="weeklyDragOver(event)" ondrop="weeklyColDrop(event,'${esc(date)}','${esc(sel.room.id)}',${wk.dayStart},${PX})"`}
                    title="Boş alana tıklayın: ders/sınav ekle" style="flex:1; min-width:110px; position:relative; height:${(span * PX).toFixed(0)}px; border-left:1px solid rgba(100,116,139,0.3); cursor:cell;">${lines}${blocks}</div>`);
            }
            gridHtml = `
                <div style="display:flex; margin-left:48px; font-size:0.78rem; font-weight:700;">
                    ${wk.dates.slice(0, nCols).map((d, i) => `<div style="flex:1; min-width:110px; text-align:center; padding:2px 0;">${dayNames[i]} ${d.slice(8, 10)}.${d.slice(5, 7)} <span class="cp-sub-text">${sel.coklu ? sel.days[i].blocks.length + ' kayıt' : '%' + (sel.days[i] ? sel.days[i].pct : 0)}</span>${sel.days[i] && sel.days[i].overlaps ? ' <span style="color:#dc2626;" title="Bu günde çakışma var">⚠️</span>' : ''}</div>`).join('')}
                </div>
                <div style="display:flex; overflow:auto;">
                    <div style="width:48px; position:relative; height:${(span * PX).toFixed(0)}px; font-size:0.68rem;">
                        ${hours.map(m => `<span style="position:absolute; top:${((m - wk.dayStart) * PX - 6).toFixed(1)}px; right:4px;">${minsToTime(m)}</span>`).join('')}
                    </div>
                    ${cols.join('')}
                </div>`;
        }

        const dolular = wk.rooms.filter(r => r.totalBlocks > 0);
        const matrix = dolular.length === 0 ? '' : `
            <h4 style="margin-top:1rem;">Bu hafta kullanılan derslikler (doluluk %)</h4>
            <div style="overflow:auto;"><table style="border-collapse:collapse;">
                <thead><tr><th></th>${wk.dates.slice(0, nCols).map((d, i) => `<th style="font-size:0.72rem; padding:2px 6px;">${dayNames[i]} ${d.slice(8, 10)}.${d.slice(5, 7)}</th>`).join('')}<th style="font-size:0.72rem;">Ort.</th></tr></thead>
                <tbody>${dolular.map(r => `
                    <tr style="cursor:pointer; ${sel && sel.room.id === r.room.id ? 'outline:2px solid #6366f1;' : ''}" onclick="setWeeklyRoom('${esc(r.room.id)}')">
                        <td style="white-space:nowrap; font-size:0.8rem; padding:2px 8px;"><strong>${esc(r.room.name)}</strong>${r.overlapCount ? ' <span style="color:#dc2626;" title="Çakışma">⚠️' + r.overlapCount + '</span>' : ''}</td>
                        ${r.days.slice(0, nCols).map(d => { const p = d ? d.pct : 0; const hue = Math.round(130 - Math.min(100, p) * 1.3); return `<td title="${p}% dolu" style="background:${p === 0 ? 'transparent' : `hsl(${hue},65%,62%)`}; text-align:center; font-size:0.7rem; padding:2px 8px;">${p || ''}</td>`; }).join('')}
                        <td style="text-align:center; font-size:0.72rem; padding:2px 8px;"><b>${r.avgPct}</b></td>
                    </tr>`).join('')}</tbody></table></div>`;

        container.innerHTML = `
            <div class="cp-card">
                <div class="cp-toolbar">
                    <div class="cp-toolbar-group">
                        <button type="button" class="btn-secondary" onclick="shiftWeeklyPlan(-7)">◀ Önceki Hafta</button>
                        <input type="date" class="cp-input" value="${esc(wk.dates[0])}" onchange="setWeeklyDate(this.value)">
                        <button type="button" class="btn-secondary" onclick="shiftWeeklyPlan(7)">Sonraki Hafta ▶</button>
                    </div>
                    <div class="cp-toolbar-group">
                        ${sel ? `<select class="cp-input" aria-label="Derslik" onchange="setWeeklyRoom(this.value)">${odaSecimi}</select>` : ''}
                        <input type="text" class="cp-input" placeholder="Ders / hoca ara…" value="${esc(_cpState.weeklyFilterText || '')}" onchange="setWeeklyFilter(this.value, null)" style="width:150px;">
                        <select class="cp-input" onchange="setWeeklyFilter(null, this.value)" title="Sınıf düzeyi">
                            ${yearOpts.map(y => `<option value="${y}" ${(_cpState.weeklyFilterYear || 'all') === y ? 'selected' : ''}>${y === 'all' ? 'Tüm sınıflar' : (y === 'Lisansüstü' ? y : y + '. sınıf')}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cp-toolbar-group">
                        <select class="cp-input" aria-label="Tür" onchange="setWeeklyFilter(null, null, this.value)">
                            ${['all', ...Object.keys(TUR_AD)].map(k => `<option value="${k}" ${(_cpState.weeklyFilterTur || 'all') === k ? 'selected' : ''}>${k === 'all' ? 'Tüm türler' : TUR_AD[k]}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cp-toolbar-group no-print">
                        <button type="button" class="btn-secondary" onclick="exportWeeklyExcel()">📊 Excel</button>
                        <button type="button" class="btn-secondary" onclick="printWeekly()">🖨️ Yazdır / PDF</button>
                    </div>
                    <div class="cp-legend">
                        <span><i class="cp-dot" style="background:#bfdbfe"></i> Lisans</span>
                        <span><i class="cp-dot" style="background:#ddd6fe"></i> Lisansüstü</span>
                        <span><i class="cp-dot" style="background:#bbf7d0"></i> Seminer</span>
                        <span><i class="cp-dot" style="background:#fbcfe8"></i> Diğer tür</span>
                        <span><i class="cp-dot" style="background:#e2e8f0"></i> Türü yok</span>
                        <span><i class="cp-dot" style="background:#fecaca"></i> Sınav</span>
                        <span><i class="cp-dot" style="background:#fed7aa"></i> Taslak Sınav</span>
                        <span><i class="cp-dot" style="background:#fde68a"></i> Dış Doluluk</span>
                        <span><i class="cp-dot" style="background:#fff; border:2px solid #dc2626"></i> Çakışma</span>
                    </div>
                </div>
                ${turEksik ? `<div class="cp-info-banner no-print">${turEksik} ders kaydının türü boş. <button type="button" class="btn-secondary" onclick="turleriTopluAta()">Ders koduna göre ata</button></div>` : ''}
                ${wk.overlapTotal ? `<div class="cp-alert-banner">⚠️ Bu hafta <b>${wk.overlapTotal}</b> derslik çakışması var (kırmızı çerçeveli bloklar). Bloğu sürükleyerek başka saate taşıyabilirsiniz.</div>` : ''}
                <p class="cp-sub-text">Hafta: ${esc(wk.dates[0])} – ${esc(wk.dates[6])}. Boş alana tıklayarak ekleyin, bloğa tıklayarak düzenleyin. Tek derslik seçiliyken blokları sürükleyerek taşıyabilirsiniz. Ders programı eklediğinizde bu görünüm otomatik açılır.${wk.unmatched ? ` <span style="color:#dc2626;">${wk.unmatched} kayıt havuzdaki hiçbir dersliğe eşleşmedi.</span>` : ''}</p>
                ${sel && !sel.totalBlocks ? `<div class="cp-info-banner">${esc(sel.room.name)}: bu hafta ${wk.filtered ? 'aramaya uyan kayıt yok.' : 'kayıt yok.'}</div>` : ''}
                ${gridHtml}
                ${matrix}
            </div>`;
    }

    function renderHeatmapTab(db) {
        const container = document.getElementById('cp-tab-heatmap');
        if (!container) return;
        const startDate = _cpState.aiStartDate || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = _cpState.aiEndDate || addDaysISO(startDate, 13);
        const hm = getOccupancyHeatmap(db, startDate, endDate, { building: _cpState.buildingFilter });
        const color = (pct) => {
            // 0 = açık yeşil, 100 = koyu kırmızı
            const hue = Math.round(130 - (Math.min(100, pct) * 1.3));
            return `hsl(${hue}, 65%, ${pct === 0 ? 90 : 62}%)`;
        };
        const dayLabel = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
        const head = hm.dates.map(d => `<th style="font-size:0.7rem; padding:2px 4px; ${hm.criticalDates.includes(d) ? 'color:#dc2626;' : ''}" title="${esc(d)}">${dayLabel(d)}</th>`).join('');
        const body = hm.rows.map(r => `
            <tr>
                <td style="white-space:nowrap; font-size:0.8rem; padding:2px 8px;"><strong>${esc(r.room.name)}</strong> <span class="cp-sub-text">%${r.avgPct}</span></td>
                ${r.cells.map(c => `<td title="${esc(c.date)} · %${c.pct} dolu · ${c.free} dk boş" style="background:${color(c.pct)}; text-align:center; font-size:0.68rem; padding:2px 4px; cursor:pointer;" onclick="setPlannerDate('${esc(c.date)}'); switchClassroomPlannerTab('timeline', document.getElementById('btn-cp-tab-timeline'))">${c.pct || ''}</td>`).join('')}
            </tr>`).join('');
        const totalRow = `<tr><td style="font-size:0.8rem; padding:2px 8px;"><strong>Gün ortalaması</strong></td>${hm.dayTotals.map(d => `<td style="background:${color(d.avgPct)}; text-align:center; font-size:0.7rem; padding:2px 4px;"><b>${d.avgPct}</b></td>`).join('')}</tr>`;
        container.innerHTML = `
            <div class="cp-card">
                <h3>🔥 Doluluk Isı Haritası (${esc(startDate)} → ${esc(endDate)})</h3>
                <p class="cp-sub-text">Hücre = o gün o dersliğin doluluk yüzdesi. Hücreye tıklayınca o günün zaman çizelgesi açılır.
                ${hm.criticalDates.length ? `<span style="color:#dc2626;"> Kritik (ortalama ≥%70) günler: ${hm.criticalDates.map(dayLabel).join(', ')}</span>` : ' Kritik yoğunlukta gün yok.'}</p>
                <div class="cp-form-row" style="margin:0.5rem 0;">
                    <input type="date" class="cp-input" value="${esc(startDate)}" onchange="_cpHeatRange(this.value, null)">
                    <input type="date" class="cp-input" value="${esc(endDate)}" onchange="_cpHeatRange(null, this.value)">
                    <button type="button" class="btn-secondary" onclick="exportHeatmapExcel()">📊 Excel</button>
                </div>
                <div style="overflow:auto;"><table style="border-collapse:collapse;"><thead><tr><th></th>${head}</tr></thead><tbody>${body}${totalRow}</tbody></table></div>
            </div>`;
    }

    function renderRoomsTab(db) {
        const container = document.getElementById('cp-tab-rooms');
        if (!container) return;

        container.innerHTML = `
            <div id="cp-derslik-temizle"></div>
            <div id="cp-derslik-tablo"></div>
            <details class="cp-card cp-katla">
                <summary>➕ Yeni derslik ekle</summary>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <span class="cp-sub-text">Kapasiteyi bilmiyorsanız boş bırakın.</span>
                    <button type="button" class="btn-secondary" onclick="discoverAndAddRoomsFromExams()">🔍 Kayıtlı Sınavlardan Derslikleri Keşfet</button>
                </div>
                <div class="cp-form-row cp-form-5" style="margin-top:0.75rem;">
                    <input type="text" id="cp-room-name" class="cp-input" placeholder="Derslik Adı (ör. Amfi 5)">
                    <input type="text" id="cp-room-building" class="cp-input" placeholder="Bina (ör. Merkez Amfiler)">
                    <input type="text" id="cp-room-floor" class="cp-input" placeholder="Kat (ör. Zemin)">
                    <input type="number" id="cp-room-cap" class="cp-input" placeholder="Kapasite" min="5" max="1000">
                    <button type="button" class="btn-primary" onclick="addPlannerRoom()">+ Derslik Ekle</button>
                </div>
                <div style="margin-top:0.5rem;">
                    <input type="text" id="cp-room-aliases" class="cp-input" placeholder="Takma adlar (virgülle ayırın, ör: A5, Amfi-5)" style="width:100%;">
                </div>
                <div style="margin-top:0.5rem;">
                    <input type="text" id="cp-room-features" class="cp-input" placeholder="Özellikler (virgülle: lab, projeksiyon, erişilebilir)" style="width:100%;">
                </div>
            </details>
            <details class="cp-card cp-katla">
                <summary>⚡ Kapasiteleri metinle gir, sınav düzeni oranı</summary>
                <p class="cp-sub-text">Kapasitesi girilmeyen derslik önerilere katılmaz. <code>Ad=Kapasite</code> biçiminde yazın (virgül veya satır ile ayırın), ör: <code>Z02=60, MA1=300, Derslik 3=45</code></p>
                <textarea id="cp-bulk-cap" rows="3" class="cp-input" style="width:100%;" placeholder="Z02=60, Z03=60, MA1=300"></textarea>
                <div style="display:flex; gap:12px; align-items:center; justify-content:space-between; margin-top:0.5rem; flex-wrap:wrap;">
                    <label class="cp-sub-text">Sınav düzeni oranı (oturma kapasitesinin kullanılabilir kısmı):
                        <select id="cp-seat-ratio" class="cp-input" onchange="setSeatingRatio(this.value)" style="width:auto;">
                            ${[['1', '%100 (girilen değer zaten sınav kapasitesi)'], ['0.75', '%75'], ['0.5', '%50 (bir sıra boş)']].map(([v, l]) => `<option value="${v}" ${Number(db.classroomPlannerSettings.seatingRatio) === Number(v) ? 'selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </label>
                    <button type="button" class="btn-primary" onclick="applyBulkCapacityInput()">Kapasiteleri Uygula</button>
                </div>
            </details>
            <details class="cp-card cp-katla">
                <summary>🚶 Bina arası yürüme süreleri</summary>
                <p class="cp-sub-text">Aynı gözetmen art arda iki binada görevlendirilirse aradaki süre yetmiyorsa uyarılır. Her satır: <code>Bina A|Bina B=dakika</code></p>
                <textarea id="cp-bld-dist" rows="3" class="cp-input" style="width:100%;" placeholder="İşletme Fakültesi|Merkez Amfiler=8&#10;Merkez Amfiler|Elektronik Müh.=5">${esc(Object.keys(db.buildingDistances || {}).filter(k => k < k.split('|').reverse().join('|')).map(k => `${k}=${db.buildingDistances[k]}`).join('\n'))}</textarea>
                <div style="display:flex; justify-content:flex-end; margin-top:0.5rem;"><button type="button" class="btn-primary" onclick="saveBuildingDistances()">Süreleri Kaydet</button></div>
            </details>
        `;
        if (window.DerslikYardim) window.DerslikYardim.dersliklerCiz();
    }

    function renderBlocksTab(db) {
        const container = document.getElementById('cp-tab-blocks');
        if (!container) return;

        const dayNames = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
        const ps = db.classroomPlannerSettings || {};
        const unlimitedCount = countUnlimitedWeekly(db);
        const groupMap = new Map();
        (db.weeklyRoomBlocks || []).forEach(w => {
            if (!w || (!w.validFrom && !w.validTo)) return;
            const key = `${w.validFrom || ''}|${w.validTo || ''}`;
            if (!groupMap.has(key)) groupMap.set(key, { key, label: `${w.term ? w.term + ' · ' : ''}${w.validFrom || '…'} – ${w.validTo || '…'}`, count: 0 });
            groupMap.get(key).count++;
        });
        const validityGroups = [...groupMap.values()];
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
                <td>${w.tur ? `<span class="cp-sub-text">${esc(w.tur)} · </span>` : ''}${esc(w.title)}${w.department ? ` <span class="cp-sub-text">· ${esc(w.department)}</span>` : ''}</td>
                <td class="cp-sub-text" style="white-space:nowrap;">${w.validFrom || w.validTo ? `${esc(w.validFrom || '…')} – ${esc(w.validTo || '…')}` : '<span title="Geçerlilik tarihi yok: final haftalarında da dolu sayılır">süresiz ⚠️</span>'}</td>
                <td style="text-align:right;"><button type="button" class="btn-delete" style="padding:2px 8px; font-size:0.75rem;" onclick="deleteWeeklyRoomBlock('${esc(w.id)}')">Sil</button></td>
            </tr>
        `).join('') || `<tr><td colspan="6" class="cp-empty-cell">Henüz haftalık rutin ders saati eklenmemiş.</td></tr>`;

        container.innerHTML = `
            <div class="cp-card" id="cp-pdf-okuyucu" style="margin-bottom:1rem;"></div>
            <details class="cp-card cp-katla" ${_cpState.parsedImportPreview.length || _cpState.extPasteText ? 'open' : ''}>
            <summary>✍️ Elle ekle: diğer bölümlerin sınavları ve tek ders saati</summary>
            <div class="cp-solver-grid" style="margin-top:0.75rem;">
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
                        <input type="text" id="cp-wk-tur" class="cp-input" list="cp-wk-turleri" aria-label="Tür" placeholder="Tür: seçin ya da yazın" autocomplete="off"><datalist id="cp-wk-turleri">${turSecenekleri(db).map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>
                    </div>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <label class="cp-sub-text">Geçerli başlangıç <input type="date" id="cp-wk-from" class="cp-input" value="${esc(ps.academicFrom || '')}"></label>
                        <label class="cp-sub-text">Geçerli bitiş <input type="date" id="cp-wk-to" class="cp-input" value="${esc(ps.academicTo || '')}"></label>
                        <button type="button" class="btn-primary" onclick="addWeeklyRoomBlock()">+ Rutin Blok Ekle</button>
                    </div>
                    <p class="cp-sub-text">Tarih boş bırakılırsa blok süresiz olur ve final haftalarında da dolu sayılır.</p>
                </div>
            </div>
            </details>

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

            <details class="cp-card cp-katla">
            <summary>🎓 Dönem tarihleri ve önceki dönemden kopyalama</summary>
            <div class="cp-solver-grid" style="margin-top:0.75rem;">
                <div class="cp-card">
                    <h3>🎓 Sınav Dönemi ve Geçerlilik</h3>
                    <p class="cp-sub-text">Sınav dönemi tarihlerinde rutin dersleri otomatik gizleyin (final haftasında odalar boş sayılır).</p>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <label class="cp-sub-text">Sınav dönemi başı <input type="date" id="cp-ep-from" class="cp-input" value="${esc(ps.examPeriodStart || '')}"></label>
                        <label class="cp-sub-text">Sınav dönemi sonu <input type="date" id="cp-ep-to" class="cp-input" value="${esc(ps.examPeriodEnd || '')}"></label>
                    </div>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <label class="cp-sub-text">Ders dönemi başı <input type="date" id="cp-ac-from" class="cp-input" value="${esc(ps.academicFrom || '')}"></label>
                        <label class="cp-sub-text">Ders dönemi sonu <input type="date" id="cp-ac-to" class="cp-input" value="${esc(ps.academicTo || '')}"></label>
                    </div>
                    <label class="cp-sub-text" style="display:block; margin-top:0.5rem;"><input type="checkbox" id="cp-ep-suspend" ${ps.suspendWeeklyInExamPeriod ? 'checked' : ''}> Sınav döneminde rutin dersleri dolu sayma</label>
                    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:0.5rem; flex-wrap:wrap;">
                        ${unlimitedCount > 0 ? `<button type="button" class="btn-secondary" onclick="assignWeeklyValidityBulk()">⚠️ Süresiz ${unlimitedCount} bloğa ders dönemi tarihini ata</button>` : '<span class="cp-sub-text">Süresiz blok yok ✓</span>'}
                        <button type="button" class="btn-primary" onclick="saveExamPeriodSettings()">Kaydet</button>
                    </div>
                </div>
                <div class="cp-card">
                    <h3>📋 Önceki Dönemden Kopyala</h3>
                    <p class="cp-sub-text">Daha önce yüklenen bir dönemin haftalık programını yeni tarih aralığına kopyalayın; PDF'i yeniden yüklemek gerekmez.</p>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <select id="cp-cl-src" class="cp-input">
                            ${validityGroups.length ? validityGroups.map(g => `<option value="${esc(g.key)}">${esc(g.label)} — ${g.count} blok</option>`).join('') : '<option value="">Kopyalanacak dönem yok</option>'}
                        </select>
                    </div>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <label class="cp-sub-text">Yeni başlangıç <input type="date" id="cp-cl-from" class="cp-input"></label>
                        <label class="cp-sub-text">Yeni bitiş <input type="date" id="cp-cl-to" class="cp-input"></label>
                        <input type="text" id="cp-cl-term" class="cp-input" placeholder="Dönem adı (ör. 2027 Bahar)">
                    </div>
                    <div style="display:flex; justify-content:flex-end; margin-top:0.5rem;">
                        <button type="button" class="btn-primary" onclick="cloneWeeklyTermFromForm()" ${validityGroups.length ? '' : 'disabled'}>Kopyala</button>
                    </div>
                </div>
            </div>
            </details>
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

    const TAKVIM_SEKMELERI = ['timeline', 'weekly', 'heatmap'];
    window.switchClassroomPlannerTab = function (tabName) {
        const tab = tabName || 'bul', takvim = TAKVIM_SEKMELERI.includes(tab);
        _cpState.activeTab = tab;
        if (takvim) _cpState.sonTakvim = tab;
        document.querySelectorAll('#cp-subtabs .tab-btn, #cp-takvim-sekmeleri .tab-btn').forEach(b => b.classList.remove('active'));
        ['btn-cp-tab-' + (tab === 'ai-solver' ? 'ai' : tab), takvim ? 'btn-cp-grup-takvim' : ''].forEach(id => {
            const b = id && document.getElementById(id);
            if (b) b.classList.add('active');
        });
        const alt = document.getElementById('cp-takvim-sekmeleri');
        if (alt) alt.classList.toggle('hidden', !takvim);
        ['bul', ...TAKVIM_SEKMELERI, 'ai-solver', 'rooms', 'blocks'].forEach(t => {
            const pane = document.getElementById('cp-tab-' + t);
            if (pane) pane.classList.toggle('hidden', t !== tab);
        });
        renderClassroomPlanner();
    };
    window.openPlannerTakvim = function () { switchClassroomPlannerTab(_cpState.sonTakvim || 'timeline'); };

    window.setWeeklyRoom = function (id) { _cpState.weeklyRoomId = id; renderClassroomPlanner(); };
    window.setWeeklyDate = function (d) { if (d) _cpState.weeklyDate = d; renderClassroomPlanner(); };
    window.shiftWeeklyPlan = function (delta) {
        const base = _cpState.weeklyDate || _cpState.selectedDate || getDefaultPlannerDate();
        _cpState.weeklyDate = addDaysISO(getWeekStartISO(base), delta);
        renderClassroomPlanner();
    };

    /**
     * Ders programı eklenince haftalık planı otomatik aç: bloğun geçerli olduğu haftaya ve dersliğe git.
     * opts: { roomNames: [...], validFrom, validTo }
     */
    window.focusWeeklyPlan = function (opts = {}) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        if (!db) return;
        ensureClassroomPlannerData(db);
        const today = todayLocalISO();
        let target = today;
        if (opts.validFrom && today < opts.validFrom) target = opts.validFrom;
        else if (opts.validTo && today > opts.validTo) target = opts.validFrom || opts.validTo;
        _cpState.weeklyDate = target;
        const first = (opts.roomNames || []).map(n => matchClassroom(n, db.classrooms)).find(Boolean);
        if (first) _cpState.weeklyRoomId = first.id;
        switchClassroomPlannerTab('weekly', document.getElementById('btn-cp-tab-weekly'));
    };

    window._cpHeatRange = function (s, e) {
        if (s) _cpState.aiStartDate = s;
        if (e) _cpState.aiEndDate = e;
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
        const gapOpts = { allowMultiRoom: true, avoidSameYearConflict: true };
        const counter = buildProctorCounter(db);
        if (counter) gapOpts.countAvailableProctors = counter;
        const recs = recommendExamsForGap(db, gap, candidates, gapOpts);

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

    // Müsait gözetmen sayısı (kısıtlar + o saatte başka sınavda görevli olmayanlar). Staff/isAvailable yoksa null döner.
    function buildProctorCounter(db) {
        const staff = Array.isArray(db.staff) ? db.staff : null;
        if (!staff || staff.length === 0 || typeof isAvailable !== 'function') return null;
        return function (dateStr, startMin, endMin) {
            const busy = new Set();
            (db.exams || []).forEach(ex => {
                if (!ex || ex.date !== dateStr) return;
                const s = parseTimeToMins(ex.time);
                if (isNaN(s)) return;
                const e = s + (parseInt(ex.duration, 10) || DEFAULT_EXAM_MINUTES);
                if (!(startMin < e && endMin > s)) return;
                const ids = Array.isArray(ex.proctorIds) ? ex.proctorIds : (ex.proctorId ? [ex.proctorId] : []);
                ids.forEach(id => busy.add(String(id)));
            });
            let n = 0;
            staff.forEach(st => {
                if (busy.has(String(st.id))) return;
                try {
                    if (isAvailable(st.name, dateStr, minsToTime(startMin), endMin - startMin)) n++;
                } catch (e) { /* kısıt okunamadıysa sayma */ }
            });
            return n;
        };
    }

    function collectSolverInputs() {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        if (!db) return null;
        const startDate = document.getElementById('cp-ai-start')?.value || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = document.getElementById('cp-ai-end')?.value || addDaysISO(startDate, 6);
        const targets = [..._cpState.customQueue];
        const counter = buildProctorCounter(db);
        const opts = {
            startDate,
            endDate,
            allowMultiRoom: !!document.getElementById('cp-opt-multi')?.checked,
            avoidSameYearConflict: !!document.getElementById('cp-opt-year')?.checked,
            includeWeekends: !!document.getElementById('cp-opt-weekends')?.checked
        };
        if (counter) opts.countAvailableProctors = counter;
        return { db, targets, opts };
    }

    window.runClassroomAiSolver = function () {
        const inp = collectSolverInputs();
        if (!inp) return;
        if (inp.targets.length === 0) {
            if (typeof showToast === 'function') showToast('Yerleştirilecek sınav bulunamadı.', 'info');
            return;
        }
        _cpState.scenarios = null;
        _cpState.lastAiPlan = autoPlaceExamsIntoGaps(inp.db, inp.targets, inp.opts);
        renderClassroomPlanner();
    };

    window.runClassroomScenarios = function () {
        const inp = collectSolverInputs();
        if (!inp) return;
        if (inp.targets.length === 0) {
            if (typeof showToast === 'function') showToast('Yerleştirilecek sınav bulunamadı.', 'info');
            return;
        }
        _cpState.lastAiPlan = null;
        _cpState.scenarios = generateScenarios(inp.db, inp.targets, inp.opts);
        renderClassroomPlanner();
    };

    window.selectClassroomScenario = function (idx) {
        const sc = (_cpState.scenarios || [])[idx];
        if (!sc) return;
        _cpState.lastAiPlan = sc.result;
        renderClassroomPlanner();
    };

    window.clearAiPlanPreview = function () {
        _cpState.lastAiPlan = null;
        _cpState.scenarios = null;
        renderClassroomPlanner();
    };

    window.undoClassroomAiPlan = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const last = _cpState.lastApplied;
        if (!db || !last) return;
        last.updated.forEach(u => {
            if (typeof updateExam === 'function') updateExam(u.id, u.prev, true);
        });
        if (last.created.length) {
            const del = new Set(last.created.map(String));
            db.exams = (db.exams || []).filter(e => !del.has(String(e.id)));
        }
        if (typeof recalculateAllScores === 'function') recalculateAllScores();
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'AI Derslik Planlama', 'Son AI derslik planı geri alındı.');
        if (typeof showToast === 'function') showToast('↩️ AI planı geri alındı.', 'success');
        _cpState.lastApplied = null;
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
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
        const undoInfo = { updated: [], created: [] };

        plan.placements.forEach(p => {
            const existing = (db.exams || []).find(e => String(e.id) === String(p.exam.id));
            if (existing && typeof updateExam === 'function') {
                undoInfo.updated.push({ id: existing.id, prev: { date: existing.date, time: existing.time, location: existing.location } });
                updateExam(existing.id, { date: p.date, time: p.time, location: p.locationStr }, true);
                updatedCount++;
            } else if (typeof addExam === 'function') {
                const made = addExam({
                    ...p.exam,
                    id: undefined,
                    date: p.date,
                    time: p.time,
                    location: p.locationStr,
                    allowUnassigned: !assignProctor,
                    isDraft: db.isDraftMode
                }, true, true);
                if (made && made.id != null) undoInfo.created.push(made.id);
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
        _cpState.lastApplied = undoInfo;
        _cpState.lastAiPlan = null;
        _cpState.scenarios = null;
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
        const features = (document.getElementById('cp-room-features')?.value || '')
            .split(/[,;]/).map(s => s.trim()).filter(Boolean);

        db.classrooms.push({
            features,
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

    window.editPlannerRoomFeatures = function (roomId) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const r = (db.classrooms || []).find(x => x.id === roomId);
        if (!r) return;
        const next = prompt(`${r.name} özellikleri (virgülle: lab, projeksiyon, erişilebilir):`, (r.features || []).join(', '));
        if (next === null) return;
        r.features = next.split(/[,;]/).map(s => s.trim()).filter(Boolean);
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.applyBulkCapacityInput = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        const text = document.getElementById('cp-bulk-cap')?.value || '';
        const res = applyBulkCapacities(db.classrooms, text);
        if (res.applied.length && typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') {
            showToast(res.applied.length
                ? `✅ ${res.applied.length} derslik kapasitesi güncellendi${res.notFound.length ? ` · eşleşmeyen: ${res.notFound.join(', ')}` : ''}`
                : 'Hiçbir satır uygulanamadı. Biçim: Ad=Kapasite', res.applied.length ? 'success' : 'error');
        }
        renderClassroomPlanner();
    };

    window.setSeatingRatio = function (val) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        const v = Number(val);
        db.classroomPlannerSettings.seatingRatio = v > 0 && v <= 1 ? v : 1;
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        renderClassroomPlanner();
    };

    window.deletePlannerRoom = function (roomId) {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const oda = (db.classrooms || []).find(r => r.id === roomId);
        if (!oda || !confirm(`"${oda.name}" listeden silinsin mi?\n\nKullanılmayan yerleri silmek yerine "Aktif" işaretini kaldırmanız yeterlidir.`)) return;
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
        if (typeof showToast === 'function') showToast(`✅ ${found.length} yeni derslik eklendi. Önerilere katılması için "Derslikler ve Kapasite" sekmesinden kapasitelerini girin.`, 'success');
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

        const validFrom = document.getElementById('cp-wk-from')?.value || db.classroomPlannerSettings.academicFrom || undefined;
        const validTo = document.getElementById('cp-wk-to')?.value || db.classroomPlannerSettings.academicTo || undefined;
        if (validFrom && validTo && validTo < validFrom) {
            if (typeof showToast === 'function') showToast('Geçerlilik bitişi başlangıçtan önce olamaz.', 'error');
            return;
        }
        const tur = (document.getElementById('cp-wk-tur')?.value || '').trim();
        if (!tur) {
            if (typeof showToast === 'function') showToast('Türü seçin ya da yazın: lisans dersi, lisansüstü dersi, seminer…', 'error');
            return;
        }
        db.weeklyRoomBlocks.push({
            tur,
            id: uniqueId('wk'),
            roomName,
            dayOfWeek,
            startTime,
            endTime,
            title,
            validFrom,
            validTo
        });
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        window.focusWeeklyPlan({ roomNames: [roomName], validFrom, validTo });
    };

    window.saveExamPeriodSettings = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        ensureClassroomPlannerData(db);
        const g = (id) => document.getElementById(id)?.value || '';
        const s = db.classroomPlannerSettings;
        s.examPeriodStart = g('cp-ep-from') || undefined;
        s.examPeriodEnd = g('cp-ep-to') || undefined;
        s.academicFrom = g('cp-ac-from') || undefined;
        s.academicTo = g('cp-ac-to') || undefined;
        s.suspendWeeklyInExamPeriod = !!document.getElementById('cp-ep-suspend')?.checked;
        if (s.examPeriodStart && s.examPeriodEnd && s.examPeriodEnd < s.examPeriodStart) {
            if (typeof showToast === 'function') showToast('Sınav dönemi bitişi başlangıçtan önce olamaz.', 'error');
            return;
        }
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') showToast('✅ Dönem ayarları kaydedildi.', 'success');
        renderClassroomPlanner();
    };

    window.assignWeeklyValidityBulk = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const s = db.classroomPlannerSettings || {};
        const from = document.getElementById('cp-ac-from')?.value || s.academicFrom;
        const to = document.getElementById('cp-ac-to')?.value || s.academicTo;
        if (!from || !to || to < from) {
            if (typeof showToast === 'function') showToast('Önce geçerli bir ders dönemi başı/sonu girin.', 'error');
            return;
        }
        const n = setWeeklyValidityBulk(db, from, to);
        s.academicFrom = from; s.academicTo = to;
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') showToast(`✅ ${n} süresiz bloğa ${from} – ${to} geçerliliği atandı.`, 'success');
        renderClassroomPlanner();
    };

    window.cloneWeeklyTermFromForm = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const src = (document.getElementById('cp-cl-src')?.value || '').split('|');
        const res = cloneWeeklyBlocks(db, {
            fromValidFrom: src[0] || undefined, fromValidTo: src[1] || undefined,
            newFrom: document.getElementById('cp-cl-from')?.value,
            newTo: document.getElementById('cp-cl-to')?.value,
            term: (document.getElementById('cp-cl-term')?.value || '').trim() || undefined
        });
        if (res.error) { if (typeof showToast === 'function') showToast(res.error, 'error'); return; }
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Haftalık Program Kopyalama', `${res.added} blok yeni döneme kopyalandı (${res.skipped} tekrar atlandı).`);
        if (typeof showToast === 'function') showToast(`✅ ${res.added} blok kopyalandı${res.skipped ? ` (${res.skipped} zaten vardı)` : ''}.`, 'success');
        renderClassroomPlanner();
    };

    // ---- Haftalık plan: filtre, arama, tıkla-ekle, sürükle-bırak, dışa aktarma
    /** Türü boş ders kayıtlarına, onaydan sonra, ders koduna göre tür yazar */
    window.turleriTopluAta = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const l = turOnerileri(db);
        if (!l.length) return;
        const lu = l.filter(x => x.tur === 'Lisansüstü dersi');
        const ornek = l.slice(0, 8).map(x => `• ${x.ad} → ${x.tur}`).join('\n');
        if (!confirm(`${l.length} kayda tür atanacak: ${l.length - lu.length} lisans, ${lu.length} lisansüstü.\n\n${ornek}${l.length > 8 ? '\n…' : ''}\n\nDevam edilsin mi?`)) return;
        if (typeof saveAutoSnapshot === 'function') saveAutoSnapshot(db, 'Toplu Tür Atama Öncesi');
        l.forEach(x => { x.kayit.tur = x.tur; });
        window._hasLocalEdits = true;
        db.lastUpdated = new Date().toISOString();
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Derslik Takvimi', `${l.length} ders kaydına ders koduna göre tür atandı.`);
        if (typeof showToast === 'function') showToast(`✅ ${l.length} kayda tür atandı.`, 'success');
        renderClassroomPlanner();
    };

    window.setWeeklyFilter = function (text, year, tur) {
        if (tur !== undefined && tur !== null) _cpState.weeklyFilterTur = String(tur);
        if (text !== undefined && text !== null) _cpState.weeklyFilterText = String(text);
        if (year !== undefined && year !== null) _cpState.weeklyFilterYear = String(year);
        renderClassroomPlanner();
    };

    function roomBlocksAt(db, roomId, dateStr, ignore) {
        const { byRoomId } = getBusyBlocksForDate(db, dateStr);
        return (byRoomId.get(roomId) || []).filter(b => !(ignore && b.kind === ignore.kind && String(b.id) === String(ignore.id)));
    }
    function snapMin(y, dayStart, px) { return Math.round((dayStart + y / px) / 5) * 5; }

    window.weeklyColClick = function (ev, dateStr, roomId, dayStart, px) {
        if (ev.target !== ev.currentTarget && !ev.target.dataset.col) return;   // blok üstüne tıklama sayılmaz
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const room = (db.classrooms || []).find(r => r.id === roomId);
        const rect = ev.currentTarget.getBoundingClientRect();
        const startMin = Math.floor(snapMin(ev.clientY - rect.top, dayStart, px) / 15) * 15;
        window.DerslikYardim.takvimEkle({ tarih: dateStr, saat: minsToTime(startMin), odaId: room ? room.id : null });
    };

    window.weeklyJump = function (roomId, dateStr) { _cpState.weeklyRoomId = roomId; _cpState.weeklyDate = dateStr; renderClassroomPlanner(); };
    window.weeklyDragStart = function (ev, kind, id, px) {
        ev.dataTransfer.setData('text/plain', JSON.stringify({ kind, id, grab: (ev.offsetY || 0) / (px || 1) }));
        ev.dataTransfer.effectAllowed = 'move';
    };
    window.weeklyDragOver = function (ev) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; };

    window.weeklyColDrop = function (ev, dateStr, roomId, dayStart, px) {
        ev.preventDefault();
        let data;
        try { data = JSON.parse(ev.dataTransfer.getData('text/plain')); } catch (e) { return; }
        if (!data || !data.kind) return;
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const rect = ev.currentTarget.getBoundingClientRect();
        const newStart = Math.max(0, snapMin(ev.clientY - rect.top - (data.grab || 0) * px, dayStart, px));

        let dur, apply, label;
        if (data.kind === 'exam') {
            const ex = (db.exams || []).find(e => String(e.id) === String(data.id));
            if (!ex) return;
            dur = parseInt(ex.duration, 10) || DEFAULT_EXAM_MINUTES; label = ex.name;
            apply = () => { if (typeof updateExam === 'function') updateExam(ex.id, { date: dateStr, time: minsToTime(newStart) }); else { ex.date = dateStr; ex.time = minsToTime(newStart); } };
        } else if (data.kind === 'external') {
            const b = (db.externalRoomBlocks || []).find(x => String(x.id) === String(data.id));
            if (!b) return;
            dur = parseInt(b.duration, 10) || DEFAULT_EXAM_MINUTES; label = b.title;
            apply = () => { b.date = dateStr; b.time = minsToTime(newStart); };
        } else if (data.kind === 'weekly') {
            const w = (db.weeklyRoomBlocks || []).find(x => String(x.id) === String(data.id));
            if (!w) return;
            dur = parseTimeToMins(w.endTime) - parseTimeToMins(w.startTime); label = w.title;
            if (!confirm(`"${w.title}" haftalık bir ders: taşırsanız TÜM haftalar ${['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'][isoDayOfWeek(dateStr)]} ${minsToTime(newStart)} olur. Devam?`)) return;
            apply = () => { w.dayOfWeek = isoDayOfWeek(dateStr); w.startTime = minsToTime(newStart); w.endTime = minsToTime(newStart + dur); };
        } else return;

        const clash = roomBlocksAt(db, roomId, dateStr, data).filter(b => newStart < b.endMin && newStart + dur > b.startMin);
        if (clash.length && !confirm(`⚠️ "${label}" taşınınca ${clash.length} blokla çakışıyor (${clash[0].title}). Yine de taşınsın mı?`)) return;
        apply();
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof logAction === 'function') logAction('admin', 'Haftalık Plan', `${label} → ${dateStr} ${minsToTime(newStart)} taşındı.`);
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
        renderClassroomPlanner();
    };

    function downloadRows(rows, baseName) {
        if (window.XLSX && window.XLSX.utils && typeof window.XLSX.writeFile === 'function') {
            const ws = window.XLSX.utils.aoa_to_sheet(rows);
            const wb = window.XLSX.utils.book_new();
            window.XLSX.utils.book_append_sheet(wb, ws, 'Plan');
            window.XLSX.writeFile(wb, baseName + '.xlsx');
            return;
        }
        const csv = '﻿' + rows.map(r => r.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = baseName + '.csv';
        a.click();
    }

    window.exportWeeklyExcel = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const anchor = _cpState.weeklyDate || _cpState.selectedDate || getDefaultPlannerDate();
        const wk = filterWeekOccupancy(getWeekOccupancy(db, anchor),
            { text: _cpState.weeklyFilterText, year: _cpState.weeklyFilterYear, tur: _cpState.weeklyFilterTur });
        const dn = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
        const rows = [['Derslik', 'Bina', 'Gün', 'Tarih', 'Başlangıç', 'Bitiş', 'Tür', 'Başlık', 'Hoca', 'Çakışma']];
        wk.rooms.forEach(r => r.days.forEach((d, i) => d && d.blocks.forEach(b => rows.push([
            r.room.name, r.room.building || '', dn[i], d.date, minsToTime(b.startMin), minsToTime(b.endMin),
            b.tur ? b.tur : b.kind === 'weekly' ? 'Rutin Ders' : (b.kind === 'external' ? 'Dış Doluluk' : 'Sınav'), b.title, b.lecturer || '', b.conflict ? 'EVET' : ''
        ]))));
        downloadRows(rows, `haftalik_plan_${wk.weekStart}`);
    };

    window.printWeekly = function () {
        const el = document.getElementById('cp-tab-weekly');
        if (!el) return;
        const w = window.open('', '_blank');
        if (!w) { if (typeof showToast === 'function') showToast('Açılır pencere engellendi.', 'error'); return; }
        w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Haftalık Derslik Planı</title>
            <style>body{font-family:Segoe UI,Arial,sans-serif;margin:16px;} button,input,select,.cp-toolbar,.no-print{display:none!important;} .cp-sub-text{color:#555;font-size:12px;}</style></head>
            <body><h2>Haftalık Derslik Planı</h2>${el.innerHTML}<script>window.onload=function(){window.print();}<\/script></body></html>`);
        w.document.close();
    };

    window.exportHeatmapExcel = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        const startDate = _cpState.aiStartDate || _cpState.selectedDate || getDefaultPlannerDate();
        const endDate = _cpState.aiEndDate || addDaysISO(startDate, 13);
        const hm = getOccupancyHeatmap(db, startDate, endDate, { building: _cpState.buildingFilter });
        const rows = [['Derslik', ...hm.dates, 'Ort.']];
        hm.rows.forEach(r => rows.push([r.room.name, ...r.cells.map(c => c.pct), r.avgPct]));
        rows.push(['Gün ortalaması', ...hm.dayTotals.map(d => d.avgPct), '']);
        downloadRows(rows, `doluluk_isi_haritasi_${startDate}`);
    };

    window.saveBuildingDistances = function () {
        const db = typeof DB !== 'undefined' ? DB : window.DB;
        db.buildingDistances = parseBuildingDistances(document.getElementById('cp-bld-dist')?.value || '');
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof showToast === 'function') showToast(`✅ ${Object.keys(db.buildingDistances).length / 2} bina çifti kaydedildi.`, 'success');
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
        ISLETME_DERSLIKLERI,
        DEFAULT_SETTINGS,
        STANDARD_EXAM_TIMES,
        normalizeRoomKey,
        compactRoomKey,
        parseTimeToMins,
        minsToTime,
        addDaysISO,
        isGenericLocation,
        parseLocationTokens,
        ensureClassroomPlannerData,
        matchClassroom,
        discoverClassroomsFromExams,
        isoDayOfWeek,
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
        getUnplacedOrConflictingExams,
        DEFAULT_EXAM_MINUTES,
        SCENARIO_PRESETS,
        generateScenarios,
        getOccupancyHeatmap,
        getWeekOccupancy,
        getWeekStartISO,
        markOverlaps,
        filterWeekOccupancy,
        mergeWeekRooms,
        findFreeRooms,
        cloneWeeklyBlocks,
        countUnlimitedWeekly,
        setWeeklyValidityBulk,
        parseBuildingDistances,
        findTravelConflicts,
        getPreviousRoomsForCourse,
        estimateEnrollment,
        applyBulkCapacities,
        getUnmatchedRoomTokens,
        computeStudentLoad,
        estimateProctorNeed,
        resolveRoomCapacity,
        roomHasFeatures,
        todayLocalISO,
        turGrubu,
        turSecenekleri,
        turOnerileri
    };
});
