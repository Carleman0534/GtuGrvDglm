'use strict';
/**
 * Excel'den sınav içe aktarma: bölümün final programı biçimi
 * (1. satırda başlık metni + "Öğrenci Sayısı | Derslik | Gözetmen", 3. satırda asıl başlıklar,
 *  ayrı Başlangıç / Bitiş sütunları, her sınıf için tekrar eden başlık, en altta not satırı).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');

const src = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
function fonksiyon(ad) {
    const i = src.indexOf(`function ${ad}(`);
    assert.ok(i >= 0, `${ad} app.js içinde bulunamadı`);
    let d = 0, k = src.indexOf('{', i);
    for (; k < src.length; k++) {
        if (src[k] === '{') d++;
        else if (src[k] === '}' && --d === 0) break;
    }
    return src.slice(i, k + 1);
}

function yukle(exams = []) {
    const app = createApp({ now: new Date(2026, 11, 2, 12, 0) });
    let pe = fonksiyon('processExcelRows');
    pe = pe.slice(0, pe.indexOf('// 2. AŞAMA')) + '}';   // yalnızca okuma aşaması (atama motoru hariç)
    const adlar = ['trNormalize', 'findColumnKey', 'excelHucreMetni', 'parseTurkishDateTimeAndDuration',
        'parseTurkishDateTime', 'findHistoricalExamDuration', 'excelSatirlariniEsle', 'gecmisGozetmenSayisi'];
    app.raw(adlar.map(fonksiyon).join('\n') + '\nvar draftExams = [];\nfunction formatTarih(d) { return d; }\n' + pe);
    app.raw(`DB.exams = ${JSON.stringify(exams)};`);
    return app;
}

const BASLIK = ['Dersin Kodu', 'Dersin Adı', 'Dersi Veren Öğretim Elemanı', 'Sınav Tarihi', 'Gün', 'Başlangıç', 'Bitiş'];
const SATIRLAR = [
    ['2026-2027 Güz Yarıyılı Matematik Bölümü Lisans Final Sınav Programı', '', '', '', '', '', '', 'Öğrenci Sayısı', 'Derslik', 'Gözetmen'],
    ['1. Sınıf (I. Dönem)'],
    BASLIK,
    ['MATH 111', 'Analysis I', 'Prof. Dr. Hoca Bir', '04.01.2027', 'Pazartesi', '09:30', '11:20', 85, 'Amfi II/ D1 ', '3 kişi'],
    ['MATH 115', 'Discrete Mathematics', 'Prof. Dr. Hoca Altı', '05.01.2027', 'Salı', '13:30', '15:30', 197, 'dışardan gözet.ve derslik isteyelim'],
    ['PHYS 113', 'Physics for Natural Sciences I', 'Doç. Dr. Hoca İki', '07.01.2027', 'Perşembe', '18:15', '20:15'],
    ['2. Sınıf (III. Dönem)'],
    BASLIK,
    ['MATH 303', 'Real Analysis I', 'Prof. Dr. Hoca Üç', '07.01.2027', 'Perşembe', '09:30', '11:30', 55, 'Derslik 1-Derslik 3', '2 kişi'],
    ['MATH 451', 'Matrix Theory', 'Doç. Dr. Hoca Dört', '06.01.2027', 'Çarşamba', '12.30-13:30', '15:30', 60, 'Derslik 1-Derslik 3', '2 kişi'],
    ['Çakışma kontrolü: Tüm bölüm ve ortak sınavların zaman aralıkları birlikte karşılaştırılmış, çakışma bulunmamıştır.']
];

function oku(app) {
    return app.run(`(() => {
        const { headerRowIndex, rows } = excelSatirlariniEsle(${JSON.stringify(SATIRLAR)});
        processExcelRows(rows, 'Final_Programi_Taslak.xlsx');
        return { headerRowIndex, d: draftExams };
    })()`);
}

test('Excel içe aktarma: asıl başlık satırı bulunur, başlık/not satırları sınav sayılmaz', () => {
    const { headerRowIndex, d } = oku(yukle());
    assert.strictEqual(headerRowIndex, 2, '1. satırdaki "Derslik" başlığı ana başlık sanılmamalı');
    assert.deepStrictEqual(d.map(e => e.code), ['MATH 111', 'MATH 115', 'PHYS 113', 'MATH 303', 'MATH 451']);
    assert.ok(d.every(e => !e.hasError), d.filter(e => e.hasError).map(e => e.code + ': ' + e.errorMessage).join('; '));
    assert.deepStrictEqual(d.map(e => e.yearTag), ['1. Sınıf (I. Dönem)', '1. Sınıf (I. Dönem)', '1. Sınıf (I. Dönem)', '2. Sınıf (III. Dönem)', '2. Sınıf (III. Dönem)']);
    assert.ok(d.every(e => e.type === 'Final'));
});

test('Excel içe aktarma: Başlangıç/Bitiş sütunlarından saat ve süre, üst satırdan öğrenci/derslik/gözetmen', () => {
    const { d } = oku(yukle());
    const m111 = d.find(e => e.code === 'MATH 111');
    assert.deepStrictEqual([m111.date, m111.time, m111.endTime, m111.duration], ['2027-01-04', '09:30', '11:20', 110]);
    assert.strictEqual(m111.capacity, 85);
    assert.strictEqual(m111.location, 'Amfi II + D1');
    assert.strictEqual(m111.requiredProctors, 3, '"3 kişi" gözetmen sütunundan alınmalı');
    assert.strictEqual(m111.warning, '');

    const m303 = d.find(e => e.code === 'MATH 303');
    assert.strictEqual(m303.location, 'Derslik 1 + Derslik 3');
    assert.strictEqual(m303.duration, 120);
});

test('Excel içe aktarma: başlangıçta iki saat yazılıysa sonuncusu alınır ve uyarılır', () => {
    const { d } = oku(yukle());
    const m451 = d.find(e => e.code === 'MATH 451');
    assert.deepStrictEqual([m451.time, m451.endTime, m451.duration], ['13:30', '15:30', 120]);
    assert.match(m451.warning, /iki saat/);
    assert.ok(!m451.hasError);
});

test('Excel içe aktarma: gözetmen ve öğrenci sayısı yoksa dersin son sınavındaki gözetmen sayısı alınır', () => {
    const gecmis = [
        { id: 1, code: 'PHYS113', name: 'PHYS113 - Physics', date: '2026-08-05', time: '18:00', duration: 120, proctorIds: [1] },
        { id: 2, name: 'PHYS113 Physics for Natural Sciences I', date: '2026-11-06', time: '17:30', duration: 90, proctorIds: [1, 2, 3] },
        { id: 3, name: 'PHYS1130 Başka Ders', date: '2026-11-20', time: '10:00', duration: 90, proctorIds: [1, 2, 3, 4, 5] }
    ];
    const phys = oku(yukle(gecmis)).d.find(e => e.code === 'PHYS 113');
    assert.strictEqual(phys.requiredProctors, 3);
    assert.match(phys.warning, /geçmiş sınavdaki gibi 3/);

    const gecmisYok = oku(yukle()).d.find(e => e.code === 'PHYS 113');
    assert.strictEqual(gecmisYok.requiredProctors, 1, 'geçmiş yoksa eski varsayılan (1) korunur');
});

test('Excel içe aktarma: tek başlık satırlı eski biçim bozulmaz', () => {
    const app = yukle();
    const r = app.run(`(() => {
        const { headerRowIndex, rows } = excelSatirlariniEsle([
            ['Ders', 'Hoca', 'Sınav Tarihi ve Saati', 'Sınıf Mevcudu ve Sınav Yerleri'],
            ['MATH 101 Calculus', 'Prof. Dr. Hoca Beş', '12 Ocak 2027 Salı, 09:30-11:20', '120 - Amfi 1 + Amfi 2']
        ]);
        processExcelRows(rows, 'Final.xlsx');
        return { headerRowIndex, d: draftExams };
    })()`);
    assert.strictEqual(r.headerRowIndex, 0);
    const e = r.d[0];
    assert.deepStrictEqual([e.date, e.time, e.duration, e.capacity, e.location, e.requiredProctors],
        ['2027-01-12', '09:30', 110, 120, 'Amfi 1 + Amfi 2', 3]);
});

test('Excel içe aktarma: derslik yerine not yazılmışsa sınav eklenir ama uyarılır', () => {
    const { d } = oku(yukle());
    const m115 = d.find(e => e.code === 'MATH 115');
    assert.ok(!m115.hasError, 'not içeren derslik içe aktarmayı engellememeli');
    assert.match(m115.warning, /Derslik alanında not var/);
    assert.strictEqual(m115.requiredProctors, 3, '197 öğrenci → 3 gözetmen');
    // Gerçek derslikler uyarı üretmez
    assert.ok(['MATH 111', 'MATH 303'].every(k => !/Derslik alanında not/.test(d.find(e => e.code === k).warning)));
});
