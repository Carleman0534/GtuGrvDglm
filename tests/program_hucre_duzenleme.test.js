'use strict';
/** Sınav Programı tablosunda hücreye tıklayıp yerinde düzenleme (süre, derslik, tarih, saat, mevcut, hoca) */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, ROOT } = require('./harness');

const src = fs.readFileSync(path.join(ROOT, 'sinav_duzenleme.js'), 'utf8');
function parca(baslangic, bitis) {
    const i = src.indexOf(baslangic);
    const j = src.indexOf(bitis, i);
    assert.ok(i >= 0 && j > i, `${baslangic} sinav_duzenleme.js içinde bulunamadı`);
    return src.slice(i, j);
}

function yukle() {
    const app = createApp({ now: new Date(2026, 11, 2, 12, 0) });
    const g = app.raw('this');
    g.atob = (s) => Buffer.from(s, 'base64').toString('binary');
    g.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
    app.raw(parca('const PROGRAM_DUZENLENEBILIR = {', 'function programHucresiniDuzenle('));
    app.setDB({
        staff: [{ id: 1, name: 'Arş. Gör. Test Bir', baseScore: 0 }, { id: 2, name: 'Arş. Gör. Test İki', baseScore: 0 }],
        exams: [
            // Aynı sınavın iki salon kaydı (aynı tür/ad/tarih/saat/yer) + farklı yerdeki üçüncü kayıt
            { id: 1, type: 'Final', name: 'MATH 111 - Analysis I', date: '2027-01-04', time: '09:30', endTime: '11:20',
              duration: 110, location: 'Amfi II + D1', capacity: 85, lecturer: 'Prof. Dr. Hoca Bir', proctorIds: [1] },
            { id: 2, type: 'Final', name: 'MATH 111 - Analysis I', date: '2027-01-04', time: '09:30', endTime: '11:20',
              duration: 110, location: 'Amfi II + D1', capacity: 85, lecturer: 'Prof. Dr. Hoca Bir', proctorIds: [2] },
            { id: 3, type: 'Final', name: 'MATH 111 - Analysis I', date: '2027-01-04', time: '09:30',
              duration: 110, location: 'D3', capacity: 20, lecturer: 'Prof. Dr. Hoca Bir', proctorIds: [2] }
        ],
        requests: [], constraints: [], logs: [], notifications: [], isDraftMode: true
    });
    return app;
}

const anahtar = (s) => Buffer.from(encodeURIComponent(s), 'binary').toString('base64');

test('programGrubuSinavlari: satırın grup anahtarı yalnızca o satırın kayıtlarını bulur', () => {
    const app = yukle();
    const k = anahtar('Final|MATH 111 - Analysis I|2027-01-04|09:30|Amfi II + D1');
    assert.deepStrictEqual(app.run(`programGrubuSinavlari(${JSON.stringify(k)}).map(e => e.id)`), [1, 2]);
    assert.deepStrictEqual(app.run(`programGrubuSinavlari('bozuk!!')`), []);
});

test('programHucreVerisi: alanlar doğrulanır ve doğru veriye çevrilir', () => {
    const app = yukle();
    const v = (alan, deger) => app.run(`programHucreVerisi('${alan}', ${JSON.stringify(deger)}, DB.exams[0])`);
    assert.deepStrictEqual(v('duration', '90').veri, { duration: 90, scheduledDuration: 90, endTime: '11:00' });
    assert.deepStrictEqual(v('time', '13:30').veri, { time: '13:30', endTime: '15:20' });
    assert.deepStrictEqual(v('location', '  Derslik 1 + Derslik 3 ').veri, { location: 'Derslik 1 + Derslik 3' });
    assert.deepStrictEqual(v('capacity', '120').veri, { capacity: 120 });
    assert.deepStrictEqual(v('date', '2027-01-05').veri, { date: '2027-01-05' });
    assert.deepStrictEqual(v('lecturer', 'Doç. Dr. Hoca İki').veri, { lecturer: 'Doç. Dr. Hoca İki' });
    for (const [alan, deger] of [['duration', 'abc'], ['duration', '0'], ['duration', '1000'], ['time', '25:00'],
        ['date', '05.01.2027'], ['capacity', '-3'], ['location', '   '], ['name', 'x']]) {
        assert.ok(v(alan, deger).hata, `${alan}="${deger}" reddedilmeli`);
    }
});

test('Süre düzenlenince gruptaki tüm kayıtlar ve puanları güncellenir, diğer satır etkilenmez', () => {
    const app = yukle();
    const k = anahtar('Final|MATH 111 - Analysis I|2027-01-04|09:30|Amfi II + D1');
    const once = app.run('DB.exams.map(e => e.score)');
    app.run(`programGrubuSinavlari(${JSON.stringify(k)}).forEach(e => updateExam(e.id, programHucreVerisi('duration', '90', e).veri, true))`);
    const sonra = app.run('DB.exams.map(e => [e.duration, e.endTime || "", e.score])');
    assert.deepStrictEqual(sonra.map(x => x.slice(0, 2)), [[90, '11:00'], [90, '11:00'], [110, '']]);
    assert.ok(sonra[0][2] < once[0] && sonra[1][2] < once[1], 'puanlar yeniden hesaplanmalı');
    assert.strictEqual(sonra[2][2], once[2]);
});
