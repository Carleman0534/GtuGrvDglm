/**
 * "Bu görev neden bana geldi?" — atama gerekçesi
 *
 * Sistem bir görevi şöyle dağıtır: o saatte gerçekten müsait olanları ayırır (kısıt, aynı saatte
 * başka görev, Cuma namazı, görev üst sınırı), kalanlar arasından puanı en düşük olanı seçer.
 * Bu dosya her yeni atamada o anın fotoğrafını exam.atamaGerekce[gözetmenId] altına yazar:
 *   y: yöntem (otomatik / yonetici / takas / ice_aktarim)
 *   t: zaman, p: atama anındaki puan, r: puan sırası (1 = en düşük), n: gözetmen sayısı
 *   d: puanı daha düşük olan kişi sayısı, s: bu kişilerin neden seçilmediği (sayılar)
 *   sk: atanan kişinin sıralama değeri, l: atama anındaki tablo — diğer her gözetmen için
 *       [kimlik, durum, sıralama değeri, o anki puan, kısıt metni]. Puan görevin türüne göredir:
 *       sınav gözetmenliğinde sınav gözetmenliği puanı, sınav dışı görevde sınav dışı puanı (ikisi ayrıdır).
 *       (durum: u uygun, k kısıt, c aynı saatte başka görev,
 *       m Cuma namazı, l görev üst sınırı, d başka kural, b bu sınavda birlikte)
 * "Neden ben?" penceresinde bu tablo isimlerle gösterilir: kişi gerçekten önerilen kişinin kendisi olduğunu,
 * diğerleri de neden görevi almadıklarını (kısıt saatleri dahil) görebilir (yönetici kararı, 13.11.2026).
 *
 * Yeni atamalar veri_koruma.js'deki kayıt anında, sunucudaki son kopyayla karşılaştırılarak bulunur.
 * Kaydı olmayan eski atamalar için açıklama bugünkü verilerden yaklaşık olarak hesaplanır.
 */
(function () {
    'use strict';

    const S = (v) => String(v);
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const proctorsOf = (ex) => (Array.isArray(ex.proctorIds) && ex.proctorIds.length ? ex.proctorIds : (ex.proctorId != null ? [ex.proctorId] : []))
        .filter(p => p !== null && p !== undefined && p !== '').map(S);

    const METHOD_TEXT = {
        otomatik: '🤖 Sistem otomatik atadı: o saatte uygun olanlar arasından sıralamada en önde olan gözetmen seçilir.',
        ice_aktarim: '📥 Sınav programı içe aktarılırken sistem otomatik atadı (o saatte uygun olanlar arasından sıralamada en önde olan).',
        yonetici: '👤 Yönetici bu görevi elle atadı.',
        takas: '🔄 Görev size takas ya da görev devri (Pazar Yeri) ile geçti.',
        dengeleme: '⚖️ Yöneticinin çalıştırdığı adalet dengelemesiyle görev, puanı daha yüksek bir gözetmenden size aktarıldı.'
    };

    // --- Kod içinden atama yöntemini bildirmek için (otomatik atama, takas vb.) ---
    const hints = new Map(); // examId -> { method, at }
    window.noteAtamaYontemi = function (examId, method) {
        if (examId === undefined || examId === null) return;
        hints.set(S(examId), { method, at: Date.now() });
    };
    function methodFor(examId) {
        const h = hints.get(S(examId));
        if (h && Date.now() - h.at < 10 * 60 * 1000) return h.method;
        // Toplu işlemler (programı içe aktarma vb.) tek bir genel ipucu bırakır
        const g = hints.get('*');
        if (g && Date.now() - g.at < 5 * 60 * 1000) return g.method;
        const isAdmin = sessionStorage.getItem('isAdmin') === 'true' || localStorage.getItem('isAdmin') === 'true';
        // Yönetici olmayan kullanıcılar görevleri yalnızca takas / Pazar Yeri ile değiştirebilir
        return isAdmin ? 'yonetici' : 'takas';
    }

    // --- Bir gözetmen o saatte neden seçilemezdi? (logic.js isProctorTrulyFree ile aynı kurallar) ---
    function blockReason(staff, ex) {
        const date = ex.date, time = ex.time;
        const duration = parseInt(ex.duration, 10) || 60;
        try {
            if (typeof isAvailable === 'function' && !isAvailable(staff.name, date, time, duration)) return 'kisit';
        } catch (e) {}

        const start = getSafeDate(date, time);
        const end = new Date(start.getTime() + (duration + 15) * 60000);
        const busy = DB.exams.some(o => {
            if (!o || S(o.id) === S(ex.id) || o.date !== date) return false;
            if (!proctorsOf(o).includes(S(staff.id))) return false;
            const os = getSafeDate(o.date, o.time);
            const oe = new Date(os.getTime() + ((parseInt(o.duration, 10) || 60) + 15) * 60000);
            return start < oe && end > os;
        });
        if (busy) return 'cakisma';

        if (new Date(date).getDay() === 5 && typeof timeToMins === 'function') {
            const gender = staff.gender || (typeof predictGender === 'function' ? predictGender(staff.name) : '');
            const sm = timeToMins(time), em = sm + duration;
            if (gender === 'Erkek' && sm < timeToMins('14:00') && em > timeToMins('12:30')) return 'cuma';
        }

        try {
            if (typeof isProctorTrulyFree === 'function' &&
                !isProctorTrulyFree(staff.id, date, time, duration, ex.id, !!ex.isNonExam, ex.name || '')) return 'diger';
        } catch (e) {}

        // Görev üst sınırı yalnızca etkinse sayılır: herkes sınırın üstündeyse atama sınırı esnetir (findBestProctor)
        const max = gorevUstSiniri();
        if ((staff.taskCount || 0) >= max && limitEtkinMi()) return 'limit';
        return 'uygun';
    }
    // --- Sınavı engelleyen kısıtın kısa metni (ör. "Pzt 13:30–15:20", "05.11 tüm gün") ---
    const GUNLER = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    function kisitMetni(staff, ex) {
        if (typeof getConstraintsForStaff !== 'function' || typeof timeToMins !== 'function') return '';
        const list = getConstraintsForStaff(staff.name) || [];
        const [y, m, d] = String(ex.date).split('-').map(Number);
        const gun = new Date(y, m - 1, d).getDay();
        const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const s0 = timeToMins(ex.time), e0 = s0 + (parseInt(ex.duration, 10) || 60);
        for (const c of list) {
            if (!c) continue;
            let eslesme = null;
            if (c.day !== undefined && parseInt(c.day, 10) === gun) eslesme = GUNLER[gun] + ' (her hafta)';
            else if (c.date && (String(c.date) === ex.date || String(c.date) === mmdd)) eslesme = `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
            else if (c.startDate && c.endDate && ex.date >= c.startDate && ex.date <= c.endDate) {
                const f = (iso) => iso.split('-').reverse().slice(0, 2).join('.');
                eslesme = `${f(c.startDate)}–${f(c.endDate)}`;
            }
            if (!eslesme) continue;
            const tumGun = c.allDay || (!c.start && !c.end) || (c.start === '00:00' && /^(23:59|24:00|23:30)$/.test(c.end || ''));
            if (tumGun) return `${eslesme} tüm gün`;
            const cs = timeToMins(c.start), ce = timeToMins(c.end);
            if (s0 < ce && e0 > cs) return `${eslesme} ${c.start}–${c.end}`;
        }
        return '';
    }
    const DURUM_KOD = { uygun: 'u', kisit: 'k', cakisma: 'c', cuma: 'm', limit: 'l', diger: 'd' };

    function gorevUstSiniri() { return (typeof GLOBAL_LIMITS !== 'undefined' && GLOBAL_LIMITS.MAX_TASKS) || 6; }
    function limitEtkinMi() {
        const max = gorevUstSiniri();
        return proctorPool(null).some(s => (s.taskCount || 0) < max);
    }

    // --- Karşılaştırma havuzu: yalnızca aktif gözetmenler (gözetmenlik almayan öğretim üyeleri sayılmaz) ---
    function proctorPool(me) {
        const all = (DB.staff || []).filter(Boolean);
        const pool = typeof getActiveProctorStaff === 'function' ? getActiveProctorStaff(all) : all;
        return me && !pool.some(s => S(s.id) === S(me.id)) ? pool.concat([me]) : pool;
    }
    const isNonExamTask = (ex) => (typeof shouldCountAsNonExam === 'function' ? shouldCountAsNonExam(ex) : !!ex.isNonExam);

    // --- O anın fotoğrafı ---
    // Atama kuralı (logic.js findBestProctor ile aynı):
    //   sınav görevleri  → dönem sonu beklenen puan (bugünkü puan + kalan dönemde müsaitliğe göre beklenen pay)
    //                      − az müsaitlik önceliği (logic.js nadirlikPayi)
    //   sınav dışı görev → sınav dışı puan
    function snapshot(ex, pid, method) {
        if (!window.DB || !Array.isArray(DB.staff) || !ex || !ex.date || !ex.time) return null;
        const me = DB.staff.find(s => s && S(s.id) === S(pid));
        if (!me) return null;
        const onExam = proctorsOf(ex);
        const exScore = Number(ex.score) || 0;
        const nonExam = isNonExamTask(ex);
        const field = nonExam ? 'nonExamScore' : 'totalScore';
        // Bu sınavın puanı atanan kişilerin toplamına zaten eklenmiş olabilir: atama öncesine göre karşılaştır
        const scoreBefore = (s) => round2((Number(s[field]) || 0) - (onExam.includes(S(s.id)) ? exScore : 0));
        let fut = null;
        if (!nonExam && typeof getFutureBalanceMap === 'function') { try { fut = getFutureBalanceMap(); } catch (e) { fut = null; } }
        // logic.js atamaSiraDegeri ile aynı: + kalan dönemde beklenen pay − az müsaitlik (nadirlik) önceliği
        const np = (s) => (fut && typeof nadirlikPayi === 'function' ? nadirlikPayi(s, fut, exScore) : 0);
        const extra = (s) => (fut && fut[S(s.id)] ? fut[S(s.id)].beklenen || 0 : 0) - np(s);
        const key = (s) => scoreBefore(s) + extra(s);

        const myKey = key(me);
        const others = proctorPool(me).filter(s => S(s.id) !== S(pid) && !onExam.includes(S(s.id)));
        const lower = others.filter(s => key(s) < myKey - 0.005);
        const counts = { kisit: 0, cakisma: 0, cuma: 0, limit: 0, diger: 0, uygun: 0 };
        lower.forEach(s => { counts[blockReason(s, ex)]++; });
        Object.keys(counts).forEach(k => { if (!counts[k]) delete counts[k]; });

        const snap = {
            y: method,
            t: new Date().toISOString(),
            k: nonExam ? 'sinavdisi' : (fut ? 'donem' : 'puan'),
            p: scoreBefore(me),
            r: lower.length + 1,
            n: others.length + 1,
            d: lower.length,
            s: counts
        };
        if (fut && fut[S(pid)]) {
            snap.bp = round2(fut[S(pid)].beklenen);       // kalan dönemde beklenen pay
            if (fut[S(pid)].kisitli) snap.kz = true;        // kalan dönemde az müsait
            const npMe = np(me);
            if (npMe > 0.005) snap.np = round2(npMe);       // az müsaitlik (nadirlik) önceliği
        }
        // Atama anındaki tablo: herkesin durumu ve sıralama değeri (kısıt varsa saatleriyle)
        // Satır: [kimlik, durum, sıralama değeri, o anki puan (görevin türüne göre: sınav gözetmenliği
        // ya da sınav dışı puanı, bu görev hariç), kısıt metni]
        snap.sk = round2(myKey);
        snap.l = proctorPool(me).filter(s => S(s.id) !== S(pid)).map(s => {
            if (onExam.includes(S(s.id))) return [s.id, 'b', round2(key(s)), scoreBefore(s)];
            const why = blockReason(s, ex);
            const row = [s.id, DURUM_KOD[why] || 'd', round2(key(s)), scoreBefore(s)];
            if (why === 'kisit') { const t = kisitMetni(s, ex); if (t) row.push(t); }
            return row;
        });
        return snap;
    }

    // --- Kayıt anında yeni atamaları bul ve gerekçelerini yaz (veri_koruma.js çağırır) ---
    window.recordAssignmentReasons = function (base) {
        if (!window.DB || !Array.isArray(DB.exams) || !base || !Array.isArray(base.exams)) return;
        const before = new Map();
        base.exams.forEach(e => { if (e && e.id !== undefined) before.set(S(e.id), new Set(proctorsOf(e))); });

        DB.exams.forEach(ex => {
            if (!ex || ex.id === undefined) return;
            const now = proctorsOf(ex);
            const old = before.get(S(ex.id)) || new Set();
            const fresh = now.filter(pid => !old.has(pid));

            // Görevden ayrılanların gerekçesini ve yönetici açıklamasını temizle
            ['atamaGerekce', 'atamaNotu'].forEach(field => {
                if (!ex[field] || typeof ex[field] !== 'object') return;
                Object.keys(ex[field]).forEach(pid => { if (!now.includes(pid)) delete ex[field][pid]; });
                if (!Object.keys(ex[field]).length) delete ex[field];
            });
            if (!fresh.length) return;

            const method = methodFor(ex.id);
            fresh.forEach(pid => {
                const snap = snapshot(ex, pid, method);
                if (!snap) return;
                if (!ex.atamaGerekce || typeof ex.atamaGerekce !== 'object') ex.atamaGerekce = {};
                ex.atamaGerekce[pid] = snap;
            });
            hints.delete(S(ex.id));
        });
    };

    // --- Yöneticinin görevlendirme açıklaması (exam.atamaNotu[gözetmenId] = { m: metin, t: zaman }) ---
    // Gözetmen başına tutulur: görev takasla başka birine geçerse açıklama yeni kişiye taşınmaz.
    window.setAtamaNotu = function (ex, pids, metin) {
        if (!ex || !Array.isArray(pids)) return;
        const text = String(metin || '').trim().slice(0, 600);
        pids.map(S).forEach(pid => {
            if (text) {
                if (!ex.atamaNotu || typeof ex.atamaNotu !== 'object') ex.atamaNotu = {};
                ex.atamaNotu[pid] = { m: text, t: new Date().toISOString() };
            } else if (ex.atamaNotu && ex.atamaNotu[pid]) {
                delete ex.atamaNotu[pid];
            }
        });
        if (ex.atamaNotu && !Object.keys(ex.atamaNotu).length) delete ex.atamaNotu;
    };
    // Düzenleme penceresinde gösterilecek açıklama (gözetmenlerdeki ilk açıklama)
    window.getAtamaNotuOrtak = function (ex) {
        if (!ex || !ex.atamaNotu) return '';
        const n = proctorsOf(ex).map(pid => ex.atamaNotu[pid]).find(x => x && x.m);
        return n ? n.m : '';
    };

    // --- Açıklama metni ---
    function reasonFor(ex, pid) {
        const saved = ex.atamaGerekce && ex.atamaGerekce[S(pid)];
        if (saved) return { r: saved, approx: false };
        const snap = snapshot(ex, pid, null);
        return snap ? { r: snap, approx: true } : null;
    }

    // --- O saatteki durum: diğer gözetmenler o sınav saatinde ne yapıyor? (takvimden; eski görevlerde de geçerli) ---
    function slotDurumu(ex, pid) {
        const me = DB.staff.find(s => s && S(s.id) === S(pid));
        const onExam = proctorsOf(ex);
        const others = proctorPool(me).filter(s => S(s.id) !== S(pid));
        const c = { bu_sinav: 0, kisit: 0, cakisma: 0, cuma: 0, limit: 0, diger: 0, uygun: 0 };
        const uygunlar = [];
        others.forEach(s => {
            if (onExam.includes(S(s.id))) { c.bu_sinav++; return; }
            const why = blockReason(s, ex);
            c[why]++;
            if (why === 'uygun') uygunlar.push(s);
        });
        return { toplam: others.length, c, uygunlar };
    }

    // --- Sıralama anahtarı (atama kuralı ile aynı; bugünkü verilerle) ---
    function siralamaAnahtari(ex) {
        const onExam = proctorsOf(ex);
        const nonExam = isNonExamTask(ex);
        const field = nonExam ? 'nonExamScore' : 'totalScore';
        const exScore = Number(ex.score) || 0;
        let fut = null;
        if (!nonExam && typeof getFutureBalanceMap === 'function') { try { fut = getFutureBalanceMap(); } catch (e) { fut = null; } }
        const np = (s) => (fut && typeof nadirlikPayi === 'function' ? nadirlikPayi(s, fut, exScore) : 0);
        const key = (s) => round2((Number(s[field]) || 0) - (onExam.includes(S(s.id)) ? exScore : 0) + (fut && fut[S(s.id)] ? fut[S(s.id)].beklenen || 0 : 0) - np(s));
        return { key, kural: nonExam ? 'sinavdisi' : (fut ? 'donem' : 'puan') };
    }

    /**
     * "Neden siz?": o saatte uygun olanlarla karşılaştırma.
     * Kayıtlı atamada atama anındaki sayı (r.s.uygun = uygun ve sıralamada önde olanlar) kullanılır;
     * kaydı olmayan eski atamada bugünkü verilerle hesaplanır ve böyle etiketlenir.
     */
    function nedenSizHtml(ex, pid, info, slot) {
        const r = info.r;
        const me = DB.staff.find(s => s && S(s.id) === S(pid));
        if (!me) return '';
        const n = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
        const { key, kural } = siralamaAnahtari(ex);
        const kuralAdi = { donem: 'dönem sonu beklenen puanı', puan: 'puanı', sinavdisi: 'sınav dışı puanı' }[(info.approx ? kural : (r.k || 'puan'))];
        const benim = key(me);
        const onde = slot.uygunlar.filter(s => key(s) < benim - 0.005);
        const arkada = slot.uygunlar.filter(s => key(s) >= benim - 0.005);
        const enYakin = arkada.length ? Math.min(...arkada.map(s => key(s) - benim)) : null;
        const esitler = arkada.filter(s => Math.abs(key(s) - benim) < 0.05).length;
        const yakinMetni = enYakin == null ? ''
            : esitler ? ` Uygun olanlar arasında <strong>${esitler} kişinin</strong> ${kuralAdi} sizinkiyle <strong>eşit</strong>; eşitlikte görev bu kişilerden birine verilir.`
            : ` Uygun olanlar arasında size en yakın kişinin ${kuralAdi} sizinkinden <strong>${n(enYakin)} puan</strong> yüksek.`;

        let metin;
        if (!slot.uygunlar.length) {
            metin = `O saatte sizden başka uygun gözetmen yok; görev bu yüzden size verildi.`;
        } else if (!info.approx) {
            // Atama anındaki kayıt
            const ondeO = (r.s && r.s.uygun) || 0;
            if (!ondeO) {
                metin = `Atama anında o saatte uygun olup sıralamada sizden önde olan <strong>kimse yoktu</strong>: uygun olanların hiçbirinin ${kuralAdi} sizinkinden düşük değildi. Kurala göre görev, uygun olanlar arasında sıralamada en öndeki kişiye, yani size verildi.`;
            } else {
                const neden = r.y === 'yonetici' ? 'Görevi yönetici elle atadığı için sıra uygulanmadı.'
                    : r.y === 'dengeleme' ? 'Görev, adalet dengelemesiyle puanları birbirine yaklaştırmak için size aktarıldı.'
                    : r.y === 'takas' ? 'Görev size takas ya da devirle geçtiği için sıra uygulanmadı.'
                    : 'Toplu atamada görevler sırayla dağıtıldı; bu kişilere aynı dağıtımda başka görevler verilmiş olabilir.';
                metin = `Atama anında o saatte uygun olup sıralamada sizden önde olan <strong>${ondeO} kişi</strong> vardı. ${neden}`;
            }
        } else if (!onde.length) {
            metin = `O saatte uygun <strong>${slot.uygunlar.length} kişinin hepsi</strong> sıralamada sizden sonra geliyor: hiçbirinin ${kuralAdi} sizinkinden düşük değil. Kurala göre görev, uygun olanlar arasında sıralamada en öndeki kişiye, yani size gelir.${yakinMetni}`;
        } else {
            metin = `Bugünkü puanlara göre o saatte uygun ${slot.uygunlar.length} kişiden <strong>${onde.length} kişi</strong> sıralamada sizden önde (${kuralAdi} daha düşük), ${arkada.length} kişi sizden sonra. Görev atandığı gün puanlar farklıydı; o gün bu kişiler sizden sonra gelmiş olabilir.`;
        }
        if (info.approx && slot.uygunlar.length) metin += ' <span class="atama-gerekce-etiket">(bugünkü puanlara göre)</span>';
        else if (!info.approx && slot.uygunlar.length && arkada.length) metin += yakinMetni.replace('Uygun olanlar', 'Bugün uygun olanlar');
        return `<div class="atama-gerekce-neden">➡️ <strong>Neden siz?</strong> ${metin}</div>`;
    }

    // --- Dönemdeki yeri: puan, görev sayısı, akşam/hafta sonu görevleri (aynı görev türünde) ---
    function donemYeri(ex, pid) {
        const me = DB.staff.find(s => s && S(s.id) === S(pid));
        if (!me) return null;
        const nonExam = isNonExamTask(ex);
        const field = nonExam ? 'nonExamScore' : 'totalScore';
        const tfield = nonExam ? 'nonExamTaskCount' : 'taskCount';
        const pool = proctorPool(me);
        const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
        const score = (s) => Number(s[field]) || 0;
        const myScore = score(me);
        const rankOf = (val, id) => 1 + pool.filter(s => S(s.id) !== S(id) && score(s) > val + 0.005).length;  // 1 = en yüksek puan
        const exScore = Number(ex.score) || 0;

        // Akşam / hafta sonu görevleri (katsayı ≥ 1,5), güncel dönemde
        let term = null;
        try { if (window.FinalForecastEngine && FinalForecastEngine.getAcademicTerm) term = (d) => FinalForecastEngine.getAcademicTerm(d).key; } catch (e) {}
        const curTerm = term ? term(ex.date) : null;
        const zorCount = (s) => puanSinavlari(DB).filter(e => e && proctorsOf(e).includes(S(s.id)) && isNonExamTask(e) === nonExam
            && (parseFloat(e.katsayi) || 1) >= 1.5 && (!term || term(e.date) === curTerm)).length;

        return {
            nonExam,
            puan: round2(myScore),
            ort: round2(avg(pool.map(score))),
            sira: rankOf(myScore, me.id),
            n: pool.length,
            gorev: Number(me[tfield]) || 0,
            gorevOrt: round2(avg(pool.map(s => Number(s[tfield]) || 0))),
            zor: zorCount(me),
            zorOrt: round2(avg(pool.map(zorCount))),
            olmasaydiPuan: round2(myScore - exScore),
            olmasaydiSira: rankOf(myScore - exScore, me.id)
        };
    }

    // --- 📸 Atama anındaki tablo ---
    const DURUM_METNI = {
        u: '✅ Uygundu',
        k: '🚫 Kısıtı vardı',
        c: '📋 Aynı saatte başka sınavda görevliydi',
        m: '🕌 Cuma namazı saatine denk geliyordu',
        l: '🔝 Görev üst sınırındaydı',
        d: '⛔ Başka bir kural nedeniyle uygun değildi',
        b: '👥 Bu sınavda birlikte görevli'
    };
    function tabloHtml(ex, pid, info) {
        let r = info.r, yaklasik = info.approx;
        if (!Array.isArray(r.l)) {
            // Eski atama: tablo kaydı yok → bugünkü verilerle hesapla ve öyle etiketle
            const bugun = snapshot(ex, pid, null);
            if (!bugun || !Array.isArray(bugun.l)) return '';
            r = Object.assign({}, r, { l: bugun.l, sk: bugun.sk });
            yaklasik = true;
        }
        const n = (v) => String(Math.round((Number(v) || 0) * 10) / 10).replace('.', ',');
        const ad = (id) => ((DB.staff || []).find(s => s && S(s.id) === S(id)) || {}).name || `#${id}`;
        const benimDeger = r.sk != null ? r.sk : r.p;
        const satirlar = r.l.map((row) => {
            // [kimlik, durum, sıralama değeri, puan, kısıt metni] (puan yoksa sıralama değeri gösterilir)
            const [id, kod, deger] = row;
            const puan = typeof row[3] === 'number' ? row[3] : null;
            const metin = typeof row[3] === 'string' ? row[3] : row[4];
            return { id, kod, deger, puan, metin, ben: false };
        })
            .concat([{ id: pid, kod: 'ben', deger: benimDeger, puan: r.p, ben: true }])
            // Önce artan: sistemin önerisini bulmak için. Değer eşitse görev alan kişi öne alınır
            // (eşitlikte kural ikisinden birini seçer; "öneri başkasıydı" denmesin)
            .sort((a, b) => {
                const d = a.deger - b.deger;
                if (Math.abs(d) >= 0.005) return d;
                return (b.ben ? 1 : 0) - (a.ben ? 1 : 0);
            });
        const sinavDisi = r.k === 'sinavdisi';
        const puanAdi = sinavDisi ? 'Sınav dışı görev puanı' : 'Sınav gözetmenliği puanı';
        const donemli = r.k === 'donem';
        const puanHucre = (x) => {
            if (x.puan == null) return n(x.deger);
            // Fark = kalan dönemde beklenen pay − az müsaitlik önceliği (ikisi birlikte "müsaitlik düzeltmesi")
            const fark = x.deger - x.puan;
            const ek = donemli && Math.abs(fark) >= 0.05 ? `<small class="atama-gerekce-kisit"> ${fark >= 0 ? '+' : '−'} müsaitlik düzeltmesi ${n(Math.abs(fark))} = ${n(x.deger)}</small>` : '';
            return `${n(x.puan)}${ek}`;
        };
        // Sistemin önerisi: uygun olanlar (ve atanan kişi) arasında sıralama değeri en düşük olan
        const adaylar = satirlar.filter(x => x.ben || x.kod === 'u');
        const oneri = adaylar[0];
        const zaman = yaklasik ? 'bugünkü verilerle' : 'atama anında';
        const esitSayisi = adaylar.filter(x => !x.ben && Math.abs(x.deger - benimDeger) < 0.005).length;
        const esitMetni = esitSayisi ? ` Sizinle <strong>eşit</strong> değerde ${esitSayisi} kişi daha vardı; eşitlikte görev bu kişilerden birine verilir ve sıra size geldi.` : '';
        const ust = oneri && oneri.ben
            ? `<div class="atama-gerekce-oneri-tamam">✅ ${yaklasik ? 'Bugünkü verilere göre de' : 'Atama anında'} sistemin bu görev için önerdiği kişi <strong>sizdiniz</strong>: o saatte uygun olanlar arasında ${sinavDisi ? 'sınav dışı görev puanı' : (donemli ? 'sıralama değeri (sınav gözetmenliği puanı + beklenen pay − az müsaitlik önceliği)' : 'sınav gözetmenliği puanı')} en düşük olan ${esitSayisi ? 'kişilerden biri ' : ''}sizdiniz.${esitMetni}</div>`
            : `<div class="atama-gerekce-oneri-farkli">ℹ️ ${yaklasik ? 'Bugünkü verilere göre' : 'Atama anında'} sistemin önerisi <strong>${esc(ad(oneri.id))}</strong> olurdu (${puanAdi.toLocaleLowerCase('tr')} ${puanHucre(oneri)}, sizinki ${puanHucre({ puan: r.p, deger: benimDeger })}).${r.y && METHOD_TEXT[r.y] && !yaklasik ? ' ' + METHOD_TEXT[r.y] : ''}</div>`;
        const tur = sinavDisi
            ? `<div class="atama-gerekce-note">📋 Bu bir <strong>sınav dışı görev</strong>; karşılaştırma yalnızca <strong>sınav dışı görev puanlarıyla</strong> yapılır (sınav gözetmenliği puanı sayılmaz).</div>`
            : `<div class="atama-gerekce-note">🎓 Bu bir <strong>sınav gözetmenliği</strong> görevi; karşılaştırma yalnızca <strong>sınav gözetmenliği puanlarıyla</strong> yapılır (sınav dışı görev puanı sayılmaz).</div>`;
        // Gösterim: puanı en yüksekten en düşüğe; bu sınavda birlikte görevli olanlar en altta.
        // Görev, uygun olanlar arasında en alttaki (puanı en düşük) kişiye gider.
        const gosterim = satirlar.filter(x => x.kod !== 'b').sort((a, b) => b.deger - a.deger)
            .concat(satirlar.filter(x => x.kod === 'b').sort((a, b) => b.deger - a.deger));
        let sira = 0;
        const govde = gosterim.map(x => {
            const no = x.kod === 'b' ? '–' : String(++sira);
            const durum = x.ben ? '👉 <strong>Siz — görev size verildi</strong>' : (DURUM_METNI[x.kod] || DURUM_METNI.d) + (x.metin ? ` <span class="atama-gerekce-kisit">(${esc(x.metin)})</span>` : '');
            return `<tr class="${x.ben ? 'atama-gerekce-ben' : (x.kod === 'u' ? 'atama-gerekce-uygun' : '')}"><td>${no}</td><td>${esc(x.ben ? ad(pid) : ad(x.id))}</td><td>${x.kod === 'b' && x.puan == null ? '—' : puanHucre(x)}</td><td>${durum}</td></tr>`;
        }).join('');
        const aciklama = sinavDisi
            ? `Tablo, ${zaman} sınav dışı görev puanına (bu görev hariç) göre <strong>en yüksekten en düşüğe</strong> sıralıdır.`
            : donemli
                ? `Tablo, ${zaman} sınav gözetmenliği puanına (bu görev hariç) kalan dönemde müsaitliğe göre beklenen pay eklenip, zamanının çoğu kısıtlı olanlar için bu görevde az müsaitlik önceliği düşülerek bulunan değere göre <strong>en yüksekten en düşüğe</strong> sıralıdır.`
                : `Tablo, ${zaman} sınav gözetmenliği puanına (bu görev hariç) göre <strong>en yüksekten en düşüğe</strong> sıralıdır.`;
        return `<details class="atama-gerekce-blok atama-gerekce-tablo" open>
            <summary class="atama-gerekce-baslik">📸 ${yaklasik ? 'Tablo (bugünkü verilerle — bu atamanın anlık kaydı yok)' : 'Atama anındaki tablo'}</summary>
            ${tur}
            ${ust}
            <div class="atama-gerekce-tablo-kap"><table>
                <thead><tr><th>#</th><th>Gözetmen</th><th>${puanAdi} (${yaklasik ? 'bugün' : 'atama anında'})</th><th>${esc(fmtTarih(ex.date))} ${esc(ex.time)} için durum</th></tr></thead>
                <tbody>${govde}</tbody>
            </table></div>
            <div class="atama-gerekce-note">${aciklama} Görev, o saatte <strong>uygun olanlar arasında puanı en düşük olana</strong> (tabloda en alttaki ✅ uygun kişiye) verilir; üstteki kişilerin puanı zaten daha yüksek olduğu için görev onlara gitmez.</div>
        </details>`;
    }
    const fmtTarih = (d) => (typeof formatTarih === 'function' ? formatTarih(d) : d);

    function buildHtml(ex, pid) {
        const info = reasonFor(ex, pid);
        const staff = DB.staff.find(s => S(s.id) === S(pid));
        const fmt = typeof formatTarih === 'function' ? formatTarih : (d) => d;
        const sayi = (v) => String(v).replace('.', ',');
        const BK = window.BildirimKurallari;
        const oda = BK && typeof BK.derslikler === 'function' && BK.derslikler(ex).length > 1 ? BK.gozetmenDersligi(ex, pid) : null;
        const birlikte = proctorsOf(ex).filter(p => p !== S(pid))
            .map(p => (DB.staff.find(s => s && S(s.id) === p) || {}).name).filter(Boolean);

        let html = `
            <div class="atama-gerekce-exam">
                <strong>${esc(ex.name)}</strong>
                <span>📅 ${esc(fmt(ex.date))} · ⏰ ${esc(ex.time)} · 📍 ${oda ? `<b>${esc(oda)}</b> (${esc(ex.location)})` : esc(ex.location || '-')}</span>
                ${staff ? `<span>👤 ${esc(staff.name)}${birlikte.length ? ` · 👥 Birlikte: ${esc(birlikte.join(', '))}` : ''}</span>` : ''}
            </div>`;
        const not = ex.atamaNotu && ex.atamaNotu[S(pid)];
        if (not && not.m) {
            const notTarih = not.t ? new Date(not.t).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
            html += `
            <div class="atama-gerekce-not">
                <div class="atama-gerekce-not-baslik">📝 Yöneticinin açıklaması${notTarih ? ` <span>(${esc(notTarih)})</span>` : ''}</div>
                <div class="atama-gerekce-not-metin">${esc(not.m).replace(/\n/g, '<br>')}</div>
            </div>`;
        }
        if (!info) return html + '<p>Bu görev için açıklama hesaplanamadı.</p>';

        const r = info.r, s = r.s || {};
        const zaman = info.approx ? 'bugünkü puanlara göre' : 'atama anında';
        const engelli = (s.kisit || 0) + (s.cakisma || 0) + (s.cuma || 0) + (s.limit || 0) + (s.diger || 0);

        // 📌 Kısaca
        let kisaca;
        if (!r.d) kisaca = `Sıralamada <strong>1.</strong> sıradaydınız (${zaman}, ${r.n} gözetmen): sizden önde kimse yoktu.`;
        else if (!s.uygun && r.d === 1) kisaca = `Sıralamada <strong>${r.r}.</strong> sıradaydınız (${zaman}, ${r.n} gözetmen). Önünüzdeki <strong>1 kişi</strong> o saatte uygun değildi.`;
        else if (!s.uygun) kisaca = `Sıralamada <strong>${r.r}.</strong> sıradaydınız (${zaman}, ${r.n} gözetmen). Önünüzdeki <strong>${r.d}</strong> kişinin <strong>hiçbiri</strong> o saatte uygun değildi.`;
        else kisaca = `Sıralamada <strong>${r.r}.</strong> sıradaydınız (${zaman}, ${r.n} gözetmen). Önünüzdeki ${r.d} kişiden <strong>${engelli} kişi</strong> o saatte uygun değildi, <strong>${s.uygun} kişi</strong> uygundu.`;
        html += `<div class="atama-gerekce-kisaca">📌 ${kisaca}</div>`;
        if (r.y && METHOD_TEXT[r.y] && !info.approx) html += `<p class="atama-gerekce-method">${METHOD_TEXT[r.y]}</p>`;

        // ⏰ O saatteki durum (takvimden; her zaman geçerli)
        const slot = slotDurumu(ex, pid);
        const c = slot.c, parcalar = [];
        if (c.bu_sinav) parcalar.push(`<li><strong>${c.bu_sinav} kişi</strong> bu sınavda sizinle birlikte görevli</li>`);
        if (c.cakisma) parcalar.push(`<li><strong>${c.cakisma} kişi</strong> aynı saatte başka bir sınavda görevli</li>`);
        if (c.kisit) parcalar.push(`<li><strong>${c.kisit} kişi</strong> o saatte kısıtlı (ders, izin vb.)</li>`);
        if (c.cuma) parcalar.push(`<li><strong>${c.cuma} kişi</strong> Cuma namazı saatine denk geliyor</li>`);
        if (c.limit) parcalar.push(`<li><strong>${c.limit} kişi</strong> görev üst sınırında</li>`);
        if (c.diger) parcalar.push(`<li><strong>${c.diger} kişi</strong> başka bir kural nedeniyle uygun değil</li>`);
        if (c.uygun) parcalar.push(`<li><strong>${c.uygun} kişi</strong> uygun</li>`);
        html += `<div class="atama-gerekce-blok"><div class="atama-gerekce-baslik">⏰ ${esc(fmt(ex.date))} ${esc(ex.time)} için diğer ${slot.toplam} gözetmen</div>
            <ul class="atama-gerekce-list">${parcalar.join('') || '<li>—</li>'}</ul>
            ${nedenSizHtml(ex, pid, info, slot)}</div>`;

        // 📸 Atama anındaki tablo: kim uygundu, kim neden alamadı, sistem kimi öneriyordu
        html += tabloHtml(ex, pid, info);

        // ⚖️ Sıralama: önünüzdekiler neden seçilmedi
        const puanAdi = r.k === 'sinavdisi' ? 'Bu görev hariç sınav dışı görev puanınız' : 'Bu görev hariç sınav gözetmenliği puanınız';
        let sira = `<div class="atama-gerekce-blok"><div class="atama-gerekce-baslik">⚖️ Sıralama (${zaman})</div>
            <div>${puanAdi}: <strong>${sayi(r.p)}</strong>${r.bp != null ? ` + kalan dönemde beklenen pay <strong>${sayi(Math.round(r.bp))}</strong>` : ''}${r.np ? ` − az müsaitlik önceliği <strong>${sayi(Math.round(r.np))}</strong>` : ''} → <strong>${r.r}.</strong> sıra / ${r.n}</div>`;
        if (r.d) {
            const rows = [];
            if (s.kisit) rows.push(`<li><strong>${s.kisit}</strong> kişinin o saatte kısıtı vardı (ders, izin vb.)</li>`);
            if (s.cakisma) rows.push(`<li><strong>${s.cakisma}</strong> kişinin aynı saatte başka sınav görevi vardı</li>`);
            if (s.cuma) rows.push(`<li><strong>${s.cuma}</strong> kişi Cuma namazı saatine (12:30–14:00) denk geldiği için atanamazdı</li>`);
            if (s.diger) rows.push(`<li><strong>${s.diger}</strong> kişi başka bir kural nedeniyle uygun değildi</li>`);
            if (s.limit) rows.push(`<li><strong>${s.limit}</strong> kişi görev üst sınırına ulaşmıştı</li>`);
            if (s.uygun) rows.push(`<li><strong>${s.uygun}</strong> kişi o saatte uygundu</li>`);
            sira += `<div>Önünüzdeki <strong>${r.d}</strong> kişi:</div><ul class="atama-gerekce-list">${rows.join('')}</ul>`;
            if (s.uygun) {
                let neden;
                if (info.approx) neden = 'Bu kişilerin puanı atamadan sonra değişti; atama günü sizden yüksek olabilirler.';
                else if (r.y === 'yonetici') neden = 'Görevi yönetici elle atadığı için sıra uygulanmadı.';
                else if (r.y === 'dengeleme') neden = 'Adalet dengelemesi puanları birbirine yaklaştırmak için görevleri yeniden dağıtır.';
                else if (r.y === 'takas') neden = 'Görev size takas ya da devirle geçtiği için sıra uygulanmadı.';
                else neden = 'Toplu atamada görevler sırayla dağıtılır; bu kişilere aynı dağıtımda başka görevler verilmiş olabilir.';
                sira += `<div class="atama-gerekce-note">${neden}</div>`;
            }
        }
        if (r.kz) sira += `<div class="atama-gerekce-note">📅 Kısıtlarınız nedeniyle dönemin kalanında daha az sınava girebileceğiniz öngörüldü; müsait olduğunuz sınavlarda önceliğiniz yükseldi.</div>`;
        if (r.np) sira += `<div class="atama-gerekce-note">📅 Zamanınızın büyük kısmı kısıtlı olduğu için uygun olduğunuz bu görevde <strong>${sayi(Math.round(r.np))}</strong> puan öncelik aldınız (görevin puanı × kısıtlı olduğunuz zaman oranı): ileride size uygun görev çıkma olasılığı daha düşük.</div>`;
        sira += '</div>';
        html += sira;

        // 📊 Dönemdeki yeriniz
        const y = donemYeri(ex, pid);
        if (y) {
            const fark = round2(y.puan - y.ort);
            html += `<div class="atama-gerekce-blok"><div class="atama-gerekce-baslik">📊 Genel durumunuz${y.nonExam ? ' (sınav dışı görevler)' : ''}</div>
                <ul class="atama-gerekce-list">
                    <li>${y.nonExam ? 'Sınav dışı görev puanınız' : 'Sınav gözetmenliği puanınız'} <strong>${sayi(y.puan)}</strong> · gözetmen ortalaması ${sayi(y.ort)} (<strong>${fark >= 0 ? '+' : ''}${sayi(fark)}</strong>) · en yüksek puandan ${y.sira}. / ${y.n}</li>
                    <li>Toplam görev sayınız <strong>${y.gorev}</strong> · ortalama ${sayi(y.gorevOrt)}</li>
                    <li>Bu dönem akşam / hafta sonu göreviniz <strong>${y.zor}</strong> · ortalama ${sayi(y.zorOrt)}</li>
                    <li>Bu görev olmasaydı: puanınız ${sayi(y.olmasaydiPuan)}, sıranız ${y.olmasaydiSira}. / ${y.n}</li>
                </ul></div>`;
        }

        // 💡 Ne yapabilirsiniz: bugün o saatte uygun ve sıralamada önünüzde olan kişi varsa görevi devretmek dengeyi iyileştirir
        const bugun = info.approx ? r : snapshot(ex, pid, null);
        const ileride = getSafeDate(ex.date, ex.time).getTime() > Date.now();
        if (ileride && bugun && bugun.s && bugun.s.uygun) {
            html += `<div class="atama-gerekce-oneri">💡 Bugün o saatte uygun ve sıralamada sizden önde <strong>${bugun.s.uygun}</strong> kişi var. Görevi Pazar Yeri'ne bırakırsanız onlardan birine geçmesi dengeyi iyileştirir.
                ${typeof window.initiateOpenSwap === 'function' ? `<div><button type="button" class="atama-gerekce-aksiyon" onclick="closeAtamaGerekcesi(); initiateOpenSwap('${esc(ex.id)}')">🛒 Pazar Yeri'ne bırak</button></div>` : ''}
            </div>`;
        }

        const kuralKisa = { donem: 'dönem sonu beklenen puan (bugünkü puan + kalan dönemde müsaitliğinize göre beklenen pay − zamanı çok kısıtlı olanlara az müsaitlik önceliği)', puan: 'toplam puan', sinavdisi: 'sınav dışı puan' }[r.k || 'puan'];
        html += `<p class="atama-gerekce-foot">Kural: o saatte uygun olanlar arasından <strong>${kuralKisa}</strong> en düşük olan görev alır.${info.approx ? ' Bu görevin atama anı kaydı yok; sıralama bugünkü verilerle hesaplandı.' : ''} Yanlışlık olduğunu düşünüyorsanız yöneticiye bildirebilirsiniz.</p>`;
        return html;
    }

    // --- Pencere ---
    window.showAtamaGerekcesi = function (examId, staffId) {
        if (!window.DB || !Array.isArray(DB.exams)) return;
        const ex = DB.exams.find(e => e && S(e.id) === S(examId));
        if (!ex) return;
        const pid = staffId !== undefined && staffId !== null && staffId !== '' ? staffId
            : (typeof getDeviceStaffId === 'function' ? getDeviceStaffId() : null);
        if (pid === null || pid === undefined) return;

        let modal = document.getElementById('modal-atama-gerekce');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'modal-atama-gerekce';
            modal.className = 'modal hidden';
            modal.innerHTML = `
                <div class="modal-content" style="max-width: 640px;">
                    <div class="modal-header">
                        <h3>ℹ️ Bu görev neden bana geldi?</h3>
                        <button class="close-modal" type="button" onclick="closeAtamaGerekcesi()">&times;</button>
                    </div>
                    <div class="modal-body atama-gerekce-body"></div>
                </div>`;
            modal.addEventListener('click', (e) => { if (e.target === modal) window.closeAtamaGerekcesi(); });
            document.body.appendChild(modal);
        }
        modal.querySelector('.atama-gerekce-body').innerHTML = buildHtml(ex, pid);
        modal.classList.remove('hidden');
    };
    window.closeAtamaGerekcesi = function () {
        const modal = document.getElementById('modal-atama-gerekce');
        if (modal) modal.classList.add('hidden');
    };

    // Test ve yönetici paneli için
    window.getAtamaGerekcesi = reasonFor;
    window.atamaGerekcesiHtml = buildHtml;
    window.atamaGerekcesiFotografi = snapshot;
})();
