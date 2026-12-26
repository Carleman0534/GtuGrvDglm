/**
 * 🎓 DÖNEM HAZIRLIK PANELİ (donem_hazirlik.js)
 *
 * Yeni dönem (ör. bahar) başlamadan önce sistemin kullanıma hazır olup olmadığını denetler:
 * yedek, dönem tarihleri, derslik/ders programı, personel ve kısıtlar, sınav takvimi ve elle
 * onaylanacak adımlar. Her bulgu için tek tıkla ilgili ekrana gidilir veya düzeltme yapılır.
 *
 * UMD: tarayıcıda window.DonemHazirlik, Node testlerinde module.exports.
 * Kontrol motoru (runChecks) DOM'a dokunmaz; bağımlılıklar ctx ile verilir.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.DonemHazirlik = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
    'use strict';

    // Elle onaylanacak adımlar (sistem kendi başına doğrulayamaz). db.termPrep.checked[id] = true
    const MANUAL_ITEMS = [
        { id: 'score-decision', text: 'Önceki dönem puanlarının yeni döneme devri (taşınsın / sıfırlansın) kararı verildi' },
        { id: 'coefficients', text: 'Puan katsayıları (hafta sonu, akşam) ve görev üst sınırı yeni dönem için gözden geçirildi' },
        { id: 'staff-announce', text: 'Gözetmenlere dönem başı duyurusu gönderildi (kısıtlarını güncellemeleri istendi)' },
        { id: 'notify-test', text: 'Bildirim kanalları (e-posta / push) bir test kullanıcısıyla denendi' },
        { id: 'swap-test', text: 'Takas akışı ve "Neden ben?" ekranı birkaç gözetmenle denendi' },
        { id: 'cache-note', text: 'Herkese siteyi Ctrl+F5 ile yenilemesi (güncelleme sonrası) duyuruldu' },
        { id: 'faculty-calendar', text: 'Fakülte sınav takvimi ve diğer bölümlerin doluluğu içe aktarıldı' }
    ];

    /**
     * GTÜ 2026-2027 Akademik Takvimi (Öğrenci İşleri Daire Başkanlığı, gtu.edu.tr; PDF çıktısı 12.12.2026).
     * Lisans/önlisans sütunundan alınmıştır; "Revize" işaretli tarihler güncel halleriyle yazılmıştır.
     *  - academicFrom: derslerin başlaması · dersSonu: derslerin sonu
     *  - academicTo: rutin derslerin geçerli olduğu son gün = "Resmî tatiller ders telafi haftası"nın sonu
     *    (telafi haftasında da ders yapılabildiği için odalar o hafta dolu sayılır; boş görünüp çift rezervasyon olmasın)
     *  - examPeriodStart/End: yarıyıl sonu sınavlarının başı → sonu (bölümde bütünleme sınavı yapılmadığı için bütünleme dahil değil;\n     *    makeupExams yalnızca bilgi amaçlıdır)
     *  - holidays: sistemde hazır sabit ulusal tatiller HARİÇ (dini bayramlar); DB.resmiTatiller biçiminde
     */
    const AKADEMIK_TAKVIM = {
        kaynak: 'GTÜ 2026-2027 Akademik Takvim',
        terms: [
            {
                id: '2026-2027-guz', ad: '2026-2027 Güz',
                academicFrom: '2026-09-21', dersSonu: '2026-12-25', academicTo: '2026-12-31',
                examPeriodStart: '2027-01-04', examPeriodEnd: '2027-01-15',
                finalExams: ['2027-01-04', '2027-01-15'], makeupExams: ['2027-01-25', '2027-01-29'],
                holidays: []
            },
            {
                id: '2026-2027-bahar', ad: '2026-2027 Bahar',
                academicFrom: '2027-02-15', dersSonu: '2027-05-28', academicTo: '2027-06-04',
                examPeriodStart: '2027-06-07', examPeriodEnd: '2027-06-18',
                finalExams: ['2027-06-07', '2027-06-18'], makeupExams: ['2027-06-28', '2027-07-02'],
                holidays: [
                    { tarih: '2027-03-09', ad: 'Ramazan Bayramı 1. gün' },
                    { tarih: '2027-03-10', ad: 'Ramazan Bayramı 2. gün' },
                    { tarih: '2027-03-11', ad: 'Ramazan Bayramı 3. gün' },
                    { tarih: '2027-05-16', ad: 'Kurban Bayramı 1. gün' },
                    { tarih: '2027-05-17', ad: 'Kurban Bayramı 2. gün' },
                    { tarih: '2027-05-18', ad: 'Kurban Bayramı 3. gün' }
                    // 19 Mayıs 2027 (Kurban Bayramı 4. gün) sabit ulusal tatil olarak zaten sistemde
                ]
            }
        ]
    };

    /** Bugünden sonra bitmemiş ilk dönemi önerir (bitmiş dönemi değil). */
    function suggestTerm(today) {
        const t = today || todayISO();
        return AKADEMIK_TAKVIM.terms.find(x => x.examPeriodEnd >= t) || AKADEMIK_TAKVIM.terms[AKADEMIK_TAKVIM.terms.length - 1];
    }

    /**
     * Seçilen dönemin tarihlerini ayarlara yazar, dini bayramları DB.resmiTatiller'e ekler (tekrar etmez).
     * Haftalık blokların geçerlilik tarihine dokunmaz (ayrı adım: "tarihsiz derslere uygula").
     */
    function applyAcademicTerm(db, termId) {
        const term = AKADEMIK_TAKVIM.terms.find(t => t.id === termId);
        if (!term || !db) return { error: 'Dönem bulunamadı.' };
        if (!db.classroomPlannerSettings || typeof db.classroomPlannerSettings !== 'object') db.classroomPlannerSettings = {};
        const s = db.classroomPlannerSettings;
        s.academicFrom = term.academicFrom;
        s.academicTo = term.academicTo;
        s.examPeriodStart = term.examPeriodStart;
        s.examPeriodEnd = term.examPeriodEnd;
        s.suspendWeeklyInExamPeriod = true;
        if (!Array.isArray(db.resmiTatiller)) db.resmiTatiller = [];
        const have = new Set(db.resmiTatiller.map(t => t && t.tarih));
        let added = 0;
        term.holidays.forEach(h => { if (!have.has(h.tarih)) { db.resmiTatiller.push({ ...h }); have.add(h.tarih); added++; } });
        db.termPrep = db.termPrep && typeof db.termPrep === 'object' ? db.termPrep : { checked: {} };
        if (!db.termPrep.checked) db.termPrep.checked = {};
        db.termPrep.termName = term.ad;
        return { term, holidaysAdded: added };
    }

    const GROUPS = ['Yedek ve veri güvenliği', 'Dönem tarihleri', 'Derslik ve ders programı', 'Personel ve kısıtlar', 'Sınav takvimi', 'Elle onaylanacaklar'];

    function pad(n) { return String(n).padStart(2, '0'); }
    function todayISO(d) { const x = d || new Date(); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
    function isIso(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
    function daysBetween(a, b) {
        const da = new Date(a + 'T12:00:00'), dbb = new Date(b + 'T12:00:00');
        return Math.round((dbb - da) / 86400000);
    }
    function normName(n) {
        return String(n || '')
            .replace(/Prof\.\s*Dr\./gi, '').replace(/Doç\.\s*Dr\./gi, '').replace(/Dr\.\s*Öğr\.\s*Üyesi/gi, '')
            .replace(/Arş\.\s*Gör\./gi, '').replace(/Dr\./gi, '').replace(/Öğr\.Gör\./gi, '')
            .trim().toLocaleLowerCase('tr')
            .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
            .replace(/\s+/g, ' ');
    }
    function examProctorIds(ex) {
        if (Array.isArray(ex.proctorIds) && ex.proctorIds.length) return ex.proctorIds;
        return ex.proctorId ? [ex.proctorId] : [];
    }

    /**
     * @param {object} db   DB nesnesi
     * @param {object} ctx  { today, lastBackupDate, lastManualBackupDate, snapshotCount, DP (DerslikPlanlamaEngine),
     *                        oldTermWeekly: (staffName) => dizi }
     * @returns {{items: Array, summary: object}}
     */
    function runChecks(db, ctx) {
        ctx = ctx || {};
        db = db || {};
        const today = ctx.today || todayISO();
        const ps = db.classroomPlannerSettings || {};
        const items = [];
        const add = (id, group, level, title, detail, action) => items.push({ id, group, level, title, detail: detail || '', action: action || null });

        // ---------------------------------------------------------------- Yedek
        const dates = [ctx.lastBackupDate, ctx.lastManualBackupDate].filter(isIso).sort();
        const last = dates.length ? dates[dates.length - 1] : null;
        if (!last) {
            add('backup', GROUPS[0], 'bad', 'Yedek kaydı bulunamadı', 'Bu tarayıcıda hiç yedek alınmamış görünüyor. Dönem geçişinden önce tam yedek indirin ve tarayıcı dışında (OneDrive vb.) saklayın.', { label: '💾 Şimdi yedek indir', name: 'backup' });
        } else {
            const ago = daysBetween(last, today);
            add('backup', GROUPS[0], ago <= 3 ? 'ok' : (ago <= 14 ? 'warn' : 'bad'),
                ago <= 3 ? `Son yedek ${ago === 0 ? 'bugün' : ago + ' gün önce'}` : `Son yedek ${ago} gün önce`,
                ago <= 3 ? 'Dönem geçişi öncesi bir tam yedek daha almanız yine de önerilir.' : 'Dönem geçişi öncesi güncel bir yedek alın ve tarayıcı dışında saklayın.',
                ago <= 3 ? { label: '💾 Yine de yedek indir', name: 'backup' } : { label: '💾 Şimdi yedek indir', name: 'backup' });
        }
        if (ctx.snapshotCount !== undefined) {
            add('snapshots', GROUPS[0], ctx.snapshotCount > 0 ? 'ok' : 'warn',
                ctx.snapshotCount > 0 ? `Tarayıcı içi sürüm geçmişi: ${ctx.snapshotCount} kayıt` : 'Tarayıcı içi sürüm geçmişi boş',
                'Bu kayıtlar yalnızca aynı tarayıcıda durur; dosya yedeğinin yerine geçmez.');
        }

        // ---------------------------------------------------------------- Dönem tarihleri
        const need = [['academicFrom', 'ders dönemi başı'], ['academicTo', 'ders dönemi sonu'], ['examPeriodStart', 'sınav dönemi başı'], ['examPeriodEnd', 'sınav dönemi sonu']];
        const missing = need.filter(([k]) => !isIso(ps[k])).map(([, l]) => l);
        if (missing.length) {
            add('term-dates', GROUPS[1], 'bad', `Dönem tarihleri eksik (${missing.join(', ')})`,
                'Tarihler girilmezse rutin dersler final haftalarında da dolu sayılır ve süresiz bloklar düzeltilemez. GTÜ akademik takviminden tek tıkla doldurabilirsiniz.', { label: '📅 Tarihleri gir / takvimden doldur', name: 'focus-dates' });
        } else {
            const orderOk = ps.academicTo >= ps.academicFrom && ps.examPeriodEnd >= ps.examPeriodStart;
            if (!orderOk) {
                add('term-dates', GROUPS[1], 'bad', 'Dönem tarihlerinin sırası hatalı', 'Bitiş tarihi başlangıçtan önce olamaz.', { label: '📅 Tarihleri düzelt', name: 'focus-dates' });
            } else {
                const d = daysBetween(today, ps.academicFrom);
                add('term-dates', GROUPS[1], 'ok', d > 0 ? `Dönem başlangıcına ${d} gün var (${ps.academicFrom})` : `Ders dönemi ${ps.academicFrom} – ${ps.academicTo}`,
                    `Sınav dönemi: ${ps.examPeriodStart} – ${ps.examPeriodEnd}${ps.suspendWeeklyInExamPeriod ? '' : ' · ⚠️ "sınav döneminde rutin dersleri dolu sayma" kapalı'}`);
                if (!ps.suspendWeeklyInExamPeriod) {
                    add('suspend-weekly', GROUPS[1], 'warn', 'Sınav döneminde rutin dersler hâlâ dolu sayılıyor',
                        'Final haftalarında dersler yapılmıyorsa odaları boş göstermek için bu seçeneği açın.', { label: 'Aç', name: 'enable-suspend' });
                }
            }
        }
        const holidays = Array.isArray(db.resmiTatiller) ? db.resmiTatiller : [];
        if (isIso(ps.academicFrom) && isIso(ps.academicTo)) {
            const inTerm = holidays.filter(t => t && t.tarih >= ps.academicFrom && t.tarih <= ps.academicTo);
            add('holidays', GROUPS[1], inTerm.length ? 'ok' : 'info',
                inTerm.length ? `Dönemde ${inTerm.length} resmî tatil girilmiş` : 'Dönem için girilmiş resmî tatil yok',
                'Sabit ulusal tatiller sistemde hazır; dini bayram tarihlerini her dönem yönetici girer (hafta sonu katsayısı ve özel gün kotası bunlara göre işler).');
        }

        // ---------------------------------------------------------------- Derslik ve ders programı
        const rooms = Array.isArray(db.classrooms) ? db.classrooms : [];
        const activeRooms = rooms.filter(r => r && r.active !== false);
        const noCap = activeRooms.filter(r => !(Number(r.capacity) > 0) && !(Number(r.examCapacity) > 0));
        if (activeRooms.length === 0) {
            add('rooms', GROUPS[2], 'warn', 'Derslik havuzu henüz oluşturulmamış', 'Derslik Planlama ekranı ilk açılışta varsayılan dersliklerle başlar.', { label: '🏫 Derslik havuzu', name: 'go-planner', arg: 'rooms' });
        } else if (noCap.length) {
            add('rooms', GROUPS[2], 'bad', `${noCap.length} aktif dersliğin kapasitesi girilmemiş`, `Önerilere katılmaz: ${noCap.slice(0, 5).map(r => r.name).join(', ')}${noCap.length > 5 ? '…' : ''}`, { label: '⚡ Toplu kapasite gir', name: 'go-planner', arg: 'rooms' });
        } else {
            add('rooms', GROUPS[2], 'ok', `${activeRooms.length} aktif dersliğin hepsinin kapasitesi girilmiş`);
        }

        const weekly = Array.isArray(db.weeklyRoomBlocks) ? db.weeklyRoomBlocks : [];
        const unlimited = weekly.filter(w => w && !w.validFrom && !w.validTo);
        if (weekly.length === 0) {
            add('weekly', GROUPS[2], 'warn', 'Haftalık ders programı hiç yüklenmemiş', 'Ders programı olmadan boş saat önerileri derslerle çakışabilir.', { label: '📥 Ders programı yükle', name: 'go-planner', arg: 'blocks' });
        } else {
            if (isIso(ps.academicFrom) && isIso(ps.academicTo)) {
                const covers = weekly.some(w => w && (!w.validFrom || w.validFrom <= ps.academicTo) && (!w.validTo || w.validTo >= ps.academicFrom));
                add('weekly-term', GROUPS[2], covers ? 'ok' : 'bad',
                    covers ? 'Bu dönemi kapsayan haftalık ders programı var' : 'Haftalık ders programı yalnızca eski dönemi kapsıyor',
                    covers ? '' : 'Yeni dönemin PDF/Excel ders programını yükleyin veya eski dönemi "Önceki Dönemden Kopyala" ile yeni tarihlere kopyalayın.',
                    covers ? null : { label: '📋 Ders programına git', name: 'go-planner', arg: 'blocks' });
            }
            if (unlimited.length) {
                const canFix = isIso(ps.academicFrom) && isIso(ps.academicTo);
                add('unlimited', GROUPS[2], 'warn', `${unlimited.length} haftalık blok süresiz (geçerlilik tarihi yok)`,
                    'Süresiz bloklar final haftalarında da odaları dolu gösterir.',
                    canFix ? { label: 'Ders dönemi tarihini ata', name: 'apply-validity' } : { label: '📅 Önce tarihleri gir', name: 'focus-dates' });
            }
        }

        const DP = ctx.DP;
        if (DP && typeof DP.getUnmatchedRoomTokens === 'function') {
            try {
                const un = DP.getUnmatchedRoomTokens(db);
                if (un.length) add('unmatched', GROUPS[2], 'warn', `${un.length} konum adı derslik havuzuyla eşleşmiyor`,
                    `${un.slice(0, 5).map(u => u.token).join(', ')}${un.length > 5 ? '…' : ''} — bu odalar boş görünür, çift rezervasyon riski.`, { label: '➕ Havuza ekle', name: 'discover-rooms' });
                else add('unmatched', GROUPS[2], 'ok', 'Tüm konum adları derslik havuzuyla eşleşiyor');
            } catch (e) { /* motor yoksa atla */ }
        }
        if (DP && typeof DP.getWeekOccupancy === 'function' && activeRooms.length) {
            try {
                const startFrom = isIso(ps.academicFrom) && ps.academicFrom > today ? ps.academicFrom : today;
                let overlaps = 0;
                for (let i = 0; i < 4; i++) {
                    const d = new Date(startFrom + 'T12:00:00'); d.setDate(d.getDate() + 7 * i);
                    overlaps += DP.getWeekOccupancy(db, todayISO(d)).overlapTotal || 0;
                }
                add('overlaps', GROUPS[2], overlaps ? 'warn' : 'ok',
                    overlaps ? `İlk 4 haftada ${overlaps} derslik çakışması var` : 'İlk 4 haftada derslik çakışması yok',
                    overlaps ? 'Aynı odada üst üste binen ders/sınav blokları. Haftalık Plan\'da kırmızı çerçeveli görünür.' : '',
                    overlaps ? { label: '🗓️ Haftalık planı aç', name: 'go-planner', arg: 'weekly' } : null);
            } catch (e) { /* atla */ }
        }

        // ---------------------------------------------------------------- Personel ve kısıtlar
        const staff = Array.isArray(db.staff) ? db.staff : [];
        const noMail = staff.filter(s => s && !s.email);
        add('staff-mail', GROUPS[3], noMail.length ? 'warn' : 'ok',
            noMail.length ? `${noMail.length} personelin e-posta adresi yok` : `${staff.length} personelin e-posta adresi tanımlı`,
            noMail.length ? `Bildirim ve hatırlatma alamazlar: ${noMail.slice(0, 4).map(s => s.name).join(', ')}${noMail.length > 4 ? '…' : ''}` : '',
            noMail.length ? { label: '👥 Personele git', name: 'go-nav', arg: 'staff' } : null);

        if (typeof ctx.oldTermWeekly === 'function') {
            let people = 0, total = 0;
            staff.forEach(s => { const n = (ctx.oldTermWeekly(s.name) || []).length; if (n) { people++; total += n; } });
            add('old-weekly', GROUPS[3], people ? 'warn' : 'ok',
                people ? `${people} kişide eski dönemden kalan ${total} haftalık kısıt var` : 'Eski dönemden kalan haftalık kısıt yok',
                people ? 'Silinmez ve atamada uygulanmaya devam eder; gözetmenlerin yeni ders programına göre güncellemesi gerekir. Duyuru ile hatırlatın.' : '',
                people ? { label: '⏳ Kısıtlar sayfası', name: 'go-nav', arg: 'availability' } : null);
        }
        const cons = db.constraints && typeof db.constraints === 'object' ? db.constraints : {};
        const staffNorm = new Set(staff.map(s => normName(s.name)));
        const orphan = Object.keys(cons).filter(k => (cons[k] || []).length && !staffNorm.has(normName(k)));
        if (orphan.length) add('orphan-constraints', GROUPS[3], 'info', `${orphan.length} kısıt kaydı listede olmayan kişilere ait`, orphan.slice(0, 4).join(', ') + (orphan.length > 4 ? '…' : '') + ' — ayrılan personel olabilir.');
        const withScore = staff.filter(s => (Number(s.totalScore) || 0) > (Number(s.baseScore) || 0));
        add('scores', GROUPS[3], 'info', withScore.length ? `${withScore.length} kişide önceki dönemden birikmiş puan var` : 'Birikmiş dönem puanı yok',
            'Puanların yeni döneme taşınıp taşınmayacağına dönem başında karar verin (aşağıdaki elle onay listesinde).');

        // ---------------------------------------------------------------- Sınav takvimi
        const exams = Array.isArray(db.exams) ? db.exams : [];
        const past = exams.filter(e => e && e.date && e.date < today);
        const future = exams.filter(e => e && e.date && e.date >= today && !e.isNonExam);
        const noProctor = future.filter(e => examProctorIds(e).length === 0 && !e.allowUnassigned && !e.gozetmenGerekmez);
        add('future-exams', GROUPS[4], future.length ? 'ok' : 'info', future.length ? `${future.length} ileri tarihli sınav/görev kayıtlı` : 'İleri tarihli sınav kaydı yok',
            future.length ? '' : 'Bahar sınavlarını girin veya "geçmiş dönem deseninden yeni dönem taslağı" aracını deneyin (Sınavlar sayfası).');
        if (noProctor.length) add('no-proctor', GROUPS[4], 'warn', `${noProctor.length} ileri tarihli sınavın gözetmeni atanmamış`, noProctor.slice(0, 3).map(e => e.name).join(', ') + (noProctor.length > 3 ? '…' : ''), { label: '📝 Sınavlara git', name: 'go-nav', arg: 'exams' });
        if (DP && typeof DP.getUnplacedOrConflictingExams === 'function') {
            try {
                const need = DP.getUnplacedOrConflictingExams(db);
                if (need.length) add('no-room', GROUPS[4], 'warn', `${need.length} sınavın dersliği belirsiz/çakışıyor`, 'Derslik Yerleştir sekmesinde otomatik ya da elle derslik verebilirsiniz.', { label: '🧠 AI yerleştirme', name: 'go-planner', arg: 'ai-solver' });
            } catch (e) { /* atla */ }
        }
        const drafts = future.filter(e => e.isDraft);
        if (drafts.length) add('drafts', GROUPS[4], 'info', `${drafts.length} taslak sınav yayınlanmamış`, 'Taslaklar gözetmenlere görünmeyebilir; takvim kesinleşince yayınlayın.');
        if (past.length) add('past-exams', GROUPS[4], 'info', `${past.length} geçmiş sınav kaydı duruyor`, 'Geçmiş kayıtlar adalet hesabı ve geçmiş dönem deseni için kullanılır; silmeyin. Yedeğini aldıktan sonra karar verin.');

        // ---------------------------------------------------------------- Elle onaylananlar
        const checked = (db.termPrep && db.termPrep.checked) || {};
        MANUAL_ITEMS.forEach(m => add('manual:' + m.id, GROUPS[5], checked[m.id] ? 'ok' : 'todo', m.text, '', null));

        // ---------------------------------------------------------------- Özet
        const count = (lv) => items.filter(i => i.level === lv).length;
        const scored = items.filter(i => i.level !== 'info');
        const okCount = items.filter(i => i.level === 'ok').length;
        const summary = {
            ok: okCount, warn: count('warn'), bad: count('bad'), info: count('info'), todo: count('todo'),
            readinessPct: scored.length ? Math.round(okCount / scored.length * 100) : 100,
            ready: count('bad') === 0 && count('warn') === 0 && count('todo') === 0
        };
        return { items, summary };
    }

    function toTextReport(result, termName) {
        const icon = { ok: '[TAMAM]', warn: '[UYARI]', bad: '[EKSİK]', info: '[BİLGİ]', todo: '[YAPILACAK]' };
        const lines = [`DÖNEM HAZIRLIK RAPORU${termName ? ' — ' + termName : ''}`, `Hazırlık: %${result.summary.readinessPct} (eksik ${result.summary.bad}, uyarı ${result.summary.warn}, yapılacak ${result.summary.todo})`, ''];
        GROUPS.forEach(g => {
            const its = result.items.filter(i => i.group === g);
            if (!its.length) return;
            lines.push(g.toLocaleUpperCase('tr-TR'));
            its.forEach(i => lines.push(`  ${icon[i.level] || ''} ${i.title}${i.detail ? ' — ' + i.detail : ''}`));
            lines.push('');
        });
        return lines.join('\n');
    }

    /**
     * Lisansüstü ders tahmini: kişinin "Lisansüstü dersim var" nedenli haftalık kısıtları, yüklenen ders
     * programındaki 500+ kodlu derslerle gün ve saat olarak karşılaştırılır. Dersin haftalık süresinin
     * en az yarısını kapsayan dersler aday sayılır. Kesin bilgi değildir.
     * @returns Array<{ ad, saat, adaylar: Array<{ ders, oran }> }>
     */
    function lisansustuTahmini(db, today) {
        const t = today || todayISO();
        const dk = (s) => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
        const dersler = new Map();
        ((db && db.weeklyRoomBlocks) || []).forEach(w => {
            // Türü yazılmışsa o belirler; yazılmamışsa ders kodu (500 ve üstü)
            if (!w || (w.tur && w.tur !== 'Lisansüstü dersi') || (w.validTo && w.validTo < t)) return;
            const m = String(w.title || '').match(/([A-ZÇĞİÖŞÜ]{2,5})\s*-?\s*([5-9]\d{2})(?!\d)/);
            if (!m && !w.tur) return;
            const b = dk(w.startTime), e = dk(w.endTime);
            if (!(e > b)) return;
            const kod = m ? `${m[1]} ${m[2]}` : String(w.title || 'Lisansüstü dersi');
            const d = dersler.get(kod) || { ad: String(w.title).replace(/\s*\(\d\. sınıf\)$/, ''), saatler: new Map() };
            d.saatler.set(`${Number(w.dayOfWeek) % 7}|${b}|${e}`, { gun: Number(w.dayOfWeek) % 7, b, e });
            dersler.set(kod, d);
        });
        return Object.keys((db && db.constraints) || {}).sort((a, b) => a.localeCompare(b, 'tr')).map(ad => {
            const kisit = (db.constraints[ad] || []).filter(c => c && c.neden === 'lisansustu' && c.day !== undefined && c.day !== '')
                .map(c => ({ gun: Number(c.day) % 7, b: c.allDay ? 0 : (dk(c.start) || 0), e: c.allDay ? 1440 : (dk(c.end) || 1440) }));
            if (!kisit.length) return null;
            const adaylar = [...dersler.values()].map(d => {
                let toplam = 0, kapsanan = 0;
                d.saatler.forEach(s => {
                    toplam += s.e - s.b;
                    kapsanan += Math.min(s.e - s.b, kisit.filter(c => c.gun === s.gun).reduce((x, c) => x + Math.max(0, Math.min(c.e, s.e) - Math.max(c.b, s.b)), 0));
                });
                return { ders: d.ad, oran: Math.round(kapsanan / toplam * 100) };
            }).filter(a => a.oran >= 50).sort((a, b) => b.oran - a.oran || a.ders.localeCompare(b.ders, 'tr'));
            return { ad, saat: Math.round(kisit.reduce((x, c) => x + (c.e - c.b), 0) / 6) / 10, adaylar };
        }).filter(Boolean);
    }

    // ------------------------------------------------------------------ Tarayıcı UI
    function ui() {
        if (typeof document === 'undefined') return;
        const getDB = () => (typeof DB !== 'undefined' ? DB : root.DB);
        const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        let lastResult = null;

        function buildCtx(db) {
            let snapshotCount;
            try {
                const raw = localStorage.getItem('gozetmenlik_snapshot_vault_v1');
                snapshotCount = raw ? (JSON.parse(raw) || []).length : 0;
            } catch (e) { snapshotCount = undefined; }
            return {
                today: todayISO(),
                lastBackupDate: (function () { try { return localStorage.getItem('last_auto_backup_date'); } catch (e) { return null; } })(),
                lastManualBackupDate: (function () { try { return localStorage.getItem('last_manual_backup_date'); } catch (e) { return null; } })(),
                snapshotCount,
                DP: root.DerslikPlanlamaEngine,
                oldTermWeekly: typeof root.eskiDonemHaftalik === 'function' ? (n) => root.eskiDonemHaftalik(n) : null
            };
        }

        function deptSummaryHtml(db) {
            const map = new Map();
            (db.weeklyRoomBlocks || []).forEach(w => {
                const k = (w.department || '').trim() || '(bölüm belirtilmemiş)';
                const e = map.get(k) || { n: 0, terms: new Set() };
                e.n++; if (w.term) e.terms.add(w.term); map.set(k, e);
            });
            if (!map.size) return '<p class="cp-sub-text">Henüz ders programı yok.</p>';
            return `<div class="table-container"><table><thead><tr><th>Bölüm</th><th>Ders bloğu</th><th>Dönem</th><th></th></tr></thead><tbody>${[...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr')).map(([k, e]) => `<tr><td>${esc(k)}</td><td>${e.n}</td><td>${esc([...e.terms].join(', ') || '—')}</td><td><button type="button" class="btn-secondary" onclick="DonemHazirlik.deleteDept(decodeURIComponent('${encodeURIComponent(k)}'))">🗑️ Sil</button></td></tr>`).join('')}</tbody></table></div>`;
        }
        function tahminHtml(db) {
            const l = lisansustuTahmini(db);
            if (!l.length) return '<p class="cp-sub-text">Henüz "Lisansüstü dersim var" nedenli haftalık kısıt yok.</p>';
            return `<div class="table-container"><table><thead><tr><th>Kişi</th><th>Haftalık saat</th><th>Tahmini ders(ler)</th></tr></thead><tbody>${l.map(x => `<tr><td>${esc(x.ad)}</td><td>${String(x.saat).replace('.', ',')}</td><td>${x.adaylar.map(a => `${esc(a.ders)} <span class="cp-sub-text">(%${a.oran} uyum)</span>`).join('<br>') || '<span class="cp-sub-text">Programda eşleşen ders yok</span>'}</td></tr>`).join('')}</tbody></table></div>`;
        }

        function render() {
            const sec = document.getElementById('section-term-prep');
            const db = getDB();
            if (!sec || !db) return;
            if (!db.termPrep || typeof db.termPrep !== 'object') db.termPrep = { termName: '', checked: {} };
            if (!db.termPrep.checked) db.termPrep.checked = {};
            if (root.DerslikPlanlamaEngine && root.DerslikPlanlamaEngine.ensureClassroomPlannerData) root.DerslikPlanlamaEngine.ensureClassroomPlannerData(db);
            const ps = db.classroomPlannerSettings || {};
            const res = lastResult = runChecks(db, buildCtx(db));
            const s = res.summary;
            const icon = { ok: '✅', warn: '⚠️', bad: '❌', info: 'ℹ️', todo: '⬜' };
            const color = { ok: '#16a34a', warn: '#d97706', bad: '#dc2626', info: '#64748b', todo: '#6366f1' };

            const groupsHtml = GROUPS.map(g => {
                const its = res.items.filter(i => i.group === g);
                if (!its.length) return '';
                return `<div class="cp-card" style="margin-top:1rem;">
                    <h3>${esc(g)}</h3>
                    ${its.map(i => {
                        if (i.id.startsWith('manual:')) {
                            const mid = i.id.slice(7);
                            return `<label class="tp-madde" data-seviye="${esc(i.level)}" style="display:flex; gap:8px; align-items:flex-start; padding:6px 0; cursor:pointer;"><input type="checkbox" ${i.level === 'ok' ? 'checked' : ''} onchange="DonemHazirlik.toggleManual('${esc(mid)}', this.checked)"><span>${esc(i.title)}</span></label>`;
                        }
                        return `<div class="tp-madde" data-seviye="${esc(i.level)}" style="display:flex; gap:10px; align-items:flex-start; padding:8px 0; border-top:1px solid rgba(100,116,139,0.18);">
                            <span style="font-size:1.1rem;">${icon[i.level]}</span>
                            <div style="flex:1;"><strong style="color:${color[i.level]};">${esc(i.title)}</strong>${i.detail ? `<div class="cp-sub-text">${esc(i.detail)}</div>` : ''}</div>
                            ${i.action ? `<button type="button" class="btn-secondary" style="white-space:nowrap;" onclick="DonemHazirlik.action('${esc(i.action.name)}', '${esc(i.action.arg || '')}')">${esc(i.action.label)}</button>` : ''}
                        </div>`;
                    }).join('')}
                </div>`;
            }).join('');

            sec.innerHTML = `
                <div class="section-header" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px;">
                    <div>
                        <h2>🎓 Dönem Hazırlık</h2>
                        <p class="cp-header-desc">Yeni dönem başlamadan önce sistemin hazır olup olmadığını denetler; her maddeden ilgili ekrana tek tıkla gidebilirsiniz.</p>
                    </div>
                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" class="btn-secondary" onclick="DonemHazirlik.render()">🔄 Yeniden denetle</button>
                        <button type="button" class="btn-secondary" onclick="DonemHazirlik.downloadReport()">📄 Raporu indir</button>
                    </div>
                </div>
                <div class="cp-card" style="margin-top:1rem;">
                    <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
                        <div style="flex:1; min-width:220px;">
                            <div style="display:flex; justify-content:space-between;"><strong>Hazırlık düzeyi</strong><strong>%${s.readinessPct}</strong></div>
                            <div style="height:12px; background:rgba(100,116,139,0.2); border-radius:6px; overflow:hidden; margin-top:4px;"><div style="height:100%; width:${s.readinessPct}%; background:${s.bad ? '#dc2626' : (s.warn || s.todo ? '#d97706' : '#16a34a')};"></div></div>
                            <div class="cp-sub-text tp-ozet" style="margin-top:4px;">${[['bad', '❌', s.bad, 'eksik'], ['warn', '⚠️', s.warn, 'uyarı'], ['todo', '⬜', s.todo, 'yapılacak'], ['ok', '✅', s.ok, 'tamam']]
                                .map(([lv, ic, n, ad]) => n ? `<button type="button" class="tp-ozet-btn" onclick="DonemHazirlik.ilkeGit('${lv}')" title="İlk ${ad} maddeye git">${ic} ${n} ${ad}</button>` : `<span>${ic} 0 ${ad}</span>`).join(' · ')}${s.ready ? ' — <b>sistem dönem başlangıcına hazır 🎉</b>' : ''}</div>
                        </div>
                    </div>
                </div>
                <div class="cp-card" id="tp-dates-card" style="margin-top:1rem;">
                    <h3>📅 Dönem Tarihleri</h3>
                    <p class="cp-sub-text">Ders ve sınav dönemi tarihleri derslik planlamada rutin derslerin ne zaman geçerli olduğunu belirler.</p>
                    <label class="cp-sub-text tp-etiket" style="display:block; margin-top:0.5rem;">Dönem adı <input type="text" class="cp-input" id="tp-term-name" value="${esc(db.termPrep.termName || '')}" placeholder="ör. 2026-2027 Bahar" onchange="DonemHazirlik.setTermName(this.value)"></label>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:0.5rem; padding:8px; border-radius:8px; background:rgba(99,102,241,0.08);">
                        <span class="cp-sub-text">📘 ${esc(AKADEMIK_TAKVIM.kaynak)}'dan doldur:</span>
                        <select class="cp-input" id="tp-term-pick" style="width:auto;" onchange="DonemHazirlik.applyTerm()" title="Seçince tarihler takvimden doldurulur">
                            ${AKADEMIK_TAKVIM.terms.map(t => `<option value="${esc(t.id)}" ${t.id === suggestTerm().id ? 'selected' : ''}>${esc(t.ad)} (${t.academicFrom} → ${t.examPeriodEnd})</option>`).join('')}
                        </select>
                        <button type="button" class="btn-secondary" onclick="DonemHazirlik.applyTerm()" title="Seçili dönemin tarihlerini yeniden doldur">↻ Yeniden doldur</button>
                        <span class="cp-sub-text">Dönem tarihlerini, sınav döneminde ders gizlemeyi ve dini bayram tatillerini ayarlar.</span>
                    </div>
                    <div class="cp-form-row" style="margin-top:0.5rem;">
                        <label class="cp-sub-text">Ders dönemi başı <input type="date" class="cp-input" id="tp-ac-from" value="${esc(ps.academicFrom || '')}"></label>
                        <label class="cp-sub-text">Ders dönemi sonu <input type="date" class="cp-input" id="tp-ac-to" value="${esc(ps.academicTo || '')}"></label>
                        <label class="cp-sub-text">Sınav dönemi başı <input type="date" class="cp-input" id="tp-ep-from" value="${esc(ps.examPeriodStart || '')}"></label>
                        <label class="cp-sub-text">Sınav dönemi sonu <input type="date" class="cp-input" id="tp-ep-to" value="${esc(ps.examPeriodEnd || '')}"></label>
                    </div>
                    <label class="tp-etiket" style="display:block; margin-top:0.5rem;"><input type="checkbox" id="tp-suspend" ${ps.suspendWeeklyInExamPeriod ? 'checked' : ''}> Sınav döneminde rutin dersleri dolu sayma</label>
                    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:0.5rem; flex-wrap:wrap;">
                        <button type="button" class="btn-primary" onclick="DonemHazirlik.saveDates(false)">Kaydet</button>
                        <button type="button" class="btn-secondary" onclick="DonemHazirlik.saveDates(true)" title="Başlangıç/bitiş tarihi girilmemiş haftalık dersler, ders dönemi bitince dersliği boşaltsın diye bu tarihleri alır">Kaydet ve tarihsiz derslere uygula</button>
                    </div>
                    <p class="cp-sub-text" style="text-align:right; margin-top:4px;">"Tarihsiz derslere uygula": tarih aralığı girilmemiş haftalık derslere ders dönemi tarihlerini atar; dönem bitince bu dersler dersliği dolu göstermez.</p>
                </div>
                <div class="cp-card" id="tp-programs-card" style="margin-top:1rem;">
                    <h3>📚 Bölüm Ders Programları</h3>
                    <p class="cp-sub-text">Bölümlerin haftalık ders programlarını PDF'ten okutabilir ya da elle girebilirsiniz. Kayıtlar derslik planlamadaki haftalık plana işlenir; dersler yalnızca dönem tarihleri arasında dersliği dolu sayar.</p>
                    ${deptSummaryHtml(db)}
                    <div id="tp-pdf-okuyucu" style="margin-top:0.75rem;"></div>
                    <details style="margin-top:0.75rem;">
                        <summary style="cursor:pointer;"><strong>✍️ Elle ders ekle</strong></summary>
                        <datalist id="tp-room-list">${(db.classrooms || []).filter(c => c && c.active !== false).map(c => `<option value="${esc(c.name)}"></option>`).join('')}</datalist>
                        <div class="cp-form-row" style="margin-top:0.5rem;">
                            <label class="cp-sub-text">Bölüm <input class="cp-input" id="tp-m-dept" placeholder="ör. Matematik"></label>
                            <label class="cp-sub-text">Ders (kod — ad) <input class="cp-input" id="tp-m-title" placeholder="ör. MATH 101 — Analiz I"></label>
                            <label class="cp-sub-text">Derslik <input class="cp-input" id="tp-m-room" list="tp-room-list" placeholder="ör. Z02"></label>
                            <label class="cp-sub-text">Gün <select class="cp-input" id="tp-m-day">${['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'].map((d, i) => `<option value="${i + 1}">${d}</option>`).join('')}</select></label>
                            <label class="cp-sub-text">Başlangıç <input type="time" class="cp-input" id="tp-m-start" value="09:30"></label>
                            <label class="cp-sub-text">Bitiş <input type="time" class="cp-input" id="tp-m-end" value="12:20"></label>
                        </div>
                        <div style="display:flex; justify-content:flex-end; margin-top:0.5rem;"><button type="button" class="btn-primary" onclick="DonemHazirlik.addManualCourse()">➕ Ekle</button></div>
                        <p class="cp-sub-text">Geçerlilik: yukarıdaki ders dönemi tarihleri kullanılır (girilmemişse tarihsiz kalır).</p>
                    </details>
                </div>
                <div class="cp-card" style="margin-top:1rem;">
                    <h3>🎒 Lisansüstü Ders Tahmini</h3>
                    <p class="cp-sub-text">Kısıt saatleri, yüklediğiniz ders programındaki 500 ve üzeri kodlu derslerle karşılaştırılır. Tahmindir, kesin kayıt değildir.</p>
                    ${tahminHtml(db)}
                </div>
                ${groupsHtml}`;
            if (root.DersProgramiOkuyucu && typeof root.DersProgramiOkuyucu.panelCiz === 'function') root.DersProgramiOkuyucu.panelCiz('tp-pdf-okuyucu');
        }

        function toast(msg, type) { if (typeof root.showToast === 'function') root.showToast(msg, type || 'info'); }
        function save() { if (typeof root.saveToLocalStorage === 'function') root.saveToLocalStorage(); }

        const api = {
            render,
            ilkeGit(seviye) {
                const el = document.querySelector(`#section-term-prep .tp-madde[data-seviye="${seviye}"]`);
                if (!el) return;
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                el.classList.add('tp-vurgu');
                setTimeout(() => el.classList.remove('tp-vurgu'), 1800);
            },
            setTermName(v) { const db = getDB(); db.termPrep = db.termPrep || { checked: {} }; db.termPrep.termName = String(v || '').trim(); save(); },
            toggleManual(id, on) {
                const db = getDB(); db.termPrep = db.termPrep || { checked: {} }; db.termPrep.checked = db.termPrep.checked || {};
                if (on) db.termPrep.checked[id] = true; else delete db.termPrep.checked[id];
                save(); render();
            },
            addManualCourse() {
                const db = getDB();
                const g = (id) => (document.getElementById(id) || {}).value || '';
                const room = g('tp-m-room').trim(), start = g('tp-m-start'), end = g('tp-m-end');
                if (!room || !start || !end || end <= start) { toast('Derslik ve geçerli bir saat aralığı girin.', 'error'); return; }
                if (!Array.isArray(db.weeklyRoomBlocks)) db.weeklyRoomBlocks = [];
                const ps = db.classroomPlannerSettings || {};
                db.weeklyRoomBlocks.push({
                    id: `wk_man_${Date.now()}`, dayOfWeek: parseInt(g('tp-m-day'), 10) || 1, startTime: start, endTime: end,
                    roomName: room, title: g('tp-m-title').trim() || 'Rutin Ders', department: g('tp-m-dept').trim(),
                    validFrom: ps.academicFrom || undefined, validTo: ps.academicTo || undefined
                });
                root._hasLocalEdits = true;
                save();
                toast('✅ Ders eklendi.', 'success');
                render();
            },
            deleteDept(name) {
                const db = getDB();
                const key = (b) => (b.department || '').trim() || '(bölüm belirtilmemiş)';
                const n = (db.weeklyRoomBlocks || []).filter(b => key(b) === name).length;
                if (!n || (typeof confirm === 'function' && !confirm(`"${name}" bölümünün ${n} ders bloğu silinecek. Devam?`))) return;
                db.weeklyRoomBlocks = db.weeklyRoomBlocks.filter(b => key(b) !== name);
                root._hasLocalEdits = true;
                save();
                if (typeof root.logAction === 'function') root.logAction('admin', 'Dönem Hazırlık', `${name}: ${n} haftalık ders bloğu silindi.`);
                toast(`${n} ders bloğu silindi.`, 'success');
                render();
            },
            applyTerm() {
                const db = getDB();
                const id = document.getElementById('tp-term-pick')?.value;
                const ps = db.classroomPlannerSettings || {};
                const term = AKADEMIK_TAKVIM.terms.find(t => t.id === id);
                if (!term) return;
                const differs = ps.academicFrom && (ps.academicFrom !== term.academicFrom || ps.academicTo !== term.academicTo);
                if (differs && typeof confirm === 'function' && !confirm(`Mevcut dönem tarihleri (${ps.academicFrom} – ${ps.academicTo}) ${term.ad} takvimiyle değiştirilecek. Devam?`)) return;
                const res = applyAcademicTerm(db, id);
                if (res.error) { toast(res.error, 'error'); return; }
                save();
                if (typeof root.logAction === 'function') root.logAction('admin', 'Dönem Hazırlık', `${term.ad} akademik takvimi uygulandı (${res.holidaysAdded} resmî tatil eklendi).`);
                toast(`✅ ${term.ad} takvimi uygulandı${res.holidaysAdded ? ` · ${res.holidaysAdded} bayram tatili eklendi` : ''}. Tarihsiz haftalık ders varsa "Kaydet ve tarihsiz derslere uygula"yı kullanın.`, 'success');
                render();
            },
            saveDates(applyToWeekly) {
                const db = getDB();
                const DP = root.DerslikPlanlamaEngine;
                if (DP) DP.ensureClassroomPlannerData(db);
                const g = (id) => document.getElementById(id)?.value || '';
                const s = db.classroomPlannerSettings;
                const next = { academicFrom: g('tp-ac-from'), academicTo: g('tp-ac-to'), examPeriodStart: g('tp-ep-from'), examPeriodEnd: g('tp-ep-to') };
                if ((next.academicFrom && next.academicTo && next.academicTo < next.academicFrom) ||
                    (next.examPeriodStart && next.examPeriodEnd && next.examPeriodEnd < next.examPeriodStart)) {
                    toast('Bitiş tarihi başlangıçtan önce olamaz.', 'error'); return;
                }
                Object.keys(next).forEach(k => { s[k] = next[k] || undefined; });
                s.suspendWeeklyInExamPeriod = !!document.getElementById('tp-suspend')?.checked;
                let n = 0;
                if (applyToWeekly && DP) {
                    if (!s.academicFrom || !s.academicTo) { toast('Önce ders dönemi başı ve sonunu girin.', 'error'); save(); render(); return; }
                    n = DP.setWeeklyValidityBulk(db, s.academicFrom, s.academicTo);
                }
                save();
                if (typeof root.logAction === 'function') root.logAction('admin', 'Dönem Hazırlık', `Dönem tarihleri güncellendi${n ? `, ${n} süresiz bloğa geçerlilik atandı` : ''}.`);
                toast(`✅ Dönem tarihleri kaydedildi${n ? ` · ${n} süresiz bloğa geçerlilik atandı` : ''}.`, 'success');
                render();
            },
            action(name, arg) {
                const db = getDB();
                if (name === 'backup') {
                    if (typeof root.downloadBackupFile === 'function') {
                        root.downloadBackupFile('Donem_Basi_Yedek');
                        try { localStorage.setItem('last_manual_backup_date', todayISO()); } catch (e) { /* yoksay */ }
                        toast('💾 Yedek indirildi. Dosyayı tarayıcı dışında da saklayın.', 'success');
                        render();
                    } else toast('Yedek fonksiyonu bulunamadı.', 'error');
                } else if (name === 'focus-dates') {
                    const el = document.getElementById('tp-dates-card');
                    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                } else if (name === 'apply-validity') {
                    api.saveDates(true);
                } else if (name === 'enable-suspend') {
                    db.classroomPlannerSettings.suspendWeeklyInExamPeriod = true; save(); render();
                } else if (name === 'discover-rooms') {
                    if (typeof root.discoverAndAddRoomsFromExams === 'function') { root.discoverAndAddRoomsFromExams(); render(); }
                } else if (name === 'go-planner') {
                    const btn = document.getElementById('btn-classroom-planner');
                    if (btn) btn.click();
                    const tabBtn = document.getElementById(arg === 'ai-solver' ? 'btn-cp-tab-ai' : 'btn-cp-tab-' + arg);
                    if (typeof root.switchClassroomPlannerTab === 'function') root.switchClassroomPlannerTab(arg, tabBtn);
                } else if (name === 'go-nav') {
                    const map = { staff: 'btn-staff', exams: 'btn-exams', availability: 'btn-availability' };
                    const btn = document.getElementById(map[arg]);
                    if (btn) btn.click();
                }
            },
            downloadReport() {
                const db = getDB();
                const res = lastResult || runChecks(db, buildCtx(db));
                const txt = toTextReport(res, db.termPrep && db.termPrep.termName);
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/plain;charset=utf-8' }));
                a.download = `Donem_Hazirlik_Raporu_${todayISO()}.txt`;
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
            }
        };
        return api;
    }

    const browserApi = ui() || {};
    return Object.assign({ MANUAL_ITEMS, GROUPS, AKADEMIK_TAKVIM, suggestTerm, applyAcademicTerm, lisansustuTahmini, runChecks, toTextReport }, browserApi);
});
