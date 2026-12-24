/**
 * 🏫 DERSLİK PLANLAMA YARDIMCILARI (derslik_planlama.js'den sonra yüklenir)
 *   1) "Boş Derslik Bul": gün + saat + süre + kişi sayısı ile boş derslikler, seçileni sınava yazma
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

    const api = { oneriler, uygula, kullanim, bosAra, dersVarMi, dersGunuMu };
    if (typeof document === 'undefined') return api;

    // ------------------------------------------------------------------ Ekran
    const ILK = 16;   // sık kullanılan derslikler; kalanı kapalı bölümde
    const D = { hepsi: false, q: null, sinav: null, secim: new Set(), taslak: {}, geri: null };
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
        const bekleyen = E.getUnplacedOrConflictingExams(db).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
        const secili = D.sinav && (db.exams || []).find(e => String(e.id) === String(D.sinav));
        if (!secili) { D.sinav = null; D.secim.clear(); }
        const s = bosAra(db, { ...q, sinavId: D.sinav });
        [...D.secim].forEach(id => { if (!s.bos.some(b => b.oda.id === id)) D.secim.delete(id); });
        const secilenler = s.bos.filter(b => D.secim.has(b.oda.id));
        const yer = secilenler.reduce((t, b) => t + b.kapasite, 0), bilinmeyen = secilenler.some(b => !(b.kapasite > 0));
        const ilk = (b, i) => i < ILK;
        const satir = (b) => `<label class="dy-oda ${D.secim.has(b.oda.id) ? 'dy-secili' : ''}">
                ${secili ? `<input type="checkbox" ${D.secim.has(b.oda.id) ? 'checked' : ''} onchange="DerslikYardim.sec('${esc(b.oda.id)}', this.checked)">` : ''}
                <span><strong>${esc(b.oda.name)}</strong><small>${b.oda.building && b.oda.building !== 'Genel' ? esc(b.oda.building) + ' · ' : ''}${b.kapasite > 0 ? b.kapasite + ' kişi' : 'kapasite girilmedi'}${b.kadar ? ` · ${b.kadar} saatine kadar boş` : ''}</small></span></label>`;
        kap.innerHTML = `
            <div class="cp-card">
                <div class="dy-form">
                    <label>Tarih<input type="date" id="dy-tarih" class="cp-input" value="${esc(q.tarih)}" onchange="DerslikYardim.ara()"></label>
                    <label>Başlangıç<input type="time" id="dy-saat" class="cp-input" value="${esc(q.saat)}" onchange="DerslikYardim.ara()"></label>
                    <label>Süre (dk)<input type="number" id="dy-sure" class="cp-input" min="15" step="5" value="${q.sure}" onchange="DerslikYardim.ara()"></label>
                    <label>Öğrenci sayısı<input type="number" id="dy-kisi" class="cp-input" min="0" value="${q.kisi || ''}" placeholder="isteğe bağlı" onchange="DerslikYardim.ara()"></label>
                </div>
                ${secili ? `<div class="cp-info-banner dy-sinav">📝 <b>${esc(secili.name)}</b> için derslik seçiyorsunuz${q.sinavKisi ? ` (${q.sinavKisi} öğrenci)` : ''}. Birden fazla derslik işaretleyebilirsiniz.
                    <button type="button" class="btn-secondary" onclick="DerslikYardim.birak()">Vazgeç</button></div>` : ''}
                ${dersVarMi(db, q.tarih) || !dersGunuMu(db, q.tarih) ? '' : `<div class="cp-alert-banner">⚠️ Bu tarih için ders programı yüklü değil. Aşağıda "boş" görünen derslikte <b>ders olabilir</b>.
                    <button type="button" class="btn-secondary" onclick="switchClassroomPlannerTab('blocks')">Ders programını yükle</button></div>`}
                ${s.gunDisi ? `<div class="cp-alert-banner">Bu saat ${s.gunBas}–${s.gunBit} dışında kalıyor; planlama yalnızca bu saatlerde yapılır.</div>` : `
                <h3 class="dy-baslik">${esc(trTarih(q.tarih))}, ${esc(q.saat)}–${E.minsToTime(E.parseTimeToMins(q.saat) + q.sure)}: ${s.bos.length} derslik boş</h3>
                <div class="dy-liste">${s.bos.filter(ilk).map(satir).join('') || '<div class="cp-empty">Uygun boş derslik yok. Saati değiştirin veya öğrenci sayısını silip birden fazla dersliğe bakın.</div>'}</div>
                ${s.bos.length > ILK ? `<details class="cp-katla" ${D.hepsi ? 'open' : ''} ontoggle="DerslikYardim.hepsi(this.open)"><summary>Boş olan diğer ${s.bos.length - s.bos.filter(ilk).length} derslik</summary><div class="dy-liste">${s.bos.filter((x, i) => !ilk(x, i)).map(satir).join('')}</div></details>` : ''}
                ${secili ? `<div class="dy-yaz"><span>${secilenler.length ? `${esc(secilenler.map(b => b.oda.name).join(' + '))}${yer && !bilinmeyen ? ` · toplam ${yer} kişi${q.sinavKisi > yer ? ` <b class="cp-ozet-uyari">(${q.sinavKisi - yer} kişi açıkta kalıyor)</b>` : ''}` : ''}` : 'Derslik işaretleyin'}</span>
                    <button type="button" class="btn-primary" ${secilenler.length ? '' : 'disabled'} onclick="DerslikYardim.sinavaYaz()">Sınava yaz</button></div>` : ''}
                ${s.kucuk.length ? `<details class="cp-katla"><summary>Boş ama ${q.kisi} kişi almayan ${s.kucuk.length} derslik</summary><p class="cp-sub-text">${s.kucuk.map(k => esc(k.oda.name)).join(', ')}</p></details>` : ''}
                ${s.dolu.length ? `<details class="cp-katla"><summary>Dolu ${s.dolu.length} derslik</summary>${s.dolu.map(d => `<p class="cp-sub-text"><b>${esc(d.oda.name)}</b>: ${esc(d.neden)}</p>`).join('')}</details>` : ''}`}
            </div>
            <div class="cp-card" style="margin-top:1rem;">
                <h3>Derslik bekleyen sınavlar (${bekleyen.length})</h3>
                ${bekleyen.length ? bekleyen.map(e => `<div class="dy-bekleyen"><span><strong>${esc(e.name)}</strong><small>${esc(trTarih(e.date))} ${esc(e.time)} · ${esc(e._issue)}${e.location && e.location !== '-' ? ` · yazan: ${esc(e.location)}` : ''}</small></span>
                    <button type="button" class="btn-secondary" onclick="DerslikYardim.sinavSec('${esc(e.id)}')">Derslik bul</button></div>`).join('') : '<p class="cp-sub-text">Önümüzdeki bütün sınavların dersliği belli.</p>'}
            </div>`;
    }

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
        sinavSec(id) {
            const e = getDB().exams.find(x => String(x.id) === String(id));
            if (!e) return;
            D.sinav = e.id; D.secim.clear();
            // Kişi süzgeci boş: kalabalık sınav birden fazla dersliğe bölünebilsin
            D.q = { tarih: e.date, saat: E.minsToTime(E.parseTimeToMins(e.time)), sure: parseInt(e.duration, 10) || 90, kisi: 0, sinavKisi: parseInt(e.capacity, 10) || 0 };
            bulCiz();
            el('cp-tab-bul').scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        sec(id, on) { if (on) D.secim.add(id); else D.secim.delete(id); bulCiz(); },
        hepsi(acik) { D.hepsi = acik; },
        birak() { D.sinav = null; D.secim.clear(); delete D.q.sinavKisi; bulCiz(); },
        sinavaYaz() {
            const db = getDB(), e = db.exams.find(x => String(x.id) === String(D.sinav));
            const yer = [...D.secim].map(id => db.classrooms.find(r => r.id === id)).filter(Boolean).map(r => r.name).join(' + ');
            if (!e || !yer) return;
            const kaydi = e.date !== D.q.tarih || E.parseTimeToMins(e.time) !== E.parseTimeToMins(D.q.saat);
            if (kaydi) { toast('Aradığınız saat sınavın saatiyle aynı değil. Önce sınavın tarihini veya saatini Sınavlar sayfasından değiştirin.', 'error'); return; }
            if (!confirm(`${e.name}\n${trTarih(e.date)} ${e.time}\n\nDerslik "${yer}" olarak yazılsın mı?`)) return;
            updateExam(e.id, { location: yer });
            if (typeof logAction === 'function') logAction('admin', 'Derslik Planlama', `${e.name} (${e.date} ${e.time}) → ${yer}`);
            toast(`✅ ${e.name}: ${yer}`, 'success');
            this.birak(); ciz();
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
