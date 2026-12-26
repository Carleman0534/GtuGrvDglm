/**
 * 📆 KISIT TAKVİMİ (kisit_takvimi.js) — yönetici
 * Kısıtları takvim üzerinde gösterir:
 *   - Ay görünümü: her gün mesai içinde (09:00–17:00) kısıtlı kişi sayısı, özel tarih (izin / rapor) girenler,
 *     o günün sınavları ve resmî tatiller. Güne tıklanınca gün ayrıntısı açılır.
 *   - Hafta görünümü: kişiler × günler; her hücrede kişinin 08:00–20:00 arasındaki kısıt blokları.
 *   - Gün ayrıntısı: kişi kişi zaman çizelgesi, sınav saatleri ve her sınav için o saatte kısıtlı / müsait olanlar.
 * Eşleşme kuralı atamadaki isAvailable ile aynıdır (haftalık gün, tek tarih, tarih aralığı; tüm gün).
 * Zamanı geçip arşive taşınan özel tarihler (DB.kisitArsivi) geçmiş günlerde gösterilir.
 * Haftalık kısıtlar bugünkü haliyle gösterilir (geçmiş haftalarda o gün farklı olabilir; bkz. Kısıt Geçmişi).
 *   - Geçmiş sekmesi: tüm özel tarih kısıtları (etkin + arşiv, kalıcı) ve kısıt değişiklik kaydı (DB.kisitGecmisi:
 *     kim, ne zaman, ne ekledi / kaldırdı); kişiye göre süzülür, CSV olarak indirilir.
 */
(function () {
    'use strict';

    const GUN_KISA = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    const GUN_UZUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
    const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const CIZ_BAS = 8 * 60, CIZ_BIT = 20 * 60;        // çizelge 08:00–20:00
    const MESAI_BAS = 9 * 60, MESAI_BIT = 17 * 60;

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => (typeof window !== 'undefined' && window.DB) ? window.DB : (typeof DB !== 'undefined' ? DB : null);
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };
    const dk = (t) => { const p = String(t || '').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); };
    const saat = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const tarihten = (s) => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
    const tarihYaz = (s) => { const d = tarihten(s); return `${d.getDate()} ${AY[d.getMonth()]} ${d.getFullYear()} ${GUN_UZUN[d.getDay()]}`; };

    /** Kısıtın nedeni okunur metin: kategori etiketi ("📚 Ders") ya da eski serbest metin */
    // Kişinin kendi yazdığı sebep yalnızca yöneticiye gösterilir
    const nedenYaz = (c) => ((c && ((window.KisitNeden && window.KisitNeden.etiket(c.neden)) || c.reason)) || '') + (c && c.aciklama && yonetici() ? `: ${c.aciklama}` : '');

    function kisiKisitlari(ad, db) {
        const etkin = (typeof window.getConstraintsForStaff === 'function' ? window.getConstraintsForStaff(ad) : ((db.constraints || {})[ad])) || [];
        const arsiv = ((db.kisitArsivi || {})[ad]) || [];
        return [...etkin.map(c => ({ c, arsiv: false })), ...arsiv.map(c => ({ c, arsiv: true }))];
    }

    /** Kısıt o güne uyuyor mu? (isAvailable ile aynı kural) */
    function gunUyar(c, tarih) {
        if (!c) return false;
        const d = tarihten(tarih);
        if (c.day !== undefined && c.day !== null && c.day !== '') return parseInt(c.day, 10) === d.getDay();
        if (c.date) {
            const s = String(c.date).trim();
            return s === tarih || (s.length === 5 && s === tarih.slice(5));
        }
        if (c.startDate && c.endDate) return String(c.startDate) <= tarih && tarih <= String(c.endDate);
        return false;
    }
    function aralik(c) {
        const tumGun = c.allDay || (!c.start && !c.end) || (c.start === '00:00' && ['23:59', '24:00', '23:30'].includes(c.end));
        if (tumGun) return { bas: 0, bit: 1440, tumGun: true };
        return { bas: c.start ? dk(c.start) : 0, bit: c.end ? (c.end === '24:00' ? 1440 : dk(c.end)) : 1440, tumGun: false };
    }

    /**
     * Bir günün kısıtları: [{ ad, staffId, parcalar: [{ bas, bit, tumGun, tur: 'haftalik'|'tarih', neden, arsiv }] }]
     * (yalnızca o gün kısıtı olan kişiler, ada göre sıralı)
     */
    function gunKisitlari(tarih, db) {
        db = db || getDB() || {};
        return (db.staff || []).filter(s => s && s.name).map(s => {
            const parcalar = kisiKisitlari(s.name, db).filter(x => gunUyar(x.c, tarih)).map(({ c, arsiv }) => Object.assign(aralik(c), {
                tur: (c.day !== undefined && c.day !== null && c.day !== '') ? 'haftalik' : 'tarih',
                neden: nedenYaz(c), arsiv
            })).sort((a, b) => a.bas - b.bas);
            return { ad: s.name, staffId: s.id, parcalar };
        }).filter(k => k.parcalar.length).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
    }

    function gununSinavlari(tarih, db) {
        db = db || getDB() || {};
        return (db.exams || []).filter(e => e && String(e.date || '').slice(0, 10) === tarih && e.time).map(e => {
            const bas = dk(e.time);
            const sure = parseInt(e.actualDuration || e.duration || e.scheduledDuration, 10) || 60;
            return { id: e.id, ad: e.name || e.courseName || 'Sınav', bas, bit: bas + sure, sure, yer: e.location || e.room || '', taslak: !!e.isDraft, gozetmenler: (e.proctorIds || (e.proctorId != null ? [e.proctorId] : [])).map(String) };
        }).sort((a, b) => a.bas - b.bas);
    }

    /** Gün özeti (ay görünümü için) */
    function gunOzeti(tarih, db) {
        db = db || getDB() || {};
        const k = gunKisitlari(tarih, db);
        const mesaide = k.filter(x => x.parcalar.some(p => p.bit > MESAI_BAS && p.bas < MESAI_BIT));
        const ozel = k.filter(x => x.parcalar.some(p => p.tur === 'tarih')).map(x => x.ad);
        const tatil = typeof window.resmiTatilMi === 'function' ? window.resmiTatilMi(tarihten(tarih)) : null;
        return { tarih, mesaideKisitli: mesaide.length, kisiSayisi: (db.staff || []).length, ozelTarih: ozel, sinavlar: gununSinavlari(tarih, db), tatil: tatil ? (tatil.ad || 'Resmî tatil') : '' };
    }

    /** Bir sınav saatinde kim kısıtlı, kim müsait */
    function sinavDurumu(tarih, sinav, db) {
        db = db || getDB() || {};
        const k = gunKisitlari(tarih, db);
        const kisitli = [], musait = [];
        (db.staff || []).filter(s => s && s.name).forEach(s => {
            const kk = k.find(x => x.ad === s.name);
            const cakisan = kk ? kk.parcalar.filter(p => p.bas < sinav.bit && p.bit > sinav.bas) : [];
            const gorevli = sinav.gozetmenler.includes(String(s.id));
            if (cakisan.length) kisitli.push({ ad: s.name, gorevli, metin: cakisan.map(p => (p.tumGun ? 'tüm gün' : `${saat(p.bas)}–${saat(Math.min(p.bit, 1439))}`) + (p.tur === 'haftalik' ? ' (haftalık)' : ' (özel tarih)')).join(', ') });
            else musait.push({ ad: s.name, gorevli });
        });
        return { kisitli, musait };
    }

    // ------------------------------------------------------------------ Müsaitlik ve riskler
    const havuz = (db) => {
        const tum = (db.staff || []).filter(s => s && s.name);
        return typeof window.getActiveProctorStaff === 'function' ? window.getActiveProctorStaff(tum) : tum;
    };
    const sinavSure = (e) => parseInt(e.actualDuration || e.duration || e.scheduledDuration, 10) || 60;
    const gorevlileri = (e) => (Array.isArray(e.proctorIds) && e.proctorIds.length ? e.proctorIds : (e.proctorId != null ? [e.proctorId] : []))
        .filter(x => x !== null && x !== undefined && x !== '').map(String);

    /**
     * "Şu tarihte, şu saatte sınav olsa kim müsait?" — atamadaki kurallarla:
     * kısıt (isAvailable), aynı saatte başka görev (15 dk ara payı). haricId: o sınavın kendisi (görevlileri sayılmaz).
     * Döner: { musait: [{ad, id, gorevli}], kisitli: [{ad, id, gorevli, metin}], mesgul: [{ad, id, sinav}] }
     */
    function saatDurumu(tarih, basSaat, sure, db, haricId) {
        db = db || getDB() || {};
        const bas = dk(basSaat), bit = bas + (parseInt(sure, 10) || 120);
        const haric = haricId !== undefined && haricId !== null ? (db.exams || []).find(e => e && String(e.id) === String(haricId)) : null;
        const buGorevliler = haric ? gorevlileri(haric) : [];
        const gunK = gunKisitlari(tarih, db);
        const sonuc = { musait: [], kisitli: [], mesgul: [] };
        havuz(db).forEach(s => {
            const id = String(s.id), gorevli = buGorevliler.includes(id);
            let uygun = true;
            if (typeof window.isAvailable === 'function') { try { uygun = window.isAvailable(s.name, tarih, saat(bas), bit - bas); } catch (e) { uygun = true; } }
            if (!uygun) {
                const kk = gunK.find(x => x.ad === s.name);
                const cak = kk ? kk.parcalar.filter(p => !p.arsiv && p.bas < bit && p.bit > bas) : [];
                sonuc.kisitli.push({ ad: s.name, id, gorevli, metin: cak.map(p => (p.tumGun ? 'tüm gün' : `${saat(p.bas)}–${saat(Math.min(p.bit, 1439))}`) + (p.tur === 'haftalik' ? ' (haftalık)' : ' (özel tarih)') + (p.neden ? ` ${p.neden}` : '')).join(', ') });
                return;
            }
            if (!gorevli) {
                const diger = (db.exams || []).find(o => o && (!haric || String(o.id) !== String(haric.id)) && String(o.date || '').slice(0, 10) === tarih && o.time
                    && gorevlileri(o).includes(id) && dk(o.time) < bit + 15 && dk(o.time) + sinavSure(o) + 15 > bas);
                if (diger) { sonuc.mesgul.push({ ad: s.name, id, sinav: `${diger.name || 'Sınav'} ${diger.time}` }); return; }
            }
            sonuc.musait.push({ ad: s.name, id, gorevli });
        });
        const ada = (a, b) => a.ad.localeCompare(b.ad, 'tr');
        sonuc.musait.sort(ada); sonuc.kisitli.sort(ada); sonuc.mesgul.sort(ada);
        return sonuc;
    }

    /** Gün içinde başlangıç saatlerine göre müsait kişi sayısı (08:30–17:00, 30 dk arayla) */
    function gunSaatleri(tarih, sure, db) {
        const l = [];
        for (let m = 8 * 60 + 30; m <= 17 * 60; m += 30) {
            const d = saatDurumu(tarih, saat(m), sure, db);
            l.push({ saat: saat(m), musait: d.musait.length, kisitli: d.kisitli.length, mesgul: d.mesgul.length });
        }
        return l;
    }

    /**
     * Sınavın riski: gereken gözetmen sayısı (requiredProctors ya da atanan sayısı), o saatte müsait olanlar ve yedek.
     * seviye: 'cakisma' (görevli artık kısıtlı) | 'yetersiz' (müsait < gereken) | 'yedeksiz' (yerine geçebilecek kimse yok)
     *       | 'dar' (tek yedek) | 'iyi'
     */
    function sinavRiski(e, db) {
        db = db || getDB() || {};
        const tarih = String(e.date || '').slice(0, 10);
        const d = saatDurumu(tarih, e.time, sinavSure(e), db, e.id);
        const gorevliler = gorevlileri(e);
        const gereken = Math.max(1, parseInt(e.requiredProctors, 10) || gorevliler.length || 1);
        const gorevliKisitli = d.kisitli.filter(x => x.gorevli);
        const yedek = d.musait.filter(x => !x.gorevli).length;
        const seviye = gorevliKisitli.length ? 'cakisma' : d.musait.length < gereken ? 'yetersiz' : yedek === 0 ? 'yedeksiz' : yedek === 1 ? 'dar' : 'iyi';
        return { id: e.id, ad: e.name || 'Sınav', tarih, saat: e.time, sure: sinavSure(e), yer: e.location || '', gereken, atanan: gorevliler.length,
            musait: d.musait.length, yedek, kisitli: d.kisitli.length, mesgul: d.mesgul.length, gorevliKisitli, seviye, durum: d };
    }

    /** Varsayımsal sınavın riski: müsait < gereken → yetersiz; yedek 0 → yedeksiz; 1 → dar; fazlası → iyi */
    function riskSeviyesi(musait, gereken) {
        const g = Math.max(1, parseInt(gereken, 10) || 1);
        return musait < g ? 'yetersiz' : musait === g ? 'yedeksiz' : musait === g + 1 ? 'dar' : 'iyi';
    }

    /**
     * 🗺️ Planlama haritası: henüz girilmemiş bir sınav hangi gün / saatte konursa kaç gözetmen müsait?
     * ayar: { bas: 'YYYY-AA-GG', gun: gün sayısı, sure: dk, gereken: gözetmen sayısı, haftaSonu: bool }
     * Döner: { saatler: ['08:30', ...], gunler: [{ tarih, tatil, hucreler: [{ saat, musait, kisitli, mesgul, seviye }] }], enIyi: [...] }
     * Kısıtlar bugünkü haliyle; girilmiş sınavların görevlileri o saatte meşgul sayılır.
     */
    function planHaritasi(db, ayar) {
        db = db || getDB() || {};
        const a = Object.assign({ bas: bugun(), gun: 28, sure: 120, gereken: 2, haftaSonu: false }, ayar || {});
        const saatler = [];
        for (let m = 8 * 60 + 30; m <= 17 * 60; m += 30) saatler.push(saat(m));
        const gunler = [];
        const d = tarihten(a.bas);
        for (let i = 0; i < Math.min(90, Math.max(1, parseInt(a.gun, 10) || 28)); i++, d.setDate(d.getDate() + 1)) {
            if (!a.haftaSonu && (d.getDay() === 0 || d.getDay() === 6)) continue;
            const t = ymd(d);
            const tatil = typeof window.resmiTatilMi === 'function' ? window.resmiTatilMi(tarihten(t)) : null;
            const hucreler = saatler.map(sa => {
                const x = saatDurumu(t, sa, a.sure, db);
                return { saat: sa, musait: x.musait.length, kisitli: x.kisitli.length, mesgul: x.mesgul.length, seviye: riskSeviyesi(x.musait.length, a.gereken) };
            });
            gunler.push({ tarih: t, tatil: tatil ? (tatil.ad || 'Resmî tatil') : '', hucreler });
        }
        const enIyi = gunler.filter(g => !g.tatil).flatMap(g => g.hucreler.map(h => Object.assign({ tarih: g.tarih }, h)))
            .sort((x, y) => y.musait - x.musait || x.tarih.localeCompare(y.tarih) || x.saat.localeCompare(y.saat)).slice(0, 8);
        return { ayar: a, saatler, gunler, enIyi };
    }

    /** Bugünden itibaren (taslak olmayan) sınavların riskleri; riskliler önce, sonra tarihe göre */
    function yaklasanRiskler(db, gun) {
        db = db || getDB() || {};
        const bas = bugun(), son = gun ? ymd(new Date(Date.now() + gun * 86400000)) : '9999-12-31';
        const SIRA = { cakisma: 0, yetersiz: 1, yedeksiz: 2, dar: 3, iyi: 4 };
        return (db.exams || []).filter(e => e && !e.isDraft && e.time && String(e.date || '').slice(0, 10) >= bas && String(e.date || '').slice(0, 10) <= son)
            .map(e => sinavRiski(e, db))
            .sort((a, b) => SIRA[a.seviye] - SIRA[b.seviye] || a.tarih.localeCompare(b.tarih) || a.saat.localeCompare(b.saat));
    }

    // ------------------------------------------------------------------ Kısıt yüzünden kayan görevler
    /**
     * Atama gerekçesinden (exam.atamaGerekce[gözetmenId].l): sıralamada atanan kişiden önde olduğu hâlde
     * o saatte kısıtı olduğu için görevi alamayanlar. Her sınavda kişi başına bir kez sayılır.
     * Döner: [{ sinavId, sinav, tarih, saat, puan, alanlar: [ad], atlananlar: [{ ad, metin }] }] (en yeni önce)
     */
    function kayanGorevler(db) {
        db = db || getDB() || {};
        const ad = new Map((db.staff || []).filter(Boolean).map(s => [String(s.id), s.name]));
        const liste = [];
        (db.exams || []).forEach(e => {
            if (!e || !e.atamaGerekce || typeof e.atamaGerekce !== 'object') return;
            const atlanan = new Map(), alanlar = new Set();
            Object.keys(e.atamaGerekce).forEach(pid => {
                const g = e.atamaGerekce[pid];
                if (!g || !Array.isArray(g.l) || typeof g.sk !== 'number') return;
                g.l.forEach(r => {
                    if (!Array.isArray(r) || r[1] !== 'k' || !(Number(r[2]) < g.sk - 0.005)) return;
                    const kim = ad.get(String(r[0]));
                    if (!kim) return;
                    alanlar.add(ad.get(String(pid)) || String(pid));
                    if (!atlanan.has(kim)) atlanan.set(kim, r[4] || '');
                });
            });
            if (!atlanan.size) return;
            liste.push({ sinavId: e.id, sinav: e.name || 'Sınav', tarih: String(e.date || '').slice(0, 10), saat: e.time || '', puan: Number(e.score) || 0,
                alanlar: [...alanlar], atlananlar: [...atlanan].map(([a, metin]) => ({ ad: a, metin })) });
        });
        return liste.sort((a, b) => (b.tarih + b.saat).localeCompare(a.tarih + a.saat));
    }

    // ------------------------------------------------------------------ Geçmiş (kalıcı kayıtlar)
    const GUN_ADI = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
    const tYaz = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : String(s || ''); };
    function kisitMetni(c) {
        const sa = (c.allDay || (!c.start && !c.end)) ? 'tüm gün' : `${c.start || '00:00'}–${c.end || '23:59'}`;
        if (c.day !== undefined && c.day !== null && c.day !== '') return `Her ${GUN_ADI[parseInt(c.day, 10)] || '?'} ${sa}`;
        if (c.startDate) return `${tYaz(c.startDate)} – ${tYaz(c.endDate)} ${sa}`;
        if (c.date) return `${tYaz(c.date)} ${sa}`;
        return sa;
    }

    /** Tüm özel tarih kısıtları (etkin + arşiv), en yeni tarih önce: [{ ad, bas, bit, saat, neden, durum }] */
    function ozelTarihKayitlari(db, ad) {
        db = db || getDB() || {};
        const bugunS = bugun();
        const adlar = new Set([...Object.keys(db.constraints || {}), ...Object.keys(db.kisitArsivi || {})]);
        const liste = [];
        adlar.forEach(n => {
            if (ad && n !== ad) return;
            [['etkin', (db.constraints || {})[n]], ['arsiv', (db.kisitArsivi || {})[n]]].forEach(([kaynak, l]) => (l || []).forEach(c => {
                if (!c || (c.day !== undefined && c.day !== null && c.day !== '')) return;
                const bas = String(c.startDate || c.date || ''), bit = String(c.endDate || c.date || '');
                if (!bas) return;
                liste.push({ ad: n, bas, bit, saat: (c.allDay || (!c.start && !c.end)) ? 'tüm gün' : `${c.start || '00:00'}–${c.end || '23:59'}`,
                    neden: nedenYaz(c), durum: kaynak === 'arsiv' || bit < bugunS ? 'geçmiş' : (bas <= bugunS ? 'sürüyor' : 'gelecek') });
            }));
        });
        // Aynı kayıt hem etkin hem arşivde olabilir (taşıma sırasında): bir kez göster
        const gorulen = new Set();
        return liste.filter(x => { const k = [x.ad, x.bas, x.bit, x.saat].join('|'); if (gorulen.has(k)) return false; gorulen.add(k); return true; })
            .sort((a, b) => b.bas.localeCompare(a.bas) || a.ad.localeCompare(b.ad, 'tr'));
    }

    /** Kısıt değişiklik kaydı (en yeni önce) */
    function degisiklikKaydi(db, ad) {
        db = db || getDB() || {};
        return (Array.isArray(db.kisitGecmisi) ? db.kisitGecmisi : []).filter(k => k && (!ad || k.ad === ad))
            .slice().sort((a, b) => String(b.t).localeCompare(String(a.t)));
    }

    function csvIndir(dosya, satirlar) {
        const hucre = (v) => { const s = String(v == null ? '' : v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
        const metin = '\ufeff' + satirlar.map(r => r.map(hucre).join(';')).join('\r\n');   // Excel (Türkçe) için ; ve BOM
        const blob = new Blob([metin], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = dosya;
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function ozelCsv() {
        const l = ozelTarihKayitlari(getDB(), D.kisi);
        csvIndir(`ozel_tarih_kisitlari${D.kisi ? '_' + D.kisi.replace(/\s+/g, '_') : ''}.csv`,
            [['Kişi', 'Başlangıç', 'Bitiş', 'Saat', 'Neden', 'Durum'], ...l.map(x => [x.ad, tYaz(x.bas), tYaz(x.bit), x.saat, x.neden, x.durum])]);
    }
    function gecmisCsv() {
        const l = degisiklikKaydi(getDB(), D.kisi);
        const zaman = (t) => { const d = new Date(t); return isNaN(d) ? t : `${tYaz(ymd(d))} ${saat(d.getHours() * 60 + d.getMinutes())}`; };
        const satirlar = [['Zaman', 'Kişi', 'İşlem', 'Yapan', 'Değişiklik', 'Kısıt', 'Neden']];
        l.forEach(k => {
            (k.eklenen || []).forEach(c => satirlar.push([zaman(k.t), k.ad, k.islem, k.kim, 'eklendi', kisitMetni(c), nedenYaz(c)]));
            (k.cikarilan || []).forEach(c => satirlar.push([zaman(k.t), k.ad, k.islem, k.kim, 'kaldırıldı', kisitMetni(c), nedenYaz(c)]));
        });
        csvIndir(`kisit_degisiklik_kaydi${D.kisi ? '_' + D.kisi.replace(/\s+/g, '_') : ''}.csv`, satirlar);
    }

    /**
     * Kişi başı kısıt istatistiği (yalnızca kadrodakiler):
     *   haftalikSaat: bugünkü haftalık kısıtların mesai içi (09–17) etkin saati (kota hesabıyla aynı)
     *   haftalikAdet: haftalık kısıt sayısı · ozelAdet: özel tarih kısıt sayısı (etkin + arşiv)
     *   ozelGun: özel tarihlerle kapanan farklı gün sayısı (hafta içi) · donemGun: bu dönemde (Güz/Bahar)
     *   girisSayisi: kaç ayrı kez kısıt ekledi (kayıt) · eklenen / cikarilan: toplam eklenen / kaldırılan kısıt
     */
    function kisiIstatistikleri(db) {
        db = db || getDB() || {};
        const kayit = Array.isArray(db.kisitGecmisi) ? db.kisitGecmisi : [];
        const haftalikMi = (c) => c && c.day !== undefined && c.day !== null && c.day !== '';
        const kayan = kayanGorevler(db);
        return (db.staff || []).filter(s => s && s.name).map(s => {
            const ad = s.name;
            const etkin = ((db.constraints || {})[ad]) || [];
            const arsiv = ((db.kisitArsivi || {})[ad]) || [];
            const haftalik = etkin.filter(haftalikMi);
            const ozel = [].concat(etkin, arsiv).filter(c => c && !haftalikMi(c) && (c.date || c.startDate));
            const gunler = new Set();
            ozel.forEach(c => {
                const bas = String(c.startDate || c.date), bit = String(c.endDate || c.date || bas);
                if (bas.length !== 10) return;
                const d = new Date(bas + 'T12:00:00'), son = new Date((bit.length === 10 ? bit : bas) + 'T12:00:00');
                for (let i = 0; d <= son && i < 400; i++, d.setDate(d.getDate() + 1)) if (d.getDay() !== 0 && d.getDay() !== 6) gunler.add(ymd(d));
            });
            const dk = typeof mesaiEtkinKisitDakika === 'function' ? mesaiEtkinKisitDakika(haftalik) : 0;
            const donem = typeof ozelGunDonemDurumu === 'function' ? ozelGunDonemDurumu(ad, new Date()) : null;
            const benim = kayit.filter(k => k && k.ad === ad);
            const kaydi = kayan.filter(x => x.atlananlar.some(a => a.ad === ad));
            return {
                ad,
                haftalikSaat: Math.round(dk / 6) / 10,
                haftalikAdet: haftalik.length,
                ozelAdet: ozel.length,
                ozelGun: gunler.size,
                donemGun: donem ? donem.kullanilan : null,
                donemAd: donem ? donem.ad : '',
                girisSayisi: benim.filter(k => (k.eklenen || []).length).length,
                eklenen: benim.reduce((t, k) => t + (k.eklenen || []).length, 0),
                cikarilan: benim.reduce((t, k) => t + (k.cikarilan || []).length, 0),
                kayanGorev: kaydi.length,
                kayanPuan: Math.round(kaydi.reduce((t, x) => t + x.puan, 0) * 10) / 10,
                devralinan: kayan.filter(x => x.alanlar.includes(ad)).length
            };
        });
    }

    const SUTUNLAR = [
        ['ad', 'Kişi'], ['haftalikSaat', 'Haftalık mesai içi kısıt'], ['haftalikAdet', 'Haftalık kısıt sayısı'],
        ['ozelAdet', 'Özel tarih kısıt sayısı'], ['ozelGun', 'Özel tarihle kapanan gün'], ['donemGun', 'Bu dönem (gün)'],
        ['girisSayisi', 'Kaç kez kısıt girdi'], ['eklenen', 'Eklenen kısıt'], ['cikarilan', 'Kaldırılan kısıt'],
        ['kayanGorev', 'Kısıtı yüzünden kaçan görev'], ['kayanPuan', 'Kaçan görevlerin puanı'], ['devralinan', 'Başkasının kısıtı yüzünden aldığı']
    ];
    function istatistikSirala(liste) {
        const k = D.sirala || 'haftalikSaat', yon = D.siralaYon || -1;
        return liste.slice().sort((a, b) => {
            if (k === 'ad') return yon * -1 * a.ad.localeCompare(b.ad, 'tr');
            return yon * ((a[k] || 0) - (b[k] || 0)) || a.ad.localeCompare(b.ad, 'tr');
        });
    }
    function sirala(k) {
        if (D.sirala === k) D.siralaYon = -(D.siralaYon || -1);
        else { D.sirala = k; D.siralaYon = k === 'ad' ? 1 : -1; }
        ciz();
    }
    function istatistikCsv() {
        const l = istatistikSirala(kisiIstatistikleri(getDB()));
        csvIndir('kisi_bazli_kisit_istatistigi.csv', [SUTUNLAR.map(x => x[1]), ...l.map(x => SUTUNLAR.map(([k]) => k === 'haftalikSaat' || k === 'kayanPuan' ? String(x[k]).replace('.', ',') : x[k] == null ? '' : x[k]))]);
    }
    function istatistikHtml(db) {
        const l = istatistikSirala(kisiIstatistikleri(db));
        const enCok = {};
        SUTUNLAR.slice(1).forEach(([k]) => { const m = Math.max(0, ...l.map(x => x[k] || 0)); enCok[k] = m > 0 ? m : null; });
        const ok = (k) => D.sirala === k || (!D.sirala && k === 'haftalikSaat') ? ((D.siralaYon || -1) < 0 ? ' ▼' : ' ▲') : '';
        const ilk = Array.isArray(db.kisitGecmisi) && db.kisitGecmisi.length ? db.kisitGecmisi.reduce((m, k) => (k && k.t < m ? k.t : m), db.kisitGecmisi[0].t) : null;
        const hucre = (x, k) => {
            const v = x[k];
            const metin = v == null ? '–' : k === 'haftalikSaat' ? `${String(v).replace('.', ',')} sa` : k === 'kayanPuan' ? String(v).replace('.', ',') : v;
            return `<td class="kt-sayi${enCok[k] !== null && v === enCok[k] ? ' kt-en-cok' : ''}">${metin}</td>`;
        };
        const donemAd = (l.find(x => x.donemAd) || {}).donemAd;
        return `<div class="kt-gecmis-bas"><h4>📊 Kişi bazında kısıtlar</h4><button type="button" class="btn-secondary kt-csv" onclick="KisitTakvimi.istatistikCsv()">⬇️ CSV</button></div>
            <p class="kt-alt">Sütun başlığına tıklayarak sıralayın; her sütunda en yüksek değer vurgulanır. Haftalık saat, bugünkü haftalık kısıtların 09:00–17:00 içinde kapattığı süredir (40 saat üzerinden).${donemAd ? ` "Bu dönem": ${esc(donemAd)} içindeki hafta içi özel tarih günleri.` : ''} "Kaç kez kısıt girdi" ve eklenen / kaldırılan sayıları değişiklik kaydından sayılır${ilk ? ` (kayıt ${esc(tYaz(String(ilk).slice(0, 10)))} tarihinde başladı; öncesi sayılmaz)` : ''}. Kaçan / alınan görevler sınavların atama gerekçesinden sayılır (aşağıdaki 🔀 listesi).</p>
            <div class="kt-tablo-kap"><table class="kt-tablo kt-istatistik"><thead><tr>${SUTUNLAR.map(([k, b]) => `<th${k === 'ad' ? '' : ' class="kt-sayi"'}><button type="button" class="kt-sirala" onclick="KisitTakvimi.sirala('${k}')">${esc(b)}${ok(k)}</button></th>`).join('')}</tr></thead><tbody>
            ${l.map(x => `<tr class="${x.ad === D.kisi ? 'kt-secili-satir' : ''}"><td><button type="button" class="kt-kisi-link" onclick="KisitTakvimi.kisiSec(${esc(JSON.stringify(x.ad))})" title="Yalnızca bu kişinin geçmişini göster">${esc(x.ad)}</button></td>${SUTUNLAR.slice(1).map(([k]) => hucre(x, k)).join('')}</tr>`).join('') || `<tr><td colspan="${SUTUNLAR.length}" class="kt-alt">Kayıt yok.</td></tr>`}
            </tbody></table></div>`;
    }

    function gecmisHtml(db) {
        const oz = ozelTarihKayitlari(db, D.kisi);
        const kayit = degisiklikKaydi(db, D.kisi);
        const zaman = (t) => { const d = new Date(t); return isNaN(d) ? esc(t) : `${tYaz(ymd(d))} ${saat(d.getHours() * 60 + d.getMinutes())}`; };
        const ilkKayit = kayit.length ? kayit[kayit.length - 1].t : null;
        const kayan = kayanGorevler(db).filter(x => !D.kisi || x.alanlar.includes(D.kisi) || x.atlananlar.some(a => a.ad === D.kisi));
        const listeler = {};
        Object.keys(db.constraints || {}).forEach(a => { if (!D.kisi || a === D.kisi) listeler[a] = [].concat(db.constraints[a] || []); });
        Object.keys(db.kisitArsivi || {}).forEach(a => { if (!D.kisi || a === D.kisi) listeler[a] = (listeler[a] || []).concat(db.kisitArsivi[a] || []); });
        const dag = window.KisitNeden ? window.KisitNeden.dagilim(listeler) : [];
        const dagTop = dag.reduce((t, x) => t + x.adet, 0) || 1;
        return `<div class="kt-gecmis">
            ${istatistikHtml(db)}
            <div class="kt-gecmis-bas" style="margin-top:1.1rem;"><h4>🔀 Kısıt yüzünden kaçan görevler (${kayan.length} sınav)</h4></div>
            <p class="kt-alt">Atama anında sıralamada görevi alan kişiden önde olduğu hâlde o saatte kısıtı olduğu için atlananlar. Atama gerekçesi kaydı olan görevlerden sayılır (otomatik, yönetici, takas ve dengeleme atamaları).</p>
            <div class="kt-tablo-kap"><table class="kt-tablo"><thead><tr><th>Tarih</th><th>Sınav</th><th class="kt-sayi">Puan</th><th>Atlananlar (kısıtı)</th><th>Görevi alan</th></tr></thead><tbody>
            ${kayan.map(x => `<tr><td style="white-space:nowrap;">${esc(tYaz(x.tarih))} ${esc(x.saat)}</td><td>${esc(x.sinav)}</td><td class="kt-sayi">${String(x.puan).replace('.', ',')}</td><td>${x.atlananlar.map(a => `<div${a.ad === D.kisi ? ' class="kt-en-cok"' : ''}>${esc(a.ad)}${a.metin ? ` <span class="kt-alt">${esc(a.metin)}</span>` : ''}</div>`).join('')}</td><td>${x.alanlar.map(a => `<div${a === D.kisi ? ' class="kt-en-cok"' : ''}>${esc(a)}</div>`).join('')}</td></tr>`).join('') || '<tr><td colspan="5" class="kt-alt">Kayıt yok.</td></tr>'}
            </tbody></table></div>
            <div class="kt-gecmis-bas" style="margin-top:1.1rem;"><h4>🏷️ Kısıt nedenleri</h4></div>
            <p class="kt-alt">Etkin ve arşivdeki kısıtlar. Neden, kısıt girilirken seçilir (bu özellikten önce girilenler "Belirtilmemiş" görünür).</p>
            <div class="kt-neden-dag">${dag.map(x => `<div class="kt-neden-satir"><span class="kt-neden-ad">${x.simge} ${esc(x.ad)}</span><span class="kt-saat-bar"><i style="width:${(x.adet / dagTop * 100).toFixed(0)}%"></i></span><b>${x.adet}</b><span class="kt-alt">${x.kisi} kişi</span></div>`).join('') || '<p class="kt-alt">Kayıt yok.</p>'}</div>
            <div class="kt-gecmis-bas" style="margin-top:1.1rem;"><h4>📅 Özel tarih kısıtları (${oz.length})</h4><button type="button" class="btn-secondary kt-csv" onclick="KisitTakvimi.ozelCsv()">⬇️ CSV</button></div>
            <p class="kt-alt">Zamanı geçen özel tarihler silinmez, arşivde kalıcı olarak durur.</p>
            <div class="kt-tablo-kap"><table class="kt-tablo"><thead><tr><th>Kişi</th><th>Tarih</th><th>Saat</th><th>Neden</th><th>Durum</th></tr></thead><tbody>
            ${oz.map(x => `<tr><td>${esc(x.ad)}</td><td>${esc(tYaz(x.bas))}${x.bit !== x.bas ? ` – ${esc(tYaz(x.bit))}` : ''}</td><td>${esc(x.saat)}</td><td>${esc(x.neden)}</td><td><span class="kt-durum kt-d-${x.durum === 'geçmiş' ? 'gecmis' : x.durum === 'sürüyor' ? 'suruyor' : 'gelecek'}">${esc(x.durum)}</span></td></tr>`).join('') || '<tr><td colspan="5" class="kt-alt">Kayıt yok.</td></tr>'}
            </tbody></table></div>
            <div class="kt-gecmis-bas" style="margin-top:1.1rem;"><h4>📜 Değişiklik kaydı (${kayit.length})</h4><button type="button" class="btn-secondary kt-csv" onclick="KisitTakvimi.gecmisCsv()">⬇️ CSV</button></div>
            <p class="kt-alt">Her ekleme, silme ve düzenleme kimin yaptığıyla birlikte kalıcı olarak saklanır${ilkKayit ? ` (ilk kayıt: ${zaman(ilkKayit)})` : ''}. Silinen ya da iptal edilen kısıtlar burada görünür.</p>
            <div class="kt-tablo-kap"><table class="kt-tablo"><thead><tr><th>Zaman</th><th>Kişi</th><th>İşlem</th><th>Değişiklik</th></tr></thead><tbody>
            ${kayit.map(k => `<tr><td style="white-space:nowrap;">${zaman(k.t)}</td><td>${esc(k.ad)}</td><td>${esc(k.islem)}${k.kim && k.kim !== k.ad ? ` <span class="kt-alt">(${esc(k.kim)})</span>` : ''}</td><td>
                ${(k.eklenen || []).map(c => `<div class="kt-ekle">＋ ${esc(kisitMetni(c))}${nedenYaz(c) ? ` · ${esc(nedenYaz(c))}` : ''}</div>`).join('')}
                ${(k.cikarilan || []).map(c => `<div class="kt-cikar">− ${esc(kisitMetni(c))}${nedenYaz(c) ? ` · ${esc(nedenYaz(c))}` : ''}</div>`).join('')}</td></tr>`).join('') || '<tr><td colspan="4" class="kt-alt">Kayıt yok.</td></tr>'}
            </tbody></table></div></div>`;
    }

    // ------------------------------------------------------------------ Durum
    const D = { gorunum: 'ay', odak: null, secili: null, kisi: '', risk: { tarih: null, saat: '10:00', sure: 120, gereken: 2 }, riskTum: false,
        plan: { bas: null, gun: 28, haftaSonu: false } };

    function bugun() { return ymd(new Date()); }
    function pazartesi(tarih) { const d = tarihten(tarih); const g = (d.getDay() + 6) % 7; d.setDate(d.getDate() - g); return d; }

    // ------------------------------------------------------------------ Çizim
    function blokHtml(p, sinif) {
        const bas = Math.max(CIZ_BAS, p.bas), bit = Math.min(CIZ_BIT, p.bit);
        if (bit <= bas) return '';
        const sol = (bas - CIZ_BAS) / (CIZ_BIT - CIZ_BAS) * 100, gen = (bit - bas) / (CIZ_BIT - CIZ_BAS) * 100;
        const baslik = `${p.tumGun ? 'Tüm gün' : `${saat(p.bas)}–${saat(Math.min(p.bit, 1439))}`} · ${p.tur === 'haftalik' ? 'haftalık' : 'özel tarih'}${p.arsiv ? ' (arşiv)' : ''}${p.neden ? ' · ' + p.neden : ''}`;
        return `<span class="kt-blok ${sinif || ''} kt-${p.tur}${p.arsiv ? ' kt-arsiv' : ''}" style="left:${sol}%;width:${gen}%" title="${esc(baslik)}"></span>`;
    }
    function sinavBantHtml(s) {
        const bas = Math.max(CIZ_BAS, s.bas), bit = Math.min(CIZ_BIT, s.bit);
        if (bit <= bas) return '';
        return `<span class="kt-sinav-bant${s.taslak ? ' taslak' : ''}" style="left:${(bas - CIZ_BAS) / (CIZ_BIT - CIZ_BAS) * 100}%;width:${(bit - bas) / (CIZ_BIT - CIZ_BAS) * 100}%" title="${esc(`${saat(s.bas)}–${saat(s.bit)} ${s.ad}`)}"></span>`;
    }
    function eksenHtml() {
        let h = '';
        for (let m = CIZ_BAS; m <= CIZ_BIT; m += 120) h += `<span style="left:${(m - CIZ_BAS) / (CIZ_BIT - CIZ_BAS) * 100}%">${saat(m)}</span>`;
        return `<div class="kt-eksen">${h}</div>`;
    }

    /** Gelecekteki bir günde riskli (⛔ / 🔴 / 🟠) sınav sayısı */
    const _riskOnbellek = new Map();
    function riskSayisi(t, db) {
        if (t < bugun()) return 0;
        if (_riskOnbellek.has(t)) return _riskOnbellek.get(t);
        const n = (db.exams || []).filter(e => e && !e.isDraft && e.time && String(e.date || '').slice(0, 10) === t).map(e => sinavRiski(e, db)).filter(riskliMi).length;
        _riskOnbellek.set(t, n);
        return n;
    }

    function ayHtml(db) {
        _riskOnbellek.clear();
        const o = tarihten(D.odak);
        const ilk = new Date(o.getFullYear(), o.getMonth(), 1);
        const bas = pazartesi(ymd(ilk));
        const hucreler = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(bas); d.setDate(bas.getDate() + i);
            if (i >= 35 && d.getMonth() !== o.getMonth()) break;
            const t = ymd(d);
            const oz = gunOzeti(t, db);
            const kisiFiltre = D.kisi ? gunKisitlari(t, db).find(x => x.ad === D.kisi) : null;
            const oran = oz.kisiSayisi ? oz.mesaideKisitli / oz.kisiSayisi : 0;
            const hs = d.getDay() === 0 || d.getDay() === 6;
            const ozel = oz.ozelTarih.slice(0, 3).map(a => `<span class="kt-cip">${esc(a.split(' ')[0])}</span>`).join('') + (oz.ozelTarih.length > 3 ? `<span class="kt-cip">+${oz.ozelTarih.length - 3}</span>` : '');
            hucreler.push(`<button type="button" class="kt-gun${d.getMonth() !== o.getMonth() ? ' disari' : ''}${t === bugun() ? ' bugun' : ''}${t === D.secili ? ' secili' : ''}${hs ? ' haftasonu' : ''}${oz.tatil ? ' tatil' : ''}" style="--yogun:${hs ? 0 : oran.toFixed(2)}" onclick="KisitTakvimi.gunSec('${t}')" title="${esc(`${tarihYaz(t)} · mesaide kısıtlı ${oz.mesaideKisitli}/${oz.kisiSayisi}`)}">
                <span class="kt-gun-no">${d.getDate()}</span>
                ${oz.tatil ? `<span class="kt-tatil">🎌 ${esc(oz.tatil)}</span>` : ''}
                ${D.kisi
                    ? (kisiFiltre ? `<span class="kt-kisi-satir">${kisiFiltre.parcalar.map(p => p.tumGun ? 'tüm gün' : `${saat(p.bas)}–${saat(Math.min(p.bit, 1439))}`).join(', ')}</span>` : '')
                    : (!hs && oz.mesaideKisitli ? `<span class="kt-sayi">👥 ${oz.mesaideKisitli}/${oz.kisiSayisi} kısıtlı</span>` : '')}
                ${!D.kisi && ozel ? `<span class="kt-cipler" title="${esc('Özel tarih: ' + oz.ozelTarih.join(', '))}">📅 ${ozel}</span>` : ''}
                ${oz.sinavlar.length ? `<span class="kt-sinav-sayi">📝 ${oz.sinavlar.length} sınav${riskSayisi(t, db) ? ` · <b class="kt-risk-say" title="Riskli sınav: görevli kısıtlı, müsait yetersiz ya da yedek yok">⚠️ ${riskSayisi(t, db)}</b>` : ''}</span>` : ''}
            </button>`);
        }
        return `<div class="kt-ay"><div class="kt-ay-bas">${[1, 2, 3, 4, 5, 6, 0].map(g => `<span>${GUN_KISA[g]}</span>`).join('')}</div><div class="kt-ay-izgara">${hucreler.join('')}</div></div>`;
    }

    function haftaHtml(db) {
        const pzt = pazartesi(D.odak);
        const gunler = [...Array(7)].map((_, i) => { const d = new Date(pzt); d.setDate(pzt.getDate() + i); return ymd(d); });
        const gunKisit = gunler.map(t => gunKisitlari(t, db));
        const sinavlar = gunler.map(t => gununSinavlari(t, db));
        const kisiler = (db.staff || []).filter(s => s && s.name && (!D.kisi || s.name === D.kisi)).map(s => s.name).sort((a, b) => a.localeCompare(b, 'tr'));
        const bas = `<div class="kt-hafta-satir kt-hafta-bas"><span class="kt-hafta-ad">Kişi</span>${gunler.map((t, i) => {
            const d = tarihten(t);
            return `<button type="button" class="kt-hafta-gun${t === bugun() ? ' bugun' : ''}" onclick="KisitTakvimi.gunSec('${t}')">${GUN_KISA[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}<span class="kt-hafta-zaman">${sinavlar[i].map(sinavBantHtml).join('')}</span></button>`;
        }).join('')}</div>`;
        const satirlar = kisiler.map(ad => `<div class="kt-hafta-satir"><span class="kt-hafta-ad" title="${esc(ad)}">${esc(ad)}</span>${gunler.map((t, i) => {
            const k = gunKisit[i].find(x => x.ad === ad);
            return `<span class="kt-hafta-hucre">${sinavlar[i].map(sinavBantHtml).join('')}${k ? k.parcalar.map(p => blokHtml(p)).join('') : ''}</span>`;
        }).join('')}</div>`).join('');
        return `<div class="kt-hafta"><div class="kt-hafta-eksen"><span class="kt-hafta-ad"></span>${gunler.map(() => `<span class="kt-hafta-hucre kt-eksen-kap">${eksenHtml()}</span>`).join('')}</div>${bas}${satirlar}</div>`;
    }

    function gunAyrintiHtml(db) {
        if (!D.secili) return `<p class="kt-ipucu">Ayrıntı için bir güne tıklayın: kimin hangi saatte kısıtlı olduğu, o günün sınavları ve her sınav için müsait olanlar.</p>`;
        const t = D.secili;
        const k = gunKisitlari(t, db);
        const sinavlar = gununSinavlari(t, db);
        const oz = gunOzeti(t, db);
        const kisiler = (db.staff || []).filter(s => s && s.name && (!D.kisi || s.name === D.kisi)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
        const satirlar = kisiler.map(s => {
            const kk = k.find(x => x.ad === s.name);
            const ozet = kk ? kk.parcalar.map(p => `${p.tumGun ? 'tüm gün' : `${saat(p.bas)}–${saat(Math.min(p.bit, 1439))}`}${p.tur === 'tarih' ? ' 📅' : ''}${p.neden ? ` (${esc(p.neden)})` : ''}`).join(', ') : '<span class="kt-serbest">kısıt yok</span>';
            return `<div class="kt-cizelge-satir"><span class="kt-cizelge-ad">${esc(s.name)}</span><span class="kt-cizelge-zaman">${sinavlar.map(sinavBantHtml).join('')}${kk ? kk.parcalar.map(p => blokHtml(p)).join('') : ''}</span><span class="kt-cizelge-ozet">${ozet}</span></div>`;
        }).join('');
        const sinavListe = sinavlar.length ? sinavlar.map(s => {
            const d = sinavDurumu(t, s, db);
            const ex = t >= bugun() && !s.taslak ? (db.exams || []).find(e => e && String(e.id) === String(s.id)) : null;
            const rz = ex ? riskRozet(sinavRiski(ex, db)) : '';
            const ad = (x) => `${esc(x.ad)}${x.gorevli ? ' <b title="Bu sınavda görevli">★</b>' : ''}`;
            return `<details class="kt-sinav" ${sinavlar.length <= 3 ? 'open' : ''}><summary><b>${saat(s.bas)}–${saat(s.bit)}</b> ${esc(s.ad)}${s.yer ? ` · ${esc(s.yer)}` : ''}${s.taslak ? ' <span class="kt-taslak">taslak</span>' : ''} <span class="kt-alt">· kısıtlı ${d.kisitli.length}, müsait ${d.musait.length}</span> ${rz}</summary>
                <div class="kt-sinav-govde"><div><h5>⛔ O saatte kısıtlı (${d.kisitli.length})</h5><ul>${d.kisitli.map(x => `<li>${ad(x)} <span class="kt-alt">${esc(x.metin)}</span></li>`).join('') || '<li class="kt-alt">yok</li>'}</ul></div>
                <div><h5>✅ Müsait (${d.musait.length})</h5><ul>${d.musait.map(x => `<li>${ad(x)}</li>`).join('') || '<li class="kt-alt">yok</li>'}</ul></div></div></details>`;
        }).join('') : '<p class="kt-alt">Bu gün sınav yok.</p>';
        return `<div class="kt-ayrinti">
            <h4>${esc(tarihYaz(t))}${oz.tatil ? ` · 🎌 ${esc(oz.tatil)}` : ''} <span class="kt-alt">· mesaide kısıtlı ${oz.mesaideKisitli} / ${oz.kisiSayisi}</span></h4>
            <div class="kt-cizelge">${`<div class="kt-cizelge-satir kt-cizelge-eksen"><span class="kt-cizelge-ad"></span><span class="kt-cizelge-zaman kt-eksen-kap">${eksenHtml()}</span><span class="kt-cizelge-ozet"></span></div>`}${satirlar}</div>
            <h4 style="margin-top:1rem;">📝 Sınavlar <button type="button" class="btn-secondary kt-csv" onclick="KisitTakvimi.riskSinav('${t}')" title="Bu güne sınav koysam hangi saatte kaç kişi müsait?">🧪 Bu güne sınav koysam</button></h4>${sinavListe}
        </div>`;
    }

    const RISK = {
        cakisma: { ad: 'Görevli artık kısıtlı', simge: '⛔', sinif: 'kt-r-cakisma' },
        yetersiz: { ad: 'Müsait kişi yetersiz', simge: '🔴', sinif: 'kt-r-yetersiz' },
        yedeksiz: { ad: 'Yedek yok', simge: '🟠', sinif: 'kt-r-yedeksiz' },
        dar: { ad: 'Tek yedek', simge: '🟡', sinif: 'kt-r-dar' },
        iyi: { ad: 'Rahat', simge: '🟢', sinif: 'kt-r-iyi' }
    };
    const riskliMi = (x) => x.seviye === 'cakisma' || x.seviye === 'yetersiz' || x.seviye === 'yedeksiz';
    const riskRozet = (x) => `<span class="kt-risk ${RISK[x.seviye].sinif}" title="${esc(`${RISK[x.seviye].ad} · gereken ${x.gereken}, o saatte müsait ${x.musait}, yedek ${x.yedek}`)}">${RISK[x.seviye].simge} ${esc(RISK[x.seviye].ad)}</span>`;

    function planHtml(db) {
        const P = D.plan, R = D.risk;
        P.bas = P.bas || bugun();
        const h = planHaritasi(db, { bas: P.bas, gun: P.gun, sure: R.sure, gereken: R.gereken, haftaSonu: P.haftaSonu });
        const GUN_K = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
        const say = { yetersiz: 0, yedeksiz: 0, dar: 0, iyi: 0 };
        h.gunler.forEach(g => { if (!g.tatil) g.hucreler.forEach(x => say[x.seviye]++); });
        const satir = (g) => {
            const d = tarihten(g.tarih);
            const etiket = `${GUN_K[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`;
            if (g.tatil) return `<tr class="kt-plan-tatil"><th>${etiket}</th><td colspan="${h.saatler.length}">🎌 ${esc(g.tatil)}</td></tr>`;
            return `<tr${g.tarih === R.tarih ? ' class="kt-plan-secili"' : ''}><th><button type="button" class="kt-kisi-link" onclick="KisitTakvimi.riskSinav('${g.tarih}')" title="Bu günü yukarıda göster">${etiket}</button></th>${g.hucreler.map(x =>
                `<td><button type="button" class="kt-plan-h ${RISK[x.seviye].sinif}${g.tarih === R.tarih && x.saat === R.saat ? ' secili' : ''}" onclick="KisitTakvimi.riskSinav('${g.tarih}', '${x.saat}')" title="${esc(`${etiket} ${x.saat}–${saat(dk(x.saat) + R.sure)}: ${x.musait} müsait, ${x.kisitli} kısıtlı, ${x.mesgul} başka görevde · ${RISK[x.seviye].ad}`)}">${x.musait}</button></td>`).join('')}</tr>`;
        };
        return `<div class="kt-gecmis-bas" style="margin-top:1.2rem;"><h4>🗺️ Yeni sınav nereye konursa? (${R.sure} dk, ${R.gereken} gözetmen)</h4></div>
            <p class="kt-alt">Henüz girilmemiş bir sınav için: her gün ve başlangıç saatinde kaç gözetmenin müsait olduğu. Renk, yukarıda seçtiğiniz gereken gözetmen sayısına göredir: 🔴 yetmez · 🟠 tam yeter, yedek yok · 🟡 tek yedek · 🟢 rahat. Bir hücreye tıklayınca kimlerin müsait olduğu yukarıda görünür. Kısıtlar bugünkü haliyle, girilmiş sınavların görevlileri o saatte dolu sayılır.</p>
            <div class="kt-risk-form">
                <label>Başlangıç <input type="date" value="${esc(P.bas)}" onchange="KisitTakvimi.planAyar('bas', this.value)"></label>
                <label>Kaç gün <select onchange="KisitTakvimi.planAyar('gun', this.value)">${[7, 14, 28, 42, 56].map(n => `<option value="${n}" ${n === P.gun ? 'selected' : ''}>${n} gün</option>`).join('')}</select></label>
                <label class="kt-onay"><input type="checkbox" ${P.haftaSonu ? 'checked' : ''} onchange="KisitTakvimi.planAyar('haftaSonu', this.checked)"> hafta sonu da</label>
            </div>
            <p class="kt-risk-ozet">🟢 ${say.iyi} rahat · 🟡 ${say.dar} tek yedek · 🟠 ${say.yedeksiz} yedeksiz · 🔴 ${say.yetersiz} yetmez <span class="kt-alt">(gün × saat)</span></p>
            ${h.enIyi.length ? `<p class="kt-alt" style="margin:0 0 0.4rem;">🏆 En çok gözetmenin müsait olduğu zamanlar: ${h.enIyi.map(x => `<button type="button" class="kt-plan-oneri" onclick="KisitTakvimi.riskSinav('${x.tarih}', '${x.saat}')">${esc(tYaz(x.tarih).slice(0, 5))} ${x.saat} · ${x.musait}</button>`).join(' ')}</p>` : ''}
            <div class="kt-tablo-kap kt-plan-kap"><table class="kt-plan"><thead><tr><th></th>${h.saatler.map(x => `<th>${x.endsWith(':00') ? x.slice(0, 2) : '·'}</th>`).join('')}</tr></thead><tbody>${h.gunler.map(satir).join('') || `<tr><td class="kt-alt">Gün yok.</td></tr>`}</tbody></table></div>`;
    }

    function riskHtml(db) {
        const R = D.risk;
        R.tarih = R.tarih || D.secili || bugun();
        const d = saatDurumu(R.tarih, R.saat, R.sure, db);
        const toplam = d.musait.length + d.kisitli.length + d.mesgul.length;
        const saatler = gunSaatleri(R.tarih, R.sure, db);
        const enCok = Math.max(1, ...saatler.map(x => x.musait));
        const hs = [0, 6].includes(tarihten(R.tarih).getDay());
        const sureler = [60, 90, 120, 150, 180].map(m => `<option value="${m}" ${m === R.sure ? 'selected' : ''}>${m} dk</option>`).join('');
        const liste = (baslik, l, f) => `<div><h5>${baslik} (${l.length})</h5><ul>${l.map(f).join('') || '<li class="kt-alt">yok</li>'}</ul></div>`;
        const riskler = yaklasanRiskler(db);
        const riskliler = riskler.filter(riskliMi);
        const gosterilen = D.riskTum ? riskler : riskliler;
        return `<div class="kt-risk-kap">
            <h4>🧪 Bu saatte sınav olsa kim müsait?</h4>
            <div class="kt-risk-form">
                <label>Tarih <input type="date" value="${esc(R.tarih)}" onchange="KisitTakvimi.riskAyar('tarih', this.value)"></label>
                <label>Başlangıç <input type="time" value="${esc(R.saat)}" step="900" onchange="KisitTakvimi.riskAyar('saat', this.value)"></label>
                <label>Süre <select onchange="KisitTakvimi.riskAyar('sure', this.value)">${sureler}</select></label>
                <label>Gereken gözetmen <select onchange="KisitTakvimi.riskAyar('gereken', this.value)">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === R.gereken ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            </div>
            <p class="kt-risk-ozet"><b>${esc(tarihYaz(R.tarih))}, ${esc(R.saat)}–${saat(dk(R.saat) + R.sure)}</b>${hs ? ' <span class="kt-alt">(hafta sonu)</span>' : ''}: <span class="kt-serbest">✅ ${d.musait.length} müsait</span> · ⛔ ${d.kisitli.length} kısıtlı · 📝 ${d.mesgul.length} başka görevde <span class="kt-alt">(${toplam} gözetmen)</span> ${riskRozet({ seviye: riskSeviyesi(d.musait.length, R.gereken), gereken: R.gereken, musait: d.musait.length, yedek: Math.max(0, d.musait.length - R.gereken) })}</p>
            <div class="kt-sinav-govde kt-uc">
                ${liste('✅ Müsait', d.musait, x => `<li>${esc(x.ad)}</li>`)}
                ${liste('⛔ Kısıtlı', d.kisitli, x => `<li>${esc(x.ad)} <span class="kt-alt">${esc(x.metin)}</span></li>`)}
                ${liste('📝 Başka görevde', d.mesgul, x => `<li>${esc(x.ad)} <span class="kt-alt">${esc(x.sinav)}</span></li>`)}
            </div>
            <h5 style="margin:0.9rem 0 0.3rem;">⏰ ${esc(tarihYaz(R.tarih))}: başlangıç saatine göre müsait kişi (${R.sure} dk sınav)</h5>
            <div class="kt-saatler">${saatler.map(x => `<button type="button" class="kt-saat-cubuk${x.saat === R.saat ? ' secili' : ''}" onclick="KisitTakvimi.riskAyar('saat', '${x.saat}')" title="${esc(`${x.saat}: ${x.musait} müsait, ${x.kisitli} kısıtlı, ${x.mesgul} başka görevde`)}"><span class="kt-saat-etiket">${x.saat}</span><span class="kt-saat-bar"><i style="width:${(x.musait / enCok * 100).toFixed(0)}%"></i></span><b>${x.musait}</b></button>`).join('')}</div>

            ${planHtml(db)}

            <div class="kt-gecmis-bas" style="margin-top:1.2rem;"><h4>⚠️ Yaklaşan sınavlarda risk (${riskliler.length} riskli / ${riskler.length} sınav)</h4>
                <label class="kt-alt"><input type="checkbox" ${D.riskTum ? 'checked' : ''} onchange="KisitTakvimi.riskTum(this.checked)"> tümünü göster</label></div>
            <p class="kt-alt">Gereken: sınava atanan gözetmen sayısı. Yedek: o saatte kısıtı ve başka görevi olmayan, bu sınavda görevli olmayan kişi; biri gelemezse yerine geçebilecekler. ⛔: atandıktan sonra kısıt girildiği için görevli artık o saatte kısıtlı.</p>
            <div class="kt-tablo-kap"><table class="kt-tablo"><thead><tr><th>Tarih</th><th>Sınav</th><th class="kt-sayi">Gereken</th><th class="kt-sayi">Müsait</th><th class="kt-sayi">Yedek</th><th>Durum</th></tr></thead><tbody>
            ${gosterilen.map(x => `<tr><td style="white-space:nowrap;"><button type="button" class="kt-kisi-link" onclick="KisitTakvimi.riskSinav('${esc(x.tarih)}', '${esc(x.saat)}', ${x.sure})" title="Bu saatin ayrıntısını yukarıda göster">${esc(tYaz(x.tarih))} ${esc(x.saat)}</button></td><td>${esc(x.ad)}${x.yer ? ` <span class="kt-alt">· ${esc(x.yer)}</span>` : ''}${x.gorevliKisitli.length ? `<div class="kt-cikar">⛔ ${x.gorevliKisitli.map(g => `${esc(g.ad)} (${esc(g.metin)})`).join(', ')}</div>` : ''}</td><td class="kt-sayi">${x.gereken}</td><td class="kt-sayi">${x.musait}</td><td class="kt-sayi">${x.yedek}</td><td>${riskRozet(x)}</td></tr>`).join('') || `<tr><td colspan="6" class="kt-alt">${riskler.length ? 'Riskli sınav yok. 🎉' : 'Yaklaşan sınav yok.'}</td></tr>`}
            </tbody></table></div>
        </div>`;
    }

    function ciz() {
        const govde = document.getElementById('kt-govde');
        const db = getDB();
        if (!govde || !db) return;
        const o = tarihten(D.odak);
        let baslik;
        if (D.gorunum === 'ay') baslik = `${AY[o.getMonth()]} ${o.getFullYear()}`;
        else if (D.gorunum === 'gecmis') baslik = D.kisi ? `${D.kisi}: kısıt geçmişi` : 'Herkesin kısıt geçmişi';
        else if (D.gorunum === 'risk') baslik = 'Müsaitlik ve riskler';
        else {
            const p = pazartesi(D.odak), pz = new Date(p); pz.setDate(p.getDate() + 6);
            baslik = `${p.getDate()} ${AY[p.getMonth()]} – ${pz.getDate()} ${AY[pz.getMonth()]} ${pz.getFullYear()}`;
        }
        const kisiSec = `<select id="kt-kisi" onchange="KisitTakvimi.kisiSec(this.value)" aria-label="Kişi"><option value="">👥 Herkes</option>${(db.staff || []).filter(s => s && s.name).map(s => s.name).sort((a, b) => a.localeCompare(b, 'tr')).map(a => `<option value="${esc(a)}" ${a === D.kisi ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>`;
        govde.innerHTML = `
            <div class="kt-arac">
                <div class="kt-gezinti">${D.gorunum === 'gecmis' || D.gorunum === 'risk' ? '' : `<button type="button" class="btn-secondary" onclick="KisitTakvimi.git(-1)" aria-label="Önceki">◀</button><button type="button" class="btn-secondary" onclick="KisitTakvimi.bugun()">Bugün</button><button type="button" class="btn-secondary" onclick="KisitTakvimi.git(1)" aria-label="Sonraki">▶</button>`}<strong class="kt-baslik">${esc(baslik)}</strong></div>
                <div class="kt-secim"><div class="kt-sekme" role="tablist"><button type="button" role="tab" class="${D.gorunum === 'ay' ? 'aktif' : ''}" onclick="KisitTakvimi.gorunum('ay')">Ay</button><button type="button" role="tab" class="${D.gorunum === 'hafta' ? 'aktif' : ''}" onclick="KisitTakvimi.gorunum('hafta')">Hafta</button><button type="button" role="tab" class="${D.gorunum === 'risk' ? 'aktif' : ''}" onclick="KisitTakvimi.gorunum('risk')">⚠️ Riskler</button><button type="button" role="tab" class="${D.gorunum === 'gecmis' ? 'aktif' : ''}" onclick="KisitTakvimi.gorunum('gecmis')">📜 Geçmiş</button></div>${D.gorunum === 'risk' ? '' : kisiSec}</div>
            </div>
            ${D.gorunum === 'gecmis' ? gecmisHtml(db) : D.gorunum === 'risk' ? riskHtml(db) : `<div class="kt-lejant"><span><i class="kt-l kt-haftalik"></i>Haftalık kısıt</span><span><i class="kt-l kt-tarih"></i>Özel tarih</span><span><i class="kt-l kt-tarih kt-arsiv"></i>Geçmiş (arşiv)</span><span><i class="kt-l kt-sinav-l"></i>Sınav saati</span>${D.gorunum === 'ay' && !D.kisi ? '<span>Renk koyulaştıkça mesai içinde (09–17) kısıtlı kişi artar</span>' : ''}</div>
            ${D.gorunum === 'ay' ? ayHtml(db) : haftaHtml(db)}
            <div id="kt-ayrinti-kap">${gunAyrintiHtml(db)}</div>
            <p class="kt-not">Haftalık kısıtlar bugünkü haliyle gösterilir; geçmiş bir haftada farklı olabilir (📜 Geçmiş sekmesine bakın). Atama, sınavın kaydına o anki gerekçeyi ayrıca yazar.</p>`}`;
    }

    function ac(tarih) {
        if (!yonetici()) return;
        D.odak = tarih || D.odak || bugun();
        if (tarih) D.secili = tarih;
        let m = document.getElementById('modal-kisit-takvimi');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-kisit-takvimi';
            m.className = 'modal';
            m.innerHTML = `<div class="modal-content kt-pencere"><div class="modal-header"><h3>📆 Kısıt Takvimi</h3><button class="close-modal" aria-label="Kapat" onclick="document.getElementById('modal-kisit-takvimi').classList.add('hidden')">&times;</button></div><div class="kt-govde" id="kt-govde"></div></div>`;
            document.body.appendChild(m);
            m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
        }
        ciz();
        m.classList.remove('hidden');
    }

    function git(yon) {
        const d = tarihten(D.odak);
        if (D.gorunum === 'ay') { d.setDate(1); d.setMonth(d.getMonth() + yon); } else d.setDate(d.getDate() + 7 * yon);
        D.odak = ymd(d);
        ciz();
    }
    function gunSec(t) {
        D.secili = t;
        D.odak = t;
        ciz();
        const k = document.getElementById('kt-ayrinti-kap');
        if (k && k.scrollIntoView) k.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function planAyar(alan, deger) {
        if (alan === 'bas' && /^\d{4}-\d{2}-\d{2}$/.test(deger)) D.plan.bas = deger;
        else if (alan === 'gun') D.plan.gun = parseInt(deger, 10) || 28;
        else if (alan === 'haftaSonu') D.plan.haftaSonu = !!deger;
        ciz();
    }
    function riskAyar(alan, deger) {
        if (alan === 'sure') D.risk.sure = parseInt(deger, 10) || 120;
        else if (alan === 'gereken') D.risk.gereken = Math.max(1, parseInt(deger, 10) || 1);
        else if (alan === 'saat' && /^\d{2}:\d{2}$/.test(deger)) D.risk.saat = deger;
        else if (alan === 'tarih' && /^\d{4}-\d{2}-\d{2}$/.test(deger)) D.risk.tarih = deger;
        ciz();
    }
    function riskTum(v) { D.riskTum = !!v; ciz(); }
    /** Riskler sekmesini bu tarih (ve saat) ile aç */
    function riskSinav(tarih, saatS, sure) {
        D.gorunum = 'risk';
        if (tarih) D.risk.tarih = tarih;
        if (saatS) D.risk.saat = saatS;
        if (sure) D.risk.sure = parseInt(sure, 10) || D.risk.sure;
        ciz();
        const m = document.getElementById('modal-kisit-takvimi');
        const icerik = m && m.firstElementChild;
        if (icerik) icerik.scrollTop = 0;   // pencerenin başına (sayfayı kaydırmadan)
    }

    if (typeof window !== 'undefined') {
        window.KisitTakvimi = {
            gunKisitlari, gununSinavlari, gunOzeti, sinavDurumu, ozelTarihKayitlari, degisiklikKaydi, kisiIstatistikleri, saatDurumu, gunSaatleri, riskSeviyesi, planHaritasi, planAyar, sinavRiski, yaklasanRiskler, kayanGorevler, riskAyar, riskTum, riskSinav, sirala, istatistikCsv, ozelCsv, gecmisCsv, ac, ciz, git, gunSec,
            bugun: () => { D.odak = bugun(); D.secili = bugun(); ciz(); },
            gorunum: (g) => { D.gorunum = g; ciz(); },
            kisiSec: (a) => { D.kisi = a; ciz(); },
            _durum: D
        };
        window.openKisitTakvimi = ac;
    }
})();
