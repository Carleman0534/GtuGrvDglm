/* =====================================================================
   📧 TOPLU SINAV PROGRAMI PAYLAŞIMI (paylasim.js)
   app.js'ten taşındı. Paylaşım, gönderim anından SONRA başlayacak sınavları kapsar
   (logic.js → paylasilacakSinavlar). app.js'ten SONRA yüklenir; kullandığı ortak
   yardımcılar: DB, formatTarih, showToast, logAction, getSystemUrl.
   ===================================================================== */

// ============================================================================
// TOPLU SINAV PROGRAMI PDF & E-POSTA İLE PAYLAŞIM SİSTEMİ
// ============================================================================

/** Paylaşıma girecek sınavlar: paylaşımın yapıldığı andan SONRA başlayacak (taslak olmayan) sınavlar */
function getShareScheduleExams() {
    if (typeof paylasilacakSinavlar === 'function') return paylasilacakSinavlar(new Date());
    return (typeof DB !== 'undefined' && DB.exams) ? DB.exams.filter(e => !e.isDraft) : [];
}
window.getShareScheduleExams = getShareScheduleExams;

/** Paylaşılacak gelecek sınav yoksa uyarır ve false döner */
function ensureActiveExamsToShare() {
    if (getShareScheduleExams().length > 0) return true;
    alert('Paylaşılacak sınav bulunmuyor. Şu andan sonra başlayacak (taslak olmayan) bir sınav yok.');
    return false;
}

/** "29.11.2026 14:05" — paylaşımın kapsadığı başlangıç anı */
function shareScheduleFromText() {
    return new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Paylaşımın yapıldığı andan SONRA başlayacak sınavları kapsayan PDF oluşturur
 * (şu an süren ve bitmiş sınavlar ile taslaklar dahil edilmez).
 * jsPDF ve autoTable kullanarak GTÜ kurumsal formatında A4 yatay belge üretir.
 * Türkçe karakter uyumluluğu (Roboto fontu veya dinamik harf dönüşümü) ve sayfa numaralandırması içerir.
 * @param {string} [customTitle] PDF üst başlığı
 * @returns {Promise<{doc: any, filename: string, pdfBlob: Blob, pdfDataUri: string, pdfBase64: string, examCount: number}>}
 */
async function generateSchedulePDFBlob(customTitle = 'SINAV PROGRAMI (YAKLAŞAN SINAVLAR) VE GÖREVLENDİRME LİSTESİ') {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        throw new Error('jsPDF kütüphanesi yüklenemedi.');
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('l', 'mm', 'a4'); // Yatay A4 formatı

    let pdfFont = 'helvetica';
    try {
        // Türkçe destekleyen Roboto fontlarını CDN üzerinden eklemeyi dene
        const [fontRes, boldRes] = await Promise.all([
            fetch('https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.7/fonts/Roboto/Roboto-Regular.ttf'),
            fetch('https://cdnjs.cloudflare.com/ajax/libs/pdfmake/0.2.7/fonts/Roboto/Roboto-Medium.ttf')
        ]);
        if (fontRes.ok && boldRes.ok) {
            const [fontBuffer, boldBuffer] = await Promise.all([fontRes.arrayBuffer(), boldRes.arrayBuffer()]);
            let binNorm = '', binBold = '';
            new Uint8Array(fontBuffer).forEach(b => { binNorm += String.fromCharCode(b); });
            new Uint8Array(boldBuffer).forEach(b => { binBold += String.fromCharCode(b); });
            doc.addFileToVFS('Roboto-Regular.ttf', window.btoa(binNorm));
            doc.addFileToVFS('Roboto-Medium.ttf', window.btoa(binBold));
            doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
            doc.addFont('Roboto-Medium.ttf', 'Roboto', 'bold');
            pdfFont = 'Roboto';
        }
    } catch (e) {
        console.warn('Roboto fontu yüklenemedi. Varsayılan font kullanılacak:', e);
    }
    doc.setFont(pdfFont);

    const trMap = {
        'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I',
        'ö': 'o', 'Ö': 'O', 'ş': 's', 'Ş': 'S', 'ü': 'u', 'Ü': 'U'
    };
    const cleanStr = (str) => {
        if (str === null || str === undefined) return '-';
        let s = String(str).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim();
        if (pdfFont === 'helvetica') {
            s = s.replace(/[çÇğĞıİöÖşŞüÜ]/g, m => trMap[m] || m);
        }
        return s;
    };

    // GTÜ Başlığı ve Üst Bilgi
    doc.setFont(pdfFont, 'bold');
    doc.setFontSize(14);
    doc.setTextColor(30, 27, 75); // Dark Indigo
    doc.text(cleanStr("GEBZE TEKNİK ÜNİVERSİTESİ"), 14, 15);

    doc.setFontSize(11);
    doc.setTextColor(79, 70, 229); // Primary Indigo
    doc.text(cleanStr(customTitle), 14, 21);

    doc.setFont(pdfFont, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    const nowStr = new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    // Yalnızca şu andan sonra başlayacak sınavlar (süren, bitmiş ve taslak sınavlar dahil edilmez)
    const rawExams = getShareScheduleExams();
    doc.text(cleanStr(`${nowStr} itibarıyla sonraki ${rawExams.length} sınav görevi | Sınav & Gözetmen Yönetim Portalı`), 14, 26);

    // Tarihe/saate göre kronolojik sırala
    const sortedExams = [...rawExams].sort((a, b) => {
        const da = a.date || '';
        const db = b.date || '';
        if (da !== db) return da.localeCompare(db);
        return (a.time || '').localeCompare(b.time || '');
    });

    const tableRows = sortedExams.map((ex, idx) => {
        let pNames = [];
        const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        if (pids && pids.length > 0) {
            pNames = pids.map(pid => {
                const s = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.find(st => String(st.id) === String(pid)) : null;
                return s ? s.name : `Personel #${pid}`;
            });
        } else if (ex.proctorName) {
            pNames = [ex.proctorName];
        }
        const gozetmenMetni = pNames.length > 0 ? pNames.join(', ') : (ex.gozetmenGerekmez ? 'Gözetmen gerekmiyor' : 'Gözetmen Atanmadı');

        let displayDate = ex.date || '-';
        if (displayDate.includes('-')) {
            const parts = displayDate.split('-');
            if (parts.length === 3 && parts[0].length === 4) {
                displayDate = `${parts[2]}.${parts[1]}.${parts[0]}`;
            }
        }

        const sureText = ex.duration ? ` (${ex.duration} dk)` : '';
        const sinavTuru = ex.type ? ex.type.toUpperCase() : '-';

        return [
            String(idx + 1),
            cleanStr(displayDate),
            cleanStr(`${ex.time || '-'}${sureText}`),
            cleanStr(sinavTuru),
            cleanStr(ex.name || '-'),
            cleanStr(ex.lecturer || '-'),
            cleanStr(ex.location || '-'),
            cleanStr(gozetmenMetni)
        ];
    });

    // AutoTable Oluştur
    if (typeof doc.autoTable === 'function') {
        doc.autoTable({
            startY: 30,
            head: [[
                '#',
                'Tarih',
                'Saat (Süre)',
                'Tür',
                'Ders Kodu & Adı',
                'Dersi Veren Öğr. Üyesi',
                'Sınav Salonu / Derslik',
                'Görevli Gözetmen(ler)'
            ]],
            body: tableRows,
            theme: 'striped',
            styles: {
                font: pdfFont,
                fontSize: 7.5,
                cellPadding: 2.5,
                valign: 'middle',
                overflow: 'linebreak'
            },
            headStyles: {
                fillColor: [79, 70, 229], // #4f46e5
                textColor: 255,
                fontSize: 8,
                font: pdfFont,
                fontStyle: 'bold',
                halign: 'center'
            },
            columnStyles: {
                0: { cellWidth: 10, halign: 'center' },
                1: { cellWidth: 22, halign: 'center' },
                2: { cellWidth: 26, halign: 'center' },
                3: { cellWidth: 18, halign: 'center' },
                4: { cellWidth: 55 },
                5: { cellWidth: 45 },
                6: { cellWidth: 35 },
                7: { cellWidth: 'auto', fontStyle: 'bold' }
            },
            alternateRowStyles: {
                fillColor: [248, 250, 252]
            },
            didDrawPage: function(data) {
                const str = `Sayfa ${doc.internal.getNumberOfPages()}`;
                doc.setFont(pdfFont, 'normal');
                doc.setFontSize(8);
                doc.setTextColor(148, 163, 184);
                const pageSize = doc.internal.pageSize;
                const pageHeight = pageSize.height || pageSize.getHeight();
                const pageWidth = pageSize.width || pageSize.getWidth();
                doc.text(cleanStr("Bu belge Gebze Teknik Üniversitesi Sınav & Gözetmen Dağıtım Sistemi tarafından üretilmiştir."), 14, pageHeight - 8);
                doc.text(str, pageWidth - 25, pageHeight - 8);
            }
        });
    }

    const nowIso = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `Sinav_Programi_Yaklasan_${nowIso}.pdf`;
    const pdfBlob = doc.output('blob');
    const pdfDataUri = doc.output('datauristring');
    const pdfBase64 = pdfDataUri.split(',')[1] || '';

    return {
        doc,
        filename,
        pdfBlob,
        pdfDataUri,
        pdfBase64,
        examCount: sortedExams.length
    };
}
window.generateSchedulePDFBlob = generateSchedulePDFBlob;

/**
 * Toplu sınav programını e-posta ile paylaşma modalını açar ve hazırlar.
 */
function openShareScheduleEmailModal() {
    const modal = document.getElementById('modal-share-schedule-email');
    if (!modal) return;

    const rawExams = getShareScheduleExams();
    
    // Görevli gözetmen haritası
    const assignedProctorsMap = new Map();
    rawExams.forEach(ex => {
        const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        pids.forEach(pid => {
            const s = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.find(st => String(st.id) === String(pid)) : null;
            if (s && s.email) {
                const sId = String(s.id);
                if (!assignedProctorsMap.has(sId)) {
                    assignedProctorsMap.set(sId, { ...s, assignedExams: [] });
                }
                assignedProctorsMap.get(sId).assignedExams.push(ex);
            }
        });
    });

    const assignedProctors = Array.from(assignedProctorsMap.values());
    const allStaff = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.filter(s => s.email && s.email.trim()) : [];

    // UI Sayaçlarını güncelle
    const lblProctors = document.getElementById('lbl-count-proctors');
    if (lblProctors) lblProctors.textContent = `${assignedProctors.length} görevli personel`;

    const lblAllStaff = document.getElementById('lbl-count-all-staff');
    if (lblAllStaff) lblAllStaff.textContent = `${allStaff.length} kayıtlı personel`;

    const pdfInfo = document.getElementById('share-schedule-pdf-info');
    if (pdfInfo) {
        const arsiv = (DB.exams || []).filter(e => !e.isDraft).length - rawExams.length;
        pdfInfo.textContent = `Gönderim anından (${shareScheduleFromText()}) sonra başlayacak ${rawExams.length} sınav ve gözetmen atamaları dahil` +
            (arsiv > 0 ? ` (başlamış / geçmiş ${arsiv} sınav eklenmez).` : '.');
    }

    // Varsayılan konu ve mesaj gövdesi ("sınav görevleriniz verilmiştir." zorunlu metni dahil)
    const subjectEl = document.getElementById('share-schedule-subject');
    if (subjectEl) subjectEl.value = GOZETMEN_MAIL_KONU;
    const facultyEl = document.getElementById('share-faculty-address');
    if (facultyEl) facultyEl.value = ogretimUyeleriAdresi();

    const bodyEl = document.getElementById('share-schedule-body');
    if (bodyEl) {
        bodyEl.value = gozetmenMailMetni();
    }

    // Radio seçeneğini sıfırla
    const radios = document.getElementsByName('share-recipient-type');
    radios.forEach(r => { if (r.value === 'assigned_proctors') r.checked = true; });

    // Custom email container'ı gizle
    const customContainer = document.getElementById('share-custom-recipients-container');
    if (customContainer) customContainer.classList.add('hidden');

    // İlerleme çubuğunu gizle
    const progressContainer = document.getElementById('share-schedule-progress-container');
    if (progressContainer) progressContainer.classList.add('hidden');

    handleRecipientTypeChange();

    modal.classList.remove('hidden');
}
window.openShareScheduleEmailModal = openShareScheduleEmailModal;

// ---- E-posta şablonları: görevli gözetmenler ve öğretim üyeleri (bilgilendirme) ----
const GOZETMEN_MAIL_KONU = 'GTÜ Sınav Programı - Sınav Görevleriniz Verilmiştir';
const OGRETIM_UYESI_MAIL_KONU = 'GTÜ Sınav Programı - Sınav Gözetmen Görevlendirmeleri';
const OGRETIM_UYELERI_VARSAYILAN_ADRES = '"matematik öğretim üyeleri" <retimyeleri@gtu.edu.tr>';

function paylasimSiteAdresi() {
    return (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);
}

function gozetmenMailMetni() {
    return `Sayın Öğretim Elemanı / Araştırma Görevlisi,

Güncel sınav programındaki sınav görevleriniz verilmiştir.

Bu e-postanın gönderildiği andan itibaren yapılacak sınavlar ve bu sınavlardaki gözetmen görevlendirmeleri ekteki PDF dosyasında bilgilerinize sunulmuştur.

Ayrıca sisteme giriş yaparak kendi sınav görevlerinizi görüntüleyebilir, mazeret ve takas işlemlerinizi gerçekleştirebilirsiniz.

Sınav görevlerinizde takas veya görev devri yapmanız durumunda, ilgili dersi veren öğretim üyesini de bilgilendirmenizi rica ederiz.

Sınav görevlerinizde başarılar dileriz.
GTÜ Bölüm Başkanlığı`;
}

function ogretimUyesiMailMetni(siteUrl) {
    return `Sayın Hocalarım,

Sınavlarınız için gözetmen görevlendirmeleri yapılmıştır. Bu e-postanın gönderildiği andan itibaren yapılacak sınavlar ve bu sınavlarda görevli gözetmenler ekteki PDF dosyasında bilgilerinize sunulmuştur.

Sınav görevlerinde görevliler arasında takas veya görev devri olabilmektedir. Görevli arkadaşlarımızdan böyle bir değişiklik olduğunda dersin öğretim üyesini bilgilendirmelerini rica ettik. Ancak olası bir bildirim eksikliğine karşı, sınavlarınızdaki güncel görevli bilgilerine her zaman aşağıdaki bağlantıdan ulaşabilirsiniz:

🌐 ${siteUrl || paylasimSiteAdresi()}

Bilgilerinize sunar, iyi çalışmalar dileriz.
GTÜ Bölüm Başkanlığı`;
}

/** '"Ad" <a@b>' ya da 'a@b' → { ad, email, tam } (geçersizse null) */
function mailAdresiAyristir(metin) {
    const t = String(metin || '').trim();
    let ad = '', email = t;
    const m = t.match(/^\s*"?([^"<]*?)"?\s*<\s*([^<>\s]+)\s*>\s*$/);
    if (m) { ad = m[1].trim(); email = m[2].trim(); }
    if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(email)) return null;
    return { ad, email, tam: ad ? `"${ad}" <${email}>` : email };
}

function ogretimUyeleriAdresi() {
    const kayitli = (typeof DB !== 'undefined' && DB.paylasimAyarlari && DB.paylasimAyarlari.ogretimUyeleriAdresi) || '';
    return mailAdresiAyristir(kayitli) ? kayitli : OGRETIM_UYELERI_VARSAYILAN_ADRES;
}

/** Adres kutusundaki değeri doğrulayıp kaydeder */
function kaydetOgretimUyeleriAdresi() {
    const el = document.getElementById('share-faculty-address');
    if (!el) return false;
    const a = mailAdresiAyristir(el.value);
    if (!a) {
        alert('⚠️ Geçerli bir e-posta adresi girin. Örnek: "matematik öğretim üyeleri" <liste@gtu.edu.tr>');
        el.value = ogretimUyeleriAdresi();
        updateRecipientPreview();
        return false;
    }
    el.value = a.tam;
    if (typeof DB !== 'undefined') {
        DB.paylasimAyarlari = Object.assign({}, DB.paylasimAyarlari || {}, { ogretimUyeleriAdresi: a.tam });
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
    }
    updateRecipientPreview();
    return true;
}
window.kaydetOgretimUyeleriAdresi = kaydetOgretimUyeleriAdresi;

function secilenAliciTuru() {
    let tur = 'assigned_proctors';
    document.getElementsByName('share-recipient-type').forEach(r => { if (r.checked) tur = r.value; });
    return tur;
}

/**
 * Alıcı türü değişince konu ve metni o türün şablonuna çevirir.
 * Kullanıcı metni elle değiştirdiyse (hiçbir şablonla aynı değilse) dokunulmaz.
 */
function paylasimSablonunuUygula(tur) {
    const bodyEl = document.getElementById('share-schedule-body');
    const subjectEl = document.getElementById('share-schedule-subject');
    const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim();
    const ogretim = tur === 'faculty';
    if (bodyEl) {
        const sablonlar = [gozetmenMailMetni(), ogretimUyesiMailMetni()].map(norm);
        if (!norm(bodyEl.value) || sablonlar.includes(norm(bodyEl.value))) {
            bodyEl.value = ogretim ? ogretimUyesiMailMetni() : gozetmenMailMetni();
        }
    }
    if (subjectEl && (!subjectEl.value.trim() || [GOZETMEN_MAIL_KONU, OGRETIM_UYESI_MAIL_KONU].includes(subjectEl.value.trim()))) {
        subjectEl.value = ogretim ? OGRETIM_UYESI_MAIL_KONU : GOZETMEN_MAIL_KONU;
    }
}

/** Gönderilecek metin: gözetmen e-postasında "sınav görevleriniz verilmiştir." zorunlu cümlesi güvenceye alınır */
function paylasimGovdesi(body, tur) {
    if (tur === 'faculty') return body;
    if (!String(body || '').toLowerCase().includes('sınav görevleriniz verilmiştir')) {
        return "Güncel sınav programındaki sınav görevleriniz verilmiştir.\n\n" + body;
    }
    return body;
}

/**
 * Modalı kapatır.
 */
function closeShareScheduleEmailModal() {
    const modal = document.getElementById('modal-share-schedule-email');
    if (modal) modal.classList.add('hidden');
}
window.closeShareScheduleEmailModal = closeShareScheduleEmailModal;

/**
 * Alıcı türü değiştiğinde tetiklenir (Görevli / Tüm Bölüm / Özel).
 */
function handleRecipientTypeChange() {
    const radios = document.getElementsByName('share-recipient-type');
    let selectedType = 'assigned_proctors';
    radios.forEach(r => { if (r.checked) selectedType = r.value; });

    const customContainer = document.getElementById('share-custom-recipients-container');
    if (customContainer) {
        if (selectedType === 'custom') {
            customContainer.classList.remove('hidden');
        } else {
            customContainer.classList.add('hidden');
        }
    }
    const facultyContainer = document.getElementById('share-faculty-container');
    if (facultyContainer) facultyContainer.classList.toggle('hidden', selectedType !== 'faculty');
    const facultyEl = document.getElementById('share-faculty-address');
    if (facultyEl && !facultyEl.value.trim()) facultyEl.value = ogretimUyeleriAdresi();
    // Kişiye özel görev tablosu öğretim üyesi bilgilendirmesinde anlamsız
    const personalEl = document.getElementById('share-schedule-include-personal');
    if (personalEl && selectedType === 'faculty') personalEl.checked = false;
    paylasimSablonunuUygula(selectedType);
    updateRecipientPreview();
}
window.handleRecipientTypeChange = handleRecipientTypeChange;

/**
 * Seçilen alıcı listesini döndüren yardımcı fonksiyon.
 * @returns {Array<{id: any, name: string, email: string, exams: Array}>}
 */
function getResolvedShareRecipients() {
    const radios = document.getElementsByName('share-recipient-type');
    let selectedType = 'assigned_proctors';
    radios.forEach(r => { if (r.checked) selectedType = r.value; });

    // Görevli listesi ve kişiye özel görev tablosu da yalnızca şu andan sonraki sınavlardan
    const rawExams = getShareScheduleExams();

    if (selectedType === 'assigned_proctors') {
        const assignedMap = new Map();
        rawExams.forEach(ex => {
            const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
            pids.forEach(pid => {
                const s = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.find(st => String(st.id) === String(pid)) : null;
                if (s && s.email && s.email.trim()) {
                    const sId = String(s.id);
                    if (!assignedMap.has(sId)) {
                        assignedMap.set(sId, { id: s.id, name: s.name, email: s.email.trim(), exams: [] });
                    }
                    assignedMap.get(sId).exams.push(ex);
                }
            });
        });
        return Array.from(assignedMap.values());
    } else if (selectedType === 'all_staff') {
        const all = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.filter(s => s.email && s.email.trim()) : [];
        return all.map(s => {
            const myExams = rawExams.filter(ex => {
                const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
                return pids.map(String).includes(String(s.id));
            });
            return { id: s.id, name: s.name, email: s.email.trim(), exams: myExams };
        });
    } else if (selectedType === 'faculty') {
        const a = mailAdresiAyristir(document.getElementById('share-faculty-address')?.value || ogretimUyeleriAdresi());
        return a ? [{ id: null, name: a.ad || a.email, email: a.email, tam: a.tam, liste: true, exams: [] }] : [];
    } else if (selectedType === 'custom') {
        const txt = document.getElementById('share-custom-emails')?.value || '';
        const emails = txt.split(/[\s,;]+/).map(e => e.trim()).filter(e => e && e.includes('@'));
        return emails.map(email => {
            const matchStaff = (typeof DB !== 'undefined' && DB.staff) ? DB.staff.find(s => s.email && s.email.toLowerCase() === email.toLowerCase()) : null;
            if (matchStaff) {
                const myExams = rawExams.filter(ex => {
                    const pids = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
                    return pids.map(String).includes(String(matchStaff.id));
                });
                return { id: matchStaff.id, name: matchStaff.name, email: matchStaff.email, exams: myExams };
            }
            return { id: null, name: email.split('@')[0], email, exams: [] };
        });
    }
    return [];
}
window.getResolvedShareRecipients = getResolvedShareRecipients;

/**
 * Alıcı önizleme kutusunu günceller.
 */
function updateRecipientPreview() {
    const recipients = getResolvedShareRecipients();
    const summaryEl = document.getElementById('share-recipients-summary');
    const listBox = document.getElementById('share-recipients-list-box');

    if (summaryEl) {
        summaryEl.textContent = `Alıcılar: Toplam ${recipients.length} kişi (${recipients.filter(r => r.email).length} geçerli e-posta)`;
    }

    if (listBox) {
        if (recipients.length === 0) {
            listBox.innerHTML = '<span style="color:#ef4444;">E-posta adresi bulunan alıcı bulunamadı.</span>';
        } else {
            listBox.innerHTML = recipients.map(r => `
                <div style="display:inline-block; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); border-radius:4px; padding:2px 8px; margin:2px; font-size:0.75rem;">
                    <b>${r.name}</b> &lt;${r.email}&gt; ${r.exams && r.exams.length > 0 ? `<span style="color:#34d399;">(${r.exams.length} görev)</span>` : ''}
                </div>
            `).join('');
        }
    }
}
window.updateRecipientPreview = updateRecipientPreview;

/**
 * Alıcı listesi kutusunu açar veya gizler.
 */
function toggleRecipientPreviewList() {
    const listBox = document.getElementById('share-recipients-list-box');
    const btn = document.getElementById('btn-toggle-recipient-list');
    if (!listBox) return;
    const isHidden = listBox.classList.toggle('hidden');
    if (btn) btn.textContent = isHidden ? 'Listeyi Göster ▼' : 'Listeyi Gizle ▲';
}
window.toggleRecipientPreviewList = toggleRecipientPreviewList;

/**
 * Alıcı adreslerini Outlook'a yapıştırılacak biçimde birleştirir: "a@x; b@y"
 * (boşlar atlanır, aynı adres büyük/küçük harf farkıyla bile bir kez yazılır)
 */
function shareRecipientEmailText(recipients) {
    const seen = new Set();
    const out = [];
    (recipients || []).forEach(r => {
        const e = String((r && r.email) || '').trim();
        const k = e.toLowerCase();
        if (!e || !e.includes('@') || seen.has(k)) return;
        seen.add(k);
        out.push(e);
    });
    return out.join('; ');
}
window.shareRecipientEmailText = shareRecipientEmailText;

/**
 * Seçili alıcıların adreslerini panoya kopyalar. Uzun listelerde "Masaüstü (Outlook)" bağlantısı
 * bazı kurulumlarda ~2000 karakterde kesildiği için adresler buradan kopyalanıp Outlook'ta
 * Gizli (BCC) alanına yapıştırılabilir.
 */
async function copyShareRecipientsToClipboard() {
    const recipients = getResolvedShareRecipients();
    const text = shareRecipientEmailText(recipients);
    const count = text ? text.split('; ').length : 0;
    if (!count) {
        alert('Kopyalanacak e-posta adresi bulunamadı. Lütfen alıcı seçimini kontrol edin.');
        return false;
    }
    let ok = false;
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            ok = true;
        }
    } catch (e) { /* aşağıdaki yönteme geç */ }
    if (!ok) {
        // Pano izni yoksa / güvenli olmayan bağlantı: gizli metin kutusu ile kopyala
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
    }
    if (ok) {
        if (typeof showToast === 'function') showToast(`📋 ${count} adres kopyalandı. Outlook'ta "Gizli (BCC)" alanına yapıştırın.`, 'success');
    } else {
        // Son çare: kullanıcı kendisi kopyalasın
        prompt(`${count} adres — tümünü seçip kopyalayın (Ctrl+C):`, text);
    }
    return ok;
}
window.copyShareRecipientsToClipboard = copyShareRecipientsToClipboard;

/**
 * Modaldan direkt PDF indirir.
 */
async function downloadSchedulePDFFromModal() {
    try {
        if (!ensureActiveExamsToShare()) return;
        if (typeof showToast === 'function') showToast('PDF hazırlanıyor, lütfen bekleyin...', 'info');
        const res = await generateSchedulePDFBlob();
        res.doc.save(res.filename);
        if (typeof showToast === 'function') showToast(`✓ ${res.filename} başarıyla indirildi.`, 'success');
    } catch (e) {
        console.error('PDF indirme hatası:', e);
        alert('PDF oluşturulurken bir hata oluştu: ' + e.message);
    }
}
window.downloadSchedulePDFFromModal = downloadSchedulePDFFromModal;

/**
 * Masaüstü E-Posta İstemcisi (Outlook / Thunderbird / Mailto) ile Paylaşır.
 * PDF dosyasını kullanıcının bilgisayarına indirir ve mailto linkini hazırlar.
 */
async function openShareScheduleDesktopMail() {
    try {
        const recipients = getResolvedShareRecipients();
        if (recipients.length === 0) {
            alert('Lütfen en az bir geçerli alıcı seçiniz.');
            return;
        }

        const tur = secilenAliciTuru();
        const subject = document.getElementById('share-schedule-subject')?.value || (tur === 'faculty' ? OGRETIM_UYESI_MAIL_KONU : GOZETMEN_MAIL_KONU);
        // "sınav görevleriniz verilmiştir." güvencesi (öğretim üyesi bilgilendirmesinde aranmaz)
        let body = paylasimGovdesi(document.getElementById('share-schedule-body')?.value || '', tur);

        if (!ensureActiveExamsToShare()) return;
        const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);

        // PDF'i oluştur ve indir (yalnızca şu andan sonraki sınavlar)
        if (typeof showToast === 'function') showToast('PDF indiriliyor ve e-posta istemcisi açılıyor...', 'info');
        const res = await generateSchedulePDFBlob();
        res.doc.save(res.filename);
        body += `\n\n[Ek Dosya: ${res.filename} (${shareScheduleFromText()} itibarıyla ${res.examCount} sınav) indirilenler klasörünüzdedir, lütfen maile ekleyiniz]` +
            (body.includes(siteUrl) ? '' : `\n🌐 Sisteme erişmek için: ${siteUrl}`);

        const emails = recipients.map(r => r.email).filter(Boolean);
        // Öğretim üyeleri liste adresi "Kime"ye (adıyla); çok sayıda kişiye gidenler BCC'ye
        const mailto = tur === 'faculty'
            ? `mailto:${encodeURIComponent(recipients.map(r => r.tam || r.email).join(','))}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
            : `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

        window.location.href = mailto;

        if (typeof showToast === 'function') {
            showToast(`📄 '${res.filename}' indirildi ve e-posta istemcisi açıldı. İndirilen PDF dosyasını eklemeyi unutmayınız.`, 'success');
        }
        closeShareScheduleEmailModal();
    } catch (e) {
        console.error('Masaüstü e-posta hatası:', e);
        alert('İşlem başarısız: ' + e.message);
    }
}
window.openShareScheduleDesktopMail = openShareScheduleDesktopMail;

/**
 * Webmail (Gmail / Outlook 365) ile Paylaşır.
 */
async function openShareScheduleWebmail(provider = 'gmail') {
    try {
        const recipients = getResolvedShareRecipients();
        if (recipients.length === 0) {
            alert('Lütfen en az bir geçerli alıcı seçiniz.');
            return;
        }

        const tur = secilenAliciTuru();
        const subject = document.getElementById('share-schedule-subject')?.value || (tur === 'faculty' ? OGRETIM_UYESI_MAIL_KONU : GOZETMEN_MAIL_KONU);
        let body = paylasimGovdesi(document.getElementById('share-schedule-body')?.value || '', tur);

        if (!ensureActiveExamsToShare()) return;
        const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);

        if (typeof showToast === 'function') showToast('PDF indiriliyor...', 'info');
        const res = await generateSchedulePDFBlob();
        res.doc.save(res.filename);
        body += `\n\n[Ek Dosya: ${res.filename} (${shareScheduleFromText()} itibarıyla ${res.examCount} sınav) indirilenler klasörünüzdedir, lütfen maile ekleyiniz]` +
            (body.includes(siteUrl) ? '' : `\n🌐 Sisteme erişmek için: ${siteUrl}`);

        const emails = recipients.map(r => r.email).filter(Boolean).join(',');
        // Öğretim üyeleri liste adresi "Kime"ye, diğerleri BCC'ye
        const alan = tur === 'faculty' ? 'to' : 'bcc';

        let webmailUrl = '';
        if (provider === 'gmail') {
            webmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&${alan}=${encodeURIComponent(emails)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        } else if (provider === 'outlook') {
            webmailUrl = `https://outlook.office.com/mail/deeplink/compose?${alan}=${encodeURIComponent(emails)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        }

        if (webmailUrl) window.open(webmailUrl, '_blank');

        if (typeof showToast === 'function') {
            showToast(`📄 '${res.filename}' indirildi. Açılan webmail sekmesinde PDF'i ekleyerek gönderebilirsiniz.`, 'success');
        }
        closeShareScheduleEmailModal();
    } catch (e) {
        console.error('Webmail hatası:', e);
        alert('İşlem başarısız: ' + e.message);
    }
}
window.openShareScheduleWebmail = openShareScheduleWebmail;

/**
 * Doğrudan Sistem Üzerinden (SmtpJS / API / EmailJS) PDF Ekli Toplu E-posta Gönderir.
 */
async function sendScheduleShareDirectly() {
    const emailSettings = (typeof DB !== 'undefined' && DB.emailSettings) ? DB.emailSettings : null;
    
    // Sistem e-postası kurulu değilse kullanıcıyı masaüstü istemcisine yönlendir
    if (!emailSettings || !emailSettings.enabled) {
        const useDesktop = confirm(
            "⚠️ Sistem E-Posta Servisi (SmtpJS / API) henüz aktif edilmemiş.\n\n" +
            "Masaüstü E-Posta İstemciniz (Outlook / Thunderbird) veya Gmail Web ile göndermek ister misiniz?\n" +
            "(Güncel sınav programı PDF dosyası otomatik olarak bilgisayarınıza indirilecek ve e-postanız hazır hale getirilecektir.)"
        );
        if (useDesktop) {
            openShareScheduleDesktopMail();
        }
        return;
    }

    if (!ensureActiveExamsToShare()) return;
    const recipients = getResolvedShareRecipients();
    if (recipients.length === 0) {
        alert('Lütfen en az bir geçerli e-posta adresine sahip alıcı seçiniz.');
        return;
    }

    const tur = secilenAliciTuru();
    const subject = document.getElementById('share-schedule-subject')?.value || (tur === 'faculty' ? OGRETIM_UYESI_MAIL_KONU : GOZETMEN_MAIL_KONU);
    const baseBody = paylasimGovdesi(document.getElementById('share-schedule-body')?.value || '', tur);

    const includePersonal = tur !== 'faculty' && document.getElementById('share-schedule-include-personal')?.checked;

    if (!confirm(`${recipients.length} kişiye şu andan sonraki ${getShareScheduleExams().length} sınavı içeren sınav programı PDF eki ile birlikte e-posta olarak gönderilecektir. Onaylıyor musunuz?`)) {
        return;
    }

    const progressContainer = document.getElementById('share-schedule-progress-container');
    const progressBar = document.getElementById('share-schedule-progress-bar');
    const progressLabel = document.getElementById('share-schedule-progress-label');
    const progressPercent = document.getElementById('share-schedule-progress-percent');
    const sendBtn = document.getElementById('btn-send-schedule-share-direct');

    if (progressContainer) progressContainer.classList.remove('hidden');
    if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.textContent = '⏳ Gönderiliyor...';
    }

    try {
        if (progressLabel) progressLabel.textContent = 'PDF belgesi hazırlanıyor...';
        const pdfResult = await generateSchedulePDFBlob();
        const siteUrl = (typeof getSystemUrl === 'function') ? getSystemUrl() : (window.location.origin + window.location.pathname);

        let sentCount = 0;
        let failCount = 0;

        for (let i = 0; i < recipients.length; i++) {
            const r = recipients[i];
            const percent = Math.round(((i + 1) / recipients.length) * 100);

            if (progressBar) progressBar.style.width = `${percent}%`;
            if (progressPercent) progressPercent.textContent = `${percent}%`;
            if (progressLabel) progressLabel.textContent = `Gönderiliyor (${i + 1}/${recipients.length}): ${r.name}`;

            // Kişiye özel görev tablosu HTML'i
            let personalDutyHtml = '';
            if (includePersonal && r.exams && r.exams.length > 0) {
                personalDutyHtml = `
                <div style="margin: 20px 0; padding: 14px; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px;">
                    <h4 style="margin: 0 0 10px 0; color: #4f46e5; font-size: 14px;">📋 Şahsınıza Atanan Sınav Görevleri (${r.exams.length} Görev):</h4>
                    <table style="width: 100%; border-collapse: collapse; font-size: 12.5px; text-align: left;">
                        <thead>
                            <tr style="background: #e2e8f0; color: #1e293b;">
                                <th style="padding: 6px 8px; border: 1px solid #cbd5e1;">Tarih</th>
                                <th style="padding: 6px 8px; border: 1px solid #cbd5e1;">Saat</th>
                                <th style="padding: 6px 8px; border: 1px solid #cbd5e1;">Ders Kodu & Adı</th>
                                <th style="padding: 6px 8px; border: 1px solid #cbd5e1;">Sınav Salonu</th>
                                <th style="padding: 6px 8px; border: 1px solid #cbd5e1;">Dersi Veren</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${r.exams.map(ex => `
                                <tr>
                                    <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${formatTarih(ex.date) || '-'}</td>
                                    <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${ex.time || '-'}${ex.duration ? ` (${ex.duration} dk)` : ''}</td>
                                    <td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-weight: 600;">${ex.name || '-'}</td>
                                    <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${ex.location || '-'}</td>
                                    <td style="padding: 6px 8px; border: 1px solid #e2e8f0;">${ex.lecturer || '-'}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>`;
            } else if (includePersonal) {
                personalDutyHtml = `
                <div style="margin: 15px 0; padding: 10px 14px; background: #f1f5f9; border-radius: 6px; font-size: 13px; color: #64748b;">
                    ℹ️ Bundan sonraki sınavlarda şahsınıza tanımlı gözetmenlik görevi bulunmamaktadır. Bölümün yaklaşan sınav takvimi ekteki PDF dosyasındadır.
                </div>`;
            }

            const htmlBody = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 680px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
                <div style="text-align: center; border-bottom: 2px solid #4f46e5; padding-bottom: 14px; margin-bottom: 20px;">
                    <h2 style="color: #1e1b4b; margin: 0; font-size: 19px; letter-spacing: 0.5px;">GEBZE TEKNİK ÜNİVERSİTESİ</h2>
                    <p style="color: #64748b; margin: 4px 0 0 0; font-size: 13px;">Sınav & Gözetmen Yönetim Portalı</p>
                </div>
                <p style="font-size: 14.5px; white-space: pre-line; color: #334155;">${baseBody}</p>
                ${personalDutyHtml}
                <div style="background: #eef2ff; border: 1px solid #c7d2fe; padding: 12px 16px; border-radius: 8px; margin: 20px 0; font-size: 13px; color: #3730a3; display: flex; align-items: center; gap: 8px;">
                    <span>📎</span> <b>Ekli Belge:</b> ${pdfResult.filename} (Gönderim anından itibaren yapılacak ${pdfResult.examCount} sınavı ve görev listesini içerir).
                </div>
                <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
                <p style="font-size: 12.5px; color: #64748b; text-align: center;">
                    🌐 ${tur === 'faculty' ? 'Sınavlarınızdaki güncel görevli bilgileri için' : 'Sınav portalına erişmek ve takas/mazeret işlemleriniz için'}: <br>
                    <a href="${siteUrl}" style="color: #4f46e5; font-weight: bold; text-decoration: underline;">${siteUrl}</a>
                </p>
            </div>`;

            // Provider'a göre gönder
            try {
                if (emailSettings.provider === 'smtpjs') {
                    if (window.Email && window.Email.send) {
                        await window.Email.send({
                            SecureToken: emailSettings.smtpToken,
                            To: r.email,
                            From: emailSettings.fromEmail || 'noreply@gtu.edu.tr',
                            Subject: subject,
                            Body: htmlBody,
                            Attachments: [
                                {
                                    name: pdfResult.filename,
                                    data: pdfResult.pdfDataUri
                                }
                            ]
                        });
                        sentCount++;
                    } else {
                        throw new Error('SmtpJS kütüphanesi hazır değil.');
                    }
                } else if (emailSettings.provider === 'api') {
                    const apiEndpoint = emailSettings.apiEndpoint;
                    const res = await fetch(apiEndpoint, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            to: r.email,
                            to_name: r.name,
                            subject: subject,
                            body: htmlBody,
                            isHtml: true,
                            attachments: [
                                {
                                    filename: pdfResult.filename,
                                    content: pdfResult.pdfBase64,
                                    contentType: 'application/pdf'
                                }
                            ]
                        })
                    });
                    if (res.ok) sentCount++; else failCount++;
                } else if (emailSettings.provider === 'emailjs') {
                    if (window.emailjs && window.emailjs.send) {
                        await window.emailjs.send(
                            emailSettings.emailjsServiceId,
                            emailSettings.emailjsTemplateId,
                            {
                                to_email: r.email,
                                to_name: r.name,
                                subject: subject,
                                message: baseBody,
                                site_url: siteUrl,
                                pdf_filename: pdfResult.filename
                            },
                            emailSettings.emailjsPublicKey
                        );
                        sentCount++;
                    } else {
                        throw new Error('EmailJS kütüphanesi hazır değil.');
                    }
                }

                await new Promise(res => setTimeout(res, 250));
            } catch (err) {
                console.warn(`Email gönderilemedi: ${r.email}`, err);
                failCount++;
            }
        }

        if (typeof logAction === 'function') {
            logAction('admin', 'Toplu Sınav Programı E-Posta Paylaşımı', `${sentCount} personele gönderim anından sonraki ${pdfResult.examCount} sınavı içeren sınav programı PDF eki ile iletildi.`);
        }

        if (typeof showToast === 'function') {
            showToast(`✓ ${sentCount} kişiye güncel sınav programı ve bildirimler başarıyla gönderildi!`, 'success');
        }

        closeShareScheduleEmailModal();
    } catch (e) {
        console.error('Toplu e-posta gönderiminde genel hata:', e);
        alert('E-posta gönderimi sırasında hata oluştu: ' + e.message);
    } finally {
        if (sendBtn) {
            sendBtn.disabled = false;
            sendBtn.textContent = '🚀 E-Postaları Gönder';
        }
        if (progressContainer) progressContainer.classList.add('hidden');
    }
}
window.sendScheduleShareDirectly = sendScheduleShareDirectly;
