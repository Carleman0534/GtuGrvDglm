/**
 * ⚖️ KISIT KOTALARI (kisit_kota.js)
 * Yönetici sınırları ve kısıt sebeplerini ayarlar; değerler DB.kisitKotalari'nda saklanır, hesap logic.js ve kisit_neden.js'tedir:
 *   - haftalikSaat: Pzt–Cum 09:00–17:00 (haftada 40 saat) içinde en fazla kaç saat haftalık kısıt (öneri 25)
 *   - ozelGunDonem: güz / bahar döneminin her birinde en fazla kaç hafta içi gün özel tarih kısıtı (öneri 15)
 *   - toplamTarih { bas, bit, gun }: iki tarih arasında kişi başı toplam özel tarih günü (varsayılan 2027 için 80)
 *   - nedenler: sebep listesi (ad, simge, haftalık / tarihli, haftalık saat sınırı, istisna kişiler)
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
            const neden = window.KisitNeden ? window.KisitNeden.denetle(s.name, liste, []).asimlar.map(a => `${a.ad} ${String(Math.round(a.saat * 10) / 10).replace('.', ',')} / ${String(a.sinir).replace('.', ',')} sa`) : [];
            if (haftalikAsim || ozelAsim || neden.length) sonuc.push({ neden: neden.join(', '), ad: s.name, haftalikSa: Math.round(dk / 6) / 10, ozelGun: d ? d.kullanilan : 0, donem: d ? d.ad : '' });
        });
        return sonuc;
    }

    // ----- Sebep düzenleme: pencere açıkken taslak liste; "Kaydet" ile yazılır -----
    let taslak = [];
    const virgul = (v) => v == null ? '' : String(v).replace('.', ',');
    const el = (id) => document.getElementById(id);
    const personel = () => ((getDB() || {}).staff || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));

    function taslakHazirla() {
        const N = window.KisitNeden, say = {};
        const db = getDB();
        [db.constraints, db.kisitArsivi].forEach(o => Object.values(o || {}).forEach(l => (Array.isArray(l) ? l : []).forEach(c => { if (c && c.neden) say[c.neden] = (say[c.neden] || 0) + 1; })));
        taslak = N ? N.KATEGORILER.map(x => ({ ...x, istisna: personel().filter(s => N.muafMi(x, s.name)).map(s => String(s.id)), adet: say[x.k] || 0 })) : [];
    }

    /** Formdaki değerleri taslağa alır (saat metin olarak kalır, kaydederken doğrulanır) */
    function taslakOku() {
        const kap = el('kota-nedenler');
        if (!kap) return;
        kap.querySelectorAll('[data-sira]').forEach(s => {
            const x = taslak[Number(s.dataset.sira)], al = (ad) => s.querySelector(`[data-alan="${ad}"]`);
            if (!x || !al('ad')) return;
            x.ad = al('ad').value; x.simge = al('simge').value;
            if (al('haftalik')) x.haftalik = al('haftalik').checked;
            if (al('tarihli')) x.tarihli = al('tarihli').checked;
            if (al('saat')) x.saat = al('saat').value;
        });
    }

    function nedenleriCiz(odak) {
        const kap = el('kota-nedenler');
        if (!kap) return;
        const kisiler = personel(), ad = (id) => (kisiler.find(s => String(s.id) === id) || {}).name || 'Silinmiş kişi';
        const satir = (x, i) => {
            const disi = x.k === 'mesaidisi', no = `kn-${i}`;
            return `<div class="kota-neden" data-sira="${i}">
                <div class="kn-ust">
                    <input type="text" class="kn-simge" data-alan="simge" maxlength="8" value="${esc(x.simge)}" aria-label="Simge">
                    <input type="text" class="kn-ad" data-alan="ad" maxlength="60" value="${esc(x.ad)}" placeholder="Sebebin adı" aria-label="Sebebin adı">
                    <button type="button" class="btn-secondary" onclick="KisitKota.kaldir(${i})">Kaldır</button>
                </div>
                <div class="kn-alt">
                    <label><input type="checkbox" data-alan="haftalik" ${x.haftalik ? 'checked' : ''}> Haftalık kısıtta</label>
                    ${disi ? '<span class="kota-not">Yalnızca mesai dışındaki saatlerde seçilebilir, kotaya sayılmaz.</span>' : `<label><input type="checkbox" data-alan="tarihli" ${x.tarihli ? 'checked' : ''}> Özel tarihte</label>
                    <label for="${no}">Haftada en fazla <input type="text" inputmode="decimal" id="${no}" class="kn-saat" data-alan="saat" value="${esc(virgul(x.saat))}" placeholder="sınır yok"> saat</label>`}
                    ${x.adet ? `<span class="kota-not">${x.adet} kayıtta kullanılmış</span>` : ''}
                </div>
                ${disi ? '' : `<details class="kn-istisna"${x.acik ? ' open' : ''}><summary>Saat sınırı uygulanmayanlar (${x.istisna.length})</summary>
                    ${x.istisna.map(id => `<span class="kn-kisi">${esc(ad(id))} <button type="button" aria-label="${esc(ad(id))} istisnasını kaldır" onclick="KisitKota.istisnaSil(${i}, '${esc(id)}')">&times;</button></span>`).join('')}
                    <select aria-label="İstisna kişi ekle" onchange="KisitKota.istisnaEkle(${i}, this.value)"><option value="">+ Kişi ekle</option>${kisiler.filter(s => !x.istisna.includes(String(s.id))).map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></details>`}
            </div>`;
        };
        const pasif = taslak.map((x, i) => [x, i]).filter(([x]) => x.pasif);
        kap.innerHTML = taslak.map((x, i) => x.pasif ? '' : satir(x, i)).join('')
            + `<button type="button" class="btn-secondary" onclick="KisitKota.ekle()">+ Yeni sebep ekle</button>`
            + (pasif.length ? `<div class="kn-pasif"><b>Kaldırılanlar</b> <small>Yeni kısıtta seçilemez, eski kısıtlarda adı görünmeye devam eder.</small>${pasif.map(([x, i]) => `<span class="kn-kisi">${esc(x.simge)} ${esc(x.ad)} <button type="button" onclick="KisitKota.geriAl(${i})">Geri al</button></span>`).join('')}</div>` : '');
        if (odak != null) { const o = kap.querySelector(`[data-sira="${odak}"] [data-alan="ad"]`); if (o && o.focus) o.focus(); }
    }

    /** Taslağı doğrular: { hata } ya da kaydedilecek { liste } */
    function nedenleriDogrula(l) {
        const adlar = new Set(), liste = [];
        for (const x of l) {
            const ad = String(x.ad || '').replace(/[<>"&`]/g, '').trim();
            if (!ad) return { hata: 'Adı boş olan sebep var.' };
            const saat = degerOku(x.saat, 40);
            if (!x.pasif) {
                const a = ad.toLocaleLowerCase('tr-TR');
                if (adlar.has(a)) return { hata: `"${ad}" iki kez yazılmış.` };
                adlar.add(a);
                if (!x.haftalik && !x.tarihli) return { hata: `"${ad}" için "Haftalık kısıtta" ya da "Özel tarihte" işaretleyin (kullanılmayacaksa kaldırın).` };
                if (saat.hata) return { hata: `"${ad}" saat sınırı: ${saat.hata}` };
            }
            liste.push({ k: x.k, ad, simge: String(x.simge || '').trim() || '🏷️', haftalik: !!x.haftalik, tarihli: !!x.tarihli, saat: saat.hata ? null : saat.deger, istisna: x.istisna || [], pasif: !!x.pasif });
        }
        if (!liste.some(x => !x.pasif && x.haftalik)) return { hata: 'Haftalık kısıt için en az bir sebep kalmalı.' };
        if (!liste.some(x => !x.pasif && x.tarihli)) return { hata: 'Özel tarih için en az bir sebep kalmalı.' };
        return { liste };
    }

    /** İşlem geçmişi için kısa fark metni */
    function nedenFarki(once, sonra) {
        const saat = (v) => v == null ? 'sınır yok' : `${virgul(v)} sa`;
        return sonra.map(y => {
            const e = once.find(x => x.k === y.k);
            if (!e) return `yeni sebep "${y.ad}" (${saat(y.saat)})`;
            const f = [];
            if (e.ad !== y.ad) f.push(`adı "${y.ad}"`);
            if (e.pasif !== y.pasif) f.push(y.pasif ? 'kaldırıldı' : 'geri alındı');
            if (e.saat !== y.saat) f.push(`${saat(e.saat)} → ${saat(y.saat)}`);
            if (e.haftalik !== y.haftalik) f.push(y.haftalik ? 'haftalıkta açıldı' : 'haftalıkta kapandı');
            if (e.tarihli !== y.tarihli) f.push(y.tarihli ? 'özel tarihte açıldı' : 'özel tarihte kapandı');
            if ([...e.istisna].sort().join() !== [...y.istisna].sort().join()) f.push(`istisna ${y.istisna.length} kişi`);
            return f.length ? `"${e.ad}": ${f.join(', ')}` : '';
        }).filter(Boolean).join('; ');
    }

    const islem = (fn) => (...a) => { if (!yonetici()) return; taslakOku(); nedenleriCiz(fn(...a)); };
    const ekle = islem(() => { taslak.push({ k: 'o' + Date.now().toString(36) + taslak.length, ad: '', simge: '🏷️', haftalik: true, tarihli: true, saat: null, istisna: [], pasif: false, adet: 0, yeni: true }); return taslak.length - 1; });
    const kaldir = islem((i) => { if (taslak[i].yeni) taslak.splice(i, 1); else taslak[i].pasif = true; });
    const geriAl = islem((i) => { taslak[i].pasif = false; });
    const istisnaEkle = islem((i, id) => { if (id && !taslak[i].istisna.includes(String(id))) taslak[i].istisna.push(String(id)); taslak[i].acik = true; });
    const istisnaSil = islem((i, id) => { taslak[i].istisna = taslak[i].istisna.filter(x => x !== String(id)); taslak[i].acik = true; });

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
                <label class="kota-alan">
                    <span><b>Haftalık kısıt sınırı (saat)</b><small>Pzt–Cum ${esc(M.BAS)}–${esc(M.BIT)}, haftada ${esc(M.HAFTALIK_SAAT)} saat üzerinden. Sınava girilemeyen kısa boşluklar da sayılır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="decimal" id="kota-haftalik" value="${k.haftalikSaat == null ? '' : esc(String(k.haftalikSaat).replace('.', ','))}" placeholder="sınır yok (öneri ${esc(oneri.haftalikSaat)})"> / ${esc(M.HAFTALIK_SAAT)} sa</span>
                </label>
                <label class="kota-alan">
                    <span><b>Dönem başına özel tarih kotası (gün)</b><small>Güz ve bahar döneminin her birinde, hafta içi günler (resmî tatil hariç). Mesaiye denk gelen birkaç saatlik kısıt da o günü kullanır.</small></span>
                    <span class="kota-giris"><input type="text" inputmode="numeric" id="kota-ozel" value="${k.ozelGunDonem == null ? '' : esc(k.ozelGunDonem)}" placeholder="sınır yok (öneri ${esc(oneri.ozelGunDonem)})"> gün</span>
                </label>
                <p class="kota-not">Dönemler (akademik takvim): ${donemler.length ? donemler.map(d => `${esc(d.ad)} ${esc(d.bas.split('-').reverse().join('.'))} – ${esc(d.bit.split('-').reverse().join('.'))}`).join(' · ') : 'tanımlı dönem yok (özel tarih kotası uygulanamaz)'}.</p>
                <div class="kota-alan">
                    <span><b>Toplam özel tarih sınırı (gün)</b><small>İki tarih arasında kişi başı toplam. Hafta sonu ve birkaç saatlik kısıt da birer gün sayılır.</small>
                        <span class="kn-tarih"><input type="date" id="kota-toplam-bas" value="${esc(T.bas)}" aria-label="Başlangıç"> – <input type="date" id="kota-toplam-bit" value="${esc(T.bit)}" aria-label="Bitiş"></span></span>
                    <span class="kota-giris"><input type="text" inputmode="numeric" id="kota-toplam" value="${esc(virgul(T.gun))}" placeholder="sınır yok" aria-label="Toplam gün"> gün</span>
                </div>
                <div><b>Sebepler ve haftalık saat sınırları</b>
                    <p class="kota-not">Saat sınırı yalnızca Pzt–Cum 09:00–17:00 arasını sayar. Boş bırakırsanız o sebepte sınır olmaz. Gözetmenler sınırları görmez.</p>
                    <div id="kota-nedenler"></div></div>
                <p class="kota-not">Sınırı aşan kayıt kişinin kendisi için <b>engellenir</b>. Sınırı zaten aşmış kişi kısıtını yalnızca azaltabilir; mevcut kısıtları silinmez. Yönetici, kişi adına eklerken uyarıyı görüp istisna tanıyabilir. Boş bırakılan sınır kapalıdır.</p>
                <div id="kota-hata" class="kota-hata" role="alert"></div>
                ${liste.length ? `<details class="kota-asanlar"><summary>⚠️ Şu an sınırı aşan ${liste.length} kişi</summary><ul>${liste.map(x => `<li>${esc(x.ad)}: haftalık ${String(x.haftalikSa).replace('.', ',')} sa${x.donem ? ` · ${esc(x.donem)} özel tarih ${x.ozelGun} gün` : ''}${x.neden ? ` · ${esc(x.neden)}` : ''}</li>`).join('')}</ul></details>` : ''}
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
        const h = degerOku(document.getElementById('kota-haftalik').value, (window.MESAI_KISIT && window.MESAI_KISIT.HAFTALIK_SAAT) || 40);
        const o = degerOku(document.getElementById('kota-ozel').value, 120);
        if (h.hata || o.hata) { hata.textContent = h.hata ? `Haftalık sınır: ${h.hata}` : `Özel tarih kotası: ${o.hata}`; return; }
        const tg = degerOku(el('kota-toplam').value, 366), tb = el('kota-toplam-bas').value, ts = el('kota-toplam-bit').value;
        if (tg.hata) { hata.textContent = `Toplam özel tarih sınırı: ${tg.hata}`; return; }
        if (!tb || !ts || tb > ts) { hata.textContent = 'Toplam özel tarih sınırı: başlangıç ve bitiş tarihini doğru sırayla girin.'; return; }
        taslakOku();
        const n = nedenleriDogrula(taslak);
        if (n.hata) { hata.textContent = n.hata; return; }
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

    window.KisitKota = { degerOku, asanlar, nedenleriDogrula, nedenFarki, ekle, kaldir, geriAl, istisnaEkle, istisnaSil };
})();
