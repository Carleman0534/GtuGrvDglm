/**
 * 🛡️ VERİ KORUMA KATMANI
 * logic.js ve app.js'den SONRA yüklenmelidir (index.html'de en sondaki script).
 *
 * Çözülen sorun: Her kullanıcı tüm veritabanını PUT ile baştan yazıyordu. Sunucudan veri
 * okuyamayan bir tarayıcı (yeni cihaz, zaman aşımı, eski önbellek) koddaki varsayılan veriyle
 * ya da eski yerel kopyayla açılıp bunu Firebase'in üzerine yazabiliyordu.
 *
 * Bu katman şunları garanti eder:
 *  1. Bu oturumda sunucudan veri başarıyla okunmadıysa Firebase'e HİÇ yazılmaz.
 *  2. Kayıttan hemen önce sunucudaki güncel veri okunur; sadece BU kullanıcının yaptığı
 *     değişiklikler (son okunan veriye göre fark) onun üzerine uygulanır (3 yönlü birleştirme).
 *  3. Yazma ETag kilidiyle yapılır: arada başkası kaydettiyse yazma reddedilir ve yeniden birleştirilir.
 *  4. Sınav/personel sayısında ani büyük düşüş varsa kayıt durdurulur (admin onayı istenir).
 *  5. Her kayıtta _rev sayacı bir artırılır; Firebase kuralı bu sayacı zorunlu tutarak
 *     eski sürümlerin ve dışarıdan gelen isteklerin yazmasını engeller.
 */
(function () {
    'use strict';

    if (typeof API_URL === 'undefined') {
        console.error('🛡️ Veri koruma: API_URL bulunamadı, katman devre dışı.');
        return;
    }

    const REV_URL = API_URL.replace(/\.json$/, '/_rev.json');
    // Sunucuyla konuşan tüm istekler daima tarayıcının asıl fetch'ini kullanır
    const nativeFetch = window.fetch.bind(window);
    const FULL_SYNC_EVERY_MS = 2 * 60 * 1000;   // Tam veri kontrolü: 2 dakikada bir
    const REV_CHECK_EVERY_MS = 10 * 1000;       // Hafif sürüm kontrolü: 10 saniyede bir
    const SHRINK_RATIO = 0.7;                   // %30'dan fazla düşüş şüphelidir
    const SHRINK_MIN_COUNT = 10;

    // Uygulama sürümü: index.html'deki dosyalar değişip eski sekmelerin kayıt yapması istenmediğinde artırılır.
    // Her kayıtta _surum ve _surumRev (= _rev) yazılır. Eski sürümler _rev'i artırıp _surumRev'i eski
    // bıraktığı için Firebase kuralı onların kaydını reddedebilir.
    const SURUM = 125;
    const SURUM_YENILEME_KEY = 'gozetmenlik_surum_yenileme';

    let _base = null;            // Sunucudan en son okunan / yazılan ham veri
    let _serverLoaded = false;   // Bu oturumda sunucudan veri okundu mu?
    let _loadPromise = null;
    let _dirty = false;          // Henüz sunucuya ulaşmamış yerel değişiklik var mı?
    let _saveChain = Promise.resolve();
    let _blockedWarned = false;

    // ---------- Yardımcılar ----------
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const isPlainObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
    const hasIds = (arr) => Array.isArray(arr) && arr.every(e => isPlainObj(e) && e.id !== undefined && e.id !== null);
    const isAdmin = () => sessionStorage.getItem('isAdmin') === 'true';
    const aktor = () => { try { return detectAuditActor('admin').kisi; } catch (e) { return ''; } };

    function toast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
        else console.log(msg);
    }

    function setStatus(state, text) {
        if (typeof _setCloudStatus === 'function') _setCloudStatus(state, text);
    }

    function refreshUI() {
        ['renderExams', 'renderStaff', 'renderSchedule', 'renderDashboard',
         'renderSwapRequests', 'updateRequestBadge', 'updateMarketplaceBadge',
         'checkIncomingBroadcastNotifications', 'updateNotifBadge'].forEach(fn => {
            try { if (typeof window[fn] === 'function') window[fn](); } catch (e) { console.warn(fn, e); }
        });
        // İşlem Geçmişi açıksa yeni kayıtlar sayfa değiştirmeden görünsün
        const gunluk = document.getElementById('section-audit');
        if (gunluk && !gunluk.classList.contains('hidden') && typeof window.renderAuditLogs === 'function') window.renderAuditLogs();
    }

    function cacheLocally() {
        if (typeof window.yerelKopyaYaz === 'function') { window.yerelKopyaYaz(DB); return; }
        try { localStorage.setItem(DB_KEY, JSON.stringify(DB)); } catch (e) {}
    }

    // ---------- Gönderilmemiş değişiklik kaydı ----------
    // Kayıt sunucuya ulaşmadan sayfa yenilenir/kapanırsa, açılışta sunucu verisi yerel kopyanın
    // üzerine yazıldığı için değişiklik kaybolurdu. Bu yüzden her kayıt isteğinde, son okunan
    // sunucu verisine (_base) göre farkı küçük bir kayıt olarak tutarız ve açılışta yeniden uygularız.
    const PENDING_KEY = 'gozetmenlik_pending_changes_v1';
    let _loading = false;        // Yükleme sırasında oluşan normalizasyon kayıtları farkı ezmesin

    function buildPending(b, l) {
        b = b || {}; l = l || {};
        const keys = {};
        new Set([...Object.keys(b), ...Object.keys(l)]).forEach(k => {
            if (k === '_rev' || k === '_lastWrite' || same(l[k], b[k])) return;
            if (hasIds(b[k]) && hasIds(l[k])) {
                const bMap = new Map(b[k].map(e => [String(e.id), e]));
                const lMap = new Map(l[k].map(e => [String(e.id), e]));
                const items = [];
                new Set([...bMap.keys(), ...lMap.keys()]).forEach(id => {
                    const be = bMap.get(id), le = lMap.get(id);
                    if (!same(be, le)) items.push({ id, b: clone(be), l: clone(le) });
                });
                if (items.length) keys[k] = { items };
            } else {
                keys[k] = { b: clone(b[k]), l: clone(l[k]) };
            }
        });
        return Object.keys(keys).length ? { savedAt: new Date().toISOString(), keys } : null;
    }

    function writePending() {
        if (_loading || !_serverLoaded || !_base) return;
        try {
            const p = buildPending(_base, DB);
            if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
            else localStorage.removeItem(PENDING_KEY);
        } catch (e) { console.warn('🛡️ Bekleyen değişiklik kaydı yazılamadı:', e.message); }
    }

    function readPending() {
        try { return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { return null; }
    }

    function clearPending() {
        try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
    }

    // Bekleyen farkı güncel veriye 3 yönlü uygula: yalnızca kullanıcının değiştirdiği alanlar yazılır
    function applyPending(p, current) {
        const out = clone(current);
        Object.entries(p.keys || {}).forEach(([k, d]) => {
            if (d.items) {
                const arr = Array.isArray(out[k]) ? out[k] : [];
                d.items.forEach(({ id, b, l }) => {
                    const idx = arr.findIndex(e => e && String(e.id) === id);
                    if (l && b) { if (idx !== -1) arr[idx] = mergeObject(b, l, arr[idx]); } // değiştirildi
                    else if (l) { if (idx === -1) arr.push(clone(l)); }                     // eklendi
                    else if (idx !== -1) arr.splice(idx, 1);                                 // silindi
                });
                out[k] = arr;
            } else if (same(out[k], d.b)) {
                out[k] = clone(d.l);
            } else if (isPlainObj(d.l) && isPlainObj(out[k])) {
                out[k] = mergeObject(d.b, d.l, out[k]);
            } else {
                out[k] = clone(d.l);
            }
            if (out[k] === undefined) delete out[k];
        });
        return out;
    }

    async function fetchRemote() {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const res = await nativeFetch(API_URL + '?t=' + Date.now(), {
                headers: { 'X-Firebase-ETag': 'true' },
                cache: 'no-store',
                signal: controller.signal
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const text = await res.text();
            return { etag: res.headers.get('ETag'), text, data: JSON.parse(text) };
        } finally {
            clearTimeout(timer);
        }
    }

    function isValidRemote(data) {
        return isPlainObj(data) && Array.isArray(data.staff) && data.staff.length > 0;
    }

    // ---------- 3 yönlü birleştirme ----------
    // base: son okunan sunucu verisi, local: bu kullanıcının verisi, remote: şu anki sunucu verisi.
    // Kural: bir alan yerelde değişmediyse sunucudaki hali alınır; değiştiyse yerel hali alınır.

    function mergeObject(b, l, r) {
        b = b || {}; l = l || {}; r = r || {};
        const out = {};
        new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]).forEach(k => {
            const v = same(l[k], b[k]) ? r[k] : l[k];
            if (v !== undefined) out[k] = clone(v);
        });
        return out;
    }

    function mergeArray(b, l, r) {
        b = b || []; l = l || []; r = r || [];
        if (same(l, b)) return clone(r);
        if (same(r, b)) return clone(l);
        // Kimliksiz diziler öğe öğe eşleştirilemez: yerel değişiklik kazanır
        if (!hasIds(b) || !hasIds(l) || !hasIds(r)) return clone(l);

        const key = e => String(e.id);
        const bMap = new Map(b.map(e => [key(e), e]));
        const lMap = new Map(l.map(e => [key(e), e]));
        const out = [];
        const seen = new Set();

        r.forEach(re => {
            const k = key(re);
            seen.add(k);
            const be = bMap.get(k), le = lMap.get(k);
            if (be && !le) return;                                  // yerelde silindi
            if (le && be && !same(le, be)) out.push(mergeObject(be, le, re)); // ikisinde de var, yerelde değişti
            else if (le && !be) out.push(clone(le));                // ikisinde de yeni eklendi
            else out.push(clone(re));                               // yerelde değişmedi
        });
        l.forEach(le => {
            const k = key(le);
            if (!seen.has(k) && !bMap.has(k)) out.push(clone(le));  // yerelde yeni eklendi
        });
        return out;
    }

    function mergeDB(b, l, r) {
        b = b || {}; l = l || {}; r = r || {};
        const out = {};
        new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)]).forEach(k => {
            let v;
            if (same(l[k], b[k])) v = r[k];
            else if (same(r[k], b[k])) v = l[k];
            else if (Array.isArray(l[k]) && Array.isArray(r[k])) v = mergeArray(b[k], l[k], r[k]);
            else if (isPlainObj(l[k]) && isPlainObj(r[k])) v = mergeObject(b[k], l[k], r[k]);
            else v = l[k];
            if (v !== undefined) out[k] = clone(v);
        });
        // Birleştirme yeni kayıtları sona ekler; işlem geçmişi hep en yeniden eskiye durmalı
        if (Array.isArray(out.auditLogs)) out.auditLogs.sort((x, y) => (Number(y && y.id) || 0) - (Number(x && x.id) || 0));
        return out;
    }

    // ---------- Sürüm kontrolü ----------
    const surumEski = (data) => isPlainObj(data) && Number(data._surum) > SURUM;

    /** Daha yeni sürüm yayında: bekleyen değişiklikler cihazda durur, yenilenince kendiliğinden kaydedilir */
    function surumYenile() {
        setStatus('error', '🔴 Yeni sürüm var — sayfayı yenileyin');
        let denendi = null;
        try {
            denendi = sessionStorage.getItem(SURUM_YENILEME_KEY);
            sessionStorage.setItem(SURUM_YENILEME_KEY, String(SURUM));
        } catch (e) { denendi = 'x'; }
        if (denendi === null) {
            _yenileniyor = true;
            toast('🔄 Sistem güncellendi, sayfa yenileniyor...', 'success');
            setTimeout(() => window.location.reload(), 1500);
        } else {
            toast('⚠️ Eski sürüm açık olduğu için kayıt yapılamıyor. Sayfayı kapatıp yeniden açın.', 'error');
        }
    }
    let _yenileniyor = false;

    // ---------- Ani veri kaybı kontrolü ----------
    function shrinkProblem(remote, next) {
        if (!isPlainObj(remote)) return null;
        for (const k of ['exams', 'staff', 'requests']) {
            let before = (remote[k] || []).length;
            if (k === 'exams' && Array.isArray(next.sinavArsivi)) {   // arşivlenen sınav kayıp değildir
                const arsivde = new Set(next.sinavArsivi.filter(Boolean).map(a => String(a.id)));
                before = (remote.exams || []).filter(e => e && !arsivde.has(String(e.id))).length;
            }
            const after = (next[k] || []).length;
            if (before >= SHRINK_MIN_COUNT && after < before * SHRINK_RATIO) {
                return { key: k, before, after };
            }
        }
        return null;
    }

    // ---------- Yükleme ----------
    const originalLoad = window.loadFromDataJSON;

    // Orijinal yükleyici, az önce okunan veriyi kullansın (ikinci kez indirmesin).
    // window.fetch tek seferlik ve kalıcı olarak sarılır; yükleme bitince _preloadText temizlenir.
    // (Eskiden her yüklemede fetch değiştirilip geri alınıyordu; üst üste binen yüklemelerde
    // geri alma yanlış sırayla çalışınca fetch kalıcı olarak ESKİ sunucu verisini döndürüyor,
    // sonraki her kayıt bu eski kopyayla birleşip yeni düzenlemeleri geri alıyordu.)
    let _preloadText = null;
    window.fetch = function (url, opts) {
        const isGet = !opts || !opts.method || opts.method.toUpperCase() === 'GET';
        if (_preloadText !== null && isGet && typeof url === 'string' && url.indexOf(API_URL) === 0) {
            return Promise.resolve(new Response(_preloadText, {
                status: 200, headers: { 'Content-Type': 'application/json' }
            }));
        }
        return nativeFetch.apply(this, arguments);
    };

    let _loadInFlight = null;

    window.loadFromDataJSON = function () {
        // Aynı anda gelen yükleme istekleri (giriş, açılış, bildirim motoru) tek yüklemede birleşir
        if (_loadInFlight) return _loadInFlight;
        _loadPromise = _loadInFlight = (async () => {
            // Gönderilmemiş değişiklik varsa önce onları kaydet, sonra yeniden yükle
            if (_dirty && _serverLoaded) await window.saveToBackend();
            // Süren kayıt bitmeden _base değişmesin (kayıt eski veriyi yeni _base ile karşılaştırırdı)
            else if (_serverLoaded) { try { await _saveChain; } catch (e) {} }

            // Önceki oturumdan (yenileme/kapatma) sunucuya ulaşmamış değişiklik kaldı mı?
            const pending = readPending();
            _loading = true;

            let remote = null;
            try { remote = await fetchRemote(); }
            catch (e) { console.warn('🛡️ Sunucudan okunamadı:', e.message); }

            const ok = remote && (remote.data === null || isValidRemote(remote.data));
            if (ok) {
                _base = remote.data === null ? null : JSON.parse(remote.text);
                _serverLoaded = true;
                _blockedWarned = false;
            } else {
                _serverLoaded = false;
            }

            if (ok) _preloadText = remote.text;
            try {
                const result = await originalLoad.apply(this, arguments);
                // Sunucu okundu ama yükleyici bir hata yüzünden eski yerel kopyaya döndüyse o kopyayı kullanma:
                // _base güncel olduğu için eski kopyadaki her fark "kullanıcının değişikliği" sayılıp
                // sunucuya yazılır, başkalarının eklediği sınav ve kısıtlar geri alınırdı.
                if (_serverLoaded && window.isFallbackOfflineMode && isValidRemote(_base)) {
                    console.warn('🛡️ Yükleyici eski kopyaya döndü; sunucudaki güncel veri kullanılıyor.');
                    const guncel = clone(_base);
                    if (!guncel.lecturers || guncel.lecturers.length === 0) guncel.lecturers = DB.lecturers;
                    if (!guncel.courseLecturers) guncel.courseLecturers = DB.courseLecturers;
                    if (!guncel.exams) guncel.exams = [];
                    if (!guncel.constraints) guncel.constraints = {};
                    if (!guncel.requests) guncel.requests = [];
                    DB = guncel;
                    window.isFallbackOfflineMode = false;
                    cacheLocally();
                }
                if (pending && _serverLoaded && isValidRemote(DB)) {
                    DB = applyPending(pending, DB);
                    cacheLocally();
                    _loading = false;
                    console.log('🛡️ Sunucuya ulaşmamış değişiklikler geri yüklendi:', Object.keys(pending.keys || {}));
                    toast('💾 Kaydedilmeden kalan son değişiklikleriniz geri yüklendi ve kaydediliyor.', 'success');
                    window.saveToBackend();
                }
                return result;
            } finally {
                _loading = false;
                _preloadText = null;
                _loadInFlight = null;
                if (!_serverLoaded) {
                    setStatus('error', '🔴 Sunucuya ulaşılamadı — değişiklikler KAYDEDİLMİYOR');
                    toast('⚠️ Sunucudan veri alınamadı. Eski veri gösteriliyor olabilir ve değişiklikleriniz kaydedilmeyecek. Lütfen sayfayı yenileyin.', 'error');
                }
            }
        })();
        return _loadPromise;
    };

    // ---------- Kaydetme ----------
    window.saveToBackend = function () {
        // Yeni atamaların gerekçesini kaydet ("Bu görev neden bana geldi?" — atama_gerekce.js)
        try { if (typeof window.recordAssignmentReasons === 'function') window.recordAssignmentReasons(_base); }
        catch (e) { console.warn('Atama gerekçesi kaydedilemedi:', e); }
        _dirty = true;
        writePending();
        _saveChain = _saveChain.then(doSave).catch(e => console.error('🛡️ Kayıt hatası:', e));
        return _saveChain;
    };

    async function doSave() {
        if (!_dirty) return;
        // İlk yükleme sürüyorsa bitmesini bekle (yüklenmiş oturumda bekleme yok: kilitlenmeyi önler)
        if (!_serverLoaded && _loadPromise) { try { await _loadPromise; } catch (e) {} }

        if (!DB || !Array.isArray(DB.staff) || DB.staff.length === 0) {
            console.error('🚨 [Güvenlik] Personel boş — Firebase kayıt iptal.');
            return;
        }
        if (!_serverLoaded) {
            console.error('🚨 [Güvenlik] Bu oturumda sunucudan veri okunamadı — Firebase kayıt engellendi.');
            if (!_blockedWarned) {
                _blockedWarned = true;
                toast('⛔ Sunucu verisi yüklenemediği için değişiklik kaydedilmedi. Sayfayı yenileyip tekrar deneyin.', 'error');
            }
            setStatus('error', '🔴 Kayıt engellendi — sayfayı yenileyin');
            return;
        }
        if (!navigator.onLine) {
            if (typeof _markPendingSync === 'function') _markPendingSync();
            setStatus('offline', '🔴 Çevrimdışı — bağlantı gelince kaydedilecek');
            return;
        }

        // Yükleme sürerken _base yeni, DB eski olabilir: yüklemenin bitmesini bekle
        while (_loading) await sleep(50);

        // DB her zaman _base ile aynı _rev'i taşır. Taşımıyorsa başka bir kopyayla değiştirilmiştir;
        // bilerek yapılmadıysa (yedeğe dönme) bu kopya sunucuya yazılmaz.
        const SK = window.SilmeKoruma;
        if (_base && _base._rev !== undefined && DB._rev !== _base._rev && !(SK && SK.izinler().hepsi)) {
            console.error('🚨 [Güvenlik] Eski veri kopyası algılandı, kayıt yapılmadı:', DB._rev, '≠', _base._rev);
            toast('⛔ Bu cihazdaki veri eskiydi, sunucudaki güncel veri yüklendi. Son işleminizi kontrol edip gerekirse yeniden yapın.', 'error');
            adoptRemote(_base, null, true);
            return;
        }

        _isSyncing = true;
        setStatus('syncing', '🔄 Eşitleniyor...');
        try {
            let done = false;
            for (let attempt = 1; attempt <= 6 && !done; attempt++) {
                _dirty = false;
                const localSnap = clone(DB);

                let remote;
                try { remote = await fetchRemote(); }
                catch (e) {
                    _dirty = true;
                    if (attempt === 6) throw e;
                    setStatus('retrying', `🟡 Yeniden deneniyor... (${attempt}/5)`);
                    await sleep(attempt * 3000);
                    continue;
                }

                if (remote.data !== null && !isValidRemote(remote.data)) {
                    throw new Error('Sunucudaki veri geçersiz biçimde, kayıt yapılmadı.');
                }

                if (surumEski(remote.data)) {
                    _dirty = true;
                    writePending();
                    surumYenile();
                    return;
                }

                // Yerelde değişiklik yoksa yazmaya gerek yok
                if (same(localSnap, _base)) {
                    if (!same(remote.data, _base)) adoptRemote(remote.data, localSnap);
                    else writePending();
                    done = true;
                    break;
                }

                const merged = (remote.data === null || same(remote.data, _base))
                    ? clone(localSnap)
                    : mergeDB(_base, localSnap, remote.data);

                // Bilerek silinmemiş kayıtları geri koy; bilerek silinen sınavları çöp kutusuna al
                const izinler = SK ? SK.izinler() : null;
                const korunan = SK ? SK.uygula(remote.data, merged, _base, { kim: aktor() }) : null;

                const problem = shrinkProblem(remote.data, merged);
                if (problem) {
                    const label = { exams: 'sınav', staff: 'personel', requests: 'talep' }[problem.key];
                    const msg = `⚠️ DİKKAT: Bu kayıt ${label} sayısını ${problem.before} → ${problem.after} düşürecek.\n\n` +
                        `Bu bir veri kaybı olabilir. Gerçekten bu kadar kaydı silmek istiyor musunuz?`;
                    if (!isAdmin() || !window.confirm(msg)) {
                        console.error('🚨 [Güvenlik] Ani veri düşüşü nedeniyle kayıt durduruldu:', problem);
                        setStatus('error', '🔴 Şüpheli kayıt durduruldu');
                        toast(`⛔ Kayıt durduruldu: ${label} sayısı ${problem.before} → ${problem.after} düşecekti. Sunucudaki veri korunuyor.`, 'error');
                        if (SK) SK.izinleriTemizle(SK.izinler());
                        adoptRemote(remote.data, null, true);
                        return;
                    }
                }

                merged._rev = ((remote.data && remote.data._rev) || 0) + 1;
                merged._lastWrite = new Date().toISOString();
                merged._surum = SURUM;
                merged._surumRev = merged._rev;

                const headers = { 'Content-Type': 'application/json' };
                // İlk denemede if-match dene, 412 çakışmasında birleştirilmiş veriyi koşulsuz yaz
                if (remote.etag && attempt === 1) headers['if-match'] = remote.etag;
                const res = await nativeFetch(API_URL, { method: 'PUT', headers, body: JSON.stringify(merged) });

                if (res.status === 412) {
                    // Biz okuduktan sonra başkası kaydetti: yeniden oku ve birleştir
                    console.log('🛡️ Eşzamanlı kayıt algılandı, yeniden birleştiriliyor...');
                    _dirty = true;
                    continue;
                }
                if (!res.ok) {
                    const body = await res.text().catch(() => '');
                    if (res.status === 401 || res.status === 403) {
                        // Okuma ile yazma arasında başkası kaydettiyse kural _rev'i eski bulur: hata değil, yeniden birleştir
                        const son = attempt < 6 ? await fetchRemote().catch(() => null) : null;
                        if (son && son.data && remote.data && son.data._rev !== remote.data._rev) { _dirty = true; continue; }
                        throw new Error('Firebase kuralı kaydı reddetti (' + res.status + '). ' + body);
                    }
                    _dirty = true;
                    if (attempt === 6) throw new Error('HTTP ' + res.status + ' ' + body);
                    await sleep(attempt * 3000);
                    continue;
                }

                _base = clone(merged);
                const othersChanged = !same(merged, Object.assign(clone(localSnap), { _rev: merged._rev, _lastWrite: merged._lastWrite, _surum: merged._surum, _surumRev: merged._surumRev, silinenSinavlar: merged.silinenSinavlar }));
                if (SK) SK.izinleriTemizle(izinler);
                if (same(DB, localSnap)) {
                    DB = merged;
                } else {
                    // Kayıt sürerken kullanıcı yeni değişiklik yaptı: onları da koru
                    DB = mergeDB(localSnap, DB, merged);
                    _dirty = true;
                }
                cacheLocally();
                writePending(); // Sunucuya ulaşanlar kayıttan düşer; arada yapılan yeni değişiklikler kalır
                if (korunan && korunan.toplam) {
                    console.warn('🧯 Silme koruması kayıtları geri koydu:', korunan);
                    if (korunan.sinav.length || korunan.personel.length) { try { recalculateAllScores(); } catch (e) {} }
                    toast('🧯 Silinmek üzere olan kayıtlar korundu: ' + korunan.sinav.concat(korunan.personel, korunan.kisit.map(k => k + ' kısıt')).slice(0, 4).join(', '), 'success');
                }
                if (othersChanged) {
                    refreshUI();
                    if (!(korunan && korunan.toplam)) toast('🔄 Başka kullanıcıların değişiklikleri sizinkilerle birleştirildi.', 'success');
                }
                if (!_dirty) done = true;
            }
            if (!done && !_dirty) throw new Error('Eşzamanlı kayıt çakışması çözülemedi.');

            if (typeof _clearPendingSync === 'function' && !_dirty) _clearPendingSync();
            window._hasLocalEdits = false;
            window.isFallbackOfflineMode = false;
            setStatus('ok', '✅ Bulutla Eşitlendi');
            console.log(`✅ Firebase kayıt başarılı (rev ${_base && _base._rev}). Sınav: ${(DB.exams || []).length}`);
        } catch (e) {
            _dirty = true;
            if (typeof _markPendingSync === 'function') _markPendingSync();
            setStatus(isAdmin() ? 'error' : 'hidden', isAdmin() ? '🔴 Kayıt başarısız — değişiklik bekliyor' : '');
            console.error('❌ Firebase kayıt başarısız:', e.message);
            if (isAdmin()) toast('⚠️ Firebase\'e kaydedilemedi: ' + e.message, 'error');
        } finally {
            _isSyncing = false;
        }
    }

    // Sunucudaki veriyi ekrana al. discardLocal=false ise yerel normalizasyonlar korunur;
    // oturum hiç yüklenmemişse veya discardLocal=true ise yerel veri tamamen bırakılır.
    function adoptRemote(remoteData, localSnap, discardLocal) {
        if (!isValidRemote(remoteData)) return;
        const local = localSnap || DB;
        const keepLocal = !discardLocal && _serverLoaded && _base;
        let next = keepLocal ? mergeDB(_base, local, remoteData) : clone(remoteData);
        if (!keepLocal) _dirty = false;
        if (!next.lecturers || next.lecturers.length === 0) next.lecturers = DB.lecturers;
        if (!next.courseLecturers || Object.keys(next.courseLecturers).length === 0) next.courseLecturers = DB.courseLecturers;
        if (!next.constraints) next.constraints = {};
        if (!next.requests) next.requests = [];
        if (!next.adminBroadcasts) next.adminBroadcasts = DB.adminBroadcasts || [];
        _base = clone(remoteData);
        _serverLoaded = true;
        DB = next;
        cacheLocally();
        if (keepLocal) writePending(); else clearPending();
        if (typeof saveAutoSnapshot === 'function') saveAutoSnapshot(DB, 'Periyodik Senkronizasyon');
        refreshUI();
    }

    // ---------- Periyodik senkronizasyon (app.js'deki sürümün yerine) ----------
    window.startPeriodicSync = function () {
        let lastFull = 0;
        let _surumBekliyor = false;

        async function tick() {
            // Kayıt engellenmiş oturumda (_serverLoaded=false) yerel değişiklik beklese bile
            // sunucu verisini almaya devam et ki oturum kendini toparlayabilsin.
            const busy = () => _isSyncing || (_dirty && _serverLoaded) || window._hasLocalEdits;
            if (!navigator.onLine || document.hidden || busy()) return;
            try {
                const now = Date.now();
                if (now - lastFull < FULL_SYNC_EVERY_MS && _serverLoaded) {
                    // Hafif kontrol: sadece _rev sayacını oku (birkaç bayt)
                    const res = await nativeFetch(REV_URL + '?t=' + now, { cache: 'no-store' });
                    if (!res.ok) return;
                    const rev = await res.json();
                    const known = (_base && _base._rev !== undefined) ? _base._rev : null;
                    if (rev === known) return;
                }
                lastFull = now;
                const remote = await fetchRemote();
                if (busy()) return;
                if (!isValidRemote(remote.data)) return;
                // Yeni sürüm yayında: yazılan bir form kaybolmasın diye yalnızca durum gösterilir, sekme gizlenince yenilenir
                if (surumEski(remote.data)) {
                    setStatus('error', '🔴 Yeni sürüm var — sayfayı yenileyin');
                    _surumBekliyor = true;
                }
                if (_serverLoaded && same(remote.data, _base)) return;
                // Yalnızca "kim çevrimiçi" kayıtları (aktif_kullanicilar.js) değiştiyse: sessizce güncelle,
                // ekranı yenileme ve "başka kullanıcının değişiklikleri" bildirimi gösterme
                const disindaOturum = (o) => { if (!isPlainObj(o)) return o; const c = Object.assign({}, o); delete c.aktifOturumlar; return c; };
                if (_serverLoaded && same(disindaOturum(remote.data), disindaOturum(_base))) {
                    _base = clone(remote.data);
                    if (window.DB && isPlainObj(DB)) {
                        ['_rev', '_lastWrite', '_surum', '_surumRev'].forEach(k => { if (_base[k] !== undefined) DB[k] = _base[k]; });
                        if (remote.data.aktifOturumlar !== undefined) DB.aktifOturumlar = clone(remote.data.aktifOturumlar);
                        else delete DB.aktifOturumlar;
                    }
                    return;
                }

                const wasLoaded = _serverLoaded;
                adoptRemote(remote.data, null);
                if (wasLoaded) toast('🔄 Başka bir kullanıcının değişiklikleri senkronize edildi.', 'success');
                else toast('✅ Sunucu bağlantısı sağlandı, güncel veri yüklendi.', 'success');
                setStatus('ok', '✅ Bulutla Eşitlendi');
            } catch (e) {
                console.warn('⚠️ Periyodik senkronizasyon hatası (önemsiz):', e.message);
            }
        }

        setInterval(tick, REV_CHECK_EVERY_MS);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && _surumBekliyor && !_dirty && !_isSyncing) { surumYenile(); return; }
            if (!document.hidden) tick();
        });
        console.log('🛡️ Korumalı periyodik senkronizasyon başlatıldı.');
    };

    // Kaydedilmemiş değişiklik varken sayfadan çıkılırsa uyar
    window.addEventListener('beforeunload', (e) => {
        if ((_dirty || _isSyncing) && !_yenileniyor) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    console.log('🛡️ Veri koruma katmanı etkin.');
})();
