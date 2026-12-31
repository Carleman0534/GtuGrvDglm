/**
 * 🧭 ARAYÜZ DÜZENİ (arayuz_duzen.js)
 * Mevcut sayfayı bozmadan sadeleştiren küçük düzenlemeler (app.js'i büyütmemek için ayrı dosya):
 *   - Sınav Programı: sıralama seçimi (sınıfa / tarihe göre), "Sadece Benim Gözetmenliklerim" hatırlanır
 *     (giriş yapmış gözetmen için varsayılan açık), "Dışa Aktar" menüsü dışarı tıklanınca kapanır
 *   - Masaüstünde yönetici sekmeleri: sık kullanılmayanlar "Daha fazla ▾" altında
 *   - Yönetici & AI araçları: Kısıtlar / Planlama / Bildirim & Rapor / Sistem gruplarına ayrılır, açılır-kapanır
 *   - Panel: çakışma varsa kart vurgulanır ve tıklanınca Sınavlar'a gider
 *   - Başlıktaki simge düğmelerine ekran okuyucu etiketi (aria-label)
 *   - Personel tablosu başlıkları (isim, puan, görev, esneklik) tıklanınca sıralanır; satır ⋮ menüsü
 *   - Uzun sayfalarda "↑" başa dön düğmesi
 * Seçimler bu tarayıcıda hatırlanır (localStorage; erişilemezse yalnızca bu oturum).
 */
(function () {
    'use strict';
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const oku = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    const yaz = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* yalnızca bu oturum */ } };
    const yonetici = () => { try { return sessionStorage.getItem('isAdmin') === 'true'; } catch (e) { return false; } };
    const masaustu = () => window.matchMedia ? window.matchMedia('(min-width: 769px)').matches : window.innerWidth > 768;
    const yeniden = () => { if (typeof window.renderSchedule === 'function') window.renderSchedule(); };

    // ------------------------------------------------------------------ Sınav Programı
    window.getScheduleSort = function () { return oku('programSiralama') === 'tarih' ? 'tarih' : 'sinif'; };
    window.setScheduleSort = function (v) { yaz('programSiralama', v === 'tarih' ? 'tarih' : 'sinif'); yeniden(); };
    window.setPersonalScheduleToggle = function (acik) { yaz('programSadeceBenim', acik ? '1' : '0'); yeniden(); };

    function programSecimleriniUygula() {
        const sel = document.getElementById('schedule-sort');
        if (sel) sel.value = window.getScheduleSort();
        const t = document.getElementById('toggle-personal-schedule');
        if (t) {
            const kayitli = oku('programSadeceBenim');
            // Varsayılan: profilini seçmiş gözetmen için açık; yönetici için kapalı
            t.checked = kayitli === null ? (!!oku('myStaffId') && !yonetici()) : kayitli === '1';
        }
    }

    // "Dışa Aktar" menüsü: bir seçenek seçilince ya da dışarı tıklanınca kapanır
    document.addEventListener('click', (e) => {
        document.querySelectorAll('details.disa-aktar-menu[open]').forEach(d => {
            if (!d.contains(e.target) || e.target.closest('.disa-aktar-liste button')) d.removeAttribute('open');
        });
        document.querySelectorAll('.nav-daha.acik').forEach(d => {
            if (!d.contains(e.target) || e.target.closest('.nav-daha-menu button')) d.classList.remove('acik');
        });
    });

    // ------------------------------------------------------------------ Sekmeler: "Daha fazla ▾" (masaüstü, yönetici)
    const DAHA_FAZLA = ['btn-classroom-planner', 'btn-term-prep', 'btn-rehber', 'btn-announcements', 'btn-feedback'];
    function sekmeleriDuzenle() {
        const nav = document.querySelector('.main-nav-tabs');
        if (!nav) return;
        let kutu = nav.querySelector('.nav-daha');
        const uygula = masaustu() && yonetici();
        if (!uygula) {
            // Telefonda ya da yönetici değilse sekmeler eski yerine döner
            if (kutu) {
                const once = document.getElementById('btn-lecturer-portal');
                kutu.querySelectorAll('.nav-daha-menu > button').forEach(b => nav.insertBefore(b, once && once.parentElement === nav ? once : null));
                kutu.remove();
            }
            return;
        }
        if (!kutu) {
            kutu = document.createElement('div');
            kutu.className = 'nav-daha';
            kutu.innerHTML = '<button type="button" class="nav-daha-btn" aria-haspopup="true" aria-expanded="false" title="Diğer sekmeler">Daha fazla ▾ <span class="nav-daha-nokta hidden"></span></button><div class="nav-daha-menu" role="menu"></div>';
            nav.appendChild(kutu);
            kutu.querySelector('.nav-daha-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                const acik = kutu.classList.toggle('acik');
                e.currentTarget.setAttribute('aria-expanded', acik ? 'true' : 'false');
            });
        }
        const menu = kutu.querySelector('.nav-daha-menu');
        DAHA_FAZLA.forEach(id => { const b = document.getElementById(id); if (b && b.parentElement !== menu) menu.appendChild(b); });
        sekmeDurumunuGuncelle();
    }
    function sekmeDurumunuGuncelle() {
        const kutu = document.querySelector('.nav-daha');
        if (!kutu) return;
        const menudeki = [...kutu.querySelectorAll('.nav-daha-menu > button')];
        const aktif = menudeki.find(b => b.classList.contains('active'));
        const btn = kutu.querySelector('.nav-daha-btn');
        btn.classList.toggle('active', !!aktif);
        const yeniYazi = aktif ? `${aktif.textContent.replace(/\s*\d+\s*$/, '').trim()} ▾ ` : 'Daha fazla ▾ ';
        // Yalnızca değiştiğinde yaz: gözlemci kendi değişikliğini yeniden tetiklemesin
        if (btn.firstChild && btn.firstChild.textContent !== yeniYazi) btn.firstChild.textContent = yeniYazi;
        // Menüdeki sekmelerde okunmamış rozet varsa noktayla belirt
        const rozet = menudeki.some(b => [...b.querySelectorAll('.badge-count')].some(r => !r.classList.contains('hidden') && r.textContent.trim() !== '0'));
        kutu.querySelector('.nav-daha-nokta').classList.toggle('hidden', !rozet);
    }

    // ------------------------------------------------------------------ Yönetici & AI araçları: gruplar
    const GRUPLAR = [
        { ad: 'Kısıtlar', sinif: 'grup-kisit', ids: ['btn-nav-constraints', 'btn-nav-bulk-constraint-email', 'btn-nav-kisit-takvimi', 'btn-nav-kisit-yogunluk', 'btn-nav-kisit-kotalari', 'btn-nav-resmi-tatiller'] },
        { ad: 'Planlama', sinif: 'grup-plan', ids: ['btn-nav-fairness-sim', 'btn-nav-batch-balance', 'btn-nav-classroom-planner', 'btn-nav-final-forecast'] },
        { ad: 'Bildirim & Rapor', sinif: 'grup-bildirim', ids: ['btn-nav-profil-duyuru', 'btn-nav-reminder-tomorrow', 'btn-nav-dekanlik-report'] },
        { ad: 'Sistem', sinif: 'grup-sistem', ids: ['btn-aktif-kullanicilar', 'btn-audit', 'btn-header-vault', 'btn-data-health'] }
    ];
    function araclariGrupla() {
        const satir = document.querySelector('.header-admin-tools-row');
        const grup = satir && satir.querySelector('.admin-tools-group');
        if (!grup || grup.dataset.gruplandi === '1') return;
        grup.dataset.gruplandi = '1';
        const tumu = [...grup.querySelectorAll('.admin-tool-pill, button')].filter(b => b.parentElement === grup || b.closest('.admin-tools-group') === grup);
        const kullanilan = new Set();
        GRUPLAR.forEach(g => {
            const butonlar = g.ids.map(id => document.getElementById(id)).filter(b => b && grup.contains(b));
            if (!butonlar.length) return;
            const kap = document.createElement('div');
            kap.className = `arac-grubu ${g.sinif}`;
            kap.innerHTML = `<span class="arac-grubu-baslik">${g.ad}</span>`;
            butonlar.forEach(b => { kap.appendChild(b); kullanilan.add(b); });
            grup.appendChild(kap);
        });
        const kalan = tumu.filter(b => !kullanilan.has(b) && grup.contains(b) && !b.closest('.arac-grubu'));
        if (kalan.length) {
            const kap = document.createElement('div');
            kap.className = 'arac-grubu grup-diger';
            kap.innerHTML = '<span class="arac-grubu-baslik">Diğer</span>';
            kalan.forEach(b => kap.appendChild(b));
            grup.appendChild(kap);
        }
        // Masaüstünde açılır-kapanır (telefonda mobil_baslik.js zaten yönetiyor); varsayılan kapalı
        const rozet = satir.querySelector('.admin-tools-badge');
        if (rozet) {
            rozet.setAttribute('role', 'button');
            rozet.setAttribute('tabindex', '0');
            rozet.title = 'Araçları göster / gizle';
            const degistir = () => {
                if (!masaustu()) return;
                const acik = !satir.classList.contains('araclar-acik');
                satir.classList.toggle('araclar-acik', acik);
                yaz('yoneticiAraclariAcik', acik ? '1' : '0');
            };
            rozet.addEventListener('click', degistir);
            rozet.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); degistir(); } });
        }
        satir.classList.add('araclar-gruplu');
        satir.classList.toggle('araclar-acik', oku('yoneticiAraclariAcik') === '1');
    }

    // ------------------------------------------------------------------ Panel: çakışma kartı
    function cakismaKartiniVurgula() {
        const p = document.getElementById('stat-conflicts');
        const kart = p && p.closest('.stat-card');
        if (!kart) return;
        const sayi = parseInt(p.textContent, 10) || 0;
        kart.classList.toggle('stat-uyari', sayi > 0);
        kart.title = sayi > 0 ? 'Çakışan sınavları görmek için tıklayın' : '';
        if (!kart.dataset.tiklanir) {
            kart.dataset.tiklanir = '1';
            kart.addEventListener('click', () => {
                if (!kart.classList.contains('stat-uyari')) return;
                const b = document.getElementById('btn-exams');
                if (b) b.click();
            });
        }
    }

    // ------------------------------------------------------------------ Simge düğmelerine etiket
    function simgeEtiketleri() {
        ['btn-header-pwa-install', 'btn-theme-toggle', 'btn-logout', 'btn-notifications', 'btn-header-admin-broadcast', 'btn-header-bulk-email'].forEach(id => {
            const b = document.getElementById(id);
            if (b && b.title && !b.getAttribute('aria-label')) b.setAttribute('aria-label', b.title);
        });
    }

    // ------------------------------------------------------------------ Bağlantılar
    // ------------------------------------------------------------------ Personel tablosu: başlığa tıklayınca sıralama
    // Sütun sırası: 0 İsim, 2 Toplam Puan, 3 Görev Sayısı, 4 Esneklik
    const PERSONEL_ALANLARI = { 0: 'isim', 2: 'puan', 3: 'gorev', 4: 'esneklik' };
    function personelSiralamaDurumu() {
        const v = (oku('personelSiralama') || '').split(':');
        return { alan: v[0] || '', yon: v[1] === 'artan' ? 'artan' : 'azalan' };
    }
    window.personelSirala = function (liste) {
        const { alan, yon } = personelSiralamaDurumu();
        if (!alan || !Array.isArray(liste)) return liste;
        const deger = (s) => alan === 'isim' ? String(s.name || '')
            : alan === 'puan' ? Number(s.totalScore) || 0
                : alan === 'gorev' ? donemKaydi(s).gorev
                    : (typeof window.calculateAvailabilityScore === 'function' ? Number(window.calculateAvailabilityScore(s.id)) || 0 : 0);
        const k = yon === 'artan' ? 1 : -1;
        liste.sort((a, b) => {
            const x = deger(a), y = deger(b);
            return (typeof x === 'string' ? x.localeCompare(y, 'tr') : x - y) * k;
        });
        return liste;
    };
    window.setPersonelSiralama = function (alan) {
        const d = personelSiralamaDurumu();
        // Aynı sütuna tekrar tıklama yönü değiştirir; isim varsayılan A→Z, sayılar büyükten küçüğe
        const yon = d.alan === alan ? (d.yon === 'artan' ? 'azalan' : 'artan') : (alan === 'isim' ? 'artan' : 'azalan');
        yaz('personelSiralama', `${alan}:${yon}`);
        personelBasliklari();
        if (typeof window.renderStaff === 'function') window.renderStaff();
    };
    function personelBasliklari() {
        const ths = document.querySelectorAll('#table-staff thead th');
        if (!ths.length) return;
        const { alan, yon } = personelSiralamaDurumu();
        Object.keys(PERSONEL_ALANLARI).forEach(i => {
            const th = ths[i];
            if (!th) return;
            const a = PERSONEL_ALANLARI[i];
            if (!th.dataset.siralama) {
                th.dataset.siralama = a;
                th.dataset.ad = th.textContent.trim();
                th.classList.add('siralanabilir');
                th.tabIndex = 0;
                th.title = 'Sıralamak için tıklayın';
                th.addEventListener('click', () => window.setPersonelSiralama(a));
                th.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.setPersonelSiralama(a); } });
            }
            const ok = alan === a ? (yon === 'artan' ? ' ▲' : ' ▼') : '';
            const metin = th.dataset.ad + ok;
            if (th.textContent !== metin) th.textContent = metin;
            th.setAttribute('aria-sort', alan === a ? (yon === 'artan' ? 'ascending' : 'descending') : 'none');
        });
    }

    // Satır menüsü (⋮) ve dışa aktar menüsü: dışarı tıklanınca kapanır
    document.addEventListener('click', (e) => {
        document.querySelectorAll('details.satir-menu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
    });

    // ------------------------------------------------------------------ Uzun sayfalar: "Başa dön"
    function basaDonDugmesi() {
        if (document.getElementById('btn-basa-don')) return;
        const b = document.createElement('button');
        b.id = 'btn-basa-don';
        b.type = 'button';
        b.className = 'basa-don hidden';
        b.title = 'Sayfanın başına dön';
        b.setAttribute('aria-label', 'Sayfanın başına dön');
        b.textContent = '↑';
        b.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
        document.body.appendChild(b);
        let bekliyor = false;
        window.addEventListener('scroll', () => {
            if (bekliyor) return;
            bekliyor = true;
            setTimeout(() => { bekliyor = false; b.classList.toggle('hidden', window.scrollY < 900); }, 150);
        }, { passive: true });
    }

    function hepsi() {
        try { programSecimleriniUygula(); } catch (e) { /* isteğe bağlı */ }
        try { sekmeleriDuzenle(); } catch (e) { /* isteğe bağlı */ }
        try { araclariGrupla(); } catch (e) { /* isteğe bağlı */ }
        try { cakismaKartiniVurgula(); } catch (e) { /* isteğe bağlı */ }
        try { simgeEtiketleri(); } catch (e) { /* isteğe bağlı */ }
        try { personelBasliklari(); } catch (e) { /* isteğe bağlı */ }
        try { basaDonDugmesi(); } catch (e) { /* isteğe bağlı */ }
    }
    function sar(ad, sonra) {
        const orj = window[ad];
        if (typeof orj !== 'function' || orj.__arayuz) return;
        const w = function () { try { return orj.apply(this, arguments); } finally { try { sonra(); } catch (e) { /* yok say */ } } };
        w.__arayuz = true;
        Object.keys(orj).forEach(k => { w[k] = orj[k]; });
        window[ad] = w;
    }
    function baslat() {
        hepsi();
        yeniden();
        sar('renderDashboard', cakismaKartiniVurgula);
        // Sekme değişince "Daha fazla" düğmesinin etiketi / rozet noktası güncellenir
        const nav = document.querySelector('.main-nav-tabs');
        if (nav && window.MutationObserver) {
            new MutationObserver(() => { try { sekmeDurumunuGuncelle(); } catch (e) { /* yok say */ } })
                .observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true, characterData: true });
        }
        // Giriş sonrası yönetici sınıfı gelince ve ekran boyutu değişince sekmeler yeniden düzenlenir
        const kip = () => ['admin-mode', 'guest-mode', 'lecturer-mode'].filter(k => document.body.classList.contains(k)).join(',');
        let sonKip = kip();
        if (window.MutationObserver) new MutationObserver(() => {
            const k = kip();
            if (k === sonKip) return;          // yalnızca giriş türü değişince
            sonKip = k;
            try { sekmeleriDuzenle(); programSecimleriniUygula(); yeniden(); } catch (e) { /* yok say */ }
        })
            .observe(document.body, { attributes: true, attributeFilter: ['class'] });
        window.addEventListener('resize', () => { try { sekmeleriDuzenle(); } catch (e) { /* yok say */ } });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(baslat, 0));
    else setTimeout(baslat, 0);

    window.ArayuzDuzen = { hepsi, sekmeleriDuzenle, araclariGrupla, cakismaKartiniVurgula, programSecimleriniUygula };
})();
