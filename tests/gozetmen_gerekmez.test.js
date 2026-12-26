const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const oku = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('"Gözetmen gerekmiyor": üç formda kutu var ve kayda yazılır', () => {
    const app = oku('app.js'), html = oku('index.html'), takvim = oku('derslik_yardim.js');
    assert.match(app, /id="exam-gozetmen-gerekmez"/);
    assert.match(html, /id="edit-exam-gozetmen-gerekmez"/);
    assert.match(takvim, /id="te-gerekmez"/);
    assert.equal((app.match(/gozetmenGerekmez: !!document\.getElementById/g) || []).length, 2);
    assert.match(takvim, /addExam\(\{ gozetmenGerekmez: gerekmez/);
});

test('"Gözetmen gerekmiyor" sınavı otomatik atamaya ve gözetmensiz uyarılarına girmez', () => {
    const logic = oku('logic.js');
    assert.match(logic, /if \(examData\.gozetmenGerekmez\) \{ proctors = \[\]; examData\.allowUnassigned = true; \}/);
    assert.match(logic, /filter\(ex => !ex\.gozetmenGerekmez && !ex\.proctorId/);
    assert.match(oku('app.js'), /filter\(ex => !ex\.gozetmenGerekmez && !ex\.proctorId/);
    assert.match(oku('donem_hazirlik.js'), /!e\.gozetmenGerekmez\);/);
});
test('"Yalnızca yönetici görsün": gözetmeni kaldırır, yönetici dışındaki listelerde ve paylaşımda yoktur', () => {
    const src = oku('logic.js');
    const al = (ad) => src.match(new RegExp(`function ${ad}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))[0];
    let admin = 'false';
    const kur = new Function('sessionStorage', 'confirm', `${al('gozetmenGerekmezOnayi')}\n${al('gorunurSinavlar')}\nreturn { gozetmenGerekmezOnayi, gorunurSinavlar };`);
    const f = kur({ getItem: () => admin }, () => true);
    const veri = { yonetimeOzel: true, proctorIds: [1] };
    assert.equal(f.gozetmenGerekmezOnayi(veri), true);
    assert.deepEqual([veri.gozetmenGerekmez, veri.proctorIds], [true, []]);
    const liste = [{ id: 1 }, { id: 2, yonetimeOzel: true }];
    assert.deepEqual(f.gorunurSinavlar(liste).map(e => e.id), [1]);
    admin = 'true';
    assert.equal(f.gorunurSinavlar(liste).length, 2);
    assert.match(src, /list\.filter\(ex => !ex\.yonetimeOzel && sonrakiSinavMi/);
});
test('Geçmiş tarih/saat girilince onay istenir; gelecek için sorulmaz', () => {
    const src = oku('logic.js').match(/function gecmisZamanOnayi\([^)]*\) \{[\s\S]*?\n\}/)[0];
    const sorulan = [];
    const f = new Function('confirm', `${src}\nreturn gecmisZamanOnayi;`)((m) => { sorulan.push(m); return false; });
    assert.equal(f('2020-01-15', '09:00'), false);
    assert.match(sorulan[0], /Tarihi geçmiş bir zaman girdiniz \(15\.01\.2020 09:00\)\. Emin misiniz\?/);
    assert.equal(f('2999-01-15', '09:00'), true);
    assert.equal(f(undefined), true, 'haftalık kısıtta tarih yok');
    assert.equal(sorulan.length, 1);
    assert.equal((oku('app.js').match(/gecmisZamanOnayi\(/g) || []).length, 5, 'iki sınav formu ve üç kısıt formu');
});