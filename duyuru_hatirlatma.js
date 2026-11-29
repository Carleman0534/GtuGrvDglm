/* =====================================================================
   📢 DUYURU VE HATIRLATMA (duyuru_hatirlatma.js)
   Yönetici duyuru (broadcast) motoru ve 24 saat önce sınav hatırlatıcısı.
   app.js'ten taşındı (2026-11-29). app.js'ten hemen SONRA yüklenir; app.js ve
   logic.js'teki ortak yardımcıları (DB, formatTarih, showToast, logAction …) kullanır.
   ===================================================================== */

// ==========================================
// 1. SİSTEM URL VE ERİŞİM YARDIMCISI
// ==========================================

// ==========================================

// =========================================================================
// 📢 YÖNETİCİ MANUEL BİLDİRİM YAYINLAMA MOTORU (BROADCAST ENGINE)
// =========================================================================

window.openAdminBroadcastModal = function () {
    const modal = document.getElementById('modal-admin-broadcast-notification');
    if (!modal) return;

    // Personel listesi dropdown ve çoklu checkbox alanını doldur
    const select = document.getElementById('broadcast-staff-select');
    const checkList = document.getElementById('broadcast-staff-checkbox-list');

    if (DB && Array.isArray(DB.staff)) {
        const sortedStaff = DB.staff.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'tr'));
        
        if (select) {
            select.innerHTML = sortedStaff.map(s => 
                `<option value="${s.id}">${s.name} (${s.title || 'Arş. Gör.'})</option>`
            ).join('');
        }

        if (checkList) {
            checkList.innerHTML = sortedStaff.map(s => `
                <label class="broadcast-staff-checkbox-item" data-name="${(s.name || '').toLowerCase()}" style="display: flex; align-items: center; gap: 8px; padding: 6px 8px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; cursor: pointer; font-size: 0.78rem; color: #e2e8f0;">
                    <input type="checkbox" class="broadcast-staff-cb" value="${s.id}" onchange="updateBroadcastMultiCount()" style="width: 16px; height: 16px; accent-color: #38bdf8; cursor: pointer;">
                    <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${s.name}</span>
                </label>
            `).join('');
            if (typeof updateBroadcastMultiCount === 'function') updateBroadcastMultiCount();
        }
    }

    window.renderPushStatusPanel();

    // İlk açılışta hedef durumunu ve canlı önizlemeyi güncelle
    window.handleBroadcastTargetChange();
    window.updateBroadcastPreview();
    window.renderAdminBroadcastHistory();

    modal.classList.remove('hidden');
};

window.closeAdminBroadcastModal = function () {
    const modal = document.getElementById('modal-admin-broadcast-notification');
    if (modal) modal.classList.add('hidden');
};

window.handleBroadcastTargetChange = function () {
    const val = document.getElementById('broadcast-target-select')?.value;
    const singleGroup = document.getElementById('broadcast-single-staff-group');
    const multiGroup = document.getElementById('broadcast-multi-staff-group');
    const hintAll = document.getElementById('broadcast-hint-all');

    if (singleGroup) {
        if (val === 'single') singleGroup.classList.remove('hidden');
        else singleGroup.classList.add('hidden');
    }

    if (multiGroup) {
        if (val === 'manual_multi') multiGroup.classList.remove('hidden');
        else multiGroup.classList.add('hidden');
    }

    if (hintAll) {
        if (val === 'all') hintAll.classList.remove('hidden');
        else hintAll.classList.add('hidden');
    }

    window.updateBroadcastPreview();
    window.updateBroadcastSendLabel();
};

// Gönder düğmesinin yazısı seçilen hedefi gösterir (eskiden her durumda "Herkese Gönder" yazıyordu;
// gönderim aslında seçilen hedefe yapılıyordu)
window.updateBroadcastSendLabel = function () {
    const label = document.getElementById('btn-broadcast-send-label');
    if (!label) return;
    const val = document.getElementById('broadcast-target-select')?.value || 'all';
    let metin = 'Bildirimi Gönder';
    if (val === 'all') metin = 'Bildirimi HERKESE Gönder';
    else if (val === 'tomorrow_only') metin = 'Yarın Sınavı Olanlara Gönder';
    else if (val === 'single') {
        const sel = document.getElementById('broadcast-staff-select');
        const ad = sel && sel.selectedOptions && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.replace(/\s*\(.*\)\s*$/, '') : '';
        metin = ad ? `${ad} Kişisine Gönder` : 'Seçilen Kişiye Gönder';
    } else if (val === 'manual_multi') {
        const n = document.querySelectorAll('.broadcast-staff-cb:checked').length;
        metin = n ? `Seçilen ${n} Kişiye Gönder` : 'Önce Kişi Seçin';
    }
    label.textContent = metin;
};

window.selectAllBroadcastStaff = function (select) {
    const cbs = document.querySelectorAll('.broadcast-staff-cb');
    cbs.forEach(cb => {
        const item = cb.closest('.broadcast-staff-checkbox-item');
        if (!item || item.style.display !== 'none') {
            cb.checked = select;
        }
    });
    window.updateBroadcastMultiCount();
};

window.updateBroadcastMultiCount = function () {
    const countSpan = document.getElementById('broadcast-multi-count');
    const checked = document.querySelectorAll('.broadcast-staff-cb:checked').length;
    if (countSpan) countSpan.textContent = checked.toString();
    if (typeof window.updateBroadcastSendLabel === 'function') window.updateBroadcastSendLabel();
};

window.filterBroadcastStaffList = function (query) {
    const q = (query || '').toLowerCase().trim();
    const items = document.querySelectorAll('.broadcast-staff-checkbox-item');
    items.forEach(it => {
        const name = it.getAttribute('data-name') || '';
        if (!q || name.includes(q)) {
            it.style.display = 'flex';
        } else {
            it.style.display = 'none';
        }
    });
};

window.applyBroadcastPreset = function (presetKey) {
    const presets = {
        urgent_exam: {
            title: '🚨 [Acil] Sınav Görevi Duyurusu',
            message: 'Değerli hocalarımız, lütfen sınav görev yerlerinizi ve saatlerinizi acilen kontrol ediniz. Mazereti olanların ivedilikle bildirmesi rica olunur.',
            priority: 'urgent'
        },
        room_change: {
            title: '📍 [Duyuru] Sınav Salon Değişikliği',
            message: 'Bazı sınavların dersliklerinde güncelleme yapılmıştır. Lütfen profilinizdeki güncel salon numaralarını kontrol ediniz.',
            priority: 'normal'
        },
        time_change: {
            title: '⏰ [Önemli] Sınav Saati Güncellemesi',
            message: 'Sınav takvimindeki bazı saatlerde değişiklik olmuştur. Güncel sınav başlama saatleri sisteme işlenmiştir.',
            priority: 'urgent'
        },
        schedule_ready: {
            title: '✅ Sınav Görev Dağılımı İlan Edildi',
            message: 'Dönem sınav gözetmenlik görev dağılımı tamamlanmış ve yayına alınmıştır. Profilinizden görevlerinizi inceleyebilirsiniz.',
            priority: 'normal'
        },
        general_reminder: {
            title: '📢 Genel Hatırlatma & Duyuru',
            message: 'Sınavlara katılım esnasında tutanak ve evrak teslimine özen gösterilmesi rica olunur. Başarılar dileriz.',
            priority: 'normal'
        }
    };

    const p = presets[presetKey];
    if (!p) return;

    const titleInput = document.getElementById('broadcast-title-input');
    const msgInput = document.getElementById('broadcast-message-input');
    const prioritySelect = document.getElementById('broadcast-priority-select');

    if (titleInput) titleInput.value = p.title;
    if (msgInput) msgInput.value = p.message;
    if (prioritySelect) prioritySelect.value = p.priority;

    window.updateBroadcastPreview();
    if (typeof showToast === 'function') {
        showToast('⚡ Şablon uygulandı, göndermeden önce düzenleyebilirsiniz.', 'info');
    }
};

window.updateBroadcastPreview = function () {
    const titleVal = document.getElementById('broadcast-title-input')?.value || '';
    const msgVal = document.getElementById('broadcast-message-input')?.value || '';
    const priority = document.getElementById('broadcast-priority-select')?.value || 'normal';

    const pTitle = document.getElementById('preview-notif-title');
    const pMsg = document.getElementById('preview-notif-message');
    const pBadge = document.getElementById('preview-priority-badge');
    const charCount = document.getElementById('broadcast-char-count');

    if (charCount) charCount.textContent = `${msgVal.length} / 300`;

    if (pTitle) {
        pTitle.textContent = titleVal.trim() ? titleVal : '📢 [Duyuru Başlığı]';
    }

    if (pMsg) {
        pMsg.textContent = msgVal.trim() ? msgVal : 'Mesajınızı yazdıkça burada canlı olarak nasıl görüneceğini inceleyebilirsiniz.';
    }

    if (pBadge) {
        if (priority === 'urgent') {
            pBadge.textContent = '🚨 Acil';
            pBadge.style.background = 'rgba(239, 68, 68, 0.25)';
            pBadge.style.color = '#f87171';
        } else if (priority === 'info') {
            pBadge.textContent = 'ℹ️ Bilgi';
            pBadge.style.background = 'rgba(148, 163, 184, 0.25)';
            pBadge.style.color = '#cbd5e1';
        } else {
            pBadge.textContent = '📢 Normal';
            pBadge.style.background = 'rgba(56, 189, 248, 0.25)';
            pBadge.style.color = '#38bdf8';
        }
    }
};

window.testAdminBroadcastOnSelf = function () {
    const title = document.getElementById('broadcast-title-input')?.value?.trim();
    const msg = document.getElementById('broadcast-message-input')?.value?.trim();
    const priority = document.getElementById('broadcast-priority-select')?.value || 'normal';

    if (!title || !msg) {
        alert('Lütfen test etmeden önce başlık ve mesaj alanını doldurunuz.');
        return;
    }

    if (typeof window.dispatchLocalNotification === 'function') {
        if (priority === 'urgent' && 'vibrate' in navigator) {
            try { navigator.vibrate([200, 100, 200]); } catch (e) {}
        }
        window.dispatchLocalNotification(
            `[🧪 KENDİ TESTİNİZ] ${title}`,
            msg,
            `test_self_${Date.now()}`,
            { priority: priority }
        );
    }

    if (typeof showToast === 'function') {
        showToast('🧪 Test bildirimi başarıyla cihazınıza gönderildi! Kilit ekranınızı veya bildirim çubuğunu kontrol edebilirsiniz.', 'success');
    }
};

window.sendAdminBroadcastNotification = async function () {
    const title = document.getElementById('broadcast-title-input')?.value?.trim();
    const msg = document.getElementById('broadcast-message-input')?.value?.trim();
    const priority = document.getElementById('broadcast-priority-select')?.value || 'normal';
    const targetType = document.getElementById('broadcast-target-select')?.value || 'all';
    const pushEnabled = document.getElementById('broadcast-push-enabled')?.checked !== false;

    if (!title || title.length < 3) {
        alert('Lütfen en az 3 karakterden oluşan bir bildirim başlığı giriniz.');
        return;
    }

    if (!msg || msg.length < 5) {
        alert('Lütfen en az 5 karakterden oluşan bir bildirim mesajı giriniz.');
        return;
    }

    let targetValue = 'all';
    let targetLabel = 'HERKES (uygulamayı kullanan tüm kişiler)';
    let frozenIds = null;

    if (targetType === 'tomorrow_only') {
        // Hedef, gönderim anında dondurulur: duyuru sonraki günlerde başka kişilere kaymasın
        targetValue = 'tomorrow_only';
        frozenIds = window.BildirimKurallari.duyuruHedefleri(DB, { target: 'tomorrow_only', createdAt: new Date().toISOString() });
        if (!frozenIds.length) {
            alert('Yarın sınavı olan gözetmen bulunamadı. Bildirim gönderilmedi.');
            return;
        }
        targetLabel = `Yarın sınavı olan ${frozenIds.length} kişi`;
    } else if (targetType === 'single') {
        const staffId = document.getElementById('broadcast-staff-select')?.value;
        if (!staffId) {
            alert('Lütfen bir personel seçiniz.');
            return;
        }
        targetValue = staffId;
        const staffObj = (DB.staff || []).find(s => String(s.id) === String(staffId));
        targetLabel = staffObj ? staffObj.name : 'Seçilen Personel';
    } else if (targetType === 'manual_multi') {
        const checkedCbs = document.querySelectorAll('.broadcast-staff-cb:checked');
        const selectedIds = Array.from(checkedCbs).map(cb => cb.value);
        if (selectedIds.length === 0) {
            alert('Lütfen listeden en az bir personel seçiniz.');
            return;
        }
        targetValue = selectedIds;
        targetLabel = `Seçilen ${selectedIds.length} kişi`;
    }

    const draft = { target: targetValue, hedefIdleri: frozenIds || undefined, createdAt: new Date().toISOString() };
    const ozet = window.broadcastTargetSummary(draft);
    const kisiSatiri = ozet.ids ? `\nKişiler: ${ozet.names.join(', ')}` : '';
    const cihazSatiri = ozet.ids
        ? `\n📱 Telefonu kapalıyken bildirim alabilecek: ${ozet.withDevice}/${ozet.ids.length} kişi (diğerleri uygulamayı açınca görür)`
        : '\n⚠️ Bu bildirim uygulamayı kullanan HERKESE gider.';
    const confirmMsg = `📢 BİLDİRİM GÖNDERİM ONAYI

Başlık: "${title}"
Hedef: ${targetLabel}${kisiSatiri}
Öncelik: ${priority.toUpperCase()}
Cihaz Bildirimi: ${pushEnabled ? 'Açık' : 'Kapalı'}${cihazSatiri}

Yalnızca hedefteki kişiler görür. Devam edilsin mi?`;
    if (!confirm(confirmMsg)) return;

    // Yeni broadcast nesnesi oluştur
    const newBroadcast = {
        id: 'bc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
        title: title,
        message: msg,
        priority: priority,
        target: targetValue,
        pushToDevice: pushEnabled,
        senderName: 'Yönetici',
        senderRole: 'admin',
        createdAt: draft.createdAt,
        timestamp: Date.now()
    };
    if (frozenIds) newBroadcast.hedefIdleri = frozenIds;

    if (!DB.adminBroadcasts) DB.adminBroadcasts = [];
    DB.adminBroadcasts.unshift(newBroadcast);

    // Kendi cihazında mükerrer tetiklenmemesi için teslim edildi mühürü vur
    localStorage.setItem(`gtu_bc_delivered_${newBroadcast.id}`, Date.now().toString());

    // Gönderenin telefonunda yalnızca kendisi de hedefteyse göster. Önceden her gönderimde
    // yöneticinin kendi telefonunda da çıkıyordu; bu, bildirimin herkese gittiği izlenimini veriyordu.
    const senderDeviceId = typeof getDeviceStaffId === 'function' ? getDeviceStaffId() : null;
    const senderIsTarget = window.BildirimKurallari.duyuruHedefMi(DB, newBroadcast, senderDeviceId);
    if (pushEnabled && senderIsTarget && typeof window.dispatchLocalNotification === 'function') {
        window.dispatchLocalNotification(
            title,
            msg,
            `bc_${newBroadcast.id}`,
            { broadcastId: newBroadcast.id, priority: priority }
        );
    }

    // Buluta (Firebase RTDB) ve Yerel Önbelleğe Kaydet
    try {
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof window.saveToBackend === 'function') {
            await window.saveToBackend();
        }
    } catch (err) {
        console.error('Broadcast kayıt hatası:', err);
    }

    // UI'ları güncelle
    if (typeof updateNotifBadge === 'function') updateNotifBadge();
    if (typeof renderNotifications === 'function') renderNotifications();
    window.renderAdminBroadcastHistory();

    if (typeof showToast === 'function') {
        showToast(ozet.ids
            ? `🚀 Bildirim yalnızca ${ozet.ids.length} kişiye gönderildi: ${ozet.names.slice(0, 4).join(', ')}${ozet.names.length > 4 ? '…' : ''}`
            : '🚀 Bildirim herkese yayınlandı.', 'success');
    }

    // Inputları sıfırla ve modalı kapat
    const titleInput = document.getElementById('broadcast-title-input');
    const msgInput = document.getElementById('broadcast-message-input');
    if (titleInput) titleInput.value = '';
    if (msgInput) msgInput.value = '';
    window.updateBroadcastPreview();

    window.closeAdminBroadcastModal();
};

window.deleteAdminBroadcast = async function (broadcastId) {
    if (!broadcastId) return;
    if (!confirm('Bu bildirimi yayından kaldırmak istediğinize emin misiniz?')) return;

    if (!DB.adminBroadcasts) return;
    DB.adminBroadcasts = DB.adminBroadcasts.filter(b => b.id !== broadcastId);

    try {
        if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
        if (typeof window.saveToBackend === 'function') {
            await window.saveToBackend();
        }
    } catch (err) {
        console.error('Broadcast silme hatası:', err);
    }

    if (typeof updateNotifBadge === 'function') updateNotifBadge();
    if (typeof renderNotifications === 'function') renderNotifications();
    window.renderAdminBroadcastHistory();

    if (typeof showToast === 'function') {
        showToast('🗑️ Bildirim yayından kaldırıldı.', 'info');
    }
};

/**
 * Telefon bildirimi (Web Push) durumu: kimin telefonu kayıtlı, kimin değil.
 * Kayıt, kişi uygulamada kendi adını seçip bildirim izni verdiğinde DB.pushAbonelikleri[id] altına yazılır.
 */
window.getPushStatusList = function () {
    const subs = (DB && DB.pushAbonelikleri) || {};
    const listOf = (id) => { const l = subs[id]; return (Array.isArray(l) ? l : (l && typeof l === 'object' ? Object.values(l) : [])).filter(s => s && s.endpoint); };
    const acik = [], kapali = [];
    (DB.staff || []).filter(Boolean).forEach(s => {
        const cihazlar = listOf(s.id);
        if (cihazlar.length) {
            const son = cihazlar.map(c => Date.parse(c.eklendi) || 0).reduce((a, b) => Math.max(a, b), 0);
            acik.push({ id: String(s.id), name: s.name, cihazlar: [...new Set(cihazlar.map(c => c.cihaz || 'Cihaz'))], son });
        } else {
            kapali.push({ id: String(s.id), name: s.name });
        }
    });
    const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'tr');
    return { acik: acik.sort(byName), kapali: kapali.sort(byName) };
};

window.renderPushStatusPanel = function () {
    const body = document.getElementById('push-status-body');
    const summary = document.getElementById('push-status-summary');
    if (!body) return;
    const { acik, kapali } = window.getPushStatusList();
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    if (summary) summary.innerHTML = `<b class="push-ok">${acik.length} açık</b> · <b class="push-off">${kapali.length} kapalı</b>`;
    const tarih = (ms) => ms ? new Date(ms).toLocaleDateString('tr-TR') : '';
    body.innerHTML = `
        <p class="push-status-note">Kapalı olanlar bildirimleri ancak uygulamayı açtıklarında görür; telefonlarına anlık bildirim gitmez.
        Açmak için kişinin uygulamada kendi adını seçip <b>🔔 Bildirimleri Aç</b> ile izin vermesi gerekir.</p>
        <div class="push-status-cols">
            <div>
                <div class="push-status-head push-off">🔕 Kapalı (${kapali.length})</div>
                <ul class="push-status-list">${kapali.map(p => `<li>${esc(p.name)}</li>`).join('') || '<li class="muted">Herkesin telefonu kayıtlı 🎉</li>'}</ul>
            </div>
            <div>
                <div class="push-status-head push-ok">🔔 Açık (${acik.length})</div>
                <ul class="push-status-list">${acik.map(p => `<li>${esc(p.name)} <span class="muted">${esc(p.cihazlar.join(', '))}${p.son ? ' · ' + tarih(p.son) : ''}</span></li>`).join('') || '<li class="muted">Henüz kimse yok</li>'}</ul>
            </div>
        </div>
        ${kapali.length ? `<button type="button" class="push-status-btn" onclick="selectPushOffStaff()">👥 Kapalı olanları alıcı olarak seç</button>
        <button type="button" class="push-status-btn" onclick="fillPushReminderTemplate()">✍️ İzin açma hatırlatması yaz</button>` : ''}
    `;
};

/** Bildirimi kapalı olanları "Seçtiğim Kişilere" listesinde işaretler */
window.selectPushOffStaff = function () {
    const off = new Set(window.getPushStatusList().kapali.map(p => p.id));
    const sel = document.getElementById('broadcast-target-select');
    if (sel) { sel.value = 'manual_multi'; window.handleBroadcastTargetChange(); }
    document.querySelectorAll('.broadcast-staff-cb').forEach(cb => { cb.checked = off.has(String(cb.value)); });
    window.updateBroadcastMultiCount();
    if (typeof showToast === 'function') showToast(`👥 Telefon bildirimi kapalı ${off.size} kişi seçildi.`, 'info');
};

window.fillPushReminderTemplate = function () {
    const t = document.getElementById('broadcast-title-input');
    const m = document.getElementById('broadcast-message-input');
    if (t) t.value = '🔔 Telefon bildirimlerini açın';
    if (m) m.value = 'Sınav görevleriniz ve süre onayları için telefon bildirimlerini açmanız gerekiyor. Uygulamada kendi adınızı seçip "🔔 Bildirimleri Aç" düğmesine dokunun ve izin verin. iPhone kullanıyorsanız önce siteyi Ana Ekrana ekleyin.';
    window.updateBroadcastPreview();
    window.selectPushOffStaff();
};

/** Duyurunun kime gideceği: {ids|null(herkes), names, withDevice(telefonu kayıtlı kişi sayısı)} */
window.broadcastTargetSummary = function (bc) {
    const ids = window.BildirimKurallari.duyuruHedefleri(DB, bc);
    if (ids === null) return { ids: null, names: [], withDevice: 0 };
    const staff = DB.staff || [];
    const names = ids.map(id => { const s = staff.find(x => String(x.id) === String(id)); return s ? s.name : `#${id}`; });
    const subs = DB.pushAbonelikleri || {};
    const withDevice = ids.filter(id => { const l = subs[id]; return Array.isArray(l) ? l.length > 0 : !!(l && Object.keys(l).length); }).length;
    return { ids, names, withDevice };
};

window.renderAdminBroadcastHistory = function () {
    const list = document.getElementById('broadcast-history-list');
    const countSpan = document.getElementById('broadcast-history-count');
    if (!list) return;

    const broadcasts = (DB && Array.isArray(DB.adminBroadcasts)) ? DB.adminBroadcasts : [];
    if (countSpan) countSpan.textContent = broadcasts.length;

    if (broadcasts.length === 0) {
        list.innerHTML = `<div style="text-align:center; padding:1rem; color:var(--text-muted); font-size:0.8rem;">Henüz gönderilmiş manuel bir bildirim bulunmuyor.</div>`;
        return;
    }

    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    list.innerHTML = broadcasts.map(bc => {
        const timeStr = new Date(bc.createdAt || bc.timestamp).toLocaleString('tr-TR');
        const ozet = window.broadcastTargetSummary(bc);
        let targetText = '👥 Herkes';
        if (ozet.ids) {
            const onek = bc.target === 'tomorrow_only' ? '📅 Yarın sınavı olanlar: ' : '🎯 ';
            const adlar = ozet.names.length > 3 ? `${ozet.names.slice(0, 3).join(', ')} +${ozet.names.length - 3}` : ozet.names.join(', ');
            targetText = `<span title="${esc(ozet.names.join(', '))}">${onek}${esc(adlar || 'kimse')}</span>`;
        }

        const prioBadge = bc.priority === 'urgent' ? 
            `<span style="background:rgba(239,68,68,0.25); color:#f87171; font-size:0.68rem; padding:1px 6px; border-radius:4px; font-weight:700;">🚨 ACİL</span>` : 
            `<span style="background:rgba(56,189,248,0.2); color:#38bdf8; font-size:0.68rem; padding:1px 6px; border-radius:4px; font-weight:700;">📢 NORMAL</span>`;

        return `
            <div style="background:rgba(15,23,42,0.6); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:0.75rem 0.9rem; display:flex; align-items:flex-start; justify-content:space-between; gap:10px;">
                <div style="flex:1; min-width:0;">
                    <div style="display:flex; align-items:center; gap:8px; margin-bottom:3px; flex-wrap:wrap;">
                        <span style="font-weight:800; font-size:0.86rem; color:#fff;">${esc(bc.title)}</span>
                        ${prioBadge}
                        <span style="font-size:0.72rem; color:#94a3b8;">${targetText}</span>
                    </div>
                    <div style="font-size:0.8rem; color:#cbd5e1; line-height:1.35; margin-bottom:4px;">${esc(bc.message)}</div>
                    <div style="font-size:0.68rem; color:var(--text-muted);">🕒 Gönderilme: ${timeStr}</div>
                </div>
                <button type="button" onclick="deleteAdminBroadcast('${bc.id}')" title="Bu bildirimi sil / yayından kaldır" style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#f87171; border-radius:8px; padding:4px 8px; font-size:0.78rem; cursor:pointer;">
                    🗑️ Sil
                </button>
            </div>
        `;
    }).join('');
};

// 2. 24 SAAT ÖNCESİ SINAV HATIRLATICI (MODEL 2)
// ==========================================
window.openTomorrowReminderModal = function() {
    const modal = document.getElementById('modal-reminder-tomorrow');
    if (!modal) return;
    
    // Varsayilan: Yarinin tarihi
    const tomorrow = new Date(Date.now() + 86400000);
    const dateStr = tomorrow.toISOString().split('T')[0];
    const dateInput = document.getElementById('reminder-target-date');
    if (dateInput) {
        dateInput.value = dateStr;
    }
    
    window.renderTomorrowReminderData();
    modal.classList.remove('hidden');
};

window.setReminderDateOffset = function(daysOffset) {
    const target = new Date(Date.now() + daysOffset * 86400000);
    const dateStr = target.toISOString().split('T')[0];
    const dateInput = document.getElementById('reminder-target-date');
    if (dateInput) {
        dateInput.value = dateStr;
    }
    window.renderTomorrowReminderData();
};

window.renderTomorrowReminderData = function() {
    const targetDate = document.getElementById('reminder-target-date')?.value;
    const tbody = document.getElementById('reminder-staff-tbody');
    const badge = document.getElementById('reminder-stat-badge');
    const selectedCountSpan = document.getElementById('reminder-selected-count');
    const selectAllChk = document.getElementById('reminder-select-all');
    
    if (!targetDate || !tbody) return;

    // Seçilen tarihteki sinavlar
    const examsOnDate = (DB.exams || []).filter(e => e.date === targetDate);
    
    // Görevli bazli gruplama
    const staffDutyMap = new Map(); // staffId -> { staff, exams: [] }
    examsOnDate.forEach(exam => {
        const pIds = (exam.proctorIds && exam.proctorIds.length > 0) ? exam.proctorIds : (exam.proctorId ? [exam.proctorId] : []);
        pIds.forEach(pId => {
            const staff = (DB.staff || []).find(s => String(s.id) === String(pId));
            if (staff) {
                if (!staffDutyMap.has(staff.id)) {
                    staffDutyMap.set(staff.id, { staff, exams: [] });
                }
                staffDutyMap.get(staff.id).exams.push(exam);
            }
        });
    });

    const totalStaffCount = staffDutyMap.size;
    if (badge) {
        badge.innerHTML = `📋 <strong>${examsOnDate.length}</strong> Sinav &nbsp;|&nbsp; 👥 <strong>${totalStaffCount}</strong> Görevli Personel`;
    }

    if (totalStaffCount === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="4" style="text-align: center; color: #94a3b8; padding: 30px;">
                    📅 <strong>${formatTarih(targetDate)}</strong> tarihinde planlanmiş herhangi bir gözetmenlik görevi bulunamadi.
                </td>
            </tr>
        `;
        if (selectedCountSpan) selectedCountSpan.textContent = '0 personel seçildi';
        if (selectAllChk) selectAllChk.checked = false;
        return;
    }

    const sortedEntries = Array.from(staffDutyMap.values()).sort((a,b) => a.staff.name.localeCompare(b.staff.name, 'tr'));

    let html = '';
    sortedEntries.forEach(entry => {
        const s = entry.staff;
        const examsHtml = entry.exams.map(e => `
            <div style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 4px 8px; margin-bottom: 4px; font-size: 0.8rem; display: flex; justify-content: space-between; align-items: center;">
                <span>🕐 <strong>${e.time}</strong> - ${e.name} ${e.location ? `(${e.location})` : ''}</span>
                <span style="color: #94a3b8; font-size: 0.75rem;">${e.duration || 60} dk</span>
            </div>
        `).join('');

        html += `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="text-align: center; vertical-align: middle;">
                    <input type="checkbox" class="reminder-staff-check" data-staff-id="${s.id}" checked onchange="window.updateReminderSelectedCount()">
                </td>
                <td style="vertical-align: middle;">
                    <div style="font-weight: 600; font-size: 0.85rem; color: #f1f5f9;">${s.name}</div>
                    <div style="font-size: 0.75rem; color: #94a3b8;">${entry.exams.length} Görev</div>
                </td>
                <td style="vertical-align: middle; font-size: 0.8rem; color: #cbd5e1;">
                    ${s.email || '<span style="color:#ef4444; font-size:0.75rem;">E-posta Yok</span>'}
                </td>
                <td style="vertical-align: middle;">
                    <div style="display: flex; flex-direction: column; gap: 2px;">
                        ${examsHtml}
                    </div>
                    <div style="margin-top: 4px; text-align: right;">
                        <button type="button" class="btn-secondary" style="font-size: 0.7rem; padding: 2px 8px; background: rgba(2,132,199,0.15); color: #38bdf8; border-color: rgba(2,132,199,0.3);" onclick="window.sendSingleStaffReminderOutlook(${s.id}, '${targetDate}')">
                            ✉️ Bireysel Outlook Taslaği Aç
                        </button>
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    if (selectAllChk) selectAllChk.checked = true;
    window.updateReminderSelectedCount();
};

window.toggleAllReminderStaff = function(checked) {
    document.querySelectorAll('.reminder-staff-check').forEach(chk => {
        chk.checked = checked;
    });
    window.updateReminderSelectedCount();
};

window.updateReminderSelectedCount = function() {
    const selected = document.querySelectorAll('.reminder-staff-check:checked').length;
    const total = document.querySelectorAll('.reminder-staff-check').length;
    const span = document.getElementById('reminder-selected-count');
    if (span) {
        span.textContent = `${selected} / ${total} personel seçildi`;
    }
};

window.sendSingleStaffReminderOutlook = function(staffId, targetDate) {
    const staff = (DB.staff || []).find(s => String(s.id) === String(staffId));
    if (!staff) return;

    const examsOnDate = (DB.exams || []).filter(e => {
        if (e.date !== targetDate) return false;
        if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, staff.id);
        return (e.proctorIds || [e.proctorId]).map(String).includes(String(staff.id));
    });

    if (examsOnDate.length === 0) {
        alert("Bu personele ait seçilen tarihte görev bulunamadi.");
        return;
    }

    const siteUrl = getSystemUrl();
    const formattedDate = new Date(targetDate).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    
    let dutiesText = '';
    examsOnDate.forEach((e, idx) => {
        dutiesText += `${idx + 1}. Saat: ${e.time} | Ders: ${e.name} | Derslik: ${e.location || 'Derslik Belirtilmedi'} | Süre: ${e.duration || 60} dk\n`;
    });

    const subject = encodeURIComponent(`⏰ Sinav Görevi Hatirlatmasi (${formattedDate}) - Gebze Teknik Üniversitesi`);
    const body = encodeURIComponent(
`Sayin ${staff.name},

${formattedDate} tarihinde Üniversitemizde görevli olduğunuz sinav(lar) aşağida bilgilerinize sunulmuştur:

${dutiesText}
⚠️ ÖNEMLİ NOTLAR:
1. Sinav salonunda sinav başlama saatinden en az 15 dakika önce hazir bulunmaniz ve sinav tutanaklarini teslim almaniz rica olunur.
2. Kişisel sinav takviminize, mazeret bildirimlerinize ve gözetmenlik portalina aşağidaki bağlantidan doğrudan erişebilirsiniz:
👉 Sinav Sistemi: ${siteUrl}

İyi çalişmalar ve başarilar dileriz.

Gebze Teknik Üniversitesi
Sinav ve Gözetmenlik Koordinatörlüğü`
    );

    const mailtoUrl = `mailto:${staff.email || ''}?subject=${subject}&body=${body}`;
    window.location.href = mailtoUrl;
};

window.sendTomorrowRemindersViaOutlook = function() {
    const targetDate = document.getElementById('reminder-target-date')?.value;
    if (!targetDate) return;

    const checkedBoxes = Array.from(document.querySelectorAll('.reminder-staff-check:checked'));
    if (checkedBoxes.length === 0) {
        alert("Lütfen hatirlatma göndermek istediğiniz en az bir personeli seçin.");
        return;
    }

    const selectedStaffIds = checkedBoxes.map(chk => chk.dataset.staffId);
    const emails = [];
    selectedStaffIds.forEach(id => {
        const s = (DB.staff || []).find(st => String(st.id) === String(id));
        if (s && s.email && s.email.includes('@')) {
            emails.push(s.email.trim());
        }
    });

    const siteUrl = getSystemUrl();
    const formattedDate = new Date(targetDate).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    const subject = encodeURIComponent(`⏰ Sinav Görevi Hatirlatmasi (${formattedDate}) - GTÜ`);
    const bodyText = 
`Sayin Hocalarimiz ve Araştirma Görevlilerimiz,

${formattedDate} tarihinde gerçekleştirilecek sinavlarda gözetmenlik göreviniz bulunmaktadir.

Lütfen sinav başlama saatinden en az 15 dakika önce ilgili sinav salonunda hazir bulunarak sinav tutanaklarini teslim aliniz.

Detayli kişisel sinav takviminize, görevli olduğunuz salonlara ve takas taleplerine aşağidaki bağlanti üzerinden erişebilirsiniz:
👉 Sinav Portali: ${siteUrl}

İyi çalişmalar dileriz.

Gebze Teknik Üniversitesi
Sinav Koordinatörlüğü`;

    if (navigator.clipboard) {
        navigator.clipboard.writeText(bodyText).catch(() => {});
    }

    const body = encodeURIComponent(bodyText);
    const bccList = emails.join(';');
    const mailtoUrl = `mailto:?bcc=${bccList}&subject=${subject}&body=${body}`;

    if (typeof showToast === 'function') {
        showToast(`📬 ${emails.length} personel için Outlook taslaği açiliyor... Metin panoya kopyalandi.`, 'success');
    }

    window.location.href = mailtoUrl;
};

window.sendTomorrowRemindersViaEmail = async function() {
    const targetDate = document.getElementById('reminder-target-date')?.value;
    if (!targetDate) return;

    const checkedBoxes = Array.from(document.querySelectorAll('.reminder-staff-check:checked'));
    if (checkedBoxes.length === 0) {
        alert("Lütfen hatirlatma göndermek istediğiniz en az bir personeli seçin.");
        return;
    }

    const emailSettings = DB.emailSettings || {};
    if (!emailSettings.enabled) {
        if (confirm("⚠️ Otomatik E-posta Servisi (EmailJS/SMTP) henüz aktif edilmemiş.\n\nOutlook üzerinden toplu mail taslaği açmak ister misiniz?")) {
            window.sendTomorrowRemindersViaOutlook();
        }
        return;
    }

    const siteUrl = getSystemUrl();
    const formattedDate = new Date(targetDate).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    let successCount = 0;
    let failCount = 0;

    for (const chk of checkedBoxes) {
        const sId = chk.dataset.staffId;
        const staff = (DB.staff || []).find(st => String(st.id) === String(sId));
        if (!staff || !staff.email) {
            failCount++;
            continue;
        }

        const exams = (DB.exams || []).filter(e => {
            if (e.date !== targetDate) return false;
            if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, staff.id);
            return (e.proctorIds || [e.proctorId]).map(String).includes(String(staff.id));
        });

        let dutyLines = exams.map(e => `• ${e.time} - ${e.name} (${e.location || 'Derslik Belirtilmedi'})`).join('\n');

        const message = 
`Sayin ${staff.name},

${formattedDate} tarihindeki sinav görevi hatirlatmaniz:
${dutyLines}

Sinav portalina erişmek ve takviminizi incelemek için: ${siteUrl}`;

        if (typeof sendSwapNotificationEmail === 'function') {
            const res = await sendSwapNotificationEmail({
                toStaffId: staff.id,
                toEmail: staff.email,
                subject: `⏰ Sinav Görevi Hatirlatmasi (${formattedDate})`,
                body: message,
                templateParams: {
                    to_name: staff.name,
                    site_url: siteUrl
                }
            });
            if (res.success) successCount++;
            else failCount++;
        }
    }

    if (typeof showToast === 'function') {
        showToast(`✅ ${successCount} personele hatirlatma gönderildi.${failCount > 0 ? ` (${failCount} e-posta iletilemedi)` : ''}`, 'success');
    } else {
        alert(`✅ ${successCount} personele hatirlatma e-postasi başariyla gönderildi.`);
    }
};

window.sendTomorrowRemindersViaWebhook = async function() {
    const targetDate = document.getElementById('reminder-target-date')?.value;
    if (!targetDate) return;

    const examsOnDate = (DB.exams || []).filter(e => e.date === targetDate);
    if (examsOnDate.length === 0) {
        alert("Seçilen tarihte duyurulacak herhangi bir sinav bulunamadi.");
        return;
    }

    const formattedDate = new Date(targetDate).toLocaleDateString('tr-TR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const siteUrl = getSystemUrl();

    const fields = examsOnDate.slice(0, 15).map(e => {
        const pNames = (e.proctorIds && e.proctorIds.length > 0)
            ? e.proctorIds.map(id => {
                const st = (DB.staff || []).find(s => String(s.id) === String(id));
                return st ? st.name : 'Bilinmeyen';
            }).join(', ')
            : (e.proctorName || 'Atanmadi');

        return {
            name: `📚 ${e.time} | ${e.name}`,
            value: `📍 **Yer:** ${e.location || 'Belirtilmedi'} | 🛡️ **Gözetmen:** ${pNames}`,
            inline: false
        };
    });

    if (typeof sendWebhookNotification === 'function') {
        const res = await sendWebhookNotification({
            title: `⏰ Sinav Hatirlatmasi: ${formattedDate}`,
            description: `Yarin gerçekleşecek olan toplam **${examsOnDate.length}** sinavin gözetmenlik ve salon görev dağilimi:`,
            fields: fields,
            color: 0xf59e0b,
            eventType: 'exam_reminder'
        });

        if (res.success) {
            if (typeof showToast === 'function') {
                showToast("📢 Webhook sinav hatirlatmasi başariyla paylaşildi!", "success");
            } else {
                alert("✓ Webhook bildirimi başariyla gönderildi!");
            }
        } else {
            alert("⚠️ Webhook gönderilemedi: " + (res.reason || res.error || 'Ayarlari kontrol edin'));
        }
    } else {
        alert("Webhook modülü bulunamadi.");
    }
};
