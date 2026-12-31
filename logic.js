// Tarihler veride YYYY-AA-GG olarak saklanır (sıralama, karşılaştırma ve bildirimler buna dayanır);
// ekranda, e-postalarda ve bildirimlerde her yerde GG.AA.YYYY gösterilir.
function formatTarih(d) {
    if (d === null || d === undefined || d === '') return '';
    // Tek günlük kısıtlar yılsız AA-GG olarak saklanır: GG.AA göster
    const md = String(d).trim().match(/^(\d{1,2})-(\d{1,2})$/);
    if (md) return `${md[2].padStart(2, '0')}.${md[1].padStart(2, '0')}`;
    const m = String(d).match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}:\d{2}))?/);
    if (!m) return String(d);
    const out = `${m[3].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[1]}`;
    return m[4] ? `${out} ${m[4]}` : out;
}
// Yıl olmadan kısa gösterim: GG.AA
function formatTarihKisa(d) {
    const t = formatTarih(d);
    return /^\d{2}\.\d{2}\.\d{4}/.test(t) ? t.slice(0, 5) : t;
}
window.formatTarih = formatTarih;
window.formatTarihKisa = formatTarihKisa;

function getSafeDate(dateStr, timeStr) {
    if (!dateStr) return new Date();
    if (!timeStr) return new Date(dateStr + 'T09:00:00');
    let t = String(timeStr).split('-')[0].trim();
    if (t.length === 4) t = '0' + t;
    if (t.length === 5) t = t + ':00';
    const d = new Date(dateStr + 'T' + t);
    return isNaN(d.getTime()) ? new Date() : d;
}

function getSystemUrl() {
    if (typeof DB !== 'undefined') {
        if (DB.emailSettings && DB.emailSettings.systemUrl && DB.emailSettings.systemUrl.trim()) {
            return DB.emailSettings.systemUrl.trim();
        }
        if (DB.systemSettings && DB.systemSettings.systemUrl && DB.systemSettings.systemUrl.trim()) {
            return DB.systemSettings.systemUrl.trim();
        }
    }
    if (typeof window !== 'undefined' && window.location && window.location.href) {
        return window.location.href.split('#')[0].split('?')[0];
    }
    return 'https://gtu.edu.tr';
}
if (typeof window !== 'undefined') {
    window.getSystemUrl = getSystemUrl;
}

// Şifreler artık backend'de tutuluyor. Frontend'de şifre YOKTUR.
const DB_KEY = 'gozetmenlik_db_v25';

/**
 * Bu cihazın sahibi olan gözetmen. Telefon bildirimleri (sınav hatırlatmaları, süre onayı,
 * duyurular, Web Push kaydı) yalnızca buna göre gönderilir.
 * localStorage.myStaffId ise o an GÖRÜNTÜLENEN profildir: yönetici başka profillere bakarken
 * değişir; eskiden bildirimler de ona göre çalıştığı için yöneticinin telefonuna baktığı
 * herkesin sınav hatırlatmaları gidiyordu.
 * Cihaz sahibi yalnızca kişi kendi adına giriş yapınca (kişisel şifre, Google, kendi adını seçme) belirlenir.
 */
function getDeviceStaffId() {
    const own = localStorage.getItem('myDeviceStaffId');
    if (own) return own;
    // Eski cihazlar için: yönetici oturumu değilse görüntülenen profil kişinin kendisidir
    const isAdmin = sessionStorage.getItem('isAdmin') === 'true';
    return isAdmin ? null : localStorage.getItem('myStaffId');
}
function setDeviceStaffId(staffId) {
    if (staffId) localStorage.setItem('myDeviceStaffId', String(staffId));
}
if (typeof window !== 'undefined') {
    window.getDeviceStaffId = getDeviceStaffId;
    window.setDeviceStaffId = setDeviceStaffId;
}

// Backend API Adresi
// const API_BASE_URL = "http://localhost:8082";
const API_BASE_URL = "https://gtugztmnlk-default-rtdb.europe-west1.firebasedatabase.app"; // Firebase Realtime Database

const KATSAYILAR = {
    HAFTA_ICI_MESAI: 1.0,
    HAFTA_ICI_AKSAM: 1.5,
    HAFTA_SONU_GUNDUZ: 2.0,
    HAFTA_SONU_AKSAM: 2.5
};

const BONUSLAR = {
    ERKEN_KUS: 0.2,        // 09:00 öncesi dakika başına ek
    DINAMIK_IHTIYAC: 0.5   // Marketplace'te 48 saatten az kalan görevler
};

/**
 * CUMA KATSAYISI (7 Aralık 2026 ve sonrasındaki sınavlar; geçmiş puanlar değişmez)
 * Resmî tatil olmayan Cuma günü:
 *   - 13:30'a kadar: normal hafta içi
 *   - 13:30–20:00: 30 dakikalık 13 dilim; 1.25'ten başlar, eşit adımlarla (0.0625) 19:30–20:00 diliminde 2.00 olur
 *   - 20:00 sonrası: 2.00 (normal hafta içi akşam katsayısı daha yüksekse o)
 * Erken saat ve acil görev ekleri aynen eklenir.
 */
const CUMA_KATSAYI = {
    BASLANGIC_TARIHI: '2026-12-07',
    BANT: { bas: 13 * 60 + 30, bit: 20 * 60, ilk: 1.25, son: 2.0 },
    DILIM_DK: 30
};

/** Bu tarih Cuma katsayısı alır mı? (resmî tatil Cuma hafta sonu katsayısı alır) */
function cumaKatsayisiGecerliMi(date) {
    if (!(date instanceof Date) || isNaN(date.getTime()) || date.getDay() !== 5) return false;
    const gun = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (gun < CUMA_KATSAYI.BASLANGIC_TARIHI) return false;
    return !(typeof haftaSonuVeyaTatil === 'function' && haftaSonuVeyaTatil(date));
}

/** Cuma günü verilen dakikadaki (gece yarısından itibaren) taban katsayı; Cuma kuralı dışındaysa null */
function cumaDilimKatsayisi(dakika) {
    const b = CUMA_KATSAYI.BANT;
    if (dakika < b.bas) return null;
    if (dakika >= b.bit) return b.son;
    const n = Math.round((b.bit - b.bas) / CUMA_KATSAYI.DILIM_DK);     // dilim sayısı (13)
    const i = Math.floor((dakika - b.bas) / CUMA_KATSAYI.DILIM_DK);     // kaçıncı dilim (0..12)
    return b.ilk + (b.son - b.ilk) * (n > 1 ? i / (n - 1) : 0);
}

/**
 * ISO ve Türkçe (DD.MM.YYYY HH:mm:ss) formatındaki tarihleri güvenle zaman damgasına (ms) çevirir.
 */
function parseFlexibleTimestamp(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.getTime();
    const str = String(val).trim();
    const parts = str.split(/[\s,T]+/);
    const dateParts = parts[0].split(/[./-]/);
    if (dateParts.length === 3) {
        const day = parseInt(dateParts[0], 10);
        const month = parseInt(dateParts[1], 10) - 1;
        const year = parseInt(dateParts[2], 10);
        let hour = 0, min = 0, sec = 0;
        if (parts[1]) {
            const timeParts = parts[1].split(':');
            hour = parseInt(timeParts[0], 10) || 0;
            min = parseInt(timeParts[1], 10) || 0;
            sec = parseInt(timeParts[2], 10) || 0;
        }
        const parsed = new Date(year, month, day, hour, min, sec);
        if (!isNaN(parsed.getTime())) return parsed.getTime();
    }
    return 0;
}
if (typeof window !== 'undefined') {
    window.parseFlexibleTimestamp = parseFlexibleTimestamp;
}

function isFutureOrToday(dateStr) {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const d = new Date(dateStr);
    d.setHours(0, 0, 0, 0);
    return d >= today;
}

// 20.06.2026 tarihinden itibaren sınav dışı görevler ayrı kategoride (nonExamScore) sayılır.
const NON_EXAM_SPLIT_DATE = new Date('2026-06-20T00:00:00');

function shouldCountAsNonExam(exam) {
    if (!exam.isNonExam) return false;
    if (!exam.date) return false;
    const parts = exam.date.split('-');
    const examDate = new Date(parts[0], parts[1] - 1, parts[2]);
    return examDate >= NON_EXAM_SPLIT_DATE;
}

/**
 * ARŞİVLENMİŞ SINAVLAR (DB.sinavArsivi)
 * Bilgisayara indirilip sistemden kaldırılan geçmiş sınavların yalnızca puan hesabına yeten özeti.
 * Listelerde görünmez; puan ve istatistik hesapları DB.exams yerine puanSinavlari() kullanır.
 * Aynı sınav DB.exams'ta da varsa (geri alma, yedek) özet sayılmaz: puan iki kez yazılmaz.
 */
const _arsivAcik = new WeakMap();
function arsivOzeti(ex) {
    const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
    const o = { id: ex.id, n: ex.name || '', d: ex.date, t: ex.time, s: parseFloat(ex.duration) || 60, y: ex.type || '', u: ex.score, k: ex.katsayi, p: pids };
    if (ex.actualDuration && String(ex.actualDuration) !== String(ex.duration)) o.g = ex.actualDuration;
    if (ex.isNonExam) o.x = 1;
    const sureler = {};
    Object.keys(ex).forEach(a => {
        const m = /^gozetmenSuresi_(.+)$/.exec(a);
        if (m && ex[a] && parseInt(ex[a].sure, 10) > 0) sureler[m[1]] = ex[a].saat ? [ex[a].sure, ex[a].saat] : [ex[a].sure];
    });
    // Kimlikler harfli önekle: Firebase sayı anahtarlı nesneleri diziye çevirebiliyor
    if (Object.keys(sureler).length) o.z = Object.fromEntries(Object.entries(sureler).map(([p, v]) => ['p' + p, v]));
    return o;
}
function arsivOzetiniAc(o) {
    const p = Array.isArray(o.p) ? o.p : [];
    const ex = { id: o.id, name: o.n || 'Arşivlenmiş görev', date: o.d, time: o.t, duration: o.s, type: o.y || '', score: o.u, katsayi: o.k,
        proctorIds: p, proctorId: p.length ? p[0] : null, isNonExam: !!o.x, isDraft: false, durationConfirmed: true, arsivli: true };
    if (o.g) ex.actualDuration = o.g;
    Object.entries(o.z || {}).forEach(([a, v]) => { ex['gozetmenSuresi_' + a.slice(1)] = v[1] ? { sure: v[0], saat: v[1] } : { sure: v[0] }; });
    return ex;
}
function puanSinavlari(db) {
    const d = db || DB;
    const canli = (d && d.exams) || [];
    const ozet = d && d.sinavArsivi;
    if (!Array.isArray(ozet) || !ozet.length) return canli;
    let acik = _arsivAcik.get(ozet);
    if (!acik || acik.length !== ozet.length) { acik = ozet.filter(Boolean).map(arsivOzetiniAc); _arsivAcik.set(ozet, acik); }
    const varOlan = new Set(canli.filter(Boolean).map(e => String(e.id)));
    return acik.filter(e => !varOlan.has(String(e.id))).concat(canli);
}
if (typeof window !== 'undefined') Object.assign(window, { arsivOzeti, puanSinavlari });

const GLOBAL_LIMITS = {
    MIN_TASKS: 0,
    MAX_TASKS: 6
};

// === LİSANS VE LİSANSÜSTÜ DERS KATALOĞU (127 DERS) ===
const DEFAULT_COURSE_CATALOG = [
    // 1. Sınıf (1. ve 2. Yarıyıl)
    { code: "MATH 101", name: "Calculus I", lang: "İngilizce", term: "Güz/Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MAT 101", name: "Matematik I", lang: "İngilizce", term: "Güz/Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MATH 102", name: "Calculus II", lang: "İngilizce", term: "Güz/Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MAT 102", name: "Matematik II", lang: "İngilizce", term: "Güz/Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MAT 103", name: "Lineer Cebir", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 1, credit: 3, akts: 7, lecturer: "" },
    { code: "MAT 105", name: "Sonlu Matematik", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MAT 106", name: "Analitik Geometri", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 3, akts: 5, lecturer: "Dr. Öğr. Üyesi Fatma KARAOĞLU CEYHAN" },
    { code: "MAT 110", name: "Matematik", lang: "Türkçe", term: "Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "" },
    { code: "MATH 111", name: "Analysis I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "Prof. Dr. Serkan SÜTLÜ" },
    { code: "MAT 111", name: "Analiz I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "Prof. Dr. Serkan SÜTLÜ" },
    { code: "MATH 112", name: "Analysis II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "Prof. Dr. Serkan SÜTLÜ" },
    { code: "MAT 112", name: "Analiz II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 5, akts: 7, lecturer: "Prof. Dr. Serkan SÜTLÜ" },
    { code: "MATH 113", name: "Linear Algebra I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MAT 113", name: "Lineer Cebir I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MATH 114", name: "Linear Algebra II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MAT 114", name: "Lineer Cebir II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MATH 115", name: "Discrete Mathematics", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 3, akts: 6, lecturer: "Prof. Dr. Sibel ÖZKAN" },
    { code: "MAT 115", name: "Ayrık Matematik", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 3, akts: 6, lecturer: "Prof. Dr. Sibel ÖZKAN" },
    { code: "MATH 116", name: "Linear Algebra", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 3, akts: 5, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MAT 116", name: "Lineer Cebir", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 3, akts: 5, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MAT 118", name: "Olasılık ve İstatistik", lang: "Türkçe", term: "Bahar", type: "Zorunlu", year: 1, credit: 3, akts: 6, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MAT 119", name: "Matematik I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 2, akts: 2, lecturer: "" },
    { code: "MAT 120", name: "Matematik II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 2, akts: 2, lecturer: "" },
    { code: "INF 100", name: "Introduction to Computer Systems", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 3, akts: 4, lecturer: "Dr. Öğr. Üyesi Hadi ALIZADEH" },
    { code: "INF 100-2", name: "Introduction to Computer Systems", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 3, akts: 4, lecturer: "Dr. Öğr. Üyesi Hadi ALIZADEH" },
    { code: "TUR 101", name: "Turkish I", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 1, credit: 2, akts: 2, lecturer: "Öğr.Gör. Benan DURUKAN" },
    { code: "TUR 102", name: "Turkish II", lang: "Türkçe", term: "Bahar", type: "Zorunlu", year: 1, credit: 2, akts: 2, lecturer: "Öğr.Gör. Benan DURUKAN" },
    { code: "PHYS 113", name: "Physics for Natural Sciences I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Öğr. Gör. Dr. Fatih KINDAZ" },
    { code: "PHYS 114", name: "Physics for Natural Sciences II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 1, credit: 4, akts: 6, lecturer: "Doç. Dr. Eda GOLDENBERG" },
    { code: "FS 103", name: "Career Planning", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 1, credit: 1, akts: 2, lecturer: "" },

    // 2. Sınıf (3. ve 4. Yarıyıl)
    { code: "MAT 201", name: "Matematik III", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 4, akts: 6, lecturer: "" },
    { code: "MAT 202", name: "Matematik IV", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "" },
    { code: "MATH 203", name: "Differential Equations I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 203", name: "Diferansiyel Denklemler I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MATH 204", name: "Differential Equations II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 204", name: "Diferansiyel Denklemler II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MATH 206", name: "Topology", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MAT 206", name: "Topoloji", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MATH 209", name: "Algebra I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Gülşen ULUCAK" },
    { code: "MAT 209", name: "Cebir I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Gülşen ULUCAK" },
    { code: "MATH 210", name: "Algebra II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Ayten KOÇ" },
    { code: "MAT 210", name: "Cebir II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 6, lecturer: "Doç. Dr. Ayten KOÇ" },
    { code: "MATH 211", name: "Analysis III", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 4, akts: 7, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MAT 211", name: "Analiz III", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 4, akts: 7, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MATH 212", name: "Analysis IV", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 4, akts: 7, lecturer: "Dr. Öğr. Üyesi Samire YAZAR" },
    { code: "MAT 212", name: "Analiz IV", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 4, akts: 7, lecturer: "Dr. Öğr. Üyesi Samire YAZAR" },
    { code: "MAT 214", name: "Sayısal Analiz", lang: "Türkçe", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 5, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MAT 215", name: "Diferansiyel Denklemler", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 2, credit: 3, akts: 5, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 216", name: "İstatistik", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 3, akts: 5, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MAT 217", name: "Lineer Cebir ve Diferansiyel Denklemler", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 5, akts: 8, lecturer: "" },
    { code: "MAT 219", name: "Olasılık ve İstatistik", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 2, akts: 4, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "ENG 111", name: "English for Business Life", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 2, akts: 2, lecturer: "Öğr. Gör. Zeynep Karadeniz Cısdık" },
    { code: "ENG 111-2", name: "English for Business Life", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 2, akts: 2, lecturer: "Öğr. Gör. Zeynep Karadeniz Cısdık" },
    { code: "ENG 112", name: "English for Business Life II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 2, akts: 2, lecturer: "Öğr. Gör. Zeynep Karadeniz Cısdık" },
    { code: "GTU 110", name: "Bilimsel ve Teknolojik Etkinlik", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 2, credit: 1, akts: 1, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "GTU 101", name: "Müfredat Dışı Etkinlik Dersi", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: 2, credit: 1, akts: 1, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "HIS 101", name: "Principles of Atatürk and the History of Turkish Revolution I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 2, credit: 2, akts: 2, lecturer: "Öğr. Gör. Dr. Oğuzhan DURSUN" },
    { code: "HIS 102", name: "Principles of Atatürk and the History of Turkish Revolution II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 2, credit: 2, akts: 2, lecturer: "Öğr. Gör. Orkun Canbek" },

    // 3. Sınıf (5. ve 6. Yarıyıl)
    { code: "MATH 301", name: "Complex Analysis I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MAT 301", name: "Kompleks Analiz I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MATH 302", name: "Complex Analysis II", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 3, credit: 3, akts: 6, lecturer: "Doç. Dr. Feray HACIVELİOĞLU" },
    { code: "MAT 302", name: "Kompleks Analiz II", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 3, credit: 3, akts: 6, lecturer: "Doç. Dr. Feray HACIVELİOĞLU" },
    { code: "MATH 303", name: "Real Analysis I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MAT 303", name: "Reel Analiz I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MATH 304", name: "Real Analysis II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MAT 304", name: "Reel Analiz II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 3, credit: 3, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MATH 305", name: "Partial Differential Equations", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 6, lecturer: "Doç. Dr. Feray HACIVELİOĞLU" },
    { code: "MAT 305", name: "Kısmi Türevli Diferansiyel Denklemler", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 3, akts: 6, lecturer: "Doç. Dr. Feray HACIVELİOĞLU" },
    { code: "MATH 308", name: "Probability Theory", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 3, credit: 3, akts: 6, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MAT 308", name: "Olasılık Teorisi", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: 3, credit: 3, akts: 6, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MATH 310", name: "Numerical Analysis I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 4, akts: 6, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MAT 310", name: "Sayısal Analiz I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 3, credit: 4, akts: 6, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MATH 312", name: "Group Theory", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 3, credit: 3, akts: 6, lecturer: "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU" },
    { code: "MAT 312", name: "Grup Kuramı", lang: "Türkçe", term: "Güz", type: "Seçmeli", year: 3, credit: 3, akts: 6, lecturer: "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU" },
    { code: "MATH 314", name: "Integral Equations", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 3, credit: 3, akts: 5, lecturer: "Doç. Dr. Gülden GÜN POLAT" },
    { code: "MAT 314", name: "İntegral Denklemler", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 3, credit: 3, akts: 5, lecturer: "Doç. Dr. Gülden GÜN POLAT" },

    // 4. Sınıf (7. ve 8. Yarıyıl)
    { code: "MATH 401", name: "Mathematical Statistics", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MAT 401", name: "Matematiksel İstatistik", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MATH 406", name: "Functional Analysis", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 4, credit: 0, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MAT 406", name: "Fonksiyonel Analiz", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: 4, credit: 0, akts: 7, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MATH 407", name: "Differential Geometry", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Oğul ESEN" },
    { code: "MAT 407", name: "Diferansiyel Geometri", lang: "Türkçe", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Oğul ESEN" },
    { code: "MAT 408", name: "Varyasyonlar Hesabı", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 411", name: "Veri Analizine Giriş", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Doç. Dr. Selçuk TOPAL" },
    { code: "MATH 412", name: "Güncel Bilgi Teknolojileri", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Dr. Öğr. Üyesi Hadi ALIZADEH" },
    { code: "MATH 419", name: "Introduction to Coding Theory", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Sibel ÖZKAN" },
    { code: "MAT 419", name: "Kodlama Teorisine Giriş", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Sibel ÖZKAN" },
    { code: "MATH 432", name: "Mathematics of Financial Derivatives", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ" },
    { code: "MAT 432", name: "Finansal Türev Ürünlerin Matematiği", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ" },
    { code: "MAT 434", name: "Sınır Değer Problemleri", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Doç. Dr. Gülden GÜN POLAT" },
    { code: "MATH 435", name: "Applied Partial Differential Equations", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 435", name: "Uygulamalı Kısmi Türevli Denklemler", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 438", name: "Çizge Kuramı ve Kombinatorik", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Prof. Dr. Sibel ÖZKAN" },
    { code: "MAT 446", name: "Quasilineerizasyon Metodu", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MAT 447", name: "Tensör Analizi", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Prof. Dr. Oğul ESEN" },
    { code: "MAT 449", name: "Sayılar Kuramı", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 3, akts: 5, lecturer: "Doç. Dr. Gülşen ULUCAK" },
    { code: "MAT 450", name: "Rasyonel Mekanik", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 4, lecturer: "Prof. Dr. Oğul ESEN" },
    { code: "MATH 451", name: "Matrix Theory", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 2, akts: 5, lecturer: "Doç. Dr. Fatma KARAOĞLU CEYHAN" },
    { code: "MAT 451", name: "Matris Kuramı", lang: "İngilizce", term: "Güz", type: "Seçmeli", year: 4, credit: 2, akts: 5, lecturer: "Doç. Dr. Fatma KARAOĞLU CEYHAN" },
    { code: "MAT 452", name: "Matematik Tarihi", lang: "İngilizce", term: "Bahar", type: "Seçmeli", year: 4, credit: 3, akts: 6, lecturer: "Dr. Öğr. Üyesi Keremcan DOĞAN" },
    { code: "MAT 495", name: "Bitirme Ödevi", lang: "İngilizce", term: "Güz/Bahar", type: "Zorunlu", year: 4, credit: 4, akts: 10, lecturer: "" },

    // Lisansüstü Açılacak Dersler (2026-2027 Güz)
    { code: "MATH 667", name: "Algebraic Number Theory I", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Serkan SÜTLÜ" },
    { code: "MAT 542", name: "Reel Analiz", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)" },
    { code: "MATH 542", name: "Real Analysis", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)" },
    { code: "MATH 517", name: "Ring Theory", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Gülşen ULUCAK" },
    { code: "MATH 545", name: "Numerical Analysis", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Hülya ÖZTÜRK" },
    { code: "MAT 571", name: "Genel Topoloji", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MATH 571", name: "General Topology", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Ayşe SÖNMEZ" },
    { code: "MATH 515", name: "Algebra I", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Nursel EREY" },
    { code: "MATH 581", name: "Probability Theory and Mathematical Statistics", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Nuri ÇELİK" },
    { code: "MATH 685", name: "Geometric Mechanics", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Dr. Öğr. Üyesi Keremcan DOĞAN" },
    { code: "MATH 511", name: "Linear Algebra", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Mustafa AKKURT" },
    { code: "MATH 535", name: "Theory of Functions of Complex Variables I", lang: "İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Feray HACIVELİOĞLU" },
    { code: "MATH 560", name: "Projective Geometry", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Doç. Dr. Fatma KARAOĞLU CEYHAN" },
    { code: "MAT 676", name: "Hiperbolik Tipli Denklemler İçin Ters Problemler", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)" },
    { code: "FBE 501", name: "Bilimsel Araştırma Teknikleri ve Yayın Etiği", lang: "Türkçe/İngilizce", term: "Güz", type: "Zorunlu (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Dr. Öğr. Üyesi Samire YAZAR" },
    { code: "MATH 590", name: "Introduction to Hamiltonian Formulation of Differential Equations", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Oğul ESEN" },
    { code: "MATH 679", name: "Theory of Fractional Differential Equations", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },
    { code: "MATH 682", name: "Behavioral Properties of the Solutions of Nonlinear Parabolic Equations", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Emil NOVRUZ" },
    { code: "MATH 652", name: "Theory of Differential Equations II", lang: "İngilizce", term: "Güz", type: "Seçmeli (Lisansüstü)", year: "Lisansüstü", credit: 3, akts: 7.5, lecturer: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)" },

    // Servis ve Ortak Dersler
    { code: "CHEM 102", name: "General Chemistry II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: "Servis", credit: 3, akts: 4, lecturer: "" },
    { code: "CHEM 114", name: "General Chemistry Laboratory II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: "Servis", credit: 1, akts: 2, lecturer: "" },
    { code: "FİZ 121", name: "Fizik I", lang: "Türkçe", term: "Güz", type: "Zorunlu", year: "Servis", credit: 4, akts: 6, lecturer: "Öğr. Gör. Dr. Fatih KINDAZ" },
    { code: "PHYS 121", name: "Physics I", lang: "İngilizce", term: "Güz", type: "Zorunlu", year: "Servis", credit: 4, akts: 6, lecturer: "Öğr. Gör. Dr. Fatih KINDAZ" },
    { code: "FİZ 122", name: "Fizik II", lang: "Türkçe", term: "Bahar", type: "Zorunlu", year: "Servis", credit: 4, akts: 6, lecturer: "Doç. Dr. Eda GOLDENBERG" },
    { code: "PHYS 122", name: "Physics II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: "Servis", credit: 4, akts: 6, lecturer: "Doç. Dr. Eda GOLDENBERG" },
    { code: "PHYS 152", name: "Physics Laboratory II", lang: "İngilizce", term: "Bahar", type: "Zorunlu", year: "Servis", credit: 1, akts: 2, lecturer: "" }
];

function getCourseCatalog() {
    if (typeof DB !== 'undefined' && Array.isArray(DB.courseCatalog) && DB.courseCatalog.length > 0) {
        return DB.courseCatalog;
    }
    return DEFAULT_COURSE_CATALOG;
}

function findCourseInCatalog(query) {
    if (!query) return null;
    const clean = String(query).trim().toLowerCase();
    const catalog = getCourseCatalog();

    // 1. Tam eşleşme (kod, ad, kod - ad)
    let match = catalog.find(c => 
        c.code.toLowerCase() === clean || 
        c.name.toLowerCase() === clean || 
        `${c.code} - ${c.name}`.toLowerCase() === clean ||
        `${c.code} ${c.name}`.toLowerCase() === clean
    );
    if (match) return match;

    // 2. Boşluksuz kod eşleşmesi (örn: "mat101" -> "MAT 101")
    const cleanNoSpace = clean.replace(/[\s\-_]/g, '');
    match = catalog.find(c => c.code.toLowerCase().replace(/[\s\-_]/g, '') === cleanNoSpace);
    if (match) return match;

    // 3. Başlangıç eşleşmesi (örn: "MAT 101 Final" -> "MAT 101")
    match = catalog.find(c => clean.startsWith(c.code.toLowerCase()) || clean.startsWith(c.name.toLowerCase()));
    if (match) return match;

    // 4. Kapsama / alt dize eşleşmesi
    match = catalog.find(c => 
        clean.includes(c.code.toLowerCase()) || 
        c.name.toLowerCase().includes(clean)
    );
    return match || null;
}

let DB = {
    staff: [
        { id: 1, name: "Prof. Dr. Mustafa AKKURT", totalScore: 0, taskCount: 0, baseScore: 0, email: "m.akkurt@gtu.edu.tr" },
        { id: 2, name: "Prof. Dr. Nuri ÇELİK", totalScore: 0, taskCount: 0, baseScore: 0, email: "n.celik@gtu.edu.tr" },
        { id: 3, name: "Prof. Dr. Oğul ESEN", totalScore: 0, taskCount: 0, baseScore: 0, email: "o.esen@gtu.edu.tr" },
        { id: 4, name: "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)", totalScore: 0, taskCount: 0, baseScore: 0, email: "m.isgenderoglu@gtu.edu.tr" },
        { id: 5, name: "Prof. Dr. Emil NOVRUZ", totalScore: 0, taskCount: 0, baseScore: 0, email: "e.novruz@gtu.edu.tr" },
        { id: 6, name: "Prof. Dr. Sibel ÖZKAN", totalScore: 0, taskCount: 0, baseScore: 0, email: "s.ozkan@gtu.edu.tr" },
        { id: 7, name: "Prof. Dr. Serkan SÜTLÜ", totalScore: 0, taskCount: 0, baseScore: 0, email: "s.sutlu@gtu.edu.tr" },
        { id: 8, name: "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)", totalScore: 0, taskCount: 0, baseScore: 0, email: "c.yakar@gtu.edu.tr" },
        { id: 9, name: "Doç. Dr. Nursel EREY", totalScore: 0, taskCount: 0, baseScore: 0, email: "n.erey@gtu.edu.tr" },
        { id: 10, name: "Doç. Dr. Gülden GÜN POLAT", totalScore: 0, taskCount: 0, baseScore: 0, email: "g.gunpolat@gtu.edu.tr" },
        { id: 11, name: "Doç. Dr. Feray HACIVELİOĞLU", totalScore: 0, taskCount: 0, baseScore: 0, email: "f.hacivelioglu@gtu.edu.tr" },
        { id: 12, name: "Doç. Dr. Roghayeh HAFEZIEH", totalScore: 0, taskCount: 0, baseScore: 0, email: "r.hafezieh@gtu.edu.tr" },
        { id: 13, name: "Doç. Dr. Fatma KARAOĞLU CEYHAN", totalScore: 0, taskCount: 0, baseScore: 0, email: "f.karaoglu@gtu.edu.tr" },
        { id: 14, name: "Doç. Dr. Ayten KOÇ", totalScore: 0, taskCount: 0, baseScore: 0, email: "a.koc@gtu.edu.tr" },
        { id: 15, name: "Doç. Dr. Işıl ÖNER", totalScore: 0, taskCount: 0, baseScore: 0, email: "i.oner@gtu.edu.tr" },
        { id: 16, name: "Doç. Dr. Hülya ÖZTÜRK", totalScore: 0, taskCount: 0, baseScore: 0, email: "h.ozturk@gtu.edu.tr" },
        { id: 17, name: "Doç. Dr. Ayşe SÖNMEZ", totalScore: 0, taskCount: 0, baseScore: 0, email: "a.sonmez@gtu.edu.tr" },
        { id: 18, name: "Doç. Dr. Selçuk TOPAL", totalScore: 0, taskCount: 0, baseScore: 0, email: "s.topal@gtu.edu.tr" },
        { id: 19, name: "Doç. Dr. Gülşen ULUCAK", totalScore: 0, taskCount: 0, baseScore: 0, email: "g.ulucak@gtu.edu.tr" },
        { id: 20, name: "Dr. Öğr. Üyesi Hadi ALIZADEH", totalScore: 0, taskCount: 0, baseScore: 0, email: "h.alizadeh@gtu.edu.tr" },
        { id: 21, name: "Dr. Öğr. Üyesi Keremcan DOĞAN", totalScore: 0, taskCount: 0, baseScore: 0, email: "k.dogan@gtu.edu.tr" },
        { id: 22, name: "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU", totalScore: 0, taskCount: 0, baseScore: 0, email: "t.mahmutcepoglu@gtu.edu.tr" },
        { id: 23, name: "Dr. Öğr. Üyesi Samire YAZAR", totalScore: 0, taskCount: 0, baseScore: 0, email: "s.yazar@gtu.edu.tr" },
        { id: 24, name: "Arş. Gör. Murat Can AŞKAROĞULLARI", totalScore: 0, taskCount: 0, baseScore: 0, email: "m.askarogullari@gtu.edu.tr" },
        { id: 25, name: "Arş. Gör. Serkan AYRICA", totalScore: 1440, taskCount: 0, baseScore: 1440, email: "s.ayrica@gtu.edu.tr" },
        { id: 26, name: "Arş. Gör. Serdal ÇÖMLEKCİ", totalScore: 600, taskCount: 0, baseScore: 600, email: "s.colmekci@gtu.edu.tr" },
        { id: 27, name: "Arş. Gör. Ömer DEMİR", totalScore: 1440, taskCount: 0, baseScore: 1440, email: "o.demir@gtu.edu.tr" },
        { id: 28, name: "Arş. Gör. Saliha DEMİRBÜKEN", totalScore: 1200, taskCount: 0, baseScore: 1200, email: "s.demirbuken@gtu.edu.tr" },
        { id: 29, name: "Arş. Gör. Muhammed Ergen", totalScore: 1320, taskCount: 0, baseScore: 1320, email: "m.ergen@gtu.edu.tr" },
        { id: 30, name: "Arş. Gör. Aslıhan GÜR", totalScore: 1200, taskCount: 0, baseScore: 1200, email: "a.gur@gtu.edu.tr" },
        { id: 31, name: "Arş. Gör. Çağla ÖZATAR", totalScore: 1560, taskCount: 0, baseScore: 1560, email: "c.ozatar@gtu.edu.tr" },
        { id: 32, name: "Arş. Gör. Ezgi ÖZTEKİN", totalScore: 1200, taskCount: 0, baseScore: 1200, email: "e.oztekin@gtu.edu.tr" },
        { id: 33, name: "Arş. Gör. Aysel ŞAHİN", totalScore: 1440, taskCount: 0, baseScore: 1440, email: "a.sahin@gtu.edu.tr" },
        { id: 34, name: "Arş. Gör. Cansu ŞAHİN", totalScore: 600, taskCount: 0, baseScore: 600, email: "c.sahin@gtu.edu.tr" },
        { id: 35, name: "Arş. Gör. Oğuzhan SELÇUK", totalScore: 1200, taskCount: 0, baseScore: 1200, email: "o.selcuk@gtu.edu.tr" },
        { id: 36, name: "Arş. Gör. Yasin TURAN", totalScore: 1800, taskCount: 0, baseScore: 1800, email: "y.turan@gtu.edu.tr" },
        { id: 37, name: "Arş. Gör. Şeyma YAŞAR", totalScore: 1320, taskCount: 0, baseScore: 1320, email: "s.yasar@gtu.edu.tr" },
        { id: 38, name: "Dr. Begüm ATEŞLİ", totalScore: 0, taskCount: 0, baseScore: 0, email: "b.atesli@gtu.edu.tr" },
        { id: 39, name: "Dr. Sultan BOZKURT GÜNGÖR", totalScore: 0, taskCount: 0, baseScore: 0, email: "s.bozkurt@gtu.edu.tr" },
        { id: 40, name: "Dr. Yasemin BÜYÜKÇOLAK", totalScore: 0, taskCount: 0, baseScore: 0, email: "y.buyukcolak@gtu.edu.tr" },
        { id: 41, name: "Dr. Ayten GEZİCİ", totalScore: 0, taskCount: 0, baseScore: 0, email: "a.gezici@gtu.edu.tr" },
        { id: 42, name: "Dr. Büşra KARADENİZ ŞEN", totalScore: 0, taskCount: 0, baseScore: 0, email: "b.karadeniz@gtu.edu.tr" },
        { id: 43, name: "Dr. Fatih YETGİN", totalScore: 0, taskCount: 0, baseScore: 0, email: "f.yetgin@gtu.edu.tr" }
    ],
    exams: [],
    constraints: {},
    requests: [],
    auditLogs: [],
    notifications: {}, // Personel bazlı bildirimler
    examTypes: ['Vize', 'Final', 'Bütünleme', 'Ek Sınav', 'Mazeret', 'Tercih Günü', 'Diğer'],
    announcements: [],
    isDraftMode: false,
    classrooms: null,
    externalRoomBlocks: [],
    weeklyRoomBlocks: [],
    classroomPlannerSettings: {
        dayStart: '08:30',
        dayEnd: '21:30',
        bufferMinutes: 15,
        minGapMinutes: 45
    },
    courseCatalog: DEFAULT_COURSE_CATALOG,
    courseLecturers: {
        // Lisans 1. Sınıf
        "Introduction to Computing": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "INF 100": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "INF 100-2": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "INF 100 - Introduction to Computer Systems": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "INF 100-2 - Introduction to Computer Systems": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "Introduction to Computer Systems": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "Bilgisayar Sistemlerine Giriş": "Dr. Öğr. Üyesi Hadi ALIZADEH",

        "Analysis I": "Prof. Dr. Serkan SÜTLÜ",
        "Analiz I": "Prof. Dr. Serkan SÜTLÜ",
        "MAT 111": "Prof. Dr. Serkan SÜTLÜ",
        "MAT 111 - Analiz I": "Prof. Dr. Serkan SÜTLÜ",
        "MATH 111": "Prof. Dr. Serkan SÜTLÜ",
        "MATH 111 - Analysis I": "Prof. Dr. Serkan SÜTLÜ",

        "Analysis II": "Prof. Dr. Serkan SÜTLÜ",
        "Analiz II": "Prof. Dr. Serkan SÜTLÜ",
        "MAT 112": "Prof. Dr. Serkan SÜTLÜ",
        "MAT 112 - Analiz II": "Prof. Dr. Serkan SÜTLÜ",
        "MATH 112": "Prof. Dr. Serkan SÜTLÜ",
        "MATH 112 - Analysis II": "Prof. Dr. Serkan SÜTLÜ",

        "Linear Algebra I": "Prof. Dr. Mustafa AKKURT",
        "Lineer Cebir I": "Prof. Dr. Mustafa AKKURT",
        "MAT 113": "Prof. Dr. Mustafa AKKURT",
        "MAT 113 - Lineer Cebir I": "Prof. Dr. Mustafa AKKURT",
        "MATH 113": "Prof. Dr. Mustafa AKKURT",
        "MATH 113 - Linear Algebra I": "Prof. Dr. Mustafa AKKURT",

        "Linear Algebra II": "Prof. Dr. Mustafa AKKURT",
        "Lineer Cebir II": "Prof. Dr. Mustafa AKKURT",
        "MAT 114": "Prof. Dr. Mustafa AKKURT",
        "MAT 114 - Lineer Cebir II": "Prof. Dr. Mustafa AKKURT",
        "MATH 114": "Prof. Dr. Mustafa AKKURT",
        "MATH 114 - Linear Algebra II": "Prof. Dr. Mustafa AKKURT",

        "Discrete Mathematics": "Prof. Dr. Sibel ÖZKAN",
        "Ayrık Matematik": "Prof. Dr. Sibel ÖZKAN",
        "MAT 115": "Prof. Dr. Sibel ÖZKAN",
        "MAT 115 - Ayrık Matematik": "Prof. Dr. Sibel ÖZKAN",
        "MATH 115": "Prof. Dr. Sibel ÖZKAN",
        "MATH 115 - Discrete Mathematics": "Prof. Dr. Sibel ÖZKAN",

        "Linear Algebra": "Prof. Dr. Mustafa AKKURT",
        "Lineer Cebir": "Prof. Dr. Mustafa AKKURT",
        "MAT 116": "Prof. Dr. Mustafa AKKURT",
        "MAT 116 - Lineer Cebir": "Prof. Dr. Mustafa AKKURT",
        "MATH 116": "Prof. Dr. Mustafa AKKURT",
        "MATH 116 - Linear Algebra": "Prof. Dr. Mustafa AKKURT",

        "Analytical Geometry": "Dr. Öğr. Üyesi Fatma KARAOĞLU CEYHAN",
        "Analitik Geometri": "Dr. Öğr. Üyesi Fatma KARAOĞLU CEYHAN",
        "MAT 106": "Dr. Öğr. Üyesi Fatma KARAOĞLU CEYHAN",
        "MAT 106 - Analitik Geometri": "Dr. Öğr. Üyesi Fatma KARAOĞLU CEYHAN",

        "Turkish I": "Öğr.Gör. Benan DURUKAN",
        "Türk Dili I": "Öğr.Gör. Benan DURUKAN",
        "TUR 101": "Öğr.Gör. Benan DURUKAN",
        "TUR 101 - Turkish I": "Öğr.Gör. Benan DURUKAN",
        "Turkish II": "Öğr.Gör. Benan DURUKAN",
        "Türk Dili II": "Öğr.Gör. Benan DURUKAN",
        "TUR 102": "Öğr.Gör. Benan DURUKAN",
        "TUR 102 - Turkish II": "Öğr.Gör. Benan DURUKAN",

        "Physics for Natural Sciences I": "Öğr. Gör. Dr. Fatih KINDAZ",
        "PHYS 113": "Öğr. Gör. Dr. Fatih KINDAZ",
        "PHYS 113 - Physics for Natural Sciences I": "Öğr. Gör. Dr. Fatih KINDAZ",
        "Physics I": "Öğr. Gör. Dr. Fatih KINDAZ",
        "Fizik I": "Öğr. Gör. Dr. Fatih KINDAZ",
        "FİZ 121": "Öğr. Gör. Dr. Fatih KINDAZ",
        "FİZ 121 - Fizik I": "Öğr. Gör. Dr. Fatih KINDAZ",
        "PHYS 121": "Öğr. Gör. Dr. Fatih KINDAZ",
        "PHYS 121 - Physics I": "Öğr. Gör. Dr. Fatih KINDAZ",

        "Physics for Natural Sciences II": "Doç. Dr. Eda GOLDENBERG",
        "PHYS 114": "Doç. Dr. Eda GOLDENBERG",
        "PHYS 114 - Physics for Natural Sciences II": "Doç. Dr. Eda GOLDENBERG",
        "Physics II": "Doç. Dr. Eda GOLDENBERG",
        "Fizik II": "Doç. Dr. Eda GOLDENBERG",
        "FİZ 122": "Doç. Dr. Eda GOLDENBERG",
        "FİZ 122 - Fizik II": "Doç. Dr. Eda GOLDENBERG",
        "PHYS 122": "Doç. Dr. Eda GOLDENBERG",
        "PHYS 122 - Physics II": "Doç. Dr. Eda GOLDENBERG",

        "Career Planning": "",
        "Kariyer Planlama": "",
        "FS 103": "",
        "FS 103 - Career Planning": "",

        // Lisans 2. Sınıf
        "Analysis III": "Doç. Dr. Ayşe SÖNMEZ",
        "Analiz III": "Doç. Dr. Ayşe SÖNMEZ",
        "MAT 211": "Doç. Dr. Ayşe SÖNMEZ",
        "MAT 211 - Analiz III": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 211": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 211 - Analysis III": "Doç. Dr. Ayşe SÖNMEZ",

        "Analysis IV": "Dr. Öğr. Üyesi Samire YAZAR",
        "Analiz IV": "Dr. Öğr. Üyesi Samire YAZAR",
        "MAT 212": "Dr. Öğr. Üyesi Samire YAZAR",
        "MAT 212 - Analiz IV": "Dr. Öğr. Üyesi Samire YAZAR",
        "MATH 212": "Dr. Öğr. Üyesi Samire YAZAR",
        "MATH 212 - Analysis IV": "Dr. Öğr. Üyesi Samire YAZAR",

        "Algebra I": "Doç. Dr. Gülşen ULUCAK",
        "Cebir I": "Doç. Dr. Gülşen ULUCAK",
        "MAT 209": "Doç. Dr. Gülşen ULUCAK",
        "MAT 209 - Cebir I": "Doç. Dr. Gülşen ULUCAK",
        "MATH 209": "Doç. Dr. Gülşen ULUCAK",
        "MATH 209 - Algebra I": "Doç. Dr. Gülşen ULUCAK",

        "Algebra II": "Doç. Dr. Ayten KOÇ",
        "Cebir II": "Doç. Dr. Ayten KOÇ",
        "MAT 210": "Doç. Dr. Ayten KOÇ",
        "MAT 210 - Cebir II": "Doç. Dr. Ayten KOÇ",
        "MATH 210": "Doç. Dr. Ayten KOÇ",
        "MATH 210 - Algebra II": "Doç. Dr. Ayten KOÇ",

        "Differential Equations I": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Diferansiyel Denklemler I": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 203": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 203 - Diferansiyel Denklemler I": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 203": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 203 - Differential Equations I": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Differential Equations II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Diferansiyel Denklemler II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 204": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 204 - Diferansiyel Denklemler II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 204": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 204 - Differential Equations II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Differential Equations": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Diferansiyel Denklemler": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 215": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 215 - Diferansiyel Denklemler": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Topology": "Doç. Dr. Ayşe SÖNMEZ",
        "Topoloji": "Doç. Dr. Ayşe SÖNMEZ",
        "MAT 206": "Doç. Dr. Ayşe SÖNMEZ",
        "MAT 206 - Topoloji": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 206": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 206 - Topology": "Doç. Dr. Ayşe SÖNMEZ",

        "English for Business Life": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "İş Hayatı İçin İngilizce": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "ENG 111": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "ENG 111-2": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "ENG 111 - English for Business Life": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "ENG 111-2 - English for Business Life": "Öğr. Gör. Zeynep Karadeniz Cısdık",
        "ENG 112": "Öğr. Gör. Zeynep Karadeniz Cısdık",

        "GTU 110": "Prof. Dr. Nuri ÇELİK",
        "GTU 110 - Bilimsel ve Teknolojik Etkinlik": "Prof. Dr. Nuri ÇELİK",
        "Bilimsel ve Teknolojik Etkinlik": "Prof. Dr. Nuri ÇELİK",

        "GTU 101": "Prof. Dr. Nuri ÇELİK",
        "GTU 101 - Müfredat Dışı Etkinlik Dersi": "Prof. Dr. Nuri ÇELİK",
        "Müfredat Dışı Etkinlik Dersi": "Prof. Dr. Nuri ÇELİK",

        "HIS 101": "Öğr. Gör. Dr. Oğuzhan DURSUN",
        "HIS 101 - Principles of Atatürk and the History of Turkish Revolution I": "Öğr. Gör. Dr. Oğuzhan DURSUN",
        "Principles of Atatürk and the History of Turkish Revolution I": "Öğr. Gör. Dr. Oğuzhan DURSUN",
        "Atatürk İlkeleri ve İnkılap Tarihi I": "Öğr. Gör. Dr. Oğuzhan DURSUN",

        "HIS 102": "Öğr. Gör. Orkun Canbek",
        "HIS 102 - Principles of Atatürk and History of Turkish Revolution II": "Öğr. Gör. Orkun Canbek",
        "Principles of Atatürk and History of Turkish Revolution II": "Öğr. Gör. Orkun Canbek",
        "Atatürk İlkeleri ve İnkılap Tarihi II": "Öğr. Gör. Orkun Canbek",

        // Lisans 3. Sınıf
        "Numerical Analysis I": "Doç. Dr. Hülya ÖZTÜRK",
        "Sayısal Analiz I": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 310": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 310 - Sayısal Analiz I": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 310": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 310 - Numerical Analysis I": "Doç. Dr. Hülya ÖZTÜRK",

        "Real Analysis I": "Prof. Dr. Emil NOVRUZ",
        "Reel Analiz I": "Prof. Dr. Emil NOVRUZ",
        "MAT 303": "Prof. Dr. Emil NOVRUZ",
        "MAT 303 - Reel Analiz I": "Prof. Dr. Emil NOVRUZ",
        "MATH 303": "Prof. Dr. Emil NOVRUZ",
        "MATH 303 - Real Analysis I": "Prof. Dr. Emil NOVRUZ",

        "Real Analysis II": "Prof. Dr. Emil NOVRUZ",
        "Reel Analiz II": "Prof. Dr. Emil NOVRUZ",
        "MAT 304": "Prof. Dr. Emil NOVRUZ",
        "MAT 304 - Reel Analiz II": "Prof. Dr. Emil NOVRUZ",
        "MATH 304": "Prof. Dr. Emil NOVRUZ",
        "MATH 304 - Real Analysis II": "Prof. Dr. Emil NOVRUZ",

        "Integral Equations": "Doç. Dr. Gülden GÜN POLAT",
        "İntegral Denklemler": "Doç. Dr. Gülden GÜN POLAT",
        "MAT 314": "Doç. Dr. Gülden GÜN POLAT",
        "MAT 314 - İntegral Denklemler": "Doç. Dr. Gülden GÜN POLAT",
        "MATH 314": "Doç. Dr. Gülden GÜN POLAT",
        "MATH 314 - Integral Equations": "Doç. Dr. Gülden GÜN POLAT",

        "Group Theory": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",
        "Grup Kuramı": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",
        "MAT 312": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",
        "MAT 312 - Grup Kuramı": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",
        "MATH 312": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",
        "MATH 312 - Group Theory": "Dr. Öğr. Üyesi Tuğba MAHMUTÇEPOĞLU",

        "Complex Analysis I": "Doç. Dr. Hülya ÖZTÜRK",
        "Kompleks Analiz I": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 301": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 301 - Kompleks Analiz I": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 301": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 301 - Complex Analysis I": "Doç. Dr. Hülya ÖZTÜRK",

        "Complex Analysis II": "Doç. Dr. Feray HACIVELİOĞLU",
        "Kompleks Analiz II": "Doç. Dr. Feray HACIVELİOĞLU",
        "MAT 302": "Doç. Dr. Feray HACIVELİOĞLU",
        "MAT 302 - Kompleks Analiz II": "Doç. Dr. Feray HACIVELİOĞLU",
        "MATH 302": "Doç. Dr. Feray HACIVELİOĞLU",
        "MATH 302 - Complex Analysis II": "Doç. Dr. Feray HACIVELİOĞLU",

        "Partial Differential Equations": "Doç. Dr. Feray HACIVELİOĞLU",
        "Kısmi Türevli Diferansiyel Denklemler": "Doç. Dr. Feray HACIVELİOĞLU",
        "MAT 305": "Doç. Dr. Feray HACIVELİOĞLU",
        "MAT 305 - Kısmi Türevli Diferansiyel Denklemler": "Doç. Dr. Feray HACIVELİOĞLU",
        "MATH 305": "Doç. Dr. Feray HACIVELİOĞLU",
        "MATH 305 - Partial Differential Equations": "Doç. Dr. Feray HACIVELİOĞLU",

        // Lisans 4. Sınıf
        "Mathematical Statistics": "Prof. Dr. Nuri ÇELİK",
        "Matematiksel İstatistik": "Prof. Dr. Nuri ÇELİK",
        "MAT 401": "Prof. Dr. Nuri ÇELİK",
        "MAT 401 - Matematiksel İstatistik": "Prof. Dr. Nuri ÇELİK",
        "MATH 401": "Prof. Dr. Nuri ÇELİK",
        "MATH 401 - Mathematical Statistics": "Prof. Dr. Nuri ÇELİK",

        "Introduction to Coding Theory": "Prof. Dr. Sibel ÖZKAN",
        "Kodlama Teorisine Giriş": "Prof. Dr. Sibel ÖZKAN",
        "MAT 419": "Prof. Dr. Sibel ÖZKAN",
        "MAT 419 - Kodlama Teorisine Giriş": "Prof. Dr. Sibel ÖZKAN",
        "MATH 419": "Prof. Dr. Sibel ÖZKAN",
        "MATH 419 - Introduction to Coding Theory": "Prof. Dr. Sibel ÖZKAN",

        "Matrix Theory": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "Matris Kuramı": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MAT 451": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MAT 451 - Matris Kuramı": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MATH 451": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MATH 451 - Matrix Theory": "Doç. Dr. Fatma KARAOĞLU CEYHAN",

        "Mathematics of Financial Derivatives": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",
        "Finansal Türev Ürünlerin Matematiği": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",
        "MAT 432": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",
        "MAT 432 - Finansal Türev Ürünlerin Matematiği": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",
        "MATH 432": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",
        "MATH 432 - Mathematics of Financial Derivatives": "Araş. Gör. Dr. Pelin Ayşe GÖKGÖZ",

        "Functional Analysis": "Prof. Dr. Emil NOVRUZ",
        "Fonksiyonel Analiz": "Prof. Dr. Emil NOVRUZ",
        "MAT 406": "Prof. Dr. Emil NOVRUZ",
        "MAT 406 - Fonksiyonel Analiz": "Prof. Dr. Emil NOVRUZ",
        "MATH 406": "Prof. Dr. Emil NOVRUZ",
        "MATH 406 - Functional Analysis": "Prof. Dr. Emil NOVRUZ",

        "Applied Partial Differential Equations": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Uygulamalı Kısmi Türevli Denklemler": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Uygulamalı Kısmi Diferansiyel Denklemler": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 435": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 435 - Uygulamalı Kısmi Türevli Denklemler": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 435": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 435 - Applied Partial Differential Equations": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Differential Geometry": "Prof. Dr. Oğul ESEN",
        "Diferansiyel Geometri": "Prof. Dr. Oğul ESEN",
        "MAT 407": "Prof. Dr. Oğul ESEN",
        "MAT 407 - Diferansiyel Geometri": "Prof. Dr. Oğul ESEN",
        "MATH 407": "Prof. Dr. Oğul ESEN",
        "MATH 407 - Differential Geometry": "Prof. Dr. Oğul ESEN",

        "Varyasyonlar Hesabı": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 408": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 408 - Varyasyonlar Hesabı": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Introduction to Data Analysis": "Doç. Dr. Selçuk TOPAL",
        "Veri Analizine Giriş": "Doç. Dr. Selçuk TOPAL",
        "MAT 411": "Doç. Dr. Selçuk TOPAL",
        "MAT 411 - Veri Analizine Giriş": "Doç. Dr. Selçuk TOPAL",

        "Güncel Bilgi Teknolojileri": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "MATH 412": "Dr. Öğr. Üyesi Hadi ALIZADEH",
        "MATH 412 - Güncel Bilgi Teknolojileri": "Dr. Öğr. Üyesi Hadi ALIZADEH",

        "Boundary Value Problems": "Doç. Dr. Gülden GÜN POLAT",
        "Sınır Değer Problemleri": "Doç. Dr. Gülden GÜN POLAT",
        "MAT 434": "Doç. Dr. Gülden GÜN POLAT",
        "MAT 434 - Sınır Değer Problemleri": "Doç. Dr. Gülden GÜN POLAT",

        "Graph Theory and Combinatorics": "Prof. Dr. Sibel ÖZKAN",
        "Çizge Kuramı ve Kombinatorik": "Prof. Dr. Sibel ÖZKAN",
        "MAT 438": "Prof. Dr. Sibel ÖZKAN",
        "MAT 438 - Çizge Kuramı ve Kombinatorik": "Prof. Dr. Sibel ÖZKAN",

        "Quasilineerizasyon Metodu": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 446": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 446 - Quasilineerizasyon Metodu": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "Tensör Analizi": "Prof. Dr. Oğul ESEN",
        "MAT 447": "Prof. Dr. Oğul ESEN",
        "MAT 447 - Tensör Analizi": "Prof. Dr. Oğul ESEN",

        "Number Theory": "Doç. Dr. Gülşen ULUCAK",
        "Sayılar Kuramı": "Doç. Dr. Gülşen ULUCAK",
        "MAT 449": "Doç. Dr. Gülşen ULUCAK",
        "MAT 449 - Sayılar Kuramı": "Doç. Dr. Gülşen ULUCAK",

        "Rasyonel Mekanik": "Prof. Dr. Oğul ESEN",
        "MAT 450": "Prof. Dr. Oğul ESEN",
        "MAT 450 - Rasyonel Mekanik": "Prof. Dr. Oğul ESEN",

        "History of Mathematics": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "Matematik Tarihi": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "MAT 452": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "MAT 452 - Matematik Tarihi": "Dr. Öğr. Üyesi Keremcan DOĞAN",

        // Lisansüstü Açılacak Dersler (2026-2027 Güz)
        "MATH 667": "Prof. Dr. Serkan SÜTLÜ",
        "MATH 667 - Algebraic Number Theory I": "Prof. Dr. Serkan SÜTLÜ",
        "Algebraic Number Theory I": "Prof. Dr. Serkan SÜTLÜ",
        "Cebirsel Sayılar Teorisi I": "Prof. Dr. Serkan SÜTLÜ",

        "MAT 542": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "MATH 542": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "MAT 542 - Reel Analiz": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "MATH 542 - Real Analysis": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "Reel Analiz": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",

        "MATH 517": "Doç. Dr. Gülşen ULUCAK",
        "MAT 517": "Doç. Dr. Gülşen ULUCAK",
        "MATH 517 - Ring Theory": "Doç. Dr. Gülşen ULUCAK",
        "Ring Theory": "Doç. Dr. Gülşen ULUCAK",
        "Halka Teorisi": "Doç. Dr. Gülşen ULUCAK",

        "MATH 545": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 545": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 545 - Numerical Analysis": "Doç. Dr. Hülya ÖZTÜRK",

        "MAT 571": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 571": "Doç. Dr. Ayşe SÖNMEZ",
        "MAT 571 - Genel Topoloji": "Doç. Dr. Ayşe SÖNMEZ",
        "MATH 571 - General Topology": "Doç. Dr. Ayşe SÖNMEZ",
        "Genel Topoloji": "Doç. Dr. Ayşe SÖNMEZ",
        "General Topology": "Doç. Dr. Ayşe SÖNMEZ",

        "MATH 515": "Doç. Dr. Nursel EREY",
        "MAT 515": "Doç. Dr. Nursel EREY",
        "MATH 515 - Algebra I": "Doç. Dr. Nursel EREY",

        "MATH 581": "Prof. Dr. Nuri ÇELİK",
        "MAT 581": "Prof. Dr. Nuri ÇELİK",
        "MATH 581 - Probability Theory and Mathematical Statistics": "Prof. Dr. Nuri ÇELİK",
        "Probability Theory and Mathematical Statistics": "Prof. Dr. Nuri ÇELİK",
        "Olasılık Teorisi ve Matematiksel İstatistik": "Prof. Dr. Nuri ÇELİK",

        "MATH 685": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "MAT 685": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "MATH 685 - Geometric Mechanics": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "Geometric Mechanics": "Dr. Öğr. Üyesi Keremcan DOĞAN",
        "Geometrik Mekanik": "Dr. Öğr. Üyesi Keremcan DOĞAN",

        "MATH 511": "Prof. Dr. Mustafa AKKURT",
        "MAT 511": "Prof. Dr. Mustafa AKKURT",
        "MATH 511 - Linear Algebra": "Prof. Dr. Mustafa AKKURT",

        "MATH 535": "Doç. Dr. Feray HACIVELİOĞLU",
        "MAT 535": "Doç. Dr. Feray HACIVELİOĞLU",
        "MATH 535 - Theory of Functions of Complex Variables I": "Doç. Dr. Feray HACIVELİOĞLU",
        "Theory of Functions of Complex Variables I": "Doç. Dr. Feray HACIVELİOĞLU",
        "Kompleks Değişkenli Fonksiyonlar Teorisi I": "Doç. Dr. Feray HACIVELİOĞLU",

        "MATH 560": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MAT 560": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "MATH 560 - Projective Geometry": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "Projective Geometry": "Doç. Dr. Fatma KARAOĞLU CEYHAN",
        "Projektif Geometri": "Doç. Dr. Fatma KARAOĞLU CEYHAN",

        "MAT 676": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "MATH 676": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "MAT 676 - Hiperbolik Tipli Denklemler İçin Ters Problemler": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",
        "Hiperbolik Tipli Denklemler İçin Ters Problemler": "Prof. Dr. Mansur İSGENDEROĞLU (İSMAİLOV)",

        "FBE 501": "Dr. Öğr. Üyesi Samire YAZAR",
        "FBE 501 - Bilimsel Araştırma Teknikleri ve Yayın Etiği": "Dr. Öğr. Üyesi Samire YAZAR",
        "Bilimsel Araştırma Teknikleri ve Yayın Etiği": "Dr. Öğr. Üyesi Samire YAZAR",

        "MATH 590": "Prof. Dr. Oğul ESEN",
        "MAT 590": "Prof. Dr. Oğul ESEN",
        "MATH 590 - Introduction to Hamiltonian Formulation of Differential Equations": "Prof. Dr. Oğul ESEN",
        "Introduction to Hamiltonian Formulation of Differential Equations": "Prof. Dr. Oğul ESEN",
        "Diferansiyel Denklemlerin Hamilton Formülasyonuna Giriş": "Prof. Dr. Oğul ESEN",

        "MATH 679": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 679": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 679 - Theory of Fractional Differential Equations": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Theory of Fractional Differential Equations": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Kesirli Diferansiyel Denklemler Teorisi": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        "MATH 682": "Prof. Dr. Emil NOVRUZ",
        "MAT 682": "Prof. Dr. Emil NOVRUZ",
        "MATH 682 - Behavioral Properties of the Solutions of Nonlinear Parabolic Equations": "Prof. Dr. Emil NOVRUZ",
        "Behavioral Properties of the Solutions of Nonlinear Parabolic Equations": "Prof. Dr. Emil NOVRUZ",
        "Lineer Olmayan Parabolik Denklemlerin Çözümlerinin Davranış Özellikleri": "Prof. Dr. Emil NOVRUZ",

        "MATH 652": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MAT 652": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "MATH 652 - Theory of Differential Equations II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Theory of Differential Equations II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",
        "Diferansiyel Denklemler Teorisi II": "Prof. Dr. Coşkun YAKAR (Bölüm Başkanı)",

        // Diğer Servis Dersleri
        "Probability and Statistics": "Prof. Dr. Nuri ÇELİK",
        "Olasılık ve İstatistik": "Prof. Dr. Nuri ÇELİK",
        "MAT 118": "Prof. Dr. Nuri ÇELİK",
        "MAT 118 - Olasılık ve İstatistik": "Prof. Dr. Nuri ÇELİK",
        "MAT 219": "Prof. Dr. Nuri ÇELİK",
        "MAT 219 - Olasılık ve İstatistik": "Prof. Dr. Nuri ÇELİK",
        "İstatistik": "Prof. Dr. Nuri ÇELİK",
        "MAT 216": "Prof. Dr. Nuri ÇELİK",
        "MAT 216 - İstatistik": "Prof. Dr. Nuri ÇELİK",
        "Probability Theory": "Prof. Dr. Nuri ÇELİK",
        "Olasılık Teorisi": "Prof. Dr. Nuri ÇELİK",
        "MAT 308": "Prof. Dr. Nuri ÇELİK",
        "MAT 308 - Olasılık Teorisi": "Prof. Dr. Nuri ÇELİK",
        "Numerical Analysis": "Doç. Dr. Hülya ÖZTÜRK",
        "Sayısal Analiz": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 214": "Doç. Dr. Hülya ÖZTÜRK",
        "MAT 214 - Sayısal Analiz": "Doç. Dr. Hülya ÖZTÜRK",
        "Numerical Methods": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 214": "Doç. Dr. Hülya ÖZTÜRK",
        "MATH 214 - Numerical Methods": "Doç. Dr. Hülya ÖZTÜRK"
    },
    lecturers: [
        { name: "Mustafa AKKURT", title: "Prof. Dr." },
        { name: "Nuri ÇELİK", title: "Prof. Dr." },
        { name: "Oğul ESEN", title: "Prof. Dr." },
        { name: "Mansur İSGENDEROĞLU (İSMAİLOV)", title: "Prof. Dr." },
        { name: "Emil NOVRUZ", title: "Prof. Dr." },
        { name: "Sibel ÖZKAN", title: "Prof. Dr." },
        { name: "Serkan SÜTLÜ", title: "Prof. Dr." },
        { name: "Coşkun YAKAR (Bölüm Başkanı)", title: "Prof. Dr." },
        { name: "Nursel EREY", title: "Doç. Dr." },
        { name: "Gülden GÜN POLAT", title: "Doç. Dr." },
        { name: "Feray HACIVELİOĞLU", title: "Doç. Dr." },
        { name: "Roghayeh HAFEZIEH", title: "Doç. Dr." },
        { name: "Fatma KARAOĞLU CEYHAN", title: "Doç. Dr." },
        { name: "Ayten KOÇ", title: "Doç. Dr." },
        { name: "Işıl ÖNER", title: "Doç. Dr." },
        { name: "Hülya ÖZTÜRK", title: "Doç. Dr." },
        { name: "Ayşe SÖNMEZ", title: "Doç. Dr." },
        { name: "Selçuk TOPAL", title: "Doç. Dr." },
        { name: "Gülşen ULUCAK", title: "Doç. Dr." },
        { name: "Hadi ALIZADEH", title: "Dr. Öğr. Üyesi" },
        { name: "Keremcan DOĞAN", title: "Dr. Öğr. Üyesi" },
        { name: "Tuğba MAHMUTÇEPOĞLU", title: "Dr. Öğr. Üyesi" },
        { name: "Samire YAZAR", title: "Dr. Öğr. Üyesi" },
        { name: "Benan DURUKAN", title: "Öğr.Gör." },
        { name: "Fatih KINDAZ", title: "Öğr. Gör. Dr." },
        { name: "Zeynep Karadeniz Cısdık", title: "Öğr. Gör." },
        { name: "Orkun Canbek", title: "Öğr. Gör." },
        { name: "Oğuzhan DURSUN", title: "Öğr. Gör. Dr." },
        { name: "Pelin Ayşe GÖKGÖZ", title: "Araş. Gör. Dr." },
        { name: "Eda GOLDENBERG", title: "Doç. Dr." }
    ]
};

const _targetGlobal = (typeof window !== 'undefined') ? window : ((typeof global !== 'undefined') ? global : null);
if (_targetGlobal) {
    // window.DB her zaman güncel `DB` bağlamasını göstermeli.
    // (`DB = data` ile yeniden atamalarda düz `window.DB = DB` eski nesnede kalıyordu;
    //  simülatör, kısıtlar ve işlem günlüğü bu yüzden boş veriyle çalışıyordu.)
    Object.defineProperty(_targetGlobal, 'DB', {
        get: function () { return DB; },
        set: function (v) { DB = v; },
        configurable: true,
        enumerable: true
    });
    _targetGlobal.getCourseCatalog = getCourseCatalog;
    _targetGlobal.findCourseInCatalog = findCourseInCatalog;
    _targetGlobal.DEFAULT_COURSE_CATALOG = DEFAULT_COURSE_CATALOG;
    _targetGlobal.escapeHtml = function(str) {
        if (str == null) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };
}

/**
 * YEREL ANLIK GÖRÜNTÜ KASASI (SNAPSHOT VAULT - SON 30 YEDEK)
 * Site her açıldığında ve her işlemde tarayıcıda otomatik versiyon geçmişi tutar.
 */
const SNAPSHOT_VAULT_KEY = 'gozetmenlik_snapshot_vault_v1';
const MAX_SNAPSHOTS = 2; // Her yedek verinin tam kopyasıdır; 8 kopya tarayıcı deposunu (~5 MB) dolduruyordu

/**
 * Veritabanının tarayıcıdaki kopyasını yazar; depo doluysa HATA FIRLATMAZ.
 * Önce anlık görüntü kasasındaki en eski yedekler silinerek yer açılır. Yine sığmazsa eski kopya da
 * silinir: güncellenemeyen bir kopya sonradan "güncel veri" sanılıp sunucuya yazılabiliyordu
 * (22.12.2026: 16 Aralık'tan kalan bir kopya yeni sınav ve kısıtları geri almıştı).
 * DB'nin kendisi asla kırpılmaz; kırpılan alan bir sonraki kayıtta herkes için silinirdi.
 * @returns {boolean} kopya yazılabildi mi
 */
function yerelKopyaYaz(db) {
    let metin;
    try { metin = JSON.stringify(db); } catch (e) { return false; }
    const dene = () => {
        try { localStorage.setItem(DB_KEY, metin); return true; } catch (e) { return false; }
    };
    if (dene()) return true;
    try {
        let kasa = [];
        try { kasa = JSON.parse(localStorage.getItem(SNAPSHOT_VAULT_KEY) || '[]') || []; } catch (e) { kasa = []; }
        if (!Array.isArray(kasa)) kasa = [];
        while (kasa.length > 0) {
            kasa.pop(); // en eski yedek
            localStorage.removeItem(SNAPSHOT_VAULT_KEY);
            if (kasa.length) { try { localStorage.setItem(SNAPSHOT_VAULT_KEY, JSON.stringify(kasa)); } catch (e) { continue; } }
            if (dene()) return true;
        }
        localStorage.removeItem(SNAPSHOT_VAULT_KEY);
        if (dene()) return true;
        localStorage.removeItem(DB_KEY);
    } catch (e) {}
    console.warn('Tarayıcı deposu dolu: yerel kopya tutulamıyor (sunucu kaydı etkilenmez).');
    return false;
}
window.yerelKopyaYaz = yerelKopyaYaz;

function saveAutoSnapshot(dbData, sourceLabel = 'Otomatik Kayıt') {
    if (!dbData || !Array.isArray(dbData.staff) || !Array.isArray(dbData.exams)) return;
    try {
        let vault = [];
        const rawVault = localStorage.getItem(SNAPSHOT_VAULT_KEY);
        if (rawVault) {
            try { vault = JSON.parse(rawVault) || []; } catch(e) { vault = []; }
        }
        
        const now = new Date();
        const displayDate = now.toLocaleString('tr-TR');
        const snapshotEntry = {
            id: Date.now(),
            timestamp: now.toISOString(),
            displayDate: displayDate,
            source: sourceLabel,
            examCount: dbData.exams.length,
            staffCount: dbData.staff.length,
            requestCount: (dbData.requests || []).length,
            data: JSON.parse(JSON.stringify(dbData))
        };
        
        // Çok sık kayıt yapmayı önlemek için son kayıtla 1 dakikadan az ve aynıysa güncelle
        if (vault.length > 0) {
            const last = vault[0];
            const diffMs = Date.now() - last.id;
            if (diffMs < 60000 && last.examCount === snapshotEntry.examCount && last.staffCount === snapshotEntry.staffCount) {
                vault[0] = snapshotEntry;
            } else {
                vault.unshift(snapshotEntry);
            }
        } else {
            vault.unshift(snapshotEntry);
        }
        
        if (vault.length > MAX_SNAPSHOTS) {
            vault = vault.slice(0, MAX_SNAPSHOTS);
        }
        
        // Kotaya sığdırmak için kademeli kayıt (QuotaExceededError koruması - LRU/FIFO)
        while (vault.length > 0) {
            try {
                localStorage.setItem(SNAPSHOT_VAULT_KEY, JSON.stringify(vault));
                console.log(`🛡️ Anlık Görüntü Kasasına kaydedildi (${displayDate}) - Toplam Yedek: ${vault.length}`);
                break;
            } catch (quotaErr) {
                if (vault.length > 2) {
                    console.warn(`LocalStorage doldu, en eski anlık yedek siliniyor (${vault.length} -> ${vault.length - 1})...`);
                    vault.pop(); // En eski yedeği çıkarıp tekrar dene
                } else {
                    console.warn("LocalStorage tamamen dolu, snapshot kaydedilemedi.");
                    break;
                }
            }
        }
    } catch(err) {
        console.warn("Snapshot Vault kaydı sırasında hata:", err);
    }
}
window.saveAutoSnapshot = saveAutoSnapshot;

function getSavedSnapshots() {
    try {
        const raw = localStorage.getItem(SNAPSHOT_VAULT_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch(e) {
        return [];
    }
}
window.getSavedSnapshots = getSavedSnapshots;

function restoreFromSnapshot(snapshotId) {
    const vault = getSavedSnapshots();
    const target = vault.find(s => s.id === Number(snapshotId));
    if (!target || !target.data) {
        throw new Error("Yedek kaydı bulunamadı!");
    }
    if (window.SilmeKoruma) window.SilmeKoruma.hepsiDegisti();
    DB = JSON.parse(JSON.stringify(target.data));
    saveToLocalStorage();
    recalculateAllScores();
    return target;
}
window.restoreFromSnapshot = restoreFromSnapshot;

function deleteSnapshot(snapshotId) {
    let vault = getSavedSnapshots();
    vault = vault.filter(s => s.id !== Number(snapshotId));
    localStorage.setItem(SNAPSHOT_VAULT_KEY, JSON.stringify(vault));
    return vault;
}
window.deleteSnapshot = deleteSnapshot;

/**
 * Geri Al (Undo) ve Yedekleme Sistemi
 */
let UNDO_STACK = [];
const MAX_UNDO_STEPS = 10;

function takeSnapshot(actionName) {
    // DB.exams ve DB.staff'ın derin kopyasını al
    const snapshot = {
        actionName: actionName,
        timestamp: new Date().toISOString(),
        exams: JSON.parse(JSON.stringify(DB.exams || [])),
        staff: JSON.parse(JSON.stringify(DB.staff || []))
    };
    
    UNDO_STACK.push(snapshot);
    if (UNDO_STACK.length > MAX_UNDO_STEPS) {
        UNDO_STACK.shift(); // En eskisini sil
    }
    
    // UI Güncellemesini tetikle (app.js'de tanımlı olacak)
    if (typeof updateUndoUI === 'function') {
        updateUndoUI();
    }
}

function undoLastAction() {
    if (UNDO_STACK.length === 0) return false;
    
    const lastSnapshot = UNDO_STACK.pop();
    
    // Verileri geri yükle (geri alınan eklemeler bilerek silinmiş sayılır)
    if (typeof window !== 'undefined' && window.SilmeKoruma) {
        const donen = new Set(lastSnapshot.exams.map(e => String(e.id)));
        window.SilmeKoruma.sinavSilindi(DB.exams.filter(e => !donen.has(String(e.id))).map(e => e.id));
        const kisiler = new Set(lastSnapshot.staff.map(s => String(s.id)));
        DB.staff.filter(s => !kisiler.has(String(s.id))).forEach(s => window.SilmeKoruma.personelSilindi(s.id));
    }
    DB.exams = JSON.parse(JSON.stringify(lastSnapshot.exams));
    DB.staff = JSON.parse(JSON.stringify(lastSnapshot.staff));
    
    saveToLocalStorage();
    logAction('admin', 'İşlem Geri Alındı', `Geri alınan işlem: ${lastSnapshot.actionName}`);
    
    // UI Güncellemesi
    if (typeof updateUndoUI === 'function') {
        updateUndoUI();
    }
    return true;
}

/**
 * İşlem Günlüğü (Logging)
 */
/**
 * İşlemi yapanın GERÇEK rolü ve adı (kaydı yazan kodun verdiği kategoriye güvenilmez)
 * rol: 'admin' (yönetici) | 'gozetmen' | 'hoca' (ders sorumlusu) | 'sistem' (otomatik / oturumsuz)
 */
function detectAuditActor(category) {
    if (category === 'system') return { rol: 'sistem', kisi: 'Sistem' };
    try {
        const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
        const ls = typeof localStorage !== 'undefined' ? localStorage : null;
        if (ss && ss.getItem('isAdmin') === 'true') {
            // Yöneticinin adı: kendi hesabıyla giriş yaptığı cihazın sahibi (baktığı profil değil)
            const sahip = ls && ls.getItem('myDeviceStaffId');
            const y = sahip && (DB.staff || []).find(x => String(x.id) === String(sahip));
            return { rol: 'admin', kisi: y ? y.name : 'Yönetici' };
        }
        if (ss && ss.getItem('isLecturer') === 'true') return { rol: 'hoca', kisi: (ls && ls.getItem('myLecturerName')) || 'Ders Sorumlusu' };
        const sid = ls && ls.getItem('myStaffId');
        if (sid) {
            const s = (DB.staff || []).find(x => String(x.id) === String(sid));
            return { rol: 'gozetmen', kisi: s ? s.name : ('Gözetmen #' + sid) };
        }
    } catch (e) {}
    return { rol: 'sistem', kisi: 'Sistem' };
}
window.detectAuditActor = detectAuditActor;

function logAction(category, action, details = "") {
    const dbObj = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    if (!dbObj.auditLogs) dbObj.auditLogs = [];

    // Stringify details if it's an object for simple display
    const detailsStr = (typeof details === 'object') ? JSON.stringify(details) : String(details);
    const actor = detectAuditActor(category);

    const logEntry = {
        id: Date.now(),
        timestamp: new Date().toLocaleString('tr-TR'),
        category: category, // kaydı yazan kodun verdiği kategori (eski uyumluluk)
        rol: actor.rol,     // işlemi yapanın gerçek rolü: admin | gozetmen | hoca | sistem
        kisi: actor.kisi,   // işlemi yapanın adı
        action: action,     // 'Takas', 'Atama', 'Düzenleme'
        details: detailsStr
    };
    
    dbObj.auditLogs.unshift(logEntry); // En yeni en üstte
    if (dbObj.auditLogs.length > 500) { // Maksimum 500 kayıt: en eskiler düşer
        dbObj.auditLogs = dbObj.auditLogs.filter(Boolean).sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0)).slice(0, 500);
    }
    
    // Local storage'a kaydet (saveToLocalStorage içinden zaten çağrılıyor olabilir ama garantiye alalım)
    if (typeof localStorage !== 'undefined' && localStorage.setItem) {
        yerelKopyaYaz(dbObj);
    }
}
window.logAction = logAction;

/** Şifre değişikliğini işlem geçmişine yazar; şifrenin kendisi hiçbir zaman kayda girmez */
function sifreKaydiYaz(staff, sifirlandi) {
    logAction('user', 'Şifre Değişikliği', `${staff.name}: profil şifresi ${sifirlandi ? 'varsayılana döndürüldü' : 'değiştirildi'}.`);
}
window.sifreKaydiYaz = sifreKaydiYaz;
function getKatsayi(date, duration = 0, examId = null) {
    const isWeekend = haftaSonuVeyaTatil(date);   // resmî tatil de hafta sonu katsayısı alır
    
    // Multipliers
    const ktsDay = isWeekend ? KATSAYILAR.HAFTA_SONU_GUNDUZ : KATSAYILAR.HAFTA_ICI_MESAI;
    const ktsNight = isWeekend ? KATSAYILAR.HAFTA_SONU_AKSAM : KATSAYILAR.HAFTA_ICI_AKSAM;
    
    if (duration <= 0) {
        const hour = date.getHours();
        const minutes = date.getMinutes();
        const currentTime = hour + minutes / 60;
        if (cumaKatsayisiGecerliMi(date)) {
            const cumaK = cumaDilimKatsayisi(hour * 60 + minutes);
            if (cumaK !== null) return cumaK;
        }
        return (currentTime >= 8.5 && currentTime < 17.0) ? ktsDay : ktsNight;
    }

    // Weighted average multiplier
    const score = calculateScore(date, duration, examId);
    return parseFloat((score / duration).toFixed(3));
}

/**
 * Sınav süresini 17:00 sınırında parçalayarak katsayı ile ağırlıklı puan hesaplar.
 * 17:00 öncesi: hafta içi x1.0, hafta sonu x2.0
 * 17:00 ve sonrası: hafta içi x1.5, hafta sonu x2.5
 *
 * Örnek (hafta içi): Başlangıç 16:30, Süre 120dk
 *   16:30–17:00 → 30 dk × 1.0 = 30 puan
 *   17:00–18:30 → 90 dk × 1.5 = 135 puan
 *   Toplam: 165 puan
 */
function calculateScore(date, duration, examId = null) {
    // Hesap puanDokumu'nde: "Puanım nasıl hesaplandı?" dökümü ile puan her zaman aynı çıkar
    return puanDokumu(date, duration, examId).toplam;
}

/**
 * Puanın dakika dakika dökümü (calculateScore'un TEK hesap yeri).
 * @returns {{ toplam:number, haftaSonu:boolean, acilBonus:number,
 *             satirlar: Array<{bas:string, bit:string, dk:number, katsayi:number, aciklama:string, puan:number}> }}
 */
function puanDokumu(date, duration, examId = null) {
    duration = parseFloat(duration) || 60;
    const day = date.getDay();
    const tatil = resmiTatilMi(date);
    const isWeekend = haftaSonuVeyaTatil(date);   // resmî tatil de hafta sonu katsayısı alır

    const ktsDay = isWeekend ? KATSAYILAR.HAFTA_SONU_GUNDUZ : KATSAYILAR.HAFTA_ICI_MESAI;
    const ktsNight = isWeekend ? KATSAYILAR.HAFTA_SONU_AKSAM : KATSAYILAR.HAFTA_ICI_AKSAM;
    const gunTuru = (tatil && day !== 0 && day !== 6) ? `Resmî tatil (${tatil.ad})` : (isWeekend ? 'Hafta sonu' : 'Hafta içi');
    const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const r2 = (x) => Math.round(x * 1000) / 1000;
    const satirlar = [];
    const ekle = (s, e, katsayi, aciklama) => {
        const dk = Math.max(0, e - s);
        if (dk > 0) satirlar.push({ bas: hhmm(s), bit: hhmm(e), dk, katsayi: r2(katsayi), aciklama, puan: parseFloat((dk * katsayi).toFixed(2)) });
    };

    // Dinamik Katsayı Kontrolü (Marketplace + <48h)
    let dynamicBonus = 0;
    if (examId && DB.requests) {
        const hasOpenRequest = DB.requests.some(r => String(r.examId) === String(examId) && r.status === 'open');
        if (hasOpenRequest) {
            const timeToExam = date.getTime() - new Date().getTime();
            if (timeToExam > 0 && timeToExam < (48 * 60 * 60 * 1000)) {
                dynamicBonus = BONUSLAR.DINAMIK_IHTIYAC;
            }
        }
    }

    // Boundaries in minutes from midnight
    const m830 = 8.5 * 60; 
    const m1000 = 10.0 * 60; // Erken Kuş Bitiş (Kullanıcı isteğiyle 10:00'a çekildi)
    const m1700 = 17.0 * 60; 
    
    const startMins = date.getHours() * 60 + date.getMinutes();
    const endMins = startMins + duration;
    
    function getOverlap(s, e, pStart, pEnd) {
        return Math.max(0, Math.min(e, pEnd) - Math.max(s, pStart));
    }
    
    let totalScore = 0;
    const acilNot = dynamicBonus ? ` + acil görev ${dynamicBonus}` : '';

    // Period 1: 00:00 - 08:30 (Gece + Erken Kuş + Dinamik)
    const k1 = ktsNight + BONUSLAR.ERKEN_KUS + dynamicBonus;
    totalScore += getOverlap(startMins, endMins, 0, m830) * k1;
    ekle(Math.max(startMins, 0), Math.min(endMins, m830), k1, `${gunTuru} mesai dışı ${ktsNight} + erken saat ${BONUSLAR.ERKEN_KUS}${acilNot}`);

    // Period 2: 08:30 - 10:00 (Gündüz + Erken Kuş + Dinamik)
    const k2 = ktsDay + BONUSLAR.ERKEN_KUS + dynamicBonus;
    totalScore += getOverlap(startMins, endMins, m830, m1000) * k2;
    ekle(Math.max(startMins, m830), Math.min(endMins, m1000), k2, `${gunTuru} gündüz ${ktsDay} + erken saat ${BONUSLAR.ERKEN_KUS}${acilNot}`);

    // Cuma kuralı: 13:30'dan sonrası 30 dakikalık dilimlerle ayrı katsayı alır (bkz. CUMA_KATSAYI)
    const cuma = cumaKatsayisiGecerliMi(date);
    const mCuma = CUMA_KATSAYI.BANT.bas;

    // Period 3: 10:00 - 17:00 (Gündüz + Dinamik); Cuma ise 13:30'a kadar
    const k3 = ktsDay + dynamicBonus;
    const p3Bit = cuma ? mCuma : m1700;
    totalScore += getOverlap(startMins, endMins, m1000, p3Bit) * k3;
    ekle(Math.max(startMins, m1000), Math.min(endMins, p3Bit), k3, `${gunTuru} gündüz ${ktsDay}${acilNot}`);

    if (cuma) {
        const bas = Math.max(startMins, mCuma);
        const bit = Math.min(endMins, 1440);
        for (let d = mCuma; d < 1440 && d < bit; d += CUMA_KATSAYI.DILIM_DK) {
            const s = Math.max(bas, d), e = Math.min(bit, d + CUMA_KATSAYI.DILIM_DK);
            if (e <= s) continue;
            let taban = cumaDilimKatsayisi(d);
            let aciklama = `Cuma ${hhmm(d)} dilimi ${r2(taban)}`;
            if (d >= CUMA_KATSAYI.BANT.bit) {
                // 20:00 sonrası: normal hafta içi akşam katsayısı daha yüksekse o geçerli (Cuma hiçbir saatte daha az kazandırmaz)
                const normal = ktsNight + (Math.floor(d / 60) - 17) * 0.15;
                if (normal > taban) { taban = normal; aciklama = `Cuma akşam ${ktsNight} + geç saat ${r2(normal - ktsNight)}`; }
            }
            const k = taban + dynamicBonus;
            totalScore += (e - s) * k;
            ekle(s, e, k, `${aciklama}${acilNot}`);
        }
        return {
            toplam: parseFloat(totalScore.toFixed(2)),
            haftaSonu: isWeekend,
            acilBonus: dynamicBonus,
            cuma: true,
            satirlar
        };
    }

    // Period 4: 17:00 - 24:00 (Kademeli Akşam)
    // Her saat başı katsayı 0.15 artar (17-18: 1.5, 18-19: 1.65, vb.)
    let eveningScore = 0;
    const evStart = Math.max(startMins, m1700);
    const evEnd = Math.min(endMins, 1440);

    if (evEnd > evStart) {
        for (let h = 17; h < 24; h++) {
            const hStart = h * 60;
            const hEnd = (h + 1) * 60;
            const overlap = getOverlap(evStart, evEnd, hStart, hEnd);
            if (overlap > 0) {
                const progressiveBonus = (h - 17) * 0.15;
                const k4 = ktsNight + progressiveBonus + dynamicBonus;
                eveningScore += overlap * k4;
                ekle(Math.max(evStart, hStart), Math.min(evEnd, hEnd), k4,
                    `${gunTuru} akşam ${ktsNight}${progressiveBonus ? ` + geç saat ${r2(progressiveBonus)}` : ''}${acilNot}`);
            }
        }
    }
    totalScore += eveningScore;

    return {
        toplam: parseFloat(totalScore.toFixed(2)),
        haftaSonu: isWeekend,
        acilBonus: dynamicBonus,
        satirlar
    };
}
if (typeof window !== 'undefined') window.puanDokumu = puanDokumu;

/**
 * Gözetmenin kendi puanının dökümü (Puan Karnesi'ndeki puanla aynı kural):
 * kendi süre/saat kaydı varsa ondan, yoksa sınavın planlanan saat ve süresinden.
 */
function gozetmenPuanDokumu(ex, pid) {
    if (!ex) return null;
    const k = (typeof getProctorDurationRecord === 'function') ? getProctorDurationRecord(ex, pid) : null;
    const saat = (k && k.saat) || ex.time;
    const sure = k ? parseInt(k.sure, 10) : (parseFloat(ex.duration) || 60);
    const d = getSafeDate(ex.date, saat);
    if (isNaN(d.getTime())) return null;
    const dok = puanDokumu(d, sure, ex.id);
    return Object.assign(dok, { saat, sure, kendiKaydi: !!k });
}
if (typeof window !== 'undefined') window.gozetmenPuanDokumu = gozetmenPuanDokumu;

function timeToMins(timeStr) {
    if (!timeStr) return 0;
    timeStr = String(timeStr).split('-')[0].trim();
    const parts = timeStr.split(':');
    return parseInt(parts[0] || 0) * 60 + parseInt(parts[1] || 0);
}

/**
 * Kısıtın zamanı tamamen geçti mi? (geçtiyse sistemden otomatik silinir)
 * - Haftalık kısıt (day) hiçbir zaman geçmez.
 * - Özel tarih (date: "YYYY-MM-DD" ya da "MM-DD" → bu yıl): o günün BİTİŞ SAATİ geçince.
 *   Tüm gün kısıt (saat yok / 00:00–23:59) gün bitince geçer. Eskiden saat aralığı bitse bile
 *   ancak ertesi gün siliniyordu.
 * - Tarih aralığı (startDate–endDate): son günün bitiş saati geçince.
 * @param {object} c  kısıt
 * @param {Date|number} [now]
 */
function kisitSuresiGectiMi(c, now) {
    if (!c || typeof c !== 'object') return false;
    if (c.day !== undefined && c.day !== null && c.day !== '') return false;
    const nowMs = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now());

    const sonGun = c.endDate || c.date;
    if (!sonGun) return false;
    const p = String(sonGun).trim().split('-').map(x => parseInt(x, 10));
    let y, m, d;
    const yilsiz = p.length === 2;
    if (p.length === 3) [y, m, d] = p;
    else if (yilsiz) { y = new Date(nowMs).getFullYear(); [m, d] = p; }
    else return false;
    if (!y || !m || !d) return false;

    // Bitiş saati: tüm gün / saatsiz / 24:00 → gün sonu
    let hh = 23, mm = 59, ss = 59;
    const tumGun = c.allDay || !c.end || c.end === '24:00' || c.end === '23:59';
    if (!tumGun) {
        const t = String(c.end).split(':').map(x => parseInt(x, 10));
        if (!isNaN(t[0])) { hh = t[0]; mm = isNaN(t[1]) ? 0 : t[1]; ss = 0; }
    }
    let bitis = new Date(y, m - 1, d, hh, mm, ss).getTime();
    // Eski yılsız (AA-GG) kayıt: bu yılki tarih 6 aydan eskiyse kişi gelecek yılı kastetmiştir
    // (ör. Aralık'ta "05.01" girildi) — girildiği anda silinmesin.
    if (yilsiz && bitis < nowMs - 183 * 86400000) bitis = new Date(y + 1, m - 1, d, hh, mm, ss).getTime();
    return !isNaN(bitis) && bitis <= nowMs;
}
if (typeof window !== 'undefined') window.kisitSuresiGectiMi = kisitSuresiGectiMi;

/**
 * Kısıt formundaki hızlı seçimler ("Kısıt Ayarlarım" → Belirli Tarih / Tarih Aralığı).
 * Tarih seçimleri: bugun, yarin, buHafta (bugün → Pazar), gelecekHafta (Pzt → Paz)
 * Saat seçimleri: tumGun, sabah, ogleden, aksam
 * @returns {{tip:'date'|'daterange', tarih?:string, bas?:string, bit?:string} | {saatBas:string, saatBit:string} | null}
 */
function kisitHizliSecim(kod, now) {
    const n = now instanceof Date ? new Date(now.getTime()) : new Date(typeof now === 'number' ? now : Date.now());
    const gun = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const ekle = (dt, g) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + g);
    const bugun = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    const pazaraKalan = (7 - bugun.getDay()) % 7;          // Pazar = 0 → bugün Pazar ise 0
    switch (kod) {
        case 'bugun': return { tip: 'date', tarih: gun(bugun) };
        case 'yarin': return { tip: 'date', tarih: gun(ekle(bugun, 1)) };
        case 'buHafta': return pazaraKalan === 0
            ? { tip: 'date', tarih: gun(bugun) }
            : { tip: 'daterange', bas: gun(bugun), bit: gun(ekle(bugun, pazaraKalan)) };
        case 'gelecekHafta': {
            const pzt = ekle(bugun, pazaraKalan + 1);
            return { tip: 'daterange', bas: gun(pzt), bit: gun(ekle(pzt, 6)) };
        }
        case 'tumGun': return { saatBas: '00:00', saatBit: '23:59' };
        case 'sabah': return { saatBas: '08:30', saatBit: '12:30' };
        case 'ogleden': return { saatBas: '13:00', saatBit: '17:30' };
        case 'aksam': return { saatBas: '17:00', saatBit: '21:00' };
        default: return null;
    }
}
if (typeof window !== 'undefined') window.kisitHizliSecim = kisitHizliSecim;

// =====================================================================
// ⏰ MESAİ İÇİ HAFTALIK KISIT (7 Aralık 2026'dan itibaren)
// Mesai: Pzt–Cum 09:00–17:00 → günde 8, haftada 40 saat (öğle arası düşülmez).
// Sınır: varsayılan YOK (15 Aralık 2026: kota anketle belirlenecek). Yönetici "Kısıt Kotaları" ayarından
// açarsa (DB.kisitKotalari.haftalikSaat, ör. 25) haftada en fazla o kadar saat; fazlası KAYDEDİLMEZ.
// Sınırı zaten aşmış kişi kısıtını yalnızca azaltarak kaydedebilir. Kısıt 40 saatin yüzdesi olarak da gösterilir.
// Sınava girilemeyen süre sayılır: SINAV_DK'lık bir sınavın sığmadığı boşluklar ve kısıtın denk geldiği
// sınav saatleri (ör. 16:00'da başlayan kısıt 14:30, 15:00, 15:30 sınavlarını engeller → 14:30'dan sayılır).
// Akşam, hafta sonu ve tek seferlik tarih kısıtları (izin, rapor) mesai yüzdesine sayılmaz.
// =====================================================================
const MESAI_KISIT = { BAS: '09:00', BIT: '17:00', OGLE_BAS: null, OGLE_BIT: null, HAFTALIK_SAAT: 40, SINIR_SAAT: null, SINAV_DK: 120, SLOT_MIN_ADET: 5 };
if (typeof window !== 'undefined') window.MESAI_KISIT = MESAI_KISIT;

/** Mesai aralıkları (gece yarısından dakika): [[09:00, 12:30], [13:30, 17:00]] */
function mesaiAraliklari() {
    const mb = timeToMins(MESAI_KISIT.BAS), me = timeToMins(MESAI_KISIT.BIT);
    if (!MESAI_KISIT.OGLE_BAS || !MESAI_KISIT.OGLE_BIT) return [[mb, me]];
    const ob = timeToMins(MESAI_KISIT.OGLE_BAS), oe = timeToMins(MESAI_KISIT.OGLE_BIT);
    return [[mb, Math.min(ob, me)], [Math.max(oe, mb), me]].filter(([b, e]) => e > b);
}

/** Haftalık mesai içi kısıt dakikasının haftalık mesaiye (40 saat) oranı (yüzde, 1 ondalık) */
function mesaiYuzdesi(dakika) {
    const toplam = (MESAI_KISIT.HAFTALIK_SAAT || 40) * 60;
    return Math.round((dakika || 0) / toplam * 1000) / 10;
}
if (typeof window !== 'undefined') { window.mesaiAraliklari = mesaiAraliklari; window.mesaiYuzdesi = mesaiYuzdesi; }

/** Haftalık kısıtların Pzt–Cum mesai içine düşen toplamı (dakika); aynı gündeki çakışmalar bir kez sayılır */
function mesaiIciKisitDakika(kisitlar) {
    const araliklarMesai = mesaiAraliklari();
    const gunler = {};
    (kisitlar || []).forEach(c => {
        if (!c || c.day === undefined || c.day === null || c.day === '') return;
        const g = parseInt(c.day, 10);
        if (!(g >= 1 && g <= 5)) return;                               // yalnızca hafta içi
        const tumGun = c.allDay || (!c.start && !c.end);
        let b = tumGun ? 0 : timeToMins(c.start || '00:00');
        let e = tumGun ? 1440 : (c.end === '24:00' || c.end === '23:59' ? 1440 : timeToMins(c.end || '23:59'));
        araliklarMesai.forEach(([p, q]) => {
            const bb = Math.max(b, p), ee = Math.min(e, q);
            if (ee > bb) (gunler[g] = gunler[g] || []).push([bb, ee]);
        });
    });
    let toplam = 0;
    Object.values(gunler).forEach(araliklar => {
        araliklar.sort((x, y) => x[0] - y[0]);
        let [cb, ce] = araliklar[0];
        for (let i = 1; i < araliklar.length; i++) {
            const [b, e] = araliklar[i];
            if (b <= ce) ce = Math.max(ce, e); else { toplam += ce - cb; cb = b; ce = e; }
        }
        toplam += ce - cb;
    });
    return toplam;
}

/**
 * "Kısıt Ayarlarım" ızgarası yalnızca [bas, bit] aralığını gösterir (08:00–18:30). Izgaradan kaydedince
 * haftalık kısıtların bu aralık DIŞINDA kalan kısımları (ör. Salı 19:00–21:00, ya da 17:00–20:00'nin
 * 18:30–20:00 kısmı) korunmalı; eskiden hepsi silinip yalnızca ızgaradaki seçim yazılıyordu.
 * @returns haftalık kısıt parçaları (yalnızca ızgara dışı)
 */
function izgaraDisiParcalar(kisitlar, bas = '08:00', bit = '18:30') {
    const ib = timeToMins(bas), ie = timeToMins(bit);
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const out = [];
    (kisitlar || []).forEach(c => {
        if (!c || c.day === undefined || c.day === null || c.day === '') return;
        const tumGun = c.allDay || (!c.start && !c.end);
        const b = tumGun ? 0 : timeToMins(c.start || '00:00');
        const e = tumGun ? 1440 : (c.end === '24:00' ? 1440 : timeToMins(c.end || '23:59'));
        const ek = {};
        if (c.reason) ek.reason = c.reason;
        if (b < ib) out.push(Object.assign({ day: c.day, start: hhmm(b), end: hhmm(Math.min(e, ib)) }, ek));
        if (e > ie) out.push(Object.assign({ day: c.day, start: hhmm(Math.max(b, ie)), end: e >= 1440 ? '23:59' : hhmm(e) }, ek));
    });
    return out.filter(p => p.start < p.end);
}
if (typeof window !== 'undefined') window.izgaraDisiParcalar = izgaraDisiParcalar;

// ---------------------------------------------------------------------
// ETKİN MESAİ KISITI: sınava girilemeyen süre (kısıtı bölerek / sınav saatinin hemen arkasından
// başlatarak sınırı aşmamak işe yaramasın)
//   B) Kısıt, gerçek bir sınav başlangıç saatinin [s, s + SINAV_DK) penceresine denk geliyorsa s'den sayılır
//      (ör. 10:30'da başlayan kısıt 09:30 sınavını engeller → 09:30'dan sayılır)
//   A) İki kısıt arasında kalan SINAV_DK'dan kısa boşluk kısıt sayılır (oraya sınav sığmaz)
//      (ör. 13:00–14:00 + 15:00–16:30 → 13:00–16:30). Boşluklar gün boyunca hesaplanır, sonra mesaiye
//      kırpılır: akşamı boş olan kişinin mesai sonundaki kısa boşluğu (17:00 sınavı) sayılmaz.
// Sınav başlangıç saatleri sistemdeki hafta içi sınavlardan (en az SLOT_MIN_ADET kez kullanılan) alınır.
// ---------------------------------------------------------------------
const VARSAYILAN_SINAV_SAATLERI = ['08:30', '09:30', '10:00', '10:30', '11:00', '13:30', '14:00', '14:30', '15:00', '15:30', '17:00'];
const _slotOnbellek = { key: null, value: null };

/** Mesai içinde sık kullanılan sınav başlangıç saatleri (dakika, artan) */
function sinavBaslangicSlotlari() {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    const exams = (db && Array.isArray(db.exams)) ? puanSinavlari(db) : [];
    const key = exams.length;
    if (_slotOnbellek.key === key && _slotOnbellek.value) return _slotOnbellek.value;
    // Mesai başından biraz önce (08:00) başlayan sınavlar da mesaiye taşabildiği için sayılır
    const mb = 8 * 60, me = timeToMins(MESAI_KISIT.BIT);
    const sayim = {};
    exams.forEach(e => {
        if (!e || !e.date || !e.time || e.isNonExam) return;
        const g = getSafeDate(e.date, e.time).getDay();
        if (g < 1 || g > 5) return;
        sayim[e.time] = (sayim[e.time] || 0) + 1;
    });
    let slotlar = Object.entries(sayim).filter(([t, n]) => n >= MESAI_KISIT.SLOT_MIN_ADET).map(([t]) => timeToMins(t))
        .filter(m => m >= mb && m < me);
    if (slotlar.length < 3) slotlar = VARSAYILAN_SINAV_SAATLERI.map(timeToMins);   // yeterli veri yoksa
    slotlar = [...new Set(slotlar)].sort((a, b) => a - b);
    _slotOnbellek.key = key; _slotOnbellek.value = slotlar;
    return slotlar;
}

/**
 * Haftalık kısıtların etkin mesai içi değerlendirmesi.
 * @returns {{ girilenDk, etkinDk, gunler: { [gün]: { girilen: [[b,e]], etkin: [[b,e]] } },
 *             ekler: Array<{ day, bas, bit, neden }> }}  ekler: girilene ek sayılan mesai içi aralıklar
 */
function mesaiEtkinDegerlendirme(kisitlar, slotlar) {
    const D = MESAI_KISIT.SINAV_DK, mesaiParcalari = mesaiAraliklari();
    const S = slotlar || sinavBaslangicSlotlari();
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const birlestir = (a) => {
        const s = a.filter(x => x[1] > x[0]).sort((x, y) => x[0] - y[0]); const o = [];
        for (const [b, e] of s) { if (o.length && b <= o[o.length - 1][1]) o[o.length - 1][1] = Math.max(o[o.length - 1][1], e); else o.push([b, e]); }
        return o;
    };
    // Mesai aralıklarına kırp (öğle arası tanımlıysa hariç)
    const kirp = (a) => a.flatMap(([b, e]) => mesaiParcalari.map(([p, q]) => [Math.max(b, p), Math.min(e, q)])).filter(x => x[1] > x[0]);
    const topla = (a) => a.reduce((t, [b, e]) => t + e - b, 0);
    const fark = (a, b) => {   // a − b (aralık kümeleri)
        const out = [];
        a.forEach(([x, y]) => {
            let parcalar = [[x, y]];
            b.forEach(([p, q]) => { parcalar = parcalar.flatMap(([u, v]) => (q <= u || p >= v) ? [[u, v]] : [[u, Math.max(u, p)], [Math.min(v, q), v]].filter(z => z[1] > z[0])); });
            out.push(...parcalar);
        });
        return out;
    };

    const ham = {};
    (kisitlar || []).forEach(c => {
        if (!c || c.day === undefined || c.day === null || c.day === '') return;
        const g = parseInt(c.day, 10);
        if (!(g >= 1 && g <= 5)) return;
        const tum = c.allDay || (!c.start && !c.end);
        const b = tum ? 0 : timeToMins(c.start || '00:00');
        const e = tum ? 1440 : ((c.end === '24:00' || c.end === '23:59') ? 1440 : timeToMins(c.end || '23:59'));
        // "Mesai dışı" nedenli ve gerçekten mesai dışındaki kısıt hiç sayılmaz (15:30 sınavına denk gelse, kısa boşluk bıraksa da)
        if (c.neden === 'mesaidisi' && !mesaiParcalari.some(([p, q]) => b < q && e > p)) return;
        (ham[g] = ham[g] || []).push([b, e]);
    });

    const sonuc = { girilenDk: 0, etkinDk: 0, gunler: {}, ekler: [] };
    Object.keys(ham).forEach(gs => {
        const g = parseInt(gs, 10);
        const girilenGun = birlestir(ham[g]);
        // B) sınav penceresine denk gelen kısıt, o sınav saatinden başlar
        const bEk = [];
        const genis = birlestir(girilenGun.map(([b, e]) => {
            const s = S.find(s => s < b && s + D > b);
            if (s !== undefined) { bEk.push({ bas: s, bit: b, neden: `${hhmm(s)} sınavına denk geliyor` }); return [s, e]; }
            return [b, e];
        }));
        // A) gün içindeki kısa boşluklar (iki kısıt arası; gün başı/sonu değil)
        const aEk = [];
        for (let i = 0; i + 1 < genis.length; i++) {
            const b = genis[i][1], e = genis[i + 1][0];
            if (e - b > 0 && e - b < D) aEk.push({ bas: b, bit: e, neden: `${D} dk'dan kısa boşluk (sınav sığmaz)` });
        }
        const etkinGun = birlestir(kirp([...genis, ...aEk.map(x => [x.bas, x.bit])]));
        const girilenMesai = birlestir(kirp(girilenGun));
        sonuc.girilenDk += topla(girilenMesai);
        sonuc.etkinDk += topla(etkinGun);
        sonuc.gunler[g] = { girilen: girilenMesai, etkin: etkinGun };
        // Gösterim: girilene ek sayılan mesai içi parçalar, nedenleriyle
        [...bEk, ...aEk].forEach(x => {
            fark(kirp([[x.bas, x.bit]]), girilenMesai).forEach(([b, e]) => sonuc.ekler.push({ day: g, bas: hhmm(b), bit: hhmm(e), neden: x.neden }));
        });
    });
    return sonuc;
}

/** Sınır kontrolünde kullanılan etkin mesai içi kısıt (dakika) */
function mesaiEtkinKisitDakika(kisitlar) {
    return mesaiEtkinDegerlendirme(kisitlar).etkinDk;
}
if (typeof window !== 'undefined') {
    window.sinavBaslangicSlotlari = sinavBaslangicSlotlari;
    window.mesaiEtkinDegerlendirme = mesaiEtkinDegerlendirme;
    window.mesaiEtkinKisitDakika = mesaiEtkinKisitDakika;
}

/**
 * Yöneticinin kısıt kotaları (DB.kisitKotalari = { haftalikSaat, ozelGunDonem, toplamTarih, nedenler }; sebepler kisit_neden.js'te) geçerli sabitlere yazılır.
 * Alan yoksa varsayılan geçerlidir: ikisi de kapalı (sınır yok). null ise o sınır kapalıdır.
 * Yönetici açarken önerilen değerler: KISIT_KOTA_ONERI (haftada 25 saat / dönemde 15 gün).
 */
const KISIT_KOTA_VARSAYILAN = { haftalikSaat: null, ozelGunDonem: null };
const KISIT_KOTA_ONERI = { haftalikSaat: 25, ozelGunDonem: 15 };
function kisitKotalariniUygula(db) {
    const kaynak = db || ((typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null));
    const k = (kaynak && kaynak.kisitKotalari && typeof kaynak.kisitKotalari === 'object') ? kaynak.kisitKotalari : {};
    const sayi = (v, vars) => v === undefined ? vars : (v === null || v === '' ? null : (Number(v) > 0 ? Number(v) : null));
    MESAI_KISIT.SINIR_SAAT = sayi(k.haftalikSaat, KISIT_KOTA_VARSAYILAN.haftalikSaat);
    OZEL_GUN.DONEM_KOTA = sayi(k.ozelGunDonem, KISIT_KOTA_VARSAYILAN.ozelGunDonem);
    // Toplam özel tarih sınırı { bas, bit, gun }: ayar yoksa varsayılan; gun boşsa sınır yok
    const tt = k.toplamTarih, gunMu = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
    Object.assign(OZEL_TARIH_SINIRI, tt && gunMu(tt.bas) && gunMu(tt.bit) ? { bas: tt.bas, bit: tt.bit, gun: sayi(tt.gun, null) } : OZEL_TARIH_VARSAYILAN);
    return { haftalikSaat: MESAI_KISIT.SINIR_SAAT, ozelGunDonem: OZEL_GUN.DONEM_KOTA };
}

/** Mesai içi kısıt saatine göre durum: 'serbest' | 'onay' (= sınırı aşıyor; kayıt engellenir). Sınır yoksa hep serbest. */
function mesaiKisitDurumu(dakika) {
    kisitKotalariniUygula();
    if (MESAI_KISIT.SINIR_SAAT === null || MESAI_KISIT.SINIR_SAAT === undefined) return 'serbest';
    return dakika / 60 > MESAI_KISIT.SINIR_SAAT + 1e-9 ? 'onay' : 'serbest';
}
if (typeof window !== 'undefined') {
    window.mesaiIciKisitDakika = mesaiIciKisitDakika;
    window.mesaiKisitDurumu = mesaiKisitDurumu;
    window.kisitKotalariniUygula = kisitKotalariniUygula;
    window.KISIT_KOTA_VARSAYILAN = KISIT_KOTA_VARSAYILAN;
    window.KISIT_KOTA_ONERI = KISIT_KOTA_ONERI;
}

// =====================================================================
// 📅 ÖZEL TARİH KISITLARI (7 Aralık 2026'dan itibaren)
// Kota yok (KOTA: null): herkes özel tarihini istediği gibi girer. Her kişinin özel tarih kısıtı,
// içinde bulunulan akademik dönemin hafta içi mesai saatlerinin (Pzt–Cum 09:00–17:00,
// resmî tatiller hariç) yüzdesi olarak gösterilir ve herkes birbirininkini görür. Birkaç saatlik kısıtlar
// da sayılır; haftalık kısıttaki gibi sınava girilemeyen süre (denk gelen sınav saati, sınav sığmayan
// boşluk) dahildir. Tüm gün sayısı ayrıca gösterilir. Geçmiş tarihler arşivden sayılır.
// KOTA bir sayıya çevrilirse eski davranış döner: o yıl KOTA hafta içi tüm günü aşan yeni tarih onay ister.
// =====================================================================
// DONEM_KOTA: (varsayılan kapalı; yönetici açarsa) güz / bahar döneminin her birinde kişi başı en fazla bu kadar hafta içi gün özel tarih kısıtı
// (akademik takvimdeki ders başı → sınav dönemi sonu; resmî tatil ve hafta sonu sayılmaz; mesaiye denk gelen
// birkaç saatlik kısıt da o günü kullanır). Aşan kayıt engellenir. Dönem dışı (tatil arası) tarihler sayılmaz.
const OZEL_GUN = { KOTA: null, DONEM_KOTA: null };
if (typeof window !== 'undefined') window.OZEL_GUN = OZEL_GUN;

/** Kısıt tüm gün mü? (saatsiz, allDay ya da mesainin tamamını kapatan) */
function tumGunKisitMi(c) {
    if (!c) return false;
    if (c.allDay || (!c.start && !c.end)) return true;
    const b = timeToMins(c.start || '00:00');
    const e = (c.end === '24:00' || c.end === '23:59') ? 1440 : timeToMins(c.end || '23:59');
    return b <= timeToMins(MESAI_KISIT.BAS) && e >= timeToMins(MESAI_KISIT.BIT);
}

/** Tüm gün özel tarih/aralık kısıtlarının hafta içi günleri: Set('YYYY-AA-GG'); yalnızca istenen yıl(lar) */
function ozelGunTarihleri(kisitlar, yil = null) {
    const gunler = new Set();
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const parse = (s) => { const p = String(s || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]) : null; };
    (kisitlar || []).forEach(c => {
        if (!c || (c.day !== undefined && c.day !== null && c.day !== '') || !tumGunKisitMi(c)) return;
        let bas = null, bit = null;
        if (c.startDate && c.endDate) { bas = parse(c.startDate); bit = parse(c.endDate); }
        else if (c.date) {
            bas = parse(c.date);
            if (!bas && /^\d{1,2}-\d{1,2}$/.test(String(c.date))) {          // eski yılsız kayıt: istenen yıl
                const [m, d] = String(c.date).split('-').map(Number);
                bas = new Date(yil || new Date().getFullYear(), m - 1, d);
            }
            bit = bas;
        }
        if (!bas || !bit || isNaN(bas) || isNaN(bit) || bit < bas) return;
        for (let d = new Date(bas), i = 0; d <= bit && i < 800; d.setDate(d.getDate() + 1), i++) {
            const g = d.getDay();
            if (g === 0 || g === 6) continue;
            if (resmiTatilMi(d)) continue;                  // resmî tatile denk gelen izin kotadan düşmez
            if (yil !== null && d.getFullYear() !== yil) continue;
            gunler.add(ymd(d));
        }
    });
    return gunler;
}

/** Kişinin o yıl kullandığı hafta içi özel gün sayısı (etkin kısıtlar + arşiv, aynı gün bir kez) */
function ozelGunKullanimi(staffName, yil, ek) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const liste = [].concat(((db.constraints || {})[staffName]) || [], ((db.kisitArsivi || {})[staffName]) || [], ek || []);
    return ozelGunTarihleri(liste, yil).size;
}

/**
 * Yeni özel tarih kısıtı kotayı aşıyor mu? Kısıtın düştüğü her yıl ayrı kontrol edilir.
 * @returns {{ asiyor: boolean, yillar: Array<{ yil, once, sonra, yeni }> }}
 */
function ozelGunKotaKontrol(staffName, yeniKisit) {
    const yeniGunler = ozelGunTarihleri([yeniKisit]);
    const yillar = [...new Set([...yeniGunler].map(g => parseInt(g.slice(0, 4), 10)))].sort();
    const sonuc = yillar.map(yil => {
        const once = ozelGunKullanimi(staffName, yil);
        const sonra = ozelGunKullanimi(staffName, yil, [yeniKisit]);
        return { yil, once, sonra, yeni: sonra - once };
    });
    const kota = OZEL_GUN.KOTA;
    return { asiyor: !!kota && sonuc.some(y => y.yeni > 0 && y.sonra > kota), yillar: sonuc };
}

/** Akademik takvimdeki güz / bahar dönemleri: [{ id, ad, bas, bit }] (ders başı → sınav dönemi sonu) */
function akademikDonemler() {
    const T = (typeof window !== 'undefined' && window.DonemHazirlik && window.DonemHazirlik.AKADEMIK_TAKVIM)
        || (typeof globalThis !== 'undefined' && globalThis.DonemHazirlik && globalThis.DonemHazirlik.AKADEMIK_TAKVIM) || null;
    const terms = (T && Array.isArray(T.terms)) ? T.terms : [];
    return terms.filter(t => t.academicFrom && t.examPeriodEnd).map(t => ({ id: t.id, ad: t.ad, bas: t.academicFrom, bit: t.examPeriodEnd }));
}

/** Kişinin bir dönemde özel tarih kısıtı olan hafta içi günleri: Set('YYYY-AA-GG'). Mesaiye (09–17) değmeyen kısıt sayılmaz. */
function ozelGunDonemGunleri(kisitlar, donem) {
    const gunler = new Set();
    if (!donem) return gunler;
    const parse = (x) => { const p = String(x || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]) : null; };
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const mb = timeToMins(MESAI_KISIT.BAS), me = timeToMins(MESAI_KISIT.BIT);
    (kisitlar || []).forEach(c => {
        if (!c || (c.day !== undefined && c.day !== null && c.day !== '')) return;
        const tum = c.allDay || (!c.start && !c.end);
        if (!tum) {
            const b = timeToMins(c.start || '00:00');
            const e = (c.end === '24:00' || c.end === '23:59' || !c.end) ? 1440 : timeToMins(c.end);
            if (!(e > mb && b < me)) return;                      // akşam / sabah erken: mesaiye değmiyor
        }
        const bas = parse(c.startDate || c.date), bit = parse(c.endDate || c.date);
        if (!bas || !bit || bit < bas) return;
        for (let d = new Date(bas), i = 0; d <= bit && i < 800; d.setDate(d.getDate() + 1), i++) {
            const g = ymd(d);
            if (g < donem.bas || g > donem.bit) continue;
            const gun = d.getDay();
            if (gun === 0 || gun === 6 || resmiTatilMi(d)) continue;
            gunler.add(g);
        }
    });
    return gunler;
}

/** Kişinin dönemdeki özel tarih günü sayısı (etkin kısıtlar + arşiv; aynı gün bir kez) */
function ozelGunDonemKullanimi(staffName, donem, ek) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const liste = [].concat(((db.constraints || {})[staffName]) || [], ((db.kisitArsivi || {})[staffName]) || [], ek || []);
    return ozelGunDonemGunleri(liste, donem).size;
}

/**
 * Yeni özel tarih kısıtı dönem kotasını aşıyor mu? Kısıtın değdiği her dönem ayrı kontrol edilir.
 * @returns {{ asiyor, kota, donemler: Array<{ ad, once, sonra, yeni }> }}
 */
function ozelGunDonemKontrol(staffName, yeniKisit) {
    kisitKotalariniUygula();
    const kota = OZEL_GUN.DONEM_KOTA;
    const donemler = akademikDonemler().map(d => {
        const yeniGun = ozelGunDonemGunleri([yeniKisit], d).size;
        if (!yeniGun) return null;
        const once = ozelGunDonemKullanimi(staffName, d);
        const sonra = ozelGunDonemKullanimi(staffName, d, [yeniKisit]);
        return { ad: d.ad, once, sonra, yeni: sonra - once };
    }).filter(Boolean);
    return { asiyor: !!kota && donemler.some(x => x.yeni > 0 && x.sonra > kota), kota, donemler };
}

/** Bahar döneminde kişi başı özel tarih girilebilecek hafta içi gün sayısı. Kişilere gösterilmez. */
const BAHAR_OZEL_GUN_SINIRI = 15;
/** Yeni özel tarih kısıtı bir bahar döneminde sınırı aşıyor mu? (yalnızca yeni girişte denetlenir; eskiler silinmez) */
function baharSiniriAsiyorMu(staffName, yeniKisit) {
    return akademikDonemler().filter(d => /bahar/i.test(`${d.id} ${d.ad}`)).some(d => {
        const once = ozelGunDonemKullanimi(staffName, d), sonra = ozelGunDonemKullanimi(staffName, d, [yeniKisit]);
        return sonra > once && sonra > BAHAR_OZEL_GUN_SINIRI;
    });
}

/** Bugünün (ya da sıradaki) dönemi için kişinin kota durumu: { ad, kullanilan, kota, kalan } | null */
function ozelGunDonemDurumu(staffName, now) {
    kisitKotalariniUygula();
    const d = now ? new Date(now) : new Date();
    const bugun = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const donemler = akademikDonemler();
    const donem = donemler.find(x => x.bas <= bugun && bugun <= x.bit) || donemler.find(x => x.bas > bugun) || null;
    if (!donem) return null;
    const kullanilan = ozelGunDonemKullanimi(staffName, donem);
    const kota = OZEL_GUN.DONEM_KOTA;
    return { ad: donem.ad, bas: donem.bas, bit: donem.bit, kullanilan, kota, kalan: kota ? Math.max(0, kota - kullanilan) : null };
}

// Özel tarih toplam üst sınırı: 1 Ocak 2027'den itibaren 1 yıl. Sayı kişilere gösterilmez.
const OZEL_TARIH_VARSAYILAN = { bas: '2027-01-01', bit: '2027-12-31', gun: 80 };
const OZEL_TARIH_SINIRI = { ...OZEL_TARIH_VARSAYILAN };

/** Sınır aralığında özel tarih kısıtı olan hafta içi günler (hafta sonu ve resmî tatil sayılmaz; kısmi gün dahil, aynı gün bir kez) */
function ozelTarihGunleri(kisitlar, aralik = OZEL_TARIH_SINIRI) {
    const gunler = new Set();
    const parse = (x) => { const p = String(x || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]) : null; };
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    (kisitlar || []).forEach(c => {
        if (!c || (c.day !== undefined && c.day !== null && c.day !== '')) return;
        const bas = parse(c.startDate || c.date), bit = parse(c.endDate || c.date);
        if (!bas || !bit || bit < bas) return;
        for (let d = new Date(bas), i = 0; d <= bit && i < 800; d.setDate(d.getDate() + 1), i++) {
            const g = ymd(d);
            if (g >= aralik.bas && g <= aralik.bit && d.getDay() !== 0 && d.getDay() !== 6 && !resmiTatilMi(d)) gunler.add(g);
        }
    });
    return gunler;
}

/** Yeni özel tarih kısıtı toplam sınırı aşıyor mu? (etkin + arşiv; yeni gün eklemeyen kayıt engellenmez) */
function ozelTarihSiniriKontrol(staffName, yeniKisit) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    kisitKotalariniUygula();
    const liste = [].concat(((db.constraints || {})[staffName]) || [], ((db.kisitArsivi || {})[staffName]) || []);
    const once = ozelTarihGunleri(liste).size;
    const sonra = ozelTarihGunleri(liste.concat(yeniKisit || [])).size;
    // Nedene özel gün sınırı (yönetici "Kısıt Kotaları" → Özel tarihler)
    const N = (typeof window !== 'undefined' && window.KisitNeden) || null, sinirGun = N && yeniKisit && yeniKisit.neden ? N.gunSiniri(yeniKisit.neden, staffName) : null;
    if (sinirGun) {
        const ayni = liste.filter(c => c && c.neden === yeniKisit.neden), nOnce = ozelTarihGunleri(ayni).size, nSonra = ozelTarihGunleri(ayni.concat(yeniKisit)).size;
        if (nSonra > nOnce && nSonra > sinirGun) return { asiyor: true, once: nOnce, sonra: nSonra, sinir: sinirGun, neden: N.etiket(yeniKisit.neden) };
    }
    return { asiyor: !!OZEL_TARIH_SINIRI.gun && sonra > once && sonra > OZEL_TARIH_SINIRI.gun, once, sonra, sinir: OZEL_TARIH_SINIRI.gun };
}

/**
 * Yeni kısıt kişinin kotasını aşıyor mu? Aşıyorsa açıklama metni, aşmıyorsa ''.
 * Kişinin kendi kaydı engellenir; yönetici bu metni görüp isterse yine de ekleyebilir (istisna).
 */
function kisitKotaAsimMetni(staffName, yeniKisit) {
    if (!yeniKisit) return '';
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const mevcut = ((db.constraints || {})[staffName]) || [];
    if (yeniKisit.day !== undefined && yeniKisit.day !== null && yeniKisit.day !== '') {
        const haftalik = mevcut.filter(c => c.day !== undefined && c.day !== null && c.day !== '');
        const once = mesaiEtkinKisitDakika(haftalik), sonra = mesaiEtkinKisitDakika([...haftalik, yeniKisit]);
        if (mesaiKisitDurumu(sonra) === 'onay' && sonra > once) {
            const sa = (dk) => String(Math.round(dk / 6) / 10).replace('.', ',');
            return `${staffName}: mesai içi haftalık kısıt ${sa(sonra)} saat olur; sınır ${MESAI_KISIT.SINIR_SAAT} saat.`;
        }
        return '';
    }
    const toplam = ozelTarihSiniriKontrol(staffName, yeniKisit);
    if (toplam.asiyor) return `${staffName}: ${[OZEL_TARIH_SINIRI.bas, OZEL_TARIH_SINIRI.bit].map(x => x.split('-').reverse().join('.')).join(' – ')} arasında ${toplam.neden ? `${toplam.neden} nedeniyle` : 'toplam'} ${toplam.sonra} gün özel tarih olur; sınır ${toplam.sinir} gün.`;
    const k = ozelGunDonemKontrol(staffName, yeniKisit);
    if (!k.asiyor) return '';
    return `${staffName}: ${k.donemler.filter(x => x.yeni > 0).map(x => `${x.ad} ${x.sonra} gün`).join(', ')} özel tarih olur; dönem kotası ${k.kota} gün.`;
}

/** İçinde bulunulan akademik dönemin tarih aralığı { bas, bit, ad } (YYYY-AA-GG) */
function donemTarihAraligi(now) {
    const d = now ? new Date(now) : new Date();
    const y = d.getFullYear(), md = (d.getMonth() + 1) * 100 + d.getDate();
    const BAHAR_BAS = 208, YAZ_BAS = 711, GUZ_BAS = 914;   // final_forecast_engine.getAcademicTerm ile aynı
    if (md >= BAHAR_BAS && md < YAZ_BAS) return { bas: `${y}-02-08`, bit: `${y}-07-10`, ad: `${y - 1}-${y} Bahar` };
    if (md >= YAZ_BAS && md < GUZ_BAS) return { bas: `${y}-07-11`, bit: `${y}-09-13`, ad: `${y - 1}-${y} Yaz` };
    const gy = md >= GUZ_BAS ? y : y - 1;
    return { bas: `${gy}-09-14`, bit: `${gy + 1}-02-07`, ad: `${gy}-${gy + 1} Güz` };
}

/**
 * DÖNEMLİK PUAN: her dönem, dönem başındaki en düşük toplam 0 kabul edilerek başlar; herkes aradaki farkla
 * (devir) girer ve dönem içindeki sınavların puanı olduğu gibi eklenir. Sıfır noktası dönem içinde kaymaz.
 * Yalnızca gösterimdir: s.totalScore (taban + bütün sınavlar) değişmez, otomatik atama onu kullanır.
 * @param {{bas:string, bit:string}} [aralik] verilmezse içinde bulunulan dönem
 * @returns {Map<string, {devir, donem, puan, gorev, disiDevir, disiDonem, disiPuan, disiGorev}>} anahtar: personel id
 */
function donemPuanlari(aralik) {
    const a = aralik || donemTarihAraligi();
    const kisi = new Map((DB.staff || []).filter(Boolean).map(s => [String(s.id), { s, d: [0, 0], n: [0, 0], sonra: [0, 0] }]));
    puanSinavlari(DB).forEach(ex => {
        const t = ex ? String(ex.date || '') : '';
        if (t < a.bas || isNaN(getSafeDate(ex.date, ex.time).getTime())) return;
        const i = shouldCountAsNonExam(ex) ? 1 : 0;
        (ex.proctorIds || (ex.proctorId ? [ex.proctorId] : [])).forEach(pid => {
            const k = kisi.get(String(pid));
            if (!k) return;
            const p = Number(getProctorExamScore(ex, pid, ex.score)) || 0;
            if (t > a.bit) k.sonra[i] += p;
            else { k.d[i] += p; k.n[i]++; }
        });
    });
    const r2 = x => Math.round(x * 100) / 100;
    const once = [[], []];
    kisi.forEach(k => { k.once = [k.s.totalScore, k.s.nonExamScore].map((x, i) => (Number(x) || 0) - k.d[i] - k.sonra[i]); k.once.forEach((x, i) => once[i].push(x)); });
    const taban = once.map(l => (l.length ? Math.min(...l) : 0));
    const out = new Map();
    kisi.forEach((k, id) => {
        const v = [0, 1].map(i => ({ devir: r2(k.once[i] - taban[i]), donem: r2(k.d[i]), puan: r2(k.once[i] - taban[i] + k.d[i]) }));
        out.set(id, { devir: v[0].devir, donem: v[0].donem, puan: v[0].puan, gorev: k.n[0], disiDevir: v[1].devir, disiDonem: v[1].donem, disiPuan: v[1].puan, disiGorev: k.n[1] });
    });
    return out;
}
/** Kişinin içinde bulunulan dönemdeki sınav puanı (devir + dönem) */
let _donemOnbellek = { anahtar: '', harita: null };
function donemKaydi(s) {
    // Liste çizerken her satırda yeniden hesaplanmasın: puanlar değişince anahtar da değişir
    const anahtar = [donemTarihAraligi().bas, DB.lastUpdated, (DB.exams || []).length, ...(DB.staff || []).map(x => x && `${x.id}:${x.totalScore}:${x.taskCount}`)].join('|');
    if (_donemOnbellek.anahtar !== anahtar) _donemOnbellek = { anahtar, harita: donemPuanlari() };
    return (s && _donemOnbellek.harita.get(String(s.id))) || { devir: 0, donem: 0, puan: 0, gorev: 0, disiPuan: 0, disiGorev: 0 };
}
function donemPuani(s) { return donemKaydi(s).puan; }
if (typeof window !== 'undefined') Object.assign(window, { donemPuanlari, donemKaydi, donemPuani, donemTarihAraligi });

/** Tarih aralığındaki hafta içi (resmî tatil hariç) günler: ['YYYY-AA-GG', ...] */
function haftaIciIsGunleri(bas, bit) {
    const out = [];
    const parse = (x) => { const p = String(x).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    for (let d = parse(bas), son = parse(bit), i = 0; d <= son && i < 400; d.setDate(d.getDate() + 1), i++) {
        const g = d.getDay();
        if (g === 0 || g === 6 || resmiTatilMi(d)) continue;
        out.push(ymd(d));
    }
    return out;
}

/**
 * Kişinin dönem içindeki özel tarih kısıtları: mesai içi (etkin) dakika, dönemin mesaisine yüzdesi, tüm gün sayısı.
 * Etkin dakika haftalık kısıttaki kuralla (mesaiEtkinDegerlendirme) her gün için ayrı hesaplanır.
 * @returns {{ donem, girilenDk, etkinDk, yuzde, tumGun, gunSayisi, toplamDk }}
 */
function ozelTarihDegerlendirme(staffName, now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const donem = donemTarihAraligi(now);
    const isGunleri = haftaIciIsGunleri(donem.bas, donem.bit);
    const gunSet = new Set(isGunleri);
    const toplamDk = isGunleri.length * (MESAI_KISIT.HAFTALIK_SAAT || 40) / 5 * 60;
    const liste = [].concat(((db.constraints || {})[staffName]) || [], ((db.kisitArsivi || {})[staffName]) || []);
    const parse = (x) => { const p = String(x || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]) : null; };
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const gunlukKisit = {};   // 'YYYY-AA-GG' → [{ day: 1, start, end } | { day: 1, allDay }]
    const gorulen = new Set();
    liste.forEach(c => {
        if (!c || (c.day !== undefined && c.day !== null && c.day !== '')) return;
        const anahtar = JSON.stringify([c.date, c.startDate, c.endDate, c.start, c.end, c.allDay]);
        if (gorulen.has(anahtar)) return;   // etkin + arşivde aynı kayıt bir kez
        gorulen.add(anahtar);
        const bas = parse(c.startDate || c.date), bit = parse(c.endDate || c.date);
        if (!bas || !bit || bit < bas) return;
        const tum = c.allDay || (!c.start && !c.end);
        for (let d = new Date(bas), i = 0; d <= bit && i < 800; d.setDate(d.getDate() + 1), i++) {
            const g = ymd(d);
            if (!gunSet.has(g)) continue;
            (gunlukKisit[g] = gunlukKisit[g] || []).push(tum ? { day: 1, allDay: true } : { day: 1, start: c.start || '00:00', end: c.end || '23:59' });
        }
    });
    let girilenDk = 0, etkinDk = 0, tumGun = 0;
    Object.values(gunlukKisit).forEach(k => {
        const r = mesaiEtkinDegerlendirme(k);
        girilenDk += r.girilenDk;
        etkinDk += r.etkinDk;
        if (r.girilenDk >= (MESAI_KISIT.HAFTALIK_SAAT || 40) / 5 * 60) tumGun++;
    });
    return {
        donem: donem.ad, girilenDk, etkinDk, tumGun, gunSayisi: Object.keys(gunlukKisit).length, toplamDk,
        yuzde: toplamDk ? Math.round(etkinDk / toplamDk * 1000) / 10 : 0
    };
}
if (typeof window !== 'undefined') {
    window.tumGunKisitMi = tumGunKisitMi;
    window.ozelGunTarihleri = ozelGunTarihleri;
    window.ozelGunKullanimi = ozelGunKullanimi;
    window.ozelGunKotaKontrol = ozelGunKotaKontrol;
    window.akademikDonemler = akademikDonemler;
    window.ozelGunDonemGunleri = ozelGunDonemGunleri;
    window.ozelGunDonemKullanimi = ozelGunDonemKullanimi;
    window.ozelGunDonemKontrol = ozelGunDonemKontrol;
    window.ozelGunDonemDurumu = ozelGunDonemDurumu;
    window.kisitKotaAsimMetni = kisitKotaAsimMetni;
    window.ozelTarihSiniriKontrol = ozelTarihSiniriKontrol;
    window.ozelTarihGunleri = ozelTarihGunleri;
    window.donemTarihAraligi = donemTarihAraligi;
    window.haftaIciIsGunleri = haftaIciIsGunleri;
    window.ozelTarihDegerlendirme = ozelTarihDegerlendirme;
}

// =====================================================================
// 📜 KISIT DEĞİŞİKLİK GEÇMİŞİ
// Her kısıt değişikliği (kişinin kaydı, ekleme/silme, yönetici düzenlemesi, onay) farkıyla saklanır:
// DB.kisitGecmisi = [{ t, ad, islem, kim, eklenen: [...], cikarilan: [...] }] (en yeni sonda)
// Kalıcıdır: kayıt sayısı sınırı yoktur, hiçbir kayıt silinmez (kim hangi tarihte ne girdi / kaldırdı, sonradan bakılabilsin).
// =====================================================================
const KISIT_GECMIS_SINIRI = null;   // null = sınırsız (eskiden 3000'de kesiliyordu)
const _kisitAnahtari = (c) => JSON.stringify(['day', 'date', 'startDate', 'endDate', 'start', 'end', 'allDay']
    .map(k => (c && c[k] !== undefined && c[k] !== null && c[k] !== '') ? c[k] : null));

/** İki kısıt listesinin farkı */
function kisitFarki(once, sonra) {
    const say = (l) => { const m = new Map(); (l || []).forEach(c => { const k = _kisitAnahtari(c); m.set(k, (m.get(k) || []).concat([c])); }); return m; };
    const a = say(once), b = say(sonra);
    const eklenen = [], cikarilan = [];
    b.forEach((liste, k) => { const fazla = liste.length - ((a.get(k) || []).length); for (let i = 0; i < fazla; i++) eklenen.push(liste[i]); });
    a.forEach((liste, k) => { const fazla = liste.length - ((b.get(k) || []).length); for (let i = 0; i < fazla; i++) cikarilan.push(liste[i]); });
    // Neden (izin, rapor, ders...) de saklanır; eşleştirme anahtarı yalnızca tarih / saat alanlarıdır
    const sade = (c) => { const o = {}; ['day', 'date', 'startDate', 'endDate', 'start', 'end', 'allDay', 'reason', 'neden'].forEach(k => { if (c[k] !== undefined && c[k] !== null && c[k] !== '') o[k] = c[k]; }); return o; };
    return { eklenen: eklenen.map(sade), cikarilan: cikarilan.map(sade) };
}

/** Değişiklik varsa geçmişe yazar; kaydı döndürür (yoksa null) */
function kisitDegisikligiKaydet(ad, once, sonra, islem, kim) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const f = kisitFarki(once, sonra);
    if (!f.eklenen.length && !f.cikarilan.length) return null;
    if (!Array.isArray(db.kisitGecmisi)) db.kisitGecmisi = [];
    if (typeof window !== 'undefined' && window.SilmeKoruma) window.SilmeKoruma.kisitSilindi(ad, f.cikarilan);
    const kayit = { t: new Date().toISOString(), ad, islem, kim: kim || ad, eklenen: f.eklenen, cikarilan: f.cikarilan };
    if (kayit.kim === 'Yönetici') { const y = detectAuditActor('admin').kisi; if (y !== 'Yönetici') kayit.yapan = y; }
    db.kisitGecmisi.push(kayit);
    if (KISIT_GECMIS_SINIRI && db.kisitGecmisi.length > KISIT_GECMIS_SINIRI) db.kisitGecmisi.splice(0, db.kisitGecmisi.length - KISIT_GECMIS_SINIRI);
    return kayit;
}

/** Kişinin (ya da herkesin) son N gündeki kısıt değişiklikleri, en yeni önce */
function kisitGecmisi(ad, gun) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const sinir = gun ? Date.now() - gun * 86400000 : 0;
    return (Array.isArray(db.kisitGecmisi) ? db.kisitGecmisi : [])
        .filter(k => (!ad || k.ad === ad) && Date.parse(k.t) >= sinir).slice().reverse();
}

/** Kısıtın okunur metni: "Her Salı 13:00–14:00", "05.12.2026 tüm gün" */
function kisitOkunur(c) {
    const GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
    const saat = (c.allDay || (!c.start && !c.end)) ? 'tüm gün' : `${c.start || '00:00'}–${c.end || '23:59'}`;
    if (c.day !== undefined && c.day !== null && c.day !== '') return `Her ${GUN[parseInt(c.day, 10)] || '?'} ${saat}`;
    if (c.startDate) return `${formatTarih(c.startDate)} – ${formatTarih(c.endDate)} ${saat}`;
    if (c.date) return `${formatTarih(c.date)} ${saat}`;
    return saat;
}

// =====================================================================
// ❄️ KISIT DONDURMA (toplu atama öncesi)
// Taslak sınav programı varken (ya da yönetici elle dondurduğunda) yeni eklenen haftalık kısıt ve
// programın tarih aralığına düşen yeni özel tarih yönetici onayı ister. Kısıt kaldırmak serbesttir.
// =====================================================================

/** @returns {{ aktif: boolean, neden: string, bas?: string, bit?: string, elle?: boolean }} */
function kisitDondurmaDurumu() {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const elle = db.kisitDondurma && db.kisitDondurma.aktif;
    const taslaklar = (typeof _pendingDrafts === 'function') ? _pendingDrafts() : [];
    if (taslaklar.length) {
        const tarihler = taslaklar.map(e => e.date).filter(Boolean).sort();
        return { aktif: true, elle: !!elle, neden: `Taslak sınav programı var (${taslaklar.length} sınav)`, bas: tarihler[0], bit: tarihler[tarihler.length - 1] };
    }
    if (elle) return { aktif: true, elle: true, neden: db.kisitDondurma.neden || 'Yönetici kısıtları dondurdu' };
    return { aktif: false, neden: '' };
}

/** Haftalık kısıtlarda yeni kapatılan süre var mı? (yalnızca kaldırma/daraltma serbesttir) */
function haftalikEklemeVarMi(once, sonra) {
    const aralik = (l) => {
        const g = {};
        (l || []).forEach(c => {
            if (!c || c.day === undefined || c.day === null || c.day === '') return;
            const tum = c.allDay || (!c.start && !c.end);
            const b = tum ? 0 : timeToMins(c.start || '00:00'), e = tum ? 1440 : ((c.end === '24:00' || c.end === '23:59') ? 1440 : timeToMins(c.end || '23:59'));
            (g[c.day] = g[c.day] || []).push([b, e]);
        });
        return g;
    };
    const a = aralik(once), b = aralik(sonra);
    return Object.keys(b).some(g => b[g].some(([x, y]) => {
        // [x,y] tamamen eski aralıkların birleşimi içinde mi?
        let kalan = [[x, y]];
        (a[g] || []).forEach(([p, q]) => { kalan = kalan.flatMap(([u, v]) => (q <= u || p >= v) ? [[u, v]] : [[u, Math.max(u, p)], [Math.min(v, q), v]].filter(z => z[1] > z[0])); });
        return kalan.length > 0;
    }));
}

/** Yeni özel tarih kısıtı dondurma kapsamında mı? (taslak programın tarih aralığına düşüyorsa; elle dondurmada hep) */
function tarihDondurmaKapsamindaMi(kisit, durum) {
    const d = durum || kisitDondurmaDurumu();
    if (!d.aktif || !kisit) return false;
    if (!d.bas) return true;
    const bas = kisit.startDate || kisit.date, bit = kisit.endDate || kisit.date;
    if (!bas || String(bas).length !== 10) return true;
    return !(bit < d.bas || bas > d.bit);
}

// =====================================================================
// 📆 DÖNEMLİK HAFTALIK KISITLAR
// Haftalık kısıtlar kaydedildikleri akademik dönemle damgalanır (c.donem). Dönem değişince eski
// dönemden kalanlar uyarı olarak gösterilir; silinmez ve atamada uygulanmaya devam eder.
// =====================================================================
function simdikiDonem(now) {
    const engine = (typeof window !== 'undefined' && window.FinalForecastEngine) || (typeof FinalForecastEngine !== 'undefined' ? FinalForecastEngine : null);
    const d = now ? new Date(now) : new Date();
    const gun = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    try { if (engine && engine.getAcademicTerm) { const t = engine.getAcademicTerm(gun); return { key: t.key, ad: t.name || t.key }; } } catch (e) { /* aşağıdaki yedek */ }
    const yil = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
    const ad = d.getMonth() >= 8 || d.getMonth() === 0 ? 'Güz' : (d.getMonth() <= 5 ? 'Bahar' : 'Yaz');
    return { key: `${yil}-${yil + 1}-${ad}`, ad: `${yil}-${yil + 1} ${ad}` };
}

const _yerelGun = (now) => { const d = now ? new Date(now) : new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** '2026-2027-guz' → sıralanabilir sayı; tanınmayan anahtar için null */
function _donemSirasi(key) {
    const m = String(key || '').toLocaleLowerCase('tr-TR').match(/^(\d{4})-\d{4}-(güz|guz|bahar|yaz)$/);
    return m ? Number(m[1]) * 10 + ({ 'güz': 1, guz: 1, bahar: 2, yaz: 3 })[m[2]] : null;
}
/** Akademik takvimdeki dönem kaydı (yoksa null) */
function _takvimDonemi(key) {
    const g = (typeof window !== 'undefined' && window.DonemHazirlik) || (typeof globalThis !== 'undefined' && globalThis.DonemHazirlik) || null;
    return ((g && g.AKADEMIK_TAKVIM && g.AKADEMIK_TAKVIM.terms) || []).find(x => x.id === key) || null;
}
/** Dönemin derslerinin son günü (akademik takvimdeki "Derslerin Sonu"); takvimde yoksa null */
function donemDersBitisi(key) {
    const t = _takvimDonemi(key);
    return t ? t.dersSonu : null;
}
const _dersNedenliHaftalik = (c) => !!c && c.day !== undefined && c.day !== null && c.day !== '' && !!c.donem && (!c.neden || ['ders', 'egitim', 'ps', 'lisansustu'].includes(c.neden));
/**
 * Haftalık ders kısıtı bu sınav tarihinde yok sayılır mı? Kendi döneminin ders aralığı dışında
 * (dersler başlamadan önce ya da son ders gününden itibaren) ders olmadığı için atamayı engellemez.
 */
function dersKisitiGecersizMi(c, tarih) {
    if (!_dersNedenliHaftalik(c)) return false;
    const t = _takvimDonemi(c.donem);
    if (!t || !tarih) return false;
    const gun = String(tarih).slice(0, 10);
    return gun >= t.dersSonu || gun < t.academicFrom;
}
/** Şimdi girilen haftalık kısıt hangi döneme ait? Dersler bittiyse (ya da yazsa) sonraki dönem. */
function haftalikKisitDonemi(now) {
    const key = simdikiDonem(now).key;
    const sira = _donemSirasi(key);
    if (sira === null) return key;
    const yil = Math.floor(sira / 10), tur = sira % 10;
    const bitis = donemDersBitisi(key);
    if (tur === 3) return `${yil + 1}-${yil + 2}-guz`;
    if (!bitis || _yerelGun(now) < bitis) return key;
    return tur === 1 ? `${yil}-${yil + 1}-bahar` : `${yil + 1}-${yil + 2}-guz`;
}
/**
 * Haftalık kısıtı mesai içi (Pzt–Cum 09:00–17:00) ve mesai dışı parçalara böler. Dönem sonunda yalnızca
 * mesai içi parça kalkar / yok sayılır; akşam, sabah erken ve hafta sonu saatleri geçerli kalır.
 */
function mesaiyeGoreBol(c) {
    const gun = Number(c.day);
    if (gun === 0 || gun === 6) return { ic: null, dis: [c] };
    const dk = (t, yoksa) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : yoksa; };
    const saat = (m) => m >= 1440 ? '23:59' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const bas = c.allDay ? 0 : dk(c.start, 0);
    const bit = c.allDay || c.end === '23:59' ? 1440 : dk(c.end, 1440);
    const mb = dk(MESAI_KISIT.BAS), me = dk(MESAI_KISIT.BIT);
    if (Math.max(bas, mb) >= Math.min(bit, me)) return { ic: null, dis: [c] };
    const parca = (b, e) => {
        const k = Object.assign({}, c, { start: saat(b), end: saat(e) });
        delete k.allDay;
        return k;
    };
    const dis = [];
    if (bas < mb) dis.push(parca(bas, mb));
    if (bit > me) dis.push(parca(me, bit));
    return { ic: dis.length ? parca(Math.max(bas, mb), Math.min(bit, me)) : c, dis };
}
/** Sınav tarihinde geçerli kısıtlar: dersi olmayan tarihte ders kısıtının yalnızca mesai dışı parçası kalır */
function tarihteGecerliKisitler(liste, tarih) {
    return (liste || []).flatMap(c => dersKisitiGecersizMi(c, tarih) ? mesaiyeGoreBol(c).dis : [c]);
}
/** Ders kaynaklı haftalık kısıt mı ve döneminin dersleri bitti mi? İzin, sağlık, görev vb. nedenli olanlar kalır. */
function donemiBitenDersKisitiMi(c, now) {
    if (!_dersNedenliHaftalik(c)) return false;
    const bitis = donemDersBitisi(c.donem);
    if (bitis) return _yerelGun(now) >= bitis;
    const eski = _donemSirasi(c.donem), simdi = _donemSirasi(simdikiDonem(now).key);
    return eski !== null && simdi !== null && eski < simdi;
}
/**
 * Dersleri biten dönemin haftalık ders kısıtlarının mesai içi saatlerini kaldırır (DB.haftalikKisitArsivi'nde
 * saklanır); mesai dışı parçalar kalır. Etkilenen kısıt sayısını döndürür. Kayıt/ekran işi çağırana kalır.
 */
function donemiBitenDersKisitlariniKaldir(now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    if (!db || !db.constraints) return 0;
    let sayi = 0;
    Object.keys(db.constraints).forEach(ad => {
        const liste = db.constraints[ad];
        if (!Array.isArray(liste)) return;
        const biten = [];
        const kalan = liste.flatMap(c => {
            if (!donemiBitenDersKisitiMi(c, now)) return [c];
            const { ic, dis } = mesaiyeGoreBol(c);
            if (!ic) return dis;
            biten.push(ic);
            return dis;
        });
        if (!biten.length) return;
        if (typeof kisitDegisikligiKaydet === 'function') kisitDegisikligiKaydet(ad, liste, kalan, 'Dönem bitti: mesai içi haftalık ders kısıtları otomatik kaldırıldı', 'Sistem');
        db.constraints[ad] = kalan;
        if (!db.haftalikKisitArsivi || typeof db.haftalikKisitArsivi !== 'object') db.haftalikKisitArsivi = {};
        const arsivT = (now ? new Date(now) : new Date()).toISOString();
        db.haftalikKisitArsivi[ad] = (db.haftalikKisitArsivi[ad] || []).concat(biten.map(c => Object.assign({}, c, { arsivT })));
        sayi += biten.length;
    });
    return sayi;
}

/** Damgasız haftalık kısıtları bu dönemle damgalar (ilk geçiş). Değişen kişi sayısını döndürür. */
function haftalikKisitlariDamgala(now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    if (!db || !db.constraints) return 0;
    const donem = haftalikKisitDonemi(now);
    let sayi = 0;
    Object.keys(db.constraints).forEach(ad => {
        let degisti = false;
        (db.constraints[ad] || []).forEach(c => {
            if (c && c.day !== undefined && c.day !== null && c.day !== '' && !c.donem) { c.donem = donem; degisti = true; }
        });
        if (degisti) sayi++;
    });
    return sayi;
}

/** Kişinin eski dönemden kalan haftalık kısıtları */
function eskiDonemHaftalik(ad, now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const donem = simdikiDonem(now).key;
    return ((db.constraints || {})[ad] || []).filter(c => c && c.day !== undefined && c.day !== null && c.day !== '' && c.donem && c.donem !== donem && c.donem !== haftalikKisitDonemi(now));
}

// =====================================================================
// 🎌 RESMÎ TATİLLER
// DB.resmiTatiller = [{ tarih: 'YYYY-AA-GG', ad }] (yönetici girer). Tatil günü:
//   - puanlamada hafta sonu katsayısı alır
//   - yıllık özel gün kotasında sayılmaz
// =====================================================================
const SABIT_MILLI_TATILLER = [
    ['01-01', 'Yılbaşı'], ['04-23', 'Ulusal Egemenlik ve Çocuk Bayramı'], ['05-01', 'Emek ve Dayanışma Günü'],
    ['05-19', 'Atatürk\'ü Anma, Gençlik ve Spor Bayramı'], ['07-15', 'Demokrasi ve Millî Birlik Günü'],
    ['08-30', 'Zafer Bayramı'], ['10-29', 'Cumhuriyet Bayramı']
];
let _tatilOnbellek = { kaynak: null, uzunluk: -1, harita: null };
function _tatilHaritasi() {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    const liste = (db && Array.isArray(db.resmiTatiller)) ? db.resmiTatiller : [];
    if (_tatilOnbellek.kaynak === liste && _tatilOnbellek.uzunluk === liste.length) return _tatilOnbellek.harita;
    const h = new Map();
    liste.forEach(t => { if (t && t.tarih) h.set(String(t.tarih).slice(0, 10), t); });
    _tatilOnbellek = { kaynak: liste, uzunluk: liste.length, harita: h };
    return h;
}
/** Tarih resmî tatil mi? (Date ya da 'YYYY-AA-GG'); tatil kaydını ya da null döndürür */
function resmiTatilMi(tarih) {
    let k = tarih;
    if (tarih instanceof Date) k = `${tarih.getFullYear()}-${String(tarih.getMonth() + 1).padStart(2, '0')}-${String(tarih.getDate()).padStart(2, '0')}`;
    return _tatilHaritasi().get(String(k).slice(0, 10)) || null;
}
/** Puanlamada hafta sonu sayılır mı? (Cumartesi, Pazar ya da resmî tatil) */
function haftaSonuVeyaTatil(tarih) {
    const g = tarih.getDay();
    return g === 0 || g === 6 || !!resmiTatilMi(tarih);
}
/** Sabit millî tatilleri o yıl için ekler (var olanları tekrarlamaz); eklenen sayısını döndürür */
function sabitTatilleriEkle(yil) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    if (!Array.isArray(db.resmiTatiller)) db.resmiTatiller = [];
    let n = 0;
    SABIT_MILLI_TATILLER.forEach(([ag, ad]) => {
        const tarih = `${yil}-${ag}`;
        if (!db.resmiTatiller.some(t => t.tarih === tarih)) { db.resmiTatiller.push({ tarih, ad }); n++; }
    });
    db.resmiTatiller.sort((a, b) => String(a.tarih).localeCompare(String(b.tarih)));
    return n;
}
/**
 * GTÜ 2026-2027 akademik takviminde yazan resmî tatiller (gtu.edu.tr/icerik/1318/436/akademik-takvim.aspx,
 * son güncelleme 28 Ağustos 2026). Dinî bayramlar takvimden alınmıştır; arife yarım günleri eklenmez.
 */
const GTU_TAKVIM_TATILLERI = {
    '2026-2027': [
        ['2026-10-29', 'Cumhuriyet Bayramı'], ['2027-01-01', 'Yılbaşı'],
        ['2027-03-09', 'Ramazan Bayramı 1. gün'], ['2027-03-10', 'Ramazan Bayramı 2. gün'], ['2027-03-11', 'Ramazan Bayramı 3. gün'],
        ['2027-04-23', 'Ulusal Egemenlik ve Çocuk Bayramı'], ['2027-05-01', 'Emek ve Dayanışma Günü'],
        ['2027-05-16', 'Kurban Bayramı 1. gün'], ['2027-05-17', 'Kurban Bayramı 2. gün'], ['2027-05-18', 'Kurban Bayramı 3. gün'],
        ['2027-05-19', 'Kurban Bayramı 4. gün · Atatürk\'ü Anma, Gençlik ve Spor Bayramı'],
        ['2027-07-15', 'Demokrasi ve Millî Birlik Günü'], ['2027-08-30', 'Zafer Bayramı']
    ]
};
/** Akademik takvimdeki tatilleri ekler (var olan tarihleri tekrarlamaz); eklenen sayısını döndürür */
function takvimTatilleriniEkle(akademikYil) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const liste = GTU_TAKVIM_TATILLERI[akademikYil];
    if (!liste) return 0;
    if (!Array.isArray(db.resmiTatiller)) db.resmiTatiller = [];
    let n = 0;
    liste.forEach(([tarih, ad]) => {
        if (!db.resmiTatiller.some(t => t.tarih === tarih)) { db.resmiTatiller.push({ tarih, ad, kaynak: `GTÜ ${akademikYil} akademik takvimi` }); n++; }
    });
    db.resmiTatiller.sort((a, b) => String(a.tarih).localeCompare(String(b.tarih)));
    return n;
}
if (typeof window !== 'undefined') {
    Object.assign(window, { kisitFarki, kisitDegisikligiKaydet, kisitGecmisi, kisitOkunur, kisitDondurmaDurumu, haftalikEklemeVarMi,
        tarihDondurmaKapsamindaMi, simdikiDonem, haftalikKisitDonemi, donemDersBitisi, dersKisitiGecersizMi, donemiBitenDersKisitlariniKaldir, haftalikKisitlariDamgala, eskiDonemHaftalik, resmiTatilMi, haftaSonuVeyaTatil, sabitTatilleriEkle,
        takvimTatilleriniEkle, GTU_TAKVIM_TATILLERI });
}

/**
 * Yeni personelin başlangıç (taban) puanı: aktif gözetmenlerin şu anki en düşük sınav gözetmenliği puanı.
 * (0 ile başlayan yeni kişi, binlerce puan yetişene kadar neredeyse bütün yeni görevleri alırdı.)
 */
function yeniPersonelBaslangicPuani() {
    const havuz = getActiveProctorStaff(DB.staff || []).filter(s => (s.totalScore || 0) > 0);
    if (!havuz.length) return 0;
    return Math.round(Math.min(...havuz.map(s => s.totalScore || 0)) * 10) / 10;
}
if (typeof window !== 'undefined') window.yeniPersonelBaslangicPuani = yeniPersonelBaslangicPuani;

/** DB'deki zamanı geçmiş kısıtları siler; silinen sayısını döndürür (kayıt/ekran işi çağırana kalır) */
function zamaniGecmisKisitlariSil(now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    if (!db || !db.constraints) return 0;
    let deletedCount = 0;
    const nowMs = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now());
    for (const staffName in db.constraints) {
        const list = db.constraints[staffName];
        if (!Array.isArray(list)) continue;
        const gecen = list.filter(c => kisitSuresiGectiMi(c, now));
        if (!gecen.length) continue;
        deletedCount += gecen.length;
        db.constraints[staffName] = list.filter(c => !kisitSuresiGectiMi(c, now));
        // Silinmez, arşive taşınır ve arşivde KALICI olarak durur (yıl sınırı yok): atamayı etkilemez,
        // Kısıt Takvimi'nde geçmiş günlerde görünür, dönem kotasında sayılır
        if (!db.kisitArsivi || typeof db.kisitArsivi !== 'object') db.kisitArsivi = {};
        const arsiv = Array.isArray(db.kisitArsivi[staffName]) ? db.kisitArsivi[staffName] : [];
        gecen.forEach(c => arsiv.push(Object.assign({}, c, { arsivT: new Date(nowMs).toISOString() })));
        db.kisitArsivi[staffName] = arsiv;
    }
    return deletedCount;
}
if (typeof window !== 'undefined') window.zamaniGecmisKisitlariSil = zamaniGecmisKisitlariSil;

/**
 * Sınav aktif mi? ("Sınavlar → Aktif Sınavlar" sekmesiyle aynı tanım: bitişi henüz geçmemiş)
 * Bitiş = başlangıç + süre (süre yoksa 60 dk). Taslak sınavlar aktif sayılmaz.
 */
function aktifSinavMi(ex, now) {
    if (!ex || ex.isDraft) return false;
    const nowMs = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now());
    const bas = getSafeDate(ex.date || '', ex.time || '00:00');
    if (!bas || isNaN(bas.getTime())) return false;
    return bas.getTime() + (parseInt(ex.duration, 10) || 60) * 60000 >= nowMs;
}
if (typeof window !== 'undefined') window.aktifSinavMi = aktifSinavMi;

/**
 * Sınav, verilen andan SONRA mı başlıyor? (gönderim anından itibaren gelecek görev)
 * Şu an sürmekte olan ya da bitmiş sınavlar dahil değildir. Taslaklar dahil değildir.
 */
function sonrakiSinavMi(ex, now) {
    if (!ex || ex.isDraft) return false;
    const nowMs = now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now());
    const bas = getSafeDate(ex.date || '', ex.time || '00:00');
    if (!bas || isNaN(bas.getTime())) return false;
    return bas.getTime() >= nowMs;
}
if (typeof window !== 'undefined') window.sonrakiSinavMi = sonrakiSinavMi;

/**
 * Toplu sınav programı paylaşımına (PDF + e-posta) girecek sınavlar:
 * paylaşımın yapıldığı andan itibaren başlayacak sınavlar.
 */
function paylasilacakSinavlar(now) {
    const db = (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    const list = (db && Array.isArray(db.exams)) ? db.exams : [];
    return list.filter(ex => !ex.yonetimeOzel && sonrakiSinavMi(ex, now));
}
if (typeof window !== 'undefined') window.paylasilacakSinavlar = paylasilacakSinavlar;

/**
 * Zamanı geçmiş kısıtları siler (tek tanım; app.js'teki kopya kaldırıldı).
 * silent=true: otomatik temizlik (açılış, 10 dk'da bir). silent=false: "🧹 Tarihi Geçenleri Temizle" düğmesi (onay sorar).
 */
function cleanExpiredConstraints(silent = true) {
    if (!window.DB || !DB.constraints) return 0;
    if (!silent && typeof confirm === 'function' && !confirm("Tarihi geçmiş tüm kısıtlar silinecek. Emin misiniz?")) return 0;

    const tarihiGecen = zamaniGecmisKisitlariSil(new Date());
    const donemBiten = donemiBitenDersKisitlariniKaldir(new Date());
    const deletedCount = tarihiGecen + donemBiten;
    // Damgasız haftalık kısıtlara bu dönemi yaz (yalnızca alan eklenir; dönem değişince uyarı için)
    const damgalanan = haftalikKisitlariDamgala(new Date());
    if (damgalanan > 0 && deletedCount === 0 && typeof saveToLocalStorage === 'function') saveToLocalStorage();

    if (deletedCount > 0) {
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof renderConstraintsPage === 'function') renderConstraintsPage();
        // Profildeki "Kısıt Ayarlarım" listesi açıksa o da yenilensin
        const profilKisitTablosu = (typeof document !== 'undefined' && document.querySelector) ? document.querySelector('#profile-table-constraints tbody') : null;
        if (profilKisitTablosu && profilKisitTablosu.offsetParent !== null && typeof renderProfileConstraints === 'function') renderProfileConstraints();
        if (typeof logAction === 'function') logAction('system', 'Kısıt Temizliği', `${deletedCount} adet tarihi geçmiş kısıt arşive taşındı.`);
        if (!silent && typeof showToast === 'function') showToast(`${deletedCount} adet tarihi geçmiş kısıt arşive taşındı.`, "success");
    } else {
        if (!silent && typeof showToast === 'function') showToast("Tarihi geçmiş kısıt bulunamadı.", "info");
    }
    return deletedCount;
}
window.cleanExpiredConstraints = cleanExpiredConstraints;

/**
 * GÜVENLİ HASH FONKSİYONU (SHA-256)
 * Şifreler istemcide hiçbir zaman düz metin (plain text) olarak karşılaştırılmaz veya saklanmaz.
 */
async function hashSHA256(text) {
    if (!text) return '';
    try {
        const msgBuffer = new TextEncoder().encode(String(text).trim());
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
        let hash = 0;
        const str = String(text).trim();
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash |= 0;
        }
        return 'fb_' + String(hash);
    }
}
window.hashSHA256 = hashSHA256;

// Yetkili SHA-256 Hash Değerleri (Plaintext şifreler kodda saklanmaz)
const AUTH_HASHES = {
    ADMIN_HASHES: [
        '2c5d6078956f040e48eeb3e68e24deaeae547eff39fa8bc358d7ae02dbc8ab65',
        '59caf0c6e12e7ca1b7524a8c3d76fb326a77e1a0a6e9f2a0b50c5053232885a3',
        'f01067db8f520b1b1f84e73c23d298c2de9f541ec78d852eb2fa7128d0956c5e',
        '034dd20743d3d63b36752ae302c295ef95a778e22626b00c18bd388151d26bc6',
        'b8e411d15dd5e2034aa6cce8319d2acb48da5a601081e3cef6207f9cb5cbcf68',
        '03ebcf04e0f3585edf3ea149adc12c5181b9b8a1ca7a37f51e735792c6c02c0d'
    ],
    PROCTOR_HASH: '529c6b49c165be870c4fc86cc679928cc32565286a8aa07b31e87bb298cbe408',
    PROCTOR_HASHES: [
        '529c6b49c165be870c4fc86cc679928cc32565286a8aa07b31e87bb298cbe408',
        '221f8b67369a26ea9c9efbf108a4b5022695f90f90f6cec854d128330f51e8bf'
    ]
};
window.AUTH_HASHES = AUTH_HASHES;

/**
 * SİSTEM VE VERİ BÜTÜNLÜĞÜ DOĞRULAMA MOTORU (Data Integrity Validator)
 * Veritabanındaki tüm kayıtları denetler:
 * 1. Çifte Görev Çakışması (Aynı anda 2 sınavda olma)
 * 2. Kısıt & Ders Çakışması (Haftalık ders saatinde sınav atanması)
 * 3. Puan ve Aritmetik Bütünlük (Taban + Sınav puanları tutarlılığı)
 * 4. Şema, Eksik / Yetim ID Kontrolleri
 */
function validateDatabaseIntegrity(targetDB = null) {
    const db = targetDB || window.DB;
    const report = {
        isValid: true,
        checkedAt: new Date().toISOString(),
        examCount: 0,
        staffCount: 0,
        doubleBookings: [],
        constraintClashes: [],
        scoreMismatches: [],
        unassignedExams: [],
        invalidProctorIds: [],
        healthScore: 100
    };

    if (!db || !Array.isArray(db.staff) || !Array.isArray(db.exams)) {
        report.isValid = false;
        report.healthScore = 0;
        return report;
    }

    report.examCount = db.exams.length;
    report.staffCount = db.staff.length;

    const staffMap = {};
    db.staff.forEach(s => { staffMap[String(s.id)] = s; });

    // 1. Çakışma ve Yetim Gözetmen Kontrolü
    const dayExamMap = {};
    db.exams.forEach(ex => {
        const d = ex.date;
        if (!d) return;
        if (!dayExamMap[d]) dayExamMap[d] = [];
        dayExamMap[d].push(ex);

        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        if (pIds.length === 0 && !ex.gozetmenGerekmez) {
            report.unassignedExams.push({
                examId: ex.id,
                name: ex.name,
                date: ex.date,
                time: ex.time
            });
        }
        pIds.forEach(pid => {
            if (!staffMap[String(pid)]) {
                report.invalidProctorIds.push({
                    examId: ex.id,
                    examName: ex.name,
                    invalidId: pid
                });
            }
        });
    });

    // Günlük sınav çakışma taraması
    Object.keys(dayExamMap).forEach(d => {
        const dExams = dayExamMap[d];
        for (let i = 0; i < dExams.length; i++) {
            const e1 = dExams[i];
            const s1 = timeToMins(e1.time);
            const e1End = s1 + (parseInt(e1.duration) || 60);
            const p1 = (e1.proctorIds || (e1.proctorId ? [e1.proctorId] : [])).map(String);

            for (let j = i + 1; j < dExams.length; j++) {
                const e2 = dExams[j];
                const s2 = timeToMins(e2.time);
                const e2End = s2 + (parseInt(e2.duration) || 60);
                const p2 = (e2.proctorIds || (e2.proctorId ? [e2.proctorId] : [])).map(String);

                if (s1 < e2End && e1End > s2) {
                    const common = p1.filter(id => p2.includes(id));
                    common.forEach(cId => {
                        const sObj = staffMap[cId];
                        report.doubleBookings.push({
                            staffName: sObj ? sObj.name : `ID: ${cId}`,
                            date: d,
                            exam1: `${e1.name} (${e1.time})`,
                            exam2: `${e2.name} (${e2.time})`
                        });
                    });
                }
            }
        }
    });

    // 2. Kısıt & Ders Çakışması Kontrolü (Güz 2026-2027 Dönemi İçin)
    const dayNames = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
    db.exams.forEach(ex => {
        if (!ex.date || !ex.time) return;
        const examDate = getSafeDate(ex.date, ex.time);
        if (isNaN(examDate.getTime())) return;
        
        // Sadece güncel/gelecek veya Eylül 2026 sonrası sınavlar için haftalık ders kısıtlarını kontrol et
        const isCurrentOrFall = ex.date >= '2026-09-01';
        const dayOfWeek = examDate.getDay();
        const sMin = timeToMins(ex.time);
        const eMin = sMin + (parseInt(ex.duration) || 60);
        const pIds = (ex.proctorIds || (ex.proctorId ? [ex.proctorId] : [])).map(String);

        pIds.forEach(pid => {
            const sObj = staffMap[pid];
            if (!sObj) return;
            const cList = (typeof getConstraintsForStaff === 'function') ? getConstraintsForStaff(sObj.name) : ((db.constraints && db.constraints[sObj.name]) || []);
            tarihteGecerliKisitler(cList, ex.date).forEach(c => {
                let isClash = false;
                let constraintDesc = '';

                if (c.day !== undefined && isCurrentOrFall && parseInt(c.day) === dayOfWeek) {
                    const cs = c.start ? timeToMins(c.start) : 0;
                    const ce = c.end ? timeToMins(c.end) : 1440;
                    if (sMin < ce && eMin > cs) {
                        isClash = true;
                        constraintDesc = `${dayNames[dayOfWeek]} ${c.start || '00:00'}-${c.end || '23:59'}`;
                    }
                } else if (c.date) {
                    const parts = ex.date.split('-');
                    const mmDd = parts.length === 3 ? `${parts[1]}-${parts[2]}` : '';
                    if (c.date === ex.date || c.date === mmDd || (c.date.length === 5 && mmDd === c.date) || (c.date.length === 10 && ex.date === c.date)) {
                        const isAllDay = c.allDay || (!c.start && !c.end) || (c.start === "00:00" && (c.end === "23:59" || c.end === "24:00" || c.end === "23:30"));
                        if (isAllDay) {
                            isClash = true;
                            constraintDesc = `Özel Tarih (${formatTarih(c.date)} Tüm Gün)`;
                        } else {
                            const cs = c.start ? timeToMins(c.start) : 0;
                            const ce = c.end ? timeToMins(c.end) : 1440;
                            if (sMin < ce && eMin > cs) {
                                isClash = true;
                                constraintDesc = `Özel Tarih (${formatTarih(c.date)} ${c.start || '00:00'}-${c.end || '23:59'})`;
                            }
                        }
                    }
                } else if (c.startDate && c.endDate) {
                    if (ex.date >= c.startDate && ex.date <= c.endDate) {
                        const isAllDay = c.allDay || (!c.start && !c.end) || (c.start === "00:00" && (c.end === "23:59" || c.end === "24:00" || c.end === "23:30"));
                        if (isAllDay) {
                            isClash = true;
                            constraintDesc = `Tarih Aralığı (${formatTarih(c.startDate)}/${formatTarih(c.endDate)} Tüm Gün)`;
                        } else {
                            const cs = c.start ? timeToMins(c.start) : 0;
                            const ce = c.end ? timeToMins(c.end) : 1440;
                            if (sMin < ce && eMin > cs) {
                                isClash = true;
                                constraintDesc = `Tarih Aralığı (${formatTarih(c.startDate)}/${formatTarih(c.endDate)} ${c.start || '00:00'}-${c.end || '23:59'})`;
                            }
                        }
                    }
                }

                if (isClash) {
                    report.constraintClashes.push({
                        staffName: sObj.name,
                        examName: ex.name,
                        date: ex.date,
                        time: ex.time,
                        constraint: constraintDesc
                    });
                }
            });
        });
    });

    // 3. Puan ve Aritmetik Bütünlük Kontrolü
    const computedScores = {};
    const computedTasks = {};
    db.staff.forEach(s => {
        computedScores[String(s.id)] = parseFloat((s.baseScore || 0).toFixed(2));
        computedTasks[String(s.id)] = 0;
    });

    puanSinavlari(db).forEach(ex => {
        const score = parseFloat(ex.score) || 0;
        const isNon = shouldCountAsNonExam(ex);
        if (!isNon) {
            const pIds = (ex.proctorIds || (ex.proctorId ? [ex.proctorId] : [])).map(String);
            pIds.forEach(pid => {
                if (computedScores[pid] !== undefined) {
                    computedScores[pid] = parseFloat((computedScores[pid] + score).toFixed(2));
                    computedTasks[pid] += 1;
                }
            });
        }
    });

    db.staff.forEach(s => {
        const recorded = parseFloat((s.totalScore || 0).toFixed(1));
        const computed = parseFloat((computedScores[String(s.id)] || 0).toFixed(1));
        if (Math.abs(recorded - computed) > 0.1) {
            report.scoreMismatches.push({
                staffName: s.name,
                recorded: recorded,
                computed: computed,
                diff: parseFloat((recorded - computed).toFixed(1))
            });
        }
    });

    // Sağlık Puanı Hesabı
    let penalty = 0;
    penalty += report.doubleBookings.length * 20;
    penalty += report.scoreMismatches.length * 15;
    penalty += report.constraintClashes.length * 5;
    penalty += report.invalidProctorIds.length * 10;
    report.healthScore = Math.max(0, 100 - penalty);
    report.isValid = (report.doubleBookings.length === 0 && report.scoreMismatches.length === 0 && report.invalidProctorIds.length === 0);

    return report;
}
window.validateDatabaseIntegrity = validateDatabaseIntegrity;

/**
 * OTOMATİK VERİ VE SAĞLIK ONARIMI (Auto Fix Engine)
 */
function fixDatabaseIntegrity() {
    console.log("🛠️ Veri bütünlüğü onarım motoru başlatılıyor...");
    
    // 1. Tarihi geçmiş kısıtları temizle
    cleanExpiredConstraints(true);

    // 2. Tüm puanları ve görev sayılarını 100% matematiksel doğrulukla yeniden senkronize et
    recalculateAllScores();

    // 3. Veritabanını yerel ve bulut olarak güvenle kaydet
    saveToLocalStorage();
    saveAutoSnapshot(DB, 'Bütünlük Onarımı');
    
    const newReport = validateDatabaseIntegrity();
    logAction('admin', 'Bütünlük Onarımı', `Sistem bütünlüğü otomatik onarıldı. Sağlık Puanı: %${newReport.healthScore}`);
    return newReport;
}
window.fixDatabaseIntegrity = fixDatabaseIntegrity;

function getConstraintsForStaff(staffName) {
    const cMap = (typeof window !== 'undefined' && window.DB && window.DB.constraints)
        ? window.DB.constraints
        : ((typeof DB !== 'undefined' && DB && DB.constraints)
            ? DB.constraints
            : ((typeof PROCTOR_CONSTRAINTS !== 'undefined') ? PROCTOR_CONSTRAINTS : {}));
    if (!cMap || !staffName) return [];
    if (cMap[staffName]) return cMap[staffName];
    
    const normalize = (name) => {
        return (name || '')
            .replace(/Prof\.\s*Dr\./gi, '')
            .replace(/Doç\.\s*Dr\./gi, '')
            .replace(/Dr\.\s*Öğr\.\s*Üyesi/gi, '')
            .replace(/Arş\.\s*Gör\./gi, '')
            .replace(/Dr\./gi, '')
            .replace(/Öğr\.Gör\./gi, '')
            .trim()
            .toLocaleLowerCase('tr')
            .replace(/ç/g, 'c')
            .replace(/ğ/g, 'g')
            .replace(/ı/g, 'i')
            .replace(/ö/g, 'o')
            .replace(/ş/g, 's')
            .replace(/ü/g, 'u')
            .replace(/\s+/g, ' ');
    };

    const target = normalize(staffName);
    for (const key of Object.keys(cMap)) {
        if (normalize(key) === target) {
            return cMap[key] || [];
        }
    }
    return [];
}
window.getConstraintsForStaff = getConstraintsForStaff;

/** Kısıt ile sınav arasında bulunması gereken en az süre (dakika) */
const KISIT_PAY_DK = 30;

function isAvailable(staffName, dateStr, timeStr, duration) {
    const constraints = getConstraintsForStaff(staffName);
    if (!constraints || constraints.length === 0) return true;
    if (!dateStr || !timeStr) return true;

    // Timezone safe local date parsing
    const parts = String(dateStr).split('-');
    if (parts.length < 3) return true;
    const examYear = parseInt(parts[0], 10);
    const examMonth = parseInt(parts[1], 10);
    const examDay = parseInt(parts[2], 10);
    const examDate = new Date(examYear, examMonth - 1, examDay);
    const dayOfWeek = examDate.getDay();
    const mm = String(examMonth).padStart(2, '0');
    const dd = String(examDay).padStart(2, '0');
    const matchDateStr = `${mm}-${dd}`;
    const isoDateStr = `${examYear}-${mm}-${dd}`;

    const examStart = timeToMins(timeStr);
    const examEnd = examStart + (parseInt(duration, 10) || 60);

    for (const c of tarihteGecerliKisitler(constraints, isoDateStr)) {
        let isDayMatch = (c.day !== undefined && parseInt(c.day, 10) === dayOfWeek);
        
        let isDateMatch = false;
        if (c.date) {
            const cDateStr = String(c.date).trim();
            if (cDateStr === isoDateStr || cDateStr === matchDateStr || cDateStr === String(dateStr).trim()) {
                isDateMatch = true;
            } else if (cDateStr.length === 5 && matchDateStr === cDateStr) {
                isDateMatch = true;
            } else if (cDateStr.length === 10 && isoDateStr === cDateStr) {
                isDateMatch = true;
            }
        }

        let isDaterangeMatch = false;
        if (c.startDate && c.endDate) {
            const startParts = String(c.startDate).split('-');
            const endParts = String(c.endDate).split('-');
            if (startParts.length === 3 && endParts.length === 3) {
                const startD = new Date(parseInt(startParts[0], 10), parseInt(startParts[1], 10) - 1, parseInt(startParts[2], 10), 0, 0, 0);
                const endD = new Date(parseInt(endParts[0], 10), parseInt(endParts[1], 10) - 1, parseInt(endParts[2], 10), 23, 59, 59, 999);
                if (examDate >= startD && examDate <= endD) {
                    isDaterangeMatch = true;
                }
            } else if (String(dateStr).trim() >= String(c.startDate).trim() && String(dateStr).trim() <= String(c.endDate).trim()) {
                isDaterangeMatch = true;
            }
        }
        
        if (isDayMatch || isDateMatch || isDaterangeMatch) {
            // Tam gün kısıt kontrolü (allDay bayrağı, saat girilmemiş olması veya 00:00-23:59 olması)
            const isAllDay = c.allDay || (!c.start && !c.end) || 
                (c.start === "00:00" && (c.end === "23:59" || c.end === "24:00" || c.end === "23:30"));

            if (isAllDay) {
                return false;
            }

            const constraintStart = c.start ? timeToMins(c.start) : 0;
            const constraintEnd = c.end ? timeToMins(c.end) : 1440;
            
            // Çakışma kontrolü: kişinin dersten sınava (ve sınavdan derse) yetişebilmesi için iki yanda da pay bırakılır
            if (examStart < constraintEnd + KISIT_PAY_DK && examEnd > constraintStart - KISIT_PAY_DK) {
                return false;
            }
        }
    }
    return true;
}
window.isAvailable = isAvailable;

/**
 * Gözetmen Müsaitlik (Esneklik) Puanı (0-100) = 100 − mesai içi kısıt yüzdesi.
 * Mesai: Pzt–Cum 09:00–17:00, haftada 40 saat (MESAI_KISIT); sınava girilemeyen süre
 * (kısıtın denk geldiği sınav saatleri, sınav sığmayan boşluklar) dahil — Kısıt Ayarlarım'daki yüzdeyle aynı hesap.
 */
function calculateAvailabilityScore(staffId) {
    const staff = DB.staff.find(s => s.id === staffId);
    if (!staff) return 0;
    const constraints = getConstraintsForStaff(staff.name);
    if (!constraints || constraints.length === 0) return 100;
    const kisitYuzde = mesaiYuzdesi(mesaiEtkinKisitDakika(constraints));
    return Math.max(0, Math.min(100, Math.round(100 - kisitYuzde)));
}

/**
 * İstatistikler: görev gelme olasılıkları (0-100)
 *   genel: dönemin kalan sınav oturumlarının yüzde kaçına girebiliyor (tüm kısıtlar: akşam, hafta sonu, izin dahil)
 *   mesai: Pzt–Cum 09:00–17:00 (40 saat) yüzde kaçında müsait (= 100 − mesai içi kısıt yüzdesi)
 */
function gorevGelmeOlasiliklari(staffId) {
    let genel = 100;
    try {
        const f = (typeof getFutureBalanceMap === 'function') ? getFutureBalanceMap()[String(staffId)] : null;
        if (f && f.oturum) genel = Math.round((f.oran === undefined ? 1 : f.oran) * 100);
    } catch (e) { /* hesaplanamazsa %100 */ }
    return { genel: Math.max(0, Math.min(100, genel)), mesai: calculateAvailabilityScore(staffId) };
}
if (typeof window !== 'undefined') window.gorevGelmeOlasiliklari = gorevGelmeOlasiliklari;

/**
 * İsme göre cinsiyet tahmini yapar
 */
function predictGender(name) {
    if (!name) return 'Belirtilmemiş';
    const lowerName = name.toLowerCase();
    
    const femaleNames = ['ayşe', 'fatma', 'saliha', 'çağla', 'cansu', 'ezgi', 'aysel', 'aslıhan', 'şeyma', 'nursel', 'gülden', 'feray', 'roghayeh', 'ayten', 'ışıl', 'hülya', 'gülşen', 'tuğba', 'samire', 'sibel', 'zeynep', 'begüm', 'sultan', 'yasemin', 'büşra', 'eda'];
    for (const fName of femaleNames) {
        if (lowerName.includes(fName)) return 'Kadın';
    }
    
    const maleNames = ['oğuzhan', 'serdal', 'serkan', 'ömer', 'yasin', 'muhammed', 'mustafa', 'nuri', 'oğul', 'mansur', 'emil', 'coşkun', 'selçuk', 'hadi', 'keremcan', 'murat', 'fatih', 'orkun', 'yılmaz'];
    for (const mName of maleNames) {
        if (lowerName.includes(mName)) return 'Erkek';
    }
    
    return 'Belirtilmemiş';
}

/**
 * Bir gözetmenin o saatte hem kısıt hem de mevcut sınavlar açısından gerçekten boş olup olmadığını kontrol et
 */
function isProctorTrulyFree(staffId, date, time, duration, ignoreExamId = null, isNonExam = false, examName = "", examCtx = null) {
    const staff = DB.staff.find(s => s.id === staffId);
    if (!staff) return false;

    // 1. Kısıt kontrolü
    if (!isAvailable(staff.name, date, time, duration)) return false;

    // 1b. Ek uygunluk (yalnızca sınav bilgisi verilen öneri/otomatik atama akışlarında)
    if (examCtx && typeof window !== 'undefined' && window.AtamaDestek &&
        !window.AtamaDestek.uygunMu(staff, Object.assign({}, examCtx, { date, time, duration }), { ayrilan: examCtx.ayrilan })) {
        return false;
    }

    // 2. Mevcut sınavlarla çakışma kontrolü (15 dk buffer)
    const start = getSafeDate(date, time);
    const end = new Date(start.getTime() + (duration + 15) * 60000);

    const hasConflict = DB.exams.some(ex => {
        // Eğer bir examen düzenleniyorsa, o exameni çakışma kontrolünden muaf tut
        if (ignoreExamId && String(ex.id) === String(ignoreExamId)) return false;
        
        // Multi-proctor desteği için hem proctorId hem proctorIds kontrolü
        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        if (!pIds.includes(staffId)) return false;
        if (ex.date !== date) return false;

        const exStart = getSafeDate(ex.date, ex.time);
        const exEnd = new Date(exStart.getTime() + (ex.duration + 15) * 60000);
        return (start < exEnd && end > exStart);
    });

    if (hasConflict) return false;

    // 3. Cuma Namazı Kısıtı (Cuma günü 12:30-14:00 arası erkeklere atama yapılmaz)
    const isFriday = new Date(date).getDay() === 5;
    const gender = staff.gender || predictGender(staff.name);
    if (isFriday && gender === 'Erkek') {
        const startMins = timeToMins(time);
        const endMins = startMins + duration;
        const pStart = timeToMins("12:30");
        const pEnd = timeToMins("14:00");
        if (startMins < pEnd && endMins > pStart) {
            return false;
        }
    }

    // 4. Sınav Dışı Görev Tekrarı Kısıtı
    if (isNonExam && examName) {
        const hasSameNonExam = puanSinavlari().some(ex => {
            if (ignoreExamId && String(ex.id) === String(ignoreExamId)) return false;
            if (!shouldCountAsNonExam(ex)) return false;
            if (ex.name !== examName) return false;
            const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
            return pIds.includes(staffId);
        });
        if (hasSameNonExam) return false;
    }

    return true;
}

/**
 * Akıllı Atama Asistanı için Gözetmen Önerileri Listesi oluştur
 */
function _examCtxFor(ignoreExamId, examCtx) {
    if (examCtx) return examCtx;
    if (ignoreExamId == null || ignoreExamId === '') return null;
    return (DB.exams || []).find(e => String(e.id) === String(ignoreExamId)) || null;
}

function getRecommendedProctors(dateStr, timeStr, duration, ignoreExamId = null, isNonExam = false, examName = "", examCtx = null) {
    if (!dateStr || !timeStr || DB.staff.length === 0) return [];
    const ctx = _examCtxFor(ignoreExamId, examCtx);
    // Bu sınava zaten eklenmiş gözetmenler önerilmez (formdaki güncel liste ya da kayıtlı sınav)
    const alreadyOn = new Set(((ctx && ctx.proctorIds) || []).map(String));
    const available = DB.staff.filter(s => !alreadyOn.has(String(s.id)) &&
        isProctorTrulyFree(s.id, dateStr, timeStr, duration, ignoreExamId, isNonExam, examName, ctx));
    if (available.length === 0) return [];

    // Sıralama: dönem sonu beklenen puan − nadirlik payı (sınav dışı görevlerde bugünkü puana göre)
    // Takvimde olmayan sınav için hesap, sınav takvime girmiş gibi yapılır (bkz. adayIcinGelecekHaritasi)
    const fut = isNonExam ? null : adayIcinGelecekHaritasi(dateStr, timeStr, duration, ctx);
    const gorevPuani = calculateScore(getSafeDate(dateStr, timeStr), parseFloat(duration) || 60);
    const key = (s) => fut ? atamaSiraDegeri(s, fut, gorevPuani) : (s.totalScore || 0);
    const avgScore = DB.staff.reduce((a, b) => a + (b.totalScore || 0), 0) / (DB.staff.length || 1);
    return available.map(s => {
        const score = s.totalScore || 0;
        const tasks = s.taskCount || 0;
        const minReached = tasks >= GLOBAL_LIMITS.MIN_TASKS;

        let reason = "✅ Müsait";
        if (!minReached) reason = "🌟 Görev Sayısı Az";
        else if (fut && fut[String(s.id)] && fut[String(s.id)].kisitli) reason = "📅 Kalan dönemde az müsait";
        else if (fut && nadirlikPayi(s, fut, gorevPuani) >= gorevPuani * 0.4) reason = "📅 Az müsait: nadir fırsat";
        else if (score < avgScore) reason = "⚖️ Düşük Puanlı";

        return { ...s, reason, _key: key(s) };
    }).sort((a, b) => a._key - b._key).slice(0, examCtx && examCtx._hepsi ? undefined : 5);
}
window.getRecommendedProctors = getRecommendedProctors;

/**
 * En adil gözetmen atamasını yap (hem kısıt hem sınav çakışması kontrolü ile)
 */
function findBestProctor(dateStr, timeStr, duration, ignoreExamId = null, isNonExam = false, examName = "", examCtx = null) {
    if (DB.staff.length === 0) return null;
    const ctx = _examCtxFor(ignoreExamId, examCtx);

    let available = DB.staff.filter(s =>
        isProctorTrulyFree(s.id, dateStr, timeStr, duration, ignoreExamId, isNonExam, examName, ctx) &&
        (s.taskCount || 0) < GLOBAL_LIMITS.MAX_TASKS
    );

    // Eğer MAX_TASKS (6) sınırına herkes ulaştığı için müsait kimse kalmadıysa, bu sınırı esnet.
    // Böylece test ortamında veya yoğun haftalarda "müsait gözetmen bulunamadı" hatası almayız.
    if (available.length === 0) {
        available = DB.staff.filter(s =>
            isProctorTrulyFree(s.id, dateStr, timeStr, duration, ignoreExamId, false, "", ctx)
        );
    }

    if (available.length === 0) return null;

    // SIRALAMA STRATEJİSİ:
    // 1. Önce minimum görev sayısına (0) ulaşmamış olanlara öncelik ver
    // 2. Kendi aralarında dönem sonu beklenen puanı en düşük olanı seç
    //    (sınav dışı görevlerde bugünkü puan kullanılır)
    const fut = isNonExam ? null : adayIcinGelecekHaritasi(dateStr, timeStr, duration, ctx);
    const gorevPuani = calculateScore(getSafeDate(dateStr, timeStr), parseFloat(duration) || 60);
    const key = (s) => fut ? atamaSiraDegeri(s, fut, gorevPuani) : (s.totalScore || 0);
    return available.sort((a, b) => {
        const aMinReached = (a.taskCount || 0) >= GLOBAL_LIMITS.MIN_TASKS;
        const bMinReached = (b.taskCount || 0) >= GLOBAL_LIMITS.MIN_TASKS;

        if (aMinReached !== bMinReached) {
            return aMinReached ? 1 : -1; // Ulaşmayan öne (üstte)
        }
        return key(a) - key(b);
    })[0];
}

// =====================================================================
// ⚖️ PARÇA PARÇA GELEN SINAVLAR İÇİN DÖNEM SONU HEDEFLİ DENGELEME
// =====================================================================
// Sorun: Sınavlar paketler halinde geliyor. Sadece bugünkü puana bakarak atama yapınca,
// kısıtı çok olan kişiler (kalan dönemde az sınava girebilecek olanlar) hep geride kalıyor
// ve denge sonradan takaslarla düzeltilmek zorunda kalıyor.
// Çözüm: Her kişinin "dönem sonu beklenen puanı" = bugünkü puan + kalan dönemde (güncel dönem,
// ör. Güz: tahmini finaller, mazeretler, D sınavları) müsaitliği oranında alması beklenen pay.
// Atamalar bu beklenen puana göre sıralanır. Herkes eşit müsaitse sıralama eskisiyle aynıdır;
// müsaitliği az olan kişi müsait olduğu sınavlarda öne geçer.

const _futureBalanceCache = { key: null, at: 0, value: null };

/** Güncel dönemde kalan, henüz açılmamış sınav yükü (puan): tahmin motorundan */
function _forecastRemainingLoad() {
    let finals = 0, mazeret = 0, dSlots = 0, finalDur = 100, mazeretDur = 90, dDur = 110;
    const engine = (typeof window !== 'undefined' && window.FinalForecastEngine)
        || (typeof FinalForecastEngine !== 'undefined' ? FinalForecastEngine : null);
    if (engine && typeof engine.calculateForecastData === 'function') {
        try {
            const fc = engine.calculateForecastData();
            const fs = fc && fc.forecastSummary;
            if (fs) {
                finals = Math.max(0, fs.remainingFinalSlots || 0);
                mazeret = Math.max(0, (fs.remainingMazeretSlots != null ? fs.remainingMazeretSlots : fs.remainingMazeretToDistribute) || 0);
                dSlots = Math.max(0, fs.remainingDSlots || 0);
                if (fs.finalSlotDuration) finalDur = fs.finalSlotDuration;
                if (fs.mazeretAvgDuration) mazeretDur = fs.mazeretAvgDuration;
                if (fs.dAvgDuration) dDur = fs.dAvgDuration;
            }
        } catch (e) { /* tahmin yoksa yalnızca bilinen sınavlar kullanılır */ }
    }
    return { slots: finals + mazeret + dSlots, points: (finals * finalDur + mazeret * mazeretDur + dSlots * dDur) * 1.25 };
}

/** Müsaitlik oranı için örnek sınav saatleri: takvimdeki gelecek sınavlar (+ az ise tipik saatler) */
function _futureSampleSlots(nowMs) {
    const today = new Date(nowMs);
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const seen = new Set();
    const slots = [];
    (DB.exams || []).forEach(e => {
        if (!e || !e.date || !e.time || e.date < todayStr) return;
        const k = `${e.date} ${e.time}`;
        if (seen.has(k)) return;
        seen.add(k);
        slots.push({ date: e.date, time: e.time, duration: parseInt(e.duration, 10) || 90 });
    });
    if (slots.length < 10) {
        // Takvimde yeterli gelecek sınav yoksa önümüzdeki 4 haftanın hafta içi tipik saatleri
        for (let d = 1; d <= 28; d++) {
            const dt = new Date(nowMs + d * 86400000);
            const wd = dt.getDay();
            if (wd === 0 || wd === 6) continue;
            const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
            ['09:30', '13:30', '17:00'].forEach(t => slots.push({ date: ds, time: t, duration: 90, tahmini: true }));
        }
    }
    return slots;
}

/**
 * Her aktif gözetmen için kalan dönemde beklenen pay.
 * Döner: { [staffId]: { oran (0-1 müsaitlik), beklenen (puan), kisitli (bool) } }
 */
function getFutureBalanceMap() {
    const pool = getActiveProctorStaff(DB.staff || []);
    const cons = DB.constraints ? JSON.stringify(DB.constraints).length : 0;
    const key = `${(DB.exams || []).length}|${cons}|${pool.length}`;
    const nowMs = Date.now();
    if (_futureBalanceCache.key === key && nowMs - _futureBalanceCache.at < 5000) return _futureBalanceCache.value;

    const slots = _futureSampleSlots(nowMs);
    const load = _forecastRemainingLoad();
    const ids = pool.map(s => String(s.id));
    const ratios = {}, uygunSayisi = {};
    pool.forEach(s => {
        const ok = slots.length ? slots.filter(sl => isAvailable(s.name, sl.date, sl.time, sl.duration)).length : 1;
        ratios[String(s.id)] = slots.length ? ok / slots.length : 1;
        uygunSayisi[String(s.id)] = slots.length ? ok : 0;
    });

    // Kalan görevler eşit paylaştırılır; ancak bir kişi müsait olduğu oturumların en fazla yarısını
    // alabilir varsayılır (kapasite). Kapasitesi adil payın altında kalanın eksiği diğerlerine dağılır.
    // Böylece kısıtlar gerçekten sınırlayıcı değilse herkesin beklentisi eşittir (eski sıralama korunur).
    const T = load.slots;
    const avgPts = T > 0 ? load.points / T : 0;
    const sessions = Math.max(1, T / 1.5); // oturum başına ortalama ~1,5 gözetmen
    const cap = {}, alloc = {};
    ids.forEach(id => { cap[id] = ratios[id] * sessions * 0.5; alloc[id] = 0; });
    let remaining = T, active = ids.slice();
    while (remaining > 1e-9 && active.length) {
        const share = remaining / active.length;
        const capped = active.filter(id => cap[id] - alloc[id] <= share);
        if (!capped.length) { active.forEach(id => { alloc[id] += share; }); remaining = 0; break; }
        capped.forEach(id => { remaining -= (cap[id] - alloc[id]); alloc[id] = cap[id]; });
        active = active.filter(id => !capped.includes(id));
    }
    const fair = ids.length ? T / ids.length : 0;
    const out = {};
    ids.forEach(id => {
        out[id] = {
            oran: ratios[id],
            beklenen: alloc[id] * avgPts,
            kisitli: fair > 0 && alloc[id] < fair * 0.9,
            // Rapor için (Kısıt Yoğunluğu): adil pay ve ölçümün dayandığı oturumlar
            adil: fair * avgPts,
            uygun: uygunSayisi[id],
            oturum: slots.length,
            gercekOturum: slots.filter(sl => !sl.tahmini).length   // kalanı "tipik saat" varsayımı
        };
    });
    _futureBalanceCache.key = key; _futureBalanceCache.at = nowMs; _futureBalanceCache.value = out;
    return out;
}

/**
 * 📊 KISIT YOĞUNLUĞU RAPORU (yönetici)
 * Her aktif gözetmen için: gelecek sınav oturumlarının yüzde kaçına uygun, kısıt özeti,
 * kalan dönemde beklenen pay ve adil pay, dönem sonu tahmini ve ortalamadan sapma.
 * Atama sıralamasıyla aynı hesaptan (getFutureBalanceMap) gelir; ayrı bir tahmin yoktur.
 * @returns {{ kisiler: Array, ozet: object }}
 */
function kisitYogunlukRaporu() {
    const pool = getActiveProctorStaff(DB.staff || []);
    const fut = getFutureBalanceMap();
    const cMap = DB.constraints || {};
    const now = Date.now();
    const kisiler = pool.map(s => {
        const f = fut[String(s.id)] || { oran: 1, beklenen: 0, adil: 0, uygun: 0, oturum: 0, gercekOturum: 0 };
        const liste = (typeof getConstraintsForStaff === 'function' ? getConstraintsForStaff(s.name) : cMap[s.name]) || [];
        let haftalikDk = 0, tarihKisiti = 0;
        liste.forEach(c => {
            if (c.day !== undefined && c.day !== null && c.day !== '') {
                const bas = c.start ? timeToMins(c.start) : 0;
                const bit = c.end ? timeToMins(c.end) : 1440;
                haftalikDk += Math.max(0, bit - bas);
            } else if ((c.date || c.endDate) && !(typeof kisitSuresiGectiMi === 'function' && kisitSuresiGectiMi(c, now))) {
                tarihKisiti++;
            }
        });
        const bugun = s.totalScore || 0;
        // Mesai içi haftalık kısıt sınırı (gerekçe / yönetici onayı)
        // Sınır kontrolü etkin saate göre (bölünmüş / sınav saatine göre kaydırılmış kısıtlar dahil)
        const etkin = mesaiEtkinDegerlendirme(liste);
        const mesaiDk = etkin.etkinDk;
        const mesaiGirilenDk = etkin.girilenDk;
        const gerekceKaydi = (DB.kisitGerekceleri || {})[s.name] || null;
        const bekleyen = (DB.kisitOnayBekleyen || {})[s.name] || null;
        const mesaiDurum = mesaiKisitDurumu(mesaiDk);
        // Eksik: sınırı aşıyor ama yönetici onaylamamış
        const mesaiEksik = mesaiDurum === 'onay' && !(gerekceKaydi && gerekceKaydi.onaylayan);
        const ozelGun = ozelGunKullanimi(s.name, new Date(now).getFullYear());
        // Son 30 günde eklenen kısıt sayısı (geçmişten) ve geçen dönemden kalan haftalık kısıtlar
        const son30 = kisitGecmisi(s.name, 30);
        const son30Ekleme = son30.reduce((t, k) => t + (k.eklenen || []).length, 0);
        const eskiDonem = eskiDonemHaftalik(s.name, now).length;
        return {
            son30Ekleme, sonDegisiklik: son30.length ? son30[0].t : null, eskiDonem,
            ozelGun, ozelGunAsan: !!OZEL_GUN.KOTA && ozelGun > OZEL_GUN.KOTA,
            // Özel tarih: dönemin hafta içi mesaisinin yüzdesi (kota yok; herkes görür)
            ozelTarih: (() => { const o = ozelTarihDegerlendirme(s.name, now); return { dk: o.etkinDk, girilenDk: o.girilenDk, yuzde: o.yuzde, tumGun: o.tumGun, gun: o.gunSayisi, donem: o.donem }; })(),
            mesaiDk, mesaiDurum, mesaiEksik, mesaiGirilenDk,
            // Yüzdeler: mesai içi kısıt / 40 saat; genel: gelecek sınav oturumlarının kaçına giremiyor
            mesaiYuzde: mesaiYuzdesi(mesaiDk),
            mesaiGirilenYuzde: mesaiYuzdesi(mesaiGirilenDk),
            genelKisitYuzde: f.oturum ? Math.round((1 - (f.oran === undefined ? 1 : f.oran)) * 1000) / 10 : 0,
            // Parçalı / kenar kısıt: etkin saat girilenden en az 2 saat fazla
            parcali: mesaiDk - mesaiGirilenDk >= 120,
            mesaiEkler: etkin.ekler,
            gerekce: gerekceKaydi ? gerekceKaydi.gerekce : null,
            gerekceOnayli: !!(gerekceKaydi && gerekceKaydi.onaylayan),
            bekleyen: bekleyen ? { dakika: bekleyen.dakika, gerekce: bekleyen.gerekce, t: bekleyen.t } : null,
            id: s.id, ad: s.name,
            oran: f.oran, uygun: f.uygun, oturum: f.oturum, gercekOturum: f.gercekOturum,
            haftalikSaat: Math.round(haftalikDk / 6) / 10,   // saat, 1 ondalık
            tarihKisiti,
            bugun: Math.round(bugun * 10) / 10,
            beklenen: Math.round(f.beklenen),
            adil: Math.round(f.adil),
            payAcigi: Math.max(0, Math.round(f.adil - f.beklenen)),   // kısıt yüzünden adil paydan eksik
            donemSonu: Math.round(bugun + f.beklenen),
            kisitli: !!f.kisitli
        };
    });
    const ort = kisiler.length ? kisiler.reduce((a, k) => a + k.donemSonu, 0) / kisiler.length : 0;
    kisiler.forEach(k => {
        k.sapma = Math.round(k.donemSonu - ort);
        // yetisemiyor: az müsait VE dönemi ortalamanın altında bitirecek (atama sırası öne alsa da açık kapanmıyor)
        k.durum = k.kisitli ? (k.sapma < 0 ? 'yetisemiyor' : 'az_musait') : 'normal';
    });
    const sira = { yetisemiyor: 0, az_musait: 1, normal: 2 };
    kisiler.sort((a, b) => sira[a.durum] - sira[b.durum] || a.oran - b.oran || a.sapma - b.sapma);
    return {
        kisiler,
        ozet: {
            kisi: kisiler.length,
            kisitli: kisiler.filter(k => k.kisitli).length,
            yetisemiyor: kisiler.filter(k => k.durum === 'yetisemiyor').length,
            mesaiAsan: kisiler.filter(k => k.mesaiDurum !== 'serbest').length,
            // Bölüm ortalamaları (herkes kendi yüzdesini bunlarla karşılaştırır)
            ortMesaiYuzde: kisiler.length ? Math.round(kisiler.reduce((t, k) => t + k.mesaiYuzde, 0) / kisiler.length * 10) / 10 : 0,
            ortGenelKisitYuzde: kisiler.length ? Math.round(kisiler.reduce((t, k) => t + k.genelKisitYuzde, 0) / kisiler.length * 10) / 10 : 0,
            ortOzelTarihYuzde: kisiler.length ? Math.round(kisiler.reduce((t, k) => t + k.ozelTarih.yuzde, 0) / kisiler.length * 10) / 10 : 0,
            donem: donemTarihAraligi(now).ad,
            son30Ekleyen: kisiler.filter(k => k.son30Ekleme > 0).length,
            eskiDonemli: kisiler.filter(k => k.eskiDonem > 0).length,
            mesaiEksik: kisiler.filter(k => k.mesaiEksik).length,
            onayBekleyen: Object.keys(DB.kisitOnayBekleyen || {}).length + (Array.isArray(DB.ozelGunTalepleri) ? DB.ozelGunTalepleri.length : 0),
            ortalamaDonemSonu: Math.round(ort),
            oturum: kisiler.length ? kisiler[0].oturum : 0,
            gercekOturum: kisiler.length ? kisiler[0].gercekOturum : 0,
            toplamPayAcigi: kisiler.reduce((a, k) => a + k.payAcigi, 0)
        }
    };
}
if (typeof window !== 'undefined') window.kisitYogunlukRaporu = kisitYogunlukRaporu;

/**
 * Henüz takvimde olmayan bir sınav için (tek sınav girişi) kalan dönem haritası.
 * Takvime giren sınav hem müsaitlik ölçümüne oturum ekler hem dönem sonu tahminini değiştirir;
 * karar bunu görmezse, sınav eklendikten sonra alınan "Neden ben?" kaydı kararla çelişir.
 * Bu yüzden sınavın gözetmensiz bir gölge kopyası hesap süresince takvime konup geri alınır
 * (senkron; DB kalıcı olarak değişmez, önbellek de eski haline döner).
 * Sınav zaten takvimdeyse (toplu atama, düzenleme) normal harita döner.
 */
function adayIcinGelecekHaritasi(dateStr, timeStr, duration, ctx) {
    const exams = DB.exams || [];
    const kayitli = ctx && ctx.id != null && ctx.id !== '' && exams.some(e => String(e.id) === String(ctx.id));
    // Sınav bilgisi verilmeyen eski çağrılarda (sınavın takvimde olup olmadığı bilinmez) gölge eklenmez
    if (!ctx || kayitli || !dateStr || !timeStr) return getFutureBalanceMap();
    const golge = Object.assign({}, ctx || {}, {
        id: '__aday_sinav__', date: dateStr, time: timeStr, duration: parseFloat(duration) || 60,
        type: (ctx && ctx.type) || 'Vize',
        isDraft: (ctx && ctx.isDraft !== undefined) ? ctx.isDraft : !!DB.isDraftMode,
        proctorIds: [], proctorId: null
    });
    const onbellek = { key: _futureBalanceCache.key, at: _futureBalanceCache.at, value: _futureBalanceCache.value };
    exams.push(golge);
    try {
        _futureBalanceCache.key = null;
        return getFutureBalanceMap();
    } finally {
        const i = exams.lastIndexOf(golge);
        if (i >= 0) exams.splice(i, 1);
        _futureBalanceCache.key = onbellek.key; _futureBalanceCache.at = onbellek.at; _futureBalanceCache.value = onbellek.value;
    }
}
if (typeof window !== 'undefined') window.adayIcinGelecekHaritasi = adayIcinGelecekHaritasi;

/** Atama sırası anahtarı: dönem sonu beklenen puan (küçük olan önce görev almalı) */
function projectedTermScore(staff, futureMap) {
    const m = (futureMap || getFutureBalanceMap())[String(staff.id)];
    return (staff.totalScore || 0) + (m ? m.beklenen : 0);
}

// Nadirlik önceliği: zamanının çoğu kapalı olan kişi, uygun olduğu nadir görevi alsın.
// Öncelik = bu görevin puanı × kapalı oran × katsayı. (1 = en fazla bir görevin puanı kadar)
const NADIRLIK_KATSAYISI = 1;

/**
 * Kısıtlı kişinin bu görev için öncelik payı (puan). Tamamen müsait kişi için 0.
 * Ör. %31 müsait (kapalı %69) kişi, 120 puanlık görevde ~83 puan öne geçer.
 */
function nadirlikPayi(staff, futureMap, gorevPuani) {
    const m = futureMap && staff ? futureMap[String(staff.id)] : null;
    if (!m || !(gorevPuani > 0)) return 0;
    const kapali = Math.max(0, Math.min(1, 1 - (m.oran == null ? 1 : m.oran)));
    return Math.round(gorevPuani * kapali * NADIRLIK_KATSAYISI * 100) / 100;
}

/**
 * Sınav görevlerinde atama sıra değeri (küçük olan önce görev alır):
 * dönem sonu beklenen puan − nadirlik payı. Tüm atama yolları ve "Neden ben?" bunu kullanır.
 */
function atamaSiraDegeri(staff, futureMap, gorevPuani) {
    return projectedTermScore(staff, futureMap) - nadirlikPayi(staff, futureMap, gorevPuani);
}
if (typeof window !== 'undefined') {
    window.nadirlikPayi = nadirlikPayi;
    window.atamaSiraDegeri = atamaSiraDegeri;
}

/**
 * Taslak paketin denge özeti.
 * Her kişi için: paketten önceki ve sonraki dönem sonu sapması, paketin getirdiği puan/görev,
 * yüksek katsayılı (akşam/hafta sonu) sınav sayısı ve paketin kişiyi hedefe yaklaştırıp yaklaştırmadığı.
 */
/** Paket: yalnızca henüz başlamamış taslak sınavlar (geçmişte kalmış taslak işaretleri pakete dahil değildir) */
function _pendingDrafts() {
    const now = Date.now();
    return (DB.exams || []).filter(e => e && e.isDraft && !shouldCountAsNonExam(e) && getSafeDate(e.date, e.time).getTime() > now);
}
function _staleDraftCount() {
    const now = Date.now();
    return (DB.exams || []).filter(e => e && e.isDraft && getSafeDate(e.date, e.time).getTime() <= now).length;
}

function analyzeDraftBatch() {
    const pool = getActiveProctorStaff(DB.staff || []);
    const fut = getFutureBalanceMap();
    const drafts = _pendingDrafts();
    const batch = {};
    pool.forEach(s => { batch[String(s.id)] = { puan: 0, gorev: 0, yuksek: 0 }; });
    let unassigned = 0;
    drafts.forEach(e => {
        const pids = _examPids(e);
        if (!pids.length) { if (!e.gozetmenGerekmez) unassigned++; return; }
        pids.forEach(pid => {
            const b = batch[String(pid)];
            if (!b) return;
            b.puan += parseFloat(e.score) || 0;
            b.gorev += 1;
            if ((parseFloat(e.katsayi) || 1) >= 1.5) b.yuksek += 1;
        });
    });

    const rows = pool.map(s => {
        const b = batch[String(s.id)];
        const f = fut[String(s.id)] || { beklenen: 0, oran: 1, kisitli: false };
        const after = (s.totalScore || 0) + f.beklenen;
        return { id: s.id, name: s.name, oncesi: after - b.puan, sonrasi: after, paketPuan: b.puan, paketGorev: b.gorev, yuksek: b.yuksek, oran: f.oran, kisitli: f.kisitli };
    });
    const mean = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const mOnce = mean(rows.map(r => r.oncesi));
    const mSonra = mean(rows.map(r => r.sonrasi));
    rows.forEach(r => {
        r.sapmaOnce = r.oncesi - mOnce;
        r.sapmaSonra = r.sonrasi - mSonra;
        r.yon = Math.abs(r.sapmaSonra) < Math.abs(r.sapmaOnce) - 1 ? 'yaklasti' : (Math.abs(r.sapmaSonra) > Math.abs(r.sapmaOnce) + 1 ? 'uzaklasti' : 'ayni');
    });
    const spread = (key) => rows.length ? Math.max(...rows.map(r => r[key])) - Math.min(...rows.map(r => r[key])) : 0;

    // Yüksek katsayılı sınavların yığılması: kişi başına adil payın 2 katından fazlası
    const totalHigh = rows.reduce((a, r) => a + r.yuksek, 0);
    const fairHigh = rows.length ? totalHigh / rows.length : 0;
    const yigilma = rows.filter(r => r.yuksek >= 2 && r.yuksek > Math.max(1, fairHigh * 2)).map(r => ({ name: r.name, yuksek: r.yuksek }));

    rows.sort((a, b) => b.sapmaSonra - a.sapmaSonra);
    return { taslakSayisi: drafts.length, eskiTaslak: _staleDraftCount(), atanmamis: unassigned, farkOnce: spread('oncesi'), farkSonra: spread('sonrasi'), yigilma, rows };
}

/**
 * Yalnızca taslak sınavlar içinde dengeleme: devir ve ikili takaslarla dönem sonu beklenen
 * puanların ortalamadan sapmalarının kareleri toplamını küçültür. Yayınlanmış görevlere dokunmaz.
 * Her adım fairnessCanReceive ile (çakışma, kısıt, atama kuralları) doğrulanır.
 */
function balanceDraftBatch(opts = {}) {
    const maxSteps = opts.maxSteps || 25;
    const minGain = opts.minGain || 25;
    const minMove = opts.minMove || 20; // 20 puandan küçük kaydırmalar için görev oynatılmaz
    const pool = getActiveProctorStaff(DB.staff || []);
    const poolIds = new Set(pool.map(s => String(s.id)));
    const fut = getFutureBalanceMap();
    const drafts = _pendingDrafts().filter(e => _examPids(e).length > 0);

    const proj = {};
    pool.forEach(s => { proj[String(s.id)] = (s.totalScore || 0) + ((fut[String(s.id)] || {}).beklenen || 0); });
    const spread = () => { const v = Object.values(proj); return v.length ? Math.max(...v) - Math.min(...v) : 0; };
    const farkOnce = spread();
    if (!drafts.length) return { steps: [], farkOnce, farkSonra: farkOnce };
    const staffName = (id) => ((DB.staff || []).find(s => String(s.id) === String(id)) || {}).name || `#${id}`;
    const steps = [];

    for (let step = 0; step < maxSteps; step++) {
        const ids = Object.keys(proj);
        const mean = ids.reduce((a, k) => a + proj[k], 0) / (ids.length || 1);
        const dev = (id) => proj[id] - mean;
        let best = null;

        // 1) Devir: p'nin taslak görevi q'ya (kareler toplamındaki azalma = 2s(dev p − dev q) − 2s²)
        drafts.forEach(e => {
            const s = parseFloat(e.score) || 0;
            if (s < minMove) return;
            _examPids(e).map(String).filter(p => poolIds.has(p)).forEach(p => {
                pool.forEach(q => {
                    const qid = String(q.id);
                    if (qid === p) return;
                    const gain = 2 * s * (dev(p) - dev(qid)) - 2 * s * s;
                    if (gain <= minGain || (best && gain <= best.gain)) return;
                    if (!fairnessCanReceive(DB, qid, e, null, p)) return;
                    best = { tur: 'devir', gain, e, p, q: qid, s };
                });
            });
        });

        // 2) İkili takas: p'nin e1'i ⇄ q'nun e2'si (görev sayıları değişmez)
        for (let i = 0; i < drafts.length; i++) {
            for (let j = 0; j < drafts.length; j++) {
                if (i === j) continue;
                const e1 = drafts[i], e2 = drafts[j];
                const d = (parseFloat(e1.score) || 0) - (parseFloat(e2.score) || 0);
                if (d < minMove) continue;
                _examPids(e1).map(String).filter(p => poolIds.has(p)).forEach(p => {
                    _examPids(e2).map(String).filter(q => poolIds.has(q) && q !== p).forEach(q => {
                        const gain = 2 * d * (dev(p) - dev(q)) - 2 * d * d;
                        if (gain <= minGain || (best && gain <= best.gain)) return;
                        if (_examHasProctor(e1, q) || _examHasProctor(e2, p)) return;
                        if (!fairnessCanReceive(DB, q, e1, e2.id, p) || !fairnessCanReceive(DB, p, e2, e1.id, q)) return;
                        best = { tur: 'takas', gain, e1, e2, p, q, d };
                    });
                });
            }
        }

        if (!best) break;
        if (best.tur === 'devir') {
            if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(best.e.id, 'otomatik');
            moveExamProctor(DB, best.e, best.p, best.q);
            proj[best.p] -= best.s; proj[best.q] += best.s;
            steps.push({ tur: 'devir', sinav: best.e.name, tarih: best.e.date, kimden: staffName(best.p), kime: staffName(best.q), puan: best.s });
        } else {
            if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(best.e1.id, 'otomatik'); if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(best.e2.id, 'otomatik');
            moveExamProctor(DB, best.e1, best.p, best.q);
            moveExamProctor(DB, best.e2, best.q, best.p);
            proj[best.p] -= best.d; proj[best.q] += best.d;
            steps.push({ tur: 'takas', sinav: `${best.e1.name} ⇄ ${best.e2.name}`, tarih: `${best.e1.date} / ${best.e2.date}`, kimden: staffName(best.p), kime: staffName(best.q), puan: best.d });
        }
    }

    if (steps.length && typeof recalculateAllScores === 'function') recalculateAllScores();
    return { steps, farkOnce, farkSonra: spread() };
}

/**
 * Tüm çakışmaları otomatik çöz
 * - Hem zaman çakışması olan, hem de kısıt ihlali olan sınavlar için yeni gözetmen atar
 */
function autoResolveConflicts() {
    takeSnapshot("Otomatik Çakışma Çözme");
    let resolvedCount = 0;
    let skippedCount = 0;

    // Adım 1: Kısıt ihlali olan sınavları bul (Tüm gözetmenleri tara)
    const violationExamIds = new Set();
    DB.exams.forEach(ex => {
        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        for (const pid of pIds) {
            const proctorStaff = DB.staff.find(s => s.id === pid);
            if (proctorStaff && !isAvailable(proctorStaff.name, ex.date, ex.time, ex.duration)) {
                violationExamIds.add(ex.id);
                break;
            }
        }
    });

    // Adım 2: Zaman çakışması olan sınavları bul
    const conflictIds = getConflicts();

    // Adım 3: Hepsini birleştir
    const allProblematicIds = new Set([...violationExamIds, ...conflictIds]);

    if (allProblematicIds.size === 0) {
        return { resolved: 0, skipped: 0, message: "Zaten çakışma yok!" };
    }

    // Adım 4: Her sorunlu sınavı düzelt
    allProblematicIds.forEach(examId => {
        const exam = DB.exams.find(e => e.id === examId);
        if (!exam) return;

        // Eski gözetmenin puanını düş
        const oldStaff = DB.staff.find(s => s.id === exam.proctorId);
        if (oldStaff) {
            if (shouldCountAsNonExam(exam)) {
                oldStaff.nonExamScore = Math.max(0, (oldStaff.nonExamScore || 0) - exam.score);
                oldStaff.nonExamTaskCount = Math.max(0, (oldStaff.nonExamTaskCount || 0) - 1);
            } else {
                oldStaff.totalScore = Math.max(0, oldStaff.totalScore - exam.score);
                oldStaff.taskCount = Math.max(0, oldStaff.taskCount - 1);
            }
        }

        // Yeni uygun gözetmeni bul (mevcut sınav hariç)
        const newProctor = findBestProctor(exam.date, exam.time, exam.duration, exam.id, false, "",
            Object.assign({}, exam, { ayrilan: oldStaff ? [oldStaff.id] : [] }));

        if (newProctor) {
            if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(exam.id, 'otomatik');
            // Yeni gözetmeni ata
            exam.proctorId = newProctor.id;
            exam.proctorName = newProctor.name;
            if (!exam.proctorIds || exam.proctorIds.length === 0) {
                exam.proctorIds = [newProctor.id];
            } else {
                const idx = exam.proctorIds.indexOf(oldStaff ? oldStaff.id : exam.proctorId);
                if (idx !== -1) exam.proctorIds[idx] = newProctor.id;
                else exam.proctorIds = [newProctor.id];
            }
            if (shouldCountAsNonExam(exam)) {
                newProctor.nonExamScore = parseFloat(((newProctor.nonExamScore || 0) + exam.score).toFixed(2));
                newProctor.nonExamTaskCount = (newProctor.nonExamTaskCount || 0) + 1;
            } else {
                newProctor.totalScore = parseFloat((newProctor.totalScore + exam.score).toFixed(2));
                newProctor.taskCount += 1;
            }
            resolvedCount++;
        } else {
            // Eski gözetmeni geri al (yetersiz yedek)
            if (oldStaff) {
                if (shouldCountAsNonExam(exam)) {
                    oldStaff.nonExamScore = parseFloat(((oldStaff.nonExamScore || 0) + exam.score).toFixed(2));
                    oldStaff.nonExamTaskCount = (oldStaff.nonExamTaskCount || 0) + 1;
                } else {
                    oldStaff.totalScore += exam.score;
                    oldStaff.taskCount += 1;
                }
            }
            skippedCount++;
        }
    });

    saveToLocalStorage();
    logAction('admin', 'Otomatik Çakışma Çözme', `${resolvedCount} çakışma giderildi, ${skippedCount} uygun yedek bulunamadı.`);
    return { resolved: resolvedCount, skipped: skippedCount };
}

/**
 * Toplu atamada sınavların yerleştirilme sırası: KITLIK önce.
 * Uygun aday sayısı (kısıtı ve ek kuralları geçen aktif gözetmen) eksi istenen gözetmen sayısı
 * en az olan sınav önce yerleştirilir; eşitlikte puanı yüksek (zor) olan önce.
 * Böylece az kişinin uygun olduğu saatler, o kişiler başka sınavlarla doldurulmadan ayrılır.
 * @param {Array} exams  yerleştirilecek sınavlar (değiştirilmez)
 * Ölçüm (2026-11-29, 8+8 senaryo): her saatte birkaç kişinin uygun olduğu normal ve yoğun haftalarda
 * hiçbir sınav kıt sayılmadı ve sonuç eski sıralamayla birebir aynıydı. Tamamen kıtlığa göre sıralamak
 * ise genel puan makasını %4 büyüttü. Bu yüzden yalnızca gerçekten kıt sınavlar öne alınır: çakışan
 * daha yüksek puanlı bir sınav, tek uygun kişiyi kapıp kıt sınavı gözetmensiz bırakmasın.
 * @param {number|function} [istenen=1]  sınav başına istenen gözetmen sayısı
 * @param {function} [ikincil]  kıt olmayan sınavların sırası (varsayılan: puanı yüksek önce)
 * @returns {Array} sıralı yeni dizi
 */
function atamaSirasi(exams, istenen = 1, ikincil = null) {
    const pool = getActiveProctorStaff(DB.staff || []);
    const ister = (ex) => Math.max(1, typeof istenen === 'function' ? (istenen(ex) || 1) : istenen);
    const AD = (typeof window !== 'undefined' && window.AtamaDestek) ? window.AtamaDestek : null;
    const bilgi = new Map();
    (exams || []).forEach(ex => {
        const dur = parseFloat(ex.duration) || 60;
        const uygun = pool.filter(s => isAvailable(s.name, ex.date, ex.time, dur) && (!AD || AD.uygunMu(s, ex))).length;
        const puan = calculateScore(getSafeDate(ex.date, ex.time), dur);
        bilgi.set(ex, { bosluk: uygun - ister(ex), puan });
    });
    return [...(exams || [])].sort((a, b) => {
        const A = bilgi.get(a), B = bilgi.get(b);
        const kA = A.bosluk <= KITLIK_ESIGI, kB = B.bosluk <= KITLIK_ESIGI;
        if (kA !== kB) return kA ? -1 : 1;                       // kıt sınavlar önce
        if (kA) return (A.bosluk - B.bosluk) || (B.puan - A.puan); // kendi aralarında en kıt önce
        return ikincil ? ikincil(a, b) : (B.puan - A.puan);       // diğerleri: eskisi gibi
    });
}
// Uygun aday sayısı istenen gözetmen sayısını en fazla bu kadar aşan sınav "kıt" sayılır
const KITLIK_ESIGI = 2;
if (typeof window !== 'undefined') window.atamaSirasi = atamaSirasi;

/**
 * AI DESTEKLİ OPTİMİZASYON (Sadece Atanmamış Sınavlar İçin)
 * Atanmamış görevleri en adil şekilde dağıtır.
 */
function runGlobalOptimization() {
    takeSnapshot("AI Optimizasyon");
    let assignedCount = 0;
    let failCount = 0;

    // Sadece gözetmeni atanmamış sınavları seç
    const unassignedExams = DB.exams.filter(ex => !ex.gozetmenGerekmez && !ex.proctorId && (!ex.proctorIds || ex.proctorIds.length === 0));

    // Kıtlık önce: uygun adayı en az olan sınav önce; eşitlikte puanı yüksek (zor) olan
    const sortedExams = atamaSirasi(unassignedExams);

    // Dönem sonu beklenen pay (kalan dönemde az müsait olanlar öne geçer)
    const fut = getFutureBalanceMap();

    // Her sınavı sırayla yerleştir
    sortedExams.forEach(ex => {
        const date = ex.date;
        const time = ex.time;
        const duration = ex.duration;

        // Her personel için bir "Ceza Puanı" (Penalty Score) hesapla
        const gorevPuani = calculateScore(getSafeDate(date, time), parseFloat(duration) || 60);
        const candidates = DB.staff.map(s => {
            let penalty = shouldCountAsNonExam(ex) ? (s.totalScore || 0) : atamaSiraDegeri(s, fut, gorevPuani);

            // Kısıt kontrolü (Ağır ceza)
            if (!isAvailable(s.name, date, time, duration)) {
                penalty += 10000;
            }

            // Mevcut atamalarla çakışma (Ağır ceza)
            const start = getSafeDate(date, time);
            const end = new Date(start.getTime() + (duration + 15) * 60000);
            const hasOverlappingExam = DB.exams.some(e => {
                if (!e.proctorIds || !e.proctorIds.includes(s.id)) {
                    if (e.proctorId !== s.id) return false;
                }
                if (e.date !== date) return false;
                const eStart = getSafeDate(e.date, e.time);
                const eEnd = new Date(eStart.getTime() + (e.duration + 15) * 60000);
                return (start < eEnd && end > eStart);
            });
            if (hasOverlappingExam) penalty += 10000;

            // Ek uygunluk
            if (typeof window !== 'undefined' && window.AtamaDestek && !window.AtamaDestek.uygunMu(s, ex)) penalty += 10000;

            // Aynı gün görev cezası (Orta ceza - adalet için)
            const sameDayCount = DB.exams.filter(e => e.date === date && (e.proctorIds?.includes(s.id) || e.proctorId === s.id)).length;
            penalty += sameDayCount * 50;

            // Görev sınırı cezası (Orta ceza)
            if (s.taskCount >= GLOBAL_LIMITS.MAX_TASKS) penalty += 500;

            return { staff: s, penalty: penalty };
        });

        // En düşük cezalı personeli seç
        candidates.sort((a, b) => a.penalty - b.penalty);
        const chosen = candidates[0];

        if (chosen.penalty < 10000) {
            const score = calculateScore(getSafeDate(date, time), duration, ex.id);
            if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(ex.id, 'otomatik');
            ex.proctorIds = [chosen.staff.id];
            ex.proctorId = chosen.staff.id;
            ex.proctorName = chosen.staff.name;
            ex.score = score;
            ex.katsayi = getKatsayi(getSafeDate(date, time), duration, ex.id);
            
            if (shouldCountAsNonExam(ex)) {
                chosen.staff.nonExamScore = parseFloat(((chosen.staff.nonExamScore || 0) + score).toFixed(2));
                chosen.staff.nonExamTaskCount = (chosen.staff.nonExamTaskCount || 0) + 1;
            } else {
                chosen.staff.totalScore = parseFloat((chosen.staff.totalScore + score).toFixed(2));
                chosen.staff.taskCount += 1;
            }
            assignedCount++;
        } else {
            failCount++;
        }
    });

    saveToLocalStorage();
    logAction('admin', 'AI Optimizasyon', `${assignedCount} atama yapıldı, ${failCount} atama başarısız.`);
    return { assigned: assignedCount, failed: failCount };
}

/**
 * TASLAK MODU VE YAYINLAMA
 */
function publishDraft() {
    takeSnapshot("Taslak Yayınlama");
    let affectedProctors = new Set();
    let examCount = 0;

    DB.exams.forEach(ex => {
        if (ex.isDraft) {
            ex.isDraft = false;
            examCount++;
            if (ex.proctorIds) {
                ex.proctorIds.forEach(pid => affectedProctors.add(pid));
            } else if (ex.proctorId) {
                affectedProctors.add(ex.proctorId);
            }
        }
    });

    DB.isDraftMode = false;

    // Toplu Bildirim Gönder
    const now = new Date().toISOString();
        affectedProctors.forEach(pid => {
            if (!DB.notifications) DB.notifications = {};
            if (!Array.isArray(DB.notifications[pid])) DB.notifications[pid] = [];
            DB.notifications[pid].unshift({
                id: Date.now() + Math.random(),
                message: `📢 Sınav programı yayınlandı! Toplam ${examCount} yeni/güncellenmiş görev programınıza eklendi.`,
                type: 'publish_draft',
                createdAt: now,
                isRead: false
            });

            // Taslak yayınlandığında e-posta gönder
            const staffExams = DB.exams.filter(ex => !ex.isDraft && (ex.proctorIds?.includes(pid) || ex.proctorId === pid));
            staffExams.forEach(ex => {
                sendAssignmentEmail(pid, ex, 'new');
            });
        });

    saveToLocalStorage();
    logAction('admin', 'Taslak Yayınlama', `${examCount} sınav yayına alındı, ${affectedProctors.size} gözetmene toplu bildirim gitti.`);
    return { examCount, proctorCount: affectedProctors.size };
}



/** "Gözetmen gerekmiyor" işaretli kayıtta seçili gözetmenler (onayla) boşaltılır; false = kaydetmekten vazgeçildi */
function gozetmenGerekmezOnayi(veri) {
    if (veri.yonetimeOzel) veri.gozetmenGerekmez = true;   // herkese gizli kayıtta gözetmen olmaz
    if (!veri.gozetmenGerekmez || !(veri.proctorIds || []).length) return true;
    if (!confirm('"Gözetmen gerekmiyor" işaretli: seçili gözetmenler bu kayda atanmayacak. Devam edilsin mi?')) return false;
    veri.proctorIds = [];
    return true;
}
if (typeof window !== 'undefined') window.gozetmenGerekmezOnayi = gozetmenGerekmezOnayi;

/** Geçmiş bir tarih/saat girildiyse onay ister; false = kaydetmekten vazgeçildi. Saat yoksa günün sonu sayılır. */
function gecmisZamanOnayi(tarih, saat) {
    const g = String(tarih || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!g) return true;
    const s = String(saat || '').match(/^(\d{1,2}):(\d{2})/);
    const an = new Date(+g[1], +g[2] - 1, +g[3], s ? +s[1] : 23, s ? +s[2] : 59);
    if (an >= new Date()) return true;
    return confirm(`⚠️ Tarihi geçmiş bir zaman girdiniz (${g[3]}.${g[2]}.${g[1]}${s ? ' ' + s[0] : ''}). Emin misiniz?`);
}
if (typeof window !== 'undefined') window.gecmisZamanOnayi = gecmisZamanOnayi;

/** "Yalnızca yönetici görsün" kayıtları (tez savunması vb.) yönetici dışındaki listelerde gösterilmez */
function gorunurSinavlar(liste) {
    let yonetici = false;
    try { yonetici = sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { /* oturum yok */ }
    return yonetici ? (liste || []) : (liste || []).filter(e => e && !e.yonetimeOzel);
}
if (typeof window !== 'undefined') window.gorunurSinavlar = gorunurSinavlar;

function addExam(examData, skipSave = false, skipSnapshot = false) {
    if (!skipSnapshot) takeSnapshot("Sınav Ekleme");
    let proctors = [];
    
    if (examData.proctorIds && examData.proctorIds.length > 0) {
        proctors = DB.staff.filter(s => examData.proctorIds.includes(s.id));
    } else if (examData.proctorId) {
        const p = DB.staff.find(s => s.id === examData.proctorId);
        if (p) proctors = [p];
    }
    
    if (examData.gozetmenGerekmez) { proctors = []; examData.allowUnassigned = true; }
    if (proctors.length === 0 && !examData.allowUnassigned) {
        const best = findBestProctor(examData.date, examData.time, examData.duration, null, false, "", examData);
        if (best) { proctors = [best]; examData.__otomatikAtama = true; }
    }

    if (proctors.length === 0 && !examData.allowUnassigned) {
        alert("Bu tarih ve saatte müsait bir gözetmen bulunamadı!");
        return null;
    }

    const score = calculateScore(getSafeDate(examData.date, examData.time), examData.duration);
    
    // Benzersiz sınav ID garantisi (Mükerrer ve çakışan ID'leri önler)
    const maxCurrentId = (DB.exams || []).reduce((max, e) => Math.max(max, Number(e.id) || 0), Date.now());
    const examId = examData.id || (maxCurrentId + 1 + Math.floor(Math.random() * 1000));

    const newExam = {
        ...examData,
        id: examId,
        isDraft: (examData.isDraft !== undefined) ? examData.isDraft : DB.isDraftMode,
        type: examData.type || "Vize",
        name: examData.name || "İsimsiz Sınav",
        lecturer: examData.lecturer || "-",
        capacity: examData.capacity || "-",
        location: examData.location || "Belirtilmedi",
        proctorIds: proctors.map(p => p.id),
        proctorId: proctors.length > 0 ? proctors[0].id : null,
        proctorName: proctors.length > 0 ? proctors.map(p => p.name).join(', ') : "Atanmadı",
        score: score,
        katsayi: getKatsayi(getSafeDate(examData.date, examData.time), examData.duration, examId)
    };

    DB.exams.push(newExam);
    if (examData.__otomatikAtama) { delete examData.__otomatikAtama; if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(newExam.id, 'otomatik'); }
    window._hasLocalEdits = true;
    DB.lastUpdated = new Date().toISOString();
    
    // Personel puanlarını güncelle (yalnızca gözetmen atanmışsa)
    if (proctors.length > 0) {
        proctors.forEach(p => {
            if (shouldCountAsNonExam(examData)) {
                p.nonExamScore = parseFloat(((p.nonExamScore || 0) + score).toFixed(2));
                p.nonExamTaskCount = (p.nonExamTaskCount || 0) + 1;
            } else {
                p.totalScore = parseFloat((p.totalScore + score).toFixed(2));
                p.taskCount = (p.taskCount || 0) + 1;
            }
        });

        // GÖZETMENLERE BİLDİRİM GÖNDER (Yeni Görev)
        if (!DB.notifications) DB.notifications = {};
        const nowNotif = new Date().toISOString();
        proctors.forEach(p => {
            if (!Array.isArray(DB.notifications[p.id])) DB.notifications[p.id] = [];
            DB.notifications[p.id].unshift({
                id: Date.now() + p.id + Math.floor(Math.random() * 1000),
                message: `📅 Yeni Görev: "${newExam.name}" (${formatTarih(newExam.date)} - ${newExam.time}) sınavına gözetmen olarak atandınız.`,
                type: 'new_assignment',
                createdAt: nowNotif,
                isRead: false
            });

            // E-posta Gönder (Taslak modunda değilsek)
            if (!newExam.isDraft) {
                sendAssignmentEmail(p.id, newExam, 'new');
            }
        });
    }

    if (!skipSave) {
        saveToLocalStorage();
        logAction('admin', 'Sınav Ekleme', `${newExam.name} (${formatTarih(newExam.date)}) sınavı sisteme eklendi.`);
    }
    return newExam;
}

if (typeof window !== 'undefined') window.addExam = addExam;

/**
 * Ders kodu anahtarı: code alanı ya da adın başındaki kod.
 * "MATH 111 - Analysis I", "MATH111 Analysis I", code: "MATH 111" → "MATH111"
 */
function dersKoduAnahtari(ex) {
    if (!ex) return '';
    const kaynak = String(ex.code || ex.courseCode || ex.name || '').toLocaleUpperCase('tr-TR');
    const m = kaynak.match(/^\s*([A-ZÇĞİÖŞÜ]{2,5})\s*-?\s*(\d{3,4}[A-Z]?)(?![\dA-Z])/);
    return m ? m[1] + m[2] : '';
}

/**
 * Aynı dersin bu sınavdan önceki son sınavı ne kadar sürdü?
 * Hocanın teyit ettiği gerçek süre (actualDuration) varsa o, yoksa planlanan süre kullanılır.
 * @returns {{date, time, type, sure, planlanan, teyitli}|null}
 */
function oncekiSinavSuresi(ex, exams) {
    const liste = exams || (typeof DB !== 'undefined' && Array.isArray(DB.exams) ? DB.exams : []);
    const anahtar = dersKoduAnahtari(ex);
    if (!anahtar) return null;
    const simdi = `${ex.date || '9999-12-31'}T${ex.time || '23:59'}`;
    const adaylar = liste.filter(e => e && e.date && !e.isNonExam && String(e.id) !== String(ex.id) &&
        `${e.date}T${e.time || '00:00'}` < simdi && dersKoduAnahtari(e) === anahtar);
    if (adaylar.length === 0) return null;
    adaylar.sort((a, b) => `${b.date}T${b.time || ''}`.localeCompare(`${a.date}T${a.time || ''}`));
    const son = adaylar[0];
    const oturum = adaylar.filter(e => e.date === son.date && e.time === son.time);
    const teyitli = oturum.find(e => e.durationConfirmed || e.lecturerVerified || e.durationApproved);
    const kayit = teyitli || oturum.find(e => e.actualDuration) || son;
    const sure = parseInt(kayit.actualDuration || kayit.duration, 10) || 0;
    if (!sure) return null;
    return {
        date: son.date,
        time: son.time || '',
        type: son.type || 'Sınav',
        sure,
        planlanan: parseInt(kayit.scheduledDuration || kayit.duration, 10) || sure,
        teyitli: !!teyitli
    };
}

/** "Önceki sınav (Vize, 12.11.2026): 90 dk sürdü (teyitli)" — kayıt yoksa '' */
function oncekiSureYazisi(ex, exams) {
    const o = oncekiSinavSuresi(ex, exams);
    if (!o) return '';
    const tarih = o.date.split('-').reverse().join('.');
    return `Önceki sınav (${o.type}, ${tarih}): ${o.sure} dk sürdü${o.teyitli ? ' (teyitli)' : ''}`;
}

/** Sınav henüz bitmedi mi? (aktif sınavlar sekmesiyle aynı kural) */
function sinavAktifMi(ex, now) {
    if (!ex || !ex.date) return false;
    const bas = getSafeDate(ex.date, ex.time || '00:00');
    const bitis = new Date(bas.getTime() + (parseFloat(ex.duration) || 60) * 60000);
    return bitis >= (now || new Date());
}

/**
 * Aktif sınavlardan süresi aynı dersin önceki sınavındaki süreden farklı olanlar.
 * @returns {Array<{ex, onceki}>} tarihe göre sıralı
 */
function aktifSureFarklari(exams, now) {
    const liste = exams || (typeof DB !== 'undefined' && Array.isArray(DB.exams) ? DB.exams : []);
    return liste
        .filter(ex => ex && !ex.isNonExam && sinavAktifMi(ex, now))
        .map(ex => ({ ex, onceki: oncekiSinavSuresi(ex, liste) }))
        .filter(x => x.onceki && parseInt(x.ex.duration, 10) !== x.onceki.sure)
        .sort((a, b) => `${a.ex.date}T${a.ex.time || ''}`.localeCompare(`${b.ex.date}T${b.ex.time || ''}`));
}

/** Süre değişince bitiş saati: "09:30" + 90 → "11:00" */
function bitisSaati(time, dk) {
    const m = String(time || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    const top = (parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + (parseInt(dk, 10) || 0)) % 1440;
    return `${String(Math.floor(top / 60)).padStart(2, '0')}:${String(top % 60).padStart(2, '0')}`;
}

/**
 * Aktif sınavın süresini önceki sınavdaki süreye çeker (puan updateExam ile yeniden hesaplanır).
 * @returns {boolean} değişiklik yapıldı mı
 */
function oncekiSureyiUygula(examId, skipSave = false) {
    const ex = (DB.exams || []).find(e => String(e.id) === String(examId));
    if (!ex || !sinavAktifMi(ex)) return false;
    const o = oncekiSinavSuresi(ex);
    if (!o || parseInt(ex.duration, 10) === o.sure) return false;
    const veri = { duration: o.sure, scheduledDuration: o.sure };
    if (ex.endTime) veri.endTime = bitisSaati(ex.time, o.sure);
    updateExam(ex.id, veri, skipSave);
    return true;
}

if (typeof window !== 'undefined') {
    window.sinavAktifMi = sinavAktifMi;
    window.aktifSureFarklari = aktifSureFarklari;
    window.oncekiSureyiUygula = oncekiSureyiUygula;
    window.dersKoduAnahtari = dersKoduAnahtari;
    window.oncekiSinavSuresi = oncekiSinavSuresi;
    window.oncekiSureYazisi = oncekiSureYazisi;
}

function updateExam(id, newData, skipSave = false) {
    takeSnapshot("Sınav Güncelleme");
    const exIndex = DB.exams.findIndex(e => String(e.id) === String(id));
    if (exIndex === -1) {
        console.error('updateExam: Sınav bulunamadı! id=', id);
        return;
    }
    const oldExam = DB.exams[exIndex];
    
    // Yeni puan hesapla (Eksik veriler için mevcut sınav verilerini kullan)
    const finalDate = newData.date !== undefined ? newData.date : oldExam.date;
    const finalTime = newData.time !== undefined ? newData.time : oldExam.time;
    const finalDuration = (newData.duration !== undefined) ? newData.duration : oldExam.duration;
    
    // Geçerli katsayı hesaplamak için date parse, eğer parse olmazsa eski katsayıyı kullan (NaN olmaması için)
    const testDate = getSafeDate(finalDate, finalTime);
    const safeDuration = parseFloat(finalDuration) || 60;
    const newScore = calculateScore(testDate, safeDuration, id);
    const kts = getKatsayi(testDate, safeDuration, id);

    let newPIds;
    if (Array.isArray(newData.proctorIds)) {
        newPIds = newData.proctorIds;
    } else if (newData.proctorId !== undefined) {
        // Eğer tekil proctorId geldiyse, listeyi buna göre güncelle (mevcut listenin ilkini değiştir veya yeni liste kur)
        const oldList = oldExam.proctorIds || (oldExam.proctorId ? [oldExam.proctorId] : []);
        newPIds = [newData.proctorId, ...oldList.slice(1)];
    } else {
        newPIds = oldExam.proctorIds || (oldExam.proctorId ? [oldExam.proctorId] : []);
    }
    const newProctors = DB.staff.filter(s => newPIds.map(String).includes(String(s.id)));

    // Gözetmen değiştiyse eski puanları düş, yeni puanları ekle
    const oldPIds = oldExam.proctorIds || (oldExam.proctorId ? [oldExam.proctorId] : []);
    const proctorChanged = JSON.stringify([...oldPIds].sort()) !== JSON.stringify([...newPIds].sort());
    
    // YALNIZCA veriler gerçekten değiştiyse puan güncellemesi tetiklensin
    const dateChanged = newData.date !== undefined && newData.date !== oldExam.date;
    const timeChanged = newData.time !== undefined && newData.time !== oldExam.time;
    const durationChanged = newData.duration !== undefined && newData.duration !== oldExam.duration;
    const dateTimeChanged = dateChanged || timeChanged || durationChanged;
    
    // Eski score değerini parseFloat ile al
    const oldScore = parseFloat(oldExam.score) || 0;
    const scoreChanged = newScore !== oldScore;

    // TASLAK MODUNDA DEĞİLSEK bildirim gönder, taslak modundaysak toplu gönderilecek
    const shouldNotifyNow = !oldExam.isDraft && !DB.isDraftMode;

    if (proctorChanged || dateTimeChanged || scoreChanged) {
        
        // Eski gözetmenden puanı doğru kategoriden düş
        oldPIds.forEach(pid => {
            const s = DB.staff.find(staff => String(staff.id) === String(pid));
            if (s) {
                if (shouldCountAsNonExam(oldExam)) {
                    s.nonExamScore = Math.max(0, parseFloat(((s.nonExamScore || 0) - oldScore).toFixed(2)));
                    if (proctorChanged) {
                        s.nonExamTaskCount = Math.max(0, (s.nonExamTaskCount || 0) - 1);
                    }
                } else {
                    const currentScore = parseFloat(s.totalScore) || 0;
                    s.totalScore = Math.max(0, parseFloat((currentScore - oldScore).toFixed(2)));
                    // Sadece gözetmen değişmişse veya sınav siliniyorsa görev sayısını azalt
                    if (proctorChanged) {
                        s.taskCount = Math.max(0, s.taskCount - 1);
                    }
                }
            }
        });
        
        // Yeni gözetmene puan ekle
        newProctors.forEach(p => {
            const isNowNonExam = newData.isNonExam !== undefined ? newData.isNonExam : oldExam.isNonExam;
            const finalDate = newData.date !== undefined ? newData.date : oldExam.date;
            if (shouldCountAsNonExam({ isNonExam: isNowNonExam, date: finalDate })) {
                p.nonExamScore = parseFloat(((p.nonExamScore || 0) + newScore).toFixed(2));
                if (proctorChanged) {
                    p.nonExamTaskCount = (p.nonExamTaskCount || 0) + 1;
                }
            } else {
                p.totalScore = parseFloat(((p.totalScore || 0) + newScore).toFixed(2));
                if (proctorChanged) {
                    p.taskCount = (p.taskCount || 0) + 1;
                }
            }
        });
    }

    // Değişiklik Kontrolü ve Bildirim Gönderimi
    const changeLog = [];
    if (newData.name !== undefined && oldExam.name !== newData.name) changeLog.push('name');
    if (newData.date !== undefined && oldExam.date !== newData.date) changeLog.push('date');
    if (newData.time !== undefined && oldExam.time !== newData.time) changeLog.push('time');
    if (newData.duration !== undefined && oldExam.duration !== newData.duration) changeLog.push('duration');
    if (newData.location !== undefined && oldExam.location !== newData.location) changeLog.push('location');
    if (newData.type !== undefined && oldExam.type !== newData.type) changeLog.push('type');
    if (newData.lecturer !== undefined && oldExam.lecturer !== newData.lecturer) changeLog.push('lecturer');
    if (newData.capacity !== undefined && oldExam.capacity !== newData.capacity) changeLog.push('capacity');

    if ((changeLog.length > 0 || proctorChanged) && shouldNotifyNow) {
        const allAffected = new Set([...oldPIds, ...newPIds]);
        // Toplu derslik yerleştirmede kişi başına tek bildirim/e-posta gider (bkz. topluDerslikDegisikligi)
        const topluya = _topluDerslik && !proctorChanged && changeLog.every(k => k === 'location' || k === 'capacity');
        if (topluya) _topluDerslik.push({ pids: newPIds.slice(), sinav: { ...oldExam, ...newData }, alanlar: changeLog });
        else sendExamChangeNotification(Array.from(allAffected), oldExam.name, changeLog);
        
        // E-posta Gönder
        if (!topluya) newPIds.forEach(pid => {
            sendAssignmentEmail(pid, { ...oldExam, ...newData }, proctorChanged ? 'new' : 'update');
        });

        // Çıkarılan gözetmenlere iptal maili gönder
        if (proctorChanged) {
            const removedPIds = oldPIds.filter(pid => !newPIds.includes(pid));
            removedPIds.forEach(pid => {
                sendAssignmentEmail(pid, oldExam, 'cancel');
            });
        }
    }

    // Sınavı her durumda güncelle (gözetmen yoksa eski gözetmeni koru)
    const finalNotifiedStaffIds = (oldExam.notifiedStaffIds || []).filter(pid => newPIds.map(String).includes(String(pid)));

    DB.exams[exIndex] = {
        ...oldExam,
        ...newData,
        proctorIds: newPIds,
        proctorId: newPIds[0] || 0,
        proctorName: newProctors.length > 0 ? newProctors.map(p => p.name).join(', ') : (newPIds.length === 0 ? "Atanmadı" : oldExam.proctorName),
        score: newScore,
        katsayi: kts,
        notifiedStaffIds: finalNotifiedStaffIds
    };

    window._hasLocalEdits = true;
    DB.lastUpdated = new Date().toISOString();

    if (!skipSave) {
        saveToLocalStorage();
        // Yalnızca gözetmen süre/derslik kaydı değiştiyse ayrı "Sınav Güncelleme" kaydı yazılmaz
        // (süre girişini yapan fonksiyon kendi anlamlı kaydını zaten yazar)
        const onlyProctorFields = Object.keys(newData).length > 0 &&
            Object.keys(newData).every(k => k.startsWith('gozetmenSuresi_') || k.startsWith('gozetmenDersligi_'));
        if (!onlyProctorFields) {
            logAction('admin', 'Sınav Güncelleme', `${newData.name || oldExam.name} sınav bilgileri güncellendi.`);
        }
    }
}

/**
 * fn içindeki derslik değişikliklerini biriktirir; birden çok görevi etkilenen kişiye tek bildirim ve tek e-posta gider.
 */
let _topluDerslik = null;
function topluDerslikDegisikligi(fn) {
    _topluDerslik = [];
    let liste;
    try { fn(); } finally { liste = _topluDerslik; _topluDerslik = null; }
    const kisi = new Map();
    liste.forEach(d => d.pids.forEach(pid => { const k = String(pid); if (!kisi.has(k)) kisi.set(k, { pid, l: [] }); kisi.get(k).l.push(d); }));
    kisi.forEach(({ pid, l }) => {
        if (l.length === 1) {
            sendExamChangeNotification([pid], l[0].sinav.name, l[0].alanlar);
            sendAssignmentEmail(pid, l[0].sinav, 'update');
            return;
        }
        const satir = l.map(d => `${d.sinav.name} (${formatTarih(d.sinav.date)} ${d.sinav.time}) → ${d.sinav.location}`);
        if (!DB.notifications) DB.notifications = {};
        if (!Array.isArray(DB.notifications[pid])) DB.notifications[pid] = [];
        DB.notifications[pid].unshift({
            id: Date.now() + Math.random(), message: `📋 ${l.length} görevinizin dersliği güncellendi: ${satir.join('; ')}`,
            type: 'exam_change', createdAt: new Date().toISOString(), isRead: false
        });
        sendTopluDerslikEmail(pid, satir);
    });
}
if (typeof window !== 'undefined') window.topluDerslikDegisikligi = topluDerslikDegisikligi;

async function sendTopluDerslikEmail(staffId, satirlar) {
    const a = DB.emailSettings, s = (DB.staff || []).find(x => String(x.id) === String(staffId));
    if (!a || !a.enabled || !s || !s.email) return;
    const kacis = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const subject = `Derslik değişikliği: ${satirlar.length} göreviniz`;
    const body = `<div style="font-family:sans-serif; padding:20px;"><p>Sayın ${kacis(s.name)},</p><p>Aşağıdaki görevlerinizin dersliği güncellendi. Tarih ve saat değişmedi.</p><ul>${satirlar.map(x => `<li>${kacis(x)}</li>`).join('')}</ul><p>İyi çalışmalar dileriz.</p></div>`;
    try {
        if (a.provider === 'smtpjs' && a.smtpToken && window.Email) await window.Email.send({ SecureToken: a.smtpToken, To: s.email, From: a.fromEmail, Subject: subject, Body: body });
        else if (a.provider === 'api' && a.apiEndpoint) await fetch(a.apiEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: s.email, subject, body, isHtml: true }) });
    } catch (e) { console.error('Toplu derslik e-postası gönderilemedi:', e); }
}

/**
 * Gözetmenlere sınav değişikliği bildirimi gönder
 */
function sendExamChangeNotification(proctorIds, examName, changedFields) {
    if (!DB.notifications) DB.notifications = {};
    const now = new Date().toISOString();
    
    // Alan adlarını Türkçeleştir
    const fieldMapping = {
        'name': 'Sınav Adı',
        'date': 'Tarih',
        'time': 'Saat',
        'duration': 'Süre',
        'location': 'Yer/Derslik',
        'type': 'Sınav Türü',
        'lecturer': 'Dersi Veren',
        'capacity': 'Kapasite'
    };

    let changeMsg = "Sınav bilgilerinde değişiklik yapıldı.";
    if (changedFields.length > 0) {
        const fieldsTr = changedFields.map(f => fieldMapping[f] || f).join(', ');
        changeMsg = `Sınavın şu bilgileri güncellendi: ${fieldsTr}`;
    }

    const message = `📋 "${examName}" görevinde değişiklik: ${changeMsg}`;

    proctorIds.forEach(pid => {
        if (!DB.notifications) DB.notifications = {};
        if (!Array.isArray(DB.notifications[pid])) DB.notifications[pid] = [];
        
        DB.notifications[pid].unshift({
            id: Date.now() + Math.random(),
            message: message,
            type: 'exam_change',
            createdAt: now,
            isRead: false
        });
    });
}

/**
 * E-posta Bildirimi Gönder
 */
async function sendAssignmentEmail(staffId, exam, type = 'new') {
    if (!DB.emailSettings || !DB.emailSettings.enabled) return;

    const staff = DB.staff.find(s => String(s.id) === String(staffId));
    if (!staff || !staff.email) return;

    const subjectTemplate = type === 'new' 
        ? DB.templates.assignment_email_subject 
        : (type === 'cancel' ? DB.templates.cancel_email_subject 
            : (type === 'reminder' ? "HATIRLATMA: Yaklaşan Gözetmenlik Görevi ({sinav_adi})" : DB.templates.update_email_subject));

    const bodyTemplate = type === 'new' 
        ? DB.templates.assignment_email_body 
        : (type === 'cancel' ? DB.templates.cancel_email_body 
            : (type === 'reminder' ? "<div style=\"font-family: sans-serif; padding: 20px;\"><h2 style=\"color: #f59e0b;\">Sınav Hatırlatması</h2><p>Sayın {personel_adi},</p><p>Yaklaşan bir sınav görevlendirmeniz bulunmaktadır. Sınav detayları aşağıdadır:</p><ul><li><b>Sınav:</b> {sinav_adi}</li><li><b>Tarih/Saat:</b> {tarih} - {saat}</li><li><b>Derslik:</b> {derslik}</li><li><b>Birlikte Görevli:</b> {gozetmenler}</li></ul><p>Lütfen sınav saatinden 15 dakika önce sınav yerinde olunuz.</p></div>" : DB.templates.update_email_body));

    // Tüm gözetmen isimlerini virgülle birleştir
    const proctorIds = exam.proctorIds || (exam.proctorId ? [exam.proctorId] : []);
    const gozetmenler = proctorIds
        .map(pid => { const s = DB.staff.find(x => String(x.id) === String(pid)); return s ? s.name : ''; })
        .filter(n => n)
        .join(', ') || exam.proctorName || '-';

    const replacePlaceholders = (text) => {
        if (!text) return '';
        const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);
        const signature = `<br><br><hr style="border:none; border-top:1px solid #e5e7eb; margin:20px 0;"><p style="font-size: 13px; color: #4f46e5; text-align: center;">🌐 Sisteme erişmek için: <a href="${siteUrl}" style="color: #4f46e5; font-weight: bold; text-decoration: underline;">${siteUrl}</a></p>`;

        let processedText = text
            .replace(/{personel_adi}/g, staff.name)
            .replace(/{sinav_adi}/g, exam.name || '-')
            .replace(/{dersi_veren}/g, exam.lecturer || '-')
            .replace(/{tarih}/g, formatTarih(exam.date) || '-')
            .replace(/{saat}/g, exam.time || '-')
            .replace(/{derslik}/g, exam.location || '-')
            .replace(/{sure}/g, exam.duration || '-')
            .replace(/{puan}/g, typeof exam.score === 'number' ? exam.score.toFixed(1) : (exam.score || '-'))
            .replace(/{gozetmenler}/g, gozetmenler)
            .replace(/{gozet men ler}/g, gozetmenler) // fallback for typo in template
            .replace(/{site_url}/g, siteUrl)
            .replace(/{system_url}/g, siteUrl);

        // Sitenin linkini gövdenin en sonuna enjekte et (eğer şablonda site_url kullanılmamışsa)
        if (!text.includes('{site_url}') && !text.includes('{system_url}')) {
            if (processedText.includes('</div>') && processedText.lastIndexOf('</div>') !== -1) {
                const lastDivIndex = processedText.lastIndexOf('</div>');
                processedText = processedText.substring(0, lastDivIndex) + signature + processedText.substring(lastDivIndex);
            } else {
                processedText += signature;
            }
        }

        return processedText;
    };

    const subject = replacePlaceholders(subjectTemplate);
    const body = replacePlaceholders(bodyTemplate);

    console.log(`Email gönderiliyor: To=${staff.email}, Subject=${subject}`);

    try {
        if (DB.emailSettings.provider === 'smtpjs' && DB.emailSettings.smtpToken) {
            if (window.Email) {
                await window.Email.send({
                    SecureToken : DB.emailSettings.smtpToken,
                    To : staff.email,
                    From : DB.emailSettings.fromEmail,
                    Subject : subject,
                    Body : body  // HTML body gönderiliyor
                });
                console.log(`✅ Email gönderildi: ${staff.email}`);
                if (type !== 'cancel') {
                    if (!exam.notifiedStaffIds) exam.notifiedStaffIds = [];
                    if (!exam.notifiedStaffIds.map(String).includes(String(staffId))) {
                        exam.notifiedStaffIds.push(staffId);
                        saveToLocalStorage();
                    }
                }
            } else {
                console.warn("SmtpJS (window.Email) yüklü değil!");
            }
        } else if (DB.emailSettings.provider === 'api' && DB.emailSettings.apiEndpoint) {
            await fetch(DB.emailSettings.apiEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ to: staff.email, subject, body, isHtml: true })
            });
            console.log(`✅ Email API'ye iletildi: ${staff.email}`);
            if (type !== 'cancel') {
                if (!exam.notifiedStaffIds) exam.notifiedStaffIds = [];
                if (!exam.notifiedStaffIds.map(String).includes(String(staffId))) {
                    exam.notifiedStaffIds.push(staffId);
                    saveToLocalStorage();
                }
            }
        } else {
            console.warn("E-posta ayarları tamamlanmamış! Panel > Sistem Ayarları > E-posta Ayarları kısmını kontrol edin.");
        }
    } catch (e) {
        console.error("Email gönderim hatası:", e);
    }
}
window.sendAssignmentEmail = sendAssignmentEmail;


/**
 * Yaklaşan sınavlar için (24 saat kala) hatırlatma maillerini gönderir
 */
async function checkAndSendExamReminders() {
    if (!DB || !DB.exams || !DB.emailSettings || !DB.emailSettings.enabled) return;

    let hasChanges = false;
    const now = new Date();
    // 24 saat sonrası
    const twentyFourHoursFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    for (let exam of DB.exams) {
        // Eğer zaten hatırlatma gönderildiyse veya taslaksa atla
        if (exam.reminderSent || exam.isDraft) continue;
        
        if (!exam.date || !exam.time) continue;
        
        const examDate = getSafeDate(exam.date, exam.time);
        
        // Eğer sınav şu andan sonra ve 24 saatten yakınsa
        if (examDate > now && examDate <= twentyFourHoursFromNow) {
            console.log(`⏰ Sınav hatırlatması tetikleniyor: ${exam.name}`);
            
            const pIds = exam.proctorIds || (exam.proctorId ? [exam.proctorId] : []);
            for (let pid of pIds) {
                // Email göndermeyi asenkron arka planda yap (tek tek beklemesin)
                sendAssignmentEmail(pid, exam, 'reminder').catch(e => console.warn('Hatırlatma maili hatası:', e));
            }
            
            exam.reminderSent = true;
            hasChanges = true;
        }
    }

    if (hasChanges) {
        saveToLocalStorage();
        if (typeof saveToBackend === 'function') {
            saveToBackend();
        }
        console.log("⏰ Hatırlatmalar gönderildi ve veritabanı güncellendi.");
    }
}

const API_URL = API_BASE_URL + "/gizli_yol_gtu_admin_data.json";

// ============================================================
//  🔄 FIREBASE BAĞLANTI DAYANIKLILIĞI
//  - Üstel geri-çekilmeli yeniden deneme (Exponential Backoff)
//  - Çevrimdışı kuyruk (Offline Queue)
//  - Bağlantı durum göstergesi
//  - online/offline event dinleyicileri
// ============================================================

const SYNC_QUEUE_KEY = '_pendingFirebaseSync';
let _isSyncing = false;

/** Durum badge'ini günceller */
function _setCloudStatus(state, text) {
    if (typeof document === 'undefined') return;
    const statusDiv = document.getElementById('cloud-status');
    const statusText = document.getElementById('cloud-status-text');
    if (!statusDiv) return;

    statusDiv.classList.remove('hidden', 'syncing', 'cloud-offline', 'cloud-error');
    if (statusText) {
        statusText.style.color = '';
        statusText.textContent = text || '';
    }

    switch (state) {
        case 'syncing':
            statusDiv.classList.add('syncing');
            statusDiv.classList.remove('hidden');
            break;
        case 'ok':
            statusDiv.classList.remove('hidden');
            if (statusText) statusText.style.color = '#10b981';
            setTimeout(() => statusDiv.classList.add('hidden'), 3000);
            break;
        case 'offline':
            statusDiv.classList.remove('hidden');
            statusDiv.classList.add('cloud-offline');
            if (statusText) statusText.style.color = '#f59e0b';
            break;
        case 'retrying':
            statusDiv.classList.remove('hidden');
            if (statusText) statusText.style.color = '#f59e0b';
            break;
        case 'error':
            statusDiv.classList.remove('hidden');
            statusDiv.classList.add('cloud-error');
            if (statusText) statusText.style.color = 'var(--accent-red)';
            break;
        case 'hidden':
            statusDiv.classList.add('hidden');
            break;
    }
}

/**
 * Buluttaki canlı verileri zorla çeker ve arayüzü günceller.
 */
window.forceCloudSync = async function(interactive = false) {
    try {
        if (typeof _setCloudStatus === 'function') _setCloudStatus('syncing', '🔄 Canlı veriler çekiliyor...');
        // Henüz sunucuya ulaşmamış değişiklik varsa önce onu kaydet; yoksa silinip kaybolurdu
        let hasPending = false;
        try { hasPending = !!localStorage.getItem('gozetmenlik_pending_changes_v1'); } catch(e) {}
        if (hasPending && typeof window.saveToBackend === 'function') {
            try { await window.saveToBackend(); } catch(e) { console.warn('forceCloudSync: bekleyen kayıt gönderilemedi', e); }
        }
        try {
            localStorage.removeItem('_pendingFirebaseSync');
            // Kayıt başarılıysa veri koruma katmanı bu kaydı zaten temizler; başarısızsa korunur
            if (!hasPending) localStorage.removeItem('gozetmenlik_pending_changes_v1');
        } catch(e) {}
        await loadFromDataJSON();
        if (typeof refreshUI === 'function') refreshUI();
        ['renderExams', 'renderStaff', 'renderSchedule', 'renderDashboard', 'renderSwapRequests'].forEach(fn => {
            try { if (typeof window[fn] === 'function') window[fn](); } catch(e) {}
        });
        if (interactive && typeof window.showToast === 'function') {
            window.showToast('✅ Canlı sunucu verileriyle başarıyla eşitlendi!', 'success');
        }
    } catch(e) {
        console.error('forceCloudSync error:', e);
        if (interactive && typeof window.showToast === 'function') {
            window.showToast('⚠️ Eşitleme hatası: ' + e.message, 'error');
        }
    }
};

/**
 * Firebase'e tek bir PUT isteği gönderir.
 * Başarılıysa true, başarısızsa hata fırlatır.
 */
async function _doFetch(payload) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000); // 20 saniye timeout
    try {
        const response = await fetch(API_URL, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            signal: controller.signal
        });
        clearTimeout(timeout);
        if (!response.ok) {
            const err = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
            throw new Error(err.error || `Sunucu hatası: ${response.status}`);
        }
        return true;
    } catch (e) {
        clearTimeout(timeout);
        if (e.name === 'AbortError') throw new Error('Bağlantı zaman aşımına uğradı (20sn)');
        throw e;
    }
}

/**
 * Kuyruğa bekleyen kayıt olduğunu işaretle.
 */
function _markPendingSync() {
    try { localStorage.setItem(SYNC_QUEUE_KEY, '1'); } catch(e) {}
}

/**
 * Kuyruktan bekleyen kayıt bayrağını temizle.
 */
function _clearPendingSync() {
    try { localStorage.removeItem(SYNC_QUEUE_KEY); } catch(e) {}
}

/**
 * Bekleyen kayıt var mı?
 */
function _hasPendingSync() {
    try { return localStorage.getItem(SYNC_QUEUE_KEY) === '1'; } catch(e) { return false; }
}

/**
 * Üstel geri-çekilmeli yeniden denemeyle Firebase'e kaydeder.
 * @param {number} attempt - Deneme sayısı (1'den başlar)
 */
async function saveToBackend(attempt = 1) {
    const MAX_ATTEMPTS = 4;
    const RETRY_DELAYS = [0, 4000, 12000, 36000]; // ms: anında, 4sn, 12sn, 36sn

    // 1. GÜVENLİK ENGELİ: Çevrimdışı Önbellek Koruması (Fallback Guard)
    // Eğer sayfa sunucudan canlı veriyi çekemeyip eski localStorage önbelleğiyle açıldıysa,
    // sunucudaki canlı veritabanını eski verilerle ezmesine ASLA izin verilmez!
    if (window.isFallbackOfflineMode) {
        if (navigator.onLine && DB && Array.isArray(DB.exams) && DB.exams.length > 0) {
            console.log('🛡️ Çevrimdışı koruması kaldırıldı (bağlantı aktif ve yerel sınav verisi mevcut).');
            window.isFallbackOfflineMode = false;
        } else {
            console.warn('🛡️ [GÜVENLİK ENGELİ] Sistem çevrimdışı önbellek modunda! Canlı sunucudaki güncel verilerin ezilmemesi için sunucuya kayıt durduruldu.');
            if (typeof _setCloudStatus === 'function') {
                _setCloudStatus('offline', '🛡️ Yerel Önbellek Modu (Sunucu Korundu)');
            }
            return;
        }
    }

    // 2. Güvenlik koruması: Personel veya veritabanı boş ise kayıt yapma
    if (!DB || !Array.isArray(DB.staff) || DB.staff.length === 0) {
        console.error('🚨 [Güvenlik] Personel listesi boş — Firebase kayıt iptal edildi.');
        return;
    }

    // 3. Gerileme Koruması (Anti-Regression Guard)
    // Eğer sunucudan en son yüklenen sınav sayısına göre yereldeki sınav sayısı şüpheli şekilde azaldıysa
    // (ve bu kasıtlı bir admin toplu silme işlemi değilse), kazara silinmeyi engelle.
    const currentExamCount = (DB.exams || []).length;
    if (window._lastLoadedExamCount && window._lastLoadedExamCount > 10 && currentExamCount < (window._lastLoadedExamCount * 0.6)) {
        console.error(`🚨 [GÜVENLİK ENGELİ] Kritik sınav kaybı riski algılandı! Yüklenen: ${window._lastLoadedExamCount}, Mevcut: ${currentExamCount}. Kayıt durduruldu.`);
        if (typeof window.showToast === 'function') {
            window.showToast('🚨 Kritik veri gerilemesi engellendi! Canlı sınav sayısı korunuyor.', 'error');
        }
        return;
    }

    // 4. Çevrimdışıysa kuyruğa al ve dur
    if (!navigator.onLine) {
        _markPendingSync();
        _setCloudStatus('offline', '🔴 Çevrimdışı — Yerel kayıt aktif');
        console.warn('📴 Çevrimdışı: veri kuyruğa alındı, bağlantı gelince gönderilecek.');
        return;
    }

    const isAdmin = sessionStorage.getItem('isAdmin') === 'true';

    // İlk deneme veya tekrar
    if (attempt === 1) {
        _isSyncing = true;
        _setCloudStatus('syncing', '🔄 Eşitleniyor...');
    } else {
        _setCloudStatus('retrying', `🟡 Yeniden deneniyor... (${attempt - 1}/${MAX_ATTEMPTS - 1})`);
    }

    const delay = RETRY_DELAYS[attempt - 1] || 0;
    if (delay > 0) {
        await new Promise(resolve => setTimeout(resolve, delay));
    }

    // 5. STALE OVERWRITE KORUMASI (Sunucu Son Güncelleme Kontrolü)
    // Sunucuya yazmadan önce Firebase'deki lastUpdated değerini hızlıca (birkaç byte) sorgula
    try {
        const checkController = new AbortController();
        const checkTimeout = setTimeout(() => checkController.abort(), 4000);
        const checkRes = await fetch(API_BASE_URL + "/gizli_yol_gtu_admin_data/lastUpdated.json?t=" + Date.now(), {
            signal: checkController.signal
        });
        clearTimeout(checkTimeout);

        if (checkRes.ok) {
            const remoteLastUpdated = await checkRes.json();
            if (remoteLastUpdated && window._lastLoadedServerTime) {
                const remoteTime = parseFlexibleTimestamp(remoteLastUpdated);
                const localBaseTime = parseFlexibleTimestamp(window._lastLoadedServerTime);

                // SADECE sunucu bizden yeniyse VE yerelde henüz kaydedilmemiş sınav değişikliği yoksa çakışma olarak ele al
                if (remoteTime > 0 && localBaseTime > 0 && remoteTime > (localBaseTime + 3000) && !window._hasLocalEdits) {
                    console.warn('⚠️ [ÇAKIŞMA KORUMASI] Sunucuya bizden sonra başka bir kullanıcı yazmış!', {
                        remote: remoteLastUpdated,
                        localBase: window._lastLoadedServerTime
                    });

                    _isSyncing = false;
                    _clearPendingSync();
                    if (typeof _setCloudStatus === 'function') {
                        _setCloudStatus('syncing', '🔄 Çakışma önlendi! Canlı veriler çekiliyor...');
                    }
                    if (typeof window.showToast === 'function') {
                        window.showToast('⚠️ Sunucuda başka biri değişiklik yaptı! Veri kaybını önlemek için sayfa güncelleniyor...', 'warning');
                    }

                    // Sunucudaki taze veriyi çek ve ekranı yenile
                    await loadFromDataJSON();
                    if (typeof renderAll === 'function') renderAll();
                    return;
                }
            }
        }
    } catch (checkErr) {
        console.warn("lastUpdated ön kontrolü ağ nedeniyle atlandı:", checkErr.message);
    }

    try {
        // Yeni zaman damgası ve versiyon bas
        const nowIso = new Date().toISOString();
        DB.lastUpdated = nowIso;
        DB.version = (DB.version || 1) + 1;

        const payload = JSON.stringify(DB);
        await _doFetch(payload);

        // Başarı - yerel referansları güncelle
        window._lastLoadedServerTime = nowIso;
        window._lastLoadedExamCount = (DB.exams || []).length;
        window._hasLocalEdits = false;
        window.isFallbackOfflineMode = false;
        _isSyncing = false;
        _clearPendingSync();
        _setCloudStatus('ok', '✅ Bulutla Eşitlendi');
        console.log(`✅ Firebase kayıt başarılı (deneme ${attempt}). Sınav: ${(DB.exams||[]).length}, Talep: ${(DB.requests||[]).length}, Zaman: ${nowIso}`);

    } catch (e) {
        console.warn(`⚠️ Firebase kayıt denemesi ${attempt} başarısız:`, e.message);

        if (attempt < MAX_ATTEMPTS) {
            // Tekrar dene
            const nextDelay = RETRY_DELAYS[attempt] || 36000;
            console.log(`🔄 ${nextDelay / 1000}sn sonra tekrar denenecek...`);
            await saveToBackend(attempt + 1);
        } else {
            // Tüm denemeler bitti
            _isSyncing = false;
            _markPendingSync(); // Kuyrukta beklet
            _setCloudStatus(isAdmin ? 'error' : 'hidden',
                isAdmin ? '🔴 Bağlantı Hatası — Yerel kayıt aktif' : '');
            console.error('❌ Firebase kayıt 4 denemede de başarısız. Veri kuyrukta bekliyor.', {
                message: e.message, apiUrl: API_URL
            });
            // Admin'e bildir (sessiz — toast kullan, alert değil)
            if (isAdmin && typeof window.showToast === 'function') {
                window.showToast('⚠️ Firebase\'e kaydedilemedi. İnternet bağlantınızı kontrol edin. Veriler yerel olarak korunuyor.', 'error');
            }
        }
    }
}

/**
 * Sayfa açıkken online/offline olaylarını dinler.
 * Bağlantı geri gelince bekleyen kuyruğu otomatik boşaltır.
 */
function initOfflineSyncListener() {
    // Çevrimdışı → durum güncellemesi
    window.addEventListener('offline', () => {
        _markPendingSync();
        _setCloudStatus('offline', '🔴 Çevrimdışı — Yerel kayıt aktif');
        console.warn('📴 İnternet bağlantısı kesildi.');
    });

    // Online → kuyrukta bekleyen veri varsa gönder
    window.addEventListener('online', async () => {
        console.log('📶 İnternet bağlantısı geri geldi.');
        _setCloudStatus('syncing', '🔄 Yeniden bağlanıyor...');

        if (_hasPendingSync()) {
            console.log('📤 Kuyrukta bekleyen veri gönderiliyor...');
            await saveToBackend(1);
        } else {
            _setCloudStatus('ok', '✅ Bağlantı Sağlandı');
        }
    });

    // Sayfa açılışında bekleyen kuyruk varsa gönder (önceki session'dan kalmış olabilir)
    if (_hasPendingSync() && navigator.onLine) {
        console.log('📤 Önceki session\'dan kalan bekleyen veri gönderiliyor...');
        setTimeout(() => saveToBackend(1), 2000);
    }

    console.log('🔌 Firebase çevrimdışı senkronizasyon dinleyicisi başlatıldı.');
}

if (typeof window !== 'undefined') {
    window.saveToBackend = saveToBackend;
    window.initOfflineSyncListener = initOfflineSyncListener;
}



let _saveToBackendDebounceTimer = null;
function debouncedSaveToBackend(delay = 1500) {
    if (_saveToBackendDebounceTimer) clearTimeout(_saveToBackendDebounceTimer);
    _saveToBackendDebounceTimer = setTimeout(() => {
        _saveToBackendDebounceTimer = null;
        if (typeof saveToBackend === 'function') {
            saveToBackend();
        }
    }, delay);
}
if (typeof window !== 'undefined') window.debouncedSaveToBackend = debouncedSaveToBackend;

function saveToLocalStorage() {
    // Halen local'e de kopyasını (cache) atıyoruz, çökmelerde vs. kullanmak için.
    // Depo dolsa bile DB'den (ör. işlem geçmişinden) hiçbir şey silinmez.
    if (yerelKopyaYaz(DB)) saveAutoSnapshot(DB, 'Yerel Değişiklik');

    // Sunucuya asenkron olarak yaz (tüm kullanıcılar için - debounced)
    debouncedSaveToBackend();
}

async function loadFromDataJSON() {
    try {
        console.log("Veriler sunucudan yükleniyor...", API_URL);
        const loadController = new AbortController();
        const loadTimeout = setTimeout(() => loadController.abort(), 15000); // 15sn timeout
        let response;
        try {
            response = await fetch(API_URL + '?t=' + new Date().getTime(), {
                signal: loadController.signal
            });
            clearTimeout(loadTimeout);
        } catch (fetchErr) {
            clearTimeout(loadTimeout);
            if (fetchErr.name === 'AbortError') {
                throw new Error('Firebase yükleme zaman aşımına uğradı (15sn). Yerel veri kullanılıyor.');
            }
            throw fetchErr;
        }
        if (!response.ok) throw new Error(`Ağ hatası: ${response.status}`);
        const data = await response.json();
        
        if (data === null) {
            console.log("Firebase veritabanı boş. Yerel/varsayılan verilerle devam ediliyor.");
            // Admin isek ilk veriyi hemen Firebase'e yazalım
            if (sessionStorage.getItem('isAdmin') === 'true') {
                setTimeout(saveToBackend, 1000);
            }
        } else if (data && typeof data === 'object' && Array.isArray(data.staff)) {
            // Preserve hardcoded lecturers and Math-focused staff if missing in loaded data
            if (!data.lecturers || data.lecturers.length === 0) {
                data.lecturers = DB.lecturers;
            } else {
                DB.lecturers.forEach(dl => {
                    if (!data.lecturers.some(l => l.name.toLowerCase() === dl.name.toLowerCase())) {
                        data.lecturers.push(dl);
                    }
                });
            }
            if (!data.courseCatalog || !Array.isArray(data.courseCatalog) || data.courseCatalog.length === 0) {
                data.courseCatalog = DEFAULT_COURSE_CATALOG;
            } else {
                const catMap = new Map();
                data.courseCatalog.forEach(c => { if (c && c.code) catMap.set(c.code.toUpperCase(), c); });
                DEFAULT_COURSE_CATALOG.forEach(dc => {
                    const code = dc.code.toUpperCase();
                    if (!catMap.has(code)) {
                        data.courseCatalog.push(dc);
                        catMap.set(code, dc);
                    } else {
                        const existing = catMap.get(code);
                        if (dc.lecturer && (!existing.lecturer || existing.lecturer !== dc.lecturer)) {
                            existing.lecturer = dc.lecturer;
                        }
                    }
                });
            }
            if (!data.courseLecturers || Object.keys(data.courseLecturers).length === 0) {
                data.courseLecturers = DB.courseLecturers;
            } else {
                // 2026-2027 Güz güncel eşleştirmelerini mevcut olanlarla güvenle birleştir
                data.courseLecturers = Object.assign({}, data.courseLecturers, DB.courseLecturers);
            }

            DB = data;
            if (!DB.constraints) DB.constraints = {};
            if (!DB.requests) DB.requests = []; // Eksikse başlat
            if (!Array.isArray(DB.externalRoomBlocks)) DB.externalRoomBlocks = [];
            if (!Array.isArray(DB.weeklyRoomBlocks)) DB.weeklyRoomBlocks = [];
            if (!DB.classroomPlannerSettings || typeof DB.classroomPlannerSettings !== 'object') {
                DB.classroomPlannerSettings = { dayStart: '08:30', dayEnd: '21:30', bufferMinutes: 15, minGapMinutes: 45 };
            }
            cleanExpiredConstraints(true);

            // CANLI SENKRONİZASYON BİLGİLERİ GÜNCELLE
            window.isFallbackOfflineMode = false;
            window._lastLoadedServerTime = data.lastUpdated || new Date().toISOString();
            window._lastLoadedExamCount = Array.isArray(data.exams) ? data.exams.length : 0;

            // Veriyi lokal hafızaya (cache) alalım
            yerelKopyaYaz(DB);
            // Snapshot Kasasına otomatik anlık görüntü kaydet
            saveAutoSnapshot(DB, 'Bulut Senkronizasyonu');
            console.log("Veriler başarıyla yüklendi. Kısıt sayısı:", Object.keys(DB.constraints).length);
            console.log("Veriler başarıyla yüklendi.");
            // Mevcut tüm sınavları yeni 17:00 parçalı katsayı sistemine göre yeniden hesapla
            recalculateAllScores();
            console.log("Puan yeniden hesaplama tamamlandı (sunucu verisi).");
        } else {
            console.error("Sunucudan gelen veri geçersiz formatta!", data);
            throw new Error("Geçersiz veri formatı");
        }
    } catch (e) {
        console.warn("API başarıyla okunamadı, localStorage veya Snapshot Kasası kullanılarak deneniyor...", e);
        
        // GÜVENLİK ENGELİ: Çevrimdışı fallback modu aktif
        window.isFallbackOfflineMode = true;
        if (typeof _setCloudStatus === 'function') {
            _setCloudStatus('offline', '🔴 Çevrimdışı Önbellek — Sunucu Korumalı');
        }
        console.warn('🛡️ [KORUMA] Sunucudan güncel veri çekilemedi. Canlı veritabanının eski önbellekle ezilmesini önlemek için sunucuya kayıt durduruldu.');

        const saved = localStorage.getItem(DB_KEY);
        let loaded = false;
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed && Array.isArray(parsed.staff) && parsed.staff.length > 0) {
                    if (!parsed.lecturers || parsed.lecturers.length === 0) {
                        parsed.lecturers = DB.lecturers;
                    }
                    DB = parsed;
                    cleanExpiredConstraints(true);
                    recalculateAllScores();
                    loaded = true;
                    saveAutoSnapshot(DB, 'Yerel Önbellekten Başlatma');
                    console.log("Puan yeniden hesaplama tamamlandı (localStorage verisi).");
                }
            } catch (parseError) {
                console.error("LocalStorage verisi bozuk!", parseError);
            }
        }

        if (!loaded) {
            const vault = getSavedSnapshots();
            if (vault && vault.length > 0 && vault[0].data) {
                console.log("🛡️ LocalStorage boş/bozuk, Snapshot Kasasındaki en son yedek devreye alındı:", vault[0].displayDate);
                DB = JSON.parse(JSON.stringify(vault[0].data));
                recalculateAllScores();
                yerelKopyaYaz(DB);
                loaded = true;
                saveAutoSnapshot(DB, 'Kasa Yedeğinden Kurtarma');
            }
        }
    }
    
    // Eksik hocaları ve eşleştirmeleri yüklenen veritabanına enjekte et
    ensureDefaultLecturersAndCoursesMigrated();
}

function ensureDefaultLecturersAndCoursesMigrated() {
    if (!DB) return;
    if (!DB.lecturers) DB.lecturers = [];
    if (!DB.courseLecturers) DB.courseLecturers = {};
    if (!DB.courseCatalog || !Array.isArray(DB.courseCatalog)) DB.courseCatalog = DEFAULT_COURSE_CATALOG.slice();

    const defaultLecturers = [
        { name: "Mustafa AKKURT", title: "Prof. Dr." },
        { name: "Nuri ÇELİK", title: "Prof. Dr." },
        { name: "Oğul ESEN", title: "Prof. Dr." },
        { name: "Mansur İSGENDEROĞLU (İSMAİLOV)", title: "Prof. Dr." },
        { name: "Emil NOVRUZ", title: "Prof. Dr." },
        { name: "Sibel ÖZKAN", title: "Prof. Dr." },
        { name: "Serkan SÜTLÜ", title: "Prof. Dr." },
        { name: "Coşkun YAKAR (Bölüm Başkanı)", title: "Prof. Dr." },
        { name: "Nursel EREY", title: "Doç. Dr." },
        { name: "Gülden GÜN POLAT", title: "Doç. Dr." },
        { name: "Feray HACIVELİOĞLU", title: "Doç. Dr." },
        { name: "Roghayeh HAFEZIEH", title: "Doç. Dr." },
        { name: "Fatma KARAOĞLU CEYHAN", title: "Doç. Dr." },
        { name: "Ayten KOÇ", title: "Doç. Dr." },
        { name: "Işıl ÖNER", title: "Doç. Dr." },
        { name: "Hülya ÖZTÜRK", title: "Doç. Dr." },
        { name: "Ayşe SÖNMEZ", title: "Doç. Dr." },
        { name: "Selçuk TOPAL", title: "Doç. Dr." },
        { name: "Gülşen ULUCAK", title: "Doç. Dr." },
        { name: "Hadi ALIZADEH", title: "Dr. Öğr. Üyesi" },
        { name: "Keremcan DOĞAN", title: "Dr. Öğr. Üyesi" },
        { name: "Tuğba MAHMUTÇEPOĞLU", title: "Dr. Öğr. Üyesi" },
        { name: "Samire YAZAR", title: "Dr. Öğr. Üyesi" },
        { name: "Benan DURUKAN", title: "Öğr.Gör." },
        { name: "Fatih KINDAZ", title: "Öğr. Gör. Dr." },
        { name: "Zeynep Karadeniz Cısdık", title: "Öğr. Gör." },
        { name: "Orkun Canbek", title: "Öğr. Gör." },
        { name: "Oğuzhan DURSUN", title: "Öğr. Gör. Dr." },
        { name: "Pelin Ayşe GÖKGÖZ", title: "Araş. Gör. Dr." },
        { name: "Eda GOLDENBERG", title: "Doç. Dr." }
    ];

    let modified = false;

    defaultLecturers.forEach(dl => {
        const exists = DB.lecturers.some(l => 
            l.name.toLocaleLowerCase('tr').trim() === dl.name.toLocaleLowerCase('tr').trim()
        );
        if (!exists) {
            DB.lecturers.push(dl);
            modified = true;
        }
    });

    // Eksik katalog derslerini tamamla ve güncellenmiş hocaları senkronize et
    const catMap = new Map();
    DB.courseCatalog.forEach(c => { if (c && c.code) catMap.set(c.code.toUpperCase(), c); });
    DEFAULT_COURSE_CATALOG.forEach(dc => {
        const code = dc.code.toUpperCase();
        if (!catMap.has(code)) {
            DB.courseCatalog.push(dc);
            catMap.set(code, dc);
            modified = true;
        } else {
            const existing = catMap.get(code);
            if (dc.lecturer && existing.lecturer !== dc.lecturer) {
                existing.lecturer = dc.lecturer;
                modified = true;
            }
        }
    });

    // 2026-2027 Güz güncel ders eşleştirmelerini senkronize et
    DEFAULT_COURSE_CATALOG.forEach(c => {
        if (c.lecturer) {
            const fullKey = `${c.code} - ${c.name}`;
            if (DB.courseLecturers[fullKey] !== c.lecturer) {
                DB.courseLecturers[fullKey] = c.lecturer;
                modified = true;
            }
            if (DB.courseLecturers[c.code] !== c.lecturer) {
                DB.courseLecturers[c.code] = c.lecturer;
                modified = true;
            }
            if (DB.courseLecturers[c.name] !== c.lecturer) {
                DB.courseLecturers[c.name] = c.lecturer;
                modified = true;
            }
        }
    });

    // E-posta şablonları kontrolü ve veri göçü
    ensureTemplatesExist();

    if (modified) {
        console.log("2026-2027 Güz Ders Kataloğu ve Öğretim Elemanı eşleştirmeleri senkronize edildi.");
        yerelKopyaYaz(DB);
    }
}

function ensureTemplatesExist() {
    if (!DB) return;
    if (!DB.templates) DB.templates = {};
    
    let modified = false;

    if (!DB.templates.cancel_email_subject) {
        DB.templates.cancel_email_subject = "❌ Görev İptal Edildi: {sinav_adi} | {tarih}";
        modified = true;
    }
    
    if (!DB.templates.cancel_email_body) {
        DB.templates.cancel_email_body = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f4f4f4; padding: 20px; border-radius: 10px;">
  <div style="background: linear-gradient(135deg, #ef4444, #dc2626); padding: 30px; border-radius: 10px 10px 0 0; text-align: center;">
    <h1 style="color: white; margin: 0; font-size: 22px;">&#10060; Görev İptal Bildirimi</h1>
    <p style="color: #fca5a5; margin: 8px 0 0 0; font-size: 14px;">GTU Matematik Bölümü - Gözetmenlik Sistemi</p>
  </div>
  <div style="background: white; padding: 30px; border-radius: 0 0 10px 10px;">
    <p style="font-size: 15px; color: #374151;">Sayın <strong>{personel_adi} Hocam</strong>,</p>
    <p style="font-size: 15px; color: #374151; line-height: 1.6;">Atandığınız sınavdaki gözetmenlik göreviniz <strong>iptal edilmiştir</strong>. Bilgileri aşağıda bulabilirsiniz.</p>
    <div style="background: #fef2f2; border-left: 4px solid #ef4444; padding: 20px; border-radius: 8px; margin: 20px 0;">
      <table style="width: 100%; border-collapse: collapse; font-size: 14px; color: #374151;">
        <tr><td style="padding: 8px 0; font-weight: bold; color: #991b1b; width: 140px;">&#128218; Sınav Adı</td><td style="padding: 8px 0;"><strong>{sinav_adi}</strong></td></tr>
        <tr><td style="padding: 8px 0; font-weight: bold; color: #991b1b;">&#128100; Dersi Veren</td><td style="padding: 8px 0;">{dersi_veren}</td></tr>
        <tr><td style="padding: 8px 0; font-weight: bold; color: #991b1b;">&#128197; Tarih</td><td style="padding: 8px 0;">{tarih}</td></tr>
        <tr><td style="padding: 8px 0; font-weight: bold; color: #991b1b;">&#128336; Saat</td><td style="padding: 8px 0;">{saat}</td></tr>
        <tr><td style="padding: 8px 0; font-weight: bold; color: #991b1b;">&#127979; Derslik</td><td style="padding: 8px 0;">{derslik}</td></tr>
      </table>
    </div>
    <p style="font-size: 13px; color: #9ca3af; margin-top: 30px;">Bu mesaj GTU Matematik Bölümü Gözetmenlik Sistemi tarafından otomatik olarak gönderilmiştir.</p>
  </div>
</div>`;
        modified = true;
    }

    if (modified) {
        console.log("Görev iptali e-posta şablonları eklendi.");
        yerelKopyaYaz(DB);
    }
}

/**
 * TALEP OTOMATİK SONA ERME
 * Sınav tarihi geçmiş olan pending/open talepleri 'expired' olarak işaretler.
 * - Hem talebi açan (initiator) hem de atanan (receiver) varsa her ikisine bildirim gider.
 * - Admin günlüğüne kayıt düşülür.
 * @returns {{ expired: number }} Sona erdirilen talep sayısı
 */
function autoExpireRequests() {
    if (!DB.requests || DB.requests.length === 0) return { expired: 0 };

    const now = new Date();
    let expiredCount = 0;

    DB.requests.forEach(req => {
        // Zaten kapanmış talepler
        if (!['pending', 'open'].includes(req.status)) return;

        // İlgili sınavı bul
        const exam = DB.exams.find(e => String(e.id) === String(req.examId));
        let examEnd;

        if (exam) {
            const examStart = getSafeDate(exam.date, exam.time);
            examEnd = new Date(examStart.getTime() + (exam.duration || 60) * 60000);
        } else if (req.examDate && req.examTime) {
            // Sınav silinmişse talepteki tarihe bak
            const examStart = getSafeDate(req.examDate, req.examTime);
            examEnd = new Date(examStart.getTime() + 60 * 60000);
        } else {
            // Sınav bilgisi hiç yoksa talebi sona erdir
            examEnd = new Date(0);
        }

        if (examEnd <= now) {
            req.status = 'expired';
            req.expiredAt = now.toISOString();
            expiredCount++;

            // Bildirim: Talebi açan kişiye
            if (!DB.notifications) DB.notifications = {};
            const initiatorId = req.initiatorId;
            if (initiatorId) {
                if (!Array.isArray(DB.notifications[initiatorId])) DB.notifications[initiatorId] = [];
                DB.notifications[initiatorId].unshift({
                    id: Date.now() + Math.random(),
                    message: `⏰ "${req.examName || 'Sınav'}" için açtığınız yer değiştirme talebi, sınav tarihi geçtiği için otomatik olarak sona erdi.`,
                    type: 'request_expired',
                    createdAt: now.toISOString(),
                    isRead: false
                });
            }

            // Bildirim: Alıcı varsa ona da
            const receiverId = req.receiverId;
            if (receiverId && receiverId !== initiatorId) {
                if (!Array.isArray(DB.notifications[receiverId])) DB.notifications[receiverId] = [];
                DB.notifications[receiverId].unshift({
                    id: Date.now() + Math.random(),
                    message: `⏰ "${req.examName || 'Sınav'}" için size yönlendirilmiş yer değiştirme talebi, sınav tarihi geçtiği için sona erdi.`,
                    type: 'request_expired',
                    createdAt: now.toISOString(),
                    isRead: false
                });
            }
        }
    });

    if (expiredCount > 0) {
        saveToLocalStorage();
        logAction('system', 'Talep Otomatik Sona Erme', `${expiredCount} talep sınav tarihi geçtiği için otomatik olarak sona erdirildi.`);
        console.log(`✅ ${expiredCount} süresi dolmuş talep 'expired' olarak işaretlendi.`);
    }

    return { expired: expiredCount };
}
window.autoExpireRequests = autoExpireRequests;

/**
 * Görev Çakışmalarını Tespit Et
 * @returns {Set<number>} Çakışan sınav ID'leri
 */
function getConflicts() {
    const conflicts = new Set();
    const sortedExams = DB.exams.filter(e => !e.yonetimeOzel).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

    for (let i = 0; i < sortedExams.length; i++) {
        const examA = sortedExams[i];
        const startA = getSafeDate(examA.date, examA.time);
        const endA = new Date(startA.getTime() + (examA.duration + 15) * 60000); // 15 dk geçiş süresi

        for (let j = i + 1; j < sortedExams.length; j++) {
            const examB = sortedExams[j];
            
            // Farklı günlerse bakmaya gerek yok (sıralı olduğu için sonraki de farklıdır)
            if (examA.date !== examB.date) break;
            
            // Aynı gözetmen mi?
            if (examA.proctorId === examB.proctorId) {
                const startB = getSafeDate(examB.date, examB.time);
                
                // Zaman çakışması kontrolü (A bitmeden B başlıyorsa)
                if (startB < endA) {
                    conflicts.add(examA.id);
                    conflicts.add(examB.id);
                }
            }
        }
    }
    return conflicts;
}

/**
 * Derslik Çakışmalarını Tespit Et
 * @returns {Set<number>} Çakışan sınav ID'leri
 */
function getLocationConflicts() {
    const conflicts = new Set();
    const sortedExams = DB.exams.filter(e => !e.yonetimeOzel).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

    for (let i = 0; i < sortedExams.length; i++) {
        const examA = sortedExams[i];
        if (!examA.location || examA.location === "-") continue;

        const startA = getSafeDate(examA.date, examA.time);
        const endA = new Date(startA.getTime() + examA.duration * 60000);

        for (let j = i + 1; j < sortedExams.length; j++) {
            const examB = sortedExams[j];
            if (examA.date !== examB.date) break;
            if (!examB.location || examB.location === "-") continue;

            const startB = getSafeDate(examB.date, examB.time);

            // Aynı yer ve zaman kesişmesi mi?
            if (examA.location.trim() === examB.location.trim()) {
                // Eğer sınav adı, tarihi ve saati aynıysa, aynı sınavdır, çakışma değildir
                if (examA.name === examB.name && examA.date === examB.date && examA.time === examB.time) {
                    continue;
                }
                if (startB < endA) {
                    conflicts.add(examA.id);
                    conflicts.add(examB.id);
                }
            }
        }
    }
    return conflicts;
}



/**
 * Sınav Programını Sıfırla ama Puanları Koru
 */
/**
 * Sınav Programını Sıfırla ama Puanları Koru
 */
function resetExamsButKeepScores() {
    DB.exams = [];
    DB.staff.forEach(s => {
        s.taskCount = 0;
    });
    saveToLocalStorage();
}

/**
 * İstatistik ve Analiz Paneli için detaylı verileri hazırla
 */
function getDetailedStats() {
    const stats = {
        categories: {
            "Hafta İçi / Gündüz": 0,
            "Hafta İçi / Akşam": 0,
            "Hafta Sonu / Gündüz": 0,
            "Hafta Sonu / Akşam": 0
        },
        staffStats: []
    };

    DB.staff.forEach(staff => {
        const staffData = {
            id: staff.id,
            name: staff.name,
            totalScore: staff.totalScore,
            totalTasks: staff.taskCount || 0,
            breakdown: {
                "Hafta İçi / Gündüz": 0,
                "Hafta İçi / Akşam": 0,
                "Hafta Sonu / Gündüz": 0,
                "Hafta Sonu / Akşam": 0
            }
        };

        // Bu personelin görevlerini bul ve kategorize et
        puanSinavlari().forEach(ex => {
            const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
            if (pIds.includes(staff.id)) {
                // Tarih formatını güvenli hale getir
                const dateParts = ex.date.split('-');
                const dateObj = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
                const minutes = timeToMins(ex.time);
                const isWeekend = haftaSonuVeyaTatil(dateObj);
                const isWorkHours = (minutes >= 510 && minutes < 1050); // 08:30 - 17:30

                let category = "";
                if (isWeekend) {
                    category = isWorkHours ? "Hafta Sonu / Gündüz" : "Hafta Sonu / Akşam";
                } else {
                    category = isWorkHours ? "Hafta İçi / Gündüz" : "Hafta İçi / Akşam";
                }

                staffData.breakdown[category]++;
                stats.categories[category]++;
            }
        });

        stats.staffStats.push(staffData);
    });

    // Puanlara göre sırala
    stats.staffStats.sort((a, b) => b.totalScore - a.totalScore);

    return stats;
}

// Global'e aç
window.getDetailedStats = getDetailedStats;

/**
 * AKILLI TAKAS EŞLEŞTİRİCİ (MATCHMAKER)
 * Bir hoca için "mükemmel" takas adaylarını bulur.
 */
function findSmartSwaps(myStaffId) {
    if (!myStaffId) return [];
    
    const myStaff = DB.staff.find(s => String(s.id) === String(myStaffId));
    if (!myStaff) return [];

    const now = Date.now();

    // Seçili personelin sınavlarını bul
    const myExams = DB.exams.filter(ex => {
        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        const isMyExam = pIds.includes(myStaff.id);
        if (!isMyExam) return false;
        // Sabit (hoca talebi) görev takasa önerilmez
        if (sabitGozetmenMi(ex, myStaff.id)) return false;
        
        // Geçmiş sınavları ele (Sınavın bitiş saatini baz alıyoruz)
        const examEnd = getSafeDate(ex.date, ex.time).getTime() + (ex.duration || 60) * 60000;
        return examEnd > now;
    });
    
    // Sorunlu sınavları (kısıt ihlali olanlar) tespit et
    const problematicExams = myExams.filter(ex => !isAvailable(myStaff.name, ex.date, ex.time, ex.duration));
    
    // Eğer sorunlu sınav varsa önce onları çözmeye çalış, yoksa tüm sınavları değerlendir
    const targetExams = problematicExams.length > 0 ? problematicExams : myExams;

    const matches = [];
    const seenCombos = new Set(); // Aynı takas ikilisini tekrar ekleme

    DB.exams.forEach(otherEx => {
        // Geçmiş sınavları ele
        const otherExamEnd = getSafeDate(otherEx.date, otherEx.time).getTime() + (otherEx.duration || 60) * 60000;
        if (otherExamEnd <= now) return;

        // Kendi sınavım olmasın
        const otherPids = otherEx.proctorIds || (otherEx.proctorId ? [otherEx.proctorId] : []);
        if (otherPids.includes(myStaff.id)) return;

        // Karşı taraftaki her bir gözetmen için kontrol et
        otherPids.forEach(otherPid => {
            const otherStaff = DB.staff.find(s => String(s.id) === String(otherPid));

            if (!otherStaff) return;
            if (sabitGozetmenMi(otherEx, otherPid)) return;

            targetExams.forEach(myEx => {
                const comboKey = `${myEx.id}-${otherEx.id}-${otherStaff.id}`;
                if (seenCombos.has(comboKey)) return;

                // KARŞILIKLI UYGUNLUK KONTROLÜ:
                // 1. Ben diğer hocanın sınavına gidebiliyor muyum? (Mevcut sınavımı bırakacağımı varsayarak)
                const canIGoToOther = isProctorTrulyFree(myStaff.id, otherEx.date, otherEx.time, otherEx.duration, myEx.id, false, "",
                    Object.assign({}, otherEx, { ayrilan: [otherStaff.id] }));

                // 2. Diğer hoca benim sınavıma gelebiliyor mu? (Kendi sınavını bırakacağını varsayarak)
                const canOtherGoToMine = isProctorTrulyFree(otherStaff.id, myEx.date, myEx.time, myEx.duration, otherEx.id, false, "",
                    Object.assign({}, myEx, { ayrilan: [myStaff.id] }));

                if (canIGoToOther && canOtherGoToMine) {
                    matches.push({
                        id: Math.random().toString(36).substr(2, 9),
                        myExam: myEx,
                        otherExam: otherEx,
                        otherStaff: otherStaff,
                        priority: problematicExams.includes(myEx) ? 2 : 1, // Kısıt ihlali olanlar daha öncelikli
                        reason: problematicExams.includes(myEx) ? "⚠️ Çakışma Çözümü" : "⚖️ Yük Dengeleme"
                    });
                    seenCombos.add(comboKey);
                }
            });
        });
    });

    // Önce yüksek öncelikli (çakışma çözümü), sonra puan dengesini en çok iyileştiren, sonra en yakın tarih
    matches.forEach(m => { m.denge = takasDengeEtkisi(m.myExam, myStaff.id, m.otherExam, m.otherStaff.id); });
    return matches.sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        const da = a.denge ? a.denge.degisim : 0, db = b.denge ? b.denge.degisim : 0;
        if (Math.abs(da - db) > 0.01) return da - db;
        return a.myExam.date.localeCompare(b.myExam.date);
    });
}

/**
 * TAKASIN PUAN DENGESİNE ETKİSİ
 * A sınavı aId'de, B sınavı bId'de; takasta A → bId'ye, B → aId'ye geçer.
 * Takas yalnızca iki kişinin toplam puanını (totalScore = taban + sınav puanları) değiştirir;
 * havuzun ortalaması aynı kaldığı için en dengeli takas, takastan sonra aradaki farkı en küçük yapandır.
 * Sınav dışı görevlerin puanı totalScore'a değil nonExamScore'a yazıldığından hesaba katılmaz.
 * @returns {{aOnce, aSonra, bOnce, bSonra, farkOnce, farkSonra, degisim, durum: 'iyilesir'|'notr'|'bozar'}|null}
 */
function takasDengeEtkisi(examA, aId, examB, bId) {
    if (!examA || !examB || typeof DB === 'undefined' || !Array.isArray(DB.staff)) return null;
    const A = DB.staff.find(s => String(s.id) === String(aId));
    const B = DB.staff.find(s => String(s.id) === String(bId));
    if (!A || !B) return null;
    const sayilir = (ex) => !(typeof shouldCountAsNonExam === 'function' && shouldCountAsNonExam(ex));
    const pA = sayilir(examA) ? (parseFloat(examA.score) || 0) : 0;
    const pB = sayilir(examB) ? (parseFloat(examB.score) || 0) : 0;
    const r2 = (v) => Math.round(v * 100) / 100;
    const aOnce = parseFloat(A.totalScore) || 0, bOnce = parseFloat(B.totalScore) || 0;
    const aSonra = r2(aOnce - pA + pB), bSonra = r2(bOnce - pB + pA);
    const farkOnce = r2(Math.abs(aOnce - bOnce)), farkSonra = r2(Math.abs(aSonra - bSonra));
    const degisim = r2(farkSonra - farkOnce);
    return {
        aOnce: r2(aOnce), aSonra, bOnce: r2(bOnce), bSonra, farkOnce, farkSonra, degisim,
        durum: degisim < -0.05 ? 'iyilesir' : degisim > 0.05 ? 'bozar' : 'notr'
    };
}

/** "⚖️ Dengeyi iyileştirir · aranızdaki fark 50 → 6 puan" */
function takasDengeYazisi(etki) {
    if (!etki) return '';
    const f = (v) => (Math.round(v * 10) / 10).toLocaleString('tr-TR');
    const fark = `aradaki puan farkı ${f(etki.farkOnce)} → ${f(etki.farkSonra)}`;
    if (etki.durum === 'iyilesir') return `⚖️ Dengeyi iyileştirir · ${fark}`;
    if (etki.durum === 'bozar') return `⚠️ Dengeyi bozar · ${fark}`;
    return `➖ Dengeyi değiştirmez · ${fark}`;
}

/**
 * SABİT GÖZETMEN: hocanın özellikle istediği gözetmen o sınavdan alınmaz.
 * exam.sabitGozetmenler = { "<staffId>": { not, tarih, kim } }
 * Adalet simülasyonu bu görevleri taşımaz; takas önerilerinde karşı tarafa önerilmez.
 * Gözetmen sınavdan başka yolla çıkarılırsa kayıt anlamını yitirir (proctorIds'te değilse sabit sayılmaz).
 */
function sabitGozetmenMi(exam, staffId) {
    if (!exam || staffId == null || !exam.sabitGozetmenler || typeof exam.sabitGozetmenler !== 'object') return false;
    if (!exam.sabitGozetmenler[String(staffId)]) return false;
    const ids = Array.isArray(exam.proctorIds) && exam.proctorIds.length ? exam.proctorIds : (exam.proctorId ? [exam.proctorId] : []);
    return ids.map(String).includes(String(staffId));
}

function sabitGozetmenBilgisi(exam, staffId) {
    return sabitGozetmenMi(exam, staffId) ? exam.sabitGozetmenler[String(staffId)] : null;
}

/** Gözetmeni sınavda sabitler / sabitlemeyi kaldırır. @returns {boolean} değişti mi */
function sabitGozetmenAyarla(examId, staffId, sabit, not = '') {
    const ex = (DB.exams || []).find(e => String(e.id) === String(examId));
    if (!ex) return false;
    const ids = (Array.isArray(ex.proctorIds) && ex.proctorIds.length ? ex.proctorIds : (ex.proctorId ? [ex.proctorId] : [])).map(String);
    const sid = String(staffId);
    if (sabit && !ids.includes(sid)) return false;
    const harita = (ex.sabitGozetmenler && typeof ex.sabitGozetmenler === 'object') ? { ...ex.sabitGozetmenler } : {};
    if (sabit) {
        harita[sid] = { not: String(not || '').trim() || 'Hoca talebi', tarih: new Date().toISOString() };
    } else {
        if (!harita[sid]) return false;
        delete harita[sid];
    }
    if (Object.keys(harita).length) ex.sabitGozetmenler = harita; else delete ex.sabitGozetmenler;
    if (typeof window !== 'undefined') window._hasLocalEdits = true;
    DB.lastUpdated = new Date().toISOString();
    if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
    const st = (DB.staff || []).find(s => String(s.id) === sid);
    if (typeof logAction === 'function') {
        logAction('admin', 'Sabit Gözetmen', `${ex.name} (${ex.date}): ${st ? st.name : sid} ${sabit ? `sabitlendi (${harita[sid].not})` : 'sabitlemesi kaldırıldı'}.`);
    }
    return true;
}

/** Gelecekteki sabit görevler: [{exam, staffId, not}] (simülatör notu için) */
function sabitGorevler(exams) {
    const liste = exams || (typeof DB !== 'undefined' && Array.isArray(DB.exams) ? DB.exams : []);
    const simdi = Date.now();
    const sonuc = [];
    liste.forEach(ex => {
        if (!ex || !ex.sabitGozetmenler || !ex.date) return;
        if (getSafeDate(ex.date, ex.time || '00:00').getTime() <= simdi) return;
        Object.keys(ex.sabitGozetmenler).forEach(sid => {
            if (sabitGozetmenMi(ex, sid)) sonuc.push({ exam: ex, staffId: sid, not: ex.sabitGozetmenler[sid].not || '' });
        });
    });
    return sonuc;
}

if (typeof window !== 'undefined') {
    window.sabitGozetmenMi = sabitGozetmenMi;
    window.sabitGozetmenBilgisi = sabitGozetmenBilgisi;
    window.sabitGozetmenAyarla = sabitGozetmenAyarla;
    window.sabitGorevler = sabitGorevler;
    window.takasDengeEtkisi = takasDengeEtkisi;
    window.takasDengeYazisi = takasDengeYazisi;
}

/**
 * Akıllı Takas Talebi Oluştur
 */
function requestSmartSwap(myExamId, otherExamId, otherStaffId, myStaffId) {
    if (!DB.requests) DB.requests = [];

    const myExam = DB.exams.find(e => String(e.id) === String(myExamId));
    const otherExam = DB.exams.find(e => String(e.id) === String(otherExamId));
    const me = DB.staff.find(s => String(s.id) === String(myStaffId));
    const otherMember = DB.staff.find(s => String(s.id) === String(otherStaffId));

    if (!myExam || !otherExam || !me || !otherMember) {
        return { success: false, message: "Sınav veya personel bilgisi eksik!" };
    }

    const newRequest = {
        id: Date.now(),
        type: 'smart_swap',
        status: 'pending',
        createdAt: new Date().toISOString(),
        initiatorId: me.id,
        receiverId: otherMember.id,
        initiatorName: me.name, // UI'da görünmesi için eklendi
        examId: myExam.id, // Benim devretmek istediğim
        targetExamId: otherExam.id, // Karşıdan almak istediğim
        message: `Akıllı Takas Teklifi: "${myExam.name}" görevimi senin "${otherExam.name}" görevinle değiştirmek istiyorum.`
    };

    DB.requests.push(newRequest);
    
    // Karşı tarafa bildirim gönder
    if (!DB.notifications) DB.notifications = {};
    if (!Array.isArray(DB.notifications[otherMember.id])) DB.notifications[otherMember.id] = [];
    if (!DB.templates) {
        DB.templates = {
            swap_request: "Merhaba {alici_adi},\n\n{tarih} tarihindeki {sinav_adi} sınavımdaki görevimi seninle takas etmek istiyorum. Onay verirsen yöneticiye bildireceğim.\n\nİyi çalışmalar,\n{gonderen_adi}",
            assignment_email_subject: "Yeni Görev Ataması: {sinav_adi}",
            assignment_email_body: "Sayın {personel_adi},\n\n{tarih} tarihinde saat {saat}'de yapılacak olan \"{sinav_adi}\" sınavına gözetmen olarak atandınız.\n\nDersi Veren: {dersi_veren}\nDerslik: {derslik}\nSüre: {sure} dakika\nPuan: {puan}\n\nİyi çalışmalar dileriz.",
            update_email_subject: "Görev Değişikliği: {sinav_adi}",
            update_email_body: "Sayın {personel_adi},\n\n{tarih} tarihindeki \"{sinav_adi}\" sınavı görevinizde güncelleme yapılmıştır.\n\nYeni Bilgiler:\nSaat: {saat}\nDerslik: {derslik}\nSüre: {sure} dakika\n\nLütfen sistem üzerinden kontrol ediniz."
        };
    }
    if (!DB.emailSettings) {
        DB.emailSettings = {
            enabled: false,
            provider: 'smtpjs', // 'smtpjs' or 'api'
            smtpToken: '', // For SmtpJS
            apiEndpoint: '', // For custom API
            fromEmail: 'noreply@gtu.edu.tr'
        };
    }
    DB.notifications[otherMember.id].unshift({
        id: Date.now() + 1,
        message: `🔄 **Akıllı Takas Teklifi:** ${me.name}, ${formatTarih(myExam.date)} tarihindeki görevini seninle takas etmek istiyor.`,
        type: 'smart_swap_request',
        requestId: newRequest.id,
        createdAt: new Date().toISOString(),
        isRead: false
    });

    saveToLocalStorage();
    logAction('user', 'Akıllı Takas Talebi', `${me.name} -> ${otherMember.name} (Sınavlar: ${myExam.name} ↔ ${otherExam.name})`);
    
    // Anlık Webhook ve E-posta bildirimi tetikle
    dispatchNotificationEvent('swap_offer', {
        initiatorName: me.name,
        receiverName: otherMember.name,
        receiverId: otherMember.id,
        initiatorExamName: myExam.name,
        receiverExamName: otherExam.name,
        examDate: myExam.date,
        examTime: myExam.time,
        requestId: newRequest.id
    });

    return { success: true, message: "Takas teklifi başarıyla gönderildi!" };
}

// Global'e aç
window.findSmartSwaps = findSmartSwaps;
window.requestSmartSwap = requestSmartSwap;

/**
 * TÜM MEVCUT SINAVLARI YENİDEN HESAPLA (17:00 parçalı katsayı düzeltmesi)
 * Taban puanları (baseScore) KORUNUR, sadece sınavlardan gelen puanlar yeniden hesaplanır.
 * Mantık:
 *   - s.baseScore  : Sınavlardan bağımsız, manuel/önceki dönem taban puanı (korunur)
 *   - s.totalScore : baseScore + tüm sınavlardan hesaplanan puan
 *   - s.taskCount  : Sadece sistemdeki sınavlardan gelen görev sayısı
 */
/**
 * GÖZETMEN BAZINDA SÜRE VE PUAN
 * Aynı sınavda farklı dersliklerde görev yapan gözetmenlerin süreleri farklı olabilir.
 * Gözetmenin kendi kaydı (ex.gozetmenSuresi_<id>) varsa süre/saat/puan ondan, yoksa sınavdan gelir.
 */
function getProctorDurationRecord(ex, pid) {
    const BK = (typeof window !== 'undefined' && window.BildirimKurallari) || null;
    if (BK) return BK.gozetmenSureKaydi(ex, pid);
    const k = ex && pid != null ? ex['gozetmenSuresi_' + pid] : null;
    return (k && parseInt(k.sure, 10) > 0) ? k : null;
}
function getProctorExamDuration(ex, pid) {
    const k = getProctorDurationRecord(ex, pid);
    return k ? parseInt(k.sure, 10) : (parseInt(ex && (ex.actualDuration || ex.duration), 10) || 60);
}
function getProctorExamTime(ex, pid) {
    const k = getProctorDurationRecord(ex, pid);
    return (k && k.saat) ? k.saat : (ex && ex.time);
}
function getProctorExamScore(ex, pid, rowScore) {
    const k = getProctorDurationRecord(ex, pid);
    const base = rowScore !== undefined ? rowScore : (parseFloat(ex && ex.score) || 0);
    if (!k) return base;
    const d = getSafeDate(ex.date, k.saat || ex.time);
    if (isNaN(d.getTime())) return base;
    return calculateScore(d, parseInt(k.sure, 10), ex.id);
}
if (typeof window !== 'undefined') {
    window.getProctorDurationRecord = getProctorDurationRecord;
    window.getProctorExamDuration = getProctorExamDuration;
    window.getProctorExamTime = getProctorExamTime;
    window.getProctorExamScore = getProctorExamScore;
}

/**
 * 🧪 TASLAK: Süre ve puan analizi (yalnızca bilgi; puanlamayı DEĞİŞTİRMEZ).
 * Her aktif gözetmen için ŞU ANA KADAR görevlerde geçen süre ve kazanılan puan; sınav gözetmenliği ve
 * sınav dışı görev olarak ayrı, ayrıca görevler toplamı ve taban puan dahil genel toplam.
 *   donem: true → yalnızca güncel akademik dönem (ör. 2026-2027 Güz); false → tüm zamanlar
 *   planDahil: true → henüz yapılmamış görevler de toplamlara katılır
 * Süre ve puan, gözetmenin KENDİ girdiği süreden (varsa) hesaplanır.
 */
function computeTimeScoreStats(opts = {}) {
    // opts.donem: true → yalnızca güncel akademik dönem; false (varsayılan) → tüm zamanlar
    // opts.planDahil: true → henüz yapılmamış (planlanan) görevler de toplamlara katılır; varsayılan: yalnızca ŞU ANA KADAR yapılanlar
    const dbObj = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const now = opts.now || Date.now();
    const engine = (typeof window !== 'undefined' && window.FinalForecastEngine) || (typeof FinalForecastEngine !== 'undefined' ? FinalForecastEngine : null);
    const termOf = (d) => (engine && engine.getAcademicTerm) ? engine.getAcademicTerm(d).key : null;
    const curTerm = opts.donem && engine ? termOf(engine.localDateStr ? engine.localDateStr(new Date(now)) : new Date(now).toISOString().slice(0, 10)) : null;
    const pool = getActiveProctorStaff((dbObj.staff || []).filter(Boolean));
    const pidsOf = (ex) => (Array.isArray(ex.proctorIds) && ex.proctorIds.length ? ex.proctorIds : (ex.proctorId != null ? [ex.proctorId] : [])).map(String);
    const dilimBos = () => ({ gorev: 0, dk: 0, puan: 0 });
    const bos = () => ({ gorev: 0, dk: 0, puan: 0, dkZor: 0, planGorev: 0, planDk: 0, planPuan: 0,
        dilim: { mesai: dilimBos(), disari: dilimBos(), hsonu: dilimBos() } });
    // Görev zaman dilimi: hafta sonu → 'hsonu'; tamamı hafta içi 09:00–17:00 içindeyse → 'mesai'; aksi halde → 'disari'
    const zamanDilimi = (d, dk) => {
        if (isNaN(d.getTime())) return 'mesai';
        if (haftaSonuVeyaTatil(d)) return 'hsonu';   // resmî tatil de hafta sonu dilimi
        const bas = d.getHours() * 60 + d.getMinutes();
        return (bas >= 9 * 60 && bas + dk <= 17 * 60) ? 'mesai' : 'disari';
    };

    // siralamaPuan: "Sınav Gözetmenliği Puan Sıralaması"ndaki sistem puanı (taban + yapılan + planlanan sınavlar)
    const rows = new Map(pool.map(s => [String(s.id), { id: s.id, name: s.name, taban: Number(s.baseScore) || 0, siralamaPuan: Number(s.totalScore) || 0, sinav: bos(), disi: bos(), eskiDisi: { gorev: 0, dk: 0, puan: 0 } }]));
    // Tabloda görev TÜRÜNE göre ayrım: sistem, sınav dışı görevleri ayrım tarihinden (NON_EXAM_SPLIT_DATE) önce
    // sınav puanına sayar. Bu tabloda o eski görevler ("Diğer" türü ya da sınav dışı işaretli) sınav dışı sütununda
    // gösterilir; sıralamadaki puanla farkı "eski sınav dışı" olarak ayrıca verilir.
    const eskiSinavDisi = (ex) => !shouldCountAsNonExam(ex) && (ex.isNonExam || ex.type === 'Diğer' || ex.type === 'Tercih Günü')
        && new Date(...String(ex.date).split('-').map((v, i) => i === 1 ? v - 1 : +v)) < NON_EXAM_SPLIT_DATE;
    puanSinavlari(dbObj).forEach(ex => {
        if (!ex || !ex.date || !ex.time) return;
        if (curTerm && termOf(ex.date) !== curTerm) return;
        if (opts.ay && String(ex.date).slice(0, 7) !== opts.ay) return;   // ay seçimi: 'YYYY-AA' (Puan Karnem ile aynı: sınav tarihine göre)
        const start = getSafeDate(ex.date, ex.time).getTime();
        if (isNaN(start)) return;
        const eski = eskiSinavDisi(ex);
        const tur = (shouldCountAsNonExam(ex) || eski) ? 'disi' : 'sinav';
        pidsOf(ex).forEach(pid => {
            const r = rows.get(pid);
            if (!r) return;
            const dk = getProctorExamDuration(ex, pid);
            const puan = getProctorExamScore(ex, pid);
            const bitti = start + dk * 60000 <= now;
            const t = r[tur];
            if (eski) { r.eskiDisi.gorev++; r.eskiDisi.dk += dk; r.eskiDisi.puan += puan; }
            if (bitti || opts.planDahil) {
                t.gorev++; t.dk += dk; t.puan += puan;
                if ((parseFloat(ex.katsayi) || 1) >= 1.5) t.dkZor += dk;   // akşam / hafta sonu
                const z = t.dilim[zamanDilimi(getSafeDate(ex.date, getProctorExamTime(ex, pid) || ex.time), dk)];
                z.gorev++; z.dk += dk; z.puan += puan;
            }
            if (!bitti) { t.planGorev++; t.planDk += dk; t.planPuan += puan; }
        });
    });

    const sa = (dk) => Math.round(dk / 6) / 10;
    const p1 = (v) => Math.round(v * 10) / 10;
    const list = [...rows.values()].map(r => {
        ['sinav', 'disi'].forEach(k => {
            const t = r[k];
            t.saat = sa(t.dk); t.puan = p1(t.puan); t.planSaat = sa(t.planDk); t.planPuan = p1(t.planPuan);
            t.puanSaat = t.dk > 0 ? p1(t.puan / (t.dk / 60)) : 0;
            t.zorOran = t.dk > 0 ? Math.round(t.dkZor / t.dk * 100) : 0;
            Object.values(t.dilim).forEach(z => { z.puan = p1(z.puan); z.saat = sa(z.dk); });
            // Mesai dışı + hafta sonu payı (görev sayısına göre, %)
            t.disariPay = t.gorev > 0 ? Math.round((t.dilim.disari.gorev + t.dilim.hsonu.gorev) / t.gorev * 100) : 0;
            // Aynı pay süreye ve puana göre (%)
            t.disariPaySure = t.dk > 0 ? Math.round((t.dilim.disari.dk + t.dilim.hsonu.dk) / t.dk * 100) : 0;
            t.disariPayPuan = t.puan > 0 ? Math.round((t.dilim.disari.puan + t.dilim.hsonu.puan) / t.puan * 100) : 0;
        });
        const dk = r.sinav.dk + r.disi.dk;
        r.toplam = {
            gorev: r.sinav.gorev + r.disi.gorev,
            saat: sa(dk),
            puan: p1(r.sinav.puan + r.disi.puan),
            puanSaat: dk > 0 ? p1((r.sinav.puan + r.disi.puan) / (dk / 60)) : 0
        };
        r.genel = p1(r.taban + r.toplam.puan);   // taban + sınav + sınav dışı
        // Taban puan, önceki dönemlerde yapılmış görevleri temsil eder: her TABAN_GOREV_PUANI puan bir görev sayılır (varsayım)
        r.tabanGorev = p1(r.taban / TABAN_GOREV_PUANI);
        r.gorevTabanDahil = p1(r.toplam.gorev + r.tabanGorev);
        // Taban puanın süre karşılığı: hafta içi mesai katsayısı 1 → 1 puan = 1 dakika (120 puan = 120 dk = 1 görev)
        r.tabanDk = Math.round(r.taban * TABAN_DK_PER_PUAN);
        r.tabanSaat = sa(r.tabanDk);
        r.saatTabanDahil = sa(dk + r.tabanDk);   // önceki (taban) + sistemde kayıtlı görevler
        // Sınav gözetmenliği, taban dahil: süre = taban süresi + sınav süresi; puan = taban + sınav puanı
        const sdk = r.sinav.dk + r.tabanDk;
        r.sinav.saatTabanDahil = sa(sdk);
        r.sinav.puanTabanDahil = p1(r.taban + r.sinav.puan);
        r.sinav.puanSaatTabanDahil = sdk > 0 ? p1(r.sinav.puanTabanDahil / (sdk / 60)) : 0;
        // Sıralamadaki puanın dökümü: taban + yapılmış sınavlar + henüz yapılmamış sınavlar
        r.siralamaPuan = p1(r.siralamaPuan);
        r.siralamaYapilan = p1(opts.planDahil ? r.sinav.puan - r.sinav.planPuan : r.sinav.puan);
        r.siralamaPlan = r.sinav.planPuan;
        r.eskiDisi.puan = p1(r.eskiDisi.puan); r.eskiDisi.saat = sa(r.eskiDisi.dk);
        r.siralamaEski = r.eskiDisi.puan;   // sistemde sınav puanına sayılan eski sınav dışı görevler
        // Geriye dönük alanlar (eski kart/test uyumu)
        r.saat = r.sinav.saat; r.puan = r.sinav.puan; r.puanSaat = r.sinav.puanSaat; r.zorOran = r.sinav.zorOran; r.gorev = r.sinav.gorev;
        r.saatTamam = r.sinav.saat;
        return r;
    }).sort((a, b) => b.toplam.saat - a.toplam.saat || b.genel - a.genel);

    const sum = (f) => list.reduce((a, r) => a + f(r), 0);
    const n = list.length || 1;
    const ozet = {
        sinavSaat: p1(sum(r => r.sinav.saat)), sinavPuan: p1(sum(r => r.sinav.puan)), sinavGorev: sum(r => r.sinav.gorev),
        disiSaat: p1(sum(r => r.disi.saat)), disiPuan: p1(sum(r => r.disi.puan)), disiGorev: sum(r => r.disi.gorev),
        toplamSaat: p1(sum(r => r.toplam.saat)), toplamPuan: p1(sum(r => r.toplam.puan)),
        taban: p1(sum(r => r.taban)), genel: p1(sum(r => r.genel)),
        planSaat: p1(sum(r => r.sinav.planSaat + r.disi.planSaat)), planGorev: sum(r => r.sinav.planGorev + r.disi.planGorev),
        siralamaPuan: p1(sum(r => r.siralamaPuan)), siralamaPlan: p1(sum(r => r.siralamaPlan)),
        eskiDisiGorev: sum(r => r.eskiDisi.gorev), eskiDisiSaat: p1(sum(r => r.eskiDisi.saat)), eskiDisiPuan: p1(sum(r => r.eskiDisi.puan)),
        tabanGorev: p1(sum(r => r.tabanGorev)), gorevTabanDahil: p1(sum(r => r.gorevTabanDahil)), tabanGorevPuani: TABAN_GOREV_PUANI,
        tabanSaat: sa(sum(r => r.tabanDk)), saatTabanDahil: sa(sum(r => r.sinav.dk + r.disi.dk + r.tabanDk)),
        sinavSaatTabanDahil: sa(sum(r => r.sinav.dk + r.tabanDk)),
        sinavPuanTabanDahil: p1(sum(r => r.sinav.puanTabanDahil))
    };
    ozet.sinavPuanSaatTabanDahil = ozet.sinavSaatTabanDahil > 0 ? p1(ozet.sinavPuanTabanDahil / (sum(r => r.sinav.dk + r.tabanDk) / 60)) : 0;
    // Zaman dilimleri (bölüm toplamı): sinavDilim.mesai / disari / hsonu → { gorev, saat, puan }
    ['sinav', 'disi'].forEach(k => {
        ozet[k + 'Dilim'] = {};
        ['mesai', 'disari', 'hsonu'].forEach(z => {
            ozet[k + 'Dilim'][z] = { gorev: sum(r => r[k].dilim[z].gorev), saat: sa(sum(r => r[k].dilim[z].dk)), puan: p1(sum(r => r[k].dilim[z].puan)) };
        });
    });
    // Denge göstergesi: bölümün mesai dışı + hafta sonu payı ve kişinin bundan farkı (yüzde puanı)
    const sd = ozet.sinavDilim, sg = sd.mesai.gorev + sd.disari.gorev + sd.hsonu.gorev;
    ozet.sinavDisariPay = sg > 0 ? Math.round((sd.disari.gorev + sd.hsonu.gorev) / sg * 100) : 0;
    const sdk = sum(r => r.sinav.dk), spu = sum(r => r.sinav.puan);
    ozet.sinavDisariPaySure = sdk > 0 ? Math.round(sum(r => r.sinav.dilim.disari.dk + r.sinav.dilim.hsonu.dk) / sdk * 100) : 0;
    ozet.sinavDisariPayPuan = spu > 0 ? Math.round(sum(r => r.sinav.dilim.disari.puan + r.sinav.dilim.hsonu.puan) / spu * 100) : 0;
    list.forEach(r => {
        const var_ = r.sinav.gorev > 0;
        r.sinav.disariPayFark = var_ ? r.sinav.disariPay - ozet.sinavDisariPay : 0;
        r.sinav.disariPaySureFark = var_ ? r.sinav.disariPaySure - ozet.sinavDisariPaySure : 0;
        r.sinav.disariPayPuanFark = var_ ? r.sinav.disariPayPuan - ozet.sinavDisariPayPuan : 0;
    });
    ozet.ortSaat = p1(ozet.toplamSaat / n);
    ozet.ortGenel = p1(ozet.genel / n);
    ozet.puanSaat = ozet.toplamSaat > 0 ? p1(ozet.toplamPuan / ozet.toplamSaat) : 0;
    list.forEach(r => { r.saatFark = p1(r.toplam.saat - ozet.ortSaat); r.genelFark = p1(r.genel - ozet.ortGenel); });

    return Object.assign({
        donem: curTerm,
        ay: opts.ay || null,
        planDahil: !!opts.planDahil,
        kisiler: list,
        ortPuan: p1(sum(r => r.sinav.puan) / n),
        enCok: list[0] || null,
        enAz: list[list.length - 1] || null
    }, ozet);
}
if (typeof window !== 'undefined') window.computeTimeScoreStats = computeTimeScoreStats;

/** Taban puanın görev karşılığı: 120 puan = önceden yapıldığı varsayılan 1 görev */
const TABAN_GOREV_PUANI = 120;
/** Taban puanın süre karşılığı: hafta içi mesai katsayısı (1,0) ile 1 puan = 1 dakika */
const TABAN_DK_PER_PUAN = 1;
if (typeof window !== 'undefined') { window.TABAN_GOREV_PUANI = TABAN_GOREV_PUANI; window.TABAN_DK_PER_PUAN = TABAN_DK_PER_PUAN; }

/** Süre ve Puan Analizi için seçilebilir aylar (aktif gözetmenlerin görevi olan aylar, en yeni önce) */
function timeScoreMonths() {
    const dbObj = (typeof window !== 'undefined' && window.DB) ? window.DB : DB;
    const pool = new Set(getActiveProctorStaff((dbObj.staff || []).filter(Boolean)).map(s => String(s.id)));
    const ADLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const set = new Set();
    (dbObj.exams || []).forEach(ex => {
        if (!ex || !/^\d{4}-\d{2}/.test(String(ex.date || ''))) return;
        const pids = (Array.isArray(ex.proctorIds) && ex.proctorIds.length ? ex.proctorIds : (ex.proctorId != null ? [ex.proctorId] : [])).map(String);
        if (pids.some(p => pool.has(p))) set.add(String(ex.date).slice(0, 7));
    });
    return [...set].sort().reverse().map(k => ({ key: k, ad: `${ADLAR[parseInt(k.slice(5, 7), 10) - 1]} ${k.slice(0, 4)}` }));
}
if (typeof window !== 'undefined') window.timeScoreMonths = timeScoreMonths;

function recalculateAllScores() {
    const dbObj = (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    if (!dbObj || !dbObj.staff || !dbObj.exams) return 0;

    // 0) BASE SCORE GÜNCELLEME (Source of Truth)
    const BASE_MAP = {
        "MUSTAFA AKKURT": 0, "NURI CELIK": 0, "OGUL ESEN": 0, "MANSUR ISGENDEROĞLU": 0, "EMIL NOVRUZ": 0,
        "SIBEL OZKAN": 0, "SERKAN SUTLU": 0, "COSKUN YAKAR": 0, "NURSEL EREY": 0, "GULDEN GUN POLAT": 0,
        "FERAY HACIVELIOGLU": 0, "ROGHAYEH HAFEZIEH": 0, "FATMA KARAOGLU CEYHAN": 0, "AYTEN KOC": 0,
        "ISIL ONER": 0, "HULYA OZTURK": 0, "AYSE SONMEZ": 0, "SELCUK TOPAL": 0, "GULSEN ULUCAK": 0,
        "HADI ALIZADEH": 0, "KEREMCAN DOGAN": 0, "TUGBA MAHMUTCEPOGLU": 0, "SAMIRE YAZAR": 0,
        "MURAT CAN ASKAROGULLARI": 0, "SERKAN AYRICA": 1440, "SERDAL COMLEKCI": 600, "OMER DEMIR": 1440,
        "SALIHA DEMIRBUKEN": 1200, "MUHAMMED ERGEN": 1320, "ASLIHAN GUR": 1200, "CAGLA OZATAR": 1560,
        "EZGI OZTEKIN": 1200, "AYSEL SAHIN": 1440, "CANSU SAHIN": 600, "OGUZHAN SELCUK": 1200,
        "YASIN TURAN": 1800, "SEYMA YASAR": 1320, "BEGUM ATESLI": 0, "SULTAN BOZKURT GUNGOR": 0,
        "YASEMIN BUYUKCOLAK": 0, "AYTEN GEZICI": 0, "BUSRA KARADENIZ SEN": 0, "FATIH YETGIN": 0
    };

    const normalize = (str) => (str || "").toLocaleLowerCase('tr-TR')
        .replace(/prof\.|dr\.|öğr\.|üyesi|doç\.|arş\.|gör\.|[\.\(\)]/g, '')
        .replace(/ç/g, 'c').replace(/ş/g, 's').replace(/ğ/g, 'g')
        .replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ı/g, 'i')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();

    // 1) Her personelin baseScore'unu güvenceye al
    dbObj.staff.forEach(s => {
        const normName = normalize(s.name);
        const mappedBase = BASE_MAP[normName];
        
        // Yönetici taban puanı elle girdiyse (personel ekleme/düzenleme) sabit tablo onu ezmez
        if (mappedBase !== undefined && !s.tabanElle) {
            s.baseScore = mappedBase;
        } else if (s.baseScore === undefined) {
            s.baseScore = 0;
        }
        
        // Sınav puanlarını sıfırla; totalScore'u baseScore'dan başlat
        s.totalScore = parseFloat((s.baseScore || 0).toFixed(2));
        s.taskCount  = 0;
        s.nonExamScore = 0;
        s.nonExamTaskCount = 0;
    });

    // 2) Her sınavı yeni 17:00 parçalı formüle göre hesapla
    puanSinavlari(dbObj).forEach(ex => {
        const examDate = getSafeDate(ex.date, ex.time);
        if (isNaN(examDate.getTime())) return;

        const newScore = calculateScore(examDate, parseFloat(ex.duration) || 60, ex.id);
        ex.score   = newScore;
        ex.katsayi = getKatsayi(examDate, parseFloat(ex.duration) || 60, ex.id);

        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        pIds.forEach(pid => {
            const s = dbObj.staff.find(st => String(st.id) === String(pid));
            if (s) {
                // Gözetmen kendi süresini girdiyse puanı kendi süresinden hesaplanır
                // (aynı sınavda farklı dersliklerdeki gözetmenlerin süreleri farklı olabilir)
                const pScore = getProctorExamScore(ex, pid, newScore);
                if (shouldCountAsNonExam(ex)) {
                    s.nonExamScore = parseFloat(((s.nonExamScore || 0) + pScore).toFixed(2));
                    s.nonExamTaskCount = (s.nonExamTaskCount || 0) + 1;
                } else {
                    s.totalScore = parseFloat((s.totalScore + pScore).toFixed(2));
                    s.taskCount  = (s.taskCount || 0) + 1;
                }
            }
        });
    });

    console.log('✅ Tüm sınavlar yeni katsayı sistemine göre yeniden hesaplandı (taban puanlar korundu).');
    return dbObj.exams.length;
}
window.recalculateAllScores = recalculateAllScores;

// ==========================================
// BİLDİRİM & WEBHOOK SİSTEMİ (NOTIFICATION ENGINE)
// ==========================================

/**
 * Webhook üzerinden (Discord / Slack / Telegram / Özel API) bildirim gönderir.
 */
async function sendWebhookNotification({ title, description, fields = [], color = 0x4f46e5, eventType = 'general', url = null }) {
    const settings = (typeof DB !== 'undefined' && DB.emailSettings) ? DB.emailSettings : {};
    const webhookUrl = url || settings.webhookUrl;
    
    if (!settings.webhookEnabled && !url) {
        return { success: false, reason: 'webhook_disabled' };
    }
    if (!webhookUrl || typeof webhookUrl !== 'string' || !webhookUrl.trim()) {
        return { success: false, reason: 'no_webhook_url' };
    }

    try {
        const isDiscord = webhookUrl.includes('discord.com/api/webhooks') || webhookUrl.includes('discordapp.com/api/webhooks');
        let bodyPayload = {};

        if (isDiscord) {
            bodyPayload = {
                username: "GTÜ Gözetmenlik Botu",
                avatar_url: "https://www.gtu.edu.tr/images/gtu_logo.png",
                embeds: [
                    {
                        title: title || "🔔 GTÜ Gözetmenlik Bildirimi",
                        description: description || "",
                        color: color || 0x6366f1,
                        fields: fields.map(f => ({
                            name: f.name || "Bilgi",
                            value: String(f.value || "-"),
                            inline: f.inline !== false
                        })),
                        footer: {
                            text: "GTÜ Matematik Bölümü Gözetmenlik & Katsayı Sistemi"
                        },
                        timestamp: new Date().toISOString()
                    }
                ]
            };
        } else {
            // Standart / Genel Webhook Payload
            bodyPayload = {
                event: eventType,
                title: title,
                description: description,
                fields: fields,
                timestamp: new Date().toISOString(),
                source: "GTU_PROCTOR_SYSTEM"
            };
        }

        const res = await fetch(webhookUrl.trim(), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(bodyPayload)
        });

        if (res.ok || res.status === 204) {
            console.log("✅ Webhook bildirimi başarıyla gönderildi:", eventType);
            return { success: true, status: res.status };
        } else {
            console.warn("⚠️ Webhook gönderim yanıtı:", res.status, res.statusText);
            return { success: false, status: res.status, statusText: res.statusText };
        }
    } catch (err) {
        console.warn("⚠️ Webhook gönderim hatası:", err.message);
        return { success: false, error: err.message };
    }
}
window.sendWebhookNotification = sendWebhookNotification;

/**
 * E-posta Bildirim Gönderimi (EmailJS, SmtpJS veya Özel API)
 */
async function sendSwapNotificationEmail({ toStaffId, toEmail, subject, body, templateParams = {}, eventType = 'swap_event' }) {
    const settings = (typeof DB !== 'undefined' && DB.emailSettings) ? DB.emailSettings : {};
    if (!settings.enabled) {
        return { success: false, reason: 'email_disabled' };
    }

    let recipientEmail = toEmail;
    let recipientName = templateParams.to_name || '';

    if (toStaffId && typeof DB !== 'undefined' && DB.staff) {
        const staff = DB.staff.find(s => String(s.id) === String(toStaffId));
        if (staff) {
            recipientEmail = staff.email;
            recipientName = staff.name;
            if (!templateParams.to_name) templateParams.to_name = staff.name;
        }
    }

    if (!recipientEmail) {
        console.warn("⚠️ E-posta gönderilecek adres bulunamadı.");
        return { success: false, reason: 'no_recipient_email' };
    }

    const provider = settings.provider || 'emailjs';

    try {
        if (provider === 'emailjs') {
            const serviceId = settings.emailjsServiceId;
            const templateId = settings.emailjsTemplateId;
            const publicKey = settings.emailjsPublicKey;

            if (!serviceId || !templateId || !publicKey) {
                console.warn("⚠️ EmailJS ayarları eksik (Service ID, Template ID veya Public Key tanımlı değil).");
                return { success: false, reason: 'missing_emailjs_credentials' };
            }

            if (typeof emailjs === 'undefined') {
                console.warn("⚠️ EmailJS kütüphanesi yüklenemedi.");
                return { success: false, reason: 'emailjs_not_loaded' };
            }

            const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);
            const sendParams = {
                to_email: recipientEmail,
                to_name: recipientName,
                subject: subject || "GTÜ Gözetmenlik Bildirimi",
                message: body || "",
                site_url: siteUrl,
                system_url: siteUrl,
                ...templateParams
            };

            const response = await emailjs.send(serviceId, templateId, sendParams, publicKey);
            console.log("✅ EmailJS e-postası başarıyla gönderildi:", response.status, response.text);
            return { success: true, response };
        } else if (provider === 'smtpjs') {
            const token = settings.smtpToken;
            const fromEmail = settings.fromEmail || 'noreply@gtu.edu.tr';

            if (!token) {
                console.warn("⚠️ SmtpJS token tanımlı değil.");
                return { success: false, reason: 'missing_smtp_token' };
            }

            if (typeof Email === 'undefined' || !Email.send) {
                console.warn("⚠️ SmtpJS kütüphanesi yüklenemedi.");
                return { success: false, reason: 'smtpjs_not_loaded' };
            }

            const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);
            let finalBody = body || '';
            if (!finalBody.includes(siteUrl)) {
                finalBody += `\n\n🌐 Sisteme Giriş: ${siteUrl}`;
            }

            const res = await Email.send({
                SecureToken: token,
                To: recipientEmail,
                From: fromEmail,
                Subject: subject,
                Body: finalBody.replace(/\n/g, '<br>')
            });

            console.log("✅ SmtpJS yanıtı:", res);
            return { success: true, response: res };
        } else if (provider === 'api') {
            const endpoint = settings.apiEndpoint;
            if (!endpoint) {
                return { success: false, reason: 'missing_api_endpoint' };
            }

            const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    to: recipientEmail,
                    to_name: recipientName,
                    subject: subject,
                    body: body,
                    site_url: siteUrl,
                    params: { site_url: siteUrl, system_url: siteUrl, ...templateParams },
                    eventType: eventType
                })
            });

            return { success: res.ok, status: res.status };
        }
    } catch (err) {
        console.warn("⚠️ E-posta gönderim hatası:", err.message);
        return { success: false, error: err.message };
    }
}
window.sendSwapNotificationEmail = sendSwapNotificationEmail;

/**
 * Bildirim Olayı Dağıtıcısı (Dispatcher)
 * Takas ve pazar yeri olaylarında hem Webhook hem E-posta kanallarını tetikler.
 */
async function dispatchNotificationEvent(eventType, data = {}) {
    const settings = (typeof DB !== 'undefined' && DB.emailSettings) ? DB.emailSettings : {};
    const toggles = settings.eventToggles || {
        marketplace_drop: true,
        swap_offer: true,
        swap_accepted: true,
        swap_rejected: true
    };

    // İlgili etkinlik türü ayarlardan kapatılmışsa çalıştırma
    if (toggles[eventType] === false) {
        console.log(`ℹ️ [Bildirim] ${eventType} etkinliği ayarlardan devre dışı bırakılmış.`);
        return;
    }

    try {
        const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);

        switch (eventType) {
            case 'marketplace_drop': {
                // Sınav pazar yerine açık talep olarak bırakıldı
                const { initiatorName, examName, examDate, examTime, duration, score } = data;
                const dateStr = examDate ? examDate.split('-').reverse().join('.') : '-';
                
                const title = "📢 Pazar Yeri: Yeni Açık Sınav Görevi Bırakıldı!";
                const description = `**${initiatorName || 'Bir gözetmen'}**, **${examName}** sınavındaki görevini pazar yerine bıraktı. Uygun olan hocalarımız görevi devralabilir.`;
                const fields = [
                    { name: "📚 Sınav", value: examName || "-", inline: true },
                    { name: "📅 Tarih / Saat", value: `${dateStr} - ${examTime || '-'}`, inline: true },
                    { name: "⏱️ Süre / Puan", value: `${duration || 60} dk (+${score || 0} Puan)`, inline: true },
                    { name: "👤 Bırakan Hoca", value: initiatorName || "-", inline: true },
                    { name: "🌐 Sistem Adresi", value: siteUrl, inline: false },
                    { name: "⚡ Hızlı İşlem", value: "Profilinizdeki **Pazar Yeri** sekmesinden görevi devralabilirsiniz.", inline: false }
                ];
                
                sendWebhookNotification({
                    title,
                    description,
                    fields,
                    color: 0x8b5cf6, // Mor / Indigo
                    eventType: 'marketplace_drop'
                });
                break;
            }

            case 'swap_offer': {
                // Birebir veya doğrudan takas teklifi oluşturuldu
                const { initiatorName, receiverName, receiverId, initiatorExamName, receiverExamName, examDate, examTime } = data;
                const dateStr = examDate ? examDate.split('-').reverse().join('.') : '';
                
                const title = "🔄 Yeni Takas / Görev Devir Teklifi!";
                let description = `**${initiatorName}**, **${receiverName}** hocamıza bir takas / görev teklifinde bulundu.`;
                const fields = [
                    { name: "👤 Teklif Eden", value: initiatorName || "-", inline: true },
                    { name: "🎯 Muhatap Hoca", value: receiverName || "-", inline: true },
                    { name: "📚 Teklif Edilen Görev", value: initiatorExamName || "-", inline: false }
                ];

                if (receiverExamName) {
                    fields.push({ name: "🔄 İstenen Görev", value: receiverExamName, inline: false });
                }
                if (examDate && examTime) {
                    fields.push({ name: "📅 Tarih / Saat", value: `${dateStr} ${examTime}`, inline: true });
                }
                fields.push({ name: "🌐 Sistem Girişi", value: siteUrl, inline: false });

                // Webhook bildirimi
                sendWebhookNotification({
                    title,
                    description,
                    fields,
                    color: 0xf59e0b, // Amber / Turuncu
                    eventType: 'swap_offer'
                });

                // Muhatap hocaya e-posta bildirimi
                if (receiverId) {
                    const emailSubject = `🔔 GTÜ Gözetmenlik: ${initiatorName} Size Takas Teklifi Gönderdi`;
                    const emailBody = `Sayın ${receiverName},\n\n${initiatorName}, gözetmenlik sistemi üzerinden size bir takas teklifi iletti.\n\n` +
                        `Teklif Detayı:\n` +
                        `- Verilen Görev: ${initiatorExamName || '-'}\n` +
                        (receiverExamName ? `- İstenen Görev: ${receiverExamName}\n` : '') +
                        (examDate ? `- Tarih: ${dateStr} ${examTime || ''}\n` : '') +
                        `\n🌐 Sisteme Giriş & Onaylama:\n${siteUrl}\n\nTeklifi incelemek ve onaylamak için sisteme giriş yaparak 'Profilim' sayfanızı ziyaret edebilirsiniz.\n\nİyi çalışmalar,\nGTÜ Matematik Bölümü`;

                    sendSwapNotificationEmail({
                        toStaffId: receiverId,
                        subject: emailSubject,
                        body: emailBody,
                        templateParams: {
                            initiator_name: initiatorName,
                            receiver_name: receiverName,
                            exam_name: initiatorExamName,
                            target_exam_name: receiverExamName || '-',
                            exam_date: `${dateStr} ${examTime || ''}`,
                            site_url: siteUrl
                        },
                        eventType: 'swap_offer'
                    });
                }
                break;
            }

            case 'swap_accepted': {
                // Takas kabul edildi / devir gerçekleşti
                const { initiatorName, initiatorId, receiverName, examName, secondExamName, swapType } = data;
                
                const title = "✅ Görev Takası / Devri Tamamlandı!";
                let description = "";
                if (swapType === 'direct_swap' || secondExamName) {
                    description = `**${receiverName}** ve **${initiatorName}** arasındaki takas işlemi onaylandı ve görevler karşılıklı değiştirildi.`;
                } else {
                    description = `**${receiverName}**, **${initiatorName}** hocamızın **${examName}** görevini başarıyla devraldı.`;
                }

                const fields = [
                    { name: "👤 Devreden / Teklif Eden", value: initiatorName || "-", inline: true },
                    { name: "👤 Devralan / Kabul Eden", value: receiverName || "-", inline: true },
                    { name: "📚 Görev(ler)", value: secondExamName ? `1. ${examName}\n2. ${secondExamName}` : (examName || "-"), inline: false },
                    { name: "📊 Durum", value: "Puanlar ve sınav listesi otomatik olarak güncellendi.", inline: false },
                    { name: "🌐 Sistem Adresi", value: siteUrl, inline: false }
                ];

                // Webhook bildirimi
                sendWebhookNotification({
                    title,
                    description,
                    fields,
                    color: 0x10b981, // Zümrüt Yeşili
                    eventType: 'swap_accepted'
                });

                // Teklifi açan ilk hocaya e-posta bildirimi
                if (initiatorId) {
                    sendSwapNotificationEmail({
                        toStaffId: initiatorId,
                        subject: `✅ GTÜ Gözetmenlik: Görev Takasınız Onaylandı!`,
                        body: `Sayın ${initiatorName},\n\n${receiverName} ile olan "${examName}" görevi takas / devir işleminiz onaylanmıştır.\nSistem üzerindeki puanlarınız ve sınav takviminiz otomatik güncellenmiştir.\n\n🌐 Güncel Programı İncelemek İçin:\n${siteUrl}\n\nİyi çalışmalar,\nGTÜ Matematik Bölümü`,
                        templateParams: {
                            initiator_name: initiatorName,
                            receiver_name: receiverName,
                            exam_name: examName,
                            site_url: siteUrl
                        },
                        eventType: 'swap_accepted'
                    });
                }
                break;
            }

            case 'swap_rejected': {
                const { initiatorName, initiatorId, receiverName, examName } = data;
                
                const title = "❌ Takas Talebi Reddedildi";
                const description = `**${receiverName || 'İlgili hoca'}**, **${initiatorName || 'Hoca'}** tarafından gönderilen **${examName || 'sınav'}** takas teklifini reddetti.`;
                
                sendWebhookNotification({
                    title,
                    description,
                    fields: [
                        { name: "👤 Teklif Eden", value: initiatorName || "-", inline: true },
                        { name: "👤 Yanıtlayan", value: receiverName || "-", inline: true },
                        { name: "📚 Sınav", value: examName || "-", inline: false },
                        { name: "🌐 Sistem Adresi", value: siteUrl, inline: false }
                    ],
                    color: 0xef4444, // Kırmızı
                    eventType: 'swap_rejected'
                });

                if (initiatorId) {
                    sendSwapNotificationEmail({
                        toStaffId: initiatorId,
                        subject: `❌ GTÜ Gözetmenlik: Takas Talebiniz Reddedildi`,
                        body: `Sayın ${initiatorName},\n\n${receiverName || 'İlgili gözetmen'}, "${examName || 'Sınav'}" göreviniz için ilettiğiniz takas teklifini kabul etmedi.\n\n🌐 Sisteme Giriş:\n${siteUrl}\n\nİyi çalışmalar,\nGTÜ Matematik Bölümü`,
                        templateParams: {
                            initiator_name: initiatorName,
                            receiver_name: receiverName,
                            exam_name: examName,
                            site_url: siteUrl
                        },
                        eventType: 'swap_rejected'
                    });
                }
                break;
            }

            case 'swap_cancelled': {
                const { initiatorName, examName } = data;
                sendWebhookNotification({
                    title: "ℹ️ Takas Talebi İptal Edildi",
                    description: `**${initiatorName}**, **${examName || 'sınav'}** için oluşturduğu takas talebini iptal etti.`,
                    fields: [
                        { name: "👤 Hoca", value: initiatorName || "-", inline: true },
                        { name: "📚 Sınav", value: examName || "-", inline: true }
                    ],
                    color: 0x64748b, // Gri
                    eventType: 'swap_cancelled'
                });
                break;
            }
        }
    } catch (err) {
        console.warn("⚠️ dispatchNotificationEvent hatası:", err.message);
    }
}
window.dispatchNotificationEvent = dispatchNotificationEvent;

/**
 * Gini Katsayısı ve Dağıtım Adalet Analizi
 */
function calculateGiniCoefficient(scores) {
    if (!scores || scores.length <= 1) return 0;
    const sorted = [...scores].sort((a, b) => a - b);
    const n = sorted.length;
    const sum = sorted.reduce((a, b) => a + b, 0);
    if (sum === 0) return 0;

    let numerator = 0;
    for (let i = 0; i < n; i++) {
        numerator += (2 * (i + 1) - n - 1) * sorted[i];
    }
    const gini = numerator / (n * sum);
    return Math.max(0, Math.min(1, parseFloat(gini.toFixed(4))));
}

/**
 * Aktif gözetmen / asistan havuzunu belirle (Gözetmenlik almayan öğretim üyeleri hesaplamayı ve dağıtımı bozmasın)
 */
function getActiveProctorStaff(staffList) {
    const list = staffList || (typeof DB !== 'undefined' ? DB.staff : []);
    const regex = /ar(a?[sş])?\.?\s*g[oö]r/i; // "Arş. Gör.", "Araş.Gör.", "Ar. Gör.", "Ars Gor" vb.
    const activeStaff = list.filter(s => {
        if ((s.baseScore || 0) > 0 || (s.totalScore || 0) > 0 || (s.nonExamScore || 0) > 0 || (s.taskCount || 0) > 0 || (s.nonExamTaskCount || 0) > 0) return true;
        return regex.test(s.name || '') || regex.test(s.title || '') || s.role === 'proctor' || s.role === 'assistant' || s.isAssistant;
    });
    return activeStaff.length > 0 ? activeStaff : list;
}

function calculateFairnessMetrics(staffList, mode = 'exam') {
    const sList = staffList || (typeof DB !== 'undefined' ? DB.staff : []);
    if (!sList || sList.length === 0) {
        return {
            mode,
            count: 0,
            avg: 0,
            stdDev: 0,
            variance: 0,
            gini: 0,
            fairnessScore: 100,
            minScore: 0,
            maxScore: 0,
            scoreRange: 0,
            cv: 0,
            scores: []
        };
    }

    const effectiveList = getActiveProctorStaff(sList);

    const scores = effectiveList.map(s => {
        if (mode === 'non_exam') {
            return parseFloat((s.nonExamScore || 0).toFixed(2));
        } else if (mode === 'exam') {
            return parseFloat((s.totalScore || 0).toFixed(2));
        } else {
            return parseFloat(((s.totalScore || 0) + (s.nonExamScore || 0)).toFixed(2));
        }
    });

    const count = scores.length;
    const sum = scores.reduce((a, b) => a + b, 0);
    const avg = count > 0 ? sum / count : 0;
    
    const variance = scores.reduce((acc, val) => acc + Math.pow(val - avg, 2), 0) / (count || 1);
    const stdDev = Math.sqrt(variance);
    const cv = avg > 0 ? (stdDev / avg) * 100 : 0;
    const gini = calculateGiniCoefficient(scores);
    const fairnessScore = Math.max(0, Math.min(100, Math.round((1 - gini) * 100)));
    const minScore = count > 0 ? Math.min(...scores) : 0;
    const maxScore = count > 0 ? Math.max(...scores) : 0;
    const scoreRange = parseFloat((maxScore - minScore).toFixed(2));

    return {
        mode,
        count,
        avg: parseFloat(avg.toFixed(2)),
        stdDev: parseFloat(stdDev.toFixed(2)),
        variance: parseFloat(variance.toFixed(2)),
        gini,
        fairnessScore,
        minScore: parseFloat(minScore.toFixed(2)),
        maxScore: parseFloat(maxScore.toFixed(2)),
        scoreRange,
        cv: parseFloat(cv.toFixed(1)),
        scores
    };
}

function simulateFairnessOptimization(maxSwaps = 10, mode = 'exam') {
    let dbObj = null;
    if (typeof window !== 'undefined' && window.DB) dbObj = window.DB;
    else if (typeof DB !== 'undefined') dbObj = DB;
    else if (typeof global !== 'undefined' && global.DB) dbObj = global.DB;

    if (!dbObj || !dbObj.staff || dbObj.staff.length < 2 || !dbObj.exams || dbObj.exams.length === 0) {
        const dummy = { mode, count: 0, avg: 0, stdDev: 0, variance: 0, gini: 0, fairnessScore: 100, minScore: 0, maxScore: 0, scoreRange: 0, cv: 0, scores: [] };
        return {
            mode,
            before: dummy,
            after: dummy,
            initialMetrics: dummy,
            simulatedMetrics: dummy,
            improvement: { giniReduction: 0, stdDevReduction: 0, fairnessScoreGain: 0, rangeReduction: 0 },
            proposedSwaps: [],
            suggestedSwaps: [],
            suggestedActions: [],
            simulatedStaff: []
        };
    }

    // Çalışma kopyaları oluştur (yalnızca aktif gözetmen asistan havuzunu dahil et)
    const allStaffCopy = JSON.parse(JSON.stringify(dbObj.staff));
    const simStaff = getActiveProctorStaff(allStaffCopy);
    const simExams = JSON.parse(JSON.stringify(dbObj.exams));

    const initialMetrics = calculateFairnessMetrics(simStaff, mode);
    const targetAvg = initialMetrics.avg;

    // Referans tarih: Gelecek sınavları baz al (geçmiş sınavlar kesinleştiğinden devredilemez)
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;
    const nowMs = now.getTime();
    // Sınav henüz başlamadı mı? (yalnızca tarih değil saat de dikkate alınır)
    const isFutureExam = (e) => !!(e && e.date && e.time) && getSafeDate(e.date, e.time).getTime() > nowMs;

    function getStaffScore(s) {
        if (mode === 'non_exam') return parseFloat((s.nonExamScore || 0).toFixed(2));
        if (mode === 'exam') return parseFloat((s.totalScore || 0).toFixed(2));
        return parseFloat(((s.totalScore || 0) + (s.nonExamScore || 0)).toFixed(2));
    }

    function getStaffTasks(s) {
        if (mode === 'non_exam') return s.nonExamTaskCount || 0;
        if (mode === 'exam') return s.taskCount || 0;
        return (s.taskCount || 0) + (s.nonExamTaskCount || 0);
    }

    function canAssignProctor(staff, exam, currentExams, excludeExamId = null, leavingId = null) {
        if (!isFutureExam(exam)) return false;
        if (_examHasProctor(exam, staff.id)) return false;

        // Ek uygunluk (görevi bırakan kişi hesaba katılmaz)
        if (typeof window !== 'undefined' && window.AtamaDestek &&
            !window.AtamaDestek.uygunMu(staff, exam, { exams: currentExams, ayrilan: leavingId != null ? [leavingId] : [], haric: excludeExamId != null ? [excludeExamId] : [] })) {
            return false;
        }

        // 1. Müsaitlik kısıtları kontrolü (DB.constraints)
        if (typeof isAvailable === 'function' && !isAvailable(staff.name, exam.date, exam.time, exam.duration)) {
            return false;
        }

        // 2. Sınav çakışması ve 15 dk tampon kontrolü
        const start = getSafeDate(exam.date, exam.time);
        const durationMins = parseInt(exam.duration || 60, 10);
        const end = new Date(start.getTime() + (durationMins + 15) * 60000);

        const hasConflict = currentExams.some(otherEx => {
            if (String(otherEx.id) === String(exam.id)) return false;
            if (excludeExamId && String(otherEx.id) === String(excludeExamId)) return false;
            if (otherEx.date !== exam.date) return false;

            if (!_examHasProctor(otherEx, staff.id)) return false;

            const otherStart = getSafeDate(otherEx.date, otherEx.time);
            const otherDuration = parseInt(otherEx.duration || 60, 10);
            const otherEnd = new Date(otherStart.getTime() + (otherDuration + 15) * 60000);
            return (start < otherEnd && end > otherStart);
        });
        if (hasConflict) return false;

        // 3. Cuma namazı kontrolü (Erkek gözetmenler için 12:30 - 14:00 arası çakışma engeli)
        const isFriday = new Date(exam.date).getDay() === 5;
        const gender = staff.gender || (typeof predictGender === 'function' ? predictGender(staff.name) : 'Erkek');
        if (isFriday && gender === 'Erkek') {
            const startMins = timeToMins(exam.time);
            const endMins = startMins + durationMins;
            const pStart = timeToMins("12:30");
            const pEnd = timeToMins("14:00");
            if (startMins < pEnd && endMins > pStart) return false;
        }

        // 4. Sınav Dışı Görev Tekrarı Kısıtı (Aynı sınav dışı görev adını 2. kez alma engeli)
        const isNon = typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(exam) : !!exam.isNonExam;
        if (isNon && exam.name) {
            const hasSameNonExam = currentExams.some(otherEx => {
                if (String(otherEx.id) === String(exam.id)) return false;
                if (excludeExamId && String(otherEx.id) === String(excludeExamId)) return false;
                const otherIsNon = typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(otherEx) : !!otherEx.isNonExam;
                if (!otherIsNon) return false;
                if (otherEx.name !== exam.name) return false;
                return _examHasProctor(otherEx, staff.id);
            });
            if (hasSameNonExam) return false;
        }

        return true;
    }

    const suggestedActions = [];
    let iterations = 0;

    while (iterations < maxSwaps) {
        iterations++;

        let bestAction = null;
        let bestPriorityGain = 0;

        const currentScores = simStaff.map(getStaffScore);
        const currAvg = currentScores.reduce((a, b) => a + b, 0) / currentScores.length;
        const currGlobalVar = currentScores.reduce((acc, v) => acc + Math.pow(v - currAvg, 2), 0);

        // TÜM gözetmen çiftlerini tara (A ve B: scoreA > scoreB)
        for (let i = 0; i < simStaff.length; i++) {
            for (let j = 0; j < simStaff.length; j++) {
                if (i === j) continue;
                const staffA = simStaff[i];
                const staffB = simStaff[j];
                const scoreA = getStaffScore(staffA);
                const scoreB = getStaffScore(staffB);
                if (scoreA <= scoreB + 10) continue; // Yalnızca yüksek puanlıdan düşük puanlıya

                const currentPairGap = scoreA - scoreB;

                // Yalnızca henüz BAŞLAMAMIŞ sınavlar (bugün saati geçmiş/başlamış sınavlar da devredilemez)
                // Sabit gözetmen (hoca talebi) olduğu görev taşınmaz: ne devredilir ne takasa girer
                const examsA = simExams.filter(e => {
                    if (!isFutureExam(e)) return false;
                    if (!_examHasProctor(e, staffA.id)) return false;
                    if (sabitGozetmenMi(e, staffA.id)) return false;
                    const isNon = typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(e) : !!e.isNonExam;
                    if (mode === 'exam' && isNon) return false;
                    if (mode === 'non_exam' && !isNon) return false;
                    return true;
                });

                const examsB = simExams.filter(e => {
                    if (!isFutureExam(e)) return false;
                    if (!_examHasProctor(e, staffB.id)) return false;
                    if (sabitGozetmenMi(e, staffB.id)) return false;
                    const isNon = typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(e) : !!e.isNonExam;
                    if (mode === 'exam' && isNon) return false;
                    if (mode === 'non_exam' && !isNon) return false;
                    return true;
                });

                // SEÇENEK 1: Tek Taraflı Görev Devri (Staff A -> Staff B)
                for (const ex of examsA) {
                    const exScore = parseFloat(ex.score || 0);
                    if (exScore <= 0) continue;

                    const tasksA = getStaffTasks(staffA);
                    const tasksB = getStaffTasks(staffB);
                    // Kullanıcı direktifi: Görev sayısına bakılmaksızın sadece toplanılan puanlara göre denge oluşturulur.

                    if (!canAssignProctor(staffB, ex, simExams, null, staffA.id)) continue;

                    const nextScoreA = parseFloat((scoreA - exScore).toFixed(2));
                    const nextScoreB = parseFloat((scoreB + exScore).toFixed(2));
                    const nextPairGap = Math.abs(nextScoreA - nextScoreB);
                    if (nextPairGap >= currentPairGap) continue; // Puan makası daralmalı

                    // Genel varyans iyileşmesi
                    const nextScores = simStaff.map(s => {
                        if (String(s.id) === String(staffA.id)) return nextScoreA;
                        if (String(s.id) === String(staffB.id)) return nextScoreB;
                        return getStaffScore(s);
                    });
                    const nextGlobalVar = nextScores.reduce((acc, v) => acc + Math.pow(v - currAvg, 2), 0);
                    const varReduction = currGlobalVar - nextGlobalVar;

                    if (varReduction > 5) {
                        const gapRed = currentPairGap - nextPairGap;
                        const priorityGain = varReduction + (gapRed * 25); // Puan farkını en çok kapatana eşit öncelik

                        if (priorityGain > bestPriorityGain) {
                            bestPriorityGain = priorityGain;
                            bestAction = {
                                type: 'transfer',
                                mode,
                                priorityGain,
                                varReduction,
                                examId: ex.id,
                                examName: ex.name,
                                examDate: ex.date,
                                examTime: ex.time,
                                examDuration: ex.duration || 60,
                                examLocation: ex.location || '-',
                                examScore: exScore,
                                isNonExam: (typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(ex) : !!ex.isNonExam),
                                categoryLabel: (typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(ex) : !!ex.isNonExam) ? 'Sınav Dışı Görev' : 'Sınav Gözetmenliği',
                                fromStaff: {
                                    id: staffA.id,
                                    name: staffA.name,
                                    oldScore: scoreA,
                                    newScore: nextScoreA,
                                    oldTasks: tasksA,
                                    newTasks: tasksA - 1
                                },
                                toStaff: {
                                    id: staffB.id,
                                    name: staffB.name,
                                    oldScore: scoreB,
                                    newScore: nextScoreB,
                                    oldTasks: tasksB,
                                    newTasks: tasksB + 1
                                },
                                gapBefore: parseFloat(currentPairGap.toFixed(2)),
                                gapAfter: parseFloat(nextPairGap.toFixed(2)),
                                gapReduction: parseFloat(gapRed.toFixed(2)),
                                rationale: `${staffA.name} (${scoreA} P.) ile ${staffB.name} (${scoreB} P.) arasındaki ${currentPairGap.toFixed(1)} puanlık farkı ${nextPairGap.toFixed(1)} puana düşürür (-${gapRed.toFixed(1)} P.).`
                            };
                        }
                    }
                }

                // SEÇENEK 2: Karşılıklı Görev Takası (Staff A <-> Staff B)
                for (const exA of examsA) {
                    const scoreExA = parseFloat(exA.score || 0);
                    for (const exB of examsB) {
                        const scoreExB = parseFloat(exB.score || 0);
                        const netShift = parseFloat((scoreExA - scoreExB).toFixed(2));
                        if (netShift <= 5) continue; // Staff B'ye pozitif puan geçişi olmalı

                        if (!canAssignProctor(staffB, exA, simExams, exB.id, staffA.id)) continue;
                        if (!canAssignProctor(staffA, exB, simExams, exA.id, staffB.id)) continue;

                        const nextScoreA = parseFloat((scoreA - netShift).toFixed(2));
                        const nextScoreB = parseFloat((scoreB + netShift).toFixed(2));
                        const nextPairGap = Math.abs(nextScoreA - nextScoreB);
                        if (nextPairGap >= currentPairGap) continue;

                        const nextScores = simStaff.map(s => {
                            if (String(s.id) === String(staffA.id)) return nextScoreA;
                            if (String(s.id) === String(staffB.id)) return nextScoreB;
                            return getStaffScore(s);
                        });
                        const nextGlobalVar = nextScores.reduce((acc, v) => acc + Math.pow(v - currAvg, 2), 0);
                        const varReduction = currGlobalVar - nextGlobalVar;

                        if (varReduction > 5) {
                            const gapRed = currentPairGap - nextPairGap;
                            // Takaslarda görev sayıları korunduğu için ilave öncelik çarpanı
                            const priorityGain = varReduction + (gapRed * 25);

                            if (priorityGain > bestPriorityGain) {
                                bestPriorityGain = priorityGain;
                                bestAction = {
                                    type: 'bilateral_swap',
                                    mode,
                                    priorityGain,
                                    varReduction,
                                    netShift,
                                    examFromA: {
                                        id: exA.id,
                                        name: exA.name,
                                        date: exA.date,
                                        time: exA.time,
                                        duration: exA.duration || 60,
                                        location: exA.location || '-',
                                        score: scoreExA
                                    },
                                    examFromB: {
                                        id: exB.id,
                                        name: exB.name,
                                        date: exB.date,
                                        time: exB.time,
                                        duration: exB.duration || 60,
                                        location: exB.location || '-',
                                        score: scoreExB
                                    },
                                    isNonExam: mode === 'non_exam',
                                    categoryLabel: mode === 'non_exam' ? 'Sınav Dışı Görev Takası' : 'Sınav Gözetmenliği Takası',
                                    staffA: {
                                        id: staffA.id,
                                        name: staffA.name,
                                        oldScore: scoreA,
                                        newScore: nextScoreA,
                                        tasks: getStaffTasks(staffA)
                                    },
                                    staffB: {
                                        id: staffB.id,
                                        name: staffB.name,
                                        oldScore: scoreB,
                                        newScore: nextScoreB,
                                        tasks: getStaffTasks(staffB)
                                    },
                                    gapBefore: parseFloat(currentPairGap.toFixed(2)),
                                    gapAfter: parseFloat(nextPairGap.toFixed(2)),
                                    gapReduction: parseFloat(gapRed.toFixed(2)),
                                    rationale: `Karşılıklı takas: ${staffA.name} (${scoreA} P.) daha yüksek puanlı görevi (${scoreExA} P.) devrederken, ${staffB.name} (${scoreB} P.) düşük puanlı görevi (${scoreExB} P.) devrederek net +${netShift.toFixed(1)} P. fark kapatır. Görev sayıları değişmez!`
                                };
                            }
                        }
                    }
                }
            }
        }

        if (!bestAction) break;

        // Simülasyon durumuna uygula.
        // Puanlar, görevin KENDİ kategorisine (sınav / sınav dışı) delta olarak işlenir.
        // ('all' modunda newScore birleşik puandır; doğrudan totalScore'a yazmak sınav dışı
        //  puanı ikinci kez sayıyordu.)
        const reassign = (exRef, fromId, toId) => {
            if (!exRef) return;
            if (Array.isArray(exRef.proctorIds) && exRef.proctorIds.length > 0) {
                exRef.proctorIds = exRef.proctorIds.map(pid => String(pid) === String(fromId) ? toId : pid);
                if (String(exRef.proctorId) === String(fromId)) exRef.proctorId = toId;
            } else {
                exRef.proctorId = toId;
            }
        };
        const shiftScore = (staff, exRef, sign) => {
            if (!staff || !exRef) return;
            const sc = parseFloat(exRef.score || 0) * sign;
            const isNon = typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(exRef) : !!exRef.isNonExam;
            if (isNon) {
                staff.nonExamScore = parseFloat(((staff.nonExamScore || 0) + sc).toFixed(2));
                staff.nonExamTaskCount = (staff.nonExamTaskCount || 0) + sign;
            } else {
                staff.totalScore = parseFloat(((staff.totalScore || 0) + sc).toFixed(2));
                staff.taskCount = (staff.taskCount || 0) + sign;
            }
        };

        if (bestAction.type === 'transfer') {
            const exRef = simExams.find(e => String(e.id) === String(bestAction.examId));
            const sA = simStaff.find(s => String(s.id) === String(bestAction.fromStaff.id));
            const sB = simStaff.find(s => String(s.id) === String(bestAction.toStaff.id));
            reassign(exRef, bestAction.fromStaff.id, bestAction.toStaff.id);
            shiftScore(sA, exRef, -1);
            shiftScore(sB, exRef, +1);
        } else if (bestAction.type === 'bilateral_swap') {
            const exARef = simExams.find(e => String(e.id) === String(bestAction.examFromA.id));
            const exBRef = simExams.find(e => String(e.id) === String(bestAction.examFromB.id));
            const sA = simStaff.find(s => String(s.id) === String(bestAction.staffA.id));
            const sB = simStaff.find(s => String(s.id) === String(bestAction.staffB.id));
            reassign(exARef, bestAction.staffA.id, bestAction.staffB.id);
            reassign(exBRef, bestAction.staffB.id, bestAction.staffA.id);
            shiftScore(sA, exARef, -1); shiftScore(sB, exARef, +1);
            shiftScore(sB, exBRef, -1); shiftScore(sA, exBRef, +1);
        }

        suggestedActions.push(bestAction);
    }

    // --- Zincir adımları NET değişikliklere çevir ---
    // Arama adımları birbirinin üzerine kuruludur (bir sınav birkaç kez el değiştirebilir, hatta eski sahibine
    // döner). Kullanıcıya ve "Uygula"ya bugünkü takvime göre net sonuç verilir: her sınavı ŞU AN tutan kişiden
    // simülasyon sonundaki kişiye. İki kişinin karşılıklı değişimi takas olarak birleştirilir. Her değişiklik
    // sırayla güncel takvim üzerinde (çakışma, kısıt, atama kuralları) yeniden doğrulanır.
    const net = netFairnessActions(dbObj, simExams, mode, getStaffScore, getStaffTasks);
    const finalActions = net.actions;
    const stopAt = fairnessStopPoint(finalActions, net.initialSpread, dbObj.exams, net.initialSd);
    finalActions.forEach((a, i) => { a.recommended = i < stopAt; });

    const simulatedMetrics = calculateFairnessMetrics(net.finalStaff, mode);

    return {
        mode,
        before: initialMetrics,
        after: simulatedMetrics,
        initialMetrics,
        simulatedMetrics,
        improvement: {
            giniReduction: parseFloat((initialMetrics.gini - simulatedMetrics.gini).toFixed(4)),
            stdDevReduction: parseFloat((initialMetrics.stdDev - simulatedMetrics.stdDev).toFixed(2)),
            fairnessScoreGain: simulatedMetrics.fairnessScore - initialMetrics.fairnessScore,
            rangeReduction: parseFloat((initialMetrics.scoreRange - simulatedMetrics.scoreRange).toFixed(2))
        },
        proposedSwaps: finalActions,
        suggestedSwaps: finalActions,
        suggestedActions: finalActions,
        searchSteps: suggestedActions.length,
        initialSpread: net.initialSpread,
        stopAt,
        simulatedStaff: net.finalStaff,
        sabitGorevSayisi: sabitGorevler(dbObj.exams).length
    };
}

/**
 * Simülasyonun son durumunu bugünkü takvimle karşılaştırıp net devir/takas listesi üretir.
 * Döner: { actions, finalStaff } — actions sırayla uygulanabilir (her biri önceki uygulanmış kabul edilerek
 * güncel takvimde doğrulanmıştır).
 */
function netFairnessActions(dbObj, simExams, mode, getStaffScore, getStaffTasks) {
    const isNonOf = (e) => (typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(e) : !!e.isNonExam);
    const staffCopy = getActiveProctorStaff(JSON.parse(JSON.stringify(dbObj.staff || [])));
    const work = JSON.parse(JSON.stringify(dbObj.exams || []));
    const workDb = { staff: dbObj.staff || [], exams: work };
    const byId = (list, id) => list.find(e => e && String(e.id) === String(id));
    const sById = (id) => staffCopy.find(s => String(s.id) === String(id));
    const finalById = new Map(simExams.filter(Boolean).map(e => [String(e.id), e]));

    // 1) Sınav bazında net değişiklikler (bugün tutan → simülasyon sonunda tutan)
    let moves = [];
    work.forEach(ex => {
        const fin = finalById.get(String(ex && ex.id));
        if (!ex || !fin) return;
        const before = _examPids(ex).map(String);
        const after = _examPids(fin).map(String);
        const removed = before.filter(p => !after.includes(p));
        const added = after.filter(p => !before.includes(p));
        for (let i = 0; i < Math.min(removed.length, added.length); i++) moves.push({ exId: String(ex.id), from: removed[i], to: added[i] });
    });

    // 2) Karşılıklı değişimleri takas olarak eşle
    const units = [];
    const used = new Set();
    moves.forEach((m, i) => {
        if (used.has(i)) return;
        const j = moves.findIndex((o, k) => k !== i && !used.has(k) && o.from === m.to && o.to === m.from);
        if (j >= 0) { used.add(i); used.add(j); units.push({ tur: 'takas', a: m, b: moves[j] }); }
        else { used.add(i); units.push({ tur: 'devir', a: m }); }
    });

    // 3) Sırayla doğrula ve uygula (bir değişiklik diğerine bağlıysa sonraki turda tekrar denenir)
    const scoreOf = (s) => getStaffScore(s);
    const examScore = (ex) => parseFloat(ex.score || 0);
    const shift = (s, ex, sign) => {
        if (!s) return;
        const sc = examScore(ex) * sign;
        if (isNonOf(ex)) { s.nonExamScore = parseFloat(((s.nonExamScore || 0) + sc).toFixed(2)); s.nonExamTaskCount = (s.nonExamTaskCount || 0) + sign; }
        else { s.totalScore = parseFloat(((s.totalScore || 0) + sc).toFixed(2)); s.taskCount = (s.taskCount || 0) + sign; }
    };
    const setPid = (ex, from, to) => {
        const pids = _examPids(ex);
        ex.proctorIds = pids.map(p => String(p) === String(from) ? (sById(to) ? sById(to).id : to) : p);
        if (ex.proctorId == null || String(ex.proctorId) === String(from)) ex.proctorId = ex.proctorIds[0];
    };
    const exInfo = (ex) => ({ id: ex.id, name: ex.name, date: ex.date, time: ex.time, duration: ex.duration || 60, location: ex.location || '-', score: examScore(ex) });

    // En faydalı değişiklik önce: her turda, güncel takvimde geçerli olan birimler arasından dengesizliği
    // (ortalamadan sapmaların kareleri toplamı) en çok azaltanı seç ve uygula. Böylece ilk öneriler farkın
    // büyük kısmını kapatır, ara durumlar kötüleşmez; yalnız başına zarar veren değişiklikler en sona kalır.
    const variance = () => { const v = staffCopy.map(scoreOf); const m = v.reduce((a, b) => a + b, 0) / (v.length || 1); return v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length || 1); };
    const spread = () => { const v = staffCopy.map(scoreOf); return v.length ? Math.max(...v) - Math.min(...v) : 0; };
    const initialSpread = parseFloat(spread().toFixed(2));
    const initialSd = Math.sqrt(variance());
    const nowMs = Date.now();
    const exStart = (id) => { const e = byId(dbObj.exams || [], id); return e ? getSafeDate(e.date, e.time).getTime() : Infinity; };
    const deltaOf = (u) => {
        // birimin uygulanmasıyla kimin puanı ne kadar değişir (yalnızca bu moddaki puan)
        const d = {};
        const addD = (id, ex, sign) => {
            if (!ex) return;
            const counts = mode === 'all' || (mode === 'non_exam') === isNonOf(ex);
            if (counts) d[String(id)] = (d[String(id)] || 0) + examScore(ex) * sign;
        };
        if (u.tur === 'devir') { const ex = byId(work, u.a.exId); addD(u.a.from, ex, -1); addD(u.a.to, ex, +1); }
        else { const e1 = byId(work, u.a.exId), e2 = byId(work, u.b.exId); addD(u.a.from, e1, -1); addD(u.a.to, e1, +1); addD(u.b.from, e2, -1); addD(u.b.to, e2, +1); }
        return d;
    };
    const varianceWith = (d) => {
        const v = staffCopy.map(s => scoreOf(s) + (d[String(s.id)] || 0));
        const m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
        return v.reduce((a, x) => a + (x - m) * (x - m), 0) / (v.length || 1);
    };
    const isValid = (u) => {
        if (u.tur === 'devir') {
            const ex = byId(work, u.a.exId), A = sById(u.a.from), B = sById(u.a.to);
            return !!(ex && A && B && _examHasProctor(ex, A.id) && !sabitGozetmenMi(ex, A.id) && fairnessCanReceive(workDb, B.id, ex, null, A.id));
        }
        const e1 = byId(work, u.a.exId), e2 = byId(work, u.b.exId), A = sById(u.a.from), B = sById(u.a.to);
        return !!(e1 && e2 && A && B && _examHasProctor(e1, A.id) && _examHasProctor(e2, B.id)
            && !sabitGozetmenMi(e1, A.id) && !sabitGozetmenMi(e2, B.id)
            && fairnessCanReceive(workDb, B.id, e1, e2.id, A.id) && fairnessCanReceive(workDb, A.id, e2, e1.id, B.id));
    };

    const actions = [];
    let pending = units.slice();
    while (pending.length) {
        const curVar = variance();
        let best = null, bestVar = Infinity;
        for (const u of pending) {
            if (!isValid(u)) continue;
            const v = varianceWith(deltaOf(u));
            if (v < bestVar) { bestVar = v; best = u; }
        }
        if (!best) break;   // kalanların hiçbiri güncel takvimde geçerli değil
        pending = pending.filter(u => u !== best);
        const gain = curVar - bestVar;
        let act;
        if (best.tur === 'devir') {
            const ex = byId(work, best.a.exId);
            const A = sById(best.a.from), B = sById(best.a.to);
            const sA = scoreOf(A), sB = scoreOf(B), tA = getStaffTasks(A), tB = getStaffTasks(B);
            setPid(ex, A.id, B.id); shift(A, ex, -1); shift(B, ex, +1);
            const nA = scoreOf(A), nB = scoreOf(B);
            const gapBefore = Math.abs(sA - sB), gapAfter = Math.abs(nA - nB);
            act = {
                type: 'transfer', mode, examId: ex.id, examName: ex.name, examDate: ex.date, examTime: ex.time,
                examDuration: ex.duration || 60, examLocation: ex.location || '-', examScore: examScore(ex),
                isNonExam: isNonOf(ex), categoryLabel: isNonOf(ex) ? 'Sınav Dışı Görev' : 'Sınav Gözetmenliği',
                fromStaff: { id: A.id, name: A.name, oldScore: sA, newScore: nA, oldTasks: tA, newTasks: getStaffTasks(A) },
                toStaff: { id: B.id, name: B.name, oldScore: sB, newScore: nB, oldTasks: tB, newTasks: getStaffTasks(B) },
                gapBefore: parseFloat(gapBefore.toFixed(2)), gapAfter: parseFloat(gapAfter.toFixed(2)),
                gapReduction: parseFloat((gapBefore - gapAfter).toFixed(2)), priorityGain: gain, varReduction: gain,
                rationale: `${A.name} (${sA} P.) bu görevi ${B.name} (${sB} P.) kişisine devreder; aralarındaki fark ${gapBefore.toFixed(1)} → ${gapAfter.toFixed(1)} puan.`
            };
        } else {
            const e1 = byId(work, best.a.exId), e2 = byId(work, best.b.exId);
            const A = sById(best.a.from), B = sById(best.a.to);
            const sA = scoreOf(A), sB = scoreOf(B);
            setPid(e1, A.id, B.id); setPid(e2, B.id, A.id);
            shift(A, e1, -1); shift(B, e1, +1); shift(B, e2, -1); shift(A, e2, +1);
            const nA = scoreOf(A), nB = scoreOf(B);
            const gapBefore = Math.abs(sA - sB), gapAfter = Math.abs(nA - nB);
            const netShift = parseFloat((examScore(e1) - examScore(e2)).toFixed(2));
            act = {
                type: 'bilateral_swap', mode, netShift,
                examFromA: exInfo(e1), examFromB: exInfo(e2),
                isNonExam: mode === 'non_exam', categoryLabel: mode === 'non_exam' ? 'Sınav Dışı Görev Takası' : 'Sınav Gözetmenliği Takası',
                staffA: { id: A.id, name: A.name, oldScore: sA, newScore: nA, tasks: getStaffTasks(A) },
                staffB: { id: B.id, name: B.name, oldScore: sB, newScore: nB, tasks: getStaffTasks(B) },
                gapBefore: parseFloat(gapBefore.toFixed(2)), gapAfter: parseFloat(gapAfter.toFixed(2)),
                gapReduction: parseFloat((gapBefore - gapAfter).toFixed(2)), priorityGain: gain, varReduction: gain,
                rationale: `Karşılıklı takas: ${A.name} "${e1.name}" (${examScore(e1)} P.) görevini, ${B.name} "${e2.name}" (${examScore(e2)} P.) görevini verir; net ${netShift.toFixed(1)} P. geçer, görev sayıları değişmez.`
            };
        }
        const ids = act.type === 'transfer' ? [act.examId] : [act.examFromA.id, act.examFromB.id];
        act.spreadAfter = parseFloat(spread().toFixed(2));
        act.sdAfter = parseFloat(Math.sqrt(variance()).toFixed(2));
        act.yakin = ids.some(id => exStart(id) - nowMs < FAIRNESS_NEAR_MS);
        actions.push(act);
    }
    return { actions, finalStaff: staffCopy, skipped: pending.length, initialSpread, initialSd: parseFloat(initialSd.toFixed(2)) };
}

/** 48 saatten yakın sınavların görevlisi doğrudan değiştirilmez; kişilere takas teklifi olarak gider */
const FAIRNESS_NEAR_MS = 48 * 60 * 60 * 1000;

/**
 * Önerilen durma noktası: farkın büyük kısmını kapatan ilk N öneri.
 * Fark tek bir sınavın tipik puanının altına indiğinde ya da ulaşılabilir iyileşmenin %90'ı
 * sağlandığında durulur; sonraki öneriler az kazanç için insanların programını değiştirir.
 */
function fairnessStopPoint(actions, initialSpread, exams, initialSd) {
    if (!actions.length) return 0;
    const now = Date.now();
    const futureScores = (exams || []).filter(e => e && e.date && e.time && getSafeDate(e.date, e.time).getTime() > now)
        .map(e => parseFloat(e.score) || 0).filter(x => x > 0).sort((a, b) => a - b);
    const typical = futureScores.length ? futureScores[Math.floor(futureScores.length / 2)] : 100;

    // Fark zaten tek bir sınavın puanından küçükse değişiklik önerilmez (her değişiklik kişilerin programını bozar)
    if (initialSpread <= typical) return 0;

    const hasSd = typeof initialSd === 'number' && actions.every(a => typeof a.sdAfter === 'number');
    if (hasSd) {
        const finalSd = actions[actions.length - 1].sdAfter;
        const total = initialSd - finalSd;
        if (total <= initialSd * 0.05) return 0;               // toplam iyileşme %5'ten az: değmez
        let prev = initialSd;
        for (let i = 0; i < actions.length; i++) {
            const sd = actions[i].sdAfter;
            if (i > 0 && prev - sd < initialSd * 0.02) return i;   // bu adım neredeyse hiçbir şey katmıyor
            if (actions[i].spreadAfter <= typical) return i + 1;   // fark bir sınav puanının altına indi
            if (sd - finalSd <= total * 0.1) return i + 1;          // ulaşılabilir iyileşmenin %90'ı sağlandı
            prev = sd;
        }
        return actions.length;
    }

    const finalSpread = actions[actions.length - 1].spreadAfter;
    const total = initialSpread - finalSpread;
    for (let i = 0; i < actions.length; i++) {
        const s = actions[i].spreadAfter;
        if (s <= typical) return i + 1;
        if (total > 0 && (s - finalSpread) <= total * 0.1) return i + 1;
    }
    return actions.length;
}

/**
 * 🔮 Tahmin Motoru (Forecast) ile Adalet Simülatörünün Hibrit Çalışması
 * Henüz açılmamış muhtemel final ve mazeret görevlerini, personelin hedef ortalamaya olan
 * mesafesine göre önceden kotalandırarak proaktif adil dağıtım planı üretir.
 */
function simulateHybridFairnessWithForecast(mode = 'exam') {
    let dbObj = null;
    if (typeof window !== 'undefined' && window.DB) dbObj = window.DB;
    else if (typeof DB !== 'undefined') dbObj = DB;
    else if (typeof global !== 'undefined' && global.DB) dbObj = global.DB;

    if (!dbObj || !dbObj.staff || dbObj.staff.length === 0) {
        return {
            mode,
            hybridTargetAverage: 0,
            remainingFinalSlots: 0,
            remainingMazeretSlots: 0,
            totalUpcomingSlots: 0,
            currentGini: 0,
            projectedFinalGini: 0,
            staffPlans: [],
            recommendations: []
        };
    }

    const staffPool = getActiveProctorStaff(dbObj.staff);
    if (staffPool.length === 0) return { mode, staffPlans: [], recommendations: [] };

    let remainingFinals = 43;
    let remainingMazeret = 11;
    let remainingD = 13;
    let avgFinalDur = 100;
    let avgMazeretDur = 90;
    let avgDDur = 110;

    const engine = (typeof window !== 'undefined' && window.FinalForecastEngine) 
        || (typeof FinalForecastEngine !== 'undefined' ? FinalForecastEngine : null)
        || (typeof global !== 'undefined' && global.FinalForecastEngine ? global.FinalForecastEngine : null);

    if (engine && typeof engine.calculateForecastData === 'function') {
        try {
            const fc = engine.calculateForecastData();
            if (fc && fc.forecastSummary) {
                if (fc.forecastSummary.remainingFinalSlots != null) remainingFinals = Math.max(0, fc.forecastSummary.remainingFinalSlots);
                const rm = (fc.forecastSummary.remainingMazeretSlots != null) ? fc.forecastSummary.remainingMazeretSlots : fc.forecastSummary.remainingMazeretToDistribute;
                if (rm != null) remainingMazeret = Math.max(0, rm);
                if (fc.forecastSummary.finalSlotDuration) avgFinalDur = fc.forecastSummary.finalSlotDuration;
                if (fc.forecastSummary.mazeretAvgDuration) avgMazeretDur = fc.forecastSummary.mazeretAvgDuration;
                if (fc.forecastSummary.remainingDSlots != null) remainingD = Math.max(0, fc.forecastSummary.remainingDSlots);
                if (fc.forecastSummary.dAvgDuration) avgDDur = fc.forecastSummary.dAvgDuration;
            }
        } catch (e) {
            console.warn("Hibrit tahmin hesaplanırken forecast motoru okunamadı:", e);
        }
    }

    const totalUpcomingSlots = remainingFinals + remainingMazeret + remainingD;
    const avgFinalPoints = Math.round(avgFinalDur * 1.25);
    const avgMazeretPoints = Math.round(avgMazeretDur * 1.25);
    const avgDPoints = Math.round(avgDDur * 1.25);

    const currentMetrics = calculateFairnessMetrics(staffPool, mode);
    const staffPlans = staffPool.map(s => {
        let score = (mode === 'non_exam') ? (s.nonExamScore || 0) 
            : (mode === 'all') ? ((s.totalScore || 0) + (s.nonExamScore || 0)) 
            : (s.totalScore || 0);
        return {
            id: s.id,
            name: s.name,
            title: s.title || s.role || 'Arş. Gör.',
            currentScore: score,
            currentTasks: s.taskCount || 0,
            finalQuota: 0,
            mazeretQuota: 0,
            dQuota: 0,
            totalUpcomingQuota: 0,
            projectedScore: score,
            projectedTasks: s.taskCount || 0,
            gapToTarget: 0,
            status: 'Dengeli'
        };
    });

    const currentTotalScore = staffPlans.reduce((sum, s) => sum + s.currentScore, 0);
    const upcomingTotalScore = (remainingFinals * avgFinalPoints) + (remainingMazeret * avgMazeretPoints) + (remainingD * avgDPoints);
    const hybridTargetAverage = parseFloat(((currentTotalScore + upcomingTotalScore) / staffPool.length).toFixed(2));

    for (let m = 0; m < remainingMazeret; m++) {
        staffPlans.sort((a, b) => a.projectedScore - b.projectedScore || a.currentTasks - b.currentTasks);
        staffPlans[0].mazeretQuota += 1;
        staffPlans[0].totalUpcomingQuota += 1;
        staffPlans[0].projectedScore = parseFloat((staffPlans[0].projectedScore + avgMazeretPoints).toFixed(2));
        staffPlans[0].projectedTasks += 1;
    }

    for (let f = 0; f < remainingFinals; f++) {
        staffPlans.sort((a, b) => a.projectedScore - b.projectedScore || a.currentTasks - b.currentTasks);
        staffPlans[0].finalQuota += 1;
        staffPlans[0].totalUpcomingQuota += 1;
        staffPlans[0].projectedScore = parseFloat((staffPlans[0].projectedScore + avgFinalPoints).toFixed(2));
        staffPlans[0].projectedTasks += 1;
    }

    for (let d = 0; d < remainingD; d++) {
        staffPlans.sort((a, b) => a.projectedScore - b.projectedScore || a.currentTasks - b.currentTasks);
        staffPlans[0].dQuota += 1;
        staffPlans[0].totalUpcomingQuota += 1;
        staffPlans[0].projectedScore = parseFloat((staffPlans[0].projectedScore + avgDPoints).toFixed(2));
        staffPlans[0].projectedTasks += 1;
    }
    const projectedScores = staffPlans.map(s => s.projectedScore);
    const projectedFinalGini = calculateGiniCoefficient(projectedScores);

    staffPlans.forEach(s => {
        s.gapToTarget = parseFloat((s.projectedScore - hybridTargetAverage).toFixed(2));
        const absGap = Math.abs(s.gapToTarget);
        if (absGap <= 50) s.status = '🎯 Tam Dengede';
        else if (s.gapToTarget > 50) s.status = '🟡 Hafif Üstte';
        else s.status = '🔵 Hafif Altta';
    });

    staffPlans.sort((a, b) => a.currentScore - b.currentScore);

    const recommendations = [];
    if (totalUpcomingSlots > 0) {
        const topNeeders = staffPlans.slice(0, 3).map(s => s.name.split(' ')[0]).join(', ');
        recommendations.push(`Açılacak ${totalUpcomingSlots} yeni sınav (Final: ${remainingFinals}, Mazeret: ${remainingMazeret}) bu kotalara göre atanırsa dönem sonu Gini katsayısı ${projectedFinalGini.toFixed(4)} seviyesine düşecektir.`);
        recommendations.push(`Öncelikli görev verilmesi gereken asistanlar: ${topNeeders}.`);
    } else {
        recommendations.push("Mevcut dönem için tüm mazeret ve finaller sisteme girilmiş görünüyor.");
    }

    return {
        mode,
        staffPoolCount: staffPool.length,
        currentAverage: currentMetrics.avg,
        hybridTargetAverage,
        remainingFinalSlots: remainingFinals,
        remainingMazeretSlots: remainingMazeret,
        remainingDSlots: remainingD,
        totalUpcomingSlots,
        currentGini: currentMetrics.gini,
        projectedFinalGini,
        staffPlans,
        recommendations
    };
}

/**
 * 🔔 GÖREV UYARILARI: görevi değişen kişinin profilinde "Tamam, gördüm" denene kadar duran uyarı
 * (takas_onay.js açılış penceresinde ve Profilim › Takas › Taleplerim'de gösterilir).
 *   DB.gorevUyarilari = [{ id, pid, tur, baslik, metin, examIds, requestId, createdAt, okundu }]
 *   tur: takas_tamam | devir_alan | devir_veren | takas_red | takas_yapildi
 * push: true → aynı metin kişinin telefonuna da gider (hedefli duyuru; 09:00–19:00).
 */
function gorevUyarisiEkle(dbObj, pid, uyari, push) {
    dbObj = dbObj || _fairnessDB();
    if (!dbObj || pid === null || pid === undefined || pid === '') return null;
    if (!Array.isArray(dbObj.gorevUyarilari)) dbObj.gorevUyarilari = dbObj.gorevUyarilari ? Object.values(dbObj.gorevUyarilari).filter(Boolean) : [];
    const kayit = Object.assign({
        id: 'gu_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        pid: String(pid), createdAt: new Date().toISOString(), okundu: false
    }, uyari || {});
    dbObj.gorevUyarilari.unshift(kayit);
    if (dbObj.gorevUyarilari.length > 300) dbObj.gorevUyarilari.length = 300;
    if (push) {
        if (!Array.isArray(dbObj.adminBroadcasts)) dbObj.adminBroadcasts = dbObj.adminBroadcasts ? Object.values(dbObj.adminBroadcasts).filter(Boolean) : [];
        dbObj.adminBroadcasts.unshift({
            id: 'bc_' + kayit.id, title: kayit.baslik, message: kayit.metin, priority: 'normal',
            target: [String(pid)], pushToDevice: true, senderName: 'Yönetici', senderRole: 'admin',
            kaynak: 'gorev_uyarisi', createdAt: kayit.createdAt, timestamp: Date.now()
        });
    }
    return kayit;
}
/** "MATH 211" (16.11.2026 09:30) */
function _sinavMetni(ex, yedekAd) {
    if (!ex) return `"${yedekAd || 'sınav'}"`;
    const t = ex.date ? String(ex.date).split('-').reverse().join('.') : '';
    return `"${ex.name || yedekAd || 'sınav'}" (${t}${ex.time ? ' ' + ex.time : ''})`;
}
/**
 * Yöneticinin adalet dengesi kararıyla görevi değişenlere uyarı metinleri.
 * Görev devri: alan → "görev devri gerçekleşti", veren → "görev devri sebebiyle sınavınız iptal edilmiştir".
 * Takas: iki tarafa verdiği / aldığı sınavlar.
 */
function adaletUyarilari(dbObj, o, push) {
    if (o.tur === 'devir') {
        gorevUyarisiEkle(dbObj, o.alanId, {
            tur: 'devir_alan', examIds: [o.sinav && o.sinav.id], requestId: o.requestId || null,
            baslik: '📥 Görev devri gerçekleşti',
            metin: `Yönetici tarafından görev devri gerçekleşti: ${_sinavMetni(o.sinav, o.sinavAd)} sınavı size verildi${o.verenAd ? ` (${o.verenAd} yerine)` : ''}.`
        }, push);
        gorevUyarisiEkle(dbObj, o.verenId, {
            tur: 'devir_veren', examIds: [o.sinav && o.sinav.id], requestId: o.requestId || null,
            baslik: '🚫 Sınav göreviniz iptal edildi',
            metin: `Yönetici tarafından görev devri sebebiyle ${_sinavMetni(o.sinav, o.sinavAd)} sınavındaki göreviniz iptal edilmiştir.${o.alanAd ? ` Görev ${o.alanAd} kişisine devredildi.` : ''}`
        }, push);
    } else {
        const ikisi = [
            { id: o.aId, verilen: o.aSinav, alinan: o.bSinav, karsi: o.bAd },
            { id: o.bId, verilen: o.bSinav, alinan: o.aSinav, karsi: o.aAd }
        ];
        ikisi.forEach(k => gorevUyarisiEkle(dbObj, k.id, {
            tur: o.onayli ? 'takas_tamam' : 'takas_yapildi', examIds: [k.verilen && k.verilen.id, k.alinan && k.alinan.id], requestId: o.requestId || null,
            baslik: o.onayli ? '✅ Adalet takası gerçekleşti' : '🔁 Yönetici tarafından takas yapıldı',
            metin: `${o.onayli ? 'Yönetici tarafından adalet dengesi için önerilen takas iki tarafın onayıyla gerçekleşti' : 'Yönetici tarafından adalet dengesi için takas yapıldı'}${k.karsi ? ` (${k.karsi} ile)` : ''}. Verdiğiniz: ${_sinavMetni(k.verilen)} · Aldığınız: ${_sinavMetni(k.alinan)}.`
        }, push));
    }
}
if (typeof window !== 'undefined') { window.gorevUyarisiEkle = gorevUyarisiEkle; window.adaletUyarilari = adaletUyarilari; }

/**
 * 🤝 P2P Takas Pazarı: Simülatör önerisinden asistanlara çift taraflı teklif oluşturur
 */
function createFairnessSwapProposal(action, metadata = {}) {
    let dbObj = null;
    if (typeof window !== 'undefined' && window.DB) dbObj = window.DB;
    else if (typeof DB !== 'undefined') dbObj = DB;
    else if (typeof global !== 'undefined' && global.DB) dbObj = global.DB;

    if (!dbObj) return null;
    if (!Array.isArray(dbObj.requests)) dbObj.requests = [];

    const isTransfer = action.type === 'transfer';
    const id = 'p2p_prop_' + Date.now() + '_' + Math.floor(Math.random() * 10000);

    const proposal = {
        id,
        type: isTransfer ? 'p2p_fairness_transfer' : 'p2p_fairness_swap',
        status: isTransfer ? 'pending_receiver' : 'pending_peers',
        fromStaffId: isTransfer ? action.fromStaff.id : action.staffA.id,
        fromStaffName: isTransfer ? action.fromStaff.name : action.staffA.name,
        fromExamId: isTransfer ? action.examId : action.examFromA.id,
        fromExamName: isTransfer ? action.examName : action.examFromA.name,
        fromPoints: isTransfer ? action.points : (action.examFromA.points || action.examFromA.score || 0),
        toStaffId: isTransfer ? action.toStaff.id : action.staffB.id,
        toStaffName: isTransfer ? action.toStaff.name : action.staffB.name,
        toExamId: isTransfer ? null : action.examFromB.id,
        toExamName: isTransfer ? null : action.examFromB.name,
        toPoints: isTransfer ? null : (action.examFromB.points || action.examFromB.score || 0),
        netDelta: action.netDelta || action.points || 0,
        fromApproved: isTransfer ? true : false,
        toApproved: false,
        createdAt: new Date().toISOString(),
        metadata: metadata || {}
    };

    dbObj.requests.push(proposal);
    return proposal;
}

// ---------------------------------------------------------------- Görev el değiştirme ortak yardımcıları
function _fairnessDB() {
    if (typeof window !== 'undefined' && window.DB) return window.DB;
    if (typeof DB !== 'undefined') return DB;
    if (typeof global !== 'undefined' && global.DB) return global.DB;
    return null;
}
function _examPids(ex) {
    return (Array.isArray(ex.proctorIds) && ex.proctorIds.length > 0) ? ex.proctorIds : (ex.proctorId ? [ex.proctorId] : []);
}
function _examHasProctor(ex, sid) { return _examPids(ex).map(String).includes(String(sid)); }

/**
 * Bir gözetmen bu sınavı (güncel takvime göre) üstlenebilir mi?
 * Zaten görevli olmamalı, kısıtı olmamalı, ek atama kurallarına uymalı ve
 * aynı gün 15 dk tamponla çakışan başka görevi olmamalı.
 * ignoreExamId: takasta kişinin bırakacağı sınav; leavingId: bu sınavı bırakan kişi.
 */
function fairnessCanReceive(dbObj, staffId, exam, ignoreExamId = null, leavingId = null) {
    const staff = (dbObj.staff || []).find(s => s && String(s.id) === String(staffId));
    if (!staff || !exam || _examHasProctor(exam, staffId)) return false;
    // Başlamış / geçmiş sınavın görevlisi değiştirilemez
    if (!exam.date || !exam.time || getSafeDate(exam.date, exam.time).getTime() <= Date.now()) return false;
    if (typeof isAvailable === 'function' && !isAvailable(staff.name, exam.date, exam.time, exam.duration)) return false;
    if (typeof window !== 'undefined' && window.AtamaDestek &&
        !window.AtamaDestek.uygunMu(staff, exam, { exams: dbObj.exams, ayrilan: leavingId != null ? [leavingId] : [], haric: ignoreExamId != null ? [ignoreExamId] : [] })) return false;
    const start = getSafeDate(exam.date, exam.time);
    const end = new Date(start.getTime() + ((parseInt(exam.duration, 10) || 60) + 15) * 60000);
    return !(dbObj.exams || []).some(o => {
        if (!o || String(o.id) === String(exam.id) || (ignoreExamId != null && String(o.id) === String(ignoreExamId))) return false;
        if (o.date !== exam.date || !_examHasProctor(o, staffId)) return false;
        const os = getSafeDate(o.date, o.time);
        const oe = new Date(os.getTime() + ((parseInt(o.duration, 10) || 60) + 15) * 60000);
        return start < oe && end > os;
    });
}

/**
 * Gözetmene bağlı düz alanları (derslik eşleştirmesi, kişisel süre kaydı) görevi devralana taşır.
 * Devreden kişinin alanları null yapılır (alan bazlı birleştirmede silinme olarak yayılır).
 */
function moveProctorPersonalFields(ex, fromId, toId) {
    const room = ex['gozetmenDersligi_' + fromId];
    if (room) ex['gozetmenDersligi_' + toId] = room;
    if (ex['gozetmenDersligi_' + fromId] !== undefined) ex['gozetmenDersligi_' + fromId] = null;
    // Süre kaydı kişiseldir; devralan kişi kendi süresini girer
    if (ex['gozetmenSuresi_' + fromId] !== undefined) ex['gozetmenSuresi_' + fromId] = null;
}

/** Görevi fromId'den toId'ye taşır (liste, birincil gözetmen, görünen ad ve kişisel alanlar) */
function moveExamProctor(dbObj, ex, fromId, toId) {
    const fromStr = String(fromId);
    // Kimlik, personel kaydındaki türüyle yazılır (sayı/metin karışmasın)
    const toStaff = (dbObj.staff || []).find(s => s && String(s.id) === String(toId));
    const toVal = toStaff ? toStaff.id : toId;
    if (Array.isArray(ex.proctorIds) && ex.proctorIds.length > 0) {
        ex.proctorIds = ex.proctorIds.map(p => (String(p) === fromStr ? toVal : p));
    } else {
        ex.proctorIds = [toVal];
    }
    if (!ex.proctorId || String(ex.proctorId) === fromStr) ex.proctorId = toVal;
    const names = ex.proctorIds
        .map(pid => (dbObj.staff || []).find(s => s && String(s.id) === String(pid)))
        .filter(Boolean).map(s => s.name);
    if (names.length) ex.proctorName = names.join(', ');
    moveProctorPersonalFields(ex, fromId, toId);
}

/** Teklifteki sınavlardan biri başladıysa / geçtiyse teklif süresi dolmuştur */
function fairnessProposalExpired(prop, dbObj, nowMs) {
    dbObj = dbObj || _fairnessDB();
    const now = nowMs || Date.now();
    const ids = [prop.fromExamId, prop.toExamId].filter(x => x !== null && x !== undefined);
    return ids.some(id => {
        const ex = ((dbObj && dbObj.exams) || []).find(e => String(e.id) === String(id));
        return !ex || getSafeDate(ex.date, ex.time).getTime() <= now;
    });
}

/**
 * 🤝 P2P Takas Pazarı: Asistan teklifi onayladığında karşılıklı durumu denetler, iki taraf da onaylayınca takası yürütür.
 * Takas, onay anındaki GÜNCEL takvime göre yeniden doğrulanır (teklif günlerce beklemiş olabilir).
 */
function acceptFairnessProposal(proposalId, staffId) {
    const dbObj = _fairnessDB();
    if (!dbObj || !Array.isArray(dbObj.requests)) return { success: false, error: 'Veritabanı veya talep bulunamadı.' };

    const prop = dbObj.requests.find(r => String(r.id) === String(proposalId));
    if (!prop) return { success: false, error: 'Talep bulunamadı.' };
    if (prop.status === 'completed') return { success: false, error: 'Bu takas zaten uygulanmış.' };
    if (prop.status === 'rejected') return { success: false, error: 'Bu talep reddedilmiş.' };
    if (prop.status === 'expired' || prop.status === 'invalid') return { success: false, error: 'Bu teklif artık geçerli değil.' };

    const sid = String(staffId);
    if (String(prop.fromStaffId) !== sid && String(prop.toStaffId) !== sid) {
        return { success: false, error: 'Bu teklif size ait değil.' };
    }

    if (fairnessProposalExpired(prop, dbObj)) {
        prop.status = 'expired';
        prop.closedAt = new Date().toISOString();
        return { success: false, error: 'Sınav başladığı veya kaldırıldığı için bu teklifin süresi doldu.' };
    }

    if (String(prop.fromStaffId) === sid) prop.fromApproved = true;
    if (String(prop.toStaffId) === sid) prop.toApproved = true;

    const isReady = (prop.type === 'p2p_fairness_transfer' && prop.toApproved) || (prop.fromApproved && prop.toApproved);

    if (isReady) {
        const exFrom = (dbObj.exams || []).find(e => String(e.id) === String(prop.fromExamId));
        const exTo = prop.type === 'p2p_fairness_swap' ? (dbObj.exams || []).find(e => String(e.id) === String(prop.toExamId)) : null;
        let reason = null;
        if (!exFrom || !_examHasProctor(exFrom, prop.fromStaffId)) reason = `${prop.fromExamName || 'Sınav'} görevi artık ${prop.fromStaffName || 'teklif sahibinde'} değil.`;
        else if (prop.type === 'p2p_fairness_swap' && (!exTo || !_examHasProctor(exTo, prop.toStaffId))) reason = `${prop.toExamName || 'Sınav'} görevi artık ${prop.toStaffName || 'karşı tarafta'} değil.`;
        else if (!fairnessCanReceive(dbObj, prop.toStaffId, exFrom, exTo ? exTo.id : null, prop.fromStaffId)) reason = `${prop.toStaffName || 'Alıcı'} bu sınavı artık alamıyor (çakışma, kısıt veya atama kuralı).`;
        else if (exTo && !fairnessCanReceive(dbObj, prop.fromStaffId, exTo, exFrom.id, prop.toStaffId)) reason = `${prop.fromStaffName || 'Teklif sahibi'} karşı sınavı artık alamıyor (çakışma, kısıt veya atama kuralı).`;

        if (reason) {
            prop.status = 'invalid';
            prop.invalidReason = reason;
            prop.closedAt = new Date().toISOString();
            return { success: false, error: `Takas uygulanamadı: ${reason} Teklif kapatıldı.` };
        }

        if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(exFrom.id, 'dengeleme'); if (exTo) if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(exTo.id, 'dengeleme');
        moveExamProctor(dbObj, exFrom, prop.fromStaffId, prop.toStaffId);
        if (exTo) moveExamProctor(dbObj, exTo, prop.toStaffId, prop.fromStaffId);

        prop.status = 'completed';
        prop.completedAt = new Date().toISOString();

        // Görevi değişen iki kişiye profil uyarısı + telefon bildirimi
        if (prop.type === 'p2p_fairness_transfer') {
            adaletUyarilari(dbObj, { tur: 'devir', sinav: exFrom, sinavAd: prop.fromExamName, alanId: prop.toStaffId, alanAd: prop.toStaffName, verenId: prop.fromStaffId, verenAd: prop.fromStaffName, requestId: prop.id }, true);
        } else {
            adaletUyarilari(dbObj, { tur: 'takas', onayli: true, aId: prop.fromStaffId, aAd: prop.fromStaffName, aSinav: exFrom, bId: prop.toStaffId, bAd: prop.toStaffName, bSinav: exTo, requestId: prop.id }, true);
        }

        if (typeof recalculateAllScores === 'function') {
            recalculateAllScores();
        }

        return { success: true, status: 'completed', message: 'Karşılıklı onay sağlandı ve takas başarıyla sisteme işlendi!' };
    }

    return { success: true, status: 'pending_other', message: 'Onayınız kaydedildi. Karşı tarafın onayı bekleniyor.' };
}

/**
 * 🤝 P2P Takas Pazarı: Talebi reddeder
 */
function rejectFairnessProposal(proposalId, staffId, reason = '') {
    let dbObj = null;
    if (typeof window !== 'undefined' && window.DB) dbObj = window.DB;
    else if (typeof DB !== 'undefined') dbObj = DB;
    else if (typeof global !== 'undefined' && global.DB) dbObj = global.DB;

    if (!dbObj || !Array.isArray(dbObj.requests)) return { success: false, error: 'Talep bulunamadı.' };
    const prop = dbObj.requests.find(r => String(r.id) === String(proposalId));
    if (!prop) return { success: false, error: 'Talep bulunamadı.' };

    prop.status = 'rejected';
    prop.rejectedBy = staffId;
    prop.rejectReason = reason;
    prop.rejectedAt = new Date().toISOString();

    // Karşı tarafa (yöneticinin önerdiği takas / devir yapılmadı) uyarı
    if (String(prop.type || '').startsWith('p2p_fairness')) {
        const redden = String(prop.fromStaffId) === String(staffId) ? prop.fromStaffName : prop.toStaffName;
        const diger = String(prop.fromStaffId) === String(staffId) ? prop.toStaffId : prop.fromStaffId;
        const exFrom = (dbObj.exams || []).find(e => String(e.id) === String(prop.fromExamId));
        const exTo = prop.toExamId != null ? (dbObj.exams || []).find(e => String(e.id) === String(prop.toExamId)) : null;
        gorevUyarisiEkle(dbObj, diger, {
            tur: 'takas_red', examIds: [prop.fromExamId, prop.toExamId].filter(x => x != null), requestId: prop.id,
            baslik: prop.type === 'p2p_fairness_transfer' ? '❌ Görev devri kabul edilmedi' : '❌ Takas teklifi reddedildi',
            metin: `${redden || 'Karşı taraf'}, yönetici tarafından adalet dengesi için önerilen ${prop.type === 'p2p_fairness_transfer' ? `${_sinavMetni(exFrom, prop.fromExamName)} görev devrini` : `${_sinavMetni(exFrom, prop.fromExamName)} ⇄ ${_sinavMetni(exTo, prop.toExamName)} takasını`} kabul etmedi. Görevleriniz değişmedi.`
        }, true);
    }

    return { success: true, status: 'rejected', message: 'Talep reddedildi.' };
}

/**
 * ↩️ Karar Güvencesi: Simülasyon uygulanmadan hemen önce anlık yedek (snapshot) oluşturur
 */
/**
 * Bir sınavın görevli durumu: yalnızca gözetmen listesi, birincil gözetmen, görünen ad ve
 * gözetmene bağlı derslik/süre alanları. Geri alma yalnızca bunlara dokunur.
 */
function _proctorState(ex) {
    const st = { proctorIds: Array.isArray(ex.proctorIds) ? ex.proctorIds.slice() : [], proctorId: ex.proctorId == null ? null : ex.proctorId, proctorName: ex.proctorName == null ? null : ex.proctorName, alanlar: {} };
    Object.keys(ex).forEach(k => {
        if ((k.startsWith('gozetmenDersligi_') || k.startsWith('gozetmenSuresi_')) && ex[k] != null) st.alanlar[k] = JSON.parse(JSON.stringify(ex[k]));
    });
    return st;
}
function _sameProctorState(a, b) {
    const norm = (s) => JSON.stringify({ p: (s.proctorIds || []).map(String), b: s.proctorId == null ? null : String(s.proctorId), a: Object.keys(s.alanlar || {}).sort().map(k => [k, s.alanlar[k]]) });
    return norm(a) === norm(b);
}
function _storeSnapshot(snapshot) {
    if (typeof window === 'undefined') return;
    try {
        window._lastFairnessSnapshot = snapshot;
        if (window.localStorage) window.localStorage.setItem('fairness_last_snapshot', JSON.stringify(snapshot));
    } catch (e) {
        console.warn("Snapshot localStorage'a yazılamadı:", e);
    }
}

/**
 * ↩️ Karar Güvencesi: Simülasyon uygulanmadan hemen önce sınavların görevli durumunu saklar.
 * Uygulamadan sonra markSimulationApplied(snapshot) çağrılır; geri alma yalnızca o adımların
 * değiştirdiği sınavları ve yalnızca o andan beri başka değişiklik olmadıysa geri çevirir.
 */
function createSimulationSnapshot(meta = {}) {
    const dbObj = _fairnessDB();
    if (!dbObj) return null;

    const before = {};
    (dbObj.exams || []).forEach(ex => { if (ex && ex.id != null) before[String(ex.id)] = _proctorState(ex); });

    const snapshot = {
        id: 'snap_' + Date.now(),
        timestamp: new Date().toISOString(),
        mode: meta.mode || 'exam',
        stepCount: meta.stepCount || 0,
        before,
        after: null
    };
    // Henüz saklanmaz: hiçbir adım uygulanamazsa önceki geri alma kaydı ezilmesin (markSimulationApplied saklar)
    return snapshot;
}

/** Simülasyon adımları uygulandıktan sonra: değişen sınavların yeni durumunu kaydeder */
function markSimulationApplied(snapshotObj, meta = {}) {
    const dbObj = _fairnessDB();
    const snap = snapshotObj || (typeof window !== 'undefined' ? window._lastFairnessSnapshot : null);
    if (!dbObj || !snap || !snap.before) return null;
    const after = {};
    const before = {};
    (dbObj.exams || []).forEach(ex => {
        if (!ex || ex.id == null) return;
        const key = String(ex.id);
        const prev = snap.before[key];
        const cur = _proctorState(ex);
        if (prev && !_sameProctorState(prev, cur)) { after[key] = cur; before[key] = prev; }
    });
    // Yalnızca değişen sınavlar saklanır (yerel depolama şişmesin)
    snap.before = before;
    snap.after = after;
    if (meta.stepCount != null) snap.stepCount = meta.stepCount;
    _storeSnapshot(snap);
    return snap;
}

/**
 * ↩️ Karar Güvencesi: Son uygulanan simülasyonu geri alır.
 * Yalnızca simülasyonun değiştirdiği sınavların görevli bilgisi eski haline döner; süre girişleri,
 * yeni eklenen sınavlar ve sonradan yapılan diğer düzenlemeler korunur. Simülasyondan sonra
 * başka biri tarafından yeniden değiştirilmiş sınavlar atlanır ve raporlanır.
 */
function rollbackSimulationSnapshot(snapshotObj) {
    const dbObj = _fairnessDB();
    if (!dbObj) return { success: false, error: 'Veritabanı nesnesi bulunamadı.' };

    let snap = snapshotObj;
    if (!snap && typeof window !== 'undefined') snap = window._lastFairnessSnapshot || null;
    if (!snap && typeof window !== 'undefined' && window.localStorage) {
        try {
            const raw = window.localStorage.getItem('fairness_last_snapshot');
            if (raw) snap = JSON.parse(raw);
        } catch (e) {}
    }

    if (!snap || !snap.before || !snap.after) {
        return { success: false, error: 'Geri alınacak simülasyon kaydı bulunamadı.' };
    }

    const restored = [];
    const skipped = [];
    Object.keys(snap.after).forEach(id => {
        const ex = (dbObj.exams || []).find(e => e && String(e.id) === id);
        const prev = snap.before[id];
        if (!ex || !prev) { skipped.push(ex ? ex.name : `#${id}`); return; }
        if (!_sameProctorState(_proctorState(ex), snap.after[id])) { skipped.push(ex.name || `#${id}`); return; }
        ex.proctorIds = prev.proctorIds.slice();
        ex.proctorId = prev.proctorId;
        if (prev.proctorName != null) ex.proctorName = prev.proctorName;
        // Gözetmen alanları: önceki değerler geri yazılır, sonradan eklenenler silinir (null)
        Object.keys(ex).forEach(k => {
            if ((k.startsWith('gozetmenDersligi_') || k.startsWith('gozetmenSuresi_')) && !(k in prev.alanlar) && ex[k] != null) ex[k] = null;
        });
        Object.keys(prev.alanlar).forEach(k => { ex[k] = JSON.parse(JSON.stringify(prev.alanlar[k])); });
        restored.push(ex.name || `#${id}`);
    });

    if (typeof recalculateAllScores === 'function') {
        recalculateAllScores();
    }

    if (typeof window !== 'undefined') {
        try {
            window._lastFairnessSnapshot = null;
            if (window.localStorage) window.localStorage.removeItem('fairness_last_snapshot');
        } catch (e) {}
    }

    return { success: true, restoredSteps: snap.stepCount, restoredExams: restored, skippedExams: skipped, timestamp: snap.timestamp };
}

if (_targetGlobal) {
    _targetGlobal.getActiveProctorStaff = getActiveProctorStaff;
    _targetGlobal.calculateGiniCoefficient = calculateGiniCoefficient;
    _targetGlobal.calculateFairnessMetrics = calculateFairnessMetrics;
    _targetGlobal.simulateFairnessOptimization = simulateFairnessOptimization;
    _targetGlobal.simulateHybridFairnessWithForecast = simulateHybridFairnessWithForecast;
    _targetGlobal.createFairnessSwapProposal = createFairnessSwapProposal;
    _targetGlobal.acceptFairnessProposal = acceptFairnessProposal;
    _targetGlobal.rejectFairnessProposal = rejectFairnessProposal;
    _targetGlobal.createSimulationSnapshot = createSimulationSnapshot;
    _targetGlobal.markSimulationApplied = markSimulationApplied;
    _targetGlobal.rollbackSimulationSnapshot = rollbackSimulationSnapshot;
    _targetGlobal.fairnessCanReceive = fairnessCanReceive;
    _targetGlobal.netFairnessActions = netFairnessActions;
    _targetGlobal.fairnessStopPoint = fairnessStopPoint;
    _targetGlobal.FAIRNESS_NEAR_MS = FAIRNESS_NEAR_MS;
    _targetGlobal.moveExamProctor = moveExamProctor;
    _targetGlobal.moveProctorPersonalFields = moveProctorPersonalFields;
    _targetGlobal.fairnessProposalExpired = fairnessProposalExpired;
    _targetGlobal.getFutureBalanceMap = getFutureBalanceMap;
    _targetGlobal.projectedTermScore = projectedTermScore;
    _targetGlobal.analyzeDraftBatch = analyzeDraftBatch;
    _targetGlobal.balanceDraftBatch = balanceDraftBatch;
}

