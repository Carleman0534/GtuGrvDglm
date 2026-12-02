/* =====================================================================
   ⚖️ ADALET SİMÜLATÖRÜ VE YÖNETİM ARAÇLARI (adalet_simulator.js)
   Adalet & Simülatör (Gini), geri alma, Excel raporu, hibrit tahmin ve CSV çıktısı.
   app.js'ten taşındı (2026-11-29). app.js'ten hemen SONRA yüklenir; app.js ve
   logic.js'teki ortak yardımcıları (DB, formatTarih, showToast, logAction …) kullanır.
   ===================================================================== */

// ==========================================
// ==========================================
// 3. YAPAY ZEKA DAĞITIM & ADALET SİMÜLATÖRÜ (GİNİ)
// ==========================================
window._currentFairnessMode = 'exam'; // 'exam' | 'non_exam' | 'all'
window._currentBarsViewMode = 'current'; // 'current' | 'target'
window._currentFairnessView = 'actions'; // 'actions' | 'scenario'
window._lastFairnessSimResult = null;

window.switchBarsViewMode = function(viewMode) {
    window._currentBarsViewMode = viewMode || 'current';
    const btnCur = document.getElementById('btn-bars-mode-current');
    const btnTgt = document.getElementById('btn-bars-mode-target');
    if (btnCur && btnTgt) {
        if (window._currentBarsViewMode === 'target') {
            btnTgt.style.background = '#10b981';
            btnTgt.style.color = '#ffffff';
            btnTgt.style.fontWeight = '700';
            btnCur.style.background = 'transparent';
            btnCur.style.color = '#94a3b8';
            btnCur.style.fontWeight = '600';
        } else {
            btnCur.style.background = '#0284c7';
            btnCur.style.color = '#ffffff';
            btnCur.style.fontWeight = '700';
            btnTgt.style.background = 'transparent';
            btnTgt.style.color = '#94a3b8';
            btnTgt.style.fontWeight = '600';
        }
    }
    window.renderFairnessMetricsUI();
};

window.switchFairnessView = function(view) {
    window._currentFairnessView = view || 'actions';
    const tabActions = document.getElementById('btn-view-fairness-actions');
    const tabScenario = document.getElementById('btn-view-fairness-scenario');
    const tabHybrid = document.getElementById('btn-view-fairness-hybrid');
    const contActions = document.getElementById('fairness-swaps-container');
    const contScenario = document.getElementById('fairness-target-scenario-container');
    const contHybrid = document.getElementById('fairness-hybrid-container');

    const resetTab = (tab) => {
        if (!tab) return;
        tab.style.background = 'transparent';
        tab.style.borderColor = 'rgba(255,255,255,0.1)';
        tab.style.color = '#94a3b8';
        tab.style.fontWeight = '600';
    };

    resetTab(tabActions);
    resetTab(tabScenario);
    resetTab(tabHybrid);

    if (contActions) contActions.classList.add('hidden');
    if (contScenario) contScenario.classList.add('hidden');
    if (contHybrid) contHybrid.classList.add('hidden');

    if (view === 'scenario') {
        if (tabScenario) {
            tabScenario.style.background = 'rgba(16,185,129,0.25)';
            tabScenario.style.borderColor = 'rgba(16,185,129,0.45)';
            tabScenario.style.color = '#34d399';
            tabScenario.style.fontWeight = '700';
        }
        if (contScenario) contScenario.classList.remove('hidden');
    } else if (view === 'hybrid') {
        if (tabHybrid) {
            tabHybrid.style.background = 'rgba(168,85,247,0.25)';
            tabHybrid.style.borderColor = 'rgba(168,85,247,0.45)';
            tabHybrid.style.color = '#d8b4fe';
            tabHybrid.style.fontWeight = '700';
        }
        if (contHybrid) {
            contHybrid.classList.remove('hidden');
            if (typeof simulateHybridFairnessWithForecast === 'function') {
                const hybridRes = simulateHybridFairnessWithForecast(window._currentFairnessMode || 'exam');
                if (typeof window.renderFairnessHybridPlan === 'function') {
                    window.renderFairnessHybridPlan(hybridRes);
                }
            }
        }
    } else {
        if (tabActions) {
            tabActions.style.background = 'rgba(14,165,233,0.25)';
            tabActions.style.borderColor = 'rgba(14,165,233,0.45)';
            tabActions.style.color = '#38bdf8';
            tabActions.style.fontWeight = '700';
        }
        if (contActions) contActions.classList.remove('hidden');
    }
};

window.switchFairnessMode = function(mode) {
    window._currentFairnessMode = mode || 'exam';
    window._lastFairnessSimResult = null;

    // Tab buton stillerini güncelle
    const tabs = [
        { id: 'fairness-tab-exam', mode: 'exam' },
        { id: 'fairness-tab-non-exam', mode: 'non_exam' },
        { id: 'fairness-tab-all', mode: 'all' }
    ];

    tabs.forEach(t => {
        const btn = document.getElementById(t.id);
        if (!btn) return;
        if (t.mode === window._currentFairnessMode) {
            btn.style.background = 'linear-gradient(135deg, #0284c7, #06b6d4)';
            btn.style.color = '#ffffff';
            btn.style.fontWeight = '700';
        } else {
            btn.style.background = 'transparent';
            btn.style.color = '#94a3b8';
            btn.style.fontWeight = '600';
        }
    });

    // Simülasyonu çalıştır (metrikleri ve çubuk grafiğini de kendi içinde yeniler)
    if (typeof window.runFairnessRebalanceSimulation === 'function') {
        window.runFairnessRebalanceSimulation();
    } else {
        window.renderFairnessMetricsUI();
    }
};

window.openFairnessSimulatorModal = function() {
    const modal = document.getElementById('modal-fairness-simulator');
    if (!modal) return;
    if (sessionStorage.getItem('isAdmin') !== 'true') {
        alert("⚠️ Adalet Simülatörü yalnızca Yönetici (Admin) girişiyle kullanılabilir.");
        return;
    }
    
    // Varsayılan olarak sınav gözetmenliği sekmesini aç ve önerileri derhal hazırla
    window.switchFairnessMode(window._currentFairnessMode || 'exam');
    window.switchFairnessView('actions');
    window.switchBarsViewMode('current');
    if (typeof window.checkFairnessUndoSnapshot === 'function') {
        window.checkFairnessUndoSnapshot();
    }
    modal.classList.remove('hidden');
};

window.renderFairnessMetricsUI = function() {
    if (typeof calculateFairnessMetrics !== 'function') return;
    
    const mode = window._currentFairnessMode || 'exam';
    const stats = calculateFairnessMetrics(DB.staff || [], mode);
    
    // Mod başlıkları güncellemesi
    const scoreTitleEl = document.getElementById('fairness-stat-score-title');
    const barsTitleEl = document.getElementById('fairness-bars-title');
    const simTitleEl = document.getElementById('fairness-sim-panel-title');

    if (scoreTitleEl) {
        if (mode === 'non_exam') scoreTitleEl.textContent = "Sınav Dışı Görev Adalet Skoru";
        else if (mode === 'all') scoreTitleEl.textContent = "Genel Adalet & Denge Skoru";
        else scoreTitleEl.textContent = "Sınav Gözetmenliği Adalet Skoru";
    }

    const isTargetMode = (window._currentBarsViewMode === 'target') && window._lastFairnessSimResult && Array.isArray(window._lastFairnessSimResult.simulatedStaff) && window._lastFairnessSimResult.simulatedStaff.length > 0;

    if (barsTitleEl) {
        if (isTargetMode) {
            barsTitleEl.textContent = "🌟 En İyi Senaryo (Olması Gereken Yük)";
        } else {
            if (mode === 'non_exam') barsTitleEl.textContent = "📋 Sınav Dışı Görev Yük Dağılımı";
            else if (mode === 'all') barsTitleEl.textContent = "🔄 Genel Toplam Yük Dağılımı";
            else barsTitleEl.textContent = "🎓 Sınav Gözetmenliği Yük Dağılımı";
        }
    }

    if (simTitleEl) {
        if (mode === 'non_exam') simTitleEl.textContent = "📋 Sınav Dışı Görev Dengeleme Simülatörü";
        else if (mode === 'all') simTitleEl.textContent = "🔄 Genel Dengeleme Simülatörü";
        else simTitleEl.textContent = "🎓 Sınav Gözetmenliği Dengeleme Simülatörü";
    }

    // Gini Kartı
    const giniEl = document.getElementById('fairness-stat-gini');
    const giniLabel = document.getElementById('fairness-stat-gini-label');
    if (giniEl) giniEl.textContent = stats.gini.toFixed(4);
    if (giniLabel) {
        if (stats.gini < 0.15) giniLabel.textContent = "🌟 Mükemmele Yakın Eşit Dağılım";
        else if (stats.gini < 0.25) giniLabel.textContent = "👍 Çok İyi ve Dengeli Dağılım";
        else if (stats.gini < 0.35) giniLabel.textContent = "⚖️ Kabul Edilebilir Dağılım";
        else giniLabel.textContent = "⚠️ Eşitsizlik Var (Dengeleme Önerilir)";
    }

    // Skor Kartı
    const scoreEl = document.getElementById('fairness-stat-score');
    if (scoreEl) {
        scoreEl.textContent = `%${stats.fairnessScore}`;
        if (stats.fairnessScore >= 85) scoreEl.style.color = '#10b981';
        else if (stats.fairnessScore >= 70) scoreEl.style.color = '#f59e0b';
        else scoreEl.style.color = '#ef4444';
    }

    // Standart Sapma Kartı
    const stdEl = document.getElementById('fairness-stat-stddev');
    const avgEl = document.getElementById('fairness-stat-avg');
    if (stdEl) stdEl.textContent = `${stats.stdDev} P.`;
    if (avgEl) avgEl.textContent = `Ortalama: ${stats.avg} Puan`;

    // Makas Kartı
    const rangeEl = document.getElementById('fairness-stat-range');
    const minmaxEl = document.getElementById('fairness-stat-minmax');
    if (rangeEl) rangeEl.textContent = `${stats.scoreRange} P.`;
    if (minmaxEl) minmaxEl.textContent = `Min: ${stats.minScore} | Max: ${stats.maxScore}`;

    // Benchmark
    const benchAvg = document.getElementById('fairness-benchmark-avg');
    if (benchAvg) benchAvg.textContent = `Hedef Ort: ${stats.avg} P.`;

    // Dağılım Çubuk Grafiği
    const barsContainer = document.getElementById('fairness-bars-container');
    if (!barsContainer) return;

    // Aktif gözetmen asistan havuzunu al (Mevcut veya En İyi Senaryo Hedef Durumu)
    const basePool = typeof getActiveProctorStaff === 'function' ? getActiveProctorStaff(DB.staff || []) : (DB.staff || []);
    const pool = isTargetMode ? window._lastFairnessSimResult.simulatedStaff : basePool;
    const effectiveAvg = isTargetMode ? window._lastFairnessSimResult.after.avg : stats.avg;
    
    function getScore(s) {
        if (mode === 'non_exam') return parseFloat((s.nonExamScore || 0).toFixed(2));
        if (mode === 'exam') return parseFloat((s.totalScore || 0).toFixed(2));
        return parseFloat(((s.totalScore || 0) + (s.nonExamScore || 0)).toFixed(2));
    }

    function getTaskCount(s) {
        if (mode === 'non_exam') return s.nonExamTaskCount || 0;
        if (mode === 'exam') return s.taskCount || 0;
        return (s.taskCount || 0) + (s.nonExamTaskCount || 0);
    }

    const staffList = pool.slice().sort((a, b) => getScore(b) - getScore(a));
    const maxScore = Math.max(...staffList.map(s => getScore(s)), 1);

    const safeEsc = (typeof window.escapeHtml === 'function') 
        ? window.escapeHtml 
        : (str => String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

    let barsHtml = '';
    staffList.forEach(s => {
        const score = getScore(s);
        const taskCount = getTaskCount(s);
        const diff = score - effectiveAvg;
        const pct = Math.min(100, Math.max(5, (score / maxScore) * 100));
        
        let barColor = 'linear-gradient(90deg, #0284c7, #38bdf8)';
        let badgeColor = '#38bdf8';
        let diffLabel = `±0.0`;

        if (isTargetMode) {
            barColor = 'linear-gradient(90deg, #059669, #10b981)';
            badgeColor = '#34d399';
            diffLabel = diff >= 0 ? `+${diff.toFixed(1)} P.` : `${diff.toFixed(1)} P.`;
        } else {
            if (diff > 1.5) {
                barColor = 'linear-gradient(90deg, #ea580c, #f97316)';
                badgeColor = '#fb923c';
                diffLabel = `+${diff.toFixed(1)} P.`;
            } else if (diff < -1.5) {
                barColor = 'linear-gradient(90deg, #6366f1, #818cf8)';
                badgeColor = '#a5b4fc';
                diffLabel = `${diff.toFixed(1)} P.`;
            } else {
                barColor = 'linear-gradient(90deg, #059669, #10b981)';
                badgeColor = '#34d399';
                diffLabel = diff >= 0 ? `+${diff.toFixed(1)}` : `${diff.toFixed(1)}`;
            }
        }

        let taskLabel = mode === 'non_exam' ? `${taskCount} Görev` : (mode === 'exam' ? `${taskCount} Sınav` : `${taskCount} Toplam`);
        if (isTargetMode) taskLabel += ' (Hedef)';

        barsHtml += `
            <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05); border-radius: 6px; padding: 6px 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; font-size: 0.8rem;">
                    <span style="font-weight: 600; color: #f1f5f9;">${safeEsc(s.name)} <span style="font-size:0.7rem; color:#94a3b8;">(${taskLabel})</span></span>
                    <span style="font-weight: 700; color: ${badgeColor};">${score.toFixed(1)} P. <small style="font-weight:normal; opacity:0.8;">(${diffLabel})</small></span>
                </div>
                <div style="height: 6px; background: rgba(0,0,0,0.4); border-radius: 3px; overflow: hidden;">
                    <div style="height: 100%; width: ${pct}%; background: ${barColor}; border-radius: 3px; transition: width 0.4s ease;"></div>
                </div>
            </div>
        `;
    });

    barsContainer.innerHTML = barsHtml;
};

/**
 * Simülatörden uygulanan / teklif edilen değişiklikler için kişiye özel bildirim.
 * Her kişiye tek bir duyuru (kendi değişikliklerini listeleyen) gider: uygulama içi bildirim paneli,
 * uygulama açılınca cihaz bildirimi ve telefona anlık bildirim (yalnızca 09:00–19:00).
 */
function notifyFairnessChanges(applied, offered) {
    const fmt = (d) => (typeof window.formatTarih === 'function' ? window.formatTarih(d) : d);
    const ex = (o) => `"${o.name}" (${fmt(o.date)} ${o.time}${o.location && o.location !== '-' ? ', ' + o.location : ''})`;
    const lines = {};   // staffId -> [satır]
    const add = (id, text) => { const k = String(id); (lines[k] = lines[k] || []).push(text); };
    // Profil uyarıları ("Tamam, gördüm" denene kadar durur): yönetici kararıyla görevi değişenler
    if (typeof window.adaletUyarilari === 'function') {
        const sinav = (id, yedek) => (DB.exams || []).find(e => String(e.id) === String(id)) || yedek || null;
        (applied || []).forEach(a => {
            try {
                if (a.type === 'transfer') {
                    window.adaletUyarilari(DB, { tur: 'devir', sinav: sinav(a.examId, { id: a.examId, name: a.examName, date: a.examDate, time: a.examTime }),
                        alanId: a.toStaff.id, alanAd: a.toStaff.name, verenId: a.fromStaff.id, verenAd: a.fromStaff.name }, false);
                } else {
                    window.adaletUyarilari(DB, { tur: 'takas', onayli: false, aId: a.staffA.id, aAd: a.staffA.name, aSinav: sinav(a.examFromA && a.examFromA.id, a.examFromA),
                        bId: a.staffB.id, bAd: a.staffB.name, bSinav: sinav(a.examFromB && a.examFromB.id, a.examFromB) }, false);
                }
            } catch (e) { console.warn('Görev uyarısı eklenemedi:', e); }
        });
    }
    (applied || []).forEach(a => {
        if (a.type === 'transfer') {
            const e = { name: a.examName, date: a.examDate, time: a.examTime, location: a.examLocation };
            add(a.fromStaff.id, `➖ ${ex(e)} görevi adil dağılım için ${a.toStaff.name} kişisine devredildi.`);
            add(a.toStaff.id, `➕ Yeni görev: ${ex(e)} (${a.fromStaff.name} yerine).`);
        } else {
            add(a.staffA.id, `🔁 Takas: ${ex(a.examFromA)} görevi ${a.staffB.name} kişisine geçti; size ${ex(a.examFromB)} verildi.`);
            add(a.staffB.id, `🔁 Takas: ${ex(a.examFromB)} görevi ${a.staffA.name} kişisine geçti; size ${ex(a.examFromA)} verildi.`);
        }
    });
    (offered || []).forEach(a => {
        if (a.type === 'transfer') {
            const e = { name: a.examName, date: a.examDate, time: a.examTime, location: a.examLocation };
            add(a.toStaff.id, `📤 Teklif: ${ex(e)} görevini ${a.fromStaff.name} yerine almanız öneriliyor. Siteyi açtığınızda çıkan pencereden ya da Profilim › Takas › Taleplerim'den kabul edebilirsiniz.`);
            add(a.fromStaff.id, `📤 Bilgi: ${ex(e)} görevinizin ${a.toStaff.name} kişisine devri önerildi. Kabul ederse görev ona geçer; o zamana kadar görev sizde.`);
        } else {
            add(a.staffA.id, `📤 Takas teklifi: ${ex(a.examFromA)} ⇄ ${ex(a.examFromB)} (${a.staffB.name} ile). Siteyi açtığınızda çıkan pencereden ya da Profilim › Takas › Taleplerim'den onaylayın (iki tarafın da onayı gerekir).`);
            add(a.staffB.id, `📤 Takas teklifi: ${ex(a.examFromB)} ⇄ ${ex(a.examFromA)} (${a.staffA.name} ile). Siteyi açtığınızda çıkan pencereden ya da Profilim › Takas › Taleplerim'den onaylayın (iki tarafın da onayı gerekir).`);
        }
    });
    const ids = Object.keys(lines);
    if (!ids.length) return 0;
    if (!Array.isArray(DB.adminBroadcasts)) DB.adminBroadcasts = [];
    const nowIso = new Date().toISOString();
    ids.forEach((id, i) => {
        const hasOffer = lines[id].some(l => l.startsWith('📤'));
        DB.adminBroadcasts.unshift({
            id: `bc_adalet_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
            title: hasOffer ? '📤 Görev takası teklifi' : '📋 Görevinizde değişiklik',
            message: lines[id].join('\n'),
            priority: 'normal',
            target: [id],
            pushToDevice: true,
            senderName: 'Yönetici',
            senderRole: 'admin',
            kaynak: 'adalet_simulatoru',
            createdAt: nowIso,
            timestamp: Date.now()
        });
    });
    return ids.length;
}
window.notifyFairnessChanges = notifyFairnessChanges;

/** Öneri kartına: bu adımdan sonra kalan genel fark, ek adım ve 48 saat uyarısı */
function fairnessStepInfoHtml(act, simResult) {
    const parts = [];
    if (act.spreadAfter != null) parts.push(`📊 Bu adımdan sonra: sapma <b>±${act.sdAfter != null ? act.sdAfter : '-'} P.</b>, en yüksek–en düşük fark <b>${act.spreadAfter} P.</b>`);
    if (act.recommended === false) parts.push(`<span style="color:#fbbf24;">➕ Ek adım (az kazanç, seçili gelmez)</span>`);
    if (act.yakin) parts.push(`<span style="color:#fca5a5;">⏰ 48 saatten yakın: doğrudan değil, takas teklifi olarak gider</span>`);
    if (!parts.length) return '';
    return `<div style="margin-top:6px; display:flex; gap:10px; flex-wrap:wrap; font-size:0.72rem; color:#cbd5e1; background:rgba(255,255,255,0.03); padding:5px 8px; border-radius:4px;">${parts.join('<span style="opacity:.4">•</span>')}</div>`;
}

window.runFairnessRebalanceSimulation = function(isManual = false) {
    if (typeof simulateFairnessOptimization !== 'function') return;

    const runBtn = document.getElementById('btn-run-fairness-sim');
    const runLabel = document.getElementById('btn-run-fairness-label');
    if (runBtn && isManual) {
        if (runLabel) runLabel.textContent = 'Hesaplanıyor...';
        runBtn.style.opacity = '0.7';
        runBtn.disabled = true;
    }

    const mode = window._currentFairnessMode || 'exam';
    const simResult = simulateFairnessOptimization(10, mode);
    window._lastFairnessSimResult = simResult;

    // Metrik kartları ve çubuk grafiklerini de anında güncelle
    if (typeof window.renderFairnessMetricsUI === 'function') {
        window.renderFairnessMetricsUI();
    }

    const resBox = document.getElementById('fairness-sim-results-box');
    const applyBtn = document.getElementById('btn-apply-fairness-sim');
    const applyNote = document.getElementById('sim-apply-note');
    const swapsCont = document.getElementById('fairness-swaps-container');

    const lastRunEl = document.getElementById('fairness-sim-last-run');
    if (lastRunEl) {
        const timeStr = new Date().toLocaleTimeString('tr-TR');
        lastRunEl.innerHTML = `🕐 Son Hesaplama: <b style="color:#67e8f9;">${timeStr}</b> <span style="color:#6ee7b7;">(Simülasyon hazır • Onaysız uygulanmaz)</span>`;
    }

    if (resBox) {
        resBox.classList.remove('hidden');
        const giniEl = document.getElementById('sim-res-gini');
        const scoreEl = document.getElementById('sim-res-score');
        const stddevEl = document.getElementById('sim-res-stddev');
        const rangeEl = document.getElementById('sim-res-range');

        if (giniEl) giniEl.textContent = `${simResult.before.gini.toFixed(4)} ➔ ${simResult.after.gini.toFixed(4)}`;
        if (scoreEl) scoreEl.textContent = `%${simResult.before.fairnessScore} ➔ %${simResult.after.fairnessScore}`;
        if (stddevEl) stddevEl.textContent = `±${simResult.before.stdDev} ➔ ±${simResult.after.stdDev} P.`;
        if (rangeEl) rangeEl.textContent = `${simResult.before.scoreRange} ➔ ${simResult.after.scoreRange} P.`;
    }

    if (!swapsCont) return;

    // Sabit (hoca talebiyle istenen) gözetmenler simülasyona dahil edilmez
    const sabitListe = (typeof sabitGorevler === 'function') ? sabitGorevler() : [];
    const sabitNotHtml = sabitListe.length ? `
        <div style="background:rgba(56,189,248,0.08); border:1px solid rgba(56,189,248,0.3); border-radius:8px; padding:8px 12px; margin-bottom:12px; font-size:0.76rem; color:#bae6fd;">
            📌 <b>${sabitListe.length} sabit görev</b> simülasyona dahil edilmedi (bu gözetmenler o sınavlardan alınmaz).
            <details style="margin-top:4px;"><summary style="cursor:pointer;">Listeyi göster</summary>
                <ul style="margin:4px 0 0 1.1rem; padding:0; line-height:1.5;">${sabitListe.map(x => {
                    const st = (DB.staff || []).find(s => String(s.id) === String(x.staffId));
                    const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
                    return `<li>${e(x.exam.name)} (${e(formatTarih(x.exam.date))}): <b>${e(st ? st.name : x.staffId)}</b>${x.not ? ` · ${e(x.not)}` : ''}</li>`;
                }).join('')}</ul>
            </details>
        </div>` : '';

    const actions = simResult.suggestedActions || simResult.proposedSwaps || [];

    if (actions.length === 0) {
        let catName = mode === 'non_exam' ? 'Sınav Dışı Görevler' : (mode === 'exam' ? 'Sınav Gözetmenlikleri' : 'Tüm Görevler');
        swapsCont.innerHTML = sabitNotHtml + `
            <div style="background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.3); border-radius: 8px; padding: 18px; text-align: center; color: #6ee7b7; font-size: 0.85rem;">
                🎉 <strong>Tebrikler!</strong><br>
                <strong>${catName}</strong> tablosunda mevcut kısıt, çakışma ve gelecek sınav kuralları dahilinde sistem şu anda en adil ve dengeli seviyededir. İlave transfer gerekmemektedir.
            </div>
        `;
        if (applyBtn) applyBtn.classList.add('hidden');
        if (applyNote) applyNote.classList.add('hidden');
        const btnSelected = document.getElementById('btn-apply-fairness-selected');
        if (btnSelected) btnSelected.classList.add('hidden');

        if (runBtn && isManual) {
            setTimeout(() => {
                if (runLabel) runLabel.textContent = 'Simülasyon Çalıştır';
                runBtn.style.opacity = '1';
                runBtn.disabled = false;
            }, 300);
        }
        return;
    }

    const transferCount = actions.filter(a => a.type === 'transfer').length;
    const swapCount = actions.filter(a => a.type === 'bilateral_swap').length;

    let swapsHtml = sabitNotHtml + `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 12px; flex-wrap:wrap; gap:8px; background:rgba(255,255,255,0.03); padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,0.08);">
            <div style="display:flex; align-items:center; gap:10px;">
                <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.78rem; font-weight:700; color:#38bdf8; user-select:none;">
                    <input type="checkbox" id="fairness-select-all-cb" checked onchange="window.toggleFairnessSelectAll(this.checked)" style="width:16px; height:16px; cursor:pointer; accent-color:#0ea5e9;">
                    <span>Tümünü Seç / Kaldır</span>
                </label>
                <span id="fairness-selected-badge" style="font-size:0.75rem; background:rgba(14,165,233,0.2); color:#38bdf8; border:1px solid rgba(14,165,233,0.4); padding:2px 8px; border-radius:12px; font-weight:700;">
                    ${actions.length} / ${actions.length} Seçili
                </span>
            </div>
            <div style="display:flex; gap:6px; font-size:0.7rem;">
                ${transferCount > 0 ? `<span style="background:rgba(2,132,199,0.2); color:#38bdf8; border:1px solid rgba(2,132,199,0.4); padding:2px 8px; border-radius:4px;">➡️ ${transferCount} Tek Taraflı Devir</span>` : ''}
                ${swapCount > 0 ? `<span style="background:rgba(147,51,234,0.2); color:#c084fc; border:1px solid rgba(147,51,234,0.4); padding:2px 8px; border-radius:4px;">🔁 ${swapCount} Karşılıklı Takas</span>` : ''}
            </div>
        </div>
    `;

    // Önerilen durma noktası özeti: farkın büyük kısmını ilk N öneri kapatır, kalanlar az kazanç sağlar
    if (simResult.stopAt != null && actions.length) {
        const stop = simResult.stopAt;
        const sd0 = simResult.before ? simResult.before.stdDev : null;
        const last = actions[actions.length - 1];
        const nearCount = actions.slice(0, Math.max(stop, 0)).filter(a => a.yakin).length;
        let head;
        if (stop === 0) {
            head = `🟢 <b>Değişiklik önerilmiyor.</b> Puanlar zaten dengeli (en yüksek–en düşük fark ${simResult.initialSpread} P., ortalamadan sapma ±${sd0} P.).
                Aşağıdaki ${actions.length} adım farkı yalnızca ${simResult.initialSpread} → ${last.spreadAfter} P. değiştirir; kişilerin programını bozmamak için hiçbiri seçili gelmez.`;
        } else {
            const atStop = actions[stop - 1];
            head = `✅ <b>Önerilen: ilk ${stop} adım.</b> Ortalamadan sapma <b>±${sd0} → ±${atStop.sdAfter} P.</b>, en yüksek–en düşük fark ${simResult.initialSpread} → ${atStop.spreadAfter} P.
                ${stop < actions.length ? `Kalan ${actions.length - stop} adım sapmayı yalnızca ±${atStop.sdAfter} → ±${last.sdAfter} P. değiştirir; daha fazla kişinin programını değiştirdiği için seçili gelmez.` : ''}`;
        }
        swapsHtml += `
            <div style="background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); border-radius:8px; padding:10px 12px; margin-bottom:12px; font-size:0.78rem; color:#d1fae5; line-height:1.5;">
                ${head}
                ${nearCount ? `<br>⏰ Önerilenlerden ${nearCount} adım 48 saatten yakın bir sınav içeriyor: uygularsanız takvim doğrudan değişmez, ilgili kişilere <b>takas teklifi</b> olarak gider.` : ''}
                <br>🔔 Uygulanan her değişiklik ve gönderilen her teklif ilgili kişilere bildirilir (09:00–19:00 arasında).
            </div>`;
    }

    actions.forEach((act, idx) => {
        if (act.type === 'transfer') {
            const badgeStyle = act.isNonExam
                ? 'background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.4);' 
                : 'background:rgba(99,102,241,0.2); color:#818cf8; border:1px solid rgba(99,102,241,0.4);';
            const badgeIcon = act.isNonExam ? '📋 Sınav Dışı' : '🎓 Sınav';

            const safeEsc = (typeof window.escapeHtml === 'function') 
                ? window.escapeHtml 
                : (str => String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

            swapsHtml += `
                <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(56,189,248,0.25); border-radius: 8px; padding: 12px; margin-bottom: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; font-weight: 700; color: #f8fafc; margin-bottom: 6px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span style="background:rgba(2,132,199,0.3); color:#38bdf8; padding:1px 6px; border-radius:4px; font-size:0.7rem;">Adım ${idx + 1} • ➡️ Görev Devri</span>
                            <span>📚 ${safeEsc(act.examName)}</span>
                            <span style="font-size: 0.68rem; padding: 1px 6px; border-radius: 4px; ${badgeStyle}">${badgeIcon}</span>
                        </div>
                        <span style="color: #38bdf8; font-weight: 800;">+${act.examScore} Puan</span>
                    </div>

                    <div style="font-size: 0.74rem; color: #94a3b8; margin-bottom: 8px; display:flex; gap:12px; flex-wrap:wrap;">
                        <span>📅 ${safeEsc(act.examDate)}</span>
                        <span>🕐 ${safeEsc(act.examTime)} (${act.examDuration || 60} dk)</span>
                        <span>📍 ${safeEsc(act.examLocation || '-')}</span>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center; background: rgba(0,0,0,0.35); padding: 8px 12px; border-radius: 6px; font-size: 0.78rem; margin-bottom: 6px;">
                        <div style="color: #fca5a5;">
                            <div style="font-size:0.7rem; color:#f87171; text-transform:uppercase;">Devreden (Yüksek Puan)</div>
                            <strong>🛑 ${safeEsc(act.fromStaff.name)}</strong><br>
                            <span style="font-size:0.74rem; color:#cbd5e1;">${act.fromStaff.oldScore} ➔ <b>${act.fromStaff.newScore} P.</b> <small>(${act.fromStaff.oldTasks} ➔ ${act.fromStaff.newTasks} Görev)</small></span>
                        </div>
                        <div style="color: #10b981; font-size: 1.2rem; font-weight: bold; text-align:center;">➔</div>
                        <div style="color: #86efac; text-align:right;">
                            <div style="font-size:0.7rem; color:#4ade80; text-transform:uppercase;">Devralan (Düşük Puan)</div>
                            <strong>🟢 ${safeEsc(act.toStaff.name)}</strong><br>
                            <span style="font-size:0.74rem; color:#cbd5e1;">${act.toStaff.oldScore} ➔ <b>${act.toStaff.newScore} P.</b> <small>(${act.toStaff.oldTasks} ➔ ${act.toStaff.newTasks} Görev)</small></span>
                        </div>
                    </div>

                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.72rem; color:#cbd5e1; background:rgba(255,255,255,0.02); padding:4px 8px; border-radius:4px;">
                        <span>⚖️ <b>İkili Puan Farkı:</b> ${act.gapBefore} P. ➔ <b>${act.gapAfter} P.</b></span>
                        <span style="color:#34d399; font-weight:700;">📉 Fark ${act.gapReduction} Puan Kapandı</span>
                    </div>
                    ${fairnessStepInfoHtml(act, simResult)}
                    <div style="margin-top:6px; font-size:0.72rem; color:#93c5fd; background:rgba(2,132,199,0.1); border-left:3px solid #38bdf8; padding:5px 8px; border-radius:4px;">
                        💡 <b>Öneri Nedeni:</b> ${safeEsc(act.rationale)}
                    </div>

                    <!-- Tekil Onay & Seçim Aksiyon Çubuğu -->
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.1); flex-wrap:wrap; gap:8px;">
                        <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#cbd5e1; user-select:none;">
                            <input type="checkbox" class="fairness-step-checkbox" data-index="${idx}" ${act.recommended === false ? '' : 'checked'} onchange="window.updateFairnessSelectedCount()" style="width:16px; height:16px; cursor:pointer; accent-color:#0ea5e9;">
                            <span>Seçime Dahil Et</span>
                        </label>
                        <div style="display:flex; gap:6px; align-items:center;">
                            <button type="button" class="btn-secondary" onclick="window.publishSingleFairnessProposal(${idx})" style="padding:4px 10px; font-size:0.74rem; background:rgba(168,85,247,0.2); border:1px solid #a855f7; color:#d8b4fe; border-radius:6px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;" title="Bu öneriyi asistanlara P2P takas teklifi olarak gönder">
                                <span>📤</span> Asistanlara Teklif Et
                            </button>
                            <button type="button" class="btn-primary admin-only" onclick="window.applySingleFairnessAction(${idx})" style="padding:4px 12px; font-size:0.74rem; background:linear-gradient(135deg, #10b981, #059669); border:none; border-radius:6px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;" title="Sadece bu öneriyi takvime işle">
                                <span>✅</span> Onayla & Uygula
                            </button>
                        </div>
                    </div>
                </div>
            `;
        } else if (act.type === 'bilateral_swap') {
            const safeEsc = (typeof window.escapeHtml === 'function') 
                ? window.escapeHtml 
                : (str => String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

            swapsHtml += `
                <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(192,132,252,0.3); border-radius: 8px; padding: 12px; margin-bottom: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; font-weight: 700; color: #f8fafc; margin-bottom: 8px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span style="background:rgba(147,51,234,0.3); color:#c084fc; padding:1px 6px; border-radius:4px; font-size:0.7rem;">Adım ${idx + 1} • 🔁 Karşılıklı Görev Takası</span>
                            <span style="font-size:0.68rem; background:rgba(16,185,129,0.15); color:#6ee7b7; border:1px solid rgba(16,185,129,0.3); padding:1px 6px; border-radius:4px;">⚖️ Görev Sayıları Sabit</span>
                        </div>
                        <span style="color: #c084fc; font-weight: 800;">Net Puan Geçişi: +${act.netShift} P.</span>
                    </div>

                    <!-- Takas Edilen Sınavlar -->
                    <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 8px;">
                        <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 6px; font-size: 0.75rem; border-left: 3px solid #f87171;">
                            <div style="font-size:0.68rem; color:#fca5a5; font-weight:700;">🛑 ${safeEsc(act.staffA.name)} Tarafından Verilen:</div>
                            <div style="font-weight:600; color:white; margin:2px 0;">📚 ${safeEsc(act.examFromA.name)}</div>
                            <div style="color:#94a3b8; font-size:0.7rem;">📅 ${safeEsc(act.examFromA.date)} ${safeEsc(act.examFromA.time)} (${act.examFromA.duration} dk)</div>
                            <div style="color:#38bdf8; font-weight:700; margin-top:2px;">${act.examFromA.score} Puan ➔ ${safeEsc(act.staffB.name)}'a</div>
                        </div>

                        <div style="background: rgba(0,0,0,0.3); padding: 8px; border-radius: 6px; font-size: 0.75rem; border-left: 3px solid #34d399;">
                            <div style="font-size:0.68rem; color:#86efac; font-weight:700;">🟢 ${safeEsc(act.staffB.name)} Tarafından Verilen:</div>
                            <div style="font-weight:600; color:white; margin:2px 0;">📚 ${safeEsc(act.examFromB.name)}</div>
                            <div style="color:#94a3b8; font-size:0.7rem;">📅 ${safeEsc(act.examFromB.date)} ${safeEsc(act.examFromB.time)} (${act.examFromB.duration} dk)</div>
                            <div style="color:#38bdf8; font-weight:700; margin-top:2px;">${act.examFromB.score} Puan ➔ ${safeEsc(act.staffA.name)}'a</div>
                        </div>
                    </div>

                    <!-- Puan ve Görev Sayısı Değişimi -->
                    <div style="display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center; background: rgba(0,0,0,0.35); padding: 8px 12px; border-radius: 6px; font-size: 0.78rem; margin-bottom: 6px;">
                        <div style="color: #fca5a5;">
                            <strong>🛑 ${safeEsc(act.staffA.name)}</strong><br>
                            <span style="font-size:0.74rem; color:#cbd5e1;">${act.staffA.oldScore} ➔ <b>${act.staffA.newScore} P.</b> <small>(${act.staffA.tasks} Görev Sabit)</small></span>
                        </div>
                        <div style="color: #c084fc; font-size: 1.1rem; font-weight: bold; text-align:center;">⇄</div>
                        <div style="color: #86efac; text-align:right;">
                            <strong>🟢 ${safeEsc(act.staffB.name)}</strong><br>
                            <span style="font-size:0.74rem; color:#cbd5e1;">${act.staffB.oldScore} ➔ <b>${act.staffB.newScore} P.</b> <small>(${act.staffB.tasks} Görev Sabit)</small></span>
                        </div>
                    </div>

                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.72rem; color:#cbd5e1; background:rgba(255,255,255,0.02); padding:4px 8px; border-radius:4px;">
                        <span>⚖️ <b>İkili Puan Farkı:</b> ${act.gapBefore} P. ➔ <b>${act.gapAfter} P.</b></span>
                        <span style="color:#34d399; font-weight:700;">📉 Fark ${act.gapReduction} Puan Kapandı</span>
                    </div>
                    ${fairnessStepInfoHtml(act, simResult)}
                    <div style="margin-top:6px; font-size:0.72rem; color:#d8b4fe; background:rgba(147,51,234,0.1); border-left:3px solid #c084fc; padding:5px 8px; border-radius:4px;">
                        💡 <b>Öneri Nedeni:</b> ${safeEsc(act.rationale)}
                    </div>

                    <!-- Tekil Onay & Seçim Aksiyon Çubuğu -->
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.1); flex-wrap:wrap; gap:8px;">
                        <label style="display:flex; align-items:center; gap:6px; cursor:pointer; font-size:0.75rem; color:#cbd5e1; user-select:none;">
                            <input type="checkbox" class="fairness-step-checkbox" data-index="${idx}" ${act.recommended === false ? '' : 'checked'} onchange="window.updateFairnessSelectedCount()" style="width:16px; height:16px; cursor:pointer; accent-color:#0ea5e9;">
                            <span>Seçime Dahil Et</span>
                        </label>
                        <div style="display:flex; gap:6px; align-items:center;">
                            <button type="button" class="btn-secondary" onclick="window.publishSingleFairnessProposal(${idx})" style="padding:4px 10px; font-size:0.74rem; background:rgba(168,85,247,0.2); border:1px solid #a855f7; color:#d8b4fe; border-radius:6px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;" title="Bu öneriyi asistanlara P2P takas teklifi olarak gönder">
                                <span>📤</span> Asistanlara Teklif Et
                            </button>
                            <button type="button" class="btn-primary admin-only" onclick="window.applySingleFairnessAction(${idx})" style="padding:4px 12px; font-size:0.74rem; background:linear-gradient(135deg, #10b981, #059669); border:none; border-radius:6px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;" title="Sadece bu öneriyi takvime işle">
                                <span>✅</span> Onayla & Uygula
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }
    });

    swapsCont.innerHTML = swapsHtml;
    if (typeof window.updateFairnessSelectedCount === 'function') {
        window.updateFairnessSelectedCount();
    }
    if (applyNote) applyNote.classList.remove('hidden');

    // En İyi Senaryo (Olması Gerekenler) Tablosunu da hesaplanan simResult ile oluştur
    if (typeof window.renderFairnessTargetScenarioTable === 'function') {
        window.renderFairnessTargetScenarioTable(simResult, mode);
    }
    const scenarioBadge = document.getElementById('fairness-scenario-count-badge');
    if (scenarioBadge) scenarioBadge.textContent = `${(simResult.simulatedStaff || []).length} Personel`;
    const actionsBadge = document.getElementById('fairness-actions-count-badge');
    if (actionsBadge) actionsBadge.textContent = `${actions.length}`;

    // Hibrit Tahmin & Gelecek Planı Verilerini Güncelle
    if (typeof simulateHybridFairnessWithForecast === 'function') {
        const hybridRes = simulateHybridFairnessWithForecast(mode);
        const hybridBadge = document.getElementById('fairness-hybrid-count-badge');
        if (hybridBadge && hybridRes) hybridBadge.textContent = `${hybridRes.totalUpcomingSlots} Görev`;
        if (window._currentFairnessView === 'hybrid' && typeof window.renderFairnessHybridPlan === 'function') {
            window.renderFairnessHybridPlan(hybridRes);
        }
    }

    // P2P Toplu Teklif Butonunu Göster/Gizle
    const broadcastBtn = document.getElementById('btn-broadcast-p2p-proposals');
    if (broadcastBtn) {
        if (actions.length > 0) broadcastBtn.classList.remove('hidden');
        else broadcastBtn.classList.add('hidden');
    }

    // Manuel tıklama geri bildirimi ve görsel efekt
    if (runBtn && isManual) {
        setTimeout(() => {
            if (runLabel) runLabel.textContent = 'Simülasyon Çalıştır';
            runBtn.style.opacity = '1';
            runBtn.disabled = false;
        }, 300);

        if (typeof window.showToast === 'function') {
            window.showToast(`⚡ Yapay Zeka Dengeleme Simülasyonu çalıştırıldı! (${actions.length} öneri listelendi)`, 'success');
        }

        // Kartlar kutusunu yumuşakça parlat ve başa kaydır
        swapsCont.scrollTop = 0;
        swapsCont.style.transition = 'box-shadow 0.3s ease';
        swapsCont.style.boxShadow = '0 0 16px rgba(34, 211, 238, 0.4)';
        setTimeout(() => {
            swapsCont.style.boxShadow = 'none';
        }, 600);
    }
};

window.renderFairnessTargetScenarioTable = function(simResult, mode = 'exam') {
    const targetCont = document.getElementById('fairness-target-scenario-container');
    if (!targetCont) return;

    if (!simResult || !Array.isArray(simResult.simulatedStaff) || simResult.simulatedStaff.length === 0) {
        targetCont.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); font-size: 0.85rem; padding: 30px 10px;">
                Simülasyon çalıştırarak en iyi senaryoda gözetmenlerin ulaşması gereken hedef puan ve görev dağılım tablosunu görüntüleyebilirsiniz.
            </div>
        `;
        return;
    }

    const safeEsc = (typeof window.escapeHtml === 'function') 
        ? window.escapeHtml 
        : (str => String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

    function getScore(s) {
        if (mode === 'non_exam') return parseFloat((s.nonExamScore || 0).toFixed(2));
        if (mode === 'exam') return parseFloat((s.totalScore || 0).toFixed(2));
        return parseFloat(((s.totalScore || 0) + (s.nonExamScore || 0)).toFixed(2));
    }

    function getTaskCount(s) {
        if (mode === 'non_exam') return s.nonExamTaskCount || 0;
        if (mode === 'exam') return s.taskCount || 0;
        return (s.taskCount || 0) + (s.nonExamTaskCount || 0);
    }

    const sortedStaff = simResult.simulatedStaff.slice().sort((a, b) => getScore(b) - getScore(a));
    const targetAvg = simResult.after.avg;
    const catName = mode === 'non_exam' ? 'Sınav Dışı Görev' : (mode === 'exam' ? 'Sınav Gözetmenliği' : 'Genel Toplam');

    let tableHtml = `
        <div style="margin-bottom: 12px; background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.3); border-radius: 8px; padding: 10px 12px; font-size: 0.78rem; color: #a7f3d0; line-height: 1.45;">
            <div style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #34d399; margin-bottom: 4px;">
                <span style="font-size: 1rem;">🎯</span>
                <span>En İyi Senaryo Hedef Durumu (${catName}):</span>
            </div>
            Önerilen dengeleme adımları uygulandığında tüm personel <strong>${targetAvg.toFixed(1)} Puan</strong> hedef ortalaması etrafında dengelenir.
            Puan makası <strong>${simResult.before.scoreRange} P. ➔ ${simResult.after.scoreRange} P.</strong> seviyesine iner (${(simResult.before.scoreRange - simResult.after.scoreRange).toFixed(1)} Puan kapanış), standart sapma <strong>±${simResult.after.stdDev} P.</strong> ile adil dağılım sağlanır.
        </div>

        <div style="overflow-x: auto; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 0.76rem; text-align: left;">
                <thead>
                    <tr style="background: rgba(255,255,255,0.06); color: #94a3b8; border-bottom: 1px solid rgba(255,255,255,0.1);">
                        <th style="padding: 8px 10px; font-weight: 700;">#</th>
                        <th style="padding: 8px 10px; font-weight: 700;">Personel Adı</th>
                        <th style="padding: 8px 10px; font-weight: 700;">Mevcut ➔ Hedef Puan</th>
                        <th style="padding: 8px 10px; font-weight: 700;">Değişim (Net)</th>
                        <th style="padding: 8px 10px; font-weight: 700;">Görev Sayısı</th>
                        <th style="padding: 8px 10px; font-weight: 700;">Denge Durumu</th>
                    </tr>
                </thead>
                <tbody>
    `;

    sortedStaff.forEach((s, idx) => {
        const orig = (DB.staff || []).find(x => String(x.id) === String(s.id)) || s;
        const curScore = getScore(orig);
        const tgtScore = getScore(s);
        const diffScore = parseFloat((tgtScore - curScore).toFixed(2));
        
        const curTasks = getTaskCount(orig);
        const tgtTasks = getTaskCount(s);
        const diffTasks = tgtTasks - curTasks;

        const distFromAvg = parseFloat((tgtScore - targetAvg).toFixed(2));

        let diffBadge = '';
        if (diffScore > 0.05) {
            diffBadge = `<span style="background: rgba(16,185,129,0.2); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 2px 6px; border-radius: 4px; font-weight: 700;">+${diffScore.toFixed(1)} P.</span>`;
        } else if (diffScore < -0.05) {
            diffBadge = `<span style="background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); padding: 2px 6px; border-radius: 4px; font-weight: 700;">${diffScore.toFixed(1)} P.</span>`;
        } else {
            diffBadge = `<span style="background: rgba(100,116,139,0.2); color: #94a3b8; border: 1px solid rgba(100,116,139,0.4); padding: 2px 6px; border-radius: 4px;">Sabit (0.0)</span>`;
        }

        let taskText = `${curTasks} ➔ <b>${tgtTasks}</b>`;
        if (diffTasks > 0) taskText += ` <span style="color:#34d399;">(+${diffTasks})</span>`;
        else if (diffTasks < 0) taskText += ` <span style="color:#fbbf24;">(${diffTasks})</span>`;
        else taskText += ` <span style="color:#94a3b8;">(±0)</span>`;

        let statusText = '';
        if (Math.abs(distFromAvg) <= 15) {
            statusText = `<span style="color:#34d399; font-weight:700;">🌟 Mükemmel Denge</span> <small style="color:#94a3b8;">(${distFromAvg >= 0 ? '+' : ''}${distFromAvg.toFixed(1)} P.)</small>`;
        } else if (distFromAvg > 15) {
            statusText = `<span style="color:#fbbf24; font-weight:600;">⚖️ Dengeli (+${distFromAvg.toFixed(1)} P.)</span>`;
        } else {
            statusText = `<span style="color:#38bdf8; font-weight:600;">⚖️ Dengeli (${distFromAvg.toFixed(1)} P.)</span>`;
        }

        const rowBg = idx % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent';

        tableHtml += `
            <tr style="background: ${rowBg}; border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding: 7px 10px; color: #94a3b8;">${idx + 1}</td>
                <td style="padding: 7px 10px; font-weight: 600; color: #f1f5f9;">${safeEsc(s.name)}</td>
                <td style="padding: 7px 10px; color: #cbd5e1;">${curScore.toFixed(1)} ➔ <b style="color: #67e8f9;">${tgtScore.toFixed(1)} P.</b></td>
                <td style="padding: 7px 10px;">${diffBadge}</td>
                <td style="padding: 7px 10px; color: #cbd5e1;">${taskText}</td>
                <td style="padding: 7px 10px;">${statusText}</td>
            </tr>
        `;
    });

    tableHtml += `
                </tbody>
            </table>
        </div>
    `;

    targetCont.innerHTML = tableHtml;
};

window.updateFairnessSelectedCount = function() {
    const checkboxes = document.querySelectorAll('.fairness-step-checkbox');
    const checked = document.querySelectorAll('.fairness-step-checkbox:checked');
    const total = checkboxes.length;
    const count = checked.length;

    const badge = document.getElementById('fairness-selected-badge');
    if (badge) badge.textContent = `${count} / ${total} Seçili`;

    const selectAllCb = document.getElementById('fairness-select-all-cb');
    if (selectAllCb) selectAllCb.checked = (total > 0 && count === total);

    const btnSelected = document.getElementById('btn-apply-fairness-selected');
    const labelSelected = document.getElementById('btn-apply-selected-label');
    if (btnSelected) {
        if (total > 0) {
            btnSelected.classList.remove('hidden');
            if (labelSelected) labelSelected.textContent = `Seçilen ${count} Adımı Onayla & Uygula`;
            btnSelected.disabled = (count === 0);
            btnSelected.style.opacity = (count === 0) ? '0.5' : '1';
            btnSelected.style.cursor = (count === 0) ? 'not-allowed' : 'pointer';
        } else {
            btnSelected.classList.add('hidden');
        }
    }

    const btnAll = document.getElementById('btn-apply-fairness-sim');
    const labelAll = document.getElementById('btn-apply-all-label');
    if (btnAll) {
        if (total > 0) {
            btnAll.classList.remove('hidden');
            if (labelAll) labelAll.textContent = `Tümünü Toplu Onayla & Uygula (${total} Adım)`;
        } else {
            btnAll.classList.add('hidden');
        }
    }
};

window.toggleFairnessSelectAll = function(isChecked) {
    const checkboxes = document.querySelectorAll('.fairness-step-checkbox');
    checkboxes.forEach(cb => { cb.checked = isChecked; });
    window.updateFairnessSelectedCount();
};

window.executeFairnessActions = async function(actionsToApply, isBulk = false) {
    if (!actionsToApply || actionsToApply.length === 0) {
        alert("Uygulanacak işlem seçilmedi.");
        return;
    }

    // 1. Geri dönüş için görevli durumunu sakla (uygulamadan sonra değişenler işaretlenir)
    const undoSnapshot = (typeof createSimulationSnapshot === 'function')
        ? createSimulationSnapshot({ mode: window._currentFairnessMode || 'exam', stepCount: actionsToApply.length })
        : null;
    if (typeof saveAutoSnapshot === 'function') {
        const snapTitle = isBulk 
            ? `Toplu Adalet Dengelemesi (${actionsToApply.length} Adım)` 
            : `Tekil Adalet Onayı: ${actionsToApply[0].type === 'transfer' ? actionsToApply[0].examName : (actionsToApply[0].examFromA.name + ' ⇄ ' + actionsToApply[0].examFromB.name)}`;
        saveAutoSnapshot(DB, snapTitle);
    }

    // 2. Transfer ve takasları DB.exams üzerinde sırasıyla uygula.
    // Öneriler zincirleme hesaplandığı için (her adım öncekilerin uygulandığını varsayar),
    // her adım GÜNCEL takvime göre yeniden doğrulanır; geçersiz hale gelen adım atlanır.
    const logger = (typeof window !== 'undefined' && window.logAction) || (typeof logAction === 'function' ? logAction : null);

    const findExam = (id) => (DB.exams || []).find(e => String(e.id) === String(id));
    const getPids = (ex) => (Array.isArray(ex.proctorIds) && ex.proctorIds.length > 0) ? ex.proctorIds : (ex.proctorId ? [ex.proctorId] : []);
    const hasProctor = (ex, sid) => getPids(ex).map(String).includes(String(sid));
    // Simülasyondan sonra sabitlenen görev de taşınmaz
    const sabit = (ex, sid) => typeof sabitGozetmenMi === 'function' && sabitGozetmenMi(ex, sid);

    // Alıcı gözetmen için müsaitlik, atama kuralları ve 15 dk tamponlu çakışma kontrolü (ortak: logic.js)
    const canReceive = (staffId, exam, ignoreExamId, leavingId) => fairnessCanReceive(DB, staffId, exam, ignoreExamId, leavingId);

    // Görev devri: liste, birincil gözetmen, görünen ad ve derslik/süre alanları birlikte taşınır (ortak: logic.js)
    const moveProctor = (ex, fromStaff, toStaff) => { if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(ex.id, 'dengeleme'); return moveExamProctor(DB, ex, fromStaff.id, toStaff.id); };

    const applied = [];
    const skipped = [];
    const offered = [];   // 48 saatten yakın: doğrudan değil, kişilere takas teklifi

    // 48 saatten yakın sınav içeren adımlar takvimi doğrudan değiştirmez; ilgili kişilere teklif olarak gider
    const nearMs = (typeof FAIRNESS_NEAR_MS !== 'undefined') ? FAIRNESS_NEAR_MS : 48 * 3600 * 1000;
    const isNear = (action) => {
        const ids = action.type === 'transfer' ? [action.examId] : [action.examFromA.id, action.examFromB.id];
        return ids.some(id => { const e = findExam(id); return e && getSafeDate(e.date, e.time).getTime() - Date.now() < nearMs; });
    };

    actionsToApply.forEach((action) => {
        const sabitAdim = action.type === 'transfer'
            ? sabit(findExam(action.examId) || {}, action.fromStaff.id)
            : (sabit(findExam(action.examFromA.id) || {}, action.staffA.id) || sabit(findExam(action.examFromB.id) || {}, action.staffB.id));
        if (sabitAdim) {
            skipped.push(`${action.examName || (action.examFromA && action.examFromA.name) || '?'} (sabit gözetmen)`);
            return;
        }
        if (isNear(action) && typeof createFairnessSwapProposal === 'function') {
            const prop = createFairnessSwapProposal(action, { kaynak: 'simulator_48s' });
            if (prop) offered.push(action);
            else skipped.push(action.examName || (action.examFromA && action.examFromA.name) || '?');
            return;
        }
        if (action.type === 'transfer') {
            const exam = findExam(action.examId);
            if (!exam || !hasProctor(exam, action.fromStaff.id) || sabit(exam, action.fromStaff.id) || !canReceive(action.toStaff.id, exam, null, action.fromStaff.id)) {
                skipped.push(action.examName || (exam && exam.name) || action.examId);
                return;
            }
            moveProctor(exam, action.fromStaff, action.toStaff);
            applied.push(action);
            if (logger) {
                logger('admin', 'Yapay Zeka Görev Devri', `[Onaylandı] ${action.examName || exam.name} (${action.examScore} P.) görevi ${action.fromStaff.name}'dan ${action.toStaff.name}'a devredildi. İkili fark: ${action.gapBefore} P. ➔ ${action.gapAfter} P. (-${action.gapReduction} P.)`);
            }
        } else if (action.type === 'bilateral_swap') {
            const exA = findExam(action.examFromA.id);
            const exB = findExam(action.examFromB.id);
            const valid = exA && exB
                && hasProctor(exA, action.staffA.id) && hasProctor(exB, action.staffB.id)
                && !sabit(exA, action.staffA.id) && !sabit(exB, action.staffB.id)
                && canReceive(action.staffB.id, exA, exB.id, action.staffA.id)
                && canReceive(action.staffA.id, exB, exA.id, action.staffB.id);
            if (!valid) {
                skipped.push(`${action.examFromA.name} ⇄ ${action.examFromB.name}`);
                return;
            }
            moveProctor(exA, action.staffA, action.staffB);
            moveProctor(exB, action.staffB, action.staffA);
            applied.push(action);
            if (logger) {
                logger('admin', 'Yapay Zeka Karşılıklı Takas', `[Onaylandı] ${action.staffA.name} (${action.examFromA.name}) ⇄ ${action.staffB.name} (${action.examFromB.name}) takası yapıldı. Net geçiş: +${action.netShift} P. (Fark: ${action.gapBefore} P. ➔ ${action.gapAfter} P.)`);
            }
        }
    });

    // Görevi değişen ve teklif alan kişilere bildirim (09:00–19:00 kuralı gönderim tarafında uygulanır)
    notifyFairnessChanges(applied, offered);
    if (offered.length && logger) {
        logger('admin', 'Adalet Takas Teklifi (48 saat)', `${offered.length} öneri 48 saatten yakın sınav içerdiği için takvime doğrudan işlenmedi, ilgili kişilere takas teklifi olarak gönderildi.`);
    }

    if (applied.length === 0) {
        if (offered.length) {
            saveToLocalStorage();
            if (sessionStorage.getItem('isAdmin') === 'true' && typeof saveToBackend === 'function') {
                try { await saveToBackend(); } catch (e) { console.error('saveToBackend hatası:', e); }
            }
            if (typeof showToast === 'function') showToast(`📤 ${offered.length} öneri 48 saatten yakın sınav içerdiği için kişilere takas teklifi olarak gönderildi.`, 'info');
        } else {
            alert(`⚠️ Seçilen adımların hiçbiri güncel takvime uygulanamadı (görev sahibi değişmiş veya çakışma oluşuyor).\n\nSimülasyon yeniden hesaplanıyor.`);
        }
        window.renderFairnessMetricsUI();
        window.runFairnessRebalanceSimulation();
        return;
    }

    // Geri al: yalnızca bu adımların değiştirdiği sınavlar işaretlenir
    if (undoSnapshot && typeof markSimulationApplied === 'function') {
        markSimulationApplied(undoSnapshot, { stepCount: applied.length });
        if (typeof window.checkFairnessUndoSnapshot === 'function') window.checkFairnessUndoSnapshot();
    }

    if (logger && applied.length > 1) {
        logger('admin', 'Yapay Zeka Adalet Dengelemesi', `${applied.length} adet akıllı dengeleme adımı onaylanarak sınav programına işlendi.${skipped.length ? ` (${skipped.length} adım güncel takvimle uyumsuz olduğu için atlandı)` : ''}`);
    }

    // 3. Personel puanlarını doğru kategorilere göre (sınav vs sınav dışı) yeniden hesapla
    if (typeof recalculateAllScores === 'function') {
        recalculateAllScores();
    } else if (typeof calculateAllStaffScores === 'function') {
        calculateAllStaffScores();
    } else {
        (DB.staff || []).forEach(s => {
            const base = parseFloat(s.baseScore || 0);
            const myExams = (DB.exams || []).filter(e => {
                if (typeof isStaffProctorById === 'function') return isStaffProctorById(e, s.id);
                return (e.proctorIds || [e.proctorId]).map(String).includes(String(s.id));
            });
            const examScore = myExams.reduce((acc, e) => acc + (parseFloat(e.score) || 1), 0);
            s.totalScore = parseFloat((base + examScore).toFixed(2));
            s.taskCount = myExams.length;
        });
    }

    // 4. Kaydet (Yerel depolama ve Bulut Firebase)
    saveToLocalStorage();
    if (sessionStorage.getItem('isAdmin') === 'true' && typeof saveToBackend === 'function') {
        try { await saveToBackend(); } catch(e) { console.error('saveToBackend hatası:', e); }
    }

    // 5. Ekranları tazele
    if (typeof renderExams === 'function') renderExams();
    if (typeof renderStaff === 'function') renderStaff();
    if (typeof renderSchedule === 'function') renderSchedule();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (typeof renderAuditLogs === 'function') renderAuditLogs();
    if (typeof window.updateForecastCardForStaff === 'function') {
        const myName = (typeof getLoggedInStaffName === 'function') ? getLoggedInStaffName() : null;
        if (myName) window.updateForecastCardForStaff(myName);
    }

    // 6. Simülatör UI tazele
    window.renderFairnessMetricsUI();
    window.runFairnessRebalanceSimulation();

    // 7. Bildirim
    let msg = applied.length === 1
        ? `✅ 1 dengeleme adımı başarıyla onaylandı ve takvime işlendi!`
        : `🌟 ${applied.length} dengeleme adımı başarıyla onaylandı ve takvime işlendi!`;
    if (offered.length > 0) {
        msg += ` 📤 ${offered.length} adım 48 saatten yakın olduğu için kişilere takas teklifi olarak gönderildi.`;
    }
    if (skipped.length > 0) {
        msg += ` ⚠️ ${skipped.length} adım, seçilmeyen önceki adımlara bağlı olduğu veya çakışma oluşturacağı için atlandı: ${skipped.join(', ')}`;
    }
    msg += ' 🔔 İlgili kişilere bildirim gönderildi.';

    if (typeof showToast === 'function') {
        showToast(msg, 'success');
    } else {
        alert(msg);
    }
};

window.applySingleFairnessAction = async function(index) {
    if (sessionStorage.getItem('isAdmin') !== 'true') {
        alert("⚠️ Dengeleme adımlarını onaylamak ve takvime işlemek için Yönetici (Admin) olarak giriş yapmış olmalısınız.");
        return;
    }
    const actions = (window._lastFairnessSimResult && (window._lastFairnessSimResult.suggestedActions || window._lastFairnessSimResult.proposedSwaps)) || [];
    const act = actions[index];
    if (!act) {
        alert("İlgili öneri adımı bulunamadı.");
        return;
    }

    let confirmMsg = "";
    if (act.type === 'transfer') {
        confirmMsg = `⚠️ [Adım ${index + 1} • Görev Devri Onayı]\n\n`
            + `📚 Sınav: ${act.examName} (${act.examScore} Puan)\n`
            + `📅 Tarih & Saat: ${formatTarih(act.examDate)} ${act.examTime}\n`
            + `🛑 Devreden: ${act.fromStaff.name} (${act.fromStaff.oldScore} ➔ ${act.fromStaff.newScore} P.)\n`
            + `🟢 Devralan: ${act.toStaff.name} (${act.toStaff.oldScore} ➔ ${act.toStaff.newScore} P.)\n`
            + `⚖️ İkili Puan Farkı: ${act.gapBefore} ➔ ${act.gapAfter} P. (-${act.gapReduction} P. kapanır)\n\n`
            + `Bu adımı onaylayıp sınav takvimine ve personele işlemek istiyor musunuz?`;
    } else {
        confirmMsg = `⚠️ [Adım ${index + 1} • Karşılıklı Görev Takası Onayı]\n\n`
            + `🛑 ${act.staffA.name} Verir: ${act.examFromA.name} (${act.examFromA.score} P.)\n`
            + `🟢 ${act.staffB.name} Verir: ${act.examFromB.name} (${act.examFromB.score} P.)\n`
            + `⚖️ Net Fark Geçişi: +${act.netShift} Puan\n`
            + `📉 İkili Fark: ${act.gapBefore} ➔ ${act.gapAfter} P. (-${act.gapReduction} P. kapanır)\n\n`
            + `Bu karşılıklı takası onaylayıp sınav takvimine ve personele işlemek istiyor musunuz?`;
    }

    if (!confirm(confirmMsg)) return;

    await window.executeFairnessActions([act], false);
};

window.applySelectedFairnessActions = async function() {
    if (sessionStorage.getItem('isAdmin') !== 'true') {
        alert("⚠️ Dengeleme adımlarını onaylamak ve takvime işlemek için Yönetici (Admin) olarak giriş yapmış olmalısınız.");
        return;
    }
    const actions = (window._lastFairnessSimResult && (window._lastFairnessSimResult.suggestedActions || window._lastFairnessSimResult.proposedSwaps)) || [];
    const checkboxes = document.querySelectorAll('.fairness-step-checkbox:checked');
    if (checkboxes.length === 0) {
        alert("Lütfen onaylamak için en az bir dengeleme adımı seçin.");
        return;
    }

    const selectedActions = [];
    checkboxes.forEach(cb => {
        const idx = parseInt(cb.getAttribute('data-index'), 10);
        if (!isNaN(idx) && actions[idx]) {
            selectedActions.push(actions[idx]);
        }
    });

    if (selectedActions.length === 0) {
        alert("Seçilen geçerli bir öneri bulunamadı.");
        return;
    }

    if (!confirm(`⚠️ Seçtiğiniz ${selectedActions.length} adet dengeleme adımı onaylanarak sınav takvimine işlenecektir.\n\nOnaylıyor musunuz?`)) {
        return;
    }

    await window.executeFairnessActions(selectedActions, true);
};

window.applyFairnessSimulationResults = async function() {
    if (sessionStorage.getItem('isAdmin') !== 'true') {
        alert("⚠️ Dengeleme adımlarını onaylamak ve takvime işlemek için Yönetici (Admin) olarak giriş yapmış olmalısınız.");
        return;
    }
    const actions = (window._lastFairnessSimResult && (window._lastFairnessSimResult.suggestedActions || window._lastFairnessSimResult.proposedSwaps)) || [];
    if (actions.length === 0) {
        alert("Uygulanacak transfer önerisi bulunmuyor.");
        return;
    }

    if (!confirm(`⚠️ Önerilen ${actions.length} adet görev devir/takas işleminin TAMAMI topluca onaylanarak sınav programına işlenecektir.\n\nOnaylıyor musunuz?`)) {
        return;
    }

    await window.executeFairnessActions(actions, true);
};

// =============================================================
//  ↩️ VE 📊 YÖNETİM & KARAR ALMA: GERİ ALMA, EXCEL RAPORU VE HİBRİT TAHMİN
// =============================================================

window.checkFairnessUndoSnapshot = function() {
    const undoCont = document.getElementById('fairness-undo-container');
    const undoText = document.getElementById('fairness-undo-text');
    if (!undoCont) return;

    let snap = window._lastFairnessSnapshot;
    if (!snap && typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem('fairness_last_snapshot');
            if (raw) snap = JSON.parse(raw);
        } catch(e) {}
    }

    if (snap && snap.after && Object.keys(snap.after).length > 0) {
        undoCont.classList.remove('hidden');
        if (undoText) {
            const timeStr = snap.timestamp ? new Date(snap.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
            undoText.textContent = `↩️ Son Simülasyon (${snap.stepCount || ''} Adım • ${timeStr})`;
        }
    } else {
        undoCont.classList.add('hidden');
    }
};

window.rollbackFairnessSimulationUI = async function() {
    if (!confirm("⚠️ Son uygulanan simülasyon adımları geri alınacak ve bu adımlarda el değiştiren görevler önceki sahiplerine iade edilecektir.\n\nSüre girişleri, yeni sınavlar ve diğer düzenlemeler korunur. Simülasyondan sonra yeniden değiştirilmiş sınavlar atlanır.\n\nOnaylıyor musunuz?")) {
        return;
    }

    if (typeof rollbackSimulationSnapshot !== 'function') {
        alert("Geri alma fonksiyonu yüklenemedi.");
        return;
    }

    const res = rollbackSimulationSnapshot();
    if (!res || !res.success) {
        alert(res && res.error ? res.error : "Geri alma başarısız oldu.");
        return;
    }

    saveToLocalStorage();
    if (sessionStorage.getItem('isAdmin') === 'true' && typeof saveToBackend === 'function') {
        try { await saveToBackend(); } catch(e) {}
    }

    if (typeof logAction === 'function') {
        logAction('admin', 'Simülasyon Geri Alma', `Son simülasyon geri alındı: ${res.restoredExams.length} sınavın görevlisi önceki haline döndü.${res.skippedExams.length ? ` Sonradan değiştiği için atlanan: ${res.skippedExams.join(', ')}` : ''}`);
    }

    if (typeof renderExams === 'function') renderExams();
    if (typeof renderStaff === 'function') renderStaff();
    if (typeof renderSchedule === 'function') renderSchedule();
    if (typeof renderDashboard === 'function') renderDashboard();
    window.renderFairnessMetricsUI();
    window.runFairnessRebalanceSimulation();
    window.checkFairnessUndoSnapshot();

    if (typeof showToast === 'function') {
        showToast(`↩️ ${res.restoredExams.length} sınavın görevlisi önceki haline döndü.${res.skippedExams.length ? ` ⚠️ Sonradan değiştiği için atlanan: ${res.skippedExams.join(', ')}` : ''}`, res.skippedExams.length ? "warning" : "info");
    } else {
        alert("Simülasyon adımları geri alındı.");
    }
};

window.exportFairnessScenarioExcel = function() {
    const simResult = window._lastFairnessSimResult || (typeof simulateFairnessOptimization === 'function' ? simulateFairnessOptimization(10, window._currentFairnessMode || 'exam') : null);
    if (!simResult) {
        alert("Dışa aktarılacak simülasyon verisi bulunamadı. Lütfen önce simülasyonu çalıştırın.");
        return;
    }

    const mode = window._currentFairnessMode || 'exam';
    const modeName = mode === 'non_exam' ? 'Sinav_Disi' : (mode === 'all' ? 'Genel_Toplam' : 'Sinav_Gozetmenlikleri');
    const todayStr = new Date().toISOString().split('T')[0];
    const filename = `GTU_Adalet_Simulasyonu_Senaryo_${modeName}_${todayStr}.xlsx`;

    function getScore(s) {
        if (mode === 'non_exam') return parseFloat((s.nonExamScore || 0).toFixed(2));
        if (mode === 'exam') return parseFloat((s.totalScore || 0).toFixed(2));
        return parseFloat(((s.totalScore || 0) + (s.nonExamScore || 0)).toFixed(2));
    }

    function getTaskCount(s) {
        if (mode === 'non_exam') return s.nonExamTaskCount || 0;
        if (mode === 'exam') return s.taskCount || 0;
        return (s.taskCount || 0) + (s.nonExamTaskCount || 0);
    }

    const targetAvg = simResult.after.avg;
    const sortedStaff = (simResult.simulatedStaff || []).slice().sort((a, b) => getScore(b) - getScore(a));

    const scenarioRows = [
        ["Sıra", "Gözetmen / Personel Adı", "Mevcut Puan", "Hedef Puan", "Net Değişim (Puan)", "Mevcut Görev", "Hedef Görev", "Görev Farkı", "Ortalamaya Mesafe (Hedef)", "Denge Durumu"]
    ];

    sortedStaff.forEach((s, idx) => {
        const orig = (DB.staff || []).find(x => String(x.id) === String(s.id)) || s;
        const curScore = getScore(orig);
        const tgtScore = getScore(s);
        const diffScore = parseFloat((tgtScore - curScore).toFixed(2));
        const curTasks = getTaskCount(orig);
        const tgtTasks = getTaskCount(s);
        const diffTasks = tgtTasks - curTasks;
        const distFromAvg = parseFloat((tgtScore - targetAvg).toFixed(2));
        let status = Math.abs(distFromAvg) <= 15 ? 'Mükemmel Denge' : (distFromAvg > 15 ? 'Dengeli (Hafif Üst)' : 'Dengeli (Hafif Alt)');

        scenarioRows.push([
            idx + 1,
            s.name,
            curScore,
            tgtScore,
            diffScore >= 0 ? `+${diffScore}` : `${diffScore}`,
            curTasks,
            tgtTasks,
            diffTasks >= 0 ? `+${diffTasks}` : `${diffTasks}`,
            distFromAvg >= 0 ? `+${distFromAvg}` : `${distFromAvg}`,
            status
        ]);
    });

    scenarioRows.push([]);
    scenarioRows.push([
        "HEDEF ÖZETİ",
        `Gini: ${simResult.before.gini.toFixed(4)} ➔ ${simResult.after.gini.toFixed(4)}`,
        `Ort: ${simResult.before.avg} P.`,
        `Hedef Ort: ${simResult.after.avg} P.`,
        `Makas: ${simResult.before.scoreRange} P. ➔ ${simResult.after.scoreRange} P.`,
        "",
        "",
        `Sapma: ±${simResult.after.stdDev} P.`,
        "",
        `Adalet Skoru: %${simResult.after.fairnessScore}`
    ]);

    const actions = simResult.suggestedActions || simResult.proposedSwaps || [];
    const actionRows = [
        ["Adım No", "İşlem Türü", "Devreden / Taraf 1", "Devralan / Taraf 2", "Verilen Sınav(lar)", "Net Puan Etkisi", "Eski Makas", "Yeni Makas", "Kapanan Fark", "Gerekçe"]
    ];

    actions.forEach((act, idx) => {
        if (act.type === 'transfer') {
            actionRows.push([
                idx + 1,
                "Görev Devri (Tek Taraflı)",
                act.fromStaff.name,
                act.toStaff.name,
                `${act.examName} (${act.examScore} P.)`,
                `+${act.examScore} P.`,
                `${act.gapBefore} P.`,
                `${act.gapAfter} P.`,
                `${act.gapReduction} P.`,
                act.rationale || ''
            ]);
        } else if (act.type === 'bilateral_swap') {
            actionRows.push([
                idx + 1,
                "Karşılıklı Görev Takası",
                act.staffA.name,
                act.staffB.name,
                `${act.staffA.name}: ${act.examFromA.name} (${act.examFromA.score} P.) ⇄ ${act.staffB.name}: ${act.examFromB.name} (${act.examFromB.score} P.)`,
                `+${act.netShift} P.`,
                `${act.gapBefore} P.`,
                `${act.gapAfter} P.`,
                `${act.gapReduction} P.`,
                act.rationale || ''
            ]);
        }
    });

    if (typeof window.XLSX !== 'undefined') {
        const wb = XLSX.utils.book_new();
        const wsScenario = XLSX.utils.aoa_to_sheet(scenarioRows);
        const wsActions = XLSX.utils.aoa_to_sheet(actionRows);
        XLSX.utils.book_append_sheet(wb, wsScenario, "En_Iyi_Senaryo");
        XLSX.utils.book_append_sheet(wb, wsActions, "Onerilen_Adimlar");
        XLSX.writeFile(wb, filename);
        if (typeof showToast === 'function') {
            showToast("📊 En İyi Senaryo ve Dengeleme Adımları Excel olarak indirildi!", "success");
        }
    } else {
        let csvContent = "\uFEFF" + scenarioRows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename.replace('.xlsx', '.csv');
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (typeof showToast === 'function') {
            showToast("📊 Senaryo tablosu CSV formatında indirildi!", "success");
        }
    }
};

window.renderFairnessHybridPlan = function(hybridResult) {
    const cont = document.getElementById('fairness-hybrid-container');
    if (!cont) return;

    if (!hybridResult || !Array.isArray(hybridResult.staffPlans) || hybridResult.staffPlans.length === 0) {
        cont.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); font-size: 0.85rem; padding: 30px 10px;">
                Hibrit tahmin verisi hesaplanamadı.
            </div>
        `;
        return;
    }

    const badge = document.getElementById('fairness-hybrid-count-badge');
    if (badge) badge.textContent = `${hybridResult.totalUpcomingSlots} Görev`;

    const safeEsc = (typeof window.escapeHtml === 'function') 
        ? window.escapeHtml 
        : (str => String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

    let html = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-bottom: 12px;">
            <div style="background: rgba(168,85,247,0.15); border: 1px solid rgba(168,85,247,0.3); border-radius: 8px; padding: 8px; text-align: center;">
                <div style="font-size: 0.68rem; color: #d8b4fe; text-transform: uppercase;">Açılacak Finaller</div>
                <div style="font-size: 1.25rem; font-weight: 800; color: white;">${hybridResult.remainingFinalSlots} Slot</div>
            </div>
            <div style="background: rgba(236,72,153,0.15); border: 1px solid rgba(236,72,153,0.3); border-radius: 8px; padding: 8px; text-align: center;">
                <div style="font-size: 0.68rem; color: #f472b6; text-transform: uppercase;">Açılacak Mazeretler</div>
                <div style="font-size: 1.25rem; font-weight: 800; color: white;">${hybridResult.remainingMazeretSlots} Slot</div>
            </div>
            <div style="background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); border-radius: 8px; padding: 8px; text-align: center;">
                <div style="font-size: 0.68rem; color: #fcd34d; text-transform: uppercase;">Açılacak D / Büt</div>
                <div style="font-size: 1.25rem; font-weight: 800; color: white;">${hybridResult.remainingDSlots || 0} Slot</div>
            </div>
            <div style="background: rgba(14,165,233,0.15); border: 1px solid rgba(14,165,233,0.3); border-radius: 8px; padding: 8px; text-align: center;">
                <div style="font-size: 0.68rem; color: #7dd3fc; text-transform: uppercase;">Dönem Sonu Hedef Ort.</div>
                <div style="font-size: 1.25rem; font-weight: 800; color: white;">${hybridResult.hybridTargetAverage.toFixed(1)} P.</div>
            </div>
            <div style="background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.3); border-radius: 8px; padding: 8px; text-align: center;">
                <div style="font-size: 0.68rem; color: #6ee7b7; text-transform: uppercase;">Hedeflenen Gini</div>
                <div style="font-size: 1.25rem; font-weight: 800; color: white;">${hybridResult.projectedFinalGini.toFixed(4)}</div>
            </div>
        </div>

        <div style="background: rgba(147,51,234,0.1); border-left: 3px solid #a855f7; border-radius: 6px; padding: 8px 12px; font-size: 0.76rem; color: #e9d5ff; margin-bottom: 12px; line-height: 1.45;">
            <strong>🔮 Proaktif Adil Ön-Atama Kılavuzu:</strong><br>
            Tahmin motorunun öngördüğü <strong>${hybridResult.totalUpcomingSlots} adet yeni sınav görevi</strong> (Final + Mazeret + D Sınavı/Büt) sisteme girildiğinde, aşağıdaki kotalara göre atanırsa dönem sonunda herhangi bir takas/devir yapmaya gerek kalmadan tüm personel <strong>${hybridResult.hybridTargetAverage.toFixed(1)} Puan</strong> civarında eşitlenecektir.
        </div>

        <div style="overflow-x: auto; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 0.75rem; text-align: left;">
                <thead>
                    <tr style="background: rgba(255,255,255,0.06); color: #94a3b8; border-bottom: 1px solid rgba(255,255,255,0.1);">
                        <th style="padding: 7px 10px;">#</th>
                        <th style="padding: 7px 10px;">Personel Adı</th>
                        <th style="padding: 7px 10px;">Mevcut Puan</th>
                        <th style="padding: 7px 10px; color:#f472b6;">Mazeret Kotası</th>
                        <th style="padding: 7px 10px; color:#c084fc;">Final Kotası</th>
                        <th style="padding: 7px 10px; color:#fbbf24;">D Sınavı Kotası</th>
                        <th style="padding: 7px 10px; color:#38bdf8;">Toplam Yeni Görev</th>
                        <th style="padding: 7px 10px;">Sezon Sonu Tahmini</th>
                        <th style="padding: 7px 10px;">Denge Durumu</th>
                    </tr>
                </thead>
                <tbody>
    `;

    hybridResult.staffPlans.forEach((s, idx) => {
        const rowBg = idx % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent';
        const isPriority = s.totalUpcomingQuota >= 5;
        const priorityBadge = isPriority ? `<span style="background:rgba(236,72,153,0.2); color:#f472b6; border:1px solid rgba(236,72,153,0.4); padding:1px 5px; border-radius:4px; font-size:0.65rem; margin-left:4px;">Öncelikli</span>` : '';

        html += `
            <tr style="background: ${rowBg}; border-bottom: 1px solid rgba(255,255,255,0.05);">
                <td style="padding: 6px 10px; color: #94a3b8;">${idx + 1}</td>
                <td style="padding: 6px 10px; font-weight: 600; color: #f1f5f9;">${safeEsc(s.name)} ${priorityBadge}</td>
                <td style="padding: 6px 10px; color: #cbd5e1;">${s.currentScore.toFixed(1)} P. <small style="color:#94a3b8;">(${s.currentTasks} Görev)</small></td>
                <td style="padding: 6px 10px; font-weight: 700; color: #f472b6;">${s.mazeretQuota > 0 ? `+${s.mazeretQuota} Mazeret` : '-'}</td>
                <td style="padding: 6px 10px; font-weight: 700; color: #c084fc;">+${s.finalQuota} Final</td>
                <td style="padding: 6px 10px; font-weight: 700; color: #fbbf24;">${s.dQuota > 0 ? `+${s.dQuota} D Sınavı` : '-'}</td>
                <td style="padding: 6px 10px; font-weight: 800; color: #38bdf8;">+${s.totalUpcomingQuota} Görev</td>
                <td style="padding: 6px 10px; font-weight: 700; color: #67e8f9;">${s.projectedScore.toFixed(1)} P. <small style="color:#94a3b8;">(${s.projectedTasks} Görev)</small></td>
                <td style="padding: 6px 10px; color: #34d399; font-weight: 600;">${s.status}</td>
            </tr>
        `;
    });

    html += `
                </tbody>
            </table>
        </div>
    `;

    cont.innerHTML = html;
};

window.publishSingleFairnessProposal = function(actionIndex) {
    const simResult = window._lastFairnessSimResult;
    const actions = simResult ? (simResult.suggestedActions || simResult.proposedSwaps || []) : [];
    const action = actions[actionIndex];
    if (!action) return;

    if (typeof createFairnessSwapProposal !== 'function') {
        alert("P2P teklif motoru yüklenemedi.");
        return;
    }

    const prop = createFairnessSwapProposal(action);
    if (!prop) {
        alert("Teklif oluşturulamadı.");
        return;
    }
    notifyFairnessChanges([], [action]);

    saveToLocalStorage();
    if (sessionStorage.getItem('isAdmin') === 'true' && typeof saveToBackend === 'function') {
        saveToBackend();
    }

    if (typeof logAction === 'function') {
        logAction('admin', 'P2P Takas Teklifi Gönderildi', `${action.type === 'transfer' ? action.fromStaff.name + ' ➔ ' + action.toStaff.name : action.staffA.name + ' ⇄ ' + action.staffB.name} takas önerisi asistanların onayına sunuldu.`);
    }

    if (typeof showToast === 'function') {
        showToast("📤 Teklif ilgili asistanların profiline iletildi!", "success");
    } else {
        alert("Teklif asistanların onayına gönderildi.");
    }
};

window.publishAllFairnessProposalsToStaff = function() {
    const simResult = window._lastFairnessSimResult;
    const actions = simResult ? (simResult.suggestedActions || simResult.proposedSwaps || []) : [];
    if (actions.length === 0) {
        alert("İletilecek öneri adımı bulunamadı.");
        return;
    }

    if (typeof createFairnessSwapProposal !== 'function') {
        alert("P2P teklif motoru yüklenemedi.");
        return;
    }

    let createdCount = 0;
    const created = [];
    actions.forEach(act => {
        const prop = createFairnessSwapProposal(act);
        if (prop) { createdCount++; created.push(act); }
    });
    notifyFairnessChanges([], created);

    saveToLocalStorage();
    if (sessionStorage.getItem('isAdmin') === 'true' && typeof saveToBackend === 'function') {
        saveToBackend();
    }

    if (typeof logAction === 'function') {
        logAction('admin', 'Toplu P2P Takas Teklifi', `${createdCount} adet adalet takası/devri asistanların profiline teklif olarak iletildi.`);
    }

    if (typeof showToast === 'function') {
        showToast(`📤 ${createdCount} adet takas teklifi asistanların onayına iletildi!`, "success");
    } else {
        alert(`${createdCount} adet takas teklifi asistanlara iletildi.`);
    }
};

/**
 * Takas teklifini yalnızca teklifin muhatabı kendi cihazından onaylayabilir/reddedebilir.
 * Yönetici başkasının profiline bakarken ya da başka birinin adı seçiliyken onay verilemez.
 */
window.canActOnFairnessProposal = function(staffId) {
    const device = (typeof getDeviceStaffId === 'function') ? getDeviceStaffId() : null;
    if (device && String(device) === String(staffId)) return true;
    const staff = (DB.staff || []).find(s => String(s.id) === String(staffId));
    alert(`Bu teklifi yalnızca ${staff ? staff.name : 'teklifin sahibi'} kendi cihazından onaylayabilir veya reddedebilir.`);
    return false;
};

window.acceptP2PFairnessSwap = async function(proposalId, staffId) {
    if (typeof acceptFairnessProposal !== 'function') {
        alert("Takas kabul fonksiyonu yüklenemedi.");
        return;
    }

    if (!window.canActOnFairnessProposal(staffId)) return;

    const res = acceptFairnessProposal(proposalId, staffId);
    if (!res || !res.success) {
        alert(res && res.error ? res.error : "İşlem yapılamadı.");
        // Süresi dolan / geçersizleşen teklif kapatıldıysa bunu da kaydet
        saveToLocalStorage();
        if (typeof saveToBackend === 'function') { try { await saveToBackend(); } catch (e) {} }
        if (typeof renderProfile === 'function') renderProfile();
        return;
    }
    if (typeof logAction === 'function') {
        const p = (DB.requests || []).find(r => String(r.id) === String(proposalId));
        if (p) logAction('user', res.status === 'completed' ? 'Adalet Takası Tamamlandı' : 'Adalet Takası Onayı',
            res.status === 'completed'
                ? `${p.fromStaffName}: ${p.fromExamName}${p.toExamName ? ` ⇄ ${p.toStaffName}: ${p.toExamName}` : ` → ${p.toStaffName}`} (iki taraf onayladı)`
                : `${p.fromExamName}${p.toExamName ? ` ⇄ ${p.toExamName}` : ''} teklifine onay verildi, karşı taraf bekleniyor.`);
    }

    saveToLocalStorage();
    if (typeof saveToBackend === 'function') {
        try { await saveToBackend(); } catch(e) {}
    }

    if (typeof renderProfile === 'function') renderProfile();
    if (typeof updateNotificationBadge === 'function') updateNotificationBadge();
    if (typeof renderExams === 'function') renderExams();
    if (typeof renderStaff === 'function') renderStaff();

    if (typeof showToast === 'function') {
        showToast(res.message, res.status === 'completed' ? 'success' : 'info');
    } else {
        alert(res.message);
    }
};

window.rejectP2PFairnessSwap = async function(proposalId, staffId) {
    if (typeof rejectFairnessProposal !== 'function') {
        alert("Takas red fonksiyonu yüklenemedi.");
        return;
    }

    if (!window.canActOnFairnessProposal(staffId)) return;

    const res = rejectFairnessProposal(proposalId, staffId);
    if (!res || !res.success) {
        alert(res && res.error ? res.error : "İşlem yapılamadı.");
        return;
    }

    saveToLocalStorage();
    if (typeof saveToBackend === 'function') {
        try { await saveToBackend(); } catch(e) {}
    }

    if (typeof renderProfile === 'function') renderProfile();
    if (typeof showToast === 'function') {
        showToast("Takas teklifi reddedildi.", "info");
    }
};


//  ⚡ VİZE / FİNAL SİHİRBAZI — Toplu Sinav Dönemi Planlayici
//  Katalogdaki 127 dersi filtreleyip toplu sinav oluşturur.
// =============================================================

window._batchPlannerFilter = 'all';
window._batchPlannerSearch = '';
window._batchPlannerData = []; // filtrelenmiş katalog

/**
 * Sihirbaz modalini açar ve listeyi başlangiç durumuna getirir.
 */
window.openBatchExamPlanner = function() {
    const modal = document.getElementById('modal-batch-exam-planner');
    if (!modal) return;

    window._batchPlannerFilter = 'all';
    window._batchPlannerSearch = '';

    // Filtre sekmelerini sifirla
    const tabs = document.querySelectorAll('#batch-planner-year-tabs .tab-btn');
    tabs.forEach((btn, i) => { btn.classList.toggle('active', i === 0); });

    // Arama kutusunu temizle
    const searchEl = document.getElementById('batch-planner-search');
    if (searchEl) searchEl.value = '';

    // Varsayilan sinav türünü katalog tipinden belirle (DB.examTypes varsa ilk siradaki)
    const typeSelect = document.getElementById('batch-default-type');
    if (typeSelect && DB.examTypes && DB.examTypes.length) {
        typeSelect.innerHTML = DB.examTypes.map(t => `<option>${t}</option>`).join('');
    }

    renderBatchPlannerList('all', '');
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
};

/**
 * Sihirbaz modalini kapatir.
 */
window.closeBatchExamPlanner = function() {
    const modal = document.getElementById('modal-batch-exam-planner');
    if (modal) modal.classList.add('hidden');
    document.body.style.overflow = '';
};

/**
 * Yil / Düzey filtresi ve arama sorgusuna göre ders listesini render eder.
 */
window.renderBatchPlannerList = function(yearFilter, searchQuery) {
    const container = document.getElementById('batch-planner-list');
    const countEl = document.getElementById('batch-planner-course-count');
    const selectedCountEl = document.getElementById('batch-planner-selected-count');
    if (!container) return;

    const catalog = (typeof getCourseCatalog === 'function')
        ? getCourseCatalog()
        : (DB.courseCatalog || (typeof DEFAULT_COURSE_CATALOG !== 'undefined' ? DEFAULT_COURSE_CATALOG : []));

    const q = (searchQuery || '').trim().toLowerCase();

    const filtered = catalog.filter(c => {
        if (yearFilter !== 'all') {
            if (yearFilter === 'Servis') {
                if (c.year !== 'Servis') return false;
            } else if (yearFilter === 'Lisansüstü') {
                if (c.year !== 'Lisansüstü') return false;
            } else {
                if (parseInt(c.year) !== parseInt(yearFilter)) return false;
            }
        }
        if (q) {
            const hay = `${c.code} ${c.name} ${c.lecturer || ''} ${c.lang || ''} ${c.term || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    window._batchPlannerData = filtered;
    if (countEl) countEl.textContent = filtered.length;

    // Mevcut sinavlari referans al (mükerrerlik uyarisi için)
    const existingExamNames = new Set((DB.exams || []).map(e => (e.name || '').toLowerCase()));

    if (filtered.length === 0) {
        container.innerHTML = `<div style="text-align:center;padding:3rem;color:var(--text-muted);">Filtreyle eşleşen ders bulunamadi.</div>`;
        if (selectedCountEl) selectedCountEl.textContent = '0';
        return;
    }

    container.innerHTML = filtered.map((c, idx) => {
        const courseKey = `${c.code} - ${c.name}`;
        const isDuplicate = [...existingExamNames].some(en => en.includes(c.code.toLowerCase()) || en.includes(c.name.toLowerCase()));
        const yearBadgeMap = { 1: '#3b82f6', 2: '#8b5cf6', 3: '#10b981', 4: '#f59e0b', 'Lisansüstü': '#ec4899', 'Servis': '#06b6d4' };
        const yearBadgeColor = yearBadgeMap[c.year] || '#94a3b8';
        const yearLabel = c.year === 'Lisansüstü' ? 'Lisansüstü' : c.year === 'Servis' ? 'Servis' : `${c.year}. Sinif`;

        return `<div class="batch-course-row" data-idx="${idx}" style="display:grid;grid-template-columns:auto 1fr auto auto auto auto auto auto;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.04);background:${idx % 2 === 0 ? 'rgba(0,0,0,0.1)' : 'transparent'};min-height:44px;transition:background 0.15s;" onmouseover="this.style.background='rgba(99,102,241,0.07)'" onmouseout="this.style.background='${idx % 2 === 0 ? 'rgba(0,0,0,0.1)' : 'transparent'}'">
            <input type="checkbox" class="batch-course-check" data-idx="${idx}" onchange="updateBatchSelectedCount()"
                style="width:16px;height:16px;accent-color:#7c3aed;cursor:pointer;flex-shrink:0;">
            <div style="min-width:0;">
                ${isDuplicate ? '<span title="Bu ders için sistemde zaten sinav mevcut" style="color:#f59e0b;margin-right:4px;font-size:0.9rem;">⚠️</span>' : ''}
                <span style="font-weight:600;font-size:0.85rem;color:white;">${c.code}</span>
                <span style="color:var(--text-muted);font-size:0.8rem;margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;display:inline-block;vertical-align:middle;">${c.name}</span>
                <span style="display:inline-block;margin-left:6px;padding:1px 7px;border-radius:4px;font-size:0.7rem;font-weight:700;background:${yearBadgeColor}22;color:${yearBadgeColor};border:1px solid ${yearBadgeColor}44;">${yearLabel}</span>
            </div>
            <span style="font-size:0.75rem;color:#a5b4fc;white-space:nowrap;max-width:130px;overflow:hidden;text-overflow:ellipsis;" title="${c.lecturer || ''}">${c.lecturer ? '👤 ' + c.lecturer.replace(/^(Prof\.|Doç\.|Dr\.|Araş\.\s*Gör\.|Öğr\.\s*Gör\.)\s*/i,'').split(' ').slice(-2).join(' ') : '—'}</span>
            <input type="date" class="batch-row-date" data-idx="${idx}"
                style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);padding:4px 6px;border-radius:6px;color:white;font-size:0.8rem;width:120px;">
            <input type="time" class="batch-row-time" data-idx="${idx}" value="09:00"
                style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);padding:4px 6px;border-radius:6px;color:white;font-size:0.8rem;width:85px;">
            <input type="number" class="batch-row-duration" data-idx="${idx}" value="90" min="30" max="300"
                style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);padding:4px 6px;border-radius:6px;color:white;font-size:0.8rem;width:65px;" placeholder="dk">
            <input type="text" class="batch-row-location" data-idx="${idx}" placeholder="Salon"
                style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);padding:4px 6px;border-radius:6px;color:white;font-size:0.8rem;width:90px;">
            <input type="number" class="batch-row-proctors" data-idx="${idx}" value="2" min="1" max="10"
                style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);padding:4px 6px;border-radius:6px;color:white;font-size:0.8rem;width:55px;" placeholder="Göz.">
        </div>`;
    }).join('');

    if (selectedCountEl) selectedCountEl.textContent = '0';
};

/**
 * Filtre sekmesi değiştirildiğinde çağrilir.
 */
window.filterBatchPlanner = function(yearFilter, btnEl, searchOverride) {
    window._batchPlannerFilter = yearFilter;

    if (btnEl) {
        const tabs = document.querySelectorAll('#batch-planner-year-tabs .tab-btn');
        tabs.forEach(b => b.classList.remove('active'));
        btnEl.classList.add('active');
    }

    const q = searchOverride !== undefined ? searchOverride : (document.getElementById('batch-planner-search')?.value || '');
    window._batchPlannerSearch = q;
    renderBatchPlannerList(yearFilter, q);
};

/**
 * Tüm satirlarin checkbox durumunu değiştirir.
 */
window.selectAllBatchCourses = function(checked) {
    document.querySelectorAll('.batch-course-check').forEach(cb => { cb.checked = checked; });
    updateBatchSelectedCount();
};

/**
 * Seçili ders sayisini footer'da günceller.
 */
window.updateBatchSelectedCount = function() {
    const count = document.querySelectorAll('.batch-course-check:checked').length;
    const el = document.getElementById('batch-planner-selected-count');
    if (el) el.textContent = count;
};

/**
 * Global varsayilan değerleri seçili satirlara toplu olarak uygular.
 */
window.applyBatchPlannerDefaults = function() {
    const type = document.getElementById('batch-default-type')?.value || 'Vize';
    const date = document.getElementById('batch-default-date')?.value || '';
    const time = document.getElementById('batch-default-time')?.value || '09:00';
    const duration = document.getElementById('batch-default-duration')?.value || '90';
    const location = document.getElementById('batch-default-location')?.value || '';
    const proctors = document.getElementById('batch-default-proctors')?.value || '2';

    const checkedBoxes = document.querySelectorAll('.batch-course-check:checked');
    if (checkedBoxes.length === 0) {
        if (typeof showToast === 'function') showToast('⚠️ Önce uygulanacak dersleri seçin.', 'warning');
        else alert('Önce uygulanacak dersleri seçin.');
        return;
    }

    checkedBoxes.forEach(cb => {
        const idx = cb.dataset.idx;
        const row = document.querySelector(`[data-idx="${idx}"].batch-course-row`) || cb.closest('.batch-course-row');
        if (!row) return;
        const dateEl = row.querySelector('.batch-row-date');
        const timeEl = row.querySelector('.batch-row-time');
        const durationEl = row.querySelector('.batch-row-duration');
        const locationEl = row.querySelector('.batch-row-location');
        const proctorsEl = row.querySelector('.batch-row-proctors');
        if (date && dateEl) dateEl.value = date;
        if (time && timeEl) timeEl.value = time;
        if (duration && durationEl) durationEl.value = duration;
        if (location && locationEl) locationEl.value = location;
        if (proctors && proctorsEl) proctorsEl.value = proctors;
    });

    if (typeof showToast === 'function')
        showToast(`✅ ${checkedBoxes.length} derse varsayilan değerler uygulandi.`, 'success');
};

/**
 * Seçili dersler için DB.exams'a toplu sınav ekler.
 * withAssign = true ise her sınava girilen sayıda gözetmen, sistemin adil dağıtım kuralıyla atanır
 * (o saatte uygun olanlar arasından puanı en düşük olan; findBestProctor).
 */
window.createBatchExams = async function(withAssign = false) {
    const type = document.getElementById('batch-default-type')?.value || 'Vize';
    const checkedBoxes = document.querySelectorAll('.batch-course-check:checked');

    if (checkedBoxes.length === 0) {
        if (typeof showToast === 'function') showToast('⚠️ En az bir ders seçin.', 'warning');
        else alert('En az bir ders seçin.');
        return;
    }

    const catalog = window._batchPlannerData || [];
    const errors = [];
    const rows = [];

    checkedBoxes.forEach(cb => {
        const course = catalog[parseInt(cb.dataset.idx, 10)];
        const row = cb.closest('.batch-course-row');
        if (!course || !row) return;
        const date = row.querySelector('.batch-row-date')?.value || '';
        const time = row.querySelector('.batch-row-time')?.value || '';
        const duration = parseInt(row.querySelector('.batch-row-duration')?.value || '90', 10) || 90;
        const location = (row.querySelector('.batch-row-location')?.value || '').trim();
        const required = Math.max(1, Math.min(10, parseInt(row.querySelector('.batch-row-proctors')?.value || '1', 10) || 1));
        if (!date) { errors.push(`${course.code}: tarih girilmedi`); return; }
        if (!time) { errors.push(`${course.code}: saat girilmedi`); return; }
        rows.push({ course, date, time, duration, location, required });
    });

    if (!rows.length) {
        alert('Hiç sınav oluşturulamadı:\n' + errors.join('\n'));
        return;
    }

    const totalSlots = rows.reduce((t, r) => t + r.required, 0);
    const draft = !!DB.isDraftMode;
    const draftNote = draft ? '\n(Taslak modu açık: sınavlar taslak olarak eklenir.)' : '';
    const question = withAssign
        ? `${rows.length} sınav eklenecek ve toplam ${totalSlots} gözetmenlik görevi otomatik dağıtılacak.${draftNote}\n\nDevam edilsin mi?`
        : `${rows.length} sınav gözetmensiz olarak eklenecek.${draftNote}\n\nDevam edilsin mi?`;
    if (!confirm(question)) return;

    // Geri alınabilsin diye önce anlık yedek
    if (typeof takeSnapshot === 'function') takeSnapshot('Vize / Final Sihirbazı');
    if (typeof saveAutoSnapshot === 'function') saveAutoSnapshot(DB, 'Vize / Final Sihirbazı öncesi');

    const capacityDefault = parseInt(document.getElementById('batch-default-capacity')?.value || '', 10);
    const created = [];
    const usedIds = new Set((DB.exams || []).map(e => String(e.id)));
    let idSeed = Date.now();

    rows.forEach(r => {
        // Bitiş saatiyle birlikte yazılır (HH:MM-HH:MM); sistemin her yeri başlangıç saatini okur
        const [h, m] = r.time.split(':').map(Number);
        const endTotal = h * 60 + m + r.duration;
        const pad = (n) => String(n).padStart(2, '0');
        const timeRange = `${pad(h)}:${pad(m)}-${pad(Math.floor(endTotal / 60) % 24)}:${pad(endTotal % 60)}`;

        let id = idSeed++;
        while (usedIds.has(String(id))) id = idSeed++;
        usedIds.add(String(id));

        const start = getSafeDate(r.date, timeRange);
        const newExam = {
            id,
            name: `${r.course.code} - ${r.course.name}`,
            lecturer: r.course.lecturer || '',
            date: r.date,
            time: timeRange,
            duration: r.duration,
            location: r.location || 'Belirsiz',
            capacity: Number.isFinite(capacityDefault) && capacityDefault > 0 ? capacityDefault : '',
            type,
            requiredProctors: r.required,
            proctorIds: [],
            proctorId: null,
            isNonExam: false,
            katsayi: (typeof getKatsayi === 'function') ? getKatsayi(start, r.duration, id) : parseFloat((r.duration / 60).toFixed(2)),
            score: (typeof calculateScore === 'function') ? calculateScore(start, r.duration, id) : 0,
            isDraft: draft,
            createdAt: new Date().toISOString()
        };
        DB.exams.push(newExam);
        created.push(newExam);
    });

    // Gözetmen ataması: en çok gözetmen isteyen ve puanı yüksek (zor) sınavlar önce
    let assigned = 0;
    const shortages = [];
    if (withAssign) {
        // Kıt sınavlar (uygun aday sayısı istenen gözetmen sayısına çok yakın) önce; diğerleri eskisi gibi
        const eskiSira = (a, b) => (b.requiredProctors - a.requiredProctors) || ((b.score || 0) - (a.score || 0));
        const order = (typeof atamaSirasi === 'function')
            ? atamaSirasi(created, ex => ex.requiredProctors, eskiSira)
            : created.slice().sort(eskiSira);
        const nowNotif = new Date().toISOString();
        order.forEach(ex => {
            for (let i = 0; i < ex.requiredProctors; i++) {
                // Seçilen kişi sınava eklendiği için bir sonraki turda "aynı saatte görevi var" sayılır
                const best = findBestProctor(ex.date, ex.time, ex.duration, null, false, '', ex);
                if (!best) break;
                if (typeof noteAtamaYontemi === 'function') noteAtamaYontemi(ex.id, 'otomatik');
                ex.proctorIds.push(best.id);
                ex.proctorId = ex.proctorIds[0];
                best.totalScore = parseFloat(((best.totalScore || 0) + (ex.score || 0)).toFixed(2));
                best.taskCount = (best.taskCount || 0) + 1;
                assigned++;
                if (!ex.isDraft) {
                    if (!DB.notifications) DB.notifications = {};
                    if (!Array.isArray(DB.notifications[best.id])) DB.notifications[best.id] = [];
                    DB.notifications[best.id].unshift({
                        id: Date.now() + Math.floor(Math.random() * 100000),
                        message: `📅 Yeni Görev: "${ex.name}" (${formatTarih(ex.date)} - ${ex.time}) sınavına gözetmen olarak atandınız.`,
                        type: 'new_assignment',
                        createdAt: nowNotif,
                        isRead: false
                    });
                }
            }
            if (ex.proctorIds.length < ex.requiredProctors) {
                shortages.push(`${ex.name} (${formatTarih(ex.date)} ${ex.time}): ${ex.proctorIds.length}/${ex.requiredProctors}`);
            }
        });
    }

    if (typeof logAction === 'function') {
        logAction('admin', 'Vize / Final Sihirbazı',
            `${created.length} sınav eklendi${withAssign ? `, ${assigned}/${totalSlots} gözetmenlik görevi otomatik dağıtıldı` : ' (gözetmensiz)'}${draft ? ' [taslak]' : ''}.`);
    }

    // Kaydet ve arayüzü güncelle
    if (typeof saveToLocalStorage === 'function') saveToLocalStorage();
    if (typeof renderExams === 'function') renderExams();
    if (typeof renderSchedule === 'function') renderSchedule();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (withAssign && typeof renderStaff === 'function') renderStaff();
    closeBatchExamPlanner();
    if (typeof saveToBackend === 'function') { try { await saveToBackend(); } catch (e) { console.error('Sihirbaz kaydı:', e); } }

    let msg = `✅ ${created.length} sınav eklendi${draft ? ' (taslak)' : ''}.`;
    if (withAssign) msg += `\n👥 ${assigned} / ${totalSlots} gözetmenlik görevi adil dağıtım kuralıyla atandı.`;
    if (shortages.length) {
        msg += `\n\n⚠️ Uygun gözetmen bulunamadığı için eksik kalan sınavlar:\n• ${shortages.slice(0, 10).join('\n• ')}`;
        if (shortages.length > 10) msg += `\n… ve ${shortages.length - 10} sınav daha`;
    }
    if (errors.length) msg += `\n\n⏭️ Atlanan dersler:\n• ${errors.slice(0, 10).join('\n• ')}`;
    msg += `\n\nBir yanlışlık olursa "Geri Al" düğmesiyle ya da "Yedek Geçmişi & Kurtarma" penceresindeki "Vize / Final Sihirbazı öncesi" yedeğiyle geri dönebilirsiniz.`;
    alert(msg);
};

// ==========================================
// EXCEL (CSV) ÇIKTISI ALMA
// ==========================================
window.exportScheduleToExcel = function() {
    if (!DB || !DB.exams || DB.exams.length === 0) {
        alert("Dişa aktarilacak sinav bulunamadi.");
        return;
    }

    let csvContent = "\uFEFF"; // UTF-8 BOM, Excel'de Türkçe karakterlerin düzgün görünmesi için
    csvContent += "Kategori,Yıl/Sınıf,Tür,Ders/Sinav,Dersi Veren,Derslik/Yer,Tarih,Saat,Sure (Dk),Atanan Gozetmenler\n";

    const sortedExams = [...DB.exams].sort((a, b) => {
        const grpA = getCourseGroup(a.name, a.courseCode);
        const grpB = getCourseGroup(b.name, b.courseCode);
        if (grpA.order !== grpB.order) return grpA.order - grpB.order;
        if (grpA.order >= 1 && grpA.order <= 5) {
            const numA = getCourseNumber(a.name, a.courseCode);
            const numB = getCourseNumber(b.name, b.courseCode);
            if (numA !== numB) return numA - numB;
            return (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || '');
        } else {
            return (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || '');
        }
    });

    sortedExams.forEach(ex => {
        const grp = getCourseGroup(ex.name, ex.courseCode);
        const category = grp.title.replace(/[^\w\s\(\)\.\/çğıöşüÇĞİÖŞÜ-]/g, '').trim();
        const yearLabel = grp.badge;
        const type = (ex.type || '').toUpperCase();
        const name = (ex.name || '').replace(/,/g, ' ');
        const lecturer = (ex.lecturer || '').replace(/,/g, ' ');
        const location = (ex.location || '').replace(/,/g, ' ');
        const date = ex.date ? formatTarih(ex.date) : '';
        const time = ex.time || '';
        const duration = ex.duration || '';
        
        const pIds = ex.proctorIds || (ex.proctorId ? [ex.proctorId] : []);
        let proctors = pIds.map(pid => {
            const s = DB.staff.find(staff => String(staff.id) === String(pid));
            return s ? s.name : '';
        }).filter(n => n).join(' & ');
        
        if (!proctors && ex.proctorName) proctors = ex.proctorName;
        proctors = proctors.replace(/,/g, ' '); // Virgülleri temizle ki sütunlar kaymasin

        const row = `${category},${yearLabel},${type},${name},${lecturer},${location},${date},${time},${duration},${proctors}`;
        csvContent += row + "\n";
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    const filename = `Sinav_Programi_${dateStr}.csv`;

    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    if (typeof window.showToast === 'function') {
        window.showToast("Sinav programi başariyla Excel (CSV) formatinda indirildi.", "success");
    }
};










// Modal dışına tıklandığında süre güncelleme modalını kapat
window.addEventListener('DOMContentLoaded', () => {
    const durModal = document.getElementById('modal-update-duration');
    if (durModal) {
        durModal.addEventListener('click', (e) => {
            if (e.target === durModal) closeUpdateDurationModal();
        });
    }
});

    const archiveModal = document.getElementById('modal-course-history-archive');
    if (archiveModal) {
        archiveModal.addEventListener('click', (e) => {
            if (e.target === archiveModal) closeCourseHistoryArchiveModal();
        });
    }
