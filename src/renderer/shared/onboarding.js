window.GH_ONBOARDING = (function () {
  let step = 0;
  let open = false;
  let lastCtx = null;

  const esc = window.GH_ESC || (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  function ensureModal() {
    let el = document.getElementById('ghOnboardingModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ghOnboardingModal';
    el.className = 'fixed inset-0 z-50 hidden bg-black/82 backdrop-blur-md flex items-center justify-center p-4';
    document.body.appendChild(el);

    el.addEventListener('click', async e => {
      const btn = e.target.closest('[data-ob-act]');
      if (!btn || !lastCtx) return;
      const act = btn.dataset.obAct;
      if (act === 'next') {
        step = Math.min(2, step + 1);
        render();
      } else if (act === 'prev') {
        step = Math.max(0, step - 1);
        render();
      } else if (act === 'finish' || act === 'skip') {
        await finish(act === 'finish' ? btn.dataset.goTab || '' : '');
      } else if (act === 'open-url') {
        const url = btn.dataset.url || '';
        if (url && lastCtx.api && lastCtx.api.openExternal) lastCtx.api.openExternal(url);
      } else if (act === 'toggle-autostart') {
        const next = !lastCtx.state.settings.autoStartActive;
        const r = await lastCtx.api.updateSettings({ autoStart: next });
        if (r) lastCtx.state.settings = r;
        render();
      } else if (act === 'toggle-sounds') {
        const next = lastCtx.state.settings.uiSounds === false;
        const r = await lastCtx.api.updateSettings({ uiSounds: next });
        if (r) {
          lastCtx.state.settings = r;
          if (window.GH_UI_SOUNDS) window.GH_UI_SOUNDS.setEnabled(next);
        }
        render();
      }
    });
    return el;
  }

  async function finish(goTab) {
    open = false;
    const el = ensureModal();
    el.classList.add('hidden');
    if (lastCtx && lastCtx.api) {
      try {
        const updated = await lastCtx.api.updateSettings({ onboardingDone: true });
        if (updated) lastCtx.state.settings = updated;
      } catch {}
      if (goTab && typeof lastCtx.navigateToView === 'function') {
        lastCtx.navigateToView(goTab);
      } else if (typeof lastCtx.render === 'function') {
        lastCtx.render();
      }
    }
  }

  function render() {
    const el = ensureModal();
    if (!open || !lastCtx) return;
    const st = lastCtx.state || {};
    const tel = st.telemetry || {};
    const s = st.settings || {};
    const gpu = tel.gpuName || 'GPU non rilevata';
    const cpu = tel.cpuName || 'CPU';
    const mobo = tel.moboName || '';
    const gamesCount = Array.isArray(st.games) ? st.games.length : 0;
    const platforms = (st.platformSummary || []).filter(p => p.installed).map(p => p.platform);

    const stepDots = [0, 1, 2].map(i => `
      <span class="h-1.5 flex-1 rounded-full transition-all ${i <= step ? 'bg-violet-400' : 'bg-white/15'}"></span>
    `).join('');

    let bodyHtml = '';
    if (step === 0) {
      bodyHtml = `
        <div class="space-y-3">
          <p class="text-xs text-white/75 leading-relaxed">GamesHub ha rilevato automaticamente il tuo PC e i giochi installati. In meno di 30 secondi puoi personalizzare avvio e notifiche.</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
            <div class="gh-cut-sm p-3 bg-violet-950/35 border border-violet-400/25">
              <div class="text-[10px] text-white/50 uppercase">Hardware</div>
              <div class="font-bold text-white mt-0.5 truncate">${esc(gpu)}</div>
              <div class="text-[11px] text-violet-200/80 truncate">${esc(cpu)}</div>
              ${mobo ? `<div class="text-[10px] text-white/50 truncate">${esc(mobo)}</div>` : ''}
            </div>
            <div class="gh-cut-sm p-3 bg-emerald-950/25 border border-emerald-400/25">
              <div class="text-[10px] text-white/50 uppercase">Libreria trovata</div>
              <div class="text-lg font-black text-emerald-300 mt-0.5">${gamesCount} giochi</div>
              <div class="text-[10px] text-white/60 truncate">${platforms.length ? esc(platforms.join(' · ')) : 'Aggiungi .exe o collega store'}</div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <button data-ob-act="toggle-autostart" class="gh-cut-sm px-3 py-2.5 border font-bold uppercase cursor-pointer text-left flex items-center justify-between ${s.autoStartActive ? 'border-emerald-400/70 bg-emerald-950/50 text-emerald-200' : 'border-violet-500/25 bg-black/40 text-white/75'}">
              <span>Avvio con Windows</span><span>${s.autoStartActive ? 'ON' : 'OFF'}</span>
            </button>
            <button data-ob-act="toggle-sounds" class="gh-cut-sm px-3 py-2.5 border font-bold uppercase cursor-pointer text-left flex items-center justify-between ${s.uiSounds !== false ? 'border-emerald-400/70 bg-emerald-950/50 text-emerald-200' : 'border-violet-500/25 bg-black/40 text-white/75'}">
              <span>Suoni UI Console</span><span>${s.uiSounds !== false ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      `;
    } else if (step === 1) {
      bodyHtml = `
        <div class="space-y-3 text-xs">
          <p class="text-white/75 leading-relaxed">Collegamenti rapidi pronti all'uso per sfruttare al massimo GamesHub col mouse, la tastiera o il controller.</p>
          <div class="space-y-2 font-mono">
            <div class="gh-cut-sm p-3 bg-black/40 border border-violet-500/20 flex items-center justify-between gap-3">
              <div><strong class="text-white">Overlay Command Center</strong><div class="text-[11px] text-white/55">Temperature, ventole, audio e musica sopra ogni gioco</div></div>
              <span class="gh-pill-key shrink-0">Alt+G / Guide</span>
            </div>
            <div class="gh-cut-sm p-3 bg-black/40 border border-violet-500/20 flex items-center justify-between gap-3">
              <div><strong class="text-white">Ricerca Globale</strong><div class="text-[11px] text-white/55">Libreria, Negozi, Offerte, Wishlist e Cloud</div></div>
              <span class="gh-pill-key shrink-0">Ctrl+K</span>
            </div>
            <div class="gh-cut-sm p-3 bg-black/40 border border-violet-500/20 flex items-center justify-between gap-3">
              <div><strong class="text-white">Store &amp; Cloud Gaming</strong><div class="text-[11px] text-white/55">Collega Steam, Xbox, Epic, GeForce NOW e PS Remote Play</div></div>
              <button data-ob-act="finish" data-go-tab="store" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer shrink-0">Apri Negozi →</button>
            </div>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="space-y-3 text-xs">
          <p class="text-white/75 leading-relaxed">Le <strong class="text-white">Notifiche Smart</strong> ti avvisano su giochi gratis Epic, ribassi Wishlist e nuovi driver AMD. Puoi aggiungere opzionalmente un Bot Telegram privato in <strong class="text-violet-200">Sistema → Notifiche Smart</strong>.</p>
          <div class="gh-cut-sm p-3 bg-violet-950/30 border border-violet-400/25 space-y-1.5 font-mono text-[11px] text-white/75">
            <div class="text-violet-200 font-bold uppercase text-[10px]">Setup Telegram opzionale (2 minuti)</div>
            <div>1. Apri <strong>@BotFather</strong> su Telegram e invia <code>/newbot</code> per ottenere il <strong>Token</strong>.</div>
            <div>2. Avvia il tuo nuovo bot, poi scrivi a <strong>@userinfobot</strong> per leggere il <strong>Chat ID</strong>.</div>
            <div>3. Incollali in <strong>Sistema → Notifiche Smart</strong> e premi <strong>Test Notifica</strong>.</div>
            <button data-ob-act="open-url" data-url="https://t.me/BotFather" class="mt-1 gh-btn-tactical px-2.5 py-1 text-[10px] font-black uppercase cursor-pointer">Apri @BotFather ↗</button>
          </div>
        </div>
      `;
    }

    const titles = ['Benvenuto in GamesHub', 'Controlli & Store', 'Notifiche Smart'];
    el.innerHTML = `
      <div class="gh-panel gh-cut-lg gh-corners w-full max-w-xl p-6 space-y-4 border border-violet-400/45 shadow-2xl">
        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-[10px] font-mono uppercase text-violet-300 tracking-widest">Configurazione Guidata · Passo ${step + 1}/3</div>
              <h2 class="text-xl font-black uppercase text-white"><span class="gh-slash">///</span>${titles[step]}</h2>
            </div>
            <button data-ob-act="skip" class="gh-btn-tactical px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer">Salta</button>
          </div>
          <div class="flex gap-1.5">${stepDots}</div>
        </div>
        ${bodyHtml}
        <div class="flex items-center justify-between pt-2 border-t border-violet-500/20">
          ${step > 0 ? `<button data-ob-act="prev" class="gh-btn-tactical px-4 py-2 text-xs font-black uppercase cursor-pointer">← Indietro</button>` : `<span></span>`}
          ${step < 2
            ? `<button data-ob-act="next" class="gh-btn-primary px-5 py-2 text-xs cursor-pointer">Avanti →</button>`
            : `<button data-ob-act="finish" data-go-tab="settings" class="gh-btn-primary px-5 py-2 text-xs cursor-pointer">Fine &amp; Apri Sistema</button>`}
        </div>
      </div>
    `;
  }

  return {
    open(ctx) {
      lastCtx = ctx;
      step = 0;
      open = true;
      const el = ensureModal();
      el.classList.remove('hidden');
      render();
    },
    isOpen: () => open
  };
})();
