(function () {
  const isEmbedded = window !== window.parent;
  const api = window.gameshub || (window.parent && window.parent.gameshub);
  const TAB_ORDER = ['telemetry', 'fans', 'peripherals', 'social', 'alerts'];

  let sleepArmed = false;
  let sleepTimer = null;
  let activeTab = 'telemetry';
  let latestTelemetry = null;
  let latestPeripherals = null;
  let latestSocial = null;
  let latestAlerts = { settings: { enabled: true, epicFreebies: true, wishlistDrops: true, driverUpdates: true, telegramConfigured: false, telegramChatId: '' }, items: [], unreadCount: 0, lastCheckAt: null };
  let alertsStatusMsg = '';
  let alertsStatusTone = 'emerald';
  let alertsChecking = false;
  let tgTokenDraft = '';
  let tgChatDraft = '';
  let tgGuideOpen = false;
  let latestGpu3D = null;
  let latestHud = { mode: 'off', position: 'top-left' };
  const HUD_POS_ORDER = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  const HUD_POS_LABELS = { 'top-left': 'Alto SX', 'top-right': 'Alto DX', 'bottom-right': 'Basso DX', 'bottom-left': 'Basso SX' };

  function updateHudStrip(h) {
    if (!h) return;
    latestHud = h;
    setText('ovHudPosLabel', HUD_POS_LABELS[h.position] || h.position);
    document.querySelectorAll('.ov-hud-btn').forEach(btn => {
      const act = btn.dataset.hudMode === h.mode;
      btn.classList.toggle('border-emerald-400/70', act);
      btn.classList.toggle('bg-emerald-950/50', act);
      btn.classList.toggle('text-emerald-200', act);
    });
  }
  let lastCaseRenderKey = '';
  let lastPerifKey = '';
  let lastSocialKey = '';
  let lastAlertsKey = '';
  let stepTimers = {};
  let lastStepAt = {};
  let pendingSteps = {};
  let pollTimer = null;

  function renderSlider(pct, variant = '') {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const fillCls = variant === 'sky' ? 'gh-slider-fill gh-slider-fill-sky'
      : (variant === 'fuchsia' ? 'gh-slider-fill gh-slider-fill-fuchsia' : 'gh-slider-fill');
    return `<div class="gh-slider-track"><div class="${fillCls}" style="width:${p}%"></div><div class="gh-slider-thumb" style="left:${p}%"></div></div>`;
  }

  function isRecentlyStepped(key) {
    return Boolean(lastStepAt[key] && Date.now() - lastStepAt[key] < 1500);
  }

  function scheduleStep(key, delayMs, fn) {
    lastStepAt[key] = Date.now();
    clearTimeout(stepTimers[key]);
    stepTimers[key] = setTimeout(() => {
      Promise.resolve(fn()).finally(() => {
        delete pendingSteps[key];
      });
    }, delayMs);
  }

  function renderLed(pct, hot = false) {
    const lit = Math.round((Math.max(0, Math.min(100, pct || 0)) / 100) * 12);
    return Array.from({ length: 12 }, (_, i) =>
      `<span class="${i < lit ? (hot || i >= 10 ? 'gh-led-seg lit-hot' : 'gh-led-seg lit') : 'gh-led-seg'}"></span>`
    ).join('');
  }

  function tempClass(t) {
    if (t === null || t === undefined) return 'text-white/50';
    if (t >= 85) return 'gh-temp-hot';
    if (t >= 72) return 'gh-temp-warm';
    return 'gh-temp-ok';
  }

  const esc = window.GH_ESC || (str => String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  function updateAdlxQuickStrip(d3) {
    if (!d3) return;
    latestGpu3D = d3;
    const styleBtn = (id, label, item, extra) => {
      const el = document.getElementById(id);
      if (!el) return;
      const en = item && item.enabled;
      el.textContent = extra || label;
      el.classList.toggle('border-emerald-400/70', Boolean(en));
      el.classList.toggle('bg-emerald-950/50', Boolean(en));
      el.classList.toggle('text-emerald-200', Boolean(en));
    };
    styleBtn('ovQFsr4', 'FSR 4', d3.fsr4);
    styleBtn('ovQAfmf', 'AFMF 2', d3.afmf2);
    styleBtn('ovQAlag', 'Anti-Lag', d3.antiLag);
    const cap = d3.frtc && d3.frtc.enabled ? `${d3.frtc.fps} FPS` : 'Cap OFF';
    styleBtn('ovQCap', 'Cap FPS', d3.frtc, cap);
  }

  async function refreshGpu3D() {
    try {
      if (api.getGpu3D) {
        const d3 = await api.getGpu3D();
        if (d3) updateAdlxQuickStrip(d3);
      }
    } catch {}
  }

  function startTabPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (activeTab === 'telemetry') {
      refreshGpu3D();
    } else if (activeTab === 'peripherals') {
      refreshPeripherals();
      pollTimer = setInterval(refreshPeripherals, 2500);
    } else if (activeTab === 'social') {
      refreshSocial();
      pollTimer = setInterval(refreshSocial, 2500);
    } else if (activeTab === 'alerts') {
      refreshAlerts();
      pollTimer = setInterval(refreshAlerts, 15000);
    }
  }

  function updateAlertsBadge(al) {
    const badge = document.getElementById('ovAlertsBadge');
    if (!badge) return;
    const n = Number(al?.unreadCount || 0);
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function setAlertsStatus(msg, tone = 'emerald') {
    alertsStatusMsg = msg || '';
    alertsStatusTone = tone;
    const el = document.getElementById('ovAlertsStatus');
    if (el) {
      el.textContent = alertsStatusMsg;
      el.className = alertsStatusMsg
        ? `text-[10px] font-mono ${tone === 'rose' ? 'text-rose-300' : (tone === 'amber' ? 'text-amber-200' : 'text-emerald-300')}`
        : 'hidden';
    }
  }

  async function refreshAlerts() {
    try {
      if (!api || !api.cmd) return;
      const data = await api.cmd('alertsGetState');
      if (!data) return;
      latestAlerts = data;
      updateAlertsBadge(data);
      const ae = document.activeElement;
      if (ae && (ae.id === 'ovTgTokenInput' || ae.id === 'ovTgChatInput')) return;
      renderAlerts(data);
    } catch {}
  }

  async function refreshPeripherals() {
    try {
      const data = await api.getPeripherals();
      if (data) renderPeripherals(data);
    } catch {}
  }

  async function refreshSocial() {
    try {
      const data = await api.getSocial();
      if (data) renderSocial(data);
    } catch {}
  }

  function setTab(tab) {
    activeTab = TAB_ORDER.includes(tab) ? tab : 'telemetry';
    const panes = {
      telemetry: 'ovPaneTelemetry',
      fans: 'ovPaneFans',
      peripherals: 'ovPanePeripherals',
      social: 'ovPaneSocial',
      alerts: 'ovPaneAlerts'
    };
    const btns = {
      telemetry: 'ovTabBtnTelemetry',
      fans: 'ovTabBtnFans',
      peripherals: 'ovTabBtnPeripherals',
      social: 'ovTabBtnSocial',
      alerts: 'ovTabBtnAlerts'
    };
    TAB_ORDER.forEach(t => {
      const p = document.getElementById(panes[t]);
      const b = document.getElementById(btns[t]);
      if (p) p.classList.toggle('hidden', activeTab !== t);
      if (b) b.classList.toggle('active', activeTab === t);
    });
    focusIdxClear();
    startTabPolling();
    applyFocus();
  }

  const ovNav = window.GH_SPATIAL_NAV.createNavigator({
    getElements: () => {
      const paneIds = {
        telemetry: 'ovPaneTelemetry',
        fans: 'ovPaneFans',
        peripherals: 'ovPanePeripherals',
        social: 'ovPaneSocial',
        alerts: 'ovPaneAlerts'
      };
      const pane = document.getElementById(paneIds[activeTab]);
      const items = pane ? Array.from(pane.querySelectorAll('[data-ov-focus="1"]')) : [];
      const sleepBtn = document.getElementById('ovSleepBtn');
      const hideBtn = document.getElementById('ovHideBtn');
      if (sleepBtn) items.push(sleepBtn);
      if (hideBtn) items.push(hideBtn);
      return items;
    },
    rowTolerance: 16,
    scrollBehavior: 'auto',
    onBeforeHorizontal: (el, dir) => {
      if (el && el.dataset && el.dataset.stepper) {
        stepControl(el.dataset.stepper, stepFor(el.dataset.stepper, dir));
        return true;
      }
      return false;
    },
    onActivate: el => {
      if (el && !el.dataset.stepper) el.click();
    }
  });

  function focusIdxClear() {
    ovNav.reset();
  }

  function applyFocus(targetEl, scroll = false) {
    return ovNav.syncFocus(targetEl || null, { scroll });
  }

  function drawSparkline(history) {
    const canvas = document.getElementById('ovSparkline');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(167,139,250,0.12)';
    ctx.lineWidth = 1;
    for (let y = 14; y < h; y += 15) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    if (!Array.isArray(history) || history.length < 2) return;
    const stepX = w / Math.max(1, 29);
    const startOffset = Math.max(0, 30 - history.length);
    function plotLine(key, color, fill) {
      ctx.beginPath();
      history.forEach((pt, i) => {
        const x = (startOffset + i) * stepX;
        const val = Math.max(0, Math.min(100, pt[key] || 0));
        const y = h - 3 - (val / 100) * (h - 6);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
      if (fill) {
        ctx.lineTo((startOffset + history.length - 1) * stepX, h);
        ctx.lineTo(startOffset * stepX, h);
        ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      }
    }
    plotLine('gpuPct', '#A78BFA', 'rgba(167,139,250,0.14)');
    plotLine('cpuPct', '#38BDF8', null);
  }

  function renderCaseFansSection(t) {
    const container = document.getElementById('ovCaseFansContainer');
    if (!container) return;
    const bridge = t.bridge || {};
    const fans = Array.isArray(t.fans) ? t.fans : [];
    const cfg = t.fanConfig || {};

    const moboLbl = t.moboName || (t.motherboard && t.motherboard.name) || 'Scheda madre';
    const cpuLbl = String(t.cpuName || (t.cpu && t.cpu.name) || 'CPU').replace(/\s+\d+-Core\s+Processor$/i, '').trim();

    if (!bridge.online) {
      if (lastCaseRenderKey !== 'offline') {
        lastCaseRenderKey = 'offline';
        container.innerHTML = `
          <div class="gh-cut-md p-3.5 bg-amber-950/25 border border-amber-400/35 space-y-2 text-xs">
            <div class="text-[10px] font-mono uppercase text-amber-300 font-bold">Ventole Case &amp; CPU (${esc(moboLbl)})</div>
            <p class="text-white/75 text-[11px]">Per leggere la temperatura di <strong>${esc(cpuLbl)}</strong> e controllare le ventole del case/dissipatore abilita il servizio locale sicuro (1 conferma Admin una tantum, 100% rimovibile).</p>
            <button data-ov-focus="1" data-bridge-install="1" class="gh-btn-primary w-full py-2 text-xs cursor-pointer">
              Attiva Sensori CPU &amp; Ventole Case
            </button>
          </div>
        `;
      }
      return;
    }

    const structKey = 'online:' + fans.map(f => `${f.id}:${f.mode}`).join('|') + ':grp=' + (cfg.caseMode || 'auto');
    if (structKey !== lastCaseRenderKey) {
      lastCaseRenderKey = structKey;
      const caseMode = cfg.caseMode || 'auto';
      const caseSrc = cfg.caseSource || 'max';
      const casePct = cfg.caseTargetPct || 50;
      const rowsHtml = fans.map(f => {
        const isMan = f.mode === 'manual';
        const modeLbl = f.mode === 'manual' ? 'MAN' : (f.mode === 'dynamic' ? 'DIN' : 'AUTO');
        return `
          <div class="gh-fan-row gh-cut-sm p-2.5 space-y-1.5">
            <div class="flex items-center justify-between gap-2 text-[11px]">
              <div class="min-w-0">
                <div class="font-bold text-white truncate">${esc(f.name)} ${f.isPump ? '<span class="text-[9px] text-sky-300 border border-sky-400/40 px-1 rounded ml-1">PUMP ≥50%</span>' : ''}</div>
                <div class="font-mono text-[10px] text-white/60"><span data-rpm-for="${esc(f.id)}">${f.rpm}</span> RPM · <span data-pct-for="${esc(f.id)}">${f.pct}</span>%</div>
              </div>
              ${f.controllable
                ? `<button data-ov-focus="1" data-fan-cycle="${esc(f.id)}" data-fan-curmode="${f.mode}" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer shrink-0">${modeLbl}</button>`
                : `<span class="text-[10px] font-mono text-white/40">SOLO LETTURA</span>`}
            </div>
            ${isMan && f.controllable ? `
              <div data-ov-focus="1" data-stepper="case:${esc(f.id)}" class="gh-cut-sm p-1.5 bg-black/45 border border-violet-500/25 flex items-center gap-2 cursor-pointer">
                <button data-step-btn="case:${esc(f.id)}:-5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">−</button>
                <div data-bar-for="${esc(f.id)}" class="flex-1">${renderSlider(f.targetPct || f.pct)}</div>
                <span data-tgt-for="${esc(f.id)}" class="font-mono text-[10px] text-violet-200 w-8 text-right">${f.targetPct || f.pct}%</span>
                <button data-step-btn="case:${esc(f.id)}:5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">+</button>
              </div>
            ` : ''}
          </div>
        `;
      }).join('') || `<div class="text-[11px] font-mono text-white/50 p-2">Nessuna ventola ${esc(moboLbl)} rilevata attiva.</div>`;

      container.innerHTML = `
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-sky-400/20 space-y-2 text-xs">
          <div class="flex items-center justify-between">
            <div class="text-[10px] font-mono uppercase text-sky-300 font-bold">Ventole Case &amp; CPU (${esc(moboLbl)})</div>
            <span class="text-[10px] font-mono text-emerald-300">BRIDGE ON</span>
          </div>
          <div class="grid grid-cols-3 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-case-group-mode="auto" class="gh-btn-tactical py-1 font-black uppercase cursor-pointer ${caseMode === 'auto' ? 'border-violet-400 bg-violet-500/25 text-white' : ''}">Tutte Auto</button>
            <button data-ov-focus="1" data-case-group-mode="dynamic" class="gh-btn-tactical py-1 font-black uppercase cursor-pointer ${caseMode === 'dynamic' ? 'border-violet-400 bg-violet-500/25 text-white' : ''}">Dinamica</button>
            <button data-ov-focus="1" data-case-group-mode="manual" class="gh-btn-tactical py-1 font-black uppercase cursor-pointer ${caseMode === 'manual' ? 'border-violet-400 bg-violet-500/25 text-white' : ''}">Manuale</button>
          </div>
          ${caseMode === 'dynamic' ? `
            <div class="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
              <button data-ov-focus="1" data-case-source="max" class="gh-btn-tactical py-1 cursor-pointer ${caseSrc === 'max' ? 'border-sky-400 text-sky-200' : 'text-white/60'}">Max CPU/GPU</button>
              <button data-ov-focus="1" data-case-source="cpu" class="gh-btn-tactical py-1 cursor-pointer ${caseSrc === 'cpu' ? 'border-sky-400 text-sky-200' : 'text-white/60'}">Solo CPU</button>
              <button data-ov-focus="1" data-case-source="gpu" class="gh-btn-tactical py-1 cursor-pointer ${caseSrc === 'gpu' ? 'border-sky-400 text-sky-200' : 'text-white/60'}">Solo GPU</button>
            </div>
          ` : ''}
          ${caseMode === 'manual' ? `
            <div data-ov-focus="1" data-stepper="case:all_case" class="gh-cut-sm p-1.5 bg-black/45 border border-sky-400/25 flex items-center gap-2 cursor-pointer">
              <button data-step-btn="case:all_case:-5" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">−</button>
              <div id="ovCaseGroupBar" class="flex-1">${renderSlider(casePct, 'sky')}</div>
              <span id="ovCaseGroupLbl" class="font-mono text-[10px] text-sky-200 w-8 text-right">${casePct}%</span>
              <button data-step-btn="case:all_case:5" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">+</button>
            </div>
          ` : ''}
          <div class="space-y-1.5 pt-1">${rowsHtml}</div>
        </div>
      `;
      if (activeTab === 'fans') applyFocus();
    } else {
      fans.forEach(f => {
        const rpmEl = container.querySelector(`[data-rpm-for="${CSS.escape(f.id)}"]`);
        const pctEl = container.querySelector(`[data-pct-for="${CSS.escape(f.id)}"]`);
        const barEl = container.querySelector(`[data-bar-for="${CSS.escape(f.id)}"]`);
        const tgtEl = container.querySelector(`[data-tgt-for="${CSS.escape(f.id)}"]`);
        if (rpmEl) rpmEl.textContent = String(f.rpm);
        if (pctEl) pctEl.textContent = String(f.pct);
        if (barEl && !isRecentlyStepped(`case:${f.id}`)) barEl.innerHTML = renderSlider(f.targetPct || f.pct);
        if (tgtEl && !isRecentlyStepped(`case:${f.id}`)) tgtEl.textContent = `${f.targetPct || f.pct}%`;
      });
    }
  }

  function renderPeripherals(p) {
    latestPeripherals = p;
    const box = document.getElementById('ovPeripheralsContent');
    if (!box) return;
    const audio = p.audio || { outputs: [], inputs: [], sessions: [] };
    const out = audio.defaultOutput;
    const mic = audio.defaultInput;
    const mon = p.monitor || {};
    const rgb = p.rgb || {};
    const lights = p.lights || { online: false, all_on: false, brightness: 0, bulbs: [] };
    const mouse = p.mouse || {};
    const ctrl = p.controller || {};
    const devs = p.devices || {};

    const structKey = JSON.stringify({
      outId: out ? out.id : '',
      outM: out ? out.muted : false,
      outCnt: (audio.outputs || []).length,
      micId: mic ? mic.id : '',
      micM: mic ? mic.muted : false,
      ses: (audio.sessions || []).map(s => `${s.pid}:${s.muted}`),
      rgbOn: Boolean(rgb.on),
      rgbKb: Boolean(rgb.include_keyboard),
      rgbEff: rgb.effect || '',
      lOn: Boolean(lights.online),
      lDemo: Boolean(lights.demoMode),
      lAll: Boolean(lights.all_on),
      lBulbs: (lights.bulbs || []).map(b => `${b.id}:${b.on ? 1 : 0}:${b.reachable ? 1 : 0}`),
      mouseAcc: Boolean(mouse.acceleration),
      jbl: Boolean(devs.jblConnected)
    });

    if (structKey !== lastPerifKey) {
      lastPerifKey = structKey;
      const sessionsHtml = (audio.sessions || []).slice(0, 4).map(s => `
        <div class="gh-fan-row gh-cut-sm p-2 space-y-1">
          <div class="flex items-center justify-between gap-2 text-[10px]">
            <span class="font-bold text-white truncate uppercase">${esc(s.name)}</span>
            <button data-ov-focus="1" data-ses-mute="${s.pid}:${s.muted ? '0' : '1'}" class="gh-btn-tactical px-2 py-0.5 text-[9px] font-black uppercase cursor-pointer ${s.muted ? 'border-rose-400 text-rose-300' : 'border-emerald-400/50 text-emerald-300'}">${s.muted ? 'MUTO' : 'ON'}</button>
          </div>
          <div data-ov-focus="1" data-stepper="session:${s.pid}" class="flex items-center gap-2">
            <button data-step-btn="session:${s.pid}:-5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[10px] font-black">−</button>
            <div data-ses-bar="${s.pid}" class="flex-1">${renderSlider(s.volumePct)}</div>
            <span data-ses-lbl="${s.pid}" class="font-mono text-[10px] text-white/80 w-8 text-right">${s.volumePct}%</span>
            <button data-step-btn="session:${s.pid}:5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[10px] font-black">+</button>
          </div>
        </div>
      `).join('');

      box.innerHTML = `
        <!-- Audio & Mic -->
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/25 border border-violet-500/25 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono uppercase text-violet-300 font-bold">Audio &amp; Microfono</span>
            ${(audio.outputs || []).length > 1
              ? `<button data-ov-focus="1" data-cycle-output="1" class="gh-btn-tactical px-2 py-0.5 text-[9px] font-black uppercase cursor-pointer">Cambia Uscita</button>`
              : `<span class="text-[10px] font-mono text-white/45">${(audio.outputs || []).length} uscita</span>`}
          </div>
          ${out ? `
            <div class="space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-bold text-white truncate">${esc(out.name.replace(/\s*\([^)]*\)\s*/g, ''))}</span>
                <button data-ov-focus="1" data-audio-mute="render:${out.muted ? '0' : '1'}" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer shrink-0 ${out.muted ? 'border-rose-400/70 bg-rose-950/60 text-rose-200' : 'border-emerald-400/60 bg-emerald-950/50 text-emerald-200'}">${out.muted ? 'Audio OFF' : 'Audio ON'}</button>
              </div>
              <div data-ov-focus="1" data-stepper="audio:render" class="gh-cut-sm p-1.5 bg-black/45 border border-violet-500/25 flex items-center gap-2 cursor-pointer">
                <button data-step-btn="audio:render:-5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">−</button>
                <div id="ovOutBar" class="flex-1">${renderSlider(out.volumePct)}</div>
                <span id="ovOutLbl" class="font-mono text-[10px] text-violet-200 w-8 text-right">${out.volumePct}%</span>
                <button data-step-btn="audio:render:5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">+</button>
              </div>
            </div>
          ` : `<div class="text-[11px] text-white/50 font-mono">Nessuna uscita audio attiva</div>`}
          ${mic ? `
            <div class="space-y-1 pt-1 border-t border-violet-500/15">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-bold text-white truncate">${esc(mic.name)}</span>
                <button data-ov-focus="1" data-audio-mute="capture:${mic.muted ? '0' : '1'}" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer shrink-0 ${mic.muted ? 'border-rose-400/70 bg-rose-950/60 text-rose-200' : 'border-emerald-400/60 bg-emerald-950/50 text-emerald-200'}">${mic.muted ? 'Mic MUTO' : 'Mic ON'}</button>
              </div>
              <div data-ov-focus="1" data-stepper="audio:capture" class="gh-cut-sm p-1.5 bg-black/45 border border-sky-400/25 flex items-center gap-2 cursor-pointer">
                <button data-step-btn="audio:capture:-5" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">−</button>
                <div id="ovMicBar" class="flex-1">${renderSlider(mic.volumePct, 'sky')}</div>
                <span id="ovMicLbl" class="font-mono text-[10px] text-sky-200 w-8 text-right">${mic.volumePct}%</span>
                <button data-step-btn="audio:capture:5" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">+</button>
              </div>
            </div>
          ` : `<div class="text-[10px] font-mono text-white/45 pt-1 border-t border-violet-500/15">Microfono: collega cuffie/mic per attivare il mute rapido</div>`}
          ${sessionsHtml ? `<div class="space-y-1.5 pt-1 border-t border-violet-500/15">${sessionsHtml}</div>` : ''}
        </div>

        <!-- Monitor DDC/CI -->
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-violet-500/20 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono uppercase text-violet-300 font-bold truncate">Monitor${mon.name ? ' ' + esc(mon.name) : ' DDC/CI'}</span>
            <span id="ovMonLbl" class="text-xs font-mono font-bold text-white">${mon.current ?? '--'}%</span>
          </div>
          <div data-ov-focus="1" data-stepper="monitor:bri" class="gh-cut-sm p-1.5 bg-black/45 border border-violet-500/25 flex items-center gap-2 cursor-pointer">
            <button data-step-btn="monitor:bri:-5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">−</button>
            <div id="ovMonBar" class="flex-1">${renderSlider(mon.current || 0)}</div>
            <button data-step-btn="monitor:bri:5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">+</button>
          </div>
          <div class="grid grid-cols-3 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-mon-preset="35" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer">Notte 35%</button>
            <button data-ov-focus="1" data-mon-preset="70" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer">Std 70%</button>
            <button data-ov-focus="1" data-mon-preset="100" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer">Max 100%</button>
          </div>
        </div>

        <!-- RGB PC & Periferiche (CasaHub/OpenRGB API) -->
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-fuchsia-400/20 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono uppercase text-fuchsia-300 font-bold">${devs.aulaPresent ? 'RGB PC &amp; Tastiera' : 'RGB PC &amp; Periferiche'}</span>
            <span class="text-[10px] font-mono ${rgb.online ? 'text-emerald-300' : 'text-white/40'}">${rgb.online ? 'OpenRGB OK' : 'OFFLINE'}</span>
          </div>
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-rgb-toggle="on:${rgb.on ? '0' : '1'}" class="gh-btn-tactical py-1.5 font-black uppercase cursor-pointer ${rgb.on ? 'border-emerald-400/60 bg-emerald-950/45 text-emerald-200' : 'text-white/60'}">RGB PC: ${rgb.on ? 'ON' : 'OFF'}</button>
            <button data-ov-focus="1" data-rgb-toggle="kb:${rgb.include_keyboard ? '0' : '1'}" class="gh-btn-tactical py-1.5 font-black uppercase cursor-pointer ${rgb.include_keyboard ? 'border-violet-400/60 bg-violet-500/20 text-violet-100' : 'text-white/60'}">Tastiera LED: ${rgb.include_keyboard ? 'ON' : 'OFF'}</button>
          </div>
          <div class="grid grid-cols-4 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-rgb-color="#A78BFA" class="gh-cut-sm py-1 bg-violet-600/60 border border-violet-300/60 font-bold uppercase cursor-pointer">Viola</button>
            <button data-ov-focus="1" data-rgb-color="#FF0000" class="gh-cut-sm py-1 bg-rose-600/60 border border-rose-300/60 font-bold uppercase cursor-pointer">Rosso</button>
            <button data-ov-focus="1" data-rgb-color="#00D4FF" class="gh-cut-sm py-1 bg-sky-600/60 border border-sky-300/60 font-bold uppercase cursor-pointer">Ciano</button>
            <button data-ov-focus="1" data-rgb-color="#FFFFFF" class="gh-cut-sm py-1 bg-white/30 border border-white/60 font-bold uppercase cursor-pointer">Bianco</button>
          </div>
          <div data-ov-focus="1" data-stepper="rgb:bri" class="gh-cut-sm p-1.5 bg-black/45 border border-fuchsia-400/25 flex items-center gap-2 cursor-pointer">
            <button data-step-btn="rgb:bri:-10" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">−</button>
            <div id="ovRgbBar" class="flex-1">${renderSlider(rgb.brightness || 0, 'fuchsia')}</div>
            <span id="ovRgbLbl" class="font-mono text-[10px] text-fuchsia-200 w-8 text-right">${rgb.brightness || 0}%</span>
            <button data-step-btn="rgb:bri:10" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">+</button>
          </div>
        </div>

        <!-- Luci Stanza Matter (CasaHub API) -->
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-amber-400/20 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono uppercase text-amber-300 font-bold">Luci Stanza (CasaHub / Matter)</span>
            <span class="text-[10px] font-mono ${lights.online ? 'text-emerald-300' : 'text-white/40'}">${lights.online ? (lights.demoMode ? 'DEMO' : 'Matter OK') : 'OFFLINE'}</span>
          </div>
          ${lights.online ? `
            <button data-ov-focus="1" data-lights-all="${lights.all_on ? '0' : '1'}" class="gh-btn-tactical w-full py-1.5 text-[10px] font-black uppercase cursor-pointer ${lights.all_on ? 'border-amber-400/65 bg-amber-950/45 text-amber-200' : 'text-white/65'}">Tutte le Luci: ${lights.all_on ? 'ON (Spegni)' : 'OFF (Accendi)'}</button>
            ${(lights.bulbs || []).length ? `
              <div class="grid grid-cols-3 gap-1.5 text-[9px]">
                ${lights.bulbs.map(b => `
                  <button data-ov-focus="1" data-lights-bulb="${b.id}:${b.on ? '0' : '1'}" class="gh-cut-sm py-1 px-1.5 border font-bold truncate cursor-pointer ${b.on ? 'border-amber-400/60 bg-amber-950/45 text-amber-100' : 'border-white/15 bg-black/40 text-white/50'}">${esc(b.name.replace(/^Lampada\s*/i, 'L'))}: ${b.on ? 'ON' : 'OFF'}</button>
                `).join('')}
              </div>
            ` : ''}
            <div class="grid grid-cols-4 gap-1.5 text-[10px]">
              <button data-ov-focus="1" data-lights-preset="color:#A78BFA:45" class="gh-cut-sm py-1 bg-violet-600/60 border border-violet-300/60 font-bold uppercase cursor-pointer">Viola</button>
              <button data-ov-focus="1" data-lights-preset="temp:3000:70" class="gh-cut-sm py-1 bg-amber-600/55 border border-amber-300/55 font-bold uppercase cursor-pointer">Caldo</button>
              <button data-ov-focus="1" data-lights-preset="temp:2700:20" class="gh-cut-sm py-1 bg-indigo-900/75 border border-indigo-300/45 font-bold uppercase cursor-pointer">Notte</button>
              <button data-ov-focus="1" data-lights-preset="accent:45" class="gh-cut-sm py-1 bg-fuchsia-700/55 border border-fuchsia-300/55 font-bold uppercase cursor-pointer">Gioco</button>
            </div>
            <div data-ov-focus="1" data-stepper="lights:bri" class="gh-cut-sm p-1.5 bg-black/45 border border-amber-400/25 flex items-center gap-2 cursor-pointer">
              <button data-step-btn="lights:bri:-10" class="px-1.5 py-0.5 bg-amber-950/70 border border-amber-400/30 rounded text-[11px] font-black">−</button>
              <div id="ovLightsBar" class="flex-1">${renderSlider(lights.brightness || 0)}</div>
              <span id="ovLightsLbl" class="font-mono text-[10px] text-amber-200 w-8 text-right">${lights.brightness || 0}%</span>
              <button data-step-btn="lights:bri:10" class="px-1.5 py-0.5 bg-amber-950/70 border border-amber-400/30 rounded text-[11px] font-black">+</button>
            </div>
          ` : `<div class="text-[10px] font-mono text-white/50">CasaHub non raggiungibile (porta 8420).</div>`}
        </div>

        <!-- Periferiche Collegate: Mouse VXE R1 S, Pad, JBL Quantum -->
        <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-sky-400/20 space-y-2">
          <div class="text-[10px] font-mono uppercase text-sky-300 font-bold">Mouse, Controller &amp; Cuffie</div>
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-mouse-accel="${mouse.acceleration ? '0' : '1'}" class="gh-btn-tactical py-1.5 font-black uppercase cursor-pointer ${mouse.acceleration ? 'border-amber-400/60 text-amber-200' : 'border-emerald-400/60 text-emerald-200'}">Accel Mouse: ${mouse.acceleration ? 'ON' : 'OFF'}</button>
            <button data-ov-focus="1" data-pad-rumble="1" class="gh-btn-tactical py-1.5 font-black uppercase cursor-pointer">Test Vibrazione</button>
          </div>
          <div data-ov-focus="1" data-stepper="mouse:speed" class="gh-cut-sm p-1.5 bg-black/45 border border-sky-400/25 flex items-center gap-2 cursor-pointer">
            <span class="text-[10px] font-mono text-white/60 shrink-0">Vel. Mouse</span>
            <button data-step-btn="mouse:speed:-1" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">−</button>
            <div id="ovMouseBar" class="flex-1">${renderSlider((mouse.speed || 10) * 5, 'sky')}</div>
            <span id="ovMouseLbl" class="font-mono text-[10px] text-sky-200 w-7 text-right">${mouse.speed || 10}/20</span>
            <button data-step-btn="mouse:speed:1" class="px-1.5 py-0.5 bg-sky-950/70 border border-sky-400/30 rounded text-[11px] font-black">+</button>
          </div>
          <div class="flex items-center justify-between text-[10px] font-mono pt-1 border-t border-violet-500/15">
            <span>Pad: <strong class="text-emerald-300">${esc(ctrl.batteryLabel || 'Scollegato')}</strong></span>
            ${devs.jblInstalled
              ? `<button data-ov-focus="1" data-launch-tool="jbl" class="gh-btn-tactical px-2 py-0.5 text-[9px] font-black uppercase cursor-pointer">${devs.jblConnected ? 'JBL ON · App' : 'Apri JBL Quantum'}</button>`
              : `<span class="text-white/40">JBL N/D</span>`}
          </div>
        </div>
      `;
      if (activeTab === 'peripherals') applyFocus();
    } else {
      if (out && !isRecentlyStepped('audio:render')) {
        setText('ovOutLbl', `${out.volumePct}%`);
        const b = document.getElementById('ovOutBar'); if (b) b.innerHTML = renderSlider(out.volumePct);
      }
      if (mic && !isRecentlyStepped('audio:capture')) {
        setText('ovMicLbl', `${mic.volumePct}%`);
        const b = document.getElementById('ovMicBar'); if (b) b.innerHTML = renderSlider(mic.volumePct, 'sky');
      }
      (audio.sessions || []).forEach(s => {
        if (isRecentlyStepped(`session:${s.pid}`)) return;
        const l = box.querySelector(`[data-ses-lbl="${s.pid}"]`);
        const b = box.querySelector(`[data-ses-bar="${s.pid}"]`);
        if (l) l.textContent = `${s.volumePct}%`;
        if (b) b.innerHTML = renderSlider(s.volumePct);
      });
      if (!isRecentlyStepped('monitor:bri')) {
        setText('ovMonLbl', `${mon.current ?? '--'}%`);
        const mb = document.getElementById('ovMonBar'); if (mb) mb.innerHTML = renderSlider(mon.current || 0);
      }
      if (!isRecentlyStepped('rgb:bri')) {
        setText('ovRgbLbl', `${rgb.brightness || 0}%`);
        const rb = document.getElementById('ovRgbBar'); if (rb) rb.innerHTML = renderSlider(rgb.brightness || 0, 'fuchsia');
      }
      if (!isRecentlyStepped('lights:bri') && lights.online) {
        setText('ovLightsLbl', `${lights.brightness || 0}%`);
        const lb = document.getElementById('ovLightsBar'); if (lb) lb.innerHTML = renderSlider(lights.brightness || 0);
      }
      if (!isRecentlyStepped('mouse:speed')) {
        setText('ovMouseLbl', `${mouse.speed || 10}/20`);
        const msb = document.getElementById('ovMouseBar'); if (msb) msb.innerHTML = renderSlider((mouse.speed || 10) * 5, 'sky');
      }
    }
  }

  function renderSocial(s) {
    latestSocial = s;
    const box = document.getElementById('ovSocialContent');
    if (!box) return;
    const mic = s.mic;
    const disc = s.discord || {};
    const stm = s.steam || {};
    const xbx = s.xbox || {};
    const sp = s.spotify || {};
    const np = s.nowPlaying || { active: false };
    const micMuted = mic ? Boolean(mic.muted) : false;
    const deafened = Boolean(micMuted && (!disc.session || disc.session.muted));

    const structKey = JSON.stringify({
      micM: micMuted,
      hasMic: Boolean(mic),
      discRun: Boolean(disc.running),
      discPid: disc.session ? disc.session.pid : 0,
      discM: disc.session ? disc.session.muted : false,
      stmRun: Boolean(stm.running),
      xbxRun: Boolean(xbx.running),
      spPid: sp.session ? sp.session.pid : 0,
      npTitle: np.active ? np.title : '',
      npPlay: Boolean(np.playing),
      npThumb: Boolean(np.thumbnail)
    });

    if (structKey !== lastSocialKey) {
      lastSocialKey = structKey;
      box.innerHTML = `
        <!-- Quick Voice Tiles -->
        <div class="grid grid-cols-2 gap-2">
          <button data-ov-focus="1" data-social-mic="${micMuted ? '0' : '1'}" class="gh-tile p-3 text-left ${micMuted ? 'border-rose-400/70 bg-rose-950/50' : 'border-emerald-400/60 bg-emerald-950/35'}">
            <div class="text-[10px] font-mono uppercase text-white/60">Microfono</div>
            <div class="text-sm font-black uppercase mt-0.5 ${micMuted ? 'text-rose-200' : 'text-emerald-200'}">${mic ? (micMuted ? 'MUTO' : 'ATTIVO') : 'NON CONN.'}</div>
          </button>
          <button data-ov-focus="1" data-social-deafen="${deafened ? '0' : '1'}" class="gh-tile p-3 text-left ${deafened ? 'border-rose-400/70 bg-rose-950/50' : ''}">
            <div class="text-[10px] font-mono uppercase text-white/60">Silenzio Vocale</div>
            <div class="text-sm font-black uppercase mt-0.5 ${deafened ? 'text-rose-200' : 'text-violet-200'}">${deafened ? 'DEAFEN ON' : 'DEAFEN OFF'}</div>
          </button>
        </div>

        <!-- Discord -->
        <div class="gh-cut-md gh-corners p-3 bg-indigo-950/25 border border-indigo-400/30 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-black uppercase text-indigo-200">Discord</span>
            <span class="text-[10px] font-mono ${disc.running ? 'text-emerald-300' : 'text-white/45'}">${disc.running ? 'ATTIVO' : 'SPENTO'}</span>
          </div>
          <button data-ov-focus="1" data-social-open="discord" class="gh-btn-tactical w-full py-1.5 text-[11px] font-black uppercase cursor-pointer">
            ${disc.running ? 'Porta in primo piano Discord' : 'Avvia Discord'}
          </button>
          ${disc.session ? `
            <div data-ov-focus="1" data-stepper="session:${disc.session.pid}" class="gh-cut-sm p-1.5 bg-black/45 border border-indigo-400/25 flex items-center gap-2 cursor-pointer">
              <button data-step-btn="session:${disc.session.pid}:-5" class="px-1.5 py-0.5 bg-indigo-950/70 border border-indigo-400/30 rounded text-[11px] font-black">−</button>
              <div data-soc-bar="${disc.session.pid}" class="flex-1">${renderSlider(disc.session.volumePct)}</div>
              <span data-soc-lbl="${disc.session.pid}" class="font-mono text-[10px] text-indigo-200 w-8 text-right">${disc.session.volumePct}%</span>
              <button data-step-btn="session:${disc.session.pid}:5" class="px-1.5 py-0.5 bg-indigo-950/70 border border-indigo-400/30 rounded text-[11px] font-black">+</button>
            </div>
          ` : ''}
        </div>

        <!-- Steam -->
        <div class="gh-cut-md gh-corners p-3 bg-sky-950/20 border border-sky-400/25 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-black uppercase text-sky-200">Steam · ${esc(stm.persona || 'Profilo')}</span>
            <span class="text-[10px] font-mono ${stm.running ? 'text-emerald-300' : 'text-white/45'}">${stm.running ? 'ONLINE' : 'OFF'}</span>
          </div>
          <div class="grid grid-cols-3 gap-1.5 text-[10px]">
            <button data-ov-focus="1" data-steam-status="online" class="gh-btn-tactical py-1 font-bold uppercase text-emerald-300 cursor-pointer">Online</button>
            <button data-ov-focus="1" data-steam-status="invisible" class="gh-btn-tactical py-1 font-bold uppercase text-white/75 cursor-pointer">Invisibile</button>
            <button data-ov-focus="1" data-steam-status="busy" class="gh-btn-tactical py-1 font-bold uppercase text-rose-300 cursor-pointer">Occupato</button>
          </div>
          <button data-ov-focus="1" data-social-open="steam-friends" class="gh-btn-tactical w-full py-1.5 text-[11px] font-black uppercase cursor-pointer">Apri Amici &amp; Chat Steam</button>
        </div>

        <!-- Xbox -->
        <div class="gh-cut-md p-3 bg-emerald-950/20 border border-emerald-400/25 flex items-center justify-between gap-2">
          <div>
            <div class="text-[11px] font-black uppercase text-emerald-200">Xbox &amp; Party</div>
            <div class="text-[10px] font-mono text-white/55">${xbx.running ? 'App attiva' : 'In standby'}</div>
          </div>
          <button data-ov-focus="1" data-social-open="xbox" class="gh-btn-tactical px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer">Apri Xbox</button>
        </div>

        <!-- Media / Spotify + Now Playing -->
        <div class="gh-cut-md p-3 bg-violet-950/25 border border-violet-500/25 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-mono uppercase text-violet-300 font-bold">${np.active ? esc(np.app || 'Now Playing') : 'Media / Spotify'}</span>
            <span class="text-[10px] font-mono ${np.playing || sp.running ? 'text-emerald-300' : 'text-white/45'}">${np.active ? (np.playing ? 'PLAY' : 'PAUSA') : (sp.running ? 'ATTIVO' : 'PRONTO')}</span>
          </div>
          ${np.active ? `
            <div class="flex items-center gap-2 gh-cut-sm p-1.5 bg-black/45 border border-violet-500/20">
              ${np.thumbnail ? `<img src="${np.thumbnail}" class="w-9 h-9 rounded object-cover shrink-0" />` : `<div class="w-9 h-9 rounded bg-violet-900/50 flex items-center justify-center text-sm shrink-0">♪</div>`}
              <div class="min-w-0">
                <div class="text-[11px] font-bold text-white truncate">${esc(np.title)}</div>
                <div class="text-[9px] font-mono text-white/55 truncate">${esc(np.artist || np.app || '')}</div>
              </div>
            </div>
          ` : ''}
          <div class="grid grid-cols-3 gap-2">
            <button data-ov-focus="1" data-media-key="prev" class="gh-btn-tactical py-2 text-sm font-black cursor-pointer">⏮</button>
            <button data-ov-focus="1" data-media-key="play_pause" class="gh-btn-tactical py-2 text-sm font-black cursor-pointer">⏯</button>
            <button data-ov-focus="1" data-media-key="next" class="gh-btn-tactical py-2 text-sm font-black cursor-pointer">⏭</button>
          </div>
          <div class="grid grid-cols-4 gap-1.5 text-[9px]">
            <button data-ov-focus="1" data-music-open="spotify" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer text-emerald-300">Spotify</button>
            <button data-ov-focus="1" data-music-open="ytmusic" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer text-rose-300">YT Music</button>
            <button data-ov-focus="1" data-music-open="applemusic" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer text-pink-300">Apple</button>
            <button data-ov-focus="1" data-music-open="tidal" class="gh-btn-tactical py-1 font-bold uppercase cursor-pointer text-white/80">TIDAL</button>
          </div>
          ${sp.session ? `
            <div data-ov-focus="1" data-stepper="session:${sp.session.pid}" class="gh-cut-sm p-1.5 bg-black/45 border border-violet-400/25 flex items-center gap-2 cursor-pointer">
              <button data-step-btn="session:${sp.session.pid}:-5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">−</button>
              <div data-soc-bar="${sp.session.pid}" class="flex-1">${renderSlider(sp.session.volumePct)}</div>
              <span data-soc-lbl="${sp.session.pid}" class="font-mono text-[10px] text-violet-200 w-8 text-right">${sp.session.volumePct}%</span>
              <button data-step-btn="session:${sp.session.pid}:5" class="px-1.5 py-0.5 bg-violet-950/70 border border-violet-400/30 rounded text-[11px] font-black">+</button>
            </div>
          ` : ''}
        </div>
      `;
      if (activeTab === 'social') applyFocus();
    } else {
      [disc.session, sp.session].forEach(ses => {
        if (!ses || isRecentlyStepped(`session:${ses.pid}`)) return;
        const l = box.querySelector(`[data-soc-lbl="${ses.pid}"]`);
        const b = box.querySelector(`[data-soc-bar="${ses.pid}"]`);
        if (l) l.textContent = `${ses.volumePct}%`;
        if (b) b.innerHTML = renderSlider(ses.volumePct);
      });
    }
  }

  function renderAlerts(al, force = false) {
    if (al) latestAlerts = al;
    updateAlertsBadge(latestAlerts);
    const box = document.getElementById('ovAlertsContent');
    if (!box) return;
    const stateObj = latestAlerts || { settings: {}, items: [], unreadCount: 0 };
    const as = stateObj.settings || {};
    const items = Array.isArray(stateObj.items) ? stateObj.items : [];
    const unread = Number(stateObj.unreadCount || 0);

    const structKey = JSON.stringify({
      as,
      unread,
      tgGuideOpen,
      alertsChecking,
      alertsStatusMsg,
      alertsStatusTone,
      items: items.slice(0, 12).map(it => `${it.id || it.at}:${it.read ? 1 : 0}`)
    });
    if (!force && structKey === lastAlertsKey) return;
    lastAlertsKey = structKey;

    const aBtn = (key, lbl, val) => `
      <button data-ov-focus="1" data-alert-toggle="${key}" data-val="${val ? '0' : '1'}" class="gh-cut-sm px-2.5 py-2 border text-[10px] font-black uppercase cursor-pointer text-left ${val ? 'border-emerald-400/70 bg-emerald-950/55 text-emerald-200' : 'border-violet-500/20 bg-violet-950/30 text-white/60'}">
        <div class="text-[9px] font-mono opacity-75">${lbl}</div>
        <div class="mt-0.5">${val ? 'ON' : 'OFF'}</div>
      </button>
    `;

    const tgActiveCls = as.telegramConfigured ? 'text-emerald-300' : 'text-white/45';
    const tgLabel = as.telegramConfigured ? `ATTIVO (${esc(as.telegramChatId)})` : 'NON CONFIG.';

    box.innerHTML = `
      <div class="gh-cut-md gh-corners p-3 bg-violet-950/25 border border-violet-500/25 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-xs font-black uppercase text-white flex items-center gap-1.5">
            <span><span class="gh-slash">///</span>Notifiche Smart</span>
            ${unread ? `<span class="px-1.5 py-0.5 rounded bg-amber-500/25 border border-amber-400/50 text-amber-200 font-mono text-[9px]">${unread}</span>` : ''}
          </div>
          <span class="text-[9px] font-mono text-white/45">${stateObj.lastCheckAt ? `Check ${new Date(stateObj.lastCheckAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : 'Mai controllato'}</span>
        </div>

        <div class="grid grid-cols-2 gap-1.5">
          <button data-ov-focus="1" data-alert-check="1" ${alertsChecking ? 'disabled' : ''} class="gh-btn-tactical py-2 text-[10px] font-black uppercase cursor-pointer">${alertsChecking ? 'Controllo...' : 'Controlla Ora'}</button>
          <button data-ov-focus="1" data-alert-test="1" class="gh-btn-primary py-2 text-[10px] font-black uppercase cursor-pointer">Test Notifica</button>
        </div>

        <div id="ovAlertsStatus" class="${alertsStatusMsg ? `text-[10px] font-mono ${alertsStatusTone === 'rose' ? 'text-rose-300' : (alertsStatusTone === 'amber' ? 'text-amber-200' : 'text-emerald-300')}` : 'hidden'}">${esc(alertsStatusMsg)}</div>

        <div class="grid grid-cols-2 gap-1.5">
          ${aBtn('enabled', 'Attive', as.enabled !== false)}
          ${aBtn('epicFreebies', 'Epic Gratis', as.epicFreebies !== false)}
          ${aBtn('wishlistDrops', 'Ribassi Wishlist', as.wishlistDrops !== false)}
          ${aBtn('driverUpdates', 'Driver AMD', as.driverUpdates !== false)}
        </div>
      </div>

      <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-sky-400/20 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
          <span class="text-white/70">Telegram Bot: <strong class="${tgActiveCls}">${tgLabel}</strong></span>
          <button data-ov-focus="1" data-alert-tg-guide="1" class="text-violet-300 underline font-bold cursor-pointer">${tgGuideOpen ? 'Chiudi guida' : 'Come creare il Bot?'}</button>
        </div>
        ${tgGuideOpen ? `
          <div class="gh-cut-sm p-2.5 bg-violet-950/35 border border-violet-400/30 space-y-1 font-mono text-[10px] text-white/80 leading-snug">
            <div>1. Apri Telegram, cerca <strong>@BotFather</strong> e invia <code>/newbot</code>: scegli un nome e copia il <strong>Bot Token</strong>.</div>
            <div>2. Apri la chat del tuo nuovo bot e premi <strong>Avvia</strong>.</div>
            <div>3. Cerca <strong>@userinfobot</strong> su Telegram e premi Avvia: copia il numero <strong>Id</strong> (il tuo <strong>Chat ID</strong>).</div>
            <div>4. Incolla entrambi i campi qui sotto, premi <strong>Salva Bot</strong> e poi <strong>Test Notifica</strong>.</div>
            <button data-ov-focus="1" data-alert-open-url="https://t.me/BotFather" class="mt-1 gh-btn-tactical px-2.5 py-1 text-[9px] font-black uppercase cursor-pointer">Apri @BotFather ↗</button>
          </div>
        ` : ''}
        <div class="space-y-1.5">
          <input id="ovTgTokenInput" type="password" value="${esc(tgTokenDraft)}" placeholder="Bot Token (opzionale)" class="w-full px-2.5 py-1.5 gh-cut-sm bg-black/45 border border-violet-500/25 font-mono text-[11px] text-white focus:outline-none focus:border-violet-400" />
          <div class="flex gap-1.5">
            <input id="ovTgChatInput" type="text" value="${esc(tgChatDraft)}" placeholder="Chat ID" class="flex-1 min-w-0 px-2.5 py-1.5 gh-cut-sm bg-black/45 border border-violet-500/25 font-mono text-[11px] text-white focus:outline-none focus:border-violet-400" />
            <button data-ov-focus="1" data-alert-save-tg="1" class="gh-btn-tactical px-3 py-1.5 text-[10px] font-black uppercase cursor-pointer shrink-0">Salva Bot</button>
            ${as.telegramConfigured ? `<button data-ov-focus="1" data-alert-clear-tg="1" title="Rimuovi Bot Telegram" class="gh-cut-sm px-2.5 py-1.5 border border-rose-400/50 bg-rose-950/50 text-rose-200 font-black cursor-pointer shrink-0">✕</button>` : ''}
          </div>
        </div>
      </div>

      <div class="gh-cut-md gh-corners p-3 bg-violet-950/20 border border-violet-500/20 space-y-2">
        <div class="flex items-center justify-between text-[10px] font-mono">
          <span class="uppercase text-violet-200 font-bold">Ultimi Avvisi (${items.length})</span>
          ${unread ? `<button data-ov-focus="1" data-alert-read="1" class="text-violet-300 underline font-bold cursor-pointer">Segna letti</button>` : `<span class="text-white/40">Tutto letto</span>`}
        </div>
        ${items.length ? `
          <div class="space-y-1.5">
            ${items.slice(0, 12).map(it => `
              <div class="gh-cut-sm px-2.5 py-2 bg-black/40 border ${it.read ? 'border-violet-500/15 opacity-75' : 'border-amber-400/45'} space-y-0.5 font-mono text-[10px]">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-white truncate">${!it.read ? '<span class="text-amber-300 mr-1">●</span>' : ''}${esc(it.title)}</span>
                  <span class="text-white/40 shrink-0">${it.at ? new Date(it.at).toLocaleDateString('it-IT') : ''}</span>
                </div>
                <div class="text-white/65 leading-snug">${esc(it.body)}</div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="text-[11px] font-mono text-white/45 py-2 text-center">Nessun avviso ancora. Premi <strong>Controlla Ora</strong> per verificare Epic Gratis, Wishlist e Driver AMD.</div>`}
      </div>
    `;

    const tokEl = document.getElementById('ovTgTokenInput');
    if (tokEl) tokEl.addEventListener('input', e => { tgTokenDraft = e.target.value; });
    const chatEl = document.getElementById('ovTgChatInput');
    if (chatEl) chatEl.addEventListener('input', e => { tgChatDraft = e.target.value; });

    if (activeTab === 'alerts') applyFocus();
  }

  function updateTelemetry(t) {
    if (!t) return;
    latestTelemetry = t;
    const gpu = t.gpu || {};
    const cpu = t.cpu || {};
    const bridge = t.bridge || {};
    const safety = t.safety || {};

    const gpuShort = String(t.gpuName || 'GPU').replace(/^AMD\s+Radeon\s+/i, '').trim();
    const cpuShort = String(t.cpuName || 'CPU').replace(/^AMD\s+Ryzen\s+\d+\s+/i, '').trim();
    setText('ovGpuCardLabel', `GPU ${gpuShort}`);
    setText('ovGpuFanTitle', `GPU ${gpuShort}`);
    setText('ovCpuCardLabel', `CPU ${cpuShort}`);
    setText('ovFpsVal', gpu.fps ? String(gpu.fps) : 'IDLE');
    setText('ovGpuLoad', `${gpu.usagePct ?? '--'}%`);
    const gTempEl = document.getElementById('ovGpuTemp');
    if (gTempEl) { gTempEl.textContent = `${gpu.tempEdgeC ?? '--'}°C`; gTempEl.className = `text-xs font-black ${tempClass(gpu.tempEdgeC)}`; }
    setText('ovGpuHot', `${gpu.tempHotspotC ?? '--'}°`);
    setText('ovGpuVramT', `${gpu.tempVramC ?? '--'}°`);
    setText('ovGpuClk', gpu.gpuClockMHz ? `${gpu.gpuClockMHz}` : '--');
    setText('ovGpuWatt', gpu.tbpW !== null && gpu.tbpW !== undefined ? `${gpu.tbpW}W` : '--W');
    setText('ovGpuVram', gpu.vramUsedMB ? `${(gpu.vramUsedMB / 1024).toFixed(1)}G` : '--');
    setText('ovGpuFan', gpu.fanRpm !== null && gpu.fanRpm !== undefined ? `${gpu.fanRpm}` : '--');
    const gBar = document.getElementById('ovGpuBar');
    if (gBar) gBar.innerHTML = renderLed(gpu.usagePct || 0, (gpu.tempHotspotC || 0) >= 85);

    setText('ovCpuLoad', `${cpu.loadPct ?? t.cpuUsage ?? 0}%`);
    const cTempEl = document.getElementById('ovCpuTemp');
    if (cTempEl) {
      cTempEl.textContent = cpu.tempC !== null && cpu.tempC !== undefined ? `${Math.round(cpu.tempC)}°C` : '--°C';
      cTempEl.className = `text-xs font-black ${tempClass(cpu.tempC)}`;
    }
    setText('ovCpuClk', cpu.coreClockMHz ? `${cpu.coreClockMHz}` : '--');
    setText('ovCpuVolt', cpu.voltageV ? `${cpu.voltageV}V` : '--');
    setText('ovCpuWatt', cpu.powerW ? `${Math.round(cpu.powerW)}W` : '--W');
    const cBar = document.getElementById('ovCpuBar');
    if (cBar) cBar.innerHTML = renderLed(cpu.loadPct ?? t.cpuUsage ?? 0, (cpu.tempC || 0) >= 85);

    const bBadge = document.getElementById('ovBridgeBadge');
    if (bBadge) {
      bBadge.textContent = bridge.online ? 'Sensori OK' : 'Sensori OFF';
      bBadge.className = bridge.online ? 'text-emerald-300 font-bold' : 'text-amber-300/90 font-bold';
    }
    setText('ovQuickSensorSub', bridge.online ? 'Raffreddamento' : 'Bridge Admin');
    setText('ovQuickSensorLbl', bridge.online ? 'Tutte Auto' : 'Attiva Sensori');

    setText('ovRamSpec', t.ramSpec && t.ramSpec.label ? t.ramSpec.label : 'RAM');
    setText('ovRam', `${t.ramUsedGb ?? '--'}/${t.ramTotalGb ?? '--'}G`);
    const rBar = document.getElementById('ovRamBar'); if (rBar) rBar.innerHTML = renderLed(t.ramPercent || 0);
    const firstSsd = Array.isArray(t.storage) && t.storage[0];
    setText('ovSsdTemp', firstSsd && firstSsd.tempC ? `SSD ${Math.round(firstSsd.tempC)}°C` : 'SSD --°C');
    const moboT = t.motherboard && Array.isArray(t.motherboard.temps) && t.motherboard.temps[0];
    setText('ovMoboTemp', moboT ? `Mobo ${Math.round(moboT.valueC)}°C` : 'Mobo --°C');

    const storageList = document.getElementById('ovStorageList');
    if (storageList) {
      const drives = Array.isArray(t.drives) ? t.drives : [];
      if (drives.length) {
        storageList.innerHTML = drives.map(d => {
          const tempStr = d.tempC ? `${Math.round(d.tempC)}°C · ` : '';
          const pills = [d.pcieLabel, d.dram, d.maxSpeed, d.controller].filter(Boolean)
            .map(lbl => `<span class="px-1.5 py-0.5 rounded bg-violet-950/70 border border-violet-400/25 text-violet-200 text-[9px]">${esc(lbl)}</span>`)
            .join('');
          return `
            <div class="gh-cut-sm p-2 bg-black/40 border border-violet-500/18 space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-white truncate">${esc(d.letter)}: · ${esc(d.model)}</span>
                <span class="text-emerald-300 shrink-0">${tempStr}${esc(d.health || 'OK')}</span>
              </div>
              <div class="flex flex-wrap gap-1">${pills}</div>
              <div class="gh-led-bar" style="height:5px;">${renderLed(d.usedPct || 0, (d.usedPct || 0) >= 88)}</div>
              <div class="flex items-center justify-between text-[9px] text-white/60">
                <span>${Math.round(d.usedGb || 0)} / ${Math.round(d.totalGb || 0)} GB (${d.usedPct || 0}%)</span>
                <span class="text-white/80 font-bold">${Math.round(d.freeGb || 0)} GB liberi</span>
              </div>
            </div>
          `;
        }).join('');
      }
    }
    const res = t.display && t.display.height >= 2000 ? '4K' : `${t.display?.height || 1080}p`;
    setText('ovDisplay', `${res} ${t.display?.refreshRate || 160}Hz`);
    if (t.network) {
      const dl = t.network.downloadKBps >= 1024 ? `${(t.network.downloadKBps / 1024).toFixed(1)}M` : `${Math.round(t.network.downloadKBps)}K`;
      const ul = t.network.uploadKBps >= 1024 ? `${(t.network.uploadKBps / 1024).toFixed(1)}M` : `${Math.round(t.network.uploadKBps)}K`;
      setText('ovNet', `↓${dl} ↑${ul}`);
    } else setText('ovNet', 'Rete OK');
    setText('ovPad', (t.pad && t.pad.batteryLabel) || 'Pad --');

    drawSparkline(t.history || []);

    const sBanner = document.getElementById('ovSafetyBanner');
    if (sBanner) {
      if (safety.emergencyActive) {
        sBanner.className = 'gh-cut-sm px-3 py-2 bg-rose-950/75 border border-rose-400/70 flex items-center justify-between text-[11px] font-mono animate-pulse';
        setText('ovSafetyText', `EMERGENZA TERMICA: ${safety.reason || 'ALTA TEMP'} — VENTOLE ≥88%`);
      } else {
        sBanner.className = 'gh-cut-sm px-3 py-2 bg-emerald-950/35 border border-emerald-400/30 flex items-center justify-between text-[11px] font-mono';
        setText('ovSafetyText', 'Protezione termica attiva (>88°C)');
      }
      setText('ovSafetyTemps', `GPU ${gpu.tempHotspotC ?? '--'}° · CPU ${cpu.tempC !== null && cpu.tempC !== undefined ? Math.round(cpu.tempC) : '--'}°`);
    }

    setText('ovFanModeBadge', gpu.mode === 'manual' ? 'MAN' : (gpu.mode === 'dynamic' ? 'DIN' : 'AUTO'));
    setText('ovGpuFanRpm', String(gpu.fanRpm ?? 0));
    setText('ovGpuFanPct', String(gpu.fanPct ?? 0));
    setText('ovGpuFanModePill', gpu.mode === 'manual' ? 'MANUALE' : (gpu.mode === 'dynamic' ? `DIN (${gpu.preset})` : 'AUTO DRIVER'));
    setText('ovGpuFanTemps', `Edge ${gpu.tempEdgeC ?? '--'}° · Hot ${gpu.tempHotspotC ?? '--'}°`);

    document.querySelectorAll('[data-gpu-mode]').forEach(btn => {
      const act = btn.dataset.gpuMode === gpu.mode;
      btn.classList.toggle('border-violet-400', act);
      btn.classList.toggle('bg-violet-500/25', act);
      btn.classList.toggle('text-white', act);
    });
    const dynBox = document.getElementById('ovGpuDynamicControls');
    const manBox = document.getElementById('ovGpuManualControls');
    if (dynBox) dynBox.classList.toggle('hidden', gpu.mode !== 'dynamic');
    if (manBox) manBox.classList.toggle('hidden', gpu.mode !== 'manual');

    document.querySelectorAll('[data-gpu-preset]').forEach(btn => {
      const act = btn.dataset.gpuPreset === gpu.preset;
      btn.classList.toggle('border-violet-400', act);
      btn.classList.toggle('bg-violet-500/25', act);
      btn.classList.toggle('text-white', act);
    });
    setText('ovGpuZeroRpmBtn', `Zero-RPM: ${gpu.zeroRpm ? 'ON' : 'OFF'}`);
    if (!isRecentlyStepped('gpu')) {
      setText('ovGpuTargetLbl', `${gpu.targetPct ?? 50}%`);
      const tgtBar = document.getElementById('ovGpuTargetBar');
      if (tgtBar) tgtBar.innerHTML = renderSlider(gpu.targetPct ?? 50);
    }

    renderCaseFansSection(t);
  }

  function updateActiveGame(game) {
    if (game) {
      setText('ovActiveGameTitle', game.title);
      setText('ovActiveGameMeta', `${game.platform} • Sessione avviata`);
    } else {
      setText('ovActiveGameTitle', 'Nessun gioco attivo');
      setText('ovActiveGameMeta', 'Apri GamesHub per avviare un titolo');
    }
  }

  function stepControl(targetKey, delta) {
    if (targetKey === 'gpu') {
      const cur = pendingSteps.gpu ?? (latestTelemetry?.gpu?.targetPct || 50);
      const minP = latestTelemetry?.gpu?.speedRange?.minValue || 15;
      const next = Math.max(minP, Math.min(100, cur + delta));
      pendingSteps.gpu = next;
      if (latestTelemetry && latestTelemetry.gpu) latestTelemetry.gpu.targetPct = next;
      setText('ovGpuTargetLbl', `${next}%`);
      const b = document.getElementById('ovGpuTargetBar'); if (b) b.innerHTML = renderSlider(next);
      scheduleStep('gpu', 90, () => api.setGpuFan({ mode: 'manual', targetPct: next }));
      return;
    }

    if (targetKey.startsWith('case:')) {
      const id = targetKey.slice(5);
      const isAll = id === 'all_case';
      let cur = 50, minP = 20;
      if (isAll) cur = pendingSteps[targetKey] ?? (latestTelemetry?.fanConfig?.caseTargetPct || 50);
      else {
        const f = (latestTelemetry?.fans || []).find(x => x.id === id);
        minP = f?.minPct || 20;
        cur = pendingSteps[targetKey] ?? (f?.targetPct || f?.pct || 50);
      }
      const next = Math.max(minP, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      if (isAll) {
        setText('ovCaseGroupLbl', `${next}%`);
        const b = document.getElementById('ovCaseGroupBar'); if (b) b.innerHTML = renderSlider(next, 'sky');
      } else {
        const l = document.querySelector(`[data-tgt-for="${CSS.escape(id)}"]`);
        const b = document.querySelector(`[data-bar-for="${CSS.escape(id)}"]`);
        if (l) l.textContent = `${next}%`;
        if (b) b.innerHTML = renderSlider(next);
      }
      scheduleStep(targetKey, 90, () => api.setCaseFan({ id, mode: 'manual', targetPct: next }));
      return;
    }

    if (targetKey === 'audio:render' || targetKey === 'audio:capture') {
      const flow = targetKey.split(':')[1];
      const ep = flow === 'render' ? latestPeripherals?.audio?.defaultOutput : latestPeripherals?.audio?.defaultInput;
      if (!ep) return;
      const cur = pendingSteps[targetKey] ?? ep.volumePct ?? 50;
      const next = Math.max(0, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      ep.volumePct = next;
      setText(flow === 'render' ? 'ovOutLbl' : 'ovMicLbl', `${next}%`);
      const b = document.getElementById(flow === 'render' ? 'ovOutBar' : 'ovMicBar');
      if (b) b.innerHTML = renderSlider(next, flow === 'capture' ? 'sky' : '');
      scheduleStep(targetKey, 45, () => api.setAudioVolume(flow, next, ep.id));
      return;
    }

    if (targetKey.startsWith('session:')) {
      const pid = Number(targetKey.slice(8));
      const ses = (latestPeripherals?.audio?.sessions || []).find(s => s.pid === pid) ||
                  (latestSocial?.discord?.session?.pid === pid ? latestSocial.discord.session : null) ||
                  (latestSocial?.spotify?.session?.pid === pid ? latestSocial.spotify.session : null);
      const cur = pendingSteps[targetKey] ?? (ses ? ses.volumePct : 50);
      const next = Math.max(0, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      if (ses) ses.volumePct = next;
      document.querySelectorAll(`[data-ses-lbl="${pid}"], [data-soc-lbl="${pid}"]`).forEach(el => { el.textContent = `${next}%`; });
      document.querySelectorAll(`[data-ses-bar="${pid}"], [data-soc-bar="${pid}"]`).forEach(el => { el.innerHTML = renderSlider(next); });
      scheduleStep(targetKey, 45, () => api.setSessionVolume(pid, next));
      return;
    }

    if (targetKey === 'monitor:bri') {
      const cur = pendingSteps[targetKey] ?? (latestPeripherals?.monitor?.current || 70);
      const next = Math.max(0, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      if (latestPeripherals && latestPeripherals.monitor) latestPeripherals.monitor.current = next;
      setText('ovMonLbl', `${next}%`);
      const b = document.getElementById('ovMonBar'); if (b) b.innerHTML = renderSlider(next);
      scheduleStep(targetKey, 180, () => api.setMonitorBrightness(next));
      return;
    }

    if (targetKey === 'rgb:bri') {
      const cur = pendingSteps[targetKey] ?? (latestPeripherals?.rgb?.brightness || 100);
      const next = Math.max(5, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      if (latestPeripherals && latestPeripherals.rgb) latestPeripherals.rgb.brightness = next;
      setText('ovRgbLbl', `${next}%`);
      const b = document.getElementById('ovRgbBar'); if (b) b.innerHTML = renderSlider(next, 'fuchsia');
      scheduleStep(targetKey, 180, () => api.controlRgb({ brightness: next }));
      return;
    }

    if (targetKey === 'lights:bri') {
      const cur = pendingSteps[targetKey] ?? (latestPeripherals?.lights?.brightness || 50);
      const next = Math.max(1, Math.min(100, cur + delta));
      pendingSteps[targetKey] = next;
      if (latestPeripherals && latestPeripherals.lights) latestPeripherals.lights.brightness = next;
      setText('ovLightsLbl', `${next}%`);
      const b = document.getElementById('ovLightsBar'); if (b) b.innerHTML = renderSlider(next);
      scheduleStep(targetKey, 200, () => api.cmd('casaHubControlLights', { on: true, brightness: next }));
      return;
    }

    if (targetKey === 'mouse:speed') {
      const cur = pendingSteps[targetKey] ?? (latestPeripherals?.mouse?.speed || 10);
      const next = Math.max(1, Math.min(20, cur + delta));
      pendingSteps[targetKey] = next;
      if (latestPeripherals && latestPeripherals.mouse) latestPeripherals.mouse.speed = next;
      setText('ovMouseLbl', `${next}/20`);
      const b = document.getElementById('ovMouseBar'); if (b) b.innerHTML = renderSlider(next * 5, 'sky');
      scheduleStep(targetKey, 45, () => api.setMouseSpeed(next));
    }
  }

  // Tab & static bindings
  document.getElementById('ovTabBtnTelemetry').onclick = () => setTab('telemetry');
  document.getElementById('ovTabBtnFans').onclick = () => setTab('fans');
  document.getElementById('ovTabBtnPeripherals').onclick = () => setTab('peripherals');
  document.getElementById('ovTabBtnSocial').onclick = () => setTab('social');
  const alertTabEl = document.getElementById('ovTabBtnAlerts');
  if (alertTabEl) alertTabEl.onclick = () => setTab('alerts');
  document.getElementById('ovCloseBtn').onclick = () => api.toggleOverlay(false);
  document.getElementById('ovHideBtn').onclick = () => api.toggleOverlay(false);
  document.getElementById('ovBackdrop').onclick = () => api.toggleOverlay(false);
  document.getElementById('ovHomeBtn').onclick = () => {
    if (isEmbedded) {
      api.toggleOverlay(false);
      window.parent.postMessage({ type: 'gh-go-home' }, '*');
    } else api.showMain();
  };
  document.getElementById('ovCloseActiveBtn').onclick = () => api.clearActiveGame();
  document.getElementById('ovGoFansBtn').onclick = () => setTab('fans');
  document.getElementById('ovQuickSensorBtn').onclick = async () => {
    if (latestTelemetry?.bridge?.online) await api.resetAllFans();
    else { setText('ovQuickSensorLbl', 'Attivazione...'); await api.installBridge(); }
  };
  document.getElementById('ovSleepBtn').onclick = () => {
    const btn = document.getElementById('ovSleepBtn');
    if (!sleepArmed) {
      sleepArmed = true; btn.textContent = 'Conferma S3?';
      clearTimeout(sleepTimer);
      sleepTimer = setTimeout(() => { sleepArmed = false; btn.textContent = 'Sospendi PC'; }, 4000);
      return;
    }
    sleepArmed = false; btn.textContent = 'Sospendi PC';
    api.suspendPc();
  };

  // Delegated clicks for all 4 tabs
  document.getElementById('ovRoot').addEventListener('click', async e => {
    const stepBtn = e.target.closest('[data-step-btn]');
    if (stepBtn) {
      const parts = stepBtn.dataset.stepBtn.split(':');
      const delta = parseInt(parts.pop(), 10) || 0;
      stepControl(parts.join(':'), delta);
      return;
    }
    const q3d = e.target.closest('[data-ov-3d]');
    if (q3d) {
      const key = q3d.dataset.ov3d;
      if (key === 'frtc') {
        const steps = [0, 60, 90, 120, 144, 157, 160];
        const cur = latestGpu3D?.frtc?.enabled ? (latestGpu3D.frtc.fps || 60) : 0;
        const next = steps[(steps.indexOf(cur) + 1) % steps.length];
        const r = await api.setGpu3D(next ? { frtc: true, frtcFps: next } : { frtc: false });
        if (r && r.settings) updateAdlxQuickStrip(r.settings);
      } else {
        const cur = Boolean(latestGpu3D && latestGpu3D[key] && latestGpu3D[key].enabled);
        const r = await api.setGpu3D({ [key]: !cur });
        if (r && r.settings) updateAdlxQuickStrip(r.settings);
      }
      return;
    }
    const hudModeBtn = e.target.closest('[data-hud-mode]');
    if (hudModeBtn && api.cmd) {
      const r = await api.cmd('hudSetState', { mode: hudModeBtn.dataset.hudMode });
      if (r) updateHudStrip(r);
      return;
    }
    if (e.target.closest('[data-hud-pos-cycle]') && api.cmd) {
      const next = HUD_POS_ORDER[(HUD_POS_ORDER.indexOf(latestHud.position) + 1) % HUD_POS_ORDER.length];
      const r = await api.cmd('hudSetState', { position: next });
      if (r) updateHudStrip(r);
      return;
    }
    const gPreset = e.target.closest('[data-global-preset]');
    if (gPreset) { await api.applyGlobalFanPreset(gPreset.dataset.globalPreset); return; }
    const gMode = e.target.closest('[data-gpu-mode]');
    if (gMode) {
      const cfg = latestTelemetry?.fanConfig || {};
      await api.setGpuFan({ mode: gMode.dataset.gpuMode, preset: cfg.gpuPreset || 'balanced', targetPct: cfg.gpuTargetPct || 50, zeroRpm: cfg.gpuZeroRpm !== false });
      return;
    }
    const gPre = e.target.closest('[data-gpu-preset]');
    if (gPre) { await api.setGpuFan({ mode: 'dynamic', preset: gPre.dataset.gpuPreset }); return; }
    if (e.target.closest('#ovGpuZeroRpmBtn')) {
      const gpu = latestTelemetry?.gpu || {};
      await api.setGpuFan({ mode: 'dynamic', preset: gpu.preset || 'balanced', zeroRpm: !gpu.zeroRpm });
      return;
    }
    if (e.target.closest('[data-bridge-install]')) {
      e.target.closest('[data-bridge-install]').textContent = 'Conferma il prompt Admin...';
      await api.installBridge();
      return;
    }
    const cGrp = e.target.closest('[data-case-group-mode]');
    if (cGrp) {
      const cfg = latestTelemetry?.fanConfig || {};
      await api.setCaseFan({ id: 'all_case', mode: cGrp.dataset.caseGroupMode, preset: cfg.casePreset || 'balanced', targetPct: cfg.caseTargetPct || 50, source: cfg.caseSource || 'max' });
      return;
    }
    const cSrc = e.target.closest('[data-case-source]');
    if (cSrc) {
      const cfg = latestTelemetry?.fanConfig || {};
      await api.setCaseFan({ id: 'all_case', mode: 'dynamic', preset: cfg.casePreset || 'balanced', source: cSrc.dataset.caseSource });
      return;
    }
    const fCycle = e.target.closest('[data-fan-cycle]');
    if (fCycle) {
      const order = ['auto', 'dynamic', 'manual'];
      const next = order[(order.indexOf(fCycle.dataset.fanCurmode || 'auto') + 1) % order.length];
      await api.setCaseFan({ id: fCycle.dataset.fanCycle, mode: next, preset: 'balanced', targetPct: 55, source: 'max' });
      return;
    }
    // Peripherals clicks
    const aMute = e.target.closest('[data-audio-mute]');
    if (aMute) {
      const [flow, val] = aMute.dataset.audioMute.split(':');
      await api.setAudioMute(flow, val === '1');
      refreshPeripherals();
      return;
    }
    if (e.target.closest('[data-cycle-output]')) {
      const outs = latestPeripherals?.audio?.outputs || [];
      if (outs.length > 1) {
        const idx = outs.findIndex(o => o.isDefault);
        const next = outs[(idx + 1) % outs.length];
        await api.setDefaultAudio(next.id);
        refreshPeripherals();
      }
      return;
    }
    const sMute = e.target.closest('[data-ses-mute]');
    if (sMute) {
      const [pid, val] = sMute.dataset.sesMute.split(':');
      await api.setSessionMute(Number(pid), val === '1');
      refreshPeripherals();
      return;
    }
    const monPre = e.target.closest('[data-mon-preset]');
    if (monPre) {
      await api.setMonitorBrightness(Number(monPre.dataset.monPreset));
      refreshPeripherals();
      return;
    }
    const rgbTog = e.target.closest('[data-rgb-toggle]');
    if (rgbTog) {
      const [k, v] = rgbTog.dataset.rgbToggle.split(':');
      await api.controlRgb(k === 'on' ? { on: v === '1' } : { include_keyboard: v === '1' });
      refreshPeripherals();
      return;
    }
    const rgbCol = e.target.closest('[data-rgb-color]');
    if (rgbCol) {
      await api.controlRgb({ on: true, color1: rgbCol.dataset.rgbColor });
      refreshPeripherals();
      return;
    }
    const lAll = e.target.closest('[data-lights-all]');
    if (lAll && api.cmd) {
      await api.cmd('casaHubControlLights', { on: lAll.dataset.lightsAll === '1' });
      refreshPeripherals();
      return;
    }
    const lBulb = e.target.closest('[data-lights-bulb]');
    if (lBulb && api.cmd) {
      const [bid, val] = lBulb.dataset.lightsBulb.split(':');
      await api.cmd('casaHubControlLights', { bulb_id: Number(bid), on: val === '1' });
      refreshPeripherals();
      return;
    }
    const lPre = e.target.closest('[data-lights-preset]');
    if (lPre && api.cmd) {
      const [kind, val, bri] = lPre.dataset.lightsPreset.split(':');
      if (kind === 'color') {
        await api.cmd('casaHubControlLights', { on: true, color: val, brightness: Number(bri || 45) });
      } else if (kind === 'temp') {
        await api.cmd('casaHubControlLights', { on: true, color_temp: Number(val || 3000), brightness: Number(bri || 60) });
      } else if (kind === 'accent') {
        const col = (latestPeripherals?.rgb?.color1 && /^#[0-9A-Fa-f]{6}$/.test(latestPeripherals.rgb.color1))
          ? latestPeripherals.rgb.color1 : '#A78BFA';
        await api.cmd('casaHubControlLights', { on: true, color: col, brightness: Number(val || 45) });
        await api.controlRgb({ on: true, effect: 'static', color1: col, include_keyboard: true });
      }
      refreshPeripherals();
      return;
    }
    const mAcc = e.target.closest('[data-mouse-accel]');
    if (mAcc) {
      await api.setMouseAccel(mAcc.dataset.mouseAccel === '1');
      refreshPeripherals();
      return;
    }
    if (e.target.closest('[data-pad-rumble]')) {
      await api.pulseRumble();
      return;
    }
    const lTool = e.target.closest('[data-launch-tool]');
    if (lTool) {
      await api.launchTool(lTool.dataset.launchTool);
      return;
    }
    // Social clicks
    const socMic = e.target.closest('[data-social-mic]');
    if (socMic) {
      await api.setAudioMute('capture', socMic.dataset.socialMic === '1');
      refreshSocial();
      return;
    }
    const socDef = e.target.closest('[data-social-deafen]');
    if (socDef) {
      await api.setVoiceDeafen(socDef.dataset.socialDeafen === '1');
      refreshSocial();
      return;
    }
    const socOpen = e.target.closest('[data-social-open]');
    if (socOpen) { await api.openSocialApp(socOpen.dataset.socialOpen); return; }
    const stmSt = e.target.closest('[data-steam-status]');
    if (stmSt) { await api.setSteamStatus(stmSt.dataset.steamStatus); return; }
    const mKey = e.target.closest('[data-media-key]');
    if (mKey) {
      const k = mKey.dataset.mediaKey;
      if (api.cmd) {
        const r = await api.cmd('mediaCommand', k).catch(() => null);
        if (r && r.nowPlaying && latestSocial) {
          latestSocial.nowPlaying = r.nowPlaying;
          renderSocial(latestSocial);
        }
      } else {
        await api.sendMediaKey(k);
      }
      return;
    }
    const mOpen = e.target.closest('[data-music-open]');
    if (mOpen && api.cmd) { await api.cmd('musicOpen', { platformId: mOpen.dataset.musicOpen, target: 'auto' }); return; }

    // Alerts / Notifiche Smart clicks
    const alTog = e.target.closest('[data-alert-toggle]');
    if (alTog && api.cmd) {
      const r = await api.cmd('alertsUpdateSettings', { [alTog.dataset.alertToggle]: alTog.dataset.val === '1' }).catch(() => null);
      if (r && r.state) {
        renderAlerts(r.state);
        setAlertsStatus('Preferenza salvata', 'emerald');
      } else {
        setAlertsStatus('Modifica consentita solo sull’app PC', 'rose');
      }
      return;
    }
    if (e.target.closest('[data-alert-tg-guide]')) {
      tgGuideOpen = !tgGuideOpen;
      renderAlerts(latestAlerts, true);
      return;
    }
    const alUrl = e.target.closest('[data-alert-open-url]');
    if (alUrl) {
      const u = alUrl.dataset.alertOpenUrl;
      if (api.openExternal) api.openExternal(u);
      else window.open(u, '_blank', 'noopener');
      return;
    }
    if (e.target.closest('[data-alert-save-tg]') && api.cmd) {
      const r = await api.cmd('alertsUpdateSettings', { telegramToken: tgTokenDraft, telegramChatId: tgChatDraft }).catch(() => null);
      if (r && r.state) {
        tgTokenDraft = '';
        tgChatDraft = '';
        setAlertsStatus('Configurazione Telegram salvata', 'emerald');
        renderAlerts(r.state, true);
      } else {
        setAlertsStatus('Salvataggio Telegram disponibile solo sull’app PC', 'rose');
      }
      return;
    }
    if (e.target.closest('[data-alert-clear-tg]') && api.cmd) {
      const r = await api.cmd('alertsUpdateSettings', { clearTelegram: true }).catch(() => null);
      if (r && r.state) {
        setAlertsStatus('Bot Telegram rimosso', 'amber');
        renderAlerts(r.state, true);
      } else {
        setAlertsStatus('Rimozione Telegram disponibile solo sull’app PC', 'rose');
      }
      return;
    }
    if (e.target.closest('[data-alert-read]') && api.cmd) {
      const r = await api.cmd('alertsMarkRead').catch(() => null);
      if (r && r.state) {
        setAlertsStatus('Tutti gli avvisi segnati come letti', 'emerald');
        renderAlerts(r.state, true);
      }
      return;
    }
    if (e.target.closest('[data-alert-check]') && api.cmd) {
      alertsChecking = true;
      setAlertsStatus('Controllo Epic Gratis, Wishlist e Driver AMD...', 'amber');
      renderAlerts(latestAlerts, true);
      const r = await api.cmd('alertsCheckNow').catch(() => null);
      alertsChecking = false;
      if (r && r.state) {
        setAlertsStatus(`${r.addedCount || 0} nuovi avvisi trovati`, 'emerald');
        renderAlerts(r.state, true);
      } else {
        setAlertsStatus('Errore durante il controllo avvisi', 'rose');
        renderAlerts(latestAlerts, true);
      }
      return;
    }
    if (e.target.closest('[data-alert-test]') && api.cmd) {
      const r = await api.cmd('alertsTest').catch(() => null);
      if (r && r.ok) {
        setAlertsStatus(r.telegramSent === true ? 'Test inviato (Windows + Telegram)!' : 'Test notifica Windows inviato!', 'emerald');
      } else {
        setAlertsStatus('Test notifica disponibile solo sull’app PC', 'rose');
      }
      return;
    }
  });

  function stepFor(stepper, dir) {
    if (stepper === 'mouse:speed') return dir * 1;
    if (stepper === 'rgb:bri' || stepper === 'lights:bri') return dir * 10;
    return dir * 5;
  }

  function handleNavAction(action) {
    if (action === 'lb') {
      setTab(TAB_ORDER[(TAB_ORDER.indexOf(activeTab) - 1 + TAB_ORDER.length) % TAB_ORDER.length]);
      return;
    }
    if (action === 'rb') {
      setTab(TAB_ORDER[(TAB_ORDER.indexOf(activeTab) + 1) % TAB_ORDER.length]);
      return;
    }
    if (ovNav.handleAction(action)) return;
    if (action === 'b') {
      api.toggleOverlay(false);
    }
  }

  document.addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';
    if (e.key === 'Escape') {
      if (isTyping) { document.activeElement.blur(); return; }
      handleNavAction('b');
      return;
    }
    if (isTyping) return;
    if (e.key === 'q' || e.key === 'Q' || e.key === 'Tab') { e.preventDefault(); handleNavAction('lb'); }
    else if (e.key === 'e' || e.key === 'E') handleNavAction('rb');
    else if (e.key === 'ArrowUp') { e.preventDefault(); handleNavAction('up'); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); handleNavAction('down'); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); handleNavAction('left'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); handleNavAction('right'); }
    else if (e.key === 'Enter') { e.preventDefault(); handleNavAction('a'); }
  });

  if (isEmbedded) {
    window.addEventListener('message', e => {
      const msg = e.data;
      if (!msg || !msg.type) return;
      if (msg.type === 'gh-telemetry') updateTelemetry(msg.data);
      else if (msg.type === 'gh-active-game') updateActiveGame(msg.data);
      else if (msg.type === 'gh-gamepad') handleNavAction(msg.action);
      else if (msg.type === 'gh-tab') setTab(msg.tab);
      else if (msg.type === 'gh-opened') { applyFocus(); startTabPolling(); refreshAlerts(); }
    });
  } else {
    api.onGamepadAction(({ action }) => handleNavAction(action));
    api.onOverlayTab(tab => setTab(tab));
    api.onTelemetry(updateTelemetry);
    api.onActiveGame(updateActiveGame);
  }

  Promise.all([api.getTelemetry(), api.getLibrary()]).then(([t, lib]) => {
    updateTelemetry(t);
    updateActiveGame(lib && lib.activeGame);
    refreshGpu3D();
    if (api.cmd) {
      api.cmd('hudGetState').then(updateHudStrip).catch(() => {});
      api.cmd('alertsGetState').then(al => { if (al) renderAlerts(al); }).catch(() => {});
    }
    if (api.onHudMode) api.onHudMode(updateHudStrip);
    applyFocus();
  });
})();
