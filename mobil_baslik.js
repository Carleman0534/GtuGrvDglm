/* =====================================================================
   📱 MOBİL ÜST PANEL (mobil_baslik.js) — yalnızca 768px ve daha dar ekranlarda
   1. Az kullanılan simgeler (Duyuru, Kısıt Maili, Yükle, Tema, Çıkış) tek bir ⋮ menüsünde.
      Menü öğeleri asıl düğmelere tıklar; asıl düğmeler DOM'da kalır, yalnızca gizlenir.
   2. Başlık yapışkan: aşağı kaydırınca gizlenir, yukarı kaydırınca geri gelir.
   3. "Yönetici & AI Araçları" satırı katlanır; başlığına dokununca açılır.
   4. Sekme şeridi: seçili sekme ortaya kayar, kenarlarda "devamı var" solması.
   Stiller: mobil.css → "9. MOBİL ÜST PANEL" bölümü (body.mb-baslik ile etkinleşir).
   ===================================================================== */
(function () {
    'use strict';

    const MQ = window.matchMedia('(max-width: 768px)');
    const ADMIN_ACIK_KEY = 'mb_admin_araclar_acik';

    // Menüye taşınan düğmeler (sıra menüdeki sıradır)
    const MENU_OGELERI = [
        { id: 'btn-header-admin-broadcast', ikon: '📢', yazi: 'Bildirim Gönder' },
        { id: 'btn-header-bulk-email', ikon: '✉️', yazi: 'Kısıt Maili Gönder' },
        { id: 'btn-header-pwa-install', ikon: '📲', yazi: 'Telefona Uygulama Olarak Yükle' },
        { id: 'btn-theme-toggle', ikon: '🎨', yazi: 'Tema: görünüm ve renk', tema: true },
        { id: 'btn-logout', ikon: '🚪', yazi: 'Oturumu Kapat', tehlike: true, ayrac: true }
    ];

    let header, menuBtn, menu, nav, adminKatla = null;

    const mobilMi = () => MQ.matches;
    const bodyCls = (c) => document.body.classList.contains(c);

    // Asıl düğme şu an kullanıcıya açık mı? (mobilde CSS ile gizlendiği için sınıflara bakılır)
    function dugmeKullanilabilir(el) {
        if (!el || el.classList.contains('hidden')) return false;
        if (el.classList.contains('admin-only') &&
            (!bodyCls('admin-mode') || bodyCls('guest-mode') || bodyCls('lecturer-mode'))) return false;
        return true;
    }

    // ------------------------------------------------------------ 1. ⋮ Menüsü
    function menuKur() {
        const utils = header.querySelector('.header-utilities');
        if (!utils || document.getElementById('btn-header-more')) return;

        MENU_OGELERI.forEach(o => {
            const el = document.getElementById(o.id);
            if (el) el.classList.add('mb-menude');
        });

        menuBtn = document.createElement('button');
        menuBtn.type = 'button';
        menuBtn.id = 'btn-header-more';
        menuBtn.className = 'btn-utility mb-menu-btn';
        menuBtn.title = 'Diğer işlemler';
        menuBtn.setAttribute('aria-haspopup', 'menu');
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.setAttribute('aria-controls', 'mb-header-menu');
        menuBtn.innerHTML = '<span class="mb-menu-ikon" aria-hidden="true">⋮</span>';
        utils.appendChild(menuBtn); // bildirimlerin sağında, en sonda

        menu = document.createElement('div');
        menu.id = 'mb-header-menu';
        menu.className = 'mb-header-menu hidden';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Diğer işlemler');
        document.body.appendChild(menu);

        menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            menuAcikMi() ? menuKapat() : menuAc();
        });
        document.addEventListener('click', (e) => {
            if (!menuAcikMi()) return;
            if (menu.contains(e.target) || menuBtn.contains(e.target)) return;
            menuKapat();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && menuAcikMi()) { menuKapat(); menuBtn.focus(); }
        });
        window.addEventListener('resize', () => { if (menuAcikMi()) menuKonumla(); });
    }

    const menuAcikMi = () => menu && !menu.classList.contains('hidden');

    function menuDoldur() {
        menu.innerHTML = '';
        MENU_OGELERI.forEach(o => {
            const asil = document.getElementById(o.id);
            if (!dugmeKullanilabilir(asil)) return;
            if (o.ayrac && menu.childElementCount) {
                const sep = document.createElement('div');
                sep.className = 'mb-menu-ayrac';
                sep.setAttribute('role', 'separator');
                menu.appendChild(sep);
            }
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'mb-menu-oge' + (o.tehlike ? ' mb-tehlike' : '');
            b.setAttribute('role', 'menuitem');
            // Tema paneli kendi "dışarı tıklama" kontrolünde bu özniteliği tanır; yoksa açılır açılmaz kapanır
            if (o.tema) b.setAttribute('data-tema-ac', '');
            b.innerHTML = `<span class="mb-menu-oge-ikon" aria-hidden="true">${o.ikon}</span><span>${o.yazi}</span>`;
            b.addEventListener('click', () => {
                menuKapat();
                asil.click();
            });
            menu.appendChild(b);
        });
    }

    function menuKonumla() {
        const r = menuBtn.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 6) + 'px';
        menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    }

    function menuAc() {
        menuDoldur();
        if (!menu.childElementCount) return;
        baslikGoster();
        menu.classList.remove('hidden');
        menuKonumla();
        menuBtn.setAttribute('aria-expanded', 'true');
        const ilk = menu.querySelector('.mb-menu-oge');
        if (ilk) ilk.focus({ preventScroll: true });
    }

    function menuKapat() {
        if (!menu) return;
        menu.classList.add('hidden');
        menuBtn.setAttribute('aria-expanded', 'false');
    }

    // ------------------------------------------------------------ 2. Kaydırınca gizlen
    let sonY = 0, bekliyor = false;

    function baslikGoster() { header && header.classList.remove('mb-gizli'); }

    function baslikAcikKalmali() {
        if (menuAcikMi()) return true;
        const notif = document.getElementById('notif-panel');
        if (notif && !notif.classList.contains('hidden')) return true;
        const ae = document.activeElement;
        return !!(ae && header.contains(ae) && ae.matches('input, select, textarea'));
    }

    function kaydirmaIsle() {
        bekliyor = false;
        const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
        const fark = y - sonY;
        if (!bodyCls('mb-baslik')) { sonY = y; return; }
        if (y < header.offsetHeight + 20) {
            baslikGoster();
        } else if (fark > 8 && !baslikAcikKalmali()) {
            header.classList.add('mb-gizli');
            menuKapat();
            // Açık yönetici satırı geri gelen başlığı çok uzatır (ekranın yarısı): katla
            if (adminKatla) adminKatla();
        } else if (fark < -8) {
            baslikGoster();
        }
        if (Math.abs(fark) > 8) sonY = y;
    }

    function kaydirmaKur() {
        sonY = window.scrollY || 0;
        window.addEventListener('scroll', () => {
            if (!bekliyor) { bekliyor = true; requestAnimationFrame(kaydirmaIsle); }
        }, { passive: true });
        // Klavyeyle başlığa gelinirse görünür olsun
        header.addEventListener('focusin', baslikGoster);
    }

    // ------------------------------------------------------------ 3. Yönetici satırı
    function adminSatiriKur() {
        const satir = header.querySelector('.header-admin-tools-row');
        const rozet = satir && satir.querySelector('.admin-tools-badge');
        const grup = satir && satir.querySelector('.admin-tools-group');
        if (!rozet || !grup || rozet.dataset.mbKatlanir) return;
        rozet.dataset.mbKatlanir = '1';

        if (!grup.id) grup.id = 'admin-tools-group';
        rozet.setAttribute('role', 'button');
        rozet.setAttribute('tabindex', '0');
        rozet.setAttribute('aria-controls', grup.id);
        const ok = document.createElement('span');
        ok.className = 'mb-admin-ok';
        ok.setAttribute('aria-hidden', 'true');
        ok.textContent = '▾';
        rozet.appendChild(ok);

        const uygula = (acik) => {
            satir.classList.toggle('mb-acik', acik);
            rozet.setAttribute('aria-expanded', String(acik));
            try { localStorage.setItem(ADMIN_ACIK_KEY, acik ? '1' : '0'); } catch (e) { /* gizli mod */ }
        };
        let baslangic = false;
        try { baslangic = localStorage.getItem(ADMIN_ACIK_KEY) === '1'; } catch (e) { /* gizli mod */ }
        uygula(baslangic);
        adminKatla = () => { if (satir.classList.contains('mb-acik')) uygula(false); };

        const degistir = () => { if (mobilMi()) uygula(!satir.classList.contains('mb-acik')); };
        rozet.addEventListener('click', degistir);
        rozet.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); degistir(); }
        });
        // Bir araç seçilince satır yine katlansın (açılan pencereye yer kalsın)
        grup.addEventListener('click', (e) => {
            if (mobilMi() && e.target.closest('button')) uygula(false);
        });
    }

    // ------------------------------------------------------------ 4. Sekme şeridi
    function seritKenarlari() {
        if (!nav) return;
        const max = nav.scrollWidth - nav.clientWidth;
        nav.classList.toggle('mb-sol', nav.scrollLeft > 4);
        nav.classList.toggle('mb-sag', nav.scrollLeft < max - 4);
    }

    function aktifiOrtala(yumusak) {
        if (!nav || !mobilMi()) return;
        const aktif = nav.querySelector('button.active');
        if (!aktif || aktif.offsetParent === null) return;
        const nr = nav.getBoundingClientRect();
        const ar = aktif.getBoundingClientRect();
        const hedef = nav.scrollLeft + (ar.left - nr.left) - (nr.width - ar.width) / 2;
        nav.scrollTo({ left: Math.max(0, hedef), behavior: yumusak ? 'smooth' : 'auto' });
    }

    function seritKur() {
        nav = header.querySelector('.main-nav-tabs');
        if (!nav) return;
        nav.addEventListener('scroll', seritKenarlari, { passive: true });
        // Sekme kod içinden de (alt menü, bildirim vb.) değişebilir: "active" sınıfını izle
        new MutationObserver((kayitlar) => {
            if (kayitlar.some(k => k.target.classList && k.target.classList.contains('active'))) {
                requestAnimationFrame(() => aktifiOrtala(true));
            }
        }).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
        window.addEventListener('resize', seritKenarlari);
    }

    // ------------------------------------------------------------ Kurulum
    function modUygula() {
        const m = mobilMi();
        document.body.classList.toggle('mb-baslik', m);
        if (!m) { menuKapat(); baslikGoster(); }
        requestAnimationFrame(() => { seritKenarlari(); aktifiOrtala(false); });
    }

    function kur() {
        header = document.querySelector('header.app-header');
        if (!header) return;
        menuKur();
        kaydirmaKur();
        adminSatiriKur();
        seritKur();
        modUygula();
        if (MQ.addEventListener) MQ.addEventListener('change', modUygula);
        else if (MQ.addListener) MQ.addListener(modUygula);

        // Uygulama girişten sonra görünür olunca (display:none → block) şeridi yeniden ölç
        const wrap = document.getElementById('app-wrapper');
        if (wrap) {
            new MutationObserver(() => {
                if (wrap.style.display !== 'none') requestAnimationFrame(() => { seritKenarlari(); aktifiOrtala(false); });
            }).observe(wrap, { attributes: true, attributeFilter: ['style', 'class'] });
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', kur);
    else kur();
})();
