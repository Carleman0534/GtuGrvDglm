/**
 * 📖 YÖNETİCİ REHBERİ: "Nasıl Kullanılır?" (yalnızca yönetici)
 * Adımlardaki "tırnaklı" adlar ekrandaki düğme ve sekme adlarıdır; bir düğmenin adı değişirse burası da
 * güncellenmelidir (tests/rehber.test.js, `dugme` listesindeki id'lerin sayfada bulunduğunu denetler).
 */
(function () {
    'use strict';
    if (typeof window === 'undefined') return;

    // ac: konunun ekranını açan düğme · planla: Derslik Planlama sekmesi
    const KONULAR = [
        { id: 'sinav-ekle', grup: 'Sınav ekleme', baslik: 'Tek bir sınav eklemek', ac: 'btn-exams', adim: [
            '"Sınavlar" sayfasında "+ Yeni Sınav" düğmesine basın.',
            'Ders adını yazın ya da "Katalogdan Seç" ile listeden alın. Tarih, saat, süre, öğrenci sayısı ve dersliği doldurun.',
            'Gözetmeni seçin ve "Ekle" düğmesine basın.' ],
          not: 'Öğrenci sayısını boş bırakmayın: derslik önerisi ve kapasite uyarısı bu sayıya göre çalışır.' },
        { id: 'sinav-toplu', grup: 'Sınav ekleme', baslik: 'Vize veya final programını topluca eklemek', ac: 'btn-exams', ara: 'sihirbaz excel pdf belge içe aktar', adim: [
            '"Sınavlar" sayfasında "İçe Aktar" menüsünü açın.',
            'Elinizde Excel varsa "Excel’den Aktar", PDF ya da yazı varsa "PDF / Belgeden Çek" seçin. Kaydetmeden önce listeyi kontrol edin.',
            'Dosya yoksa "Vize / Final Sihirbazı" ile dersleri katalogdan işaretleyin; tarih, saat ve gözetmen sayısını girin.',
            'Sihirbazda "Yalnızca Ekle" sınavları gözetmensiz ekler, "Ekle ve Gözetmenleri Ata" atamayı da yapar.' ] },
        { id: 'sinav-degistir', grup: 'Sınav ekleme', baslik: 'Sınavı değiştirmek, silmek veya geri getirmek', ac: 'btn-exams', ara: 'çöp kutusu silinen geri yükle', adim: [
            '"Sınavlar" listesinde sınavın satırındaki kalem düğmesi düzenler, çöp kutusu düğmesi siler (onay ister).',
            'Yanlışlıkla silinen sınav 30 gün saklanır: yönetici araçlarından "Silinen Sınavlar" penceresini açıp geri yükleyin.' ] },

        { id: 'atama', grup: 'Gözetmen atama', baslik: 'Gözetmenleri otomatik atamak', ac: 'btn-exams', adim: [
            '"Sınavlar" sayfasında "Tümünü Ata" düğmesine basın ve onaylayın.',
            'Yalnızca gözetmeni olmayan sınavlara bakılır; her birine bir gözetmen atanır. Var olan atamalar değişmez.',
            'İkinci gözetmen gereken sınavı kalem düğmesiyle açıp gözetmen ekleyin.' ],
          not: 'Atamadan önce kısıtların güncel olduğundan emin olun; sistem kısıtlı kişiyi o saate atamaz.' },
        { id: 'atama-kontrol', grup: 'Gözetmen atama', baslik: 'Dağılımın adil olup olmadığına bakmak', ac: 'btn-nav-fairness-sim', ara: 'puan simülatör denge', adim: [
            '"Panel" sayfasındaki puan tablosu dönem dönem puanları gösterir.',
            'Yönetici araçlarından "Adalet & Simülatör" fark büyükse hangi değişikliğin dengeleyeceğini gösterir. Uygulamadan önce öneriyi inceleyin.',
            '"Paket Dengesi" yalnızca henüz yapılmamış taslak sınavları dengeler.' ] },
        { id: 'kisit', grup: 'Gözetmen atama', baslik: 'Gözetmenlerden kısıtlarını istemek', ac: 'btn-nav-bulk-constraint-email', ara: 'müsaitlik mail', adim: [
            'Yönetici araçlarından "Kısıt Kontrol Maili" ile herkese güncelleme isteği gönderin.',
            '"Kısıt Takvimi" kimin ne zaman dolu olduğunu, "Kısıt Yoğunluğu" hangi saatlerde kimsenin kalmadığını gösterir.',
            'Sınırları "Kısıt Kotaları" penceresinden değiştirebilirsiniz.' ] },
        { id: 'duyuru', grup: 'Gözetmen atama', baslik: 'Herkese duyuru yapmak', ac: 'btn-nav-profil-duyuru', ara: 'okudum anladım bildirim haber', adim: [
            'Yönetici araçlarından "Duyuru Yap" penceresini açın, başlık ve metni yazıp "Yayımla" düğmesine basın.',
            'Duyuru herkesin profil sayfasının en üstünde görünür; "okudum, anladım" diyen kişide kapanır.',
            'Aynı pencerede kimlerin okuduğunu görebilir, duyuruyu kaldırabilirsiniz.' ] },

        { id: 'derslik-bul', grup: 'Derslik planlama', baslik: 'Belli bir gün ve saatte boş derslik bulmak', planla: 'bul', adim: [
            '"Derslik Planlama" sayfasında "Boş Derslik Bul" sekmesi açılır.',
            'Tarih, başlangıç saati ve süreyi girin. Öğrenci sayısı yazarsanız küçük derslikler ayrılır.',
            'Liste boş derslikleri gösterir; altındaki "Dolu" bölümünde hangi dersliği neyin doldurduğu yazar.' ],
          not: 'Ders programı yüklenmemişse sistem yalnızca sınavları bilir. Boş görünen derslikte ders olabilir.' },
        { id: 'derslik-oto', grup: 'Derslik planlama', baslik: 'Sınavlara otomatik derslik yerleştirmek', planla: 'ai-solver', ara: 'havuz ortak belirtilmedi toplu', adim: [
            '"Derslik Yerleştir" sekmesinde "Otomatik" seçili olsun. Dersliği belli olmayan sınavlar listelenir.',
            'Yerleşecek sınavları işaretleyin; öğrenci sayısı yoksa yanındaki kutuya yazın.',
            '"Derslik öner" düğmesine basın. Her sınav için önerilen derslik ve nedeni görünür.',
            'Beğenmediğiniz önerinin işaretini kaldırın ya da "Elle seç" deyin. Sonra "İşaretli derslikleri yaz" ile onaylayın.' ],
          not: 'Sınavın tarihi ve saati değişmez. İyi öneri için önce derslik kapasitelerini girin. Yayındaki sınavda görevli gözetmenlere değişiklik bildirimi gider.' },
        { id: 'derslik-elle', grup: 'Derslik planlama', baslik: 'Bir sınavın dersliğini elle seçmek', planla: 'ai-solver', ara: 'manuel değiştirmek', adim: [
            '"Derslik Yerleştir" sekmesinde "Elle" düğmesine basın.',
            'Dersliği zaten belli olan sınavı değiştirecekseniz "Göster" listesinden bütün gelecek sınavları seçin.',
            '"Derslik seç" düğmesine basın, o saatte boş dersliklerden bir veya birkaçını işaretleyin.',
            '"Sınava yaz" düğmesine basıp onaylayın.' ] },
        { id: 'derslik-takvim', grup: 'Derslik planlama', baslik: 'Takvim üzerinden sınav ya da ders eklemek', planla: 'weekly', ara: 'hafta katalog tıkla', adim: [
            '"Doluluk" sekmesinde "Hafta" görünümünü açın. Listeden bütün derslikleri, bir binayı ya da tek dersliği seçip boş bir saate tıklayın.',
            '"Sınav" ya da "Ders / seminer / diğer" seçin. Dersi yazın veya "Ders kataloğu" düğmesiyle listeden alın.',
            'Başlangıç ve bitiş saatini isterseniz elle yazın (12:15, 1215 ya da 9 yazılabilir).',
            'O saatte müsait derslikler altta listelenir. Tıkladığınız derslik işaretli gelir; başka derslik de ekleyebilirsiniz.',
            'Sınavda derslik seçince müsait gözetmenler de çıkar. İsterseniz buradan seçin, sonra "Kaydet" düğmesine basın.' ],
          not: 'Seçilen gözetmenlere kaydedince bildirim gider. Bütün derslikleri bir arada görmek için "Gün" görünümünde yeşil boşluğa tıklayın.' },
        { id: 'derslik-takvim-duzenle', grup: 'Derslik planlama', baslik: 'Takvimdeki bir sınavı ya da dersi değiştirmek', planla: 'weekly', ara: 'silmek taşımak blok gözetmen', adim: [
            '"Doluluk" sekmesinde "Gün" ya da "Hafta" görünümünde sınavın veya dersin üzerine tıklayın.',
            'Tarihi, saati, dersliği ya da sınavın gözetmenlerini değiştirip "Kaydet" düğmesine basın.',
            'Silmek için aynı pencerede "Sil" düğmesini kullanın.' ],
          not: 'Haftalık derste değişiklik bütün haftalara uygulanır.' },
        { id: 'derslik-form', grup: 'Derslik planlama', baslik: 'Sınav eklerken müsait derslikleri görmek', ac: 'btn-exams', ara: 'yeni sınav düzenle', adim: [
            'Yeni sınav ya da düzenleme penceresinde tarih, saat ve süreyi yazın.',
            'Yer kutusunun altındaki "Müsait derslikler" düğmesine basıp işaretleyin.',
            'Önerilmeyen bir dersliği altındaki seçim kutusundan ekleyin. Orada da yoksa adını yer kutusuna elle yazın.' ] },
        { id: 'derslik-kapasite', grup: 'Derslik planlama', baslik: 'Derslik listesini ve kapasiteleri düzenlemek', planla: 'rooms', ara: 'temizlik birleştir takma ad', adim: [
            '"Derslikler ve Kapasite" sekmesini açın.',
            '"Liste temizliği" önerilerini okuyun, emin olmadıklarınızın işaretini kaldırın ve "İşaretlileri uygula" deyin.',
            'Tabloda her dersliğin sınav düzenindeki kişi sayısını yazın, sonra "Kaydet" düğmesine basın.',
            'Sınav yapılmayan yerleri silmeyin, "Aktif" işaretini kaldırın.' ] },
        { id: 'ders-programi', grup: 'Derslik planlama', baslik: 'Haftalık ders programını yüklemek', planla: 'blocks', ara: 'pdf bölüm dönem', adim: [
            '"Ders Programı" sekmesinde bölümün ders programı PDF dosyasını seçin. Birden fazla dosya seçilebilir.',
            'Önizlemede dersliklerin doğru eşleştiğini kontrol edin.',
            'Derslerin başlama ve bitiş tarihini girip kaydedin. Dersler yalnızca bu tarihler arasında dersliği doldurur.',
            '"Doluluk" sekmesinde "Hafta" görünümüyle sonucu kontrol edin.' ],
          not: 'Taranmış (resim) PDF okunamaz. Sonraki dönem aynı program için "önceki dönemden kopyalama" bölümünü kullanabilirsiniz.' },

        { id: 'donem', grup: 'Dönem hazırlığı', baslik: 'Yeni döneme başlarken yapılacaklar', ac: 'btn-term-prep', ara: 'bahar güz takvim', adim: [
            '"Dönem Hazırlık" sayfasını açın. Sistem eksikleri kendisi listeler.',
            'Önce "Şimdi yedek indir" ile yedek alın.',
            '"Dönem Tarihleri" bölümünde akademik takvimden doldurup kaydedin.',
            'Kırmızı ve sarı maddeleri yanlarındaki düğmelerle tamamlayın, sonra "Yeniden denetle" deyin.' ],
          not: 'Puanlar sıfırlanmaz: her dönem en düşük puanlı kişi 0 görünür, aradaki farklar yeni döneme taşınır.' },
        { id: 'donem-arsiv', grup: 'Dönem hazırlığı', baslik: 'Biten dönemin sınavlarını arşivlemek', ac: 'btn-nav-sinav-arsivi', adim: [
            'Yönetici araçlarından "Geçmişi Arşivle" penceresini açın ve tarihi seçin.',
            '"Dosyaları indir" ile iki dosyayı bilgisayarınıza alın ve indiklerini kontrol edin.',
            '"Sistemden kaldır" düğmesine basın. Puan tablosu değişmez.' ] },

        { id: 'hatirlatma', grup: 'Raporlar ve bildirimler', baslik: 'Görevlilere hatırlatma göndermek', ac: 'btn-nav-reminder-tomorrow', ara: 'mail e-posta yarın', adim: [
            'Yönetici araçlarından "Sınav Hatırlatıcı (24s)" penceresini açın; yarının görevleri gelir.',
            'Tarihi gerekirse değiştirin, listeyi kontrol edip e-posta taslağını açın.' ] },
        { id: 'rapor', grup: 'Raporlar ve bildirimler', baslik: 'Program ve dekanlık raporu almak', ac: 'btn-nav-dekanlik-report', ara: 'excel pdf çıktı', adim: [
            'Sınav programı için "Sınav Programı" sayfasında "Dışa Aktar" menüsünü kullanın (Excel, PDF, resim, takvim).',
            'Dönem sonu görev özeti için yönetici araçlarından "Dekanlık İcmali" penceresini açın; Excel ya da PDF alın.' ] },
        { id: 'yedek', grup: 'Yedekler ve kontrol', baslik: 'Yedek almak', ac: 'btn-header-vault', ara: 'snapshot json kasa', adim: [
            'Yönetici araçlarından "Snapshot Kasası" penceresini açın.',
            '"JSON Olarak İndir" ile dosyayı bilgisayarınıza alın ve OneDrive gibi bir yerde saklayın.' ],
          not: 'Toplu bir işlemden (içe aktarma, otomatik yerleştirme, arşivleme) önce mutlaka yedek indirin.' },
        { id: 'geri-yukle', grup: 'Yedekler ve kontrol', baslik: 'Bir şey yanlış gittiğinde', ac: 'btn-audit', ara: 'geri dönme kayboldu hata', adim: [
            '"İşlem Geçmişi" ile ne zaman ne değiştiğine bakın.',
            'Yalnızca sınav silindiyse "Silinen Sınavlar" yeterlidir.',
            'Daha büyük sorunda "Snapshot Kasası" ile eski bir ana dönülebilir.' ],
          not: 'Eski yedeğe dönmek, o andan sonra herkesin yaptığı değişiklikleri siler. Önce güncel halin yedeğini indirin.' },
        { id: 'saglik', grup: 'Yedekler ve kontrol', baslik: 'Sistemde hata var mı kontrol etmek', ac: 'btn-data-health', ara: 'çakışma puan tutarsız', adim: [
            'Yönetici araçlarından "Bütünlük & Sağlık" penceresini açın.',
            'Çakışma, kısıtlı saatte görev, puan uyuşmazlığı ve gözetmensiz sınavlar listelenir.' ] }
    ];

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const sade = (s) => String(s).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c');
    const yonetici = () => sessionStorage.getItem('isAdmin') === 'true';
    let acik = '';

    /** Bütün kelimeleri içeren konular */
    function bul(sorgu) {
        const k = sade(sorgu || '').split(/\s+/).filter(Boolean);
        return KONULAR.filter(x => { const m = sade([x.grup, x.baslik, x.ara || '', ...x.adim, x.not || ''].join(' ')); return k.every(w => m.includes(w)); });
    }
    // "Tırnaklı" düğme adları koyu yazılır
    const metin = (s) => esc(s).replace(/&quot;(.+?)&quot;/g, '<b>$1</b>');

    function listeCiz() {
        const kap = document.getElementById('rh-liste');
        if (!kap) return;
        const sorgu = (document.getElementById('rh-ara') || {}).value || '', l = bul(sorgu);
        const tek = sorgu.trim() && l.length === 1;
        kap.innerHTML = l.map((x, i) => `${i === 0 || l[i - 1].grup !== x.grup ? `<h3 class="rh-grup">${esc(x.grup)}</h3>` : ''}
            <details class="rh-konu" id="rh-${x.id}" ${x.id === acik || tek ? 'open' : ''}><summary>${esc(x.baslik)}</summary><div class="rh-ic">
                <ol>${x.adim.map(a => `<li>${metin(a)}</li>`).join('')}</ol>
                ${x.not ? `<p class="rh-not">${metin(x.not)}</p>` : ''}
                <button type="button" class="btn-secondary" onclick="Rehber.git('${x.id}')">Bu ekranı aç</button>
            </div></details>`).join('') || '<p class="cp-sub-text">Bu kelimeyle konu bulunamadı. Daha kısa bir kelime deneyin, örneğin "derslik" veya "yedek".</p>';
    }

    function ciz() {
        const s = document.getElementById('section-rehber');
        if (!s || !yonetici()) return;
        s.innerHTML = `<h2>📖 Nasıl Kullanılır?</h2>
            <p class="cp-header-desc">Yönetici işlemleri adım adım. Bir konuya basınca açılır.</p>
            <input type="search" id="rh-ara" class="cp-input rh-ara" placeholder="Ara: derslik, yedek, atama…" aria-label="Rehberde ara" oninput="Rehber.listeCiz()">
            <div id="rh-liste"></div>`;
        listeCiz();
    }

    function git(id) {
        const x = KONULAR.find(k => k.id === id);
        if (!x) return;
        const b = document.getElementById(x.planla ? 'btn-classroom-planner' : x.ac);
        if (b) b.click();
        if (x.planla) window.switchClassroomPlannerTab(x.planla);
        window.scrollTo(0, 0);
    }

    /** Başka ekrandaki "Nasıl kullanılır?" düğmesi: rehberi o konu açık getirir */
    window.rehberAc = function (id) {
        acik = id;
        const b = document.getElementById('btn-rehber');
        if (b) b.click();
        acik = '';
        const k = document.getElementById('rh-' + id);
        if (k) k.scrollIntoView({ block: 'center' });
    };
    window.Rehber = { ciz, listeCiz, bul, git, KONULAR };
})();
