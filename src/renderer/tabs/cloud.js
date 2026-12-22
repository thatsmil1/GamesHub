window.GH_TABS = window.GH_TABS || {};

window.GH_TABS.cloud = (function () {
  const st = {
    data: null,
    loading: false
  };

  const ICONS = {
    geforcenow: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><polygon points="10 11 15 14 10 17 10 11" fill="currentColor" stroke="none"/></svg>`,
    steamlink: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="14" height="10" rx="2"/><rect x="14" y="10" width="8" height="10" rx="2"/><path d="M6 18h4M8 14v4"/></svg>`,
    xcloud: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><circle cx="11.5" cy="14" r="3"/></svg>`,
    psremote: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h4m-2-2v4m7-2h.01M18 10h.01"/><rect x="2" y="6" width="20" height="12" rx="4"/></svg>`
  };

  async function loadStatus(ctx) {
    if (st.loading) return;
    st.loading = true;
    try {
      st.data = await ctx.api.cmd('cloudGetStatus');
    } catch {
      ctx.showToast('Errore caricamento servizi Cloud');
    } finally {
      st.loading = false;
      if (ctx.state.activeTab === 'cloud' && !ctx.state.showGameDetail) ctx.render();
    }
  }

  return {
    onEnter(ctx) {
      loadStatus(ctx);
    },

    render(ctx) {
      const { escapeHtml } = ctx;
      const d = st.data || { host: {}, services: [] };
      const host = d.host || {};
      const svcs = d.services || [];

      return `
        <div class="max-w-7xl mx-auto space-y-5">
          <section class="gh-panel gh-cut-md gh-corners p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="space-y-1">
              <h1 class="text-xl sm:text-2xl font-black uppercase tracking-tight">
                <span class="gh-slash">///</span>Cloud Gaming &amp; Streaming
              </h1>
              <p class="text-xs font-mono text-white/65">
                Avvia giochi in cloud o trasmetti il tuo PC (<strong class="text-white">${escapeHtml(host.hostname || 'PC')}</strong>) a telefono, TV e tablet. Tutti i link web si aprono nel browser predefinito di Windows.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs font-mono">
              ${host.lanIp ? `<button data-action="cloud-copy" data-text="${escapeHtml(host.lanIp)}" class="gh-cut-sm px-3 py-1.5 border border-sky-400/45 bg-sky-950/40 text-sky-200 cursor-pointer">LAN: <strong>${escapeHtml(host.lanIp)}</strong></button>` : ''}
              ${host.tailscaleIp ? `<button data-action="cloud-copy" data-text="${escapeHtml(host.tailscaleIp)}" class="gh-cut-sm px-3 py-1.5 border border-violet-400/45 bg-violet-950/40 text-violet-200 cursor-pointer">Tailscale: <strong>${escapeHtml(host.tailscaleIp)}</strong></button>` : ''}
              <button data-action="cloud-refresh" class="gh-btn-tactical px-3 py-1.5 font-black uppercase cursor-pointer">↻</button>
            </div>
          </section>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${svcs.map(s => `
              <article class="gh-panel gh-cut-md gh-corners p-5 flex flex-col justify-between gap-4 border" style="border-color:${s.border};">
                <div class="space-y-3">
                  <div class="flex items-start justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="gh-cut-sm w-12 h-12 inline-flex items-center justify-center border shrink-0" style="color:${s.accent}; background:${s.bg}; border-color:${s.border};">
                        ${ICONS[s.id] || ICONS.geforcenow}
                      </span>
                      <div class="min-w-0">
                        <h2 class="text-base font-black uppercase text-white leading-tight">${escapeHtml(s.name)}</h2>
                        <span class="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold border" style="color:${s.accent}; background:${s.bg}; border-color:${s.border};">${escapeHtml(s.statusLabel)}</span>
                      </div>
                    </div>
                  </div>
                  <p class="text-xs text-white/75 leading-relaxed">${escapeHtml(s.desc)}</p>
                </div>

                <div class="space-y-2 pt-2 border-t border-white/10">
                  ${s.id === 'psremote' ? `
                    <button data-action="cloud-launch" data-id="psremote" data-mode="${s.appInstalled ? 'app' : 'download'}" class="gh-btn-primary w-full py-2.5 text-xs cursor-pointer">${s.appInstalled ? 'Avvia PS Remote Play' : 'Scarica PS Remote Play'}</button>
                    <button data-action="cloud-launch" data-id="psremote" data-mode="download" class="gh-btn-tactical w-full py-2 text-[11px] font-black uppercase cursor-pointer">Pagina Ufficiale Sony</button>
                  ` : (s.id === 'steamlink' ? `
                    <button data-action="cloud-launch" data-id="steamlink" data-mode="settings" class="gh-btn-primary w-full py-2.5 text-xs cursor-pointer">Configura Steam Remote Play</button>
                    <div class="grid grid-cols-2 gap-2">
                      <button data-action="cloud-launch" data-id="steamlink" data-mode="${s.appInstalled ? 'app' : 'web'}" class="gh-btn-tactical py-2 text-[11px] font-black uppercase cursor-pointer">${s.appInstalled ? 'Apri App PC' : 'Scarica / Info'}</button>
                      ${host.lanIp ? `<button data-action="cloud-copy" data-text="${escapeHtml(host.lanIp)}" class="gh-btn-tactical py-2 text-[11px] font-black uppercase cursor-pointer">Copia IP LAN</button>` : ''}
                    </div>
                  ` : `
                    <button data-action="cloud-launch" data-id="${s.id}" data-mode="web" class="gh-btn-primary w-full py-2.5 text-xs cursor-pointer">Gioca nel Browser</button>
                    <button data-action="cloud-launch" data-id="${s.id}" data-mode="${s.appInstalled ? 'app' : 'download'}" class="gh-btn-tactical w-full py-2 text-[11px] font-black uppercase cursor-pointer">${s.appInstalled ? 'Apri App Ufficiale PC' : 'Scarica App PC'}</button>
                  `)}
                </div>
              </article>
            `).join('')}
          </div>

          <section class="gh-panel gh-cut-md p-4 text-xs font-mono text-white/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span><strong class="text-violet-200">Consiglio Smartphone:</strong> trovi tutti e 4 i servizi anche dentro la <strong>Companion App mobile → Libreria → Cloud &amp; Streaming</strong> per aprire subito GeForce NOW, Xbox Cloud, Steam Link o PS Remote Play dal telefono.</span>
            <span class="text-emerald-300 shrink-0 font-bold">Remote Play: ${escapeHtml((ctx.state.telemetry && ctx.state.telemetry.gpuName) || 'PRONTO')}</span>
          </section>
        </div>
      `;
    },

    async onAction(act, el, ctx) {
      if (act === 'cloud-refresh') {
        await loadStatus(ctx);
        ctx.showToast('Stato Cloud aggiornato');
        return;
      }
      if (act === 'cloud-copy') {
        const txt = el.dataset.text || '';
        if (navigator.clipboard && txt) navigator.clipboard.writeText(txt).catch(() => {});
        ctx.showToast(`Copiato: ${txt}`);
        return;
      }
      if (act === 'cloud-launch') {
        const r = await ctx.api.cmd('cloudLaunch', { id: el.dataset.id, mode: el.dataset.mode || 'web' });
        ctx.showToast(r && r.ok ? `Apertura ${r.name}...` : ((r && r.error) || 'Errore apertura'));
      }
    }
  };
})();
