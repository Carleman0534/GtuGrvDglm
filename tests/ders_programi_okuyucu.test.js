'use strict';
/**
 * Ders programı PDF okuyucu: pdf.js metin öğelerinden (x, y, genişlik) haftalık ders bloklarına.
 * Gerçek PDF'lerle tarayıcıda doğrulandı (Matematik Güz lisans: 4 sayfa, 36 blok; lisansüstü liste: 16 ders).
 * Burada aynı yapıyı taklit eden küçük sentetik sayfalar kullanılır.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../ders_programi_okuyucu.js');

// Metin öğesi: x merkez verilir, genişlik metin uzunluğundan
const oge = (str, xMerkez, y, w) => { const g = w || Math.max(4, str.length * 4); return { str, x: xMerkez - g / 2, y, w: g, h: 8 }; };
const saatEtiketi = (bas, bit, y) => [oge(bas, 50, y, 20), oge('-', 62, y, 3), oge(bit, 74, y, 20)];
const GUN_X = { 1: 160, 2: 320, 3: 480, 4: 640, 5: 800 };
// Hücre satırları saat etiketinin hizasında ortalanır (gerçek PDF'lerdeki gibi)
const hucre = (gun, y, satirlar) => satirlar.map((s, i) => oge(s, GUN_X[gun], y + (satirlar.length - 1) * 4 - i * 8));

function izgaraSayfasi() {
    return [
        oge('T.C.', 420, 560), oge('MATEMATİK BÖLÜMÜ 2026-2027 EĞİTİM YILI GÜZ DÖNEMİ', 420, 545), oge('LİSANS 2. SINIF ( III. DÖNEM) HAFTALIK DERS PROGRAMI', 420, 530),
        ...['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'].map((g, i) => oge(g, GUN_X[i + 1], 490)),
        ...saatEtiketi('08:30', '09:20', 460), ...saatEtiketi('09:30', '10:20', 420), ...saatEtiketi('10:30', '11:20', 380),
        ...saatEtiketi('12:20', '13:30', 350),
        ...saatEtiketi('13:30', '14:20', 320), ...saatEtiketi('14:30', '15:20', 280),
        // Pazartesi 08:30–10:20 iki dilim aynı ders; derslik adı PDF'te parçalı ("Me" + "rkez Amfi 2")
        ...hucre(1, 460, ['MATH 211', 'Analysis III', 'Doç. Dr. Test HOCA']), oge('Me', 152, 444, 8), oge('rkez Amfi 2', 178, 444, 44),
        ...hucre(1, 420, ['MATH 211', 'Analysis III', 'Doç. Dr. Test HOCA']), oge('Me', 152, 404, 8), oge('rkez Amfi 2', 178, 404, 44),
        // Salı 10:30 online ders
        ...hucre(2, 380, ['TUR 101', 'Turkish I', 'Öğr. Gör. Test', 'Online']),
        // Çarşamba 13:30–15:20: 4 satırlık hücrenin kod satırı öğle arası bandına taşar
        oge('MATH 312', GUN_X[3], 337), ...hucre(3, 320, ['Group Theory', 'Dr. Öğr. Üyesi Test', 'Derslik 1']),
        oge('MATH 312', GUN_X[3], 297), ...hucre(3, 280, ['Group Theory', 'Dr. Öğr. Üyesi Test', 'Derslik 1']),
        // Cuma 13:30–15:20 iki dilim; not ile 14:00'te başlar
        ...hucre(5, 320, ['MATH 435', 'Applied PDE', 'Prof. Dr. Test', 'Derslik 3']),
        ...hucre(5, 280, ['MATH 435', 'Applied PDE', 'Prof. Dr. Test', 'Derslik 3']),
        oge("Not: MATH 435 dersi 14.00'te başlayacaktır.", 420, 200)
    ];
}

test('Izgara: gün sütunları ve saat satırlarından bloklar; art arda dilimler birleşir, parçalı kelime düzelir', () => {
    const r = O.programiAyristir([izgaraSayfasi()]);
    assert.equal(r.donem, 'Güz'); assert.equal(r.yil, '2026-2027');
    assert.deepEqual(r.sayfalar, [{ no: 1, bicim: 'izgara', sinif: 2, blok: 4 }]);
    const ozet = r.bloklar.map(b => `${b.gunAdi} ${b.basSaat}-${b.bitSaat} ${b.kod} @ ${b.derslik}`);
    assert.deepEqual(ozet, [
        'Pazartesi 08:30-10:20 MATH 211 @ Merkez Amfi 2',
        'Salı 10:30-11:20 TUR 101 @ Online',
        'Çarşamba 13:30-15:20 MATH 312 @ Derslik 1',
        'Cuma 14:00-15:20 MATH 435 @ Derslik 3'
    ]);
    const m211 = r.bloklar[0];
    assert.equal(m211.ad, 'Analysis III'); assert.equal(m211.hoca, 'Doç. Dr. Test HOCA'); assert.equal(m211.sinif, 2);
    assert.equal(r.bloklar[1].online, true, 'online ders işaretlenir (dersliğe işlenmez)');
    assert.equal(r.bloklar[3].notBas, '13:30', 'not uygulanmadan önceki başlangıç saklanır');
    assert.ok(r.uyarilar.some(u => /MATH 435 14:00'te başlıyor/.test(u)));
});

test('Liste biçimi: Günü / Saati sütunlarından okunur; derslik sütunu yoksa uyarı verir', () => {
    const baslik = [oge('Ders Kodu', 90, 600), oge('Ders Adı', 220, 600), oge('Öğretim Üyesi', 420, 600), oge('Günü', 590, 600), oge('Saati', 680, 600)];
    const satir = (y, kod, ad, hoca, gun, saat) => [oge(kod, 90, y), oge(ad, 220, y), oge(hoca, 420, y), oge(gun, 590, y), oge(saat, 690, y, 50)];
    const sayfa = [
        oge('MATEMATİK ANABİLİM DALI', 400, 680), oge('2026-2027 GÜZ YARIYILI AÇILACAK DERSLER', 400, 665),
        ...baslik,
        ...satir(580, 'MATH 667', 'Algebraic Number Theory I', 'Prof. Dr. Test', 'Pazartesi', '09:30-12:20'),
        // İki satırlık ders adı
        oge('MATH 581', 90, 556), oge('Probability Theory and', 220, 560), oge('Mathematical Statistics', 220, 552), oge('Prof. Dr. Test İki', 420, 556), oge('Salı', 590, 556), oge('13:30-16:30', 690, 556, 50)
    ];
    const r = O.programiAyristir([sayfa]);
    assert.equal(r.sayfalar[0].bicim, 'liste');
    assert.equal(r.sayfalar[0].sinif, 'Lisansüstü');
    assert.deepEqual(r.bloklar.map(b => [b.gunAdi, b.basSaat, b.bitSaat, b.kod, b.ad, b.derslik]), [
        ['Pazartesi', '09:30', '12:20', 'MATH 667', 'Algebraic Number Theory I', ''],
        ['Salı', '13:30', '16:30', 'MATH 581', 'Probability Theory and Mathematical Statistics', '']
    ]);
    assert.ok(r.uyarilar.some(u => /2 dersin derslik bilgisi yok/.test(u)));
});

test('Metni olmayan (taranmış) ya da tanınmayan sayfa uyarı verir, hata vermez', () => {
    const r = O.programiAyristir([[], [oge('Merhaba dünya', 100, 100)]]);
    assert.equal(r.bloklar.length, 0);
    assert.match(r.uyarilar[0], /Sayfa 1: metin yok/);
    assert.match(r.uyarilar[1], /Sayfa 2: ders programı tablosu tanınamadı/);
});

test('Yardımcılar: saat aralığı, hücre yorumu, varsayılan geçerlilik', () => {
    assert.deepEqual(O.saatAraligi('08:30 - 09:20'), { bas: 510, bit: 560 });
    assert.deepEqual(O.saatAraligi('09.30-12.20'), { bas: 570, bit: 740 });
    assert.equal(O.saatAraligi('12:20'), null);
    assert.deepEqual(O.hucreYorumla(['PHYS113-(UYG)', 'Physics for Natural Sciences I', 'MBG-Fizik LAB.']),
        { kod: 'PHYS 113 (UYG)', ad: 'Physics for Natural Sciences I', hoca: '', derslik: 'MBG-Fizik LAB.', online: false });
    assert.equal(O.hucreYorumla(['Ders yok']), null);
    assert.deepEqual(O.varsayilanGecerlilik('Güz', '2026-2027'), { bas: '2026-09-14', bit: '2026-12-25' });
    assert.deepEqual(O.varsayilanGecerlilik('Bahar', '2026-2027'), { bas: '2027-02-08', bit: '' }, 'Bahar bitişi kullanıcı girer');
});
