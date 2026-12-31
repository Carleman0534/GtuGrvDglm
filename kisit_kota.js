/**
 * ⚖️ KISIT KOTALARI (kisit_kota.js)
 * Yönetici sınırları ve kısıt sebeplerini ayarlar; değerler DB.kisitKotalari'nda saklanır, hesap logic.js ve kisit_neden.js'tedir:
 *   - haftalikSaat: Pzt–Cum 09:00–17:00 (haftada 40 saat) içinde en fazla kaç saat haftalık kısıt (öneri 25)
 *   - ozelGunDonem: güz / bahar döneminin her birinde en fazla kaç hafta içi gün özel tarih kısıtı (öneri 15)
 *   - toplamTarih { bas, bit, gun }: iki tarih arasında kişi başı toplam özel tarih günü (varsayılan 2027 için 80)
 *   - nedenler: sebep listesi. Haftalık (haftalik, saat, istisna) ve özel tarih (tarihli, gun, istisnaGun) kotaları birbirinden ayrıdır;
 *     pencerede iki ayrı sekmede düzenlenir. İki listede de olmayan sebep pasiftir (eski kısıtlarda adı görünür).
 * İlk ikisinin varsayılanı: kapalı (sınır yok). Boş bırakılan sınır kapalıdır. Sınırı aşan kayıt kişinin kendisi için engellenir; yönetici istisna tanıyabilir.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined') return;

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const getDB = () => window.DB || (typeof DB !== 'undefined' ? DB : null);
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };

    /** Ayar değerini doğrular: boş → null (sınır kapalı), aksi halde aralıkta pozitif sayı */
    function degerOku(metin, enFazla) {
        const t = String(metin == null ? '' : metin).trim().replace(',', '.');
        if (t === '') return { deger: null };
        const n = Number(t);
        if (!isFinite(n) || n <= 0) return { hata: 'Pozitif bir sayı girin ya da boş bırakın (sınır yok).' };
        if (n > enFazla) return { hata: `En fazla ${enFazla} olabilir.` };
        return { deger: Math.round(n * 2) / 2 };   // yarım saat / gün hassasiyeti
    }

    /** Sınırları aşan kişiler (bilgi için): [{ ad, haftalikSa, ozelGun }] */
    function asanlar(db) {
        const sonuc = [];
        if (!db || !Array.isArray(db.staff)) return sonuc;
        const donemDurum = (ad) => (typeof window.ozelGunDonemDurumu === 'function' ? window.ozelGunDonemDurumu(ad) : null);
        db.staff.forEach(s => {
            const liste = ((db.constraints || {})[s.name]) || [];
            const dk = typeof window.mesaiEtkinKisitDakika === 'function'
                ? window.mesaiEtkinKisitDakika(liste.filter(c => c.day !== undefined && c.day !== null && c.day !== '')) : 0;
            const haftalikAsim = window.MESAI_KISIT && window.MESAI_KISIT.SINIR_SAAT && dk / 60 > window.MESAI_KISIT.SINIR_SAAT + 1e-9;
            const d = donemDurum(s.name);
            const ozelAsim = d && d.kota && d.kullanilan > d.kota;
            const N = window.KisitNeden, sa = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
            const neden = N ? N.denetle(s.name, liste, []).asimlar.map(a => `${a.ad} ${sa(a.saat)} / ${sa(a.sinir)} sa`) : [];
            const tarihler = liste.concat(((db.kisitArsivi || {})[s.name]) || []);
            const gunSay = (l) => (typeof ozelTarihGunleri === 'function' ? ozelTarihGunleri(l).size : 0);
            const nedenGun = N ? N.KATEGORILER.map(x => { const sinir = N.gunSiniri(x.k, s.name), n = sinir ? gunSay(tarihler.filter(c => c && c.neden === x.k)) : 0; return sinir && n > sinir ? `${x.ad} ${n} / ${sa(sinir)} gün` : ''; }).filter(Boolean) : [];
            const T = typeof OZEL_TARIH_SINIRI !== 'undefined' ? OZEL_TARIH_SINIRI : {}, toplam = T.gun ? gunSay(tarihler) : 0;
            if (toplam && toplam > T.gun) nedenGun.unshift(`toplam ${toplam} / ${sa(T.gun)} gün`);
            if (haftalikAsim || ozelAsim || neden.length || nedenGun.length) sonuc.push({ ad: s.name, haftalikSa: Math.round(dk / 6) / 10, ozelGun: d ? d.kullanilan : 0, donem: d ? d.ad : '',
                haftalik: [haftalikAsim ? `toplam ${sa(dk / 60)} sa` : '', ...neden].filter(Boolean).join(', '), tarih: [ozelAsim ? `${d.ad} ${d.kullanilan} / ${d.kota} gün` : '', ...nedenGun].filter(Boolean).join(', ') });
        });
        return sonuc;
    }

    // ----- Sebep düzenleme: pencere açıkken taslak liste; "Kaydet" ile yazılır -----
    // İki tür ayrı sekmededir; aynı sebep ikisinde de olabilir (adı ortak, kotası ve istisnaları ayrı)
    const TUR = {
        haftalik: { acik: 'haftalik', deger: 'saat', istisna: 'istisna', birim: 'saat', once: 'Haftada en fazla', enFazla: 40, ad: 'Haftalık kısıtlar' },
        tarih: { acik: 'tarihli', deger: 'gun', istisna: 'istisnaGun', birim: 'gün', once: 'Kişi başı en fazla', enFazla: 366, ad: 'Özel tarihler' }
    };
    let taslak = [], sekme = 'haftalik';
    const virgul = (v) => v == null ? '' : String(v).replace('.', ',');
    const el = (id) => document.getElementById(id);
    const personel = () => ((getDB() || {}).staff || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));

    /** Kayıtlı sebebi düzenlenebilir hale getirir. Yalnızca özel tarihte olan sebebe eskiden yazılmış "saat" gün önerisi olur (kaydedilene kadar geçersiz). */
    function taslakSebep(x) {
        const y = { ...x, haftalik: !!x.haftalik && !x.pasif, tarihli: !!x.tarihli && !x.pasif, istisnaGun: (x.istisnaGun || []).slice() };
        if (!y.haftalik) {
            if (y.tarihli && y.saat && !y.gun) { y.gun = y.saat; y.oneri = true; }
            y.saat = null;
        }
        return y;
    }
    function taslakHazirla() {
        const N = window.KisitNeden, say = {};
        const db = getDB();
        [db.constraints, db.kisitArsivi].forEach(o => Object.values(o || {}).forEach(l => (Array.isArray(l) ? l : []).forEach(c => {
            if (!c || !c.neden) return;
            const s = say[c.neden] = say[c.neden] || { haftalik: 0, tarih: 0 };
            s[c.day !== undefined && c.day !== null && c.day !== '' ? 'haftalik' : 'tarih']++;
        })));
        taslak = N ? N.KATEGORILER.map(x => ({ ...taslakSebep(x), istisna: personel().filter(s => N.muafMi(x, s.name)).map(s => String(s.id)), adet: say[x.k] || { haftalik: 0, tarih: 0 } })) : [];
    }

    /** Açık sekmedeki değerleri taslağa alır (sayı metin olarak kalır, kaydederken doğrulanır) */
    function taslakOku() {
        const kap = el('kota-nedenler-' + sekme);
        if (!kap) return;
        kap.querySelectorAll('[data-sira]').forEach(s => {
            const x = taslak[Number(s.dataset.sira)], al = (ad) => s.querySelector(`[data-alan="${ad}"]`);
            if (!x || !al('ad')) return;
            x.ad = al('ad').value; x.simge = al('simge').value;
            if (al('deger')) x[TUR[sekme].deger] = al('deger').value;
        });
    }

    function listeCiz(tur, odak) {
        const kap = el('kota-nedenler-' + tur), T = TUR[tur];
        if (!kap) return;
        const kisiler = personel(), ad = (id) => (kisiler.find(s => String(s.id) === id) || {}).name || 'Silinmiş kişi';
        const satir = (x, i) => {
            const disi = x.k === 'mesaidisi', no = `kn-${tur}-${i}`, ist = x[T.istisna] || [], adet = (x.adet || {})[tur];
            return `<div class="kota-neden" data-sira="${i}">
                <div class="kn-ust">
                    <input type="text" class="kn-simge" data-alan="simge" maxlength="8" value="${esc(x.simge)}" aria-label="Simge">
                    <input type="text" class="kn-ad" data-alan="ad" maxlength="60" value="${esc(x.ad)}" placeholder="Sebebin adı" aria-label="Sebebin adı">
                    <button type="button" class="btn-secondary" onclick="KisitKota.kaldir(${i}, '${tur}')">Kaldır</button>
                </div>
                <div class="kn-alt">
                    ${disi ? '<span class="kota-not">Yalnızca mesai dışındaki saatlerde seçilebilir, kotaya sayılmaz.</span>'
                        : `<label for="${no}">${T.once} <input type="text" inputmode="decimal" id="${no}" class="kn-saat" data-alan="deger" value="${esc(virgul(x[T.deger]))}" placeholder="sınır yok"> ${T.birim}</label>`}
                    ${tur === 'tarih' && x.oneri ? '<span class="kn-oneri">Daha önce saat olarak yazılmıştı; kaydederseniz gün olarak geçerli olur.</span>' : ''}
                    ${adet ? `<span class="kota-not">${adet} kayıtta kullanılmış</span>` : ''}
                </div>
                ${disi ? '' : `<details class="kn-istisna"${x.acik === tur ? ' open' : ''}><summary>Bu sınırın uygulanmayacağı kişiler (${ist.length})</summary>
                    ${ist.map(id => `<span class="kn-kisi">${esc(ad(id))} <button type="button" aria-label="${esc(ad(id))} istisnasını kaldır" onclick="KisitKota.istisnaSil(${i}, '${esc(id)}', '${tur}')">&times;</button></span>`).join('')}
                    <select aria-label="İstisna kişi ekle" onchange="KisitKota.istisnaEkle(${i}, this.value, '${tur}')"><option value="">+ Kişi ekle</option>${kisiler.filter(s => !ist.includes(String(s.id))).map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></details>`}
            </div>`;
        };
        const hepsi = taslak.map((x, i) => [x, i]);
        // Bu listede olmayan sebepler geri eklenebilir ("Diğer", "Diğer/Özel" ile birleşti; "Mesai dışı" özel tarihte olmaz)
        const disarida = hepsi.filter(([x]) => !x[T.acik] && x.k !== 'diger' && !(tur === 'tarih' && x.k === 'mesaidisi') && String(x.ad || '').trim());
        kap.innerHTML = hepsi.filter(([x]) => x[T.acik]).map(([x, i]) => satir(x, i)).join('')
            + `<button type="button" class="btn-secondary" onclick="KisitKota.ekle('${tur}')">+ Yeni sebep ekle</button>`
            + (disarida.length ? `<div class="kn-pasif"><b>Bu listede olmayan sebepler</b> <small>Eklemek için üzerine tıklayın. Eski kısıtlarda adları görünmeye devam eder.</small>${disarida.map(([x, i]) => `<button type="button" class="kn-kisi kn-ekle" onclick="KisitKota.geriAl(${i}, '${tur}')">+ ${esc(x.simge)} ${esc(x.ad)}</button>`).join('')}</div>` : '');
        if (odak != null) { const o = kap.querySelector(`[data-sira="${odak}"] [data-alan="ad"]`); if (o && o.focus) o.focus(); }
    }
    function nedenleriCiz(odak) {
        Object.keys(TUR).forEach(t => {
            listeCiz(t, t === sekme ? odak : null);
            const b = el('kota-bolum-' + t), d = el('kota-sekme-' + t);
            if (b) b.classList.toggle('hidden', t !== sekme);
            if (d) { d.classList.toggle('active', t === sekme); d.setAttribute('aria-selected', String(t === sekme)); }
        });
    }

    /** Taslağı doğrular: { hata, sekme } ya da kaydedilecek { liste } */
    function nedenleriDogrula(l) {
        const adlar = new Set(), liste = [];
        for (const x of l) {
            const ad = String(x.ad || '').replace(/[<>"&`]/g, '').trim();
            const haftalik = !!x.haftalik && !x.pasif, tarihli = !!x.tarihli && !x.pasif, yeri = haftalik ? 'haftalik' : 'tarih';
            if (!haftalik && !tarihli && x.yeni) continue;
            if (!ad) return { hata: 'Adı boş olan sebep var.', sekme: yeri };
            const saat = haftalik ? degerOku(x.saat, TUR.haftalik.enFazla) : { deger: null }, gun = tarihli ? degerOku(x.gun, TUR.tarih.enFazla) : { deger: null };
            if (haftalik || tarihli) {
                const a = ad.toLocaleLowerCase('tr-TR');
                if (adlar.has(a)) return { hata: `"${ad}" iki kez yazılmış. Öteki listede varsa "Bu listede olmayan sebepler"den ekleyin.`, sekme: yeri };
                adlar.add(a);
                if (saat.hata) return { hata: `Haftalık kısıtlar, "${ad}": ${saat.hata}`, sekme: 'haftalik' };
                if (gun.hata) return { hata: `Özel tarihler, "${ad}": ${gun.hata}`, sekme: 'tarih' };
            }
            liste.push({ k: x.k, ad, simge: String(x.simge || '').trim() || '🏷️', haftalik, tarihli, saat: saat.deger, gun: gun.deger, istisna: x.istisna || [], istisnaGun: x.istisnaGun || [], pasif: !haftalik && !tarihli });
        }
        if (!liste.some(x => x.haftalik)) return { hata: 'Haftalık kısıt için en az bir sebep kalmalı.', sekme: 'haftalik' };
        if (!liste.some(x => x.tarihli)) return { hata: 'Özel tarih için en az bir sebep kalmalı.', sekme: 'tarih' };
        return { liste };
    }

    /** İşlem geçmişi için kısa fark metni */
    function nedenFarki(once, sonra) {
        const yaz = (v, b) => v == null ? 'sınır yok' : `${virgul(v)} ${b}`, ayni = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();
        return sonra.map(y => {
            const e = once.find(x => x.k === y.k);
            if (!e) return `yeni sebep "${y.ad}" (${[y.haftalik ? `haftalık ${yaz(y.saat, 'sa')}` : '', y.tarihli ? `özel tarih ${yaz(y.gun, 'gün')}` : ''].filter(Boolean).join(', ')})`;
            const f = [], eh = !!e.haftalik && !e.pasif, et = !!e.tarihli && !e.pasif, yh = y.haftalik && !y.pasif, yt = y.tarihli && !y.pasif;
            if (e.ad !== y.ad) f.push(`adı "${y.ad}"`);
            if (eh !== yh) f.push(yh ? 'haftalığa eklendi' : 'haftalıktan kaldırıldı');
            if (et !== yt) f.push(yt ? 'özel tarihe eklendi' : 'özel tarihten kaldırıldı');
            if (yh && (e.saat || null) !== y.saat) f.push(`haftalık ${yaz(e.saat, 'sa')} → ${yaz(y.saat, 'sa')}`);
            if (yt && (e.gun || null) !== y.gun) f.push(`özel tarih ${yaz(e.gun, 'gün')} → ${yaz(y.gun, 'gün')}`);
            if (!ayni(e.istisna, y.istisna)) f.push(`haftalık istisna ${y.istisna.length} kişi`);
            if (!ayni(e.istisnaGun, y.istisnaGun)) f.push(`özel tarih istisnası ${y.istisnaGun.length} kişi`);
            return f.length ? `"${e.ad}": ${f.join(', ')}` : '';
        }).filter(Boolean).join('; ');
    }

    const islem = (fn) => (...a) => { if (!yonetici()) return; taslakOku(); nedenleriCiz(fn(...a)); };
    const sekmeAc = islem((t) => { if (TUR[t]) sekme = t; });
    const ekle = islem((t) => { taslak.push({ k: 'o' + Date.now().toString(36) + taslak.length, ad: '', simge: '🏷️', haftalik: t === 'haftalik', tarihli: t === 'tarih', saat: null, gun: null, istisna: [], istisnaGun: [], yeni: true }); return taslak.length - 1; });
    const kaldir = islem((i, t) => { taslak[i][TUR[t].acik] = false; });
    const geriAl = islem((i, t) => { taslak[i][TUR[t].acik] = true; });
    const istisnaEkle = islem((i, id, t) => { const l = taslak[i][TUR[t].istisna]; if (id && !l.includes(String(id))) l.push(String(id)); taslak[i].acik = t; });
    const istisnaSil = islem((i, id, t) => { const a = TUR[t].istisna; taslak[i][a] = taslak[i][a].filter(x => x !== String(id)); taslak[i].acik = t; });
    const asanHtml = (l, alan) => { const y = l.filter(x => x[alan]); return y.length ? `<details class="kota-asanlar"><summary>⚠️ Şu an bu sınırları aşan ${y.length} kişi</summary><ul>${y.map(x => `<li>${esc(x.ad)}: ${esc(x[alan])}</li>`).join('')}</ul></details>` : ''; };

    window.openKisitKotalari = function () {
        if (!yonetici()) return;
        const db = getDB();
        if (!db) return;
        const k = typeof window.kisitKotalariniUygula === 'function' ? window.kisitKotalariniUygula(db) : { haftalikSaat: null, ozelGunDonem: null };
        const oneri = window.KISIT_KOTA_ONERI || { haftalikSaat: 25, ozelGunDonem: 15 };
        const M = window.MESAI_KISIT || { BAS: '09:00', BIT: '17:00', HAFTALIK_SAAT: 40 };
        const donemler = typeof window.akademikDonemler === 'function' ? window.akademikDonemler() : [];
        const liste = asanlar(db);
        const T = typeof OZEL_TARIH_SINIRI !== 'undefined' ? OZEL_TARIH_SINIRI : { bas: '', bit: '', gun: null };
        taslakHazirla();
        sekme = 'haftalik';
        let m = document.getElementById('modal-kisit-kotalari');
        if (!m) {
            m = document.createElement('div');
            m.id = 'modal-kisit-kotalari';
            m.className = 'modal';
            document.body.appendChild(m);
            m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); });
        }
        m.innerHTML = `<div class="modal-content" style="max-width:720px;">
            <div class="modal-header"><h3>⚖️ Kısıt Kotaları</h3><button class="close-modal" onclick="document.getElementById('modal-kisit-kotalari').classList.add('hidden')" aria-label="Kapat">&times;</button></div>
            <form id="kisit-kota-form" class="kota-form">
                <div class="kota-sekmeler" role="tablist">
                    <button type="button" role="tab" id="kota-sekme-haftalik" onclick="KisitKota.sekmeAc('haftalik')">🔁 Haftalık kısıtlar</button>
                    <button type="button" role="tab" id="kota-sekme-tarih" onclick="KisitKota.sekmeAc('tarih')">📆 Özel tarihler</button>
                </div>
                <section id="kota-bolum-haftalik" class="kota-form" role="tabpanel" aria-labelledby="kota-sekme-haftalik">
                <p class="kota-not">Her hafta tekrarlayan kısıtlar. Kota <b>saat</b> olarak tutulur; özel tarihleri etkilemez.</p>
                <label class="kota-alan">
                    <span><b>Toplam haftalık kısıt sınırı (saat)</b><small>Pzt–Cum ${esc(M.BAS)}–${esc(M.BIT)}, haftada ${esc(M.HAFTALIK_SAAT)} saat üzerinden. Sınava girilemeyen kısa boşluklar da sayılır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="decimal" id="kota-haftalik" value="${k.haftalikSaat == null ? '' : esc(String(k.haftalikSaat).replace('.', ','))}" placeholder="sınır yok (öneri ${esc(oneri.haftalikSaat)})"> / ${esc(M.HAFTALIK_SAAT)} sa</span>
                </label>
                <div><b>Sebeplere göre haftalık saat</b>
                    <p class="kota-not">Yalnızca Pzt–Cum ${esc(M.BAS)}–${esc(M.BIT)} arası sayılır. Boş bırakırsanız o sebepte sınır olmaz.</p>
                    <div id="kota-nedenler-haftalik" class="kota-nedenler"></div></div>
                ${asanHtml(liste, 'haftalik')}
                </section>
                <section id="kota-bolum-tarih" class="kota-form" role="tabpanel" aria-labelledby="kota-sekme-tarih">
                <p class="kota-not">İzin, rapor, konferans gibi belirli günler. Kota <b>gün</b> olarak tutulur; haftalık kısıtları etkilemez.</p>
                <label class="kota-alan">
                    <span><b>Dönem başına özel tarih kotası (gün)</b><small>Güz ve bahar döneminin her birinde, hafta içi günler (resmî tatil hariç). Mesaiye denk gelen birkaç saatlik kısıt da o günü kullanır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="numeric" id="kota-ozel" value="${k.ozelGunDonem == null ? '' : esc(k.ozelGunDonem)}" placeholder="sınır yok (öneri ${esc(oneri.ozelGunDonem)})"> gün</span>
                </label>
                <p class="kota-not">Dönemler (akademik takvim): ${donemler.length ? donemler.map(d => `${esc(d.ad)} ${esc(d.bas.split('-').reverse().join('.'))} – ${esc(d.bit.split('-').reverse().join('.'))}`).join(' · ') : 'tanımlı dönem yok (özel tarih kotası uygulanamaz)'}.</p>
                <div class="kota-alan">
                    <span><b>Toplam özel tarih sınırı (gün)</b><small>İki tarih arasında kişi başı toplam. Hafta sonu ve resmî tatil sayılmaz; birkaç saatlik kısıt o günü kullanır.</small>
                        <span class="kn-tarih"><input type="date" id="kota-toplam-bas" value="${esc(T.bas)}" aria-label="Başlangıç"> – <input type="date" id="kota-toplam-bit" value="${esc(T.bit)}" aria-label="Bitiş"></span></span>
                    <span class="kota-giris"><input type="text" inputmode="numeric" id="kota-toplam" value="${esc(virgul(T.gun))}" placeholder="sınır yok" aria-label="Toplam gün"> gün</span>
                </div>
                <p class="kota-not">Bunlardan ayrı iki sabit kural var: bahar döneminde kişi en fazla ${typeof BAHAR_OZEL_GUN_SINIRI !== 'undefined' ? BAHAR_OZEL_GUN_SINIRI : 15} hafta içi gün, "Diğer/Özel" sebebiyle yılda en fazla 10 kez özel tarih girebilir.</p>
                <div><b>Sebeplere göre gün</b>
                    <p class="kota-not">Yukarıdaki toplam sınırın tarih aralığında, kişi başı hafta içi günler sayılır (hafta sonu ve resmî tatil hariç). Boş bırakırsanız o sebepte sınır olmaz.</p>
                    <div id="kota-nedenler-tarih" class="kota-nedenler"></div></div>
                ${asanHtml(liste, 'tarih')}
                </section>
                <p class="kota-not">Sınırı aşan kayıt kişinin kendisi için <b>engellenir</b>. Sınırı zaten aşmış kişi kısıtını yalnızca azaltabilir; mevcut kısıtları silinmez. Yönetici, kişi adına eklerken uyarıyı görüp istisna tanıyabilir. Boş bırakılan sınır kapalıdır. Gözetmenler sınırları görmez.</p>
                <div id="kota-hata" class="kota-hata" role="alert"></div>
                <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:0.8rem;">
                    <button type="button" class="btn-secondary" onclick="document.getElementById('modal-kisit-kotalari').classList.add('hidden')">Vazgeç</button>
                    <button type="submit" class="btn-primary">Kaydet</button>
                </div>
            </form></div>`;
        m.querySelector('#kisit-kota-form').addEventListener('submit', (e) => { e.preventDefault(); kaydet(); });
        nedenleriCiz();
        m.classList.remove('hidden');
    };

    function kaydet() {
        if (!yonetici()) return;
        const db = getDB();
        const hata = document.getElementById('kota-hata');
        taslakOku();
        const git = (t) => { sekme = t; nedenleriCiz(); };   // hata hangi sekmedeyse o açılır
        const h = degerOku(document.getElementById('kota-haftalik').value, (window.MESAI_KISIT && window.MESAI_KISIT.HAFTALIK_SAAT) || 40);
        const o = degerOku(document.getElementById('kota-ozel').value, 120);
        if (h.hata || o.hata) { git(h.hata ? 'haftalik' : 'tarih'); hata.textContent = h.hata ? `Haftalık sınır: ${h.hata}` : `Özel tarih kotası: ${o.hata}`; return; }
        const tg = degerOku(el('kota-toplam').value, 366), tb = el('kota-toplam-bas').value, ts = el('kota-toplam-bit').value;
        if (tg.hata) { git('tarih'); hata.textContent = `Toplam özel tarih sınırı: ${tg.hata}`; return; }
        if (!tb || !ts || tb > ts) { git('tarih'); hata.textContent = 'Toplam özel tarih sınırı: başlangıç ve bitiş tarihini doğru sırayla girin.'; return; }
        const n = nedenleriDogrula(taslak);
        if (n.hata) { if (n.sekme) sekme = n.sekme; nedenleriCiz(); hata.textContent = n.hata; return; }
        const N = window.KisitNeden, oncekiNeden = N ? N.KATEGORILER.map(x => ({ ...x, istisna: personel().filter(s => N.muafMi(x, s.name)).map(s => String(s.id)) })) : [];
        const oncekiT = typeof OZEL_TARIH_SINIRI !== 'undefined' ? { ...OZEL_TARIH_SINIRI } : {};
        const once = Object.assign({}, db.kisitKotalari || {});
        db.kisitKotalari = { haftalikSaat: h.deger, ozelGunDonem: o.deger, toplamTarih: { bas: tb, bit: ts, gun: tg.deger }, nedenler: n.liste };
        if (N) N.secenekleriDoldur();
        if (typeof window.kisitKotalariniUygula === 'function') window.kisitKotalariniUygula(db);
        const yaz = (v, birim) => v == null ? 'sınır yok' : `${String(v).replace('.', ',')} ${birim}`;
        if (typeof window.logAction === 'function') window.logAction('admin', 'Kısıt Kotaları', `Haftalık: ${yaz(once.haftalikSaat, 'sa')} → ${yaz(h.deger, 'sa')}; dönem özel tarih: ${yaz(once.ozelGunDonem, 'gün')} → ${yaz(o.deger, 'gün')}; toplam özel tarih: ${yaz(oncekiT.gun, 'gün')} → ${yaz(tg.deger, 'gün')} (${tb} – ${ts})${nedenFarki(oncekiNeden, n.liste) ? `; sebepler: ${nedenFarki(oncekiNeden, n.liste)}` : ''}`);
        window._hasLocalEdits = true;
        db.lastUpdated = new Date().toISOString();
        if (typeof window.saveToLocalStorage === 'function') window.saveToLocalStorage();
        document.getElementById('modal-kisit-kotalari').classList.add('hidden');
        if (typeof window.showToast === 'function') window.showToast('⚖️ Kısıt kotaları kaydedildi.', 'success');
        try { if (typeof window.renderProfileConstraints === 'function') window.renderProfileConstraints(); } catch (e) { /* isteğe bağlı */ }
    }

    window.KisitKota = { degerOku, asanlar, nedenleriDogrula, nedenFarki, taslakSebep, sekmeAc, ekle, kaldir, geriAl, istisnaEkle, istisnaSil };
})();
