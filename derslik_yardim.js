/**
 * 🏫 DERSLİK PLANLAMA YARDIMCILARI (derslik_planlama.js'den sonra yüklenir)
 *   1) "Boş Derslik Bul": gün + saat + süre + kişi sayısı ile boş derslikler
 *      "Derslik Yerleştir": sınavlara otomatik öneri ya da elle seçim; tarih ve saat hiç değişmez
 *   2) Kapasite tablosu: bütün derslikler tek ekranda, çok kullanılan önce
 *   3) Liste temizliği: aynı yerin farklı yazılışlarını birleştirme, sınav yapılmayan yerleri kapatma.
 *      Yalnızca öneri üretir; işaretlenip onaylanmadan hiçbir şey değişmez ve son temizlik geri alınabilir.
 */
(function (root, factory) {
    const motor = typeof module !== 'undefined' && module.exports ? require('./derslik_planlama.js') : root.DerslikPlanlamaEngine;
    const api = factory(root, motor);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.DerslikYardim = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (root, E) {
    'use strict';
    const K = E.compactRoomKey;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => (typeof DB !== 'undefined' ? DB : root.DB);

    // ------------------------------------------------------------------ Liste temizliği (saf fonksiyonlar)
    const BIRLESTIR = [
        ...['Z01', 'Z02', 'Z03', 'Z06', 'Z08'].map(z => ({ hedef: `Harita Mühendisliği Bölümü ${z}`, kaynak: [`A4 Harita Müh. ${z}`], bina: 'Harita Mühendisliği' })),
        { hedef: 'Merkez Amfi 1', kaynak: ['Merkez Amfiler A1'] },
        { hedef: 'Merkez Amfi 2', kaynak: ['A2'] },
        { hedef: 'Merkez Amfi 3', kaynak: ['A3'] },
        { hedef: 'Derslik 5', kaynak: ['D5'] },
        { hedef: 'Kongre Merkezi', kaynak: ['Kongre ve Kültür Merkezi'] },
        { hedef: 'Yabancı Diller Yüksekokulu', kaynak: ['Yabancı diller'] },
        { hedef: 'Uçak Mühendisliği', kaynak: ['Uçak M', 'Uçak Mühendisliği Enstitüsü'] },
        { hedef: 'İşletme Fakültesi Amfi 2', kaynak: ['Temel Bilimler Fakültesi Amfi2'], emin: false, neden: 'Aynı yer mi, emin değilim' }
    ];
    const AD_DUZELT = [
        { eski: 'Deslik 12', yeni: 'Derslik 12', neden: 'Yazım hatası' },
        { eski: 'D9', yeni: 'Derslik 9', neden: 'Kısa ad' },
        { eski: 'Z05', yeni: 'Havacılık ve Uzay Fakültesi Z05', bina: 'Havacılık ve Uzay Fakültesi', takmaYok: true, neden: 'Sınav kaydında bu bina yazıyor; Elektronik Müh. görünüyordu' }
    ];
    const SINAV_YERI_DEGIL = [
        [/^(teams|zoom|online|uzaktan)$/i, 'Çevrim içi, derslik değil'],
        [/başkanlığı$/i, 'Büro, derslik değil'],
        [/(fuaye alanı|seminer salonu)$/i, 'Etkinlik yeri'],
        [/(fakültesi|yüksekokulu|enstitüsü|mühendisliği|müh\.)$/i, 'Yalnızca bina adı, oda belli değil'],
        [/bölümü derslik$/i, 'Hangi derslik olduğu belli değil']
    ];

    /** Derslik id'si → { toplam, gelecek } sınav sayısı */
    function kullanim(db, bugun) {
        const m = {}, gun = bugun || E.todayLocalISO();
        (db.exams || []).forEach(ex => {
            if (!ex) return;
            const idler = new Set(E.parseLocationTokens(ex.location).map(t => E.matchClassroom(t, db.classrooms)).filter(Boolean).map(r => r.id));
            idler.forEach(id => {
                const k = m[id] || (m[id] = { toplam: 0, gelecek: 0 });
                k.toplam++;
                if (ex.date >= gun) k.gelecek++;
            });
        });
        return m;
    }

    /** [{ id, tur, baslik, neden, secili, ... }] — veriyi değiştirmez */
    function oneriler(db, bugun) {
        E.ensureClassroomPlannerData(db);
        const bul = (ad) => db.classrooms.find(r => r && K(r.name) === K(ad));
        const say = kullanim(db, bugun), l = [], tasinan = new Set();
        BIRLESTIR.forEach(b => {
            const h = bul(b.hedef), k = b.kaynak.map(bul).filter(r => r && r !== h);
            if (!h || !k.length) return;
            k.forEach(r => tasinan.add(r.id));
            l.push({ id: 'b:' + K(b.hedef), tur: 'birlestir', baslik: `${k.map(r => r.name).join(', ')} → ${h.name}`, neden: b.neden || 'Aynı yerin farklı yazılışı', secili: b.emin !== false, hedef: h.id, kaynak: k.map(r => r.id), bina: b.bina });
        });
        AD_DUZELT.forEach(a => {
            const r = bul(a.eski);
            if (!r) return;
            const var_ = bul(a.yeni);
            tasinan.add(r.id);
            l.push(var_
                ? { id: 'b:' + K(a.yeni), tur: 'birlestir', baslik: `${r.name} → ${var_.name}`, neden: a.neden, secili: true, hedef: var_.id, kaynak: [r.id], bina: a.bina, takmaYok: a.takmaYok }
                : { id: 'a:' + K(a.eski), tur: 'ad', baslik: `${r.name} → ${a.yeni}`, neden: a.neden, secili: true, oda: r.id, yeni: a.yeni, bina: a.bina, takmaYok: a.takmaYok });
        });
        const yeniAdlar = new Set(l.filter(o => o.tur === 'ad').map(o => K(o.yeni)));
        // İşletme Fakültesi'nin tam listesi: eksikler eklenir, var olanların binası ve kısa adları tamamlanır
        const isl = E.ISLETME_DERSLIKLERI, islVar = (o) => bul(o.name) || AD_DUZELT.map(a => K(a.yeni) === K(o.name) && bul(a.eski)).find(Boolean);
        const eksik = isl.filter(o => !islVar(o));
        if (eksik.length) l.push({ id: 'i:ekle', tur: 'ekle', baslik: eksik.map(o => o.name).join(', '), neden: 'İşletme Fakültesi: Amfi 1–4 ve Derslik 1–17', secili: true, yeniOdalar: eksik });
        const duzelt = isl.map(o => ({ o, r: islVar(o) })).filter(x => x.r && x.r.building !== x.o.building);
        if (duzelt.length) l.push({ id: 'i:bina', tur: 'bina', baslik: `${duzelt.map(x => x.o.name).join(', ')}: binası "İşletme Fakültesi" olur`, neden: 'D5 gibi kısa adları da tanınır', secili: true, odalar: duzelt.map(x => ({ id: x.r.id, takma: x.o.aliases })), bina: 'İşletme Fakültesi' });
        const islAd = new Set(isl.map(o => K(o.name)));
        E.discoverClassroomsFromExams(db).filter(o => !yeniAdlar.has(K(o.name)) && !islAd.has(K(o.name)) && !isl.some(x => x.aliases.some(a => K(a) === K(o.name)))).forEach(o => {
            l.push({ id: 'e:' + K(o.name), tur: 'ekle', baslik: o.name, neden: 'Sınavlarda yazıyor ama listede yok', secili: true, yeniOdalar: [o] });
        });
        db.classrooms.forEach(r => {
            if (!r || r.active === false || tasinan.has(r.id)) return;
            const e = SINAV_YERI_DEGIL.find(([re]) => re.test(String(r.name).trim()));
            if (!e) return;
            const g = (say[r.id] || {}).gelecek || 0;
            l.push({ id: 'p:' + r.id, tur: 'pasif', baslik: r.name, neden: e[1] + (g ? ` (önümüzde ${g} sınavda yazıyor)` : ''), secili: !g, oda: r.id });
        });
        return l;
    }

    /** Seçilen önerileri uygular; sınavların derslik eşleşmesi bozulursa hiçbir şey değiştirmez. */
    function uygula(db, secilen, bugun) {
        const ids = new Set(secilen);
        const is = oneriler(db, bugun).filter(o => ids.has(o.id));
        const eslesen = (liste) => new Set((db.exams || []).flatMap(ex => E.parseLocationTokens(ex.location)).filter(t => E.matchClassroom(t, liste)));
        const once = eslesen(db.classrooms);
        let liste = db.classrooms.map(r => ({ ...r, aliases: [...(r.aliases || [])] }));
        const oda = (id) => liste.find(r => r.id === id);
        const takma = (r, adlar) => adlar.forEach(ad => { if (K(ad) !== K(r.name) && !r.aliases.some(a => K(a) === K(ad))) r.aliases.push(ad); });
        const sira = ['birlestir', 'ad', 'ekle', 'bina', 'pasif'];
        is.sort((a, b) => sira.indexOf(a.tur) - sira.indexOf(b.tur)).forEach(o => {
            if (o.tur === 'birlestir') {
                const h = oda(o.hedef);
                o.kaynak.map(oda).filter(Boolean).forEach(k => {
                    if (!o.takmaYok) takma(h, [k.name, ...k.aliases]);
                    if (!(Number(h.capacity) > 0) && Number(k.capacity) > 0) h.capacity = Number(k.capacity);
                    liste = liste.filter(r => r !== k);
                });
                if (o.bina) h.building = o.bina;
            } else if (o.tur === 'ad') {
                const r = oda(o.oda), eski = r.name;
                r.name = o.yeni;
                if (!o.takmaYok) takma(r, [eski]);
                if (o.bina) r.building = o.bina;
            } else if (o.tur === 'ekle') liste.push(...o.yeniOdalar.map(r => ({ ...r, aliases: [...(r.aliases || [])] })));
            else if (o.tur === 'bina') o.odalar.forEach(x => { const r = oda(x.id); if (r) { r.building = o.bina; takma(r, x.takma); } });
            else if (o.tur === 'pasif') oda(o.oda).active = false;
        });
        const sonra = eslesen(liste);
        const kopan = [...once].filter(t => !sonra.has(t));
        if (kopan.length) return { ok: false, kopan, sayi: 0 };
        db.classrooms = liste;
        return { ok: true, kopan: [], sayi: is.length };
    }

    // ------------------------------------------------------------------ Boş derslik arama (saf)
    function bosAra(db, q) {
        const bas = E.parseTimeToMins(q.saat), bit = bas + q.sure, say = kullanim(db);
        const secenek = { excludeExamIds: q.sinavId != null ? [q.sinavId] : [] };   // derslik aranan sınav kendi yerini kapatmasın
        const gun = E.getRoomGapsForDate(db, q.tarih, secenek);
        const bos = E.findFreeRooms(db, q.tarih, bas, bit, q.kisi, { ...secenek, kapasitesizDahil: true }).map(s => {
            const b = gun.classrooms.find(c => c.room.id === s.room.id).gaps.find(g => g.startMin <= bas && g.endMin >= bit);
            return { oda: s.room, kapasite: s.capacity, kadar: b.endMin >= gun.dayEnd ? '' : E.minsToTime(b.endMin), kul: (say[s.room.id] || {}).toplam || 0 };
        }).sort((a, b) => (b.kapasite > 0) - (a.kapasite > 0) || (a.kapasite - b.kapasite) || b.kul - a.kul);
        const idler = new Set(bos.map(b => b.oda.id));
        const dolu = [], kucuk = [];
        gun.classrooms.filter(c => !idler.has(c.room.id)).forEach(c => {
            const engel = c.busyBlocks.filter(b => b.startMin - gun.bufferMinutes < bit && b.endMin + gun.bufferMinutes > bas);
            if (engel.length) dolu.push({ oda: c.room, neden: engel.map(b => `${b.title} ${E.minsToTime(b.startMin)}–${E.minsToTime(b.endMin)}`).join(', ') });
            else kucuk.push({ oda: c.room });
        });
        return { bos, dolu, kucuk, gunDisi: bas < gun.dayStart || bit > gun.dayEnd, gunBas: E.minsToTime(gun.dayStart), gunBit: E.minsToTime(gun.dayEnd) };
    }
    /** O gün normalde ders yapılıyor mu (hafta sonu ve sınav haftalarında uyarı gerekmez) */
    function dersGunuMu(db, tarih) {
        if (E.isoDayOfWeek(tarih) > 5) return false;
        const d = root.DonemHazirlik && root.DonemHazirlik.AKADEMIK_TAKVIM ? root.DonemHazirlik.AKADEMIK_TAKVIM.terms.slice() : [];
        const a = db.classroomPlannerSettings || {};
        if (a.academicFrom && a.academicTo) d.push({ academicFrom: a.academicFrom, academicTo: a.academicTo, examPeriodEnd: a.examPeriodEnd || a.academicTo });
        if (!d.length || d.every(t => t.examPeriodEnd < tarih)) return true;
        return d.some(t => t.academicFrom <= tarih && tarih <= t.academicTo);
    }
    const dersVarMi = (db, tarih) => (db.weeklyRoomBlocks || []).some(w => w && (!w.validFrom || w.validFrom <= tarih) && (!w.validTo || w.validTo >= tarih));

    // ------------------------------------------------------------------ Otomatik yerleştirme (saf)
    const sayi = (v) => parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10) || 0;
    const ortakMi = (e) => /ortak|havuz/i.test(e.location || '');   // servis sınavı: yerini çoğu zaman başka birim belirler
    const odalari = (db, e) => [...new Set(E.parseLocationTokens(e.location).map(t => E.matchClassroom(t, db.classrooms)).filter(Boolean))];

    /** Dersliği değiştirilebilecek gelecek sınavlar; `sorun` boşsa dersliği bellidir */
    function yerlesecekler(db, simdi) {
        const t = simdi || new Date(), gun = E.todayLocalISO(t), dk = t.getHours() * 60 + t.getMinutes();
        const sorun = new Map(E.getUnplacedOrConflictingExams(db).map(e => [String(e.id), e._issue]));
        return (db.exams || []).filter(e => e && !e.isNonExam && !e.locked && (e.date > gun || (e.date === gun && E.parseTimeToMins(e.time) > dk)))
            .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
            .map(e => ({ sinav: e, sorun: sorun.get(String(e.id)) || '' }));
    }
    /** { n, tahmin } — sınavda yazan sayı, yoksa aynı dersin önceki sınavından tahmin */
    function ogrenci(db, e, elle) {
        if (sayi(elle) > 0) return { n: sayi(elle), tahmin: false };
        if (sayi(e.capacity) > 0) return { n: sayi(e.capacity), tahmin: false };
        const n = E.estimateEnrollment(db, e, db.courseCatalog);
        return { n: n || 0, tahmin: n > 0 };
    }

    /**
     * Seçilen sınavlara boş derslik önerir (tarih/saat sabit, veri değişmez). Kalabalık sınav önce yerleşir;
     * verilen derslik sonraki sınav için dolu sayılır. → [{ id, odalar, yer, ihtiyac, tahmin, toplam, uyari, neden }]
     */
    function dagit(db, idler, kisiler) {
        const c = { ...db, exams: db.exams.map(e => ({ ...e })) };
        const isler = idler.map(id => c.exams.find(e => String(e.id) === String(id))).filter(Boolean).map(e => ({ e, o: ogrenci(db, e, (kisiler || {})[e.id]) }));
        isler.sort((a, b) => b.o.n - a.o.n);
        const sonuc = isler.map(({ e, o }) => {
            const bas = E.parseTimeToMins(e.time), bit = bas + (parseInt(e.duration, 10) || E.DEFAULT_EXAM_MINUTES);
            const cikti = { id: e.id, odalar: [], yer: '', ihtiyac: o.n, tahmin: o.tahmin, toplam: 0, uyari: '', neden: '' };
            const bos = E.findFreeRooms(c, e.date, bas, bit, 0, { excludeExamIds: [e.id], kapasitesizDahil: true });
            const kap = new Map(bos.map(b => [b.room.id, b.capacity]));
            const kod = E.getCourseCodeKey(e);
            const once = kod && c.exams.filter(x => String(x.id) !== String(e.id) && !x.isNonExam && E.getCourseCodeKey(x) === kod && odalari(c, x).length)
                .sort((a, b) => b.date.localeCompare(a.date)).map(x => odalari(c, x)).find(l => l.every(r => kap.has(r.id)));
            const topla = (l) => l.reduce((t, r) => t + (kap.get(r.id) || 0), 0);
            const bilinen = once && once.every(r => kap.get(r.id) > 0);
            let sec = null;
            if (once && bilinen && o.n && topla(once) >= o.n) { sec = once; cikti.neden = 'Bu dersin önceki sınavındaki derslik'; }
            else if (o.n) {
                const k = E.findMultiRoomCombinations(bos.filter(b => b.capacity > 0).map(b => b.room), o.n, { allowMultiRoom: true })[0];
                if (k) { sec = k.rooms; cikti.neden = k.rooms.length > 1 ? (k.sameBuilding ? 'Aynı binada, yeterli yer' : 'Yeterli yer') : 'Sığan en uygun derslik'; if (!k.sameBuilding) cikti.uyari = 'Derslikler farklı binalarda'; }
            }
            if (!sec && once && !bilinen) { sec = once; cikti.neden = 'Bu dersin önceki sınavındaki derslik'; cikti.uyari = 'Kapasite girilmediği için yeterli mi bilinmiyor'; }
            if (sec) {
                cikti.odalar = sec.map(r => r.id); cikti.yer = sec.map(r => r.name).join(' + '); cikti.toplam = topla(sec);
                if (o.tahmin && !cikti.uyari) cikti.uyari = 'Öğrenci sayısı önceki sınavdan tahmin';
                e.location = cikti.yer;
            } else cikti.neden = !o.n ? 'Öğrenci sayısı yazılmamış' : (!bos.length ? 'O saatte boş derslik yok' : (bos.some(b => b.capacity > 0) ? 'Kapasitesi girilmiş boş derslikler yetmiyor' : 'Boş dersliklerin kapasitesi girilmemiş'));
            return cikti;
        });
        return idler.map(id => sonuc.find(x => String(x.id) === String(id))).filter(Boolean);
    }

    // ------------------------------------------------------------------ Takvimden ekleme (saf)
    /** Yazılan dersin bilinen hocası, öğrenci sayısı ve sınav süresi (boş/0 = bilinmiyor) */
    function dersBilgisi(db, ad, katalog) {
        const kod = E.getCourseCodeKey({ name: ad });
        if (!kod) return { hoca: '', kisi: 0, sure: 0 };
        const k = (katalog || db.courseCatalog || []).find(c => E.getCourseCodeKey(c) === kod);
        const once = (db.exams || []).filter(e => e && !e.isNonExam && E.getCourseCodeKey(e) === kod).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const hocali = once.find(e => e.lecturer && e.lecturer !== '-'), sureli = once.find(e => parseInt(e.actualDuration || e.duration, 10) > 0);
        return {
            hoca: (hocali && hocali.lecturer) || (k && k.lecturer) || '',
            kisi: E.estimateEnrollment(db, { name: ad }, katalog || db.courseCatalog) || 0,
            sure: sureli ? parseInt(sureli.actualDuration || sureli.duration, 10) : 0
        };
    }
    /** Haftalık tekrarda seçilen dersliklerin dolu olduğu haftalar: [{ tarih, neden }] */
    function doluHaftalar(db, q, odaIdler, hafta) {
        const l = [];
        for (let i = 0; i < hafta; i++) {
            const tarih = E.addDaysISO(q.tarih, 7 * i), s = bosAra(db, { ...q, tarih, kisi: 0 });
            odaIdler.filter(id => !s.bos.some(b => b.oda.id === id)).forEach(id => {
                const d = s.dolu.find(x => x.oda.id === id);
                l.push({ tarih, neden: d ? `${d.oda.name}: ${d.neden}` : 'derslik kapalı ya da gün saatleri dışında' });
            });
        }
        return l;
    }

    const api = { dersBilgisi, doluHaftalar, yerlesecekler, ogrenci, ortakMi, dagit, oneriler, uygula, kullanim, bosAra, dersVarMi, dersGunuMu };
    if (typeof document === 'undefined') return api;

    // ------------------------------------------------------------------ Ekran
    const ILK = 16;   // sık kullanılan derslikler; kalanı kapalı bölümde
    const D = { hepsi: false, q: null, taslak: {}, geri: null };
    const P = { mod: 'oto', kapsam: 'bekleyen', isaret: {}, kisi: {}, plan: null, acik: null, once: new Set(), secim: new Set(), hepsi: false, geri: null };
    const toast = (m, t) => { if (typeof showToast === 'function') showToast(m, t); };
    const kaydet = () => { if (typeof saveToLocalStorage === 'function') saveToLocalStorage(); };
    const ciz = () => { if (typeof root.renderClassroomPlanner === 'function') root.renderClassroomPlanner(); };
    const el = (id) => document.getElementById(id);
    const GUNLER = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
    const trTarih = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} ${GUNLER[E.isoDayOfWeek(d)] || ''}`;

    function bulCiz() {
        const kap = el('cp-tab-bul'), db = getDB();
        if (!kap || !db) return;
        E.ensureClassroomPlannerData(db);
        if (!D.q) D.q = { tarih: E.todayLocalISO(), saat: '10:00', sure: 90, kisi: 0 };
        const q = D.q;
        const s = bosAra(db, q), bekleyen = yerlesecekler(db).filter(x => x.sorun).length;
        const ilk = (b, i) => i < ILK;
        const satir = (b) => `<div class="dy-oda"><span>${odaMetni(b)}</span></div>`;
        kap.innerHTML = `
            <div class="cp-card">
                <div class="dy-form">
                    <label>Tarih<input type="date" id="dy-tarih" class="cp-input" value="${esc(q.tarih)}" onchange="DerslikYardim.ara()"></label>
                    <label>Başlangıç<input type="time" id="dy-saat" class="cp-input" value="${esc(q.saat)}" onchange="DerslikYardim.ara()"></label>
                    <label>Süre (dk)<input type="number" id="dy-sure" class="cp-input" min="15" step="5" value="${q.sure}" onchange="DerslikYardim.ara()"></label>
                    <label>Öğrenci sayısı<input type="number" id="dy-kisi" class="cp-input" min="0" value="${q.kisi || ''}" placeholder="isteğe bağlı" onchange="DerslikYardim.ara()"></label>
                </div>
                ${dersVarMi(db, q.tarih) || !dersGunuMu(db, q.tarih) ? '' : `<div class="cp-alert-banner">⚠️ Bu tarih için ders programı yüklü değil. Aşağıda "boş" görünen derslikte <b>ders olabilir</b>.
                    <button type="button" class="btn-secondary" onclick="switchClassroomPlannerTab('blocks')">Ders programını yükle</button></div>`}
                ${s.gunDisi ? `<div class="cp-alert-banner">Bu saat ${s.gunBas}–${s.gunBit} dışında kalıyor; planlama yalnızca bu saatlerde yapılır.</div>` : `
                <h3 class="dy-baslik">${esc(trTarih(q.tarih))}, ${esc(q.saat)}–${E.minsToTime(E.parseTimeToMins(q.saat) + q.sure)}: ${s.bos.length} derslik boş</h3>
                <div class="dy-liste">${s.bos.filter(ilk).map(satir).join('') || '<div class="cp-empty">Uygun boş derslik yok. Saati değiştirin veya öğrenci sayısını silip birden fazla dersliğe bakın.</div>'}</div>
                ${s.bos.length > ILK ? `<details class="cp-katla" ${D.hepsi ? 'open' : ''} ontoggle="DerslikYardim.hepsi(this.open)"><summary>Boş olan diğer ${s.bos.length - s.bos.filter(ilk).length} derslik</summary><div class="dy-liste">${s.bos.filter((x, i) => !ilk(x, i)).map(satir).join('')}</div></details>` : ''}
                ${s.kucuk.length ? `<details class="cp-katla"><summary>Boş ama ${q.kisi} kişi almayan ${s.kucuk.length} derslik</summary><p class="cp-sub-text">${s.kucuk.map(k => esc(k.oda.name)).join(', ')}</p></details>` : ''}
                ${s.dolu.length ? `<details class="cp-katla"><summary>Dolu ${s.dolu.length} derslik</summary>${s.dolu.map(d => `<p class="cp-sub-text"><b>${esc(d.oda.name)}</b>: ${esc(d.neden)}</p>`).join('')}</details>` : ''}`}
            </div>
            ${bekleyen ? `<div class="cp-info-banner" style="margin-top:1rem;">📌 ${bekleyen} sınavın dersliği belli değil. <button type="button" class="btn-secondary" onclick="switchClassroomPlannerTab('ai-solver')">Derslik yerleştir</button></div>` : ''}`;
    }

    // ---- Derslik Yerleştir: otomatik öneri / elle seçim
    const odaMetni = (b) => `<strong>${esc(b.oda.name)}</strong><small>${b.oda.building && b.oda.building !== 'Genel' ? esc(b.oda.building) + ' · ' : ''}${b.kapasite > 0 ? b.kapasite + ' kişi' : 'kapasite girilmedi'}${b.kadar ? ` · ${b.kadar} saatine kadar boş` : ''}</small>`;
    const sinavMetni = (db, x) => {
        const o = ogrenci(db, x.sinav, P.kisi[x.sinav.id]);
        return `<strong>${esc(x.sinav.name)}</strong><small>${esc(trTarih(x.sinav.date))} ${esc(x.sinav.time)} · ${o.n ? `${o.n} öğrenci${o.tahmin ? ' (tahmini)' : ''}` : 'öğrenci sayısı yok'} · ${esc(x.sinav.location || '-')}${x.sorun ? ` · <span class="cp-ozet-uyari">${esc(x.sorun)}</span>` : ''}${x.sorun && ortakMi(x.sinav) ? ' · yerini başka birim belirliyor olabilir' : ''}</small>`;
    };
    const kisiKutusu = (db, e) => sayi(e.capacity) > 0 ? '' : `<input class="cp-input dy-kisi" type="number" inputmode="numeric" min="1" placeholder="öğrenci" aria-label="${esc(e.name)} öğrenci sayısı" value="${esc(P.kisi[e.id] || '')}" onchange="DerslikYardim.kisiYaz('${esc(e.id)}', this.value)">`;
    const isaretli = (x) => P.isaret[x.sinav.id] !== undefined ? P.isaret[x.sinav.id] : (!!x.sorun && !ortakMi(x.sinav));

    function yerlestirCiz() {
        const kap = el('cp-yerlestir'), db = getDB();
        if (!kap || !db) return;
        E.ensureClassroomPlannerData(db);
        const hepsi = yerlesecekler(db), l = P.kapsam === 'hepsi' ? hepsi : hepsi.filter(x => x.sorun || String(x.sinav.id) === String(P.acik));
        const dugme = (alan, v, ad) => `<button type="button" class="tab-btn ${P[alan] === v ? 'active' : ''}" aria-pressed="${P[alan] === v}" onclick="DerslikYardim.ayar('${alan}','${v}')">${ad}</button>`;
        const eksik = db.classrooms.filter(r => r.active !== false && !(Number(r.capacity) > 0)).length;
        kap.innerHTML = `
            <div class="profile-tabs dy-mod">${dugme('mod', 'oto', '🤖 Otomatik')}${dugme('mod', 'elle', '✋ Elle')}</div>
            ${P.geri ? `<div class="cp-info-banner">Son yerleştirme: ${P.geri.length} sınav. <button type="button" class="btn-secondary" onclick="DerslikYardim.yerGeriAl()">↩️ Geri al</button></div>` : ''}
            <div class="cp-card">
                <p class="cp-sub-text">${P.mod === 'oto' ? 'Sınavları işaretleyin; sistem o saatte boş ve yeterli derslikleri önerir. Siz onaylamadan program değişmez.' : 'Sınavın yanındaki düğmeye basın, o saatte boş olan dersliklerden istediklerinizi işaretleyin.'} Tarih ve saat değişmez.</p>
                <div class="dy-yaz dy-kapsam"><label>Göster <select class="cp-input" onchange="DerslikYardim.ayar('kapsam', this.value)">
                    <option value="bekleyen" ${P.kapsam === 'bekleyen' ? 'selected' : ''}>Dersliği belli olmayan veya çakışanlar (${hepsi.filter(x => x.sorun).length})</option>
                    <option value="hepsi" ${P.kapsam === 'hepsi' ? 'selected' : ''}>Bütün gelecek sınavlar (${hepsi.length})</option></select></label></div>
                ${P.mod === 'oto' && eksik ? `<div class="cp-alert-banner">⚠️ ${eksik} dersliğin kapasitesi girilmemiş. Otomatik öneri bunları ancak ders daha önce orada sınav yaptıysa kullanır. <button type="button" class="btn-secondary" onclick="switchClassroomPlannerTab('rooms')">Kapasiteleri gir</button></div>` : ''}
                ${!l.length ? '<p class="cp-empty">Bu listede sınav yok.</p>' : P.mod === 'oto' ? otoHtml(db, l) : l.map(x => elleHtml(db, x)).join('')}
            </div>`;
    }

    function otoHtml(db, l) {
        if (P.plan) {
            const satir = (o) => {
                const e = db.exams.find(x => String(x.id) === String(o.id));
                if (!e) return '';
                return `<div class="dy-bekleyen"><label class="dy-oneri"><input type="checkbox" data-plan="${esc(o.id)}" ${o.yer && o.yer !== e.location ? 'checked' : ''} ${o.yer ? '' : 'disabled'}><span><b>${esc(e.name)}</b><small>${esc(trTarih(e.date))} ${esc(e.time)} · şu an: ${esc(e.location || '-')}</small>
                    ${o.yer ? `<span class="dy-sonuc">→ ${esc(o.yer)}</span><small>${esc(o.neden)}${o.ihtiyac ? ` · ${o.ihtiyac} öğrenci${o.toplam ? ` / ${o.toplam} kişilik yer` : ''}` : ''}${o.uyari ? ` · <span class="cp-ozet-uyari">${esc(o.uyari)}</span>` : ''}</small>` : `<small class="cp-ozet-uyari">Önerilemedi: ${esc(o.neden)}</small>`}</span></label>
                    <button type="button" class="btn-secondary" onclick="DerslikYardim.elleAc('${esc(o.id)}')">Elle seç</button></div>`;
            };
            const n = P.plan.filter(o => o.yer).length;
            return `<h3 class="dy-baslik">${P.plan.length} sınavın ${n} tanesine derslik önerildi</h3>${P.plan.map(satir).join('')}
                <div class="dy-yaz"><button type="button" class="btn-secondary" onclick="DerslikYardim.planSil()">Vazgeç</button><button type="button" class="btn-primary" ${n ? '' : 'disabled'} onclick="DerslikYardim.planUygula()">İşaretli derslikleri yaz</button></div>`;
        }
        const sec = l.filter(isaretli).length;
        return `${l.map(x => `<div class="dy-bekleyen"><label class="dy-oneri"><input type="checkbox" ${isaretli(x) ? 'checked' : ''} onchange="DerslikYardim.isaretle('${esc(x.sinav.id)}', this.checked)"><span>${sinavMetni(db, x)}</span></label>${kisiKutusu(db, x.sinav)}</div>`).join('')}
            <div class="dy-yaz"><span>${sec} sınav işaretli</span><button type="button" class="btn-primary" ${sec ? '' : 'disabled'} onclick="DerslikYardim.planYap()">Derslik öner</button></div>`;
    }

    function elleHtml(db, x) {
        const e = x.sinav, id = esc(e.id), acik = String(P.acik) === String(e.id);
        const ust = `<div class="dy-bekleyen" id="dy-s-${id}"><span>${sinavMetni(db, x)}</span>${acik ? kisiKutusu(db, e) : ''}<button type="button" class="btn-secondary" onclick="DerslikYardim.elleAc('${acik ? '' : id}')">${acik ? 'Kapat' : 'Derslik seç'}</button></div>`;
        if (!acik) return ust;
        const sure = parseInt(e.duration, 10) || E.DEFAULT_EXAM_MINUTES, o = ogrenci(db, e, P.kisi[e.id]);
        const s = bosAra(db, { tarih: e.date, saat: e.time, sure, kisi: 0, sinavId: e.id });
        const bos = s.bos.slice().sort((a, b) => P.once.has(b.oda.id) - P.once.has(a.oda.id) || b.kul - a.kul);
        const sec = bos.filter(b => P.secim.has(b.oda.id)), yer = sec.reduce((t, b) => t + b.kapasite, 0), bilinmez = sec.some(b => !(b.kapasite > 0));
        const kutu = (b) => `<label class="dy-oda ${P.secim.has(b.oda.id) ? 'dy-secili' : ''}"><input type="checkbox" ${P.secim.has(b.oda.id) ? 'checked' : ''} onchange="DerslikYardim.sec('${esc(b.oda.id)}', this.checked)"><span>${odaMetni(b)}</span></label>`;
        const doluSecili = [...P.once].filter(i => !bos.some(b => b.oda.id === i)).map(i => (db.classrooms.find(r => r.id === i) || {}).name).filter(Boolean);
        return `${ust}<div class="dy-elle">
            ${dersVarMi(db, e.date) || !dersGunuMu(db, e.date) ? '' : '<div class="cp-alert-banner">⚠️ Bu tarih için ders programı yüklü değil; boş görünen derslikte ders olabilir.</div>'}
            ${doluSecili.length ? `<div class="cp-alert-banner">Sınavda yazan ${esc(doluSecili.join(', '))} bu saatte seçilemiyor (dolu veya kapalı).</div>` : ''}
            ${s.gunDisi ? `<div class="cp-alert-banner">Sınav saati ${s.gunBas}–${s.gunBit} dışında; derslik önerilemiyor.</div>` : ''}
            <div class="dy-liste">${bos.slice(0, ILK).map(kutu).join('')}</div>
            ${bos.length > ILK ? `<details class="cp-katla" ${P.hepsi ? 'open' : ''} ontoggle="DerslikYardim.elleHepsi(this.open)"><summary>Boş olan diğer ${bos.length - ILK} derslik</summary><div class="dy-liste">${bos.slice(ILK).map(kutu).join('')}</div></details>` : ''}
            ${s.dolu.length ? `<details class="cp-katla"><summary>Dolu ${s.dolu.length} derslik</summary>${s.dolu.map(d => `<p class="cp-sub-text"><b>${esc(d.oda.name)}</b>: ${esc(d.neden)}</p>`).join('')}</details>` : ''}
            <div class="dy-yaz"><span>${sec.length ? `<b>${esc(sec.map(b => b.oda.name).join(' + '))}</b>${yer && !bilinmez ? ` · toplam ${yer} kişi${o.n > yer ? ` <span class="cp-ozet-uyari">(${o.n - yer} öğrenci açıkta kalıyor)</span>` : ''}` : ' · kapasitesi bilinmeyen derslik var'}` : 'Derslik işaretleyin'}</span>
                <button type="button" class="btn-primary" ${sec.length ? '' : 'disabled'} onclick="DerslikYardim.sinavaYaz()">Sınava yaz</button></div></div>`;
    }

    // ---- Takvimde boş saate tıklayınca: ders kataloğu + müsait derslikler
    const T = { tur: 'sinav', oda: null, secim: new Set(), hepsi: false, elle: {} };
    const tDeger = (id) => (el(id) ? el(id).value.trim() : '');
    const tSorgu = () => ({ tarih: tDeger('te-tarih'), saat: tDeger('te-saat'), sure: sayi(tDeger('te-sure')), kisi: 0 });

    function takvimOdaCiz() {
        const kap = el('te-odalar'), db = getDB(), q = tSorgu();
        if (!kap) return;
        if (!q.tarih || !q.saat || !q.sure) { kap.innerHTML = '<p class="cp-sub-text">Tarih, saat ve süreyi yazınca müsait derslikler listelenir.</p>'; return; }
        const s = bosAra(db, q), kisi = sayi(tDeger('te-kisi'));
        T.secim = new Set([...T.secim].filter(i => s.bos.some(b => b.oda.id === i)));
        const sigar = (b) => !kisi || b.kapasite >= kisi;
        const bos = s.bos.slice().sort((a, b) => (b.oda.id === T.oda) - (a.oda.id === T.oda) || (kisi ? sigar(b) - sigar(a) : 0) || b.kul - a.kul);
        const sec = bos.filter(b => T.secim.has(b.oda.id)), yer = sec.reduce((t, b) => t + b.kapasite, 0), bilinmez = sec.some(b => !(b.kapasite > 0));
        const kutu = (b) => `<label class="dy-oda ${T.secim.has(b.oda.id) ? 'dy-secili' : ''}"><input type="checkbox" ${T.secim.has(b.oda.id) ? 'checked' : ''} onchange="DerslikYardim.takvimSec('${esc(b.oda.id)}', this.checked)"><span>${odaMetni(b)}</span></label>`;
        const tik = s.dolu.find(d => d.oda.id === T.oda);
        kap.innerHTML = `
            ${tik ? `<div class="cp-alert-banner">⚠️ ${esc(tik.oda.name)} bu saatte dolu: ${esc(tik.neden)}</div>` : ''}
            ${s.gunDisi ? `<div class="cp-alert-banner">Saat ${s.gunBas}–${s.gunBit} dışında; derslik önerilemiyor.</div>` : ''}
            ${dersVarMi(db, q.tarih) || !dersGunuMu(db, q.tarih) ? '' : '<div class="cp-alert-banner">⚠️ Bu tarih için ders programı yüklü değil; boş görünen derslikte ders olabilir.</div>'}
            <div class="dy-liste">${bos.slice(0, 8).map(kutu).join('')}</div>
            ${bos.length > 8 ? `<details class="cp-katla" ${T.hepsi ? 'open' : ''} ontoggle="DerslikYardim.takvimHepsi(this.open)"><summary>Müsait diğer ${bos.length - 8} derslik</summary><div class="dy-liste">${bos.slice(8).map(kutu).join('')}</div></details>` : ''}
            <p class="cp-sub-text">${sec.length ? `Seçilen: <b>${esc(sec.map(b => b.oda.name).join(' + '))}</b>${bilinmez ? ' · kapasitesi bilinmeyen derslik var' : ` · toplam ${yer} kişi${kisi > yer ? ` <span class="cp-ozet-uyari">(${kisi - yer} öğrenci açıkta kalıyor)</span>` : ''}`}` : 'Derslik seçilmedi.'}</p>`;
    }

    function takvimKaydet(ev) {
        ev.preventDefault();
        const db = getDB(), q = tSorgu(), ad = tDeger('te-ad'), odalar = db.classrooms.filter(r => T.secim.has(r.id));
        if (!ad || !q.tarih || !q.saat || !q.sure) { toast('Ders, tarih, saat ve süre gerekli.', 'error'); return; }
        const yer = odalar.map(r => r.name).join(' + ');
        if (T.tur === 'sinav') {
            if (!yer && !confirm('Derslik seçmediniz. Sınav dersliksiz eklensin mi?')) return;
            if (T.secim.size && doluHaftalar(db, q, [...T.secim], 1).length) { toast('Seçilen derslik az önce doldu; listeden yeniden seçin.', 'error'); takvimOdaCiz(); return; }
            // Gözetmen burada atanmaz: allowUnassigned otomatik atamayı durdurur, sonra silinir ki sınav "gözetmensiz" uyarılarında görünsün
            const yeni = addExam({ isNonExam: false, type: tDeger('te-tip'), name: ad, lecturer: tDeger('te-hoca') || '-', capacity: tDeger('te-kisi'), location: yer, date: q.tarih, time: q.saat, duration: q.sure, proctorIds: [], allowUnassigned: true }, true);
            if (!yeni) return;
            delete yeni.allowUnassigned;
            if (typeof logAction === 'function') logAction('admin', 'Sınav Ekleme', `${ad} (${trTarih(q.tarih)} ${q.saat}, ${yer || 'dersliksiz'}) derslik takviminden eklendi.`);
        } else {
            if (!odalar.length) { toast('En az bir derslik seçin.', 'error'); return; }
            const hafta = Math.max(1, Math.min(20, sayi(tDeger('te-hafta')) || 1)), dolu = doluHaftalar(db, q, [...T.secim], hafta);
            if (dolu.length && !confirm(`⚠️ ${dolu.length} çakışma var:\n${dolu.slice(0, 5).map(d => `${trTarih(d.tarih)} · ${d.neden}`).join('\n')}\n\nYine de eklensin mi?`)) return;
            const bit = E.minsToTime(E.parseTimeToMins(q.saat) + q.sure), hoca = tDeger('te-hoca');
            odalar.forEach((r, i) => {
                const id = `${Date.now()}_${i}_${Math.floor(Math.random() * 1e6)}`;
                if (hafta === 1) db.externalRoomBlocks.push({ id: 'ext_' + id, roomName: r.name, date: q.tarih, time: q.saat, duration: q.sure, title: ad, lecturer: hoca, department: '', source: 'manuel' });
                else db.weeklyRoomBlocks.push({ id: 'wk_' + id, roomName: r.name, dayOfWeek: E.isoDayOfWeek(q.tarih), startTime: q.saat, endTime: bit, title: ad, lecturer: hoca, validFrom: q.tarih, validTo: E.addDaysISO(q.tarih, 7 * (hafta - 1)) });
            });
            if (typeof logAction === 'function') logAction('admin', 'Derslik Takvimi', `${ad}: ${yer}, ${trTarih(q.tarih)} ${q.saat}${hafta > 1 ? `, ${hafta} hafta` : ''}`);
        }
        kaydet();
        hideModal();
        if (T.tur === 'sinav') ['renderExams', 'renderSchedule', 'renderDashboard'].forEach(f => { if (typeof root[f] === 'function') root[f](); });
        toast(`✅ ${ad} eklendi${yer ? ': ' + yer : ''}.`, 'success'); ciz();
    }

    /** Derslikleri sınavlara yazar: [{ id, yer }]. Yayındaki sınavda görevli gözetmene bildirim gider (updateExam). */
    function yerYaz(db, isler, islem) {
        if (typeof saveAutoSnapshot === 'function') saveAutoSnapshot(db, 'Derslik Yerleştirme Öncesi');
        P.geri = isler.map(({ id, yer }) => {
            const e = db.exams.find(x => String(x.id) === String(id)), g = { id: e.id, ad: e.name, yer: e.location, yeni: yer };
            const v = { location: yer };
            if (!(sayi(e.capacity) > 0) && sayi(P.kisi[e.id]) > 0) { v.capacity = sayi(P.kisi[e.id]); g.kisi = e.capacity === undefined ? '-' : e.capacity; }
            updateExam(e.id, v, true);
            return g;
        });
        kaydet();
        if (typeof logAction === 'function') logAction('admin', islem, P.geri.map(g => `${g.ad}: ${g.yer || '-'} → ${g.yeni}`).join('; '));
        if (typeof renderExams === 'function') renderExams();
        if (typeof renderSchedule === 'function') renderSchedule();
    }
    const bildirimNotu = '\n\nSınav yayındaysa görevli gözetmenlere değişiklik bildirimi gider.';

    // ---- Derslikler ve kapasite
    const TUR_AD = { birlestir: '🔗 Birleştirilecekler', ad: '✏️ Adı düzeltilecekler', ekle: '➕ Listeye eklenecekler', bina: '🏢 Bina bilgisi', pasif: '🚫 Listeden gizlenecekler (silinmez)' };
    function temizlikCiz(db) {
        const kap = el('cp-derslik-temizle');
        if (!kap) return;
        const l = oneriler(db);
        const geri = D.geri ? '<button type="button" class="btn-secondary" onclick="DerslikYardim.geriAl()">↩️ Son temizliği geri al</button>' : '';
        if (!l.length) { kap.innerHTML = geri ? `<div class="cp-info-banner">Liste temizlendi. ${geri}</div>` : ''; return; }
        kap.innerHTML = `<details class="cp-card cp-katla" ${l.some(o => o.secili) ? 'open' : ''}>
            <summary>🧹 Liste temizliği: ${l.length} öneri</summary>
            <p class="cp-sub-text">İşaretli olanlar uygulanır. Eski adlar takma ad olarak kalır, sınav kayıtları değişmez. ${geri}</p>
            ${Object.keys(TUR_AD).map(t => { const g = l.filter(o => o.tur === t); return g.length ? `<h4>${TUR_AD[t]}</h4>${g.map(o => `<label class="dy-oneri"><input type="checkbox" data-oneri="${esc(o.id)}" ${o.secili ? 'checked' : ''}><span>${esc(o.baslik)}<small>${esc(o.neden)}</small></span></label>`).join('')}` : ''; }).join('')}
            <div class="dy-yaz"><span></span><button type="button" class="btn-primary" onclick="DerslikYardim.temizle()">İşaretlileri uygula</button></div>
        </details>`;
    }

    function tabloCiz(db) {
        const kap = el('cp-derslik-tablo');
        if (!kap) return;
        const say = kullanim(db);
        const sirali = db.classrooms.slice().sort((a, b) => { const x = say[a.id] || {}, y = say[b.id] || {}; return (y.gelecek || 0) - (x.gelecek || 0) || (y.toplam || 0) - (x.toplam || 0) || a.name.localeCompare(b.name, 'tr', { numeric: true }); });
        const aktif = sirali.filter(r => r.active !== false), kapali = sirali.filter(r => r.active === false);
        const eksik = aktif.filter(r => !(Number(r.capacity) > 0)).length;
        const satir = (r) => {
            const t = D.taslak[r.id] || {}, k = say[r.id] || { toplam: 0, gelecek: 0 }, id = esc(r.id);
            return `<div class="dy-satir">
                <span><strong>${esc(r.name)}</strong><small>${k.toplam ? `${k.toplam} sınav${k.gelecek ? `, ${k.gelecek} tanesi önümüzde` : ''}` : 'sınavda kullanılmamış'}${(r.aliases || []).length ? ` · diğer adları: ${esc(r.aliases.join(', '))}` : ''}</small></span>
                <input class="cp-input" aria-label="Bina" value="${esc(t.bina !== undefined ? t.bina : r.building || '')}" oninput="DerslikYardim.yaz('${id}','bina',this.value)">
                <input class="cp-input dy-kap" aria-label="${esc(r.name)} sınav kapasitesi" type="number" inputmode="numeric" min="1" max="2000" placeholder="kişi" value="${esc(t.kap !== undefined ? t.kap : r.capacity || '')}" oninput="DerslikYardim.yaz('${id}','kap',this.value)" onkeydown="DerslikYardim.enter(event)">
                <label title="Kapalı derslik önerilmez"><input type="checkbox" ${r.active !== false ? 'checked' : ''} onchange="togglePlannerRoomActive('${id}', this.checked)"> Aktif</label>
                <button type="button" class="ikon-btn" title="Özellikler: lab, projeksiyon…" aria-label="Özellikler" onclick="editPlannerRoomFeatures('${id}')">⚙️</button>
                <button type="button" class="ikon-btn ikon-sil" title="Sil (onay ister)" aria-label="Sil" onclick="deletePlannerRoom('${id}')">🗑️</button>
            </div>`;
        };
        kap.innerHTML = `<div class="cp-card">
            <h3>Kapasiteler${eksik ? ` <span class="cp-ozet-uyari">(${eksik} derslik eksik)</span>` : ''}</h3>
            <p class="cp-sub-text">Sınav düzeninde kaç öğrenci oturabiliyorsa onu yazın. En çok kullanılan derslikler üstte; Enter bir sonrakine geçer.</p>
            <div class="dy-yaz dy-yapis"><span id="dy-degisen"></span><button type="button" class="btn-primary" onclick="DerslikYardim.kapasiteKaydet()">💾 Kaydet</button></div>
            ${aktif.map(satir).join('')}
            ${kapali.length ? `<details class="cp-katla"><summary>Kapalı ${kapali.length} yer</summary>${kapali.map(satir).join('')}</details>` : ''}
        </div>`;
        degisenYaz();
    }
    function degisenYaz() {
        const n = Object.keys(D.taslak).length, e = el('dy-degisen');
        if (e) e.textContent = n ? `${n} derslikte kaydedilmemiş değişiklik var` : '';
    }
    function dersliklerCiz() { const db = getDB(); if (db) { temizlikCiz(db); tabloCiz(db); } }

    return Object.assign(api, {
        bulCiz, dersliklerCiz,
        ara() {
            const t = el('dy-tarih').value, s = el('dy-saat').value;
            if (!t || !s) return;
            D.q = { ...D.q, tarih: t, saat: s, sure: Math.max(15, parseInt(el('dy-sure').value, 10) || 90), kisi: Math.max(0, parseInt(el('dy-kisi').value, 10) || 0) };
            bulCiz();
        },
        hepsi(acik) { D.hepsi = acik; },
        yerlestirCiz,
        takvimEkle({ tarih, saat, odaId }) {
            const db = getDB();
            Object.assign(T, { tur: 'sinav', oda: odaId, secim: new Set([odaId]), hepsi: false, elle: {} });
            const hocalar = [...new Set((db.lecturers || []).map(l => `${l.title || ''} ${l.name}`.trim()))];
            // Tür: o tarihe en yakın (en çok 14 gün) sınavın türü
            const uzak = (e) => Math.abs(new Date(e.date) - new Date(tarih)) / 864e5;
            const yakin = db.exams.filter(e => e && e.type && !e.isNonExam && uzak(e) <= 14).sort((a, b) => uzak(a) - uzak(b))[0], tip = yakin ? yakin.type : '';
            el('modal-title').textContent = 'Takvime ekle';
            el('form-fields').innerHTML = `
                <div class="profile-tabs dy-mod" id="te-tur"><button type="button" class="tab-btn active" onclick="DerslikYardim.takvimTur('sinav')">📝 Sınav</button><button type="button" class="tab-btn" onclick="DerslikYardim.takvimTur('ders')">📘 Ders / diğer</button></div>
                <div class="form-group te-ders"><div class="te-ust"><label for="te-ad">Ders adı</label><button type="button" class="btn-secondary" onclick="openCourseCatalogPicker('te-ad', 'te-hoca')">📚 Ders kataloğu</button></div>
                    <input type="text" id="te-ad" list="te-dersler" placeholder="Örn: MATH 101" required autocomplete="off" oninput="DerslikYardim.takvimDers()">
                    <datalist id="te-dersler">${typeof getCourseCatalogOptionsHtml === 'function' ? getCourseCatalogOptionsHtml() : ''}</datalist></div>
                <div class="dy-form">
                    <label data-tur="sinav">Sınav türü<select id="te-tip" class="cp-input">${(db.examTypes || ['Vize', 'Final']).map(t => `<option ${t === tip ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
                    <label>Hoca<input id="te-hoca" class="cp-input" list="te-hocalar" autocomplete="off" oninput="DerslikYardim.takvimElle('hoca')"><datalist id="te-hocalar">${hocalar.map(h => `<option value="${esc(h)}">`).join('')}</datalist></label>
                    <label>Tarih<input id="te-tarih" class="cp-input" type="date" required value="${esc(tarih)}" onchange="DerslikYardim.takvimOdalar()"></label>
                    <label>Saat<input id="te-saat" class="cp-input" type="time" required value="${esc(saat)}" onchange="DerslikYardim.takvimOdalar()"></label>
                    <label>Süre (dk)<input id="te-sure" class="cp-input" type="number" min="15" max="600" required value="${E.DEFAULT_EXAM_MINUTES}" oninput="DerslikYardim.takvimElle('sure')" onchange="DerslikYardim.takvimOdalar()"></label>
                    <label>Öğrenci sayısı<input id="te-kisi" class="cp-input" type="number" min="1" inputmode="numeric" oninput="DerslikYardim.takvimElle('kisi')" onchange="DerslikYardim.takvimOdalar()"></label>
                    <label data-tur="ders" class="hidden">Kaç hafta tekrar etsin<input id="te-hafta" class="cp-input" type="number" min="1" max="20" value="1"></label>
                </div>
                <h3 class="dy-baslik">Müsait derslikler</h3>
                <div id="te-odalar"></div>
                <p class="cp-sub-text" data-tur="sinav">Gözetmen bu pencerede atanmaz; sınav eklendikten sonra "Sınavlar" sayfasından atayabilirsiniz.</p>`;
            el('modal-form').onsubmit = takvimKaydet;
            el('modal').classList.remove('hidden');
            takvimOdaCiz();
            el('te-ad').focus();
        },
        takvimTur(tur) {
            T.tur = tur;
            [...el('te-tur').children].forEach((b, i) => b.classList.toggle('active', (i === 0) === (tur === 'sinav')));
            el('form-fields').querySelectorAll('[data-tur]').forEach(x => x.classList.toggle('hidden', x.dataset.tur !== tur));
        },
        takvimElle(alan) { T.elle[alan] = true; },
        /** Ders yazılınca ya da katalogdan seçilince bilinenleri doldurur; elle yazılana dokunmaz */
        takvimDers() {
            const b = dersBilgisi(getDB(), tDeger('te-ad'), typeof getCourseCatalog === 'function' ? getCourseCatalog() : null);
            if (!T.elle.hoca) el('te-hoca').value = b.hoca;
            if (!T.elle.kisi) el('te-kisi').value = b.kisi || '';
            if (!T.elle.sure) el('te-sure').value = b.sure || E.DEFAULT_EXAM_MINUTES;
            takvimOdaCiz();
        },
        takvimOdalar: takvimOdaCiz,
        takvimHepsi(on) { T.hepsi = on; },
        takvimSec(id, on) { if (on) T.secim.add(id); else T.secim.delete(id); takvimOdaCiz(); },
        ayar(alan, v) { P[alan] = v; P.plan = null; if (alan === 'mod') P.acik = null; yerlestirCiz(); },
        isaretle(id, on) { P.isaret[id] = on; yerlestirCiz(); },
        kisiYaz(id, v) { if (sayi(v) > 0) P.kisi[id] = sayi(v); else delete P.kisi[id]; yerlestirCiz(); },
        planYap() {
            const db = getDB(), l = yerlesecekler(db).filter(x => (P.kapsam === 'hepsi' || x.sorun) && isaretli(x));
            P.plan = dagit(db, l.map(x => x.sinav.id), P.kisi);
            yerlestirCiz();
        },
        planSil() { P.plan = null; yerlestirCiz(); },
        planUygula() {
            const db = getDB(), sec = new Set([...document.querySelectorAll('[data-plan]:checked')].map(x => x.dataset.plan));
            const isler = P.plan.filter(o => o.yer && sec.has(String(o.id)));
            if (!isler.length) { toast('Hiçbir sınav işaretli değil.', 'error'); return; }
            // Öneri hazırlandıktan sonra program değişmiş olabilir: seçilen odalar hâlâ boş mu
            const c = { ...db, exams: db.exams.map(e => ({ ...e })) };
            const bozuk = isler.filter(o => {
                const e = c.exams.find(x => String(x.id) === String(o.id));
                if (!e) return true;
                const s = bosAra(c, { tarih: e.date, saat: e.time, sure: parseInt(e.duration, 10) || E.DEFAULT_EXAM_MINUTES, kisi: 0, sinavId: e.id });
                e.location = o.yer;
                return !o.odalar.every(i => s.bos.some(b => b.oda.id === i));
            });
            if (bozuk.length) { P.plan = null; toast('Seçim artık uygun değil ya da çakışıyor. Öneriyi yeniden hazırlayın.', 'error'); yerlestirCiz(); return; }
            if (!confirm(`${isler.length} sınavın dersliği yazılsın mı?${bildirimNotu}`)) return;
            yerYaz(db, isler, 'Otomatik Derslik Yerleştirme');
            P.plan = null; P.isaret = {};
            toast(`✅ ${isler.length} sınava derslik yazıldı.`, 'success'); ciz();
        },
        elleAc(id) {
            const db = getDB(), e = id && db.exams.find(x => String(x.id) === String(id));
            P.mod = 'elle'; P.plan = null; P.acik = e ? e.id : null; P.hepsi = false;
            P.once = new Set(e ? odalari(db, e).map(r => r.id) : []);
            const bos = e ? new Set(bosAra(db, { tarih: e.date, saat: e.time, sure: parseInt(e.duration, 10) || E.DEFAULT_EXAM_MINUTES, kisi: 0, sinavId: e.id }).bos.map(b => b.oda.id)) : new Set();
            P.secim = new Set([...P.once].filter(i => bos.has(i)));
            yerlestirCiz();
            const s = e && el('dy-s-' + e.id);
            if (s) s.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
        elleHepsi(on) { P.hepsi = on; },
        sec(id, on) { if (on) P.secim.add(id); else P.secim.delete(id); yerlestirCiz(); },
        sinavaYaz() {
            const db = getDB(), e = db.exams.find(x => String(x.id) === String(P.acik));
            const yer = db.classrooms.filter(r => P.secim.has(r.id)).map(r => r.name).join(' + ');
            if (!e || !yer) return;
            if (!confirm(`${e.name}\n${trTarih(e.date)} ${e.time}\n\nDerslik "${yer}" olarak yazılsın mı?${bildirimNotu}`)) return;
            yerYaz(db, [{ id: e.id, yer }], 'Derslik Yerleştirme');
            P.acik = null; P.secim.clear();
            toast(`✅ ${e.name}: ${yer}`, 'success'); ciz();
        },
        yerGeriAl() {
            const db = getDB(), l = (P.geri || []).filter(g => { const e = db.exams.find(x => String(x.id) === String(g.id)); return e && e.location === g.yeni; });
            if (!l.length) { P.geri = null; toast('Derslikler sonradan değiştirilmiş; geri alınacak kayıt yok.', 'info'); yerlestirCiz(); return; }
            if (!confirm(`${l.length} sınavın dersliği önceki haline dönsün mü?${bildirimNotu}`)) return;
            l.forEach(g => updateExam(g.id, g.kisi !== undefined ? { location: g.yer, capacity: g.kisi } : { location: g.yer }, true));
            P.geri = null; kaydet();
            if (typeof logAction === 'function') logAction('admin', 'Derslik Yerleştirme', `${l.length} sınavda geri alındı.`);
            if (typeof renderExams === 'function') renderExams();
            toast('↩️ Geri alındı.', 'success'); ciz();
        },
        yaz(id, alan, v) {
            const r = getDB().classrooms.find(x => x.id === id), t = { ...(D.taslak[id] || {}), [alan]: v };
            if (t.kap !== undefined && String(t.kap) === String(r.capacity || '')) delete t.kap;
            if (t.bina !== undefined && t.bina === (r.building || '')) delete t.bina;
            if (Object.keys(t).length) D.taslak[id] = t; else delete D.taslak[id];
            degisenYaz();
        },
        enter(ev) {
            if (ev.key !== 'Enter') return;
            ev.preventDefault();
            const l = [...document.querySelectorAll('#cp-derslik-tablo .dy-kap')], s = l[l.indexOf(ev.target) + 1];
            if (s) { s.focus(); s.select(); }
        },
        kapasiteKaydet() {
            const db = getDB(); let n = 0; const hatali = [];
            Object.entries(D.taslak).forEach(([id, t]) => {
                const r = db.classrooms.find(x => x.id === id);
                if (!r) { delete D.taslak[id]; return; }
                if (t.kap !== undefined && t.kap !== '' && !(Number(t.kap) >= 1 && Number(t.kap) <= 2000)) { hatali.push(r.name); return; }
                if (t.kap !== undefined) r.capacity = t.kap === '' ? null : Math.round(Number(t.kap));
                if (t.bina !== undefined) r.building = t.bina.trim() || 'Genel';
                delete D.taslak[id]; n++;
            });
            if (n) { kaydet(); if (typeof logAction === 'function') logAction('admin', 'Derslik Kapasitesi', `${n} derslik güncellendi.`); }
            toast(hatali.length ? `Geçersiz sayı: ${hatali.join(', ')}` : (n ? `✅ ${n} derslik kaydedildi.` : 'Değişiklik yok.'), hatali.length ? 'error' : 'success');
            ciz();
        },
        temizle() {
            const db = getDB(), sec = [...document.querySelectorAll('[data-oneri]:checked')].map(x => x.dataset.oneri);
            if (!sec.length) { toast('Hiçbir öneri işaretli değil.', 'error'); return; }
            if (!confirm(`${sec.length} öneri derslik listesine uygulansın mı?\n\nSınav kayıtları değişmez. Sayfayı kapatmadan geri alabilirsiniz.`)) return;
            const once = JSON.parse(JSON.stringify(db.classrooms));
            const s = uygula(db, sec);
            if (!s.ok) { toast(`Uygulanmadı: şu yerler sınavlarla eşleşmez olurdu: ${s.kopan.join(', ')}`, 'error'); return; }
            D.geri = once; kaydet();
            if (typeof logAction === 'function') logAction('admin', 'Derslik Listesi', `${s.sayi} temizlik önerisi uygulandı (${once.length} → ${db.classrooms.length} derslik).`);
            toast(`✅ ${s.sayi} öneri uygulandı.`, 'success'); ciz();
        },
        geriAl() {
            if (!D.geri || !confirm('Derslik listesi temizlikten önceki haline dönsün mü?\n\nTemizlikten sonra girdiğiniz kapasiteler de geri alınır.')) return;
            getDB().classrooms = D.geri; D.geri = null; kaydet(); toast('↩️ Derslik listesi geri alındı.', 'success'); ciz();
        }
    });
});
