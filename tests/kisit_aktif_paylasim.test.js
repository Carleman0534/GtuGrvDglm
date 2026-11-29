/**
 * 1. Zamanı geçen özel tarih / tarih aralığı kısıtları otomatik silinir (saat aralığının bitişine göre).
 * 2. Onaylanmış sınav süresi tekrar sorulmaz (bildirim listesi ve pencere ortak kuralı kullanır).
 * 3. Toplu sınav programı paylaşımı (PDF + e-posta) yalnızca aktif sınavları içerir.
 * Saat: 8 Kasım 2026 12:00 (yerel) — fixture.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');
const { NOW, buildFixture } = require('./fixture');

const gecti = (app, c, now) => app.run(`kisitSuresiGectiMi(${JSON.stringify(c)}${now ? `, new Date(${now.getTime()})` : ''})`);

// ------------------------------------------------------------------ 1. Kısıtlar
test('Özel tarih: saat aralığının bitişi geçince süresi dolar (ertesi günü beklemez)', () => {
    const app = createApp({ now: NOW }); // 08.11.2026 12:00
    assert.equal(gecti(app, { date: '2026-11-08', start: '09:00', end: '11:30' }), true, '11:30 geçti');
    assert.equal(gecti(app, { date: '2026-11-08', start: '09:00', end: '12:00' }), true, 'tam bitiş anı');
    assert.equal(gecti(app, { date: '2026-11-08', start: '13:00', end: '15:00' }), false, 'henüz bitmedi');
    assert.equal(gecti(app, { date: '2026-11-08', allDay: true }), false, 'tüm gün: gün bitmedi');
    assert.equal(gecti(app, { date: '2026-11-08', start: '00:00', end: '23:59' }), false);
    assert.equal(gecti(app, { date: '2026-11-07', start: '00:00', end: '23:59' }), true, 'dün');
    assert.equal(gecti(app, { date: '2026-11-09', start: '08:00', end: '09:00' }), false, 'yarın');
    assert.equal(gecti(app, { date: '11-07', start: '10:00', end: '11:00' }), true, 'MM-DD bu yıl');
    assert.equal(gecti(app, { date: '2026-11-08', start: '20:00', end: '24:00' }), false, '24:00 gün sonu');
});

test('Tarih aralığı son günün bitişinde, haftalık kısıt hiçbir zaman silinmez', () => {
    const app = createApp({ now: NOW });
    assert.equal(gecti(app, { startDate: '2026-11-01', endDate: '2026-11-07', allDay: true }), true);
    assert.equal(gecti(app, { startDate: '2026-11-01', endDate: '2026-11-08', start: '09:00', end: '10:00' }), true, 'son günün saati geçti');
    assert.equal(gecti(app, { startDate: '2026-11-01', endDate: '2026-11-08', start: '09:00', end: '17:00' }), false);
    assert.equal(gecti(app, { startDate: '2026-11-01', endDate: '2027-02-28', allDay: true }), false);
    assert.equal(gecti(app, { day: 1, start: '09:00', end: '12:00' }), false);
    assert.equal(gecti(app, { day: 0, start: '09:00', end: '12:00' }), false, 'Pazar (0) da haftalık');
    assert.equal(gecti(app, {}), false, 'tarihsiz kayıt dokunulmaz');
});

test('Temizlik yalnızca zamanı geçenleri siler; diğerleri ve haftalıklar kalır', () => {
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.constraints = {
        'Kişi A': [
            { day: 2, start: '09:00', end: '12:00' },
            { date: '2026-11-08', start: '08:00', end: '10:00', reason: 'randevu (bitti)' },
            { date: '2026-11-08', start: '14:00', end: '16:00', reason: 'randevu (bekliyor)' },
            { startDate: '2026-10-20', endDate: '2026-10-25', allDay: true }
        ],
        'Kişi B': [{ date: '2026-11-10', allDay: true }]
    };
    app.setDB(fx);
    assert.equal(app.run('zamaniGecmisKisitlariSil(new Date())'), 2);
    const c = app.run('DB.constraints');
    assert.deepEqual(c['Kişi A'].map(x => x.reason || x.day), [2, 'randevu (bekliyor)']);
    assert.equal(c['Kişi B'].length, 1);
    assert.equal(app.run('zamaniGecmisKisitlariSil(new Date())'), 0, 'ikinci çalıştırmada silinecek yok');
});

test('Temizlik tek yerde tanımlı; düğme onay sorar, otomatik temizlik düzenli çalışır', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
    assert.doesNotMatch(src, /window\.cleanExpiredConstraints\s*=/, 'app.js kopyası kaldırıldı (logic.js tek tanım)');
    assert.match(src, /_kisitTemizlikZamanlayici = setInterval\(\(\) => cleanExpiredConstraints\(true\)/);
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /onclick="cleanExpiredConstraints\(false\)"/, 'düğme onaylı sürümü çağırır');

    // Davranış: düğmede "Vazgeç" denirse hiçbir şey silinmez; onaylanırsa silinir
    const app = createApp({ now: NOW });
    const fx = buildFixture();
    fx.constraints = { 'Kişi A': [{ date: '2026-11-07', allDay: true }] };
    app.setDB(fx);
    app.raw('window.DB = DB; confirm = () => false;');
    assert.equal(app.run('cleanExpiredConstraints(false)'), 0);
    assert.equal(app.run(`DB.constraints['Kişi A'].length`), 1, 'vazgeçildi');
    app.raw('confirm = () => true;');
    assert.equal(app.run('cleanExpiredConstraints(false)'), 1);
    assert.equal(app.run(`DB.constraints['Kişi A'].length`), 0);
});

test('Sayfaya yüklenen dosyalarda aynı genel fonksiyon iki kez tanımlanmaz', () => {
    // Bir tanım diğerini sessizce ezerse, düzeltilen kopya hiç çalışmayabilir
    // (örn. 🔔 paneli: çalışan kopya sayfada olmayan bir tabloyu arıyordu ve panel hiç dolmuyordu).
    const BILINCLI_SARMALAYICI = new Set(['renderDashboard']); // önceki sürümü saklayıp üstüne ekler
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const files = [...html.matchAll(/<script src="([^"?:]+\.js)/g)].map(m => m[1]).filter(f => fs.existsSync(path.join(ROOT, f)));
    assert.ok(files.includes('paylasim.js'), 'paylasim.js sayfaya yüklenmeli');
    const defs = {};
    for (const f of files) {
        fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/).forEach((l, i) => {
            if (/^window\.([\w$]+)\s*=\s*\1\s*;/.test(l)) return; // function X + window.X = X
            const m = l.match(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/) || l.match(/^window\.([A-Za-z_$][\w$]*)\s*=/);
            if (m) (defs[m[1]] = defs[m[1]] || []).push(`${f}:${i + 1}`);
        });
    }
    const cift = Object.entries(defs).filter(([k, v]) => v.length > 1 && !BILINCLI_SARMALAYICI.has(k));
    assert.deepEqual(cift, [], 'çift tanım: ' + JSON.stringify(cift));
});

// ------------------------------------------------------------------ 2. Süre teyidi tekrar sorulmamalı
test('app.js: onaylanmış sınav için süre sorusu tekrar açılmaz', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

    // Bildirim listesi gözetmenin KENDİ onayına bakan ortak kuralı kullanır
    const g = src.match(/function getNotifications\(\) \{[\s\S]*?\nfunction renderNotifications/);
    assert.ok(g, 'getNotifications bulunamadı');
    assert.match(g[0], /sureTeyidiBekliyor\(ex, now, benimGozetmenligim \? myStaffId : null\)/);

    // Pencere: onaylıysa soru adımı açılmaz (bilerek "Süre Değiştir" = input adımı açılır)
    const o = src.match(/window\.openLecturerDurationPromptModal = function[\s\S]*?\n\};/);
    assert.ok(o);
    assert.match(o[0], /step !== 'input' && isDurationAlreadyConfirmed\(ex\)/);

    // Bildirimdeki "Onayla" ikinci kez basılınca kayıt yeniden yazılmaz
    const c = src.match(/window\.confirmLecturerExamDuration = function[\s\S]*?\n\};/);
    assert.ok(c);
    assert.match(c[0], /!pencereAcik && isDurationAlreadyConfirmed\(baseExam\)/);

    // Onaylı bildirim kaydında düğme yerine "Onaylandı" yazar
    assert.match(src, /durOnayli\s*\n?\s*\? `<div[^`]*✓ Onaylandı/);
});

test('Ortak kural: gözetmen kendi süresini onaylayınca teyit beklenmez', () => {
    const app = createApp({ now: NOW });
    const ex = { id: 1, name: 'X', date: '2026-11-06', time: '13:30', duration: 120, proctorIds: [1, 2], proctorId: 1 };
    const now = Date.parse('2026-11-06T18:00:00+03:00');
    const bekliyor = (e, pid) => app.run(`BildirimKurallari.sureTeyidiBekliyor(${JSON.stringify(e)}, ${now}, ${pid})`);
    assert.equal(bekliyor(ex, 1), true);
    const onayli = Object.assign({}, ex, { gozetmenSuresi_1: { sure: 120, saat: '13:30', onaylayan: 'A' } });
    assert.equal(bekliyor(onayli, 1), false, 'A onayladı: bir daha sorulmaz');
    assert.equal(bekliyor(onayli, 2), true, 'B kendi onayını verecek');
});

// ------------------------------------------------------------------ 3. Aktif sınav paylaşımı
test('Aktif sınav: bitişi geçmemiş ve taslak olmayan (Sınavlar → Aktif sekmesiyle aynı)', () => {
    const app = createApp({ now: NOW }); // 08.11.2026 12:00
    const aktif = (e) => app.run(`aktifSinavMi(${JSON.stringify(e)}, new Date())`);
    assert.equal(aktif({ date: '2026-11-07', time: '10:00', duration: 120 }), false, 'dün');
    assert.equal(aktif({ date: '2026-11-08', time: '09:00', duration: 120 }), false, 'bugün bitti (11:00)');
    assert.equal(aktif({ date: '2026-11-08', time: '11:00', duration: 120 }), true, 'şu an sürüyor');
    assert.equal(aktif({ date: '2026-11-10', time: '13:30', duration: 90 }), true, 'ileride');
    assert.equal(aktif({ date: '2026-11-10', time: '13:30', duration: 90, isDraft: true }), false, 'taslak');
    assert.equal(aktif({ date: '2026-11-08', time: '11:30' }), true, 'süre yoksa 60 dk');
});

test('Paylaşım listesi: gönderim anından SONRA başlayacak sınavlar (süren sınav dahil değil)', () => {
    const app = createApp({ now: NOW }); // 08.11.2026 12:00
    const fx = buildFixture();
    fx.exams = [
        { id: 'g1', name: 'Geçmiş', date: '2026-10-20', time: '10:00', duration: 90, proctorIds: [1] },
        { id: 's1', name: 'Şu an sürüyor', date: '2026-11-08', time: '11:30', duration: 90, proctorIds: [3] },
        { id: 'b1', name: 'Bugün sonra', date: '2026-11-08', time: '14:00', duration: 90, proctorIds: [4] },
        { id: 'a1', name: 'İleride', date: '2026-11-12', time: '10:00', duration: 90, proctorIds: [2] },
        { id: 't1', name: 'Taslak', date: '2026-11-20', time: '10:00', duration: 90, isDraft: true }
    ];
    app.setDB(fx, { recalc: false });
    assert.deepEqual(app.run('paylasilacakSinavlar(new Date()).map(e => e.id)'), ['b1', 'a1']);
    assert.equal(app.run(`sonrakiSinavMi({ date: '2026-11-08', time: '12:00' }, new Date())`), true, 'tam gönderim anında başlayan dahil');
});

// paylasim.js'i gerçekten çalıştırır (logic.js ile birlikte)
function paylasimApp(exams, secim = 'assigned_proctors') {
    const app = createApp({ now: NOW, files: ['bildirim_kurallari.js', 'atama_destek.js', 'logic.js', 'paylasim.js'] });
    const fx = buildFixture();
    fx.staff.forEach(s => { s.email = `kisi${s.id}@ornek.edu.tr`; });
    fx.exams = exams;
    app.setDB(fx, { recalc: false });
    app.raw(`window.DB = DB; document.getElementsByName = () => [{ value: '${secim}', checked: true }];`);
    return app;
}
const PAYLASIM_SINAVLARI = [
    { id: 'g1', name: 'Geçmiş', date: '2026-10-20', time: '10:00', duration: 90, proctorIds: [1] },
    { id: 's1', name: 'Şu an sürüyor', date: '2026-11-08', time: '11:30', duration: 90, proctorIds: [1, 3] },
    { id: 'b1', name: 'Bugün sonra', date: '2026-11-08', time: '14:00', duration: 90, proctorIds: [2] },
    { id: 'a1', name: 'İleride', date: '2026-11-12', time: '10:00', duration: 90, proctorIds: [2, 4] },
    { id: 't1', name: 'Taslak', date: '2026-11-20', time: '10:00', duration: 90, isDraft: true, proctorIds: [5] }
];

test('paylasim.js: görevli alıcılar ve görev listeleri yalnızca sonraki sınavlardan', () => {
    const app = paylasimApp(PAYLASIM_SINAVLARI);
    assert.deepEqual(app.run('getShareScheduleExams().map(e => e.id)'), ['b1', 'a1']);
    const alicilar = app.run('getResolvedShareRecipients()');
    assert.deepEqual(alicilar.map(r => r.id).sort(), [2, 4], 'geçmiş/süren/taslak sınavın gözetmeni alıcı olmaz');
    assert.deepEqual(alicilar.find(r => r.id === 2).exams.map(e => e.id), ['b1', 'a1']);
});

test('paylasim.js: tüm personel seçilince kişisel tabloya geçmiş sınav girmez', () => {
    const app = paylasimApp(PAYLASIM_SINAVLARI, 'all_staff');
    const kisi1 = app.run('getResolvedShareRecipients()').find(r => r.id === 1);
    assert.ok(kisi1, 'e-postası olan herkes alıcı');
    assert.deepEqual(kisi1.exams, [], 'kişi 1\'in yalnızca geçmiş ve süren sınavı var');
});

test('paylasim.js: adresler Outlook biçiminde, tekrarsız birleştirilir', () => {
    const app = paylasimApp(PAYLASIM_SINAVLARI);
    const metin = app.run(`shareRecipientEmailText([
        { email: 'a@gtu.edu.tr' }, { email: ' B@gtu.edu.tr ' }, { email: 'A@GTU.EDU.TR' },
        { email: '' }, { email: 'gecersiz' }, {}, null, { email: 'c@gtu.edu.tr' }
    ])`);
    assert.equal(metin, 'a@gtu.edu.tr; B@gtu.edu.tr; c@gtu.edu.tr');
    // Görevli alıcılar (2 ve 4) panoya gidecek metinde
    assert.equal(app.run('shareRecipientEmailText(getResolvedShareRecipients())').split('; ').sort().join(','), 'kisi2@ornek.edu.tr,kisi4@ornek.edu.tr');
});

test('paylasim.js: "Adresleri Kopyala" seçili alıcıları panoya yazar', async () => {
    const app = paylasimApp(PAYLASIM_SINAVLARI);
    app.raw(`window.__pano = null; window.isSecureContext = true;
             navigator.clipboard = { writeText: async (t) => { window.__pano = t; } };
             showToast = () => {};`);
    const ok = await app.raw('copyShareRecipientsToClipboard()');
    assert.equal(ok, true);
    assert.equal(app.run('window.__pano').split('; ').sort().join(','), 'kisi2@ornek.edu.tr,kisi4@ornek.edu.tr');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /onclick="copyShareRecipientsToClipboard\(\)"/, 'düğme pencerede');
});

test('paylasim.js: paylaşılacak sınav yoksa uyarır, PDF hazırlamaz', () => {
    const app = paylasimApp(PAYLASIM_SINAVLARI.filter(e => e.id === 'g1' || e.id === 's1'));
    app.raw('window.__uyari = null; alert = (m) => { window.__uyari = m; };');
    assert.equal(app.run('ensureActiveExamsToShare()'), false);
    assert.match(app.run('window.__uyari'), /andan sonra başlayacak/);
});

test('paylasim.js: PDF, alıcılar ve kişisel görev tablosu aynı listeyi kullanır', () => {
    const src = fs.readFileSync(path.join(ROOT, 'paylasim.js'), 'utf8');
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), /function generateSchedulePDFBlob/, 'app.js\'ten taşındı');
    const pdf = src.match(/async function generateSchedulePDFBlob[\s\S]*?\nwindow\.generateSchedulePDFBlob/);
    assert.ok(pdf);
    assert.match(pdf[0], /const rawExams = getShareScheduleExams\(\);/);
    const alici = src.match(/function getResolvedShareRecipients\(\) \{[\s\S]*?\nwindow\.getResolvedShareRecipients/);
    assert.ok(alici);
    assert.match(alici[0], /const rawExams = getShareScheduleExams\(\);/);
    const modal = src.match(/function openShareScheduleEmailModal\(\) \{[\s\S]*?\nwindow\.openShareScheduleEmailModal/);
    assert.ok(modal);
    assert.match(modal[0], /const rawExams = getShareScheduleExams\(\);/);
    // Paylaşım bölümünde "tüm taslak dışı sınavlar" süzgeci kalmamalı
    // (getShareScheduleExams'ın logic.js yüklenmemişse kullandığı yedek dal hariç)
    const bolum = src.slice(src.indexOf('async function generateSchedulePDFBlob'), src.indexOf('window.sendScheduleShareDirectly'));
    assert.doesNotMatch(bolum, /DB\.exams\.filter\(e => !e\.isDraft\) : \[\]/);
    assert.doesNotMatch(bolum, /Guncel_Sinav_Programi\.pdf indirilenler/, 'eski dosya adı metni kalmamalı');
});
