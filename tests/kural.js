/** Firebase kurallarını (firebase_kurallari.json) bellekteki veriye uygulayan küçük değerlendirici (testler için) */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const KURALLAR = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase_kurallari.json'), 'utf8')).rules;

const al = (kok, yol) => yol.reduce((d, k) => (d !== null && typeof d === 'object' && d[k] !== undefined ? d[k] : null), kok);
const dugum = (kok, yol) => ({
    val: () => al(kok, yol),
    exists: () => al(kok, yol) !== null,
    isNumber: () => typeof al(kok, yol) === 'number',
    child: k => dugum(kok, yol.concat(k.split('/'))),
    parent: () => dugum(kok, yol.slice(0, -1))
});

/** yol'a deger yazılınca oluşan yeni kök (null siler) */
function yaz(kok, yol, deger) {
    const k = kok === null ? {} : JSON.parse(JSON.stringify(kok));
    let d = k;
    yol.slice(0, -1).forEach(p => { if (d[p] === null || typeof d[p] !== 'object') d[p] = {}; d = d[p]; });
    const son = yol[yol.length - 1];
    if (deger === null) delete d[son]; else d[son] = deger;
    return k;
}

/** Yoldaki herhangi bir düzeyde ".write" izin veriyorsa yazılabilir (Firebase'deki gibi aşağı doğru geçerlidir) */
function izinVar(kok, yol, deger) {
    const yeni = yaz(kok, yol, deger);
    let k = KURALLAR;
    const degisken = {};
    for (let i = 0; i < yol.length; i++) {
        const joker = Object.keys(k).find(a => a[0] === '$');
        if (k[yol[i]]) k = k[yol[i]];
        else if (joker) { degisken[joker] = { matches: r => r.test(yol[i]) }; k = k[joker]; }
        else return false;
        if (k['.write'] === undefined) continue;
        const yer = yol.slice(0, i + 1);
        const f = new Function('data', 'newData', ...Object.keys(degisken), 'return (' + k['.write'] + ');');
        if (f(dugum(kok, yer), dugum(yeni, yer), ...Object.values(degisken)) === true) return true;
    }
    return false;
}
module.exports = { izinVar, yaz };
