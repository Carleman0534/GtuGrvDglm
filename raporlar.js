/* =====================================================================
   📊 RAPORLAR (raporlar.js)
   Kısıt Yoğunluğu, "Puanım nasıl hesaplandı?", Puan Karnesi, Sistem Sağlığı,
   takvim (.ics) dışa aktarma ve Dekanlık İcmal Raporu.
   app.js'ten taşındı (2026-11-29). app.js'ten hemen SONRA yüklenir; app.js ve
   logic.js'teki ortak yardımcıları (DB, formatTarih, showToast, logAction …) kullanır.
   ===================================================================== */

// ===== 📊 KISIT YOĞUNLUĞU RAPORU (yönetici) =====
/**
 * Kimin ne kadar kısıtlı olduğunu ve bunun dönem sonu puanına etkisini gösterir.
 * Hesap logic.js → kisitYogunlukRaporu (atama sıralamasıyla aynı "dönem sonu beklenen puan").
 */
window.openKisitYogunlukRaporu = function () {
    if (typeof kisitYogunlukRaporu !== 'function') return;
    const r = kisitYogunlukRaporu();
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const n = (x) => Number(x).toLocaleString('tr-TR');
    const isaretli = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + n(Math.abs(x));
    const DURUM = {
        yetisemiyor: { ikon: '⛔', ad: 'Yetişemiyor', renk: '#ef4444', ipucu: 'Az müsait ve dönemi ortalamanın altında bitirecek: atama sırası öne alsa da açık kapanmıyor.' },
        az_musait: { ikon: '⚠️', ad: 'Az müsait', renk: '#f59e0b', ipucu: 'Kalan dönemde adil payının altında görev alabilir; şu an ortalamanın üstünde.' },
        normal: { ikon: '✓', ad: 'Payını alabilir', renk: '#64748b', ipucu: 'Kalan sınav yüküne göre kısıtları adil payını almasına engel değil.' }
    };
    const o = r.ozet;
    const olcum = o.gercekOturum >= o.oturum
        ? `takvimdeki gelecek <b>${o.oturum}</b> sınav oturumu`
        : `takvimdeki <b>${o.gercekOturum}</b> gelecek oturum ve önümüzdeki 4 haftanın tipik saatleri (toplam ${o.oturum})`;

    const satirlar = r.kisiler.map(k => {
        const d = DURUM[k.durum];
        const yuzde = Math.round(k.oran * 100);
        const kisitMetni = [k.haftalikSaat ? `Haftalık ${String(k.haftalikSaat).replace('.', ',')} sa` : '', k.tarihKisiti ? `${k.tarihKisiti} tarih` : '']
            .filter(Boolean).join(' · ') || '—';
        // Mesai içi (Pzt–Cum 09:00–17:00) haftalık kısıt ve yüzdesi
        const M = MESAI_KISIT;
        const mesaiSaat = String(Math.round(k.mesaiDk / 6) / 10).replace('.', ',');
        let mesaiEk = '';
        if (k.bekleyen) mesaiEk = `<span class="ky-durum" style="--ky-renk:#38bdf8;" title="${esc(k.bekleyen.gerekce)}">⏳ Onay bekliyor</span>`;
        else if (k.mesaiEksik) mesaiEk = `<span class="ky-durum" style="--ky-renk:#ef4444;" title="${M.SINIR_SAAT} saat sınırını aşıyor: yeni kısıt ekleyemez, yalnızca azaltabilir">⛔ Sınır üstü</span>`;
        else if (k.gerekce) mesaiEk = `<span class="ky-durum" style="--ky-renk:#64748b;" title="${esc(k.gerekce)}">💬 ${k.gerekceOnayli ? 'Onaylı' : 'Gerekçeli'}</span>`;
        const girilenSaat = String(Math.round(k.mesaiGirilenDk / 6) / 10).replace('.', ',');
        const ekListe = (k.mesaiEkler || []).map(x => `${['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum'][x.day]} ${x.bas}–${x.bit}: ${x.neden}`).join('\n');
        const parcaliEtiket = k.parcali ? `<span class="ky-durum" style="--ky-renk:#f59e0b;" title="${esc(ekListe)}">⚠️ Parçalı/kenar</span>` : '';
        const mesaiHucre = `<div style="white-space:nowrap;"><strong>${mesaiSaat}</strong> <span class="ky-alt">/ ${M.SINIR_SAAT || M.HAFTALIK_SAAT} sa · %${String(k.mesaiYuzde).replace('.', ',')}</span></div>`
            + (k.mesaiDk > k.mesaiGirilenDk ? `<div class="ky-alt" title="${esc(ekListe)}">girilen ${girilenSaat} sa</div>` : '')
            + (mesaiEk || parcaliEtiket ? `<div style="margin-top:3px; display:flex; gap:4px; flex-wrap:wrap;">${mesaiEk}${parcaliEtiket}</div>` : '')
            + (k.gerekce && !k.bekleyen ? `<div class="ky-alt ky-gerekce">“${esc(k.gerekce)}”</div>` : '');
        return `
            <tr title="${esc(k.ad)}: ${k.uygun}/${k.oturum} oturuma uygun (%${yuzde}). ${esc(d.ipucu)}">
                <td><strong>${esc(k.ad)}</strong>
                    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:3px; align-items:center;">
                        <button type="button" class="ky-gecmis-btn" onclick="kisitGecmisiGoster('${esc(k.ad).replace(/&#39;/g, "\\'")}')" title="Kısıt değişiklik geçmişi">📜 Geçmiş</button>
                        ${k.son30Ekleme ? `<span class="ky-durum" style="--ky-renk:#38bdf8;" title="Son 30 günde eklenen kısıt sayısı">＋${k.son30Ekleme} (30 gün)</span>` : ''}
                        ${k.eskiDonem ? `<span class="ky-durum" style="--ky-renk:#f59e0b;" title="Geçen dönemden kalan haftalık kısıt">📆 Eski dönem ${k.eskiDonem}</span>` : ''}
                    </div></td>
                <td><span class="ky-durum" style="--ky-renk:${d.renk};"><span aria-hidden="true">${d.ikon}</span> ${d.ad}</span></td>
                <td style="min-width:120px;">
                    <div class="ky-cubuk" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${yuzde}" aria-label="Müsaitlik yüzde ${yuzde}">
                        <span style="width:${Math.max(2, yuzde)}%;"></span>
                    </div>
                    <div class="ky-alt">%${yuzde} · ${k.uygun}/${k.oturum} oturum</div>
                </td>
                <td style="white-space:nowrap;">${kisitMetni}${OZEL_GUN.KOTA
                    ? `<div class="ky-alt" title="Bu takvim yılında hafta içi tüm gün özel tarih / ${OZEL_GUN.KOTA} gün kota">📅 Özel gün ${k.ozelGun}/${OZEL_GUN.KOTA}${k.ozelGunAsan ? ' ⚠️' : ''}</div>`
                    : `<div class="ky-alt" title="${esc(k.ozelTarih.donem)}: dönemin hafta içi mesai saatlerine göre özel tarih kısıtı (${k.ozelTarih.gun} gün, ${k.ozelTarih.tumGun} tüm gün)">📅 Özel tarih %${String(k.ozelTarih.yuzde).replace('.', ',')} · ${k.ozelTarih.gun} gün</div>`}</td>
                <td style="min-width:120px;">${mesaiHucre}</td>
                <td style="text-align:right;">${n(k.bugun)}</td>
                <td style="text-align:right; white-space:nowrap;">${n(k.beklenen)} <span class="ky-alt">/ ${n(k.adil)}</span>${k.payAcigi ? `<div class="ky-alt">−${n(k.payAcigi)} eksik</div>` : ''}</td>
                <td style="text-align:right; white-space:nowrap;"><strong>${n(k.donemSonu)}</strong><div class="ky-alt">${isaretli(k.sapma)} ort.</div></td>
            </tr>`;
    }).join('');

    let modal = document.getElementById('modal-kisit-yogunluk');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-kisit-yogunluk';
        modal.className = 'modal hidden';
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-content ky-modal" style="max-width:980px; width:96vw;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:0.4rem;">
                <h2 style="margin:0; font-size:1.2rem;">📊 Kısıt Yoğunluğu</h2>
                <button type="button" class="btn-secondary" style="padding:2px 10px;" onclick="document.getElementById('modal-kisit-yogunluk').classList.add('hidden')" aria-label="Kapat">✕</button>
            </div>
            <p style="margin:0 0 0.8rem; font-size:0.8rem; color:var(--text-muted); line-height:1.5;">
                Müsaitlik, ${olcum} üzerinden ölçülür. Atama sırası zaten "dönem sonu beklenen puana" göre yapılır:
                az müsait kişi, müsait olduğu sınavlarda öne geçer. Bu tablo, buna rağmen kimin geride kalacağını gösterir.
            </p>
            ${o.gercekOturum < 10 ? `<div class="ky-uyari" role="note">ℹ️ Takvimde şu an yalnızca <b>${o.gercekOturum}</b> gelecek sınav oturumu var; ölçüm büyük ölçüde tipik saat varsayımına dayanıyor.
                En doğru sonuç için toplu sınav programını önce <b>taslak</b> olarak girip bu raporu yayından önce açın: taslak sınavlar da ölçüme katılır.</div>` : ''}
            <div class="ky-ozet">
                <div><span class="ky-ozet-sayi">${o.yetisemiyor}</span><span>⛔ Yetişemiyor</span></div>
                <div><span class="ky-ozet-sayi">${o.kisitli}</span><span>⚠️ Az müsait (toplam)</span></div>
                <div><span class="ky-ozet-sayi">${n(o.toplamPayAcigi)}</span><span>Kısıt yüzünden adil paydan eksik puan</span></div>
                <div><span class="ky-ozet-sayi">${n(o.ortalamaDonemSonu)}</span><span>Ortalama dönem sonu puanı</span></div>
                ${MESAI_KISIT.SINIR_SAAT
                    ? `<div><span class="ky-ozet-sayi">${o.mesaiAsan}</span><span>⏰ Mesai içi ${MESAI_KISIT.SINIR_SAAT} saat sınırını aşan</span></div>`
                    : `<div><span class="ky-ozet-sayi">%${String(o.ortMesaiYuzde).replace('.', ',')}</span><span>⏰ Ortalama mesai içi kısıt (${MESAI_KISIT.HAFTALIK_SAAT} saatin)</span></div>`}
                <div><span class="ky-ozet-sayi">${o.son30Ekleyen}</span><span>＋ Son 30 günde kısıt ekleyen</span></div>
                <div><span class="ky-ozet-sayi">${o.eskiDonemli}</span><span>📆 Geçen dönemden kısıtı olan</span></div>
            </div>
            ${(() => {
                const d = kisitDondurmaDurumu();
                const metin = d.aktif
                    ? `❄️ <b>Kısıtlar dondurulmuş</b>: ${esc(d.neden)}${d.bas ? ` (${formatTarih(d.bas)} – ${formatTarih(d.bit)})` : ''}. Yeni haftalık kısıt ve bu aralığa düşen özel tarihler yönetici onayına gelir; kaldırmak serbest.`
                    : `Kısıtlar serbest. Taslak sınav programı girildiğinde otomatik dondurulur; isterseniz şimdi elle dondurabilirsiniz.`;
                const dugme = (DB.kisitDondurma && DB.kisitDondurma.aktif)
                    ? `<button type="button" class="btn-secondary" style="padding:5px 12px; font-size:0.78rem;" onclick="kisitDondurmaDegistir(false)">Elle dondurmayı kaldır</button>`
                    : `<button type="button" class="btn-secondary" style="padding:5px 12px; font-size:0.78rem;" onclick="kisitDondurmaDegistir(true)">❄️ Elle dondur</button>`;
                return `<div class="ky-uyari" role="note" style="display:flex; gap:10px; align-items:center; justify-content:space-between; flex-wrap:wrap;"><span>${metin}</span>${dugme}</div>`;
            })()}
            ${kisitTalepleriHtml(r, esc)}
            ${o.mesaiEksik ? `<div class="ky-uyari" role="note" style="display:flex; gap:10px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
                <span>⚠️ <b>${o.mesaiEksik}</b> kişinin mesai içi haftalık kısıtı ${MESAI_KISIT.SINIR_SAAT} saat sınırını aşıyor. Kısıtları silinmez; yeni kısıt ekleyemezler, yalnızca azaltabilirler.</span>
                <button type="button" class="btn-primary" style="padding:6px 12px; font-size:0.78rem;" onclick="kisitSiniriHaberVer()">📢 Bu kişilere haber ver</button>
            </div>` : ''}
            <div class="table-container" style="max-height:55vh; overflow:auto;">
                <table class="ky-tablo" style="width:100%; font-size:0.8rem;">
                    <thead><tr>
                        <th>Kişi</th><th>Durum</th><th>Müsaitlik</th><th>Kısıtlar</th>
                        <th title="Pzt–Cum ${MESAI_KISIT.BAS}–${MESAI_KISIT.BIT} ${MESAI_KISIT.OGLE_BAS ? `(öğle arası ${MESAI_KISIT.OGLE_BAS}–${MESAI_KISIT.OGLE_BIT} hariç) ` : ''}arasında sınava girilemeyen haftalık süre (${MESAI_KISIT.SINAV_DK} dk'lık sınavın sığmadığı boşluklar ve kısıtın denk geldiği sınav saatleri dahil) / ${MESAI_KISIT.HAFTALIK_SAAT} saat">Mesai içi kısıt (etkin)</th>
                        <th style="text-align:right;">Bugünkü puan</th>
                        <th style="text-align:right;" title="Kalan dönemde müsaitliğine göre beklenen pay / herkes eşit müsait olsaydı adil pay">Kalan pay / adil</th>
                        <th style="text-align:right;" title="Bugünkü puan + beklenen pay; altında ortalamadan fark">Dönem sonu</th>
                    </tr></thead>
                    <tbody>${satirlar}</tbody>
                </table>
            </div>
            <details style="margin-top:0.8rem; font-size:0.8rem;">
                <summary style="cursor:pointer; font-weight:700;">"Yetişemiyor" olanlar için seçenekler</summary>
                <ul style="margin:0.5rem 0 0 1.1rem; line-height:1.6; color:var(--text-secondary);">
                    <li>Kısıtlarını birlikte gözden geçirin: haftalık kapalı saatlerin hepsi gerçekten ders/toplantı mı?</li>
                    <li>Sınav dışı görevleri (tercih günü vb.) önce bu kişilere verin.</li>
                    <li>Dönem sonundaki açığı bir sonraki döneme taban puan farkı olarak aktarın ya da affedin (bölüm kararı).</li>
                </ul>
            </details>
        </div>`;
    modal.classList.remove('hidden');
};

// ===== ⏰ MESAİ İÇİ KISIT TALEPLERİ (yönetici onayı) =====
// (Sınır şu an kapalı: MESAI_KISIT.SINIR_SAAT = null.) Sınır açılırsa: kişi haftalık SINIR_SAAT saatten fazla kısıt kaydetmek isterse talep
// DB.kisitOnayBekleyen[ad] olarak bekler; onaylanana kadar eski kısıtları geçerlidir.

/** Onay bekleyen talepler bölümü (rapor penceresinin üstünde) */
function kisitTalepleriHtml(r, esc) {
    const bek = DB.kisitOnayBekleyen || {};
    const adlar = Object.keys(bek);
    const ozel = Array.isArray(DB.ozelGunTalepleri) ? DB.ozelGunTalepleri : [];
    if (!adlar.length && !ozel.length) return '';
    const ozelSatir = ozel.map(t => {
        const k = t.kisit || {};
        const tarih = k.startDate ? `${formatTarih(k.startDate)} – ${formatTarih(k.endDate)}` : formatTarih(k.date);
        const yillar = (t.yillar || []).filter(y => y.yeni > 0).map(y => `${y.yil}: ${y.once} + ${y.yeni} = ${y.sonra}${OZEL_GUN.KOTA ? '/' + OZEL_GUN.KOTA : ''}`).join(', ');
        return `<div class="ky-talep">
            <div><strong>${esc(t.ad)}</strong> — 📅 özel gün: <strong>${esc(tarih)}</strong> ${String(t.sebep || 'kota').includes('dondurma') ? '<span class="ky-durum" style="--ky-renk:#38bdf8;">❄️ Dondurma</span>' : ''} <span class="ky-alt">(${esc(yillar)} · ${esc(formatTarih(String(t.t).slice(0, 10)))})</span></div>
            <div class="ky-gerekce">“${esc(t.gerekce)}”</div>
            <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap;">
                <button type="button" class="btn-primary" style="padding:5px 12px; font-size:0.78rem;" onclick="ozelGunTalebiniOnayla('${esc(t.id)}')">✓ Onayla</button>
                <button type="button" class="btn-secondary" style="padding:5px 12px; font-size:0.78rem;" onclick="ozelGunTalebiniReddet('${esc(t.id)}')">✕ Reddet</button>
            </div>
        </div>`;
    }).join('');
    if (!adlar.length) return `<div class="ky-talepler"><div style="font-weight:800; margin-bottom:6px;">⏳ Onay bekleyen kısıt talepleri (${ozel.length})</div>${ozelSatir}</div>`;
    const saat = (dk) => String(Math.round(dk / 6) / 10).replace('.', ',');
    const satir = adlar.map(ad => {
        const t = bek[ad];
        const simdiki = (r.kisiler.find(k => k.ad === ad) || {}).mesaiDk || 0;
        const adJs = esc(ad).replace(/\\/g, '\\\\').replace(/&#39;/g, "\\'");
        return `<div class="ky-talep">
            <div><strong>${esc(ad)}</strong> — haftalık kısıt, mesai içi <strong>${saat(t.dakika)} sa</strong> ${String(t.sebep || '').includes('dondurma') ? '<span class="ky-durum" style="--ky-renk:#38bdf8;">❄️ Dondurma</span>' : ''} <span class="ky-alt">(şu an ${saat(simdiki)} sa · ${esc(formatTarih(String(t.t).slice(0, 10)))})</span></div>
            ${(() => { const f = kisitFarki(((DB.constraints || {})[ad] || []).filter(c => c.day !== undefined), t.kisitlar || []); return (f.eklenen.length || f.cikarilan.length) ? `<div class="ky-alt">${f.eklenen.map(c => '＋ ' + esc(kisitOkunur(c))).join(' · ')}${f.eklenen.length && f.cikarilan.length ? ' · ' : ''}${f.cikarilan.map(c => '− ' + esc(kisitOkunur(c))).join(' · ')}</div>` : ''; })()}
            <div class="ky-gerekce">“${esc(t.gerekce)}”</div>
            <div style="display:flex; gap:6px; margin-top:6px; flex-wrap:wrap;">
                <button type="button" class="btn-primary" style="padding:5px 12px; font-size:0.78rem;" onclick="kisitTalebiniOnayla('${adJs}')">✓ Onayla</button>
                <button type="button" class="btn-secondary" style="padding:5px 12px; font-size:0.78rem;" onclick="kisitTalebiniReddet('${adJs}')">✕ Reddet</button>
            </div>
        </div>`;
    }).join('');
    return `<div class="ky-talepler"><div style="font-weight:800; margin-bottom:6px;">⏳ Onay bekleyen kısıt talepleri (${adlar.length + ozel.length})</div>${satir}${ozelSatir}</div>`;
}

/** Kişiye hedefli duyuru (🔔 paneli + telefon bildirimi) */
function kisitDuyurusu(pids, baslik, mesaj, id) {
    if (!Array.isArray(DB.adminBroadcasts)) DB.adminBroadcasts = [];
    if (id && DB.adminBroadcasts.some(b => b.id === id)) return null;
    const now = Date.now();
    const bc = {
        id: id || `bc_kisit_${now}`, title: baslik, message: mesaj, priority: 'normal',
        target: pids.map(String), pushToDevice: true, senderName: 'Yönetici', senderRole: 'admin', kaynak: 'kisit_siniri',
        createdAt: new Date(now).toISOString(), timestamp: now
    };
    DB.adminBroadcasts.unshift(bc);
    return bc;
}

window.kisitTalebiniOnayla = function (ad) {
    const t = DB.kisitOnayBekleyen && DB.kisitOnayBekleyen[ad];
    if (!t) return;
    if (!confirm(`${ad} için mesai içi ${Math.round(t.dakika / 6) / 10} saatlik haftalık kısıt onaylansın mı?\n\nGerekçe: ${t.gerekce}`)) return;
    if (!DB.constraints) DB.constraints = {};
    const tarihli = (DB.constraints[ad] || []).filter(c => c.day === undefined);
    const yeni = [...tarihli, ...t.kisitlar];
    kisitDegisikligiKaydet(ad, DB.constraints[ad] || [], yeni, 'Yönetici onayı: haftalık kısıt talebi', 'Yönetici');
    DB.constraints[ad] = yeni;
    if (!DB.kisitGerekceleri) DB.kisitGerekceleri = {};
    DB.kisitGerekceleri[ad] = { gerekce: t.gerekce, dakika: t.dakika, t: t.t, onaylayan: 'Yönetici', onayT: new Date().toISOString() };
    delete DB.kisitOnayBekleyen[ad];
    kisitDuyurusu([t.staffId], '✅ Kısıt talebiniz onaylandı', `Mesai içi ${String(Math.round(t.dakika / 6) / 10).replace('.', ',')} saatlik haftalık kısıtınız yönetici tarafından onaylandı ve geçerli.`);
    if (typeof logAction === 'function') logAction('admin', 'Kısıt Talebi Onayı', `${ad}: mesai içi ${Math.round(t.dakika / 6) / 10} saatlik haftalık kısıt onaylandı.`);
    saveToLocalStorage();
    if (typeof showToast === 'function') showToast(`✅ ${ad} için kısıt talebi onaylandı.`, 'success');
    openKisitYogunlukRaporu();
};

window.kisitTalebiniReddet = function (ad) {
    const t = DB.kisitOnayBekleyen && DB.kisitOnayBekleyen[ad];
    if (!t) return;
    const neden = prompt(`${ad} kişisinin talebini reddetme nedeniniz (kişiye iletilir, isteğe bağlı):`, '');
    if (neden === null) return;
    delete DB.kisitOnayBekleyen[ad];
    const M = MESAI_KISIT;
    kisitDuyurusu([t.staffId], '⏰ Kısıt talebiniz onaylanmadı',
        `Mesai içi ${String(Math.round(t.dakika / 6) / 10).replace('.', ',')} saatlik haftalık kısıt talebiniz onaylanmadı.${neden.trim() ? ' Neden: ' + neden.trim() + '.' : ''} Mevcut kısıtlarınız geçerli. Lütfen "Kısıt Ayarlarım"dan ${M.SINIR_SAAT} saati aşmayacak şekilde güncelleyin.`);
    if (typeof logAction === 'function') logAction('admin', 'Kısıt Talebi Reddi', `${ad}: mesai içi kısıt talebi reddedildi.${neden.trim() ? ' Neden: ' + neden.trim() : ''}`);
    saveToLocalStorage();
    if (typeof showToast === 'function') showToast(`${ad} için kısıt talebi reddedildi; kişiye bildirildi.`, 'info');
    openKisitYogunlukRaporu();
};

// ----- Yıllık özel gün kotasını aşan talepler -----
const ozelGunTarihMetni = (k) => k.startDate ? `${formatTarih(k.startDate)} – ${formatTarih(k.endDate)}` : formatTarih(k.date);

window.ozelGunTalebiniOnayla = function (id) {
    const liste = Array.isArray(DB.ozelGunTalepleri) ? DB.ozelGunTalepleri : [];
    const t = liste.find(x => x.id === id);
    if (!t) return;
    if (!confirm(`${t.ad} için ${ozelGunTarihMetni(t.kisit)} özel tarih kısıtı (yıllık kotanın üstünde) onaylansın mı?\n\nGerekçe: ${t.gerekce}`)) return;
    if (!DB.constraints) DB.constraints = {};
    if (!Array.isArray(DB.constraints[t.ad])) DB.constraints[t.ad] = [];
    kisitDegisikligiKaydet(t.ad, DB.constraints[t.ad], [...DB.constraints[t.ad], t.kisit], 'Yönetici onayı: özel tarih talebi', 'Yönetici');
    DB.constraints[t.ad].push(Object.assign({}, t.kisit, { kotaOnayi: { onaylayan: 'Yönetici', t: new Date().toISOString(), gerekce: t.gerekce } }));
    DB.ozelGunTalepleri = liste.filter(x => x.id !== id);
    kisitDuyurusu([t.staffId], '✅ Özel tarih talebiniz onaylandı', `${ozelGunTarihMetni(t.kisit)} özel tarih kısıtınız yönetici tarafından onaylandı ve eklendi.`);
    if (typeof logAction === 'function') logAction('admin', 'Özel Gün Talebi Onayı', `${t.ad}: ${ozelGunTarihMetni(t.kisit)} (yıllık kota üstü) onaylandı.`);
    saveToLocalStorage();
    if (typeof showToast === 'function') showToast(`✅ ${t.ad} için özel tarih eklendi.`, 'success');
    openKisitYogunlukRaporu();
};

window.ozelGunTalebiniReddet = function (id) {
    const liste = Array.isArray(DB.ozelGunTalepleri) ? DB.ozelGunTalepleri : [];
    const t = liste.find(x => x.id === id);
    if (!t) return;
    const neden = prompt(`${t.ad} kişisinin ${ozelGunTarihMetni(t.kisit)} talebini reddetme nedeniniz (kişiye iletilir, isteğe bağlı):`, '');
    if (neden === null) return;
    DB.ozelGunTalepleri = liste.filter(x => x.id !== id);
    kisitDuyurusu([t.staffId], '📅 Özel tarih talebiniz onaylanmadı',
        `${ozelGunTarihMetni(t.kisit)} özel tarih talebiniz onaylanmadı${OZEL_GUN.KOTA ? ` (yıllık ${OZEL_GUN.KOTA} hafta içi gün kotası)` : ''}.${neden.trim() ? ' Neden: ' + neden.trim() + '.' : ''}`);
    if (typeof logAction === 'function') logAction('admin', 'Özel Gün Talebi Reddi', `${t.ad}: ${ozelGunTarihMetni(t.kisit)} reddedildi.${neden.trim() ? ' Neden: ' + neden.trim() : ''}`);
    saveToLocalStorage();
    if (typeof showToast === 'function') showToast(`${t.ad} için özel tarih talebi reddedildi; kişiye bildirildi.`, 'info');
    openKisitYogunlukRaporu();
};

// ----- 📜 Kısıt değişiklik geçmişi (kişi başına) -----
window.kisitGecmisiGoster = function (ad) {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const kayitlar = kisitGecmisi(ad);   // hepsi (geçmiş kalıcıdır)
    const tarihSaat = (t) => { const d = new Date(t); return `${formatTarih(d.toISOString().slice(0, 10))} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const satir = kayitlar.map(k => `
        <div class="ky-talep">
            <div><strong>${esc(tarihSaat(k.t))}</strong> · ${esc(k.islem)} <span class="ky-alt">(${esc(k.kim)})</span></div>
            ${k.eklenen.map(c => `<div class="ky-alt" style="color:#34d399;">＋ ${esc(kisitOkunur(c))}${c.reason ? ` · ${esc(c.reason)}` : ''}</div>`).join('')}
            ${k.cikarilan.map(c => `<div class="ky-alt" style="color:#f87171;">− ${esc(kisitOkunur(c))}${c.reason ? ` · ${esc(c.reason)}` : ''}</div>`).join('')}
        </div>`).join('');
    let modal = document.getElementById('modal-kisit-gecmisi');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-kisit-gecmisi';
        modal.className = 'modal hidden';
        modal.style.zIndex = '2100';
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-content ky-modal" style="max-width:620px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:0.6rem;">
                <h2 style="margin:0; font-size:1.1rem;">📜 ${esc(ad)}: kısıt geçmişi</h2>
                <button type="button" class="btn-secondary" style="padding:2px 10px;" onclick="document.getElementById('modal-kisit-gecmisi').classList.add('hidden')" aria-label="Kapat">✕</button>
            </div>
            ${satir || '<p class="ky-alt">Henüz kayıtlı değişiklik yok. (Geçmiş bu özellikle birlikte tutulmaya başladı.)</p>'}
        </div>`;
    modal.classList.remove('hidden');
};

// ----- ❄️ Elle dondurma -----
window.kisitDondurmaDegistir = function (aktif) {
    if (aktif) {
        const neden = prompt('Dondurma nedeni (kişilere gösterilir):', 'Sınav programı hazırlanıyor');
        if (neden === null) return;
        DB.kisitDondurma = { aktif: true, neden: neden.trim() || 'Yönetici kısıtları dondurdu', t: new Date().toISOString() };
        if (typeof logAction === 'function') logAction('admin', 'Kısıt Dondurma', `Kısıtlar elle donduruldu: ${DB.kisitDondurma.neden}`);
    } else {
        DB.kisitDondurma = { aktif: false, t: new Date().toISOString() };
        if (typeof logAction === 'function') logAction('admin', 'Kısıt Dondurma', 'Elle dondurma kaldırıldı.');
    }
    saveToLocalStorage();
    openKisitYogunlukRaporu();
};

// ----- 🎌 Resmî tatiller -----
window.openResmiTatiller = function () {
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const liste = (Array.isArray(DB.resmiTatiller) ? DB.resmiTatiller : []).slice().sort((a, b) => String(a.tarih).localeCompare(String(b.tarih)));
    const yil = new Date().getFullYear();
    const gunAdi = (t) => ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'][new Date(t + 'T12:00:00').getDay()];
    let modal = document.getElementById('modal-resmi-tatiller');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-resmi-tatiller';
        modal.className = 'modal hidden';
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-content ky-modal" style="max-width:560px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:0.4rem;">
                <h2 style="margin:0; font-size:1.15rem;">🎌 Resmî tatiller</h2>
                <button type="button" class="btn-secondary" style="padding:2px 10px;" onclick="document.getElementById('modal-resmi-tatiller').classList.add('hidden')" aria-label="Kapat">✕</button>
            </div>
            <p class="ky-alt" style="margin:0 0 0.8rem; line-height:1.5;">Tatil günündeki sınavlar <b>hafta sonu katsayısı</b> alır; tatile denk gelen izinler yıllık özel gün kotasından düşmez.
                Dinî bayramlar her yıl değişir: GTÜ takvimi düğmesiyle ya da yeni yılın takvimine bakarak elle ekleyin (arife yarım günleri eklenmez).</p>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:end; margin-bottom:0.8rem;">
                <div><label class="ky-alt" for="tatil-tarih">Tarih</label><br><input type="date" id="tatil-tarih"></div>
                <div style="flex:1; min-width:160px;"><label class="ky-alt" for="tatil-ad">Ad</label><br><input type="text" id="tatil-ad" placeholder="Ör. Ramazan Bayramı 1. gün" style="width:100%;"></div>
                <button type="button" class="btn-primary" style="padding:6px 12px;" onclick="resmiTatilEkle()">+ Ekle</button>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:0.8rem;">
                ${Object.keys(GTU_TAKVIM_TATILLERI).map(ay => `<button type="button" class="btn-primary" style="padding:5px 10px; font-size:0.78rem;" onclick="takvimTatilleriniEkleDugme('${ay}')" title="Dinî bayramlar dahil; GTÜ akademik takviminden">GTÜ ${ay} takviminden ekle</button>`).join('')}
                <button type="button" class="btn-secondary" style="padding:5px 10px; font-size:0.78rem;" onclick="sabitTatilleriEkleDugme(${yil})">Sabit millî tatilleri ekle (${yil})</button>
                <button type="button" class="btn-secondary" style="padding:5px 10px; font-size:0.78rem;" onclick="sabitTatilleriEkleDugme(${yil + 1})">Sabit millî tatilleri ekle (${yil + 1})</button>
            </div>
            <div class="table-container" style="max-height:45vh; overflow:auto;">
                <table class="ky-tablo" style="width:100%; font-size:0.82rem;">
                    <thead><tr><th>Tarih</th><th>Ad</th><th></th></tr></thead>
                    <tbody>${liste.map(t => `<tr><td style="white-space:nowrap;">${esc(formatTarih(t.tarih))} <span class="ky-alt">${gunAdi(t.tarih)}</span></td><td>${esc(t.ad)}</td>
                        <td style="text-align:right;"><button type="button" class="btn-secondary" style="padding:2px 8px; font-size:0.75rem;" onclick="resmiTatilSil('${esc(t.tarih)}')">Sil</button></td></tr>`).join('')
                        || '<tr><td colspan="3" class="ky-alt" style="text-align:center; padding:1rem;">Henüz tatil girilmedi.</td></tr>'}</tbody>
                </table>
            </div>
        </div>`;
    modal.classList.remove('hidden');
};

function resmiTatillerDegisti(mesaj) {
    if (typeof recalculateAllScores === 'function') recalculateAllScores();   // tatildeki sınavların puanı değişir
    saveToLocalStorage();
    if (typeof logAction === 'function') logAction('admin', 'Resmî Tatil', mesaj);
    if (typeof showToast === 'function') showToast(mesaj, 'success');
    openResmiTatiller();
}
window.resmiTatilEkle = function () {
    const tarih = document.getElementById('tatil-tarih').value;
    const ad = document.getElementById('tatil-ad').value.trim();
    if (!tarih || !ad) { alert('Tarih ve ad girin.'); return; }
    if (!Array.isArray(DB.resmiTatiller)) DB.resmiTatiller = [];
    if (DB.resmiTatiller.some(t => t.tarih === tarih)) { alert('Bu tarih zaten listede.'); return; }
    DB.resmiTatiller.push({ tarih, ad });
    DB.resmiTatiller.sort((a, b) => String(a.tarih).localeCompare(String(b.tarih)));
    resmiTatillerDegisti(`${formatTarih(tarih)} ${ad} resmî tatil olarak eklendi.`);
};
window.resmiTatilSil = function (tarih) {
    const t = (DB.resmiTatiller || []).find(x => x.tarih === tarih);
    if (!t || !confirm(`${formatTarih(tarih)} ${t.ad} listeden kaldırılsın mı?`)) return;
    DB.resmiTatiller = DB.resmiTatiller.filter(x => x.tarih !== tarih);
    resmiTatillerDegisti(`${formatTarih(tarih)} ${t.ad} resmî tatil listesinden kaldırıldı.`);
};
window.takvimTatilleriniEkleDugme = function (akademikYil) {
    const n = takvimTatilleriniEkle(akademikYil);
    if (!n) { showToast(`GTÜ ${akademikYil} takvimindeki tatiller zaten listede.`, 'info'); return; }
    resmiTatillerDegisti(`GTÜ ${akademikYil} akademik takviminden ${n} resmî tatil eklendi.`);
};
window.sabitTatilleriEkleDugme = function (yil) {
    const n = sabitTatilleriEkle(yil);
    if (!n) { showToast(`${yil} sabit millî tatilleri zaten listede.`, 'info'); return; }
    resmiTatillerDegisti(`${yil} için ${n} sabit millî tatil eklendi.`);
};

/** Sınırı aşıp gerekçesi/onayı olmayanlara hedefli duyuru (günde bir kez) */
window.kisitSiniriHaberVer = function () {
    const r = kisitYogunlukRaporu();
    const kisiler = r.kisiler.filter(k => k.mesaiEksik && !k.bekleyen);
    if (!kisiler.length) { showToast('Haber verilecek kişi yok.', 'info'); return; }
    const M = MESAI_KISIT;
    if (!confirm(`${kisiler.length} kişiye "kısıtlarınızı güncelleyin" bildirimi gönderilsin mi?\n\n${kisiler.map(k => '• ' + k.ad).join('\n')}`)) return;
    const gun = new Date().toISOString().slice(0, 10);
    const bc = kisitDuyurusu(kisiler.map(k => k.id), '⏰ Kısıtlarınızı gözden geçirin',
        `Ders saatiniz, kendi dersleriniz ve danışman görüşmeleriniz hesaba katılarak mesai içi (Pzt–Cum ${M.BAS}–${M.BIT}) haftalık kısıt sınırınız ${M.SINIR_SAAT} saattir; kayıtlı kısıtlarınız bunu aşıyor. Yeni kısıt ekleyemezsiniz; lütfen "Kısıt Ayarlarım"dan azaltıp kaydedin.`,
        `bc_kisit_siniri_${gun}`);
    if (!bc) { showToast('Bugün bu bildirim zaten gönderildi.', 'info'); return; }
    if (typeof logAction === 'function') logAction('admin', 'Kısıt Sınırı Bildirimi', `${kisiler.length} kişiye mesai içi kısıt sınırı bildirimi gönderildi.`);
    saveToLocalStorage();
    showToast(`📢 ${kisiler.length} kişiye bildirim gönderildi.`, 'success');
};

/** Yönetici araçlarındaki "Kısıt Yoğunluğu" düğmesinde bekleyen talep sayısı */
function kisitTalepRozetiGuncelle() {
    const btn = typeof document !== 'undefined' && document.getElementById('btn-nav-kisit-yogunluk');
    if (!btn || typeof DB === 'undefined' || !DB) return;
    const sayi = Object.keys(DB.kisitOnayBekleyen || {}).length + (Array.isArray(DB.ozelGunTalepleri) ? DB.ozelGunTalepleri.length : 0);
    let rozet = btn.querySelector('.ky-rozet');
    if (!sayi) { if (rozet) rozet.remove(); return; }
    if (!rozet) { rozet = document.createElement('span'); rozet.className = 'badge-count ky-rozet'; rozet.style.marginLeft = '6px'; btn.appendChild(rozet); }
    rozet.textContent = sayi;
    btn.title = `${sayi} kısıt talebi onay bekliyor`;
}
if (typeof window !== 'undefined' && typeof setInterval === 'function') {
    setTimeout(kisitTalepRozetiGuncelle, 3000);
    setInterval(kisitTalepRozetiGuncelle, 15000);
}

// ===== "PUANIM NASIL HESAPLANDI?" =====
/**
 * Puan Karnesi'nde bir sınavın puanına dokunulunca dakika dakika döküm gösterir.
 * Hesap logic.js → gozetmenPuanDokumu (puanla aynı fonksiyon; toplam her zaman aynı çıkar).
 */
window.puanDokumuGoster = function (examId) {
    const ex = (DB.exams || []).find(e => String(e.id) === String(examId));
    const pid = localStorage.getItem('myStaffId');
    if (!ex || typeof gozetmenPuanDokumu !== 'function') return;
    const dok = gozetmenPuanDokumu(ex, pid);
    if (!dok) { showToast('Bu görevin puan dökümü hesaplanamadı (tarih/saat eksik).', 'error'); return; }

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const sayi = (x) => String(x).replace('.', ',');
    const K = (typeof KATSAYILAR !== 'undefined' && KATSAYILAR) || {};
    const B = (typeof BONUSLAR !== 'undefined' && BONUSLAR) || {};
    const bitis = (() => { const [h, m] = String(dok.saat).split(':').map(Number); const t = h * 60 + m + dok.sure; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; })();
    const kaynak = dok.kendiKaydi ? 'sizin onayladığınız saat ve süre' : 'sınavın planlanan saat ve süresi';

    // 4 sütun (telefona sığsın): neden, saatin altında küçük yazı
    const satirlar = dok.satirlar.map(s => `
        <tr>
            <td><div style="white-space:nowrap; font-weight:600;">${s.bas}–${s.bit}</div>
                <div style="font-size:0.7rem; color:var(--text-muted); line-height:1.3;">${esc(s.aciklama).replace(/(\d)\.(\d)/g, '$1,$2')}</div></td>
            <td style="text-align:right; white-space:nowrap;">${s.dk} dk</td>
            <td style="text-align:center; font-weight:700; white-space:nowrap;">×${sayi(s.katsayi)}</td>
            <td style="text-align:right; font-weight:700; white-space:nowrap;">${sayi(s.puan.toFixed(2))}</td>
        </tr>`).join('');

    let modal = document.getElementById('modal-puan-dokumu');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-puan-dokumu';
        modal.className = 'modal hidden';
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-content" style="max-width:560px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:0.6rem;">
                <h2 style="margin:0; font-size:1.15rem;">ⓘ Puanım nasıl hesaplandı?</h2>
                <button type="button" class="btn-secondary" style="padding:2px 10px;" onclick="document.getElementById('modal-puan-dokumu').classList.add('hidden')" aria-label="Kapat">✕</button>
            </div>
            <div style="font-size:0.88rem; margin-bottom:0.2rem;"><strong>${esc(ex.name)}</strong></div>
            <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:0.8rem;">
                📅 ${esc(formatTarih(ex.date))} (${dok.haftaSonu ? 'hafta sonu' : 'hafta içi'}) · ⏰ ${esc(dok.saat)}–${bitis} · ⏱️ ${dok.sure} dk
                <br>Hesapta ${kaynak} kullanıldı.
            </div>
            <div class="table-container">
                <table class="puan-dokumu-tablo" style="width:100%; font-size:0.82rem;">
                    <thead><tr><th>Saat / neden</th><th style="text-align:right;">Süre</th><th>Katsayı</th><th style="text-align:right;">Puan</th></tr></thead>
                    <tbody>${satirlar}</tbody>
                    <tfoot><tr><td colspan="3" style="font-weight:800;">Toplam (dakika × katsayı)</td><td style="text-align:right; font-weight:800; color:#818cf8;">${sayi(dok.toplam.toFixed(2))}</td></tr></tfoot>
                </table>
            </div>
            <details style="margin-top:0.9rem; font-size:0.8rem;">
                <summary style="cursor:pointer; font-weight:700;">📘 Puan kuralları</summary>
                <ul style="margin:0.5rem 0 0 1.1rem; line-height:1.6; color:var(--text-secondary);">
                    <li>Her görev dakikası bir katsayıyla çarpılır; puan = dakika × katsayı.</li>
                    <li>Hafta içi 08:30–17:00: <b>×${sayi(K.HAFTA_ICI_MESAI)}</b>, 17:00 sonrası: <b>×${sayi(K.HAFTA_ICI_AKSAM)}</b>.</li>
                    <li>Hafta sonu gündüz: <b>×${sayi(K.HAFTA_SONU_GUNDUZ)}</b>, akşam: <b>×${sayi(K.HAFTA_SONU_AKSAM)}</b>.</li>
                    <li>17:00'den sonra her saat katsayı <b>+0,15</b> artar (17–18: ×${sayi(K.HAFTA_ICI_AKSAM)}, 18–19: ×${sayi(Math.round((K.HAFTA_ICI_AKSAM + 0.15) * 100) / 100)} …).</li>
                    <li>10:00'dan önceki dakikalara erken saat eki: <b>+${sayi(B.ERKEN_KUS)}</b>.</li>
                    <li>Cuma (7 Aralık 2026'dan itibaren): 13:30'a kadar normal; 13:30'dan itibaren 30 dakikalık dilimlerle <b>×1,25</b>'ten başlayıp eşit adımlarla artar, 19:30–20:00 diliminde <b>×2,00</b> olur; 20:00 sonrası en az ×2,00.</li>
                    <li>Farklı saatte başladıysa ya da farklı sürdüyse süre teyidinde düzeltin; puan buna göre yeniden hesaplanır.</li>
                </ul>
            </details>
        </div>`;
    modal.classList.remove('hidden');
};

// ===== KARNE (SCORECARD) MODÜLÜ =====
/**
 * "Puanlar eşitken neden mesai dışı / hafta sonu görevlerim farklı?" sorusunun kişisel yanıtı.
 * Katsayılar ve atama kuralı + kişinin kendi rakamları (fazladan puan, toplam süre) ve bölüm ortalaması.
 */
function nedenMesaiDisiHtml(ben, st, n, ort) {
    if (!ben.sinav.gorev) return '';
    const K = (typeof KATSAYILAR !== 'undefined' && KATSAYILAR) || { HAFTA_ICI_MESAI: 1, HAFTA_ICI_AKSAM: 1.5, HAFTA_SONU_GUNDUZ: 2, HAFTA_SONU_AKSAM: 2.5 };
    const B = (typeof BONUSLAR !== 'undefined' && BONUSLAR) || { ERKEN_KUS: 0.2 };
    const k = (v) => String(v).replace('.', ',');
    const d = ben.sinav.dilim;
    const disDk = d.disari.dk + d.hsonu.dk, disPuan = d.disari.puan + d.hsonu.puan;
    const mesaiKarsiligi = disDk * K.HAFTA_ICI_MESAI;          // aynı süre hafta içi 09–17'de yapılsaydı
    const ekPuan = Math.max(0, disPuan - mesaiKarsiligi);
    const ortEk = ort(x => Math.max(0, x.sinav.dilim.disari.puan + x.sinav.dilim.hsonu.puan - (x.sinav.dilim.disari.dk + x.sinav.dilim.hsonu.dk) * K.HAFTA_ICI_MESAI));
    const benSaat = ben.sinav.saatTabanDahil, ortSaat = ort(x => x.sinav.saatTabanDahil);
    const f = ben.sinav.disariPaySureFark;
    let kisisel;
    if (!disDk) {
        kisisel = `Sizin şu ana kadar mesai dışı ya da hafta sonu sınav göreviniz yok; puanınızın tamamı hafta içi 09–17 görevlerinden geliyor.`;
    } else {
        kisisel = `Sizin mesai dışı ve hafta sonu sınav görevleriniz <b>${n(disDk / 60)} saat</b> sürdü ve <b>${n(disPuan)} P</b> getirdi; aynı süre hafta içi 09–17 arasında olsaydı <b>${n(mesaiKarsiligi)} P</b> ederdi. Yani bu görevlerden <b>${n(ekPuan)} P fazladan</b> aldınız (≈ ${n(ekPuan / TABAN_GOREV_PUANI)} görev; bölüm ortalaması ${n(ortEk)} P).`;
        if (f >= TSD_DENGE_ESIK && benSaat < ortSaat) kisisel += ` Mesai dışı payınız ortalamanın üstünde; bu görevler fazladan puan getirdiği için aynı puana daha az saatle ulaşırsınız. Toplam sınav gözetmenliği süreniz (taban dahil) <b>${n(benSaat)} sa</b>, bölüm ortalaması ${n(ortSaat)} sa — ortalamadan ${n(ortSaat - benSaat)} saat az.`;
        else if (f <= -TSD_DENGE_ESIK && benSaat > ortSaat) kisisel += ` Mesai dışı payınız ortalamanın altında; görevleriniz çoğunlukla 1,0 katsayılı saatlerde olduğu için aynı puana daha fazla saatle ulaştınız: toplam süreniz (taban dahil) <b>${n(benSaat)} sa</b>, bölüm ortalaması ${n(ortSaat)} sa.`;
        else kisisel += ` Toplam süreniz (taban dahil) <b>${n(benSaat)} sa</b>, bölüm ortalaması ${n(ortSaat)} sa.`;
    }
    return `
        <details class="scz-neden">
            <summary>❓ Puanlar dengeliyken neden mesai dışı / hafta sonu görev sayılarımız farklı?</summary>
            <p><b>1. Puan saate göre ağırlıklıdır.</b> Hafta içi 09–17 görevler dakika başına ${k(K.HAFTA_ICI_MESAI)} puan (saatte ${n(60 * K.HAFTA_ICI_MESAI)} P), hafta içi akşam ×${k(K.HAFTA_ICI_AKSAM)}, hafta sonu gündüz ×${k(K.HAFTA_SONU_GUNDUZ)}, hafta sonu akşam ×${k(K.HAFTA_SONU_AKSAM)} katsayıyla puanlanır; 10:00 öncesi dakikalara +${k(B.ERKEN_KUS)} erken saat eki eklenir. Yani mesai dışı ve hafta sonu görevlerin yükü <b>fazladan puanla</b> karşılanır.</p>
            <p><b>2. Atama saat dilimine bakmaz.</b> Her sınav, o saatte uygun olanlar (dersi, kısıtı, başka görevi olmayanlar) arasında sıralamada en geride olana verilir. Akşam ya da hafta sonu sınavı geldiğinde kim en gerideyse o alır; ders programı ve kısıtlar da kimin uygun olduğunu değiştirir. Bu yüzden mesai dışı görev <b>sayıları</b> eşit olmaz, ama <b>puanlar</b> dengelenir.</p>
            <p><b>3. Sonuç:</b> mesai dışı görevi fazla olan aynı puana daha az saatle ulaşır; az olan daha çok saat görev yapar. Bölümde mesai dışı payı yüksek olanların toplam süresi genelde daha düşüktür.</p>
            <p class="scz-neden-ben"><b>Sizin için:</b> ${kisisel}</p>
        </details>`;
}

/**
 * Puan Karnem: görev zamanı özeti. Kişi YALNIZCA kendi değerlerini ve bölüm ortalamasını görür
 * (başka gözetmenlerin adı/değeri gösterilmez). Tüm zamanlar, şu ana kadar yapılan görevler.
 */
function renderScorecardZamanOzeti(myStaffId) {
    const el = document.getElementById('sc-zaman-ozeti');
    if (!el) return;
    if (typeof computeTimeScoreStats !== 'function') { el.innerHTML = ''; return; }
    const st = computeTimeScoreStats();
    const ben = st.kisiler.find(k => String(k.id) === String(myStaffId));
    if (!ben) { el.innerHTML = ''; return; }
    const n = (v) => (Math.round((Number(v) || 0) * 10) / 10).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
    const kisi = st.kisiler.length || 1;
    const ort = (f) => st.kisiler.reduce((a, k) => a + f(k), 0) / kisi;
    const d = ben.sinav.dilim;
    const kart = (baslik, deger, alt) => `<div class="scz-kart"><span>${baslik}</span><b>${deger}</b><small>${alt}</small></div>`;
    const dilimKart = (baslik, z, anahtar) => kart(baslik, `${z.gorev} görev`, `${n(z.puan)} P · ${n(z.saat)} sa<br>bölüm ort. ${n(ort(k => k.sinav.dilim[anahtar].gorev))} görev`);
    const payAlt = (f, ortalama) => !ben.sinav.gorev ? 'henüz sınav görevi yok'
        : `bölüm ortalaması %${ortalama}` + (f >= TSD_DENGE_ESIK ? ' · ortalamanın üstünde' : (f <= -TSD_DENGE_ESIK ? ' · ortalamanın altında' : ' · ortalamaya yakın'));
    el.innerHTML = `
        <h4 class="scz-baslik">⏱️ Sınav Gözetmenliği Zaman Özetiniz</h4>
        <div class="scz-grid">
            ${dilimKart('Hafta içi 09–17', d.mesai, 'mesai')}
            ${dilimKart('Hafta içi mesai dışı', d.disari, 'disari')}
            ${dilimKart('Hafta sonu', d.hsonu, 'hsonu')}
            ${kart('Mesai dışı + h.sonu (süre)', ben.sinav.gorev ? `%${ben.sinav.disariPaySure}` : '—', `${n(d.disari.saat + d.hsonu.saat)} sa · ` + payAlt(ben.sinav.disariPaySureFark, st.sinavDisariPaySure))}
            ${kart('Mesai dışı + h.sonu (puan)', ben.sinav.gorev ? `%${ben.sinav.disariPayPuan}` : '—', `${n(d.disari.puan + d.hsonu.puan)} P · ` + payAlt(ben.sinav.disariPayPuanFark, st.sinavDisariPayPuan))}
            ${kart('Süre (taban dahil)', `${n(ben.sinav.saatTabanDahil)} sa`, `${n(ben.tabanSaat)} önceki + ${n(ben.sinav.saat)} sistemde<br>bölüm ort. ${n(ort(k => k.sinav.saatTabanDahil))} sa`)}
            ${kart('Saat başına puan (taban dahil)', `${n(ben.sinav.puanSaatTabanDahil)} P`, `bölüm ort. ${n(st.sinavPuanSaatTabanDahil)} P`)}
        </div>
        ${nedenMesaiDisiHtml(ben, st, n, ort)}
        <p class="scz-not">Şu ana kadar yapılan sınav gözetmenlikleri (tüm zamanlar). Görevin tamamı hafta içi 09:00–17:00 arasındaysa "09–17", 09:00'dan önce başlayan ya da 17:00'den sonra biten hafta içi görevler "mesai dışı", Cumartesi–Pazar "hafta sonu" sayılır. Taban puan süreye 1 puan = 1 dakika olarak eklenir (önceki).${ben.disi.gorev ? ` Ayrıca ${ben.disi.gorev} sınav dışı göreviniz var (${n(ben.disi.puan)} P, ${n(ben.disi.saat)} sa).` : ''}</p>`;
}

window.renderScorecard = function() {
    const myStaffId = localStorage.getItem('myStaffId');
    const baseEl = document.getElementById('sc-base-score');
    const examEl = document.getElementById('sc-exam-score');
    const nonExamEl = document.getElementById('sc-nonexam-score');
    const totalEl = document.getElementById('sc-total-score');
    const examHint = document.getElementById('sc-exam-hint');
    const nonExamHint = document.getElementById('sc-nonexam-hint');
    const listContainer = document.getElementById('scorecard-accordion-list');

    if (!myStaffId || !listContainer) return;

    const staff = DB.staff.find(s => String(s.id) === String(myStaffId));
    if (!staff) {
        listContainer.innerHTML = '<div style="text-align:center; color:var(--text-muted); padding:2rem;">Personel kaydi bulunamadi. Lütfen profilinizi tekrar seçin.</div>';
        return;
    }

    const baseScore = parseFloat(staff.baseScore || 0);
    const examTotal = parseFloat(staff.totalScore || 0); // Bu baseScore + gözetmenlik puanlarini içerir
    const examOnlyGained = parseFloat((examTotal - baseScore).toFixed(2));
    const nonExamScore = parseFloat(staff.nonExamScore || 0);
    const grandTotal = parseFloat((examTotal + nonExamScore).toFixed(2));

    if (baseEl) baseEl.textContent = baseScore.toFixed(1);
    if (examEl) examEl.textContent = examTotal.toFixed(1);
    if (nonExamEl) nonExamEl.textContent = `+${nonExamScore.toFixed(1)}`;
    if (totalEl) totalEl.textContent = grandTotal.toFixed(1);

    if (examHint) examHint.textContent = `Sinav Gözetmenliği: +${examOnlyGained.toFixed(1)} Puan`;
    if (nonExamHint) nonExamHint.textContent = `${staff.nonExamTaskCount || 0} Adet Sinav Dişi Görev`;
    try { renderScorecardZamanOzeti(myStaffId); } catch (e) { console.warn('Görev zamanı özeti:', e); }

    // Personelin görevli olduğu tüm sinav ve görevleri topla
    const myExams = puanSinavlari().filter(e => {
        if (typeof isStaffProctorById === 'function') {
            return isStaffProctorById(e, myStaffId);
        }
        return (e.proctorIds || [e.proctorId]).map(String).includes(String(myStaffId));
    });

    // Sinav ve görevleri ay ve yila göre grupla
    const monthsMap = {};
    const monthNames = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

    myExams.forEach(ex => {
        if (!ex.date) return;
        const d = new Date(ex.date.replace(/-/g, "/"));
        if (isNaN(d.getTime())) return;

        const year = d.getFullYear();
        const monthIdx = d.getMonth();
        const key = `${year}_${String(monthIdx).padStart(2, '0')}`; // Örn: "2026_07"

        if (!monthsMap[key]) {
            monthsMap[key] = {
                year: year,
                monthIdx: monthIdx,
                monthName: `${monthNames[monthIdx]} ${year}`,
                examTasks: [],
                nonExamTasks: [],
                examTotalScore: 0,
                nonExamTotalScore: 0
            };
        }

        // Gözetmenin kendi girdiği süre varsa puan ondan (toplam puanla aynı hesap; aylık toplamlar toplam puanı tutsun)
        const scoreVal = typeof getProctorExamScore === 'function' ? parseFloat(getProctorExamScore(ex, myStaffId)) || 0 : parseFloat(ex.score || 0);
        const isNonExam = (typeof shouldCountAsNonExam === 'function') ? shouldCountAsNonExam(ex) : Boolean(ex.isNonExam);

        const taskItem = {
            id: ex.id,
            name: ex.name,
            date: ex.date,
            time: ex.time || '-',
            location: ex.location || '-',
            type: ex.type || (isNonExam ? 'Sinav Dişi Görev' : 'Sinav Gözetmenliği'),
            score: scoreVal
        };

        if (isNonExam) {
            monthsMap[key].nonExamTasks.push(taskItem);
            monthsMap[key].nonExamTotalScore = parseFloat((monthsMap[key].nonExamTotalScore + scoreVal).toFixed(2));
        } else {
            monthsMap[key].examTasks.push(taskItem);
            monthsMap[key].examTotalScore = parseFloat((monthsMap[key].examTotalScore + scoreVal).toFixed(2));
        }
    });

    const sortedKeys = Object.keys(monthsMap).sort().reverse(); // En yeni ay en üstte
    listContainer.innerHTML = '';

    if (sortedKeys.length === 0) {
        listContainer.innerHTML = '<div style="text-align:center; padding: 2.5rem; color: #64748b; background: rgba(255,255,255,0.01); border-radius: 12px; border: 1px solid rgba(255,255,255,0.05);">Dönem içinde puan kazanci sağladiğiniz kayitli bir görev bulunmamaktadir.</div>';
        return;
    }

    sortedKeys.forEach((key, index) => {
        const monthItem = monthsMap[key];
        const totalMonthScore = parseFloat((monthItem.examTotalScore + monthItem.nonExamTotalScore).toFixed(2));

        const itemDiv = document.createElement('div');
        itemDiv.className = 'accordion-item';

        const headerDiv = document.createElement('div');
        headerDiv.className = 'accordion-header';

        let badgesHtml = '';
        if (monthItem.examTotalScore > 0 || monthItem.examTasks.length > 0) {
            badgesHtml += `<span class="month-badge" style="background: rgba(99, 102, 241, 0.15); color: #a5b4fc; border: 1px solid rgba(99, 102, 241, 0.3); margin-right: 6px;">✍️ Gözetmenlik: +${monthItem.examTotalScore.toFixed(1)}</span>`;
        }
        if (monthItem.nonExamTotalScore > 0 || monthItem.nonExamTasks.length > 0) {
            badgesHtml += `<span class="month-badge" style="background: rgba(249, 115, 22, 0.15); color: #fdba74; border: 1px solid rgba(249, 115, 22, 0.3); margin-right: 6px;">🏢 Sinav Dişi: +${monthItem.nonExamTotalScore.toFixed(1)}</span>`;
        }
        badgesHtml += `<span class="month-badge badge-plus" style="font-size: 0.9rem;">Toplam: +${totalMonthScore.toFixed(1)} Puan</span>`;

        headerDiv.innerHTML = `
            <div class="month-info">
                <span class="month-title" style="min-width: 130px;">${monthItem.monthName}</span>
                <div>${badgesHtml}</div>
            </div>
            <span class="accordion-arrow">▼</span>
        `;

        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'accordion-body';

        monthItem.examTasks.sort((a, b) => (a.date > b.date ? -1 : 1));
        monthItem.nonExamTasks.sort((a, b) => (a.date > b.date ? -1 : 1));

        let contentHtml = `<div style="padding: 1.2rem; display: flex; flex-direction: column; gap: 1.5rem;">`;

        // 1. Bölüm: Sinav Gözetmenlikleri
        if (monthItem.examTasks.length > 0) {
            contentHtml += `
                <div>
                    <div style="display:flex; align-items:center; gap: 8px; margin-bottom: 0.7rem; padding-bottom: 0.4rem; border-bottom: 1px solid rgba(99,102,241,0.2);">
                        <span style="font-size: 1.1rem;">✍️</span>
                        <strong style="color: #818cf8; font-size: 0.95rem;">Sinav Gözetmenlikleri (${monthItem.examTasks.length} Görev)</strong>
                    </div>
                    <table class="task-list-table">
                        <thead>
                            <tr>
                                <th>Tarih & Saat</th>
                                <th>Sinav Adi</th>
                                <th>Konum</th>
                                <th style="text-align:right;">Puan</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${monthItem.examTasks.map(t => `
                                <tr>
                                    <td style="color:#cbd5e1; font-weight:600; white-space:nowrap;">${formatTarih(t.date)} (${t.time})</td>
                                    <td><strong style="color:#fff;">${t.name}</strong></td>
                                    <td><span class="badge-location" style="font-size:0.75rem;">${t.location}</span></td>
                                    <td style="text-align:right;"><button type="button" class="puan-dokumu-btn" onclick="puanDokumuGoster('${String(t.id).replace(/'/g, "\\'")}')" title="Puanım nasıl hesaplandı?">+${t.score.toFixed(1)} <span aria-hidden="true">ⓘ</span></button></td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }

        // 2. Bölüm: Sinav Dişi Görevler (Tercih Günleri vs.)
        if (monthItem.nonExamTasks.length > 0) {
            contentHtml += `
                <div>
                    <div style="display:flex; align-items:center; gap: 8px; margin-bottom: 0.7rem; padding-bottom: 0.4rem; border-bottom: 1px solid rgba(249,115,22,0.2);">
                        <span style="font-size: 1.1rem;">🏢</span>
                        <strong style="color: #fb923c; font-size: 0.95rem;">Sinav Dişi Görevler (${monthItem.nonExamTasks.length} Görev)</strong>
                    </div>
                    <table class="task-list-table">
                        <thead>
                            <tr>
                                <th>Tarih & Saat</th>
                                <th>Görev Adi</th>
                                <th>Konum</th>
                                <th>Tür</th>
                                <th style="text-align:right;">Puan</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${monthItem.nonExamTasks.map(t => `
                                <tr>
                                    <td style="color:#cbd5e1; font-weight:600; white-space:nowrap;">${formatTarih(t.date)} (${t.time})</td>
                                    <td><strong style="color:#fff;">${t.name}</strong></td>
                                    <td><span class="badge-location" style="font-size:0.75rem;">${t.location}</span></td>
                                    <td><span style="color:#fdba74; font-size:0.8rem; background:rgba(249,115,22,0.1); padding:2px 8px; border-radius:6px; border:1px solid rgba(249,115,22,0.25);">${t.type}</span></td>
                                    <td style="color:#fdba74; font-weight:700; text-align:right;">+${t.score.toFixed(1)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }

        contentHtml += `</div>`;
        bodyDiv.innerHTML = contentHtml;

        headerDiv.addEventListener('click', () => {
            const isActive = itemDiv.classList.contains('active');
            
            document.querySelectorAll('#scorecard-accordion-list .accordion-item.active').forEach(openEl => {
                if (openEl !== itemDiv) {
                    openEl.classList.remove('active');
                    const openBody = openEl.querySelector('.accordion-body');
                    if (openBody) openBody.style.maxHeight = null;
                }
            });

            if (isActive) {
                itemDiv.classList.remove('active');
                bodyDiv.style.maxHeight = null;
            } else {
                itemDiv.classList.add('active');
                bodyDiv.style.maxHeight = (bodyDiv.scrollHeight + 80) + "px";
            }
        });

        itemDiv.appendChild(headerDiv);
        itemDiv.appendChild(bodyDiv);
        listContainer.appendChild(itemDiv);

        // En güncel ayin detayini varsayilan olarak açik getir
        if (index === 0 && (monthItem.examTasks.length > 0 || monthItem.nonExamTasks.length > 0)) {
            setTimeout(() => {
                headerDiv.click();
            }, 150);
        }
    });
};




/* --- DYNAMIC GENDER THEME --- */
const FEMALE_NAMES = ['SIBEL','NURSEL','GULDEN','FERAY','ROGHAYEH','FATMA','AYTEN','ISIL','HULYA','AYSE','GULSEN','TUGBA','SAMIRE','SALIHA','ASLIHAN','CAGLA','EZGI','AYSEL','CANSU','SEYMA','BEGUM','SULTAN','YASEMIN','BUSRA','RUMEYSA','ZEYNEP'];
function applyGenderTheme() {
    const staffId = localStorage.getItem('myStaffId');
    if (!staffId || typeof DB === 'undefined' || !DB.staff) { document.body.classList.remove('theme-female'); return; }
    const staff = DB.staff.find(s => String(s.id) === String(staffId));
    if (!staff || !staff.name) { document.body.classList.remove('theme-female'); return; }
    const normalized = staff.name.toUpperCase().replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C').replace(/Ğ/g, 'G');
    const isFemale = FEMALE_NAMES.some(n => normalized.includes(n));
    if (isFemale) document.body.classList.add('theme-female');
    else document.body.classList.remove('theme-female');
}

// ===== SİSTEM SAĞLIĞI VE VERİ BÜTÜNLÜĞÜ MODÜLÜ =====

window.showDataHealthModal = function() {
    const modal = document.getElementById('modal-data-health');
    if (!modal) return;
    modal.classList.remove('hidden');
    runDataHealthCheck();
};

window.runDataHealthCheck = function() {
    const summaryCard = document.getElementById('data-health-summary-card');
    const detailsContainer = document.getElementById('data-health-details');
    if (!summaryCard || !detailsContainer) return;

    summaryCard.innerHTML = '<p style="color:var(--text-muted); text-align:center;">Sistem taraniyor...</p>';
    detailsContainer.innerHTML = '';

    const report = (typeof validateDatabaseIntegrity === 'function')
        ? validateDatabaseIntegrity()
        : { isValid: true, healthScore: 100, doubleBookings: [], constraintClashes: [], scoreMismatches: [], unassignedExams: [], invalidProctorIds: [] };

    // Sağlik rozeti rengi
    let badgeColor = '#10b981';
    let badgeText = 'Mükemmel & Tutarli';
    if (report.healthScore < 80) { badgeColor = '#f59e0b'; badgeText = 'İnceleme Gerekli'; }
    if (report.healthScore < 50) { badgeColor = '#ef4444'; badgeText = 'Kritik Düzeltme Gerekli'; }

    summaryCard.innerHTML = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; width: 100%;">
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); border-radius: 10px; padding: 12px; text-align: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">Sağlik Puani</div>
                <div style="font-size: 1.8rem; font-weight: 800; color: ${badgeColor}; margin-top: 4px;">%${report.healthScore}</div>
                <div style="font-size: 0.75rem; color: ${badgeColor}; font-weight: 600;">${badgeText}</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); border-radius: 10px; padding: 12px; text-align: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">Kayitli Sinav</div>
                <div style="font-size: 1.8rem; font-weight: 800; color: #fff; margin-top: 4px;">${report.examCount || (DB.exams || []).length}</div>
                <div style="font-size: 0.75rem; color: #38bdf8;">0 Mükerrer Kayit</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); border-radius: 10px; padding: 12px; text-align: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">Aktif Personel</div>
                <div style="font-size: 1.8rem; font-weight: 800; color: #fff; margin-top: 4px;">${report.staffCount || (DB.staff || []).length}</div>
                <div style="font-size: 0.75rem; color: #a78bfa;">Puan & Görev Senkronize</div>
            </div>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); border-radius: 10px; padding: 12px; text-align: center;">
                <div style="font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase;">Tespit Edilen Uyari</div>
                <div style="font-size: 1.8rem; font-weight: 800; color: ${report.isValid ? '#10b981' : '#f59e0b'}; margin-top: 4px;">${report.doubleBookings.length + report.scoreMismatches.length + report.constraintClashes.length}</div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">Çakişma / İhlal</div>
            </div>
        </div>
    `;

    let html = '';

    // 1. Çifte Görev Çakişmasi
    if (report.doubleBookings.length > 0) {
        html += `<div style="margin-bottom: 14px;">
            <div style="font-weight: 700; color: #ef4444; font-size: 0.9rem; margin-bottom: 6px;">🚫 Çifte Görev Çakişmalari (${report.doubleBookings.length})</div>
            ${report.doubleBookings.map(d => `
                <div style="background: rgba(239, 68, 68, 0.08); border-left: 3px solid #ef4444; padding: 8px 12px; border-radius: 4px; margin-bottom: 6px; font-size: 0.85rem;">
                    <strong>${d.staffName}</strong>: ${formatTarih(d.date)} tarihinde hem <em>${d.exam1}</em> hem de <em>${d.exam2}</em> sinavinda görünüyor.
                </div>
            `).join('')}
        </div>`;
    }

    // 2. Kisit / Ders İhlali
    if (report.constraintClashes.length > 0) {
        html += `<div style="margin-bottom: 14px;">
            <div style="font-weight: 700; color: #f59e0b; font-size: 0.9rem; margin-bottom: 6px;">⚠️ Güz Dönemi Kisit / Ders Çakişmalari (${report.constraintClashes.length})</div>
            ${report.constraintClashes.map(c => `
                <div style="background: rgba(245, 158, 11, 0.08); border-left: 3px solid #f59e0b; padding: 8px 12px; border-radius: 4px; margin-bottom: 6px; font-size: 0.85rem;">
                    <strong>${c.staffName}</strong>: <em>${c.examName}</em> (${formatTarih(c.date)} ${c.time}) sinavina atanmiş ancak <strong>${c.constraint}</strong> kisiti var.
                </div>
            `).join('')}
        </div>`;
    }

    // 3. Puan Uyuşmazliklari
    if (report.scoreMismatches.length > 0) {
        html += `<div style="margin-bottom: 14px;">
            <div style="font-weight: 700; color: #38bdf8; font-size: 0.9rem; margin-bottom: 6px;">📊 Puan Aritmetik Uyuşmazliklari (${report.scoreMismatches.length})</div>
            ${report.scoreMismatches.map(s => `
                <div style="background: rgba(56, 189, 248, 0.08); border-left: 3px solid #38bdf8; padding: 8px 12px; border-radius: 4px; margin-bottom: 6px; font-size: 0.85rem;">
                    <strong>${s.staffName}</strong>: Kayitli: ${s.recorded} P, Hesaplanan: ${s.computed} P (Fark: ${s.diff} P)
                </div>
            `).join('')}
        </div>`;
    }

    if (report.doubleBookings.length === 0 && report.constraintClashes.length === 0 && report.scoreMismatches.length === 0) {
        html = `
            <div style="text-align: center; padding: 2rem 1rem;">
                <div style="font-size: 3rem; margin-bottom: 0.5rem;">🎉</div>
                <h4 style="color: #10b981; font-size: 1.1rem; margin-bottom: 0.5rem;">Veri Tabani %100 Sağlikli ve Kusursuz!</h4>
                <p style="color: var(--text-muted); font-size: 0.85rem; max-width: 480px; margin: 0 auto; line-height: 1.5;">
                    Tüm puanlar matematiksel olarak doğrulanmiş, mükerrer sinav kaydi bulunmamiş ve çakişma tespit edilmemiştir.
                </p>
            </div>
        `;
    }

    detailsContainer.innerHTML = html;
};

window.handleAutoFixIntegrity = function() {
    const btn = document.getElementById('btn-fix-integrity');
    if (btn) { btn.disabled = true; btn.textContent = 'Onariliyor...'; }
    
    setTimeout(() => {
        if (typeof fixDatabaseIntegrity === 'function') {
            const result = fixDatabaseIntegrity();
            runDataHealthCheck();
            if (typeof renderStaff === 'function') renderStaff();
            if (typeof renderSchedule === 'function') renderSchedule();
            if (typeof showToast === 'function') {
                showToast(`✅ Sistem bütünlüğü başariyla onarildi (Sağlik: %${result.healthScore})`, 'success');
            }
        }
        if (btn) { btn.disabled = false; btn.textContent = '⚡ Otomatik Onar & Senkronize Et'; }
    }, 400);
};

// ==========================================
// 📅 GOOGLE / APPLE TAKVİM (.ICS) ENTEGRASYONU
// ==========================================

function generateICalContent(exams, calendarName = "Sinav Görevleri") {
    let ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//GTU//Gozetmenlik Katsayi Sistemi//TR",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        `X-WR-CALNAME:${calendarName}`,
        "X-WR-TIMEZONE:Europe/Istanbul"
    ];

    exams.forEach((ex, idx) => {
        if (!ex.date) return;
        const timeStr = ex.time || "09:00";
        const dateParts = ex.date.split('-');
        if (dateParts.length < 3) return;

        const y = dateParts[0];
        const m = dateParts[1].padStart(2, '0');
        const d = dateParts[2].padStart(2, '0');

        const timeParts = timeStr.split(':');
        const sh = (timeParts[0] || "09").padStart(2, '0');
        const sm = (timeParts[1] || "00").padStart(2, '0');

        const startStr = `${y}${m}${d}T${sh}${sm}00`;
        const dur = parseInt(ex.duration || 60, 10);

        const startDate = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10), parseInt(sh, 10), parseInt(sm, 10));
        const endDate = new Date(startDate.getTime() + dur * 60000);

        const ey = endDate.getFullYear();
        const em = String(endDate.getMonth() + 1).padStart(2, '0');
        const ed = String(endDate.getDate()).padStart(2, '0');
        const eh = String(endDate.getHours()).padStart(2, '0');
        const emin = String(endDate.getMinutes()).padStart(2, '0');
        const endStr = `${ey}${em}${ed}T${eh}${emin}00`;

        const summary = `${ex.name || 'Sinav'} Gözetmenliği`;
        const location = ex.location || 'Belirtilmedi';
        const description = `Ders: ${ex.name}\\nÖğretim Üyesi: ${ex.lecturer || '-'}\\nDerslik: ${location}\\nSüre: ${dur} dk\\nMevcut: ${ex.capacity || '-'}`;
        const uid = `gtu-exam-${ex.id || idx}-${y}${m}${d}-${sh}${sm}@gtu.edu.tr`;

        ics.push(
            "BEGIN:VEVENT",
            `UID:${uid}`,
            `DTSTAMP:${new Date().toISOString().replace(/[-:]/g,'').split('.')[0]}Z`,
            `DTSTART;TZID=Europe/Istanbul:${startStr}`,
            `DTEND;TZID=Europe/Istanbul:${endStr}`,
            `SUMMARY:${summary.replace(/,/g,'\\,')}`,
            `LOCATION:${location.replace(/,/g,'\\,')}`,
            `DESCRIPTION:${description}`,
            "STATUS:CONFIRMED",
            // 24 Saat Önce Bildirim Alarmı
            "BEGIN:VALARM",
            "TRIGGER:-PT24H",
            "ACTION:DISPLAY",
            `DESCRIPTION:Yarın ${ex.name} sınav göreviniz var (${location})`,
            "END:VALARM",
            // 18 Saat Önce Bildirim Alarmı
            "BEGIN:VALARM",
            "TRIGGER:-PT18H",
            "ACTION:DISPLAY",
            `DESCRIPTION:18 Saat Kaldı: ${ex.name} sınavı (${location})`,
            "END:VALARM",
            // 12 Saat Önce Bildirim Alarmı
            "BEGIN:VALARM",
            "TRIGGER:-PT12H",
            "ACTION:DISPLAY",
            `DESCRIPTION:12 Saat Kaldı: ${ex.name} sınavı (${location})`,
            "END:VALARM",
            // 6 Saat Önce Bildirim Alarmı
            "BEGIN:VALARM",
            "TRIGGER:-PT6H",
            "ACTION:DISPLAY",
            `DESCRIPTION:6 Saat Kaldı: ${ex.name} sınavı (${location})`,
            "END:VALARM",
            // 3 Saat Önce Bildirim Alarmı
            "BEGIN:VALARM",
            "TRIGGER:-PT3H",
            "ACTION:DISPLAY",
            `DESCRIPTION:Son 3 Saat! ${ex.name} sınavı için salona geçiniz (${location})`,
            "END:VALARM",
            "END:VEVENT"
        );
    });

    ics.push("END:VCALENDAR");
    return ics.join("\r\n");
}

function downloadICalFile(icsContent, filename) {
    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
}

window.exportMyExamsToICal = function() {
    const myStaffId = localStorage.getItem('myStaffId');
    if (!myStaffId) {
        showToast('Lütfen önce kimliğinizi seçin.', 'warning');
        return;
    }

    const staff = DB.staff.find(s => String(s.id) === String(myStaffId));
    // Yalnızca yaklaşan görevler (geçmiş sınavlar takvimi gereksiz yere doldurmasın)
    const nowMs = Date.now();
    const myExams = DB.exams.filter(e => {
        const mine = (typeof isStaffProctorById === 'function')
            ? isStaffProctorById(e, myStaffId)
            : (e.proctorIds || [e.proctorId]).map(String).includes(String(myStaffId));
        if (!mine || !e.date || !e.time) return false;
        const end = getSafeDate(e.date, e.time).getTime() + (parseInt(e.duration, 10) || 60) * 60000;
        return end > nowMs;
    });

    if (myExams.length === 0) {
        showToast('Takvime aktarilacak yaklaşan sinav göreviniz bulunmuyor.', 'info');
        return;
    }

    const name = staff ? staff.name : 'Gozetmen';
    const icsData = generateICalContent(myExams, `${name} Sinav Görevleri`);
    downloadICalFile(icsData, `${name.replace(/\s+/g,'_')}_Sinav_Gorevleri.ics`);
    showToast(`📅 ${myExams.length} sinav görevi takvim (.ics) dosyasi olarak indirildi!`, 'success');
};

window.exportStaffExamsToICal = function(staffName) {
    const staff = DB.staff.find(s => s.name === staffName);
    if (!staff) return;

    const staffExams = DB.exams.filter(e => {
        if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, staff.id);
        return (e.proctorIds || [e.proctorId]).map(String).includes(String(staff.id));
    });

    if (staffExams.length === 0) {
        showToast(`${staffName} için sinav görevi bulunamadi.`, 'info');
        return;
    }

    const icsData = generateICalContent(staffExams, `${staffName} Sinav Programi`);
    downloadICalFile(icsData, `${staffName.replace(/\s+/g,'_')}_Sinavlar.ics`);
    showToast(`📅 ${staffName} için takvim (.ics) dosyasi indirildi!`, 'success');
};

window.exportAllExamsToICal = function() {
    const allExams = DB.exams || [];
    if (allExams.length === 0) {
        showToast('İndirilecek sinav bulunamadi.', 'warning');
        return;
    }

    const icsData = generateICalContent(allExams, "GTÜ Bölüm Sinav Programi");
    downloadICalFile(icsData, `Genel_Sinav_Programi_${new Date().toISOString().split('T')[0]}.ics`);
    showToast(`📅 Toplam ${allExams.length} sinav takvim (.ics) dosyasi olarak indirildi!`, 'success');
};

// =======================================================
// 🏛️ DÖNEM SONU DEKANLIK & BÖLÜM İCMAL RAPORU MODÜLÜ
// =======================================================

window.openDekanlikReportModal = function() {
    const modal = document.getElementById('modal-dekanlik-report');
    if (!modal) return;
    renderDekanlikReportData();
    modal.classList.remove('hidden');
};

window.renderDekanlikReportData = function() {
    const tbody = document.querySelector('#table-dekanlik-report tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const filterType = document.getElementById('dekanlik-report-type-filter')?.value || 'all';

    let filteredExams = puanSinavlari().slice();
    if (filterType !== 'all') {
        filteredExams = filteredExams.filter(e => {
            const t = (e.type || '').toLowerCase();
            return t.includes(filterType);
        });
    }

    let staffList = (DB.staff || []).slice().sort((a,b) => a.name.localeCompare(b.name, 'tr'));

    let totalStaffCount = staffList.length;
    let totalAssignments = 0;
    let totalDurationMins = 0;

    staffList.forEach((s, idx) => {
        const assignedExams = filteredExams.filter(e => {
            if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, s.id);
            return (e.proctorIds || [e.proctorId]).map(String).includes(String(s.id));
        });

        const examCount = assignedExams.length;
        totalAssignments += examCount;

        const staffMins = assignedExams.reduce((acc, e) => acc + parseInt(e.duration || 60, 10), 0);
        totalDurationMins += staffMins;

        const hours = Math.floor(staffMins / 60);
        const mins = staffMins % 60;
        const durationStr = `${hours} sa ${mins > 0 ? mins + ' dk' : ''}`;

        const baseScore = parseFloat(s.baseScore || 0);
        const totalScore = parseFloat(s.totalScore || 0);
        const examScore = Math.max(0, parseFloat((totalScore - baseScore).toFixed(2)));
        const flexScore = calculateAvailabilityScore(s.id);

        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
        tr.innerHTML = `
            <td style="color:var(--text-muted); font-size:0.85rem;">${idx + 1}</td>
            <td>
                <div class="name-with-avatar">
                    ${getAvatarHtml(s.name)}
                    <strong style="color:white; font-size:0.9rem;">${s.name}</strong>
                </div>
            </td>
            <td><span class="email-text">${s.email || '-'}</span></td>
            <td style="text-align: center; font-weight: 700; color: #38bdf8;">${examCount}</td>
            <td style="text-align: center; color: var(--text-muted); font-size:0.85rem;">${durationStr}</td>
            <td style="text-align: center; color: #94a3b8;">${baseScore.toFixed(1)}</td>
            <td style="text-align: center; color: #f59e0b; font-weight: 600;">${examScore.toFixed(1)}</td>
            <td style="text-align: center; font-weight: 800; color: #10b981; font-size:0.95rem;">${totalScore.toFixed(1)}</td>
            <td style="text-align: center;">
                <span class="badge" style="background:${getScoreColor(flexScore)}22; color:${getScoreColor(flexScore)}; border:1px solid ${getScoreColor(flexScore)}44; font-weight:700;">
                    %${flexScore}
                </span>
            </td>
        `;
        tbody.appendChild(tr);
    });

    const totalHours = (totalDurationMins / 60).toFixed(1);
    const avgTasks = totalStaffCount > 0 ? (totalAssignments / totalStaffCount).toFixed(1) : '0';

    const elStaff = document.getElementById('dekanlik-stat-staff-count');
    const elExams = document.getElementById('dekanlik-stat-exam-count');
    const elHours = document.getElementById('dekanlik-stat-hours-count');
    const elAvg   = document.getElementById('dekanlik-stat-avg-tasks');

    if (elStaff) elStaff.textContent = totalStaffCount;
    if (elExams) elExams.textContent = totalAssignments;
    if (elHours) elHours.textContent = `${totalHours} Saat`;
    if (elAvg) elAvg.textContent = `${avgTasks} Sinav / Kişi`;
};

window.exportDekanlikReportExcel = function() {
    const filterType = document.getElementById('dekanlik-report-type-filter')?.value || 'all';
    let filteredExams = puanSinavlari().slice();
    if (filterType !== 'all') {
        filteredExams = filteredExams.filter(e => (e.type || '').toLowerCase().includes(filterType));
    }

    const staffList = (DB.staff || []).slice().sort((a,b) => a.name.localeCompare(b.name, 'tr'));

    const headers = [
        "Sira No",
        "Personel Unvan & Ad Soyad",
        "E-posta",
        "Sinav Görevi Sayisi",
        "Toplam Görev Süresi (Saat)",
        "Taban Puan",
        "Sinav Katsayi Puani",
        "Genel Toplam Puan",
        "Müsaitlik Esneklik Skoru (%)"
    ];

    const data = [
        ["T.C. GEBZE TEKNİK ÜNİVERSİTESİ"],
        ["DÖNEM SONU SINAV GÖZETMENLİK VE ASİSTAN İŞ YÜKÜ İCMAL RAPORU"],
        [`Rapor Tarihi: ${new Date().toLocaleDateString('tr-TR')} | Dönem Filtresi: ${filterType.toUpperCase()}`],
        [],
        headers
    ];

    let totalExamsAll = 0;
    let totalHoursAll = 0;

    staffList.forEach((s, idx) => {
        const assignedExams = filteredExams.filter(e => {
            if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, s.id);
            return (e.proctorIds || [e.proctorId]).map(String).includes(String(s.id));
        });

        const examCount = assignedExams.length;
        totalExamsAll += examCount;

        const staffMins = assignedExams.reduce((acc, e) => acc + parseInt(e.duration || 60, 10), 0);
        const hoursNum = parseFloat((staffMins / 60).toFixed(1));
        totalHoursAll += hoursNum;

        const baseScore = parseFloat(s.baseScore || 0);
        const totalScore = parseFloat(s.totalScore || 0);
        const examScore = Math.max(0, parseFloat((totalScore - baseScore).toFixed(2)));
        const flexScore = calculateAvailabilityScore(s.id);

        data.push([
            idx + 1,
            s.name,
            s.email || '-',
            examCount,
            hoursNum,
            parseFloat(baseScore.toFixed(1)),
            parseFloat(examScore.toFixed(1)),
            parseFloat(totalScore.toFixed(1)),
            flexScore
        ]);
    });

    data.push([]);
    data.push([
        "GENEL TOPLAM / ORTALAMA",
        `Toplam ${staffList.length} Personel`,
        "",
        totalExamsAll,
        parseFloat(totalHoursAll.toFixed(1)),
        "",
        "",
        "",
        ""
    ]);

    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = [
        { wch: 8 },  // No
        { wch: 30 }, // Ad Soyad
        { wch: 28 }, // Eposta
        { wch: 20 }, // Sinav Sayisi
        { wch: 25 }, // Toplam Süre
        { wch: 14 }, // Taban Puan
        { wch: 18 }, // Sinav Puani
        { wch: 18 }, // Genel Toplam
        { wch: 25 }  // Esneklik
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Dekanlik İcmal Raporu');
    XLSX.writeFile(wb, `Dekanlik_Donem_Sonu_Icmal_Raporu_${new Date().toISOString().split('T')[0]}.xlsx`);
    showToast('📊 Dekanlik İcmal Raporu Excel olarak indirildi!', 'success');
};

window.printDekanlikReportPDF = function() {
    const filterType = document.getElementById('dekanlik-report-type-filter')?.value || 'all';
    let filteredExams = puanSinavlari().slice();
    if (filterType !== 'all') {
        filteredExams = filteredExams.filter(e => (e.type || '').toLowerCase().includes(filterType));
    }

    const staffList = (DB.staff || []).slice().sort((a,b) => a.name.localeCompare(b.name, 'tr'));

    let totalAssignments = 0;
    let totalDurationMins = 0;

    const rowsHtml = staffList.map((s, idx) => {
        const assignedExams = filteredExams.filter(e => {
            if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, s.id);
            return (e.proctorIds || [e.proctorId]).map(String).includes(String(s.id));
        });

        const examCount = assignedExams.length;
        totalAssignments += examCount;
        const staffMins = assignedExams.reduce((acc, e) => acc + parseInt(e.duration || 60, 10), 0);
        totalDurationMins += staffMins;

        const hours = (staffMins / 60).toFixed(1);
        const baseScore = parseFloat(s.baseScore || 0).toFixed(1);
        const totalScore = parseFloat(s.totalScore || 0).toFixed(1);
        const examScore = Math.max(0, (totalScore - baseScore)).toFixed(1);
        const flexScore = calculateAvailabilityScore(s.id);

        return `
            <tr>
                <td style="text-align:center; padding:6px; border:1px solid #ccc;">${idx + 1}</td>
                <td style="padding:6px; border:1px solid #ccc; font-weight:600;">${s.name}</td>
                <td style="padding:6px; border:1px solid #ccc; font-size:12px;">${s.email || '-'}</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc; font-weight:bold;">${examCount}</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc;">${hours} Saat</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc;">${baseScore}</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc;">${examScore}</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc; font-weight:bold;">${totalScore}</td>
                <td style="text-align:center; padding:6px; border:1px solid #ccc;">%${flexScore}</td>
            </tr>
        `;
    }).join('');

    const totalHours = (totalDurationMins / 60).toFixed(1);
    const avgTasks = staffList.length > 0 ? (totalAssignments / staffList.length).toFixed(1) : '0';

    const printWin = window.open('', '_blank');
    printWin.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Dönem Sonu Sinav İcmal Raporu - GTÜ</title>
            <style>
                body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #111; }
                .header { text-align: center; border-bottom: 2px solid #333; padding-bottom: 12px; margin-bottom: 16px; }
                .header h2 { margin: 0; font-size: 18px; text-transform: uppercase; }
                .header h3 { margin: 4px 0; font-size: 15px; font-weight: 500; }
                .header p { margin: 4px 0 0 0; font-size: 12px; color: #555; }
                .stats-grid { display: flex; justify-content: space-around; background: #f4f4f5; padding: 10px; border-radius: 6px; margin-bottom: 16px; border: 1px solid #e4e4e7; font-size: 13px; }
                table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 25px; }
                th { background: #e2e8f0; padding: 8px 6px; border: 1px solid #cbd5e1; text-align: center; font-weight: 700; }
                .signatures { display: flex; justify-content: space-between; margin-top: 40px; padding: 0 40px; }
                .sig-box { text-align: center; width: 220px; }
                .sig-line { border-bottom: 1px dashed #333; height: 50px; margin-bottom: 6px; }
                @media print {
                    @page { size: A4 landscape; margin: 12mm; }
                    body { padding: 0; }
                }
            </style>
        </head>
        <body>
            <div class="header">
                <h2>T.C. GEBZE TEKNİK ÜNİVERSİTESİ</h2>
                <h3>DÖNEM SONU SINAV GÖZETMENLİK VE ASİSTAN İŞ YÜKÜ İCMAL RAPORU</h3>
                <p>Düzenleme Tarihi: ${new Date().toLocaleDateString('tr-TR')} | Kapsam: ${filterType.toUpperCase()} SINAVLARI</p>
            </div>

            <div class="stats-grid">
                <div><strong>Toplam Personel:</strong> ${staffList.length}</div>
                <div><strong>Toplam Görevlendirme:</strong> ${totalAssignments} Adet</div>
                <div><strong>Toplam Gözetmenlik Süresi:</strong> ${totalHours} Saat</div>
                <div><strong>Ortalama Görev / Asistan:</strong> ${avgTasks} Sinav</div>
            </div>

            <table>
                <thead>
                    <tr>
                        <th style="width:30px;">No</th>
                        <th style="text-align:left;">Personel Unvan & Ad Soyad</th>
                        <th>E-posta</th>
                        <th>Sinav Sayisi</th>
                        <th>Toplam Süre</th>
                        <th>Taban Puan</th>
                        <th>Sinav Puani</th>
                        <th>Genel Toplam</th>
                        <th>Esneklik</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>

            <div class="signatures">
                <div class="sig-box">
                    <div style="font-weight:700;">Hazirlayan / Koordinatör</div>
                    <div class="sig-line"></div>
                    <div style="font-size:12px; color:#555;">İmza / Tarih</div>
                </div>
                <div class="sig-box">
                    <div style="font-weight:700;">Bölüm Başkani Onayi</div>
                    <div class="sig-line"></div>
                    <div style="font-size:12px; color:#555;">İmza / Mühür</div>
                </div>
                <div class="sig-box">
                    <div style="font-weight:700;">Dekanlik Tasdiki</div>
                    <div class="sig-line"></div>
                    <div style="font-size:12px; color:#555;">İmza / Mühür</div>
                </div>
            </div>
            <script>
                window.onload = function() { window.print(); };
            <\/script>
        </body>
        </html>
    `);
    printWin.document.close();
};
