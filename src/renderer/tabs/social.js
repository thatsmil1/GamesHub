window.GH_TABS = window.GH_TABS || {};

window.GH_TABS.social = (function () {
  const st = {
    overview: null,
    music: null,
    spotify: null,
    spotifyDevices: [],
    spotifyError: null,
    spotifyDraftId: '',
    musicSearchQuery: '',
    musicSearchPlat: 'spotify',
    loading: false,
    refreshingFriends: false,
    friendFilter: 'all', // all | ingame | online | xbox | steam
    pollTimer: null,
    lastCtx: null,
    busyKey: null,
    mediaCmdSeq: 0,
    mediaIgnorePollUntil: 0
  };

  function startPolling(ctx) {
    stopPolling();
    st.pollTimer = setInterval(async () => {
      if (ctx.state.activeTab === 'social' && !ctx.state.showGameDetail) {
        if (Date.now() < st.mediaIgnorePollUntil) return;
        const mySeq = st.mediaCmdSeq;
        try {
          const np = await ctx.api.cmd('mediaGetNowPlaying', false);
          if (mySeq !== st.mediaCmdSeq || Date.now() < st.mediaIgnorePollUntil) return;
          if (np && st.overview) {
            const prevKey = `${st.overview.nowPlaying?.title}|${st.overview.nowPlaying?.playing}|${Boolean(st.overview.nowPlaying?.thumbnail)}`;
            const nextKey = `${np.title}|${np.playing}|${Boolean(np.thumbnail)}`;
            st.overview.nowPlaying = np;
            if (prevKey !== nextKey && ctx.state.activeTab === 'social' && !ctx.state.showGameDetail) ctx.render();
          }
        } catch {}
      } else {
        stopPolling();
      }
    }, 2000);
  }

  function stopPolling() {
    if (st.pollTimer) {
      clearInterval(st.pollTimer);
      st.pollTimer = null;
    }
  }

  async function loadOverview(ctx, forceFriends = false, silent = false) {
    if (st.loading && !forceFriends) return;
    if (!silent) st.loading = true;
    if (forceFriends) st.refreshingFriends = true;
    if (!silent && ctx.state.activeTab === 'social' && !ctx.state.showGameDetail) ctx.render();
    try {
      const [data, mus, sp] = await Promise.all([
        ctx.api.cmd('socialGetOverview', { forceFriends }),
        silent && st.music ? Promise.resolve(st.music) : ctx.api.cmd('musicGetAccounts').catch(() => st.music),
        silent && st.spotify ? Promise.resolve(st.spotify) : ctx.api.cmd('spotifyGetStatus').catch(() => st.spotify)
      ]);
      if (data) st.overview = data;
      if (mus) st.music = mus;
      if (sp) {
        st.spotify = sp;
        if (sp.connected && (!silent || forceFriends)) {
          const dv = await ctx.api.cmd('spotifyGetDevices', forceFriends).catch(() => null);
          if (dv) {
            st.spotifyDevices = dv.devices || [];
            st.spotifyError = dv.error || null;
          }
        }
      }
    } catch {
      if (!silent) ctx.showToast('Errore aggiornamento Social & Media');
    } finally {
      st.loading = false;
      st.refreshingFriends = false;
      if (ctx.state.activeTab === 'social' && !ctx.state.showGameDetail) ctx.render();
    }
  }

  function filterFriends(list) {
    return (list || []).filter(f => {
      if (st.friendFilter === 'ingame') return Boolean(f.inGame);
      if (st.friendFilter === 'online') return Boolean(f.online);
      if (st.friendFilter === 'xbox') return f.platform === 'Xbox';
      if (st.friendFilter === 'steam') return f.platform === 'Steam';
      return true;
    });
  }

  function renderHeader(ctx) {
    const ov = st.overview || {};
    const fr = ov.friends || { onlineCount: 0, inGameCount: 0, totalCount: 0 };
    const mic = ov.mic;
    const micMuted = mic ? Boolean(mic.muted) : false;
    const discOn = Boolean(ov.discord?.running);

    return `
      <div class="gh-panel gh-cut-md gh-corners p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-xl sm:text-2xl font-black uppercase tracking-tight"><span class="gh-slash">///</span>Social &amp; Media</h1>
          <span class="gh-cut-sm px-2.5 py-1 border border-emerald-400/45 bg-emerald-950/45 text-emerald-200 text-[11px] font-mono font-bold">
            Online: ${fr.onlineCount || 0} · In gioco: ${fr.inGameCount || 0}
          </span>
          <span class="gh-cut-sm px-2.5 py-1 border text-[11px] font-mono font-bold ${discOn ? 'border-indigo-400/50 bg-indigo-950/45 text-indigo-200' : 'border-white/15 bg-white/5 text-white/50'}">
            Discord: ${discOn ? 'ATTIVO' : 'OFF'}
          </span>
          <span class="gh-cut-sm px-2.5 py-1 border text-[11px] font-mono font-bold ${!mic ? 'border-white/15 text-white/45' : (micMuted ? 'border-rose-400/55 bg-rose-950/50 text-rose-200' : 'border-emerald-400/50 bg-emerald-950/40 text-emerald-200')}">
            Mic: ${!mic ? 'N/D' : (micMuted ? 'MUTO' : 'ON')}
          </span>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <button data-action="soc-refresh-all" class="gh-btn-tactical px-3.5 py-2 font-black uppercase cursor-pointer">
            ${st.refreshingFriends ? 'Aggiornamento...' : '↻ Aggiorna Amici'}
          </button>
        </div>
      </div>
    `;
  }

  function deviceIcon(type) {
    const t = String(type || '').toLowerCase();
    if (t.includes('phone') || t.includes('smartphone')) return '📱';
    if (t.includes('tv')) return '📺';
    if (t.includes('computer')) return '💻';
    if (t.includes('console') || t.includes('game')) return '🎮';
    return '🔊';
  }

  function renderNowPlayingCard(ctx) {
    const { escapeHtml } = ctx;
    const ov = st.overview || {};
    const np = ov.nowPlaying || { active: false };
    const out = ov.output || null;
    const outputs = Array.isArray(ov.outputs) ? ov.outputs : [];
    const sessions = Array.isArray(ov.sessions) ? ov.sessions : [];
    const sp = st.spotify || { configured: false, connected: false, redirectUri: 'http://127.0.0.1:8430/api/spotify/callback' };

    return `
      <section class="gh-panel gh-cut-md gh-corners p-5 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Now Playing Universale</h2>
          <span class="gh-cut-sm px-2 py-0.5 border text-[10px] font-mono font-bold ${np.active ? (np.playing ? 'border-emerald-400/60 bg-emerald-950/55 text-emerald-300' : 'border-amber-400/50 bg-amber-950/45 text-amber-200') : 'border-white/15 bg-white/5 text-white/50'}">
            ${np.active ? `${escapeHtml(np.app || 'Media')} · ${np.playing ? 'PLAY' : 'PAUSA'}` : 'IN ATTESA'}
          </span>
        </div>

        <div class="flex items-center gap-4 gh-cut-md p-3.5 bg-black/45 border border-violet-500/20">
          <div class="w-20 h-20 gh-cut-sm overflow-hidden shrink-0 bg-violet-950/45 border border-violet-500/25 flex items-center justify-center">
            ${np.thumbnail
              ? `<img src="${np.thumbnail}" alt="Cover" class="w-full h-full object-cover block" />`
              : `<span class="text-3xl text-violet-300/65">♪</span>`}
          </div>
          <div class="flex-1 min-w-0 space-y-1">
            <div class="text-base font-black uppercase text-white truncate">${np.active ? escapeHtml(np.title || 'Riproduzione attiva') : 'Nessun brano in riproduzione'}</div>
            <div class="text-xs font-mono text-violet-200/80 truncate">${np.active ? escapeHtml([np.artist, np.album].filter(Boolean).join(' · ') || np.app || 'Media Windows') : 'Avvia Spotify, YouTube o qualsiasi player su Windows'}</div>
            <div class="text-[10px] font-mono text-white/45">${np.active ? 'Controlli multimediali Windows GSMTC live (zero login)' : 'Rilevamento automatico attivo'}</div>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <button data-action="soc-media" data-key="prev" class="gh-btn-tactical py-2.5 flex items-center justify-center cursor-pointer" title="Traccia precedente"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6V5zm3.5 7 9.5 6V6l-9.5 6z"/></svg></button>
          <button data-action="soc-media" data-key="play_pause" class="gh-btn-primary py-2.5 flex items-center justify-center cursor-pointer" title="Play / Pausa">${np.playing ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.5" height="15" rx="1.2"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.2"/></svg>' : '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .79.87 1.27 1.54.84l10.64-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>'}</button>
          <button data-action="soc-media" data-key="next" class="gh-btn-tactical py-2.5 flex items-center justify-center cursor-pointer" title="Traccia successiva"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2V5zM5 6v12l9.5-6L5 6z"/></svg></button>
        </div>

        ${out ? `
          <div class="space-y-1.5 pt-2 border-t border-violet-500/15 text-xs">
            <div class="flex items-center justify-between gap-2 font-mono">
              <span class="text-white/65 truncate">Master · ${escapeHtml(out.name.replace(/\s*\([^)]*\)\s*/g, ''))}</span>
              <button data-action="soc-audio-mute" data-flow="render" data-muted="${out.muted ? '0' : '1'}" class="gh-cut-sm px-2.5 py-1 border text-[10px] font-black uppercase cursor-pointer ${out.muted ? 'border-rose-400/70 bg-rose-950/60 text-rose-200' : 'border-emerald-400/60 bg-emerald-950/50 text-emerald-200'}">${out.muted ? 'MUTO' : 'ON'}</button>
            </div>
            <div class="flex items-center gap-2 font-mono">
              <button data-action="soc-audio-step" data-flow="render" data-delta="-5" data-nav-ignore="1" class="gh-btn-tactical w-8 h-7 text-xs font-black cursor-pointer">−</button>
              <div class="flex-1 h-2 bg-violet-950/60 rounded overflow-hidden"><div class="h-full bg-gradient-to-r from-indigo-500 to-violet-400" style="width:${out.volumePct || 0}%"></div></div>
              <span class="w-10 text-right font-bold text-violet-200">${out.volumePct ?? 0}%</span>
              <button data-action="soc-audio-step" data-flow="render" data-delta="5" data-nav-ignore="1" class="gh-btn-tactical w-8 h-7 text-xs font-black cursor-pointer">+</button>
            </div>
          </div>
        ` : ''}

        ${outputs.length > 0 ? `
          <div class="space-y-1.5 pt-2 border-t border-violet-500/15">
            <div class="text-[11px] font-mono uppercase text-white/55">Uscita Audio PC [${outputs.length}]</div>
            <div class="flex flex-wrap gap-1.5">
              ${outputs.map(d => {
                const short = d.name.replace(/\s*\([^)]*High Definition Audio[^)]*\)/gi, '').replace(/^Altoparlanti\s*\((.+)\)$/i, '$1').trim();
                return `<button data-action="soc-set-output" data-id="${escapeHtml(d.id)}" class="gh-cut-sm px-2.5 py-1.5 border text-[10px] font-bold uppercase cursor-pointer ${d.isDefault ? 'border-emerald-400/75 bg-emerald-950/50 text-emerald-200' : 'border-violet-500/25 bg-black/40 text-white/65 hover:text-white'}">🔊 ${escapeHtml(short)}${d.isDefault ? ' · ATTIVA' : ''}</button>`;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <div class="space-y-2 pt-2 border-t border-violet-500/15 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-mono uppercase text-emerald-300 font-bold">Spotify Connect · Dispositivi di Rete</span>
            ${sp.connected ? `
              <div class="flex items-center gap-1.5">
                <span class="text-[10px] font-mono text-emerald-200">${escapeHtml(sp.displayName || 'Collegato')}</span>
                <button data-action="sp-refresh-dev" class="gh-btn-tactical px-2 py-0.5 text-[10px] font-black cursor-pointer" title="Aggiorna dispositivi">↻</button>
                <button data-action="sp-disconnect" data-nav-ignore="1" class="gh-cut-sm w-6 h-6 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 text-[10px] font-black cursor-pointer" title="Scollega Spotify Connect">✕</button>
              </div>
            ` : `<span class="text-[9px] font-mono text-white/45">${sp.configured ? 'PRONTO' : 'SETUP OPZIONALE'}</span>`}
          </div>
          ${sp.connected ? `
            ${st.spotifyError ? `<div class="text-[10px] font-mono text-rose-300">${escapeHtml(st.spotifyError)}</div>` : ''}
            ${st.spotifyDevices.length ? `
              <div class="flex flex-wrap gap-1.5">
                ${st.spotifyDevices.map(d => {
                  const muted = d.volumePct === 0;
                  return `<button data-action="sp-transfer" data-id="${escapeHtml(d.id)}" ${d.isRestricted ? 'disabled' : ''} class="gh-cut-sm px-2.5 py-1.5 border text-[10px] font-bold cursor-pointer ${d.isActive ? 'border-emerald-400/80 bg-emerald-950/55 text-emerald-200' : 'border-violet-500/25 bg-black/45 text-white/75 hover:text-white'} ${d.isRestricted ? 'opacity-45 cursor-default' : ''}">
                    ${deviceIcon(d.type)} ${escapeHtml(d.name)}${d.isActive ? ' · ATTIVO' : ''}${muted ? ' (0%!)' : (d.volumePct !== null ? ' · ' + d.volumePct + '%' : '')}
                  </button>`;
                }).join('')}
              </div>
            ` : `<div class="text-[10px] font-mono text-white/50">Apri Spotify su PC, telefono o TV e premi ↻ per vederli qui.</div>`}
          ` : `
            <div class="gh-cut-sm p-2.5 bg-black/40 border border-emerald-400/25 space-y-2 text-[10px] font-mono">
              <div class="text-white/70">1. Apri <strong>Dashboard</strong> → Create app → incolla questo <strong>Redirect URI</strong> (non aprirlo a mano):</div>
              <div class="flex items-center gap-1.5 bg-black/50 px-2 py-1 rounded border border-white/10">
                <span class="text-emerald-300 truncate flex-1">${escapeHtml(sp.redirectUri || 'http://127.0.0.1:8430/api/spotify/callback')}</span>
                <button data-action="sp-copy-uri" data-uri="${escapeHtml(sp.redirectUri || 'http://127.0.0.1:8430/api/spotify/callback')}" class="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-400/40 text-emerald-200 font-bold cursor-pointer shrink-0">COPIA URI</button>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <input id="spClientIdInput" type="text" value="${escapeHtml(st.spotifyDraftId)}" placeholder="${sp.configured ? 'Client ID salvato (' + escapeHtml(sp.clientIdMasked) + ')' : 'Incolla Client ID (32 caratteri)'}" class="flex-1 min-w-[160px] px-2.5 py-1.5 gh-cut-sm bg-violet-950/35 border border-violet-500/30 text-white placeholder:text-white/40" />
                <button data-action="sp-save-connect" class="gh-btn-primary px-3 py-1.5 text-[10px] cursor-pointer">${sp.configured && !st.spotifyDraftId ? 'Collega' : 'Salva & Collega'}</button>
                <button data-action="sp-open-dash" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-bold uppercase cursor-pointer">Dashboard</button>
              </div>
            </div>
          `}
        </div>

        <div class="space-y-2 pt-2 border-t border-violet-500/15">
          <div class="text-[11px] font-mono uppercase text-white/55">Mixer App Attive [${sessions.length}]</div>
          ${sessions.length ? `
            <div class="space-y-2 max-h-[240px] overflow-y-auto gh-scrollbar pr-1">
              ${sessions.map(s => `
                <div class="gh-cut-sm p-2.5 bg-black/40 border border-violet-500/18 space-y-1.5 text-xs font-mono">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-white uppercase truncate">${escapeHtml(s.name)}</span>
                    <button data-action="soc-ses-mute" data-pid="${s.pid}" data-muted="${s.muted ? '0' : '1'}" class="gh-cut-sm px-2 py-0.5 border text-[10px] font-black uppercase cursor-pointer ${s.muted ? 'border-rose-400/65 bg-rose-950/55 text-rose-200' : 'border-emerald-400/50 bg-emerald-950/40 text-emerald-200'}">${s.muted ? 'MUTO' : 'ON'}</button>
                  </div>
                  <div class="flex items-center gap-2">
                    <button data-action="soc-ses-step" data-pid="${s.pid}" data-val="${Math.max(0, (s.volumePct || 0) - 5)}" data-nav-ignore="1" class="gh-btn-tactical w-7 h-6 text-[11px] font-black cursor-pointer">−</button>
                    <div class="flex-1 h-1.5 bg-violet-950/60 rounded overflow-hidden"><div class="h-full bg-violet-400" style="width:${s.volumePct || 0}%"></div></div>
                    <span class="w-9 text-right text-[11px] text-white/80">${s.volumePct ?? 0}%</span>
                    <button data-action="soc-ses-step" data-pid="${s.pid}" data-val="${Math.min(100, (s.volumePct || 0) + 5)}" data-nav-ignore="1" class="gh-btn-tactical w-7 h-6 text-[11px] font-black cursor-pointer">+</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<div class="text-[11px] font-mono text-white/45">Nessuna sessione audio attiva rilevata.</div>`}
        </div>
      </section>
    `;
  }

  function renderVoiceAndPlatformsCard(ctx) {
    const { escapeHtml, platforms } = ctx;
    const ov = st.overview || {};
    const mic = ov.mic || null;
    const disc = ov.discord || {};
    const stm = ov.steam || {};
    const xbx = ov.xbox || {};
    const micMuted = mic ? Boolean(mic.muted) : false;
    const deafened = Boolean(micMuted && (!disc.session || disc.session.muted));

    return `
      <section class="gh-panel gh-cut-md gh-corners p-5 space-y-4">
        <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Discord, Voce &amp; Stato Piattaforme</h2>

        <div class="grid grid-cols-2 gap-2.5">
          <button data-action="soc-audio-mute" data-flow="capture" data-muted="${micMuted ? '0' : '1'}" class="gh-tile p-3.5 text-left ${micMuted ? 'border-rose-400/70 bg-rose-950/50' : 'border-emerald-400/60 bg-emerald-950/35'}">
            <div class="text-[10px] font-mono uppercase text-white/60">Microfono</div>
            <div class="text-base font-black uppercase mt-0.5 ${micMuted ? 'text-rose-200' : 'text-emerald-200'}">${mic ? (micMuted ? 'MUTO' : 'ATTIVO') : 'NON CONN.'}</div>
          </button>
          <button data-action="soc-deafen" data-val="${deafened ? '0' : '1'}" class="gh-tile p-3.5 text-left ${deafened ? 'border-rose-400/70 bg-rose-950/50' : ''}">
            <div class="text-[10px] font-mono uppercase text-white/60">Silenzio Vocale</div>
            <div class="text-base font-black uppercase mt-0.5 ${deafened ? 'text-rose-200' : 'text-violet-200'}">${deafened ? 'DEAFEN ON' : 'DEAFEN OFF'}</div>
          </button>
        </div>

        <!-- Discord -->
        <div class="gh-cut-md p-3.5 bg-indigo-950/25 border border-indigo-400/30 space-y-2.5 text-xs">
          <div class="flex items-center justify-between">
            <span class="text-sm font-black uppercase text-indigo-200">Discord</span>
            <span class="text-[10px] font-mono font-bold ${disc.running ? 'text-emerald-300' : 'text-white/45'}">${disc.running ? 'ATTIVO' : 'SPENTO'}</span>
          </div>
          <button data-action="soc-open" data-target="discord" class="gh-btn-primary w-full py-2 text-[11px] cursor-pointer">
            ${disc.running ? 'Porta in primo piano Discord' : 'Avvia Discord'}
          </button>
          ${disc.session ? `
            <div class="flex items-center gap-2 font-mono">
              <span class="text-[10px] text-indigo-200/80">Vol.</span>
              <button data-action="soc-ses-step" data-pid="${disc.session.pid}" data-val="${Math.max(0, (disc.session.volumePct || 0) - 5)}" data-nav-ignore="1" class="gh-btn-tactical w-7 h-6 text-[11px] font-black cursor-pointer">−</button>
              <div class="flex-1 h-1.5 bg-indigo-950/80 rounded overflow-hidden"><div class="h-full bg-indigo-400" style="width:${disc.session.volumePct || 0}%"></div></div>
              <span class="w-9 text-right text-[11px] text-indigo-100">${disc.session.volumePct ?? 0}%</span>
              <button data-action="soc-ses-step" data-pid="${disc.session.pid}" data-val="${Math.min(100, (disc.session.volumePct || 0) + 5)}" data-nav-ignore="1" class="gh-btn-tactical w-7 h-6 text-[11px] font-black cursor-pointer">+</button>
            </div>
          ` : ''}
        </div>

        <!-- Steam -->
        <div class="gh-cut-md p-3.5 bg-sky-950/20 border border-sky-400/25 space-y-2.5 text-xs">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              ${platforms.platformBadge('Steam', 'w-7 h-7', 14)}
              <span class="text-sm font-black uppercase text-sky-100 truncate">${escapeHtml(stm.persona || 'Steam')}</span>
            </div>
            <span class="text-[10px] font-mono font-bold ${stm.running ? 'text-emerald-300' : 'text-white/45'}">${stm.running ? 'ONLINE' : 'OFF'}</span>
          </div>
          <div class="grid grid-cols-4 gap-1.5 text-[10px]">
            <button data-action="soc-steam-status" data-status="online" class="gh-btn-tactical py-1.5 font-bold uppercase text-emerald-300 cursor-pointer">Online</button>
            <button data-action="soc-steam-status" data-status="away" class="gh-btn-tactical py-1.5 font-bold uppercase text-amber-200 cursor-pointer">Assente</button>
            <button data-action="soc-steam-status" data-status="busy" class="gh-btn-tactical py-1.5 font-bold uppercase text-rose-300 cursor-pointer">Occupato</button>
            <button data-action="soc-steam-status" data-status="invisible" class="gh-btn-tactical py-1.5 font-bold uppercase text-white/75 cursor-pointer">Invis.</button>
          </div>
          <button data-action="soc-open" data-target="steam-friends" class="gh-btn-tactical w-full py-2 text-[11px] font-black uppercase cursor-pointer">Apri Amici &amp; Chat Steam</button>
        </div>

        <!-- Xbox -->
        <div class="gh-cut-md p-3.5 bg-emerald-950/20 border border-emerald-400/25 flex items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2.5 min-w-0">
            ${platforms.platformBadge('Xbox', 'w-7 h-7', 14)}
            <div class="min-w-0">
              <div class="text-sm font-black uppercase text-emerald-100 truncate">${escapeHtml(ov.xboxLabel || 'Xbox & Party')}</div>
              <div class="text-[10px] font-mono text-white/55">${xbx.running ? 'App Xbox attiva' : 'Pronta all’avvio'}</div>
            </div>
          </div>
          <button data-action="soc-open" data-target="xbox" class="gh-btn-tactical px-3.5 py-2 text-[11px] font-black uppercase cursor-pointer shrink-0">Apri Xbox</button>
        </div>
      </section>
    `;
  }

  function renderMusicHubSection(ctx) {
    const { escapeHtml } = ctx;
    const mus = st.music || { platforms: [], linkedCount: 0, totalCount: 7 };
    const plats = mus.platforms || [];

    return `
      <section class="gh-panel gh-cut-md gh-corners p-5 space-y-4">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 class="text-sm font-black uppercase tracking-wider text-white">
              <span class="gh-slash">///</span>Piattaforme Musicali &amp; Account <span class="text-violet-300/65 font-mono">[${mus.linkedCount || 0}/${mus.totalCount || 7}]</span>
            </h2>
            <p class="text-[11px] font-mono text-white/55 mt-0.5">
              Collega gli account una sola volta: appena premi Play, <strong>Now Playing Universale</strong> si aggiorna live su PC, Overlay e telefono.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <input id="musicSearchInput" type="text" value="${escapeHtml(st.musicSearchQuery)}" placeholder="Cerca brano, artista o album..." class="w-full sm:w-56 px-3 py-1.5 gh-cut-sm bg-violet-950/35 border border-violet-500/25 font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-violet-400" />
            <select id="musicSearchPlat" class="px-2.5 py-1.5 gh-cut-sm bg-[#0E091A] border border-violet-500/30 font-mono text-white">
              ${plats.map(p => `<option value="${escapeHtml(p.id)}" ${st.musicSearchPlat === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
            <button data-action="music-search" class="gh-btn-primary px-3.5 py-1.5 text-[11px] cursor-pointer">Cerca</button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 text-xs">
          ${plats.map(p => `
            <div class="gh-cut-sm p-3 border ${p.linked ? 'border-emerald-400/35 bg-emerald-950/15' : 'border-violet-500/20 bg-black/35'} flex flex-col justify-between gap-2.5">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <span class="gh-cut-sm w-9 h-9 inline-flex items-center justify-center font-black text-[11px] border shrink-0" style="color:${p.color}; background:${p.bg}; border-color:${p.border};">${escapeHtml(p.short)}</span>
                  <div class="min-w-0">
                    <div class="text-sm font-black uppercase text-white truncate">${escapeHtml(p.name)}</div>
                    <div class="text-[10px] font-mono ${p.linked ? 'text-emerald-300' : (p.installed ? 'text-sky-200' : 'text-white/45')} truncate">${escapeHtml(p.label)}</div>
                  </div>
                </div>
                <span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold shrink-0 ${p.linked ? 'bg-emerald-500/20 border border-emerald-400/45 text-emerald-200' : (p.installed ? 'bg-sky-500/15 border border-sky-400/35 text-sky-200' : 'bg-white/5 border border-white/15 text-white/45')}">
                  ${p.linked ? 'OK' : (p.installed ? 'APP' : 'OFF')}
                </span>
              </div>

              <div class="flex items-center gap-1.5">
                <button data-action="music-open" data-plat="${escapeHtml(p.id)}" data-target="browser" class="gh-btn-tactical flex-1 py-1.5 text-[10px] font-black uppercase cursor-pointer">
                  ${p.linked ? 'Apri Browser' : 'Collega / Browser'}
                </button>
                ${p.nativeUri ? `<button data-action="music-open" data-plat="${escapeHtml(p.id)}" data-target="native" class="gh-btn-tactical px-2.5 py-1.5 text-[10px] font-black uppercase cursor-pointer ${p.installed ? 'text-emerald-200 border-emerald-400/40' : ''}" title="Apri app desktop ${escapeHtml(p.name)}">App</button>` : ''}
                ${p.linked ? `<button data-action="music-unlink" data-plat="${escapeHtml(p.id)}" data-nav-ignore="1" title="Scollega ${escapeHtml(p.name)}" class="gh-cut-sm w-7 h-7 inline-flex items-center justify-center border border-rose-400/55 bg-rose-950/55 text-rose-200 font-black cursor-pointer shrink-0 hover:bg-rose-900/70">✕</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>

        <p class="text-[10px] font-mono text-white/45">
          Nota: tutti i link web si aprono nel tuo <strong>browser predefinito di Windows</strong> (con login e audio DRM già attivi); il tasto <strong>App</strong> apre l'app desktop installata.
        </p>
      </section>
    `;
  }

  function renderFriendsSection(ctx) {
    const { escapeHtml, platforms } = ctx;
    const ov = st.overview || {};
    const fr = ov.friends || { configured: { steam: false, xbox: false }, friends: [], onlineCount: 0, inGameCount: 0, totalCount: 0 };
    const list = filterFriends(fr.friends);
    const fBtn = (id, lbl) => `<button data-action="soc-ffilter" data-filter="${id}" class="gh-cut-sm px-3 py-1.5 border text-[11px] font-black uppercase cursor-pointer ${st.friendFilter === id ? 'border-violet-400 bg-violet-500/25 text-white' : 'border-violet-500/20 bg-violet-950/25 text-white/60 hover:text-white'}">${lbl}</button>`;

    return `
      <section class="gh-panel gh-cut-md gh-corners p-5 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm font-black uppercase tracking-wider text-white"><span class="gh-slash">///</span>Amici Online &amp; In Gioco <span class="text-violet-300/65 font-mono">[${list.length}]</span></h2>
            <p class="text-[11px] font-mono text-white/55 mt-0.5">
              Xbox (OpenXBL): <strong class="${fr.configured?.xbox ? 'text-emerald-300' : 'text-amber-200'}">${fr.configured?.xbox ? 'ATTIVO' : 'OFF'}</strong>
              · Steam Web API: <strong class="${fr.configured?.steam ? 'text-emerald-300' : 'text-amber-200'}">${fr.configured?.steam ? 'ATTIVA' : 'NON CONFIG.'}</strong>
              ${fr.error ? `· <span class="text-rose-300">${escapeHtml(fr.error)}</span>` : ''}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${fBtn('all', 'Tutti')}
            ${fBtn('ingame', `In Gioco (${fr.inGameCount || 0})`)}
            ${fBtn('online', `Online (${fr.onlineCount || 0})`)}
            ${fBtn('xbox', 'Xbox')}
            ${fBtn('steam', 'Steam')}
          </div>
        </div>

        ${!fr.configured?.steam ? `
          <div class="gh-cut-sm px-3.5 py-2.5 bg-sky-950/30 border border-sky-400/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span class="text-sky-100/90">Vuoi vedere qui anche gli amici <strong>Steam</strong>? Aggiungi la Steam Web API Key in <em>Negozi → Account &amp; API</em>.</span>
            <button data-action="soc-go-accounts" class="gh-btn-tactical px-3 py-1 text-[10px] font-black uppercase text-sky-200 cursor-pointer">Configura Steam →</button>
          </div>
        ` : ''}

        ${st.loading && !st.overview ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${Array.from({ length: 4 }).map(() => `<div class="gh-cut-sm h-20 animate-pulse bg-violet-950/25"></div>`).join('')}
          </div>
        ` : (list.length ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            ${list.map(f => {
              const dotCls = f.inGame ? 'bg-emerald-400' : (f.online ? 'bg-sky-400' : 'bg-white/25');
              const cardBorder = f.inGame ? 'border-emerald-400/35 bg-emerald-950/20' : (f.online ? 'border-sky-400/25 bg-violet-950/25' : 'border-violet-500/15 bg-black/35 opacity-75');
              return `
                <div data-nav-focus="1" data-nav-key="friend:${escapeHtml(f.platform || '')}:${escapeHtml(String(f.id || f.name || ''))}" tabindex="-1" class="gh-cut-sm p-3 border ${cardBorder} flex items-center gap-3 outline-none">
                  <div class="relative shrink-0">
                    ${f.avatar
                      ? `<img src="${escapeHtml(f.avatar)}" alt="${escapeHtml(f.name)}" class="w-11 h-11 rounded-full object-cover border border-white/15 bg-black/50" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                         <div class="hidden w-11 h-11 rounded-full bg-violet-800/60 items-center justify-center font-black text-white">${escapeHtml(f.name[0] || '?')}</div>`
                      : `<div class="w-11 h-11 rounded-full bg-violet-800/60 flex items-center justify-center font-black text-white">${escapeHtml(f.name[0] || '?')}</div>`}
                    <span class="w-3 h-3 rounded-full ${dotCls} border-2 border-[#080510] absolute bottom-0 right-0"></span>
                  </div>
                  <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between gap-1.5">
                      <span class="text-sm font-black text-white truncate">${escapeHtml(f.name)}</span>
                      ${platforms.platformBadge(f.platform, 'w-5 h-5 shrink-0', 11)}
                    </div>
                    <div class="text-[11px] font-mono ${f.inGame ? 'text-emerald-300 font-bold' : (f.online ? 'text-sky-200' : 'text-white/45')} truncate">
                      ${escapeHtml(f.gameName || f.statusLabel)}
                    </div>
                    ${f.gamerscore ? `<div class="text-[9px] font-mono text-white/40">${f.gamerscore.toLocaleString('it-IT')} G</div>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="gh-cut-sm p-6 text-center text-xs font-mono text-white/55 bg-black/30 border border-violet-500/15">
            ${fr.configured?.xbox || fr.configured?.steam
              ? 'Nessun amico trovato per questo filtro.'
              : 'Collega Steam Web API o OpenXBL in Negozi → Account & API per vedere la tua lista amici live.'}
          </div>
        `)}
      </section>
    `;
  }

  return {
    onEnter(ctx) {
      st.lastCtx = ctx;
      loadOverview(ctx, false, false);
      startPolling(ctx);
    },

    render(ctx) {
      st.lastCtx = ctx;
      return `
        <div class="max-w-7xl mx-auto space-y-5">
          ${renderHeader(ctx)}
          <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
            ${renderNowPlayingCard(ctx)}
            ${renderVoiceAndPlatformsCard(ctx)}
          </div>
          ${renderMusicHubSection(ctx)}
          ${renderFriendsSection(ctx)}
        </div>
      `;
    },

    onAfterRender(ctx) {
      const inp = document.getElementById('musicSearchInput');
      if (inp) {
        inp.addEventListener('input', e => { st.musicSearchQuery = e.target.value; });
        inp.addEventListener('keydown', async e => {
          if (e.key === 'Enter') {
            const r = await ctx.api.cmd('musicSearch', { platformId: st.musicSearchPlat, query: st.musicSearchQuery, target: 'auto' });
            ctx.showToast(r && r.ok ? `Ricerca su ${r.name}...` : ((r && r.error) || 'Errore ricerca'));
          }
        });
      }
      const sel = document.getElementById('musicSearchPlat');
      if (sel) {
        sel.addEventListener('change', e => { st.musicSearchPlat = e.target.value; });
      }
      const spInp = document.getElementById('spClientIdInput');
      if (spInp) {
        spInp.addEventListener('input', e => { st.spotifyDraftId = e.target.value; });
      }
    },

    async onAction(act, el, ctx) {
      if (act === 'soc-refresh-all') {
        ctx.showToast('Aggiornamento amici e stato media...');
        await loadOverview(ctx, true, false);
        return;
      }
      if (act === 'soc-ffilter') {
        st.friendFilter = el.dataset.filter || 'all';
        ctx.render();
        return;
      }
      if (act === 'soc-go-accounts') {
        ctx.navigateToView('store');
        setTimeout(() => {
          const btn = document.querySelector('[data-action="store-sub"][data-sub="accounts"]');
          if (btn) btn.click();
        }, 60);
        return;
      }
      if (act === 'soc-media') {
        const key = el.dataset.key;
        const mySeq = ++st.mediaCmdSeq;
        st.mediaIgnorePollUntil = Date.now() + 2000;
        if (key === 'play_pause' && st.overview?.nowPlaying) {
          st.overview.nowPlaying.playing = !st.overview.nowPlaying.playing;
          ctx.render();
        }
        const r = await ctx.api.cmd('mediaCommand', key).catch(() => null);
        if (mySeq !== st.mediaCmdSeq) return;
        if (r && r.nowPlaying && st.overview) {
          st.overview.nowPlaying = r.nowPlaying;
          ctx.render();
        }
        if (key === 'next' || key === 'prev') {
          setTimeout(async () => {
            if (mySeq !== st.mediaCmdSeq) return;
            const np = await ctx.api.cmd('mediaGetNowPlaying', true).catch(() => null);
            if (mySeq !== st.mediaCmdSeq) return;
            if (np && st.overview) { st.overview.nowPlaying = np; if (ctx.state.activeTab === 'social') ctx.render(); }
          }, 320);
        }
        return;
      }
      if (act === 'soc-audio-mute') {
        const flow = el.dataset.flow || 'render';
        const muted = el.dataset.muted === '1';
        await ctx.api.setAudioMute(flow, muted);
        ctx.showToast(flow === 'capture' ? (muted ? 'Microfono mutato' : 'Microfono attivo') : (muted ? 'Audio mutato' : 'Audio attivo'));
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'soc-audio-step') {
        const flow = el.dataset.flow || 'render';
        const ep = flow === 'render' ? st.overview?.output : st.overview?.mic;
        if (!ep) return;
        const next = Math.max(0, Math.min(100, (ep.volumePct || 0) + Number(el.dataset.delta || 0)));
        await ctx.api.setAudioVolume(flow, next, ep.id);
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'soc-ses-mute') {
        await ctx.api.setSessionMute(Number(el.dataset.pid), el.dataset.muted === '1');
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'soc-ses-step') {
        await ctx.api.setSessionVolume(Number(el.dataset.pid), Number(el.dataset.val || 50));
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'soc-deafen') {
        const on = el.dataset.val === '1';
        await ctx.api.setVoiceDeafen(on);
        ctx.showToast(on ? 'Silenzio vocale attivo (Deafen ON)' : 'Silenzio vocale disattivato');
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'soc-steam-status') {
        await ctx.api.setSteamStatus(el.dataset.status);
        ctx.showToast(`Stato Steam → ${el.dataset.status}`);
        return;
      }
      if (act === 'soc-open') {
        await ctx.api.openSocialApp(el.dataset.target);
        ctx.showToast(`Apertura ${el.dataset.target}...`);
        return;
      }
      if (act === 'music-open') {
        const r = await ctx.api.cmd('musicOpen', { platformId: el.dataset.plat, target: el.dataset.target || 'auto' });
        ctx.showToast(r && r.ok ? `Apertura ${r.name} (${r.mode})...` : ((r && r.error) || 'Errore apertura'));
        return;
      }
      if (act === 'music-search') {
        const r = await ctx.api.cmd('musicSearch', { platformId: st.musicSearchPlat, query: st.musicSearchQuery, target: 'auto' });
        ctx.showToast(r && r.ok ? `Ricerca su ${r.name}...` : ((r && r.error) || 'Errore ricerca'));
        return;
      }
      if (act === 'music-unlink') {
        const r = await ctx.api.cmd('musicUnlink', el.dataset.plat);
        if (r && r.ok && r.snapshot) {
          st.music = r.snapshot;
          ctx.showToast(`${r.name} scollegato`);
          ctx.render();
        }
        return;
      }
      if (act === 'soc-set-output') {
        await ctx.api.setDefaultAudio(el.dataset.id);
        ctx.showToast('Uscita audio PC cambiata!');
        await loadOverview(ctx, false, true);
        return;
      }
      if (act === 'sp-copy-uri') {
        const uri = el.dataset.uri || 'http://127.0.0.1:8430/api/spotify/callback';
        if (navigator.clipboard) navigator.clipboard.writeText(uri).catch(() => {});
        ctx.showToast('Redirect URI copiato!');
        return;
      }
      if (act === 'sp-open-dash') {
        ctx.api.openExternal('https://developer.spotify.com/dashboard');
        ctx.showToast('Apertura Spotify Developer Dashboard...');
        return;
      }
      if (act === 'sp-save-connect') {
        const draft = String(st.spotifyDraftId || '').trim();
        if (draft) {
          const sv = await ctx.api.cmd('spotifySaveClientId', draft);
          if (!sv || !sv.ok) { ctx.showToast((sv && sv.error) || 'Client ID non valido'); return; }
          st.spotify = sv.status;
          st.spotifyDraftId = '';
        }
        const au = await ctx.api.cmd('spotifyStartAuth');
        ctx.showToast(au && au.ok ? 'Autorizza GamesHub nel browser!' : ((au && au.error) || 'Errore avvio login Spotify'));
        ctx.render();
        return;
      }
      if (act === 'sp-refresh-dev') {
        const dv = await ctx.api.cmd('spotifyGetDevices', true).catch(() => null);
        if (dv) {
          st.spotifyDevices = dv.devices || [];
          st.spotifyError = dv.error || null;
          if (dv.status) st.spotify = dv.status;
          ctx.showToast(dv.ok ? `${st.spotifyDevices.length} dispositivi Spotify trovati` : (dv.error || 'Errore Spotify'));
        }
        ctx.render();
        return;
      }
      if (act === 'sp-transfer') {
        const tr = await ctx.api.cmd('spotifyTransferDevice', { deviceId: el.dataset.id, play: true });
        if (tr && tr.ok) {
          st.spotifyDevices = tr.devices || [];
          ctx.showToast(tr.warning || 'Riproduzione spostata!');
        } else {
          ctx.showToast((tr && tr.error) || 'Errore trasferimento');
        }
        ctx.render();
        return;
      }
      if (act === 'sp-disconnect') {
        const r = await ctx.api.cmd('spotifyDisconnect', false);
        if (r && r.ok) {
          st.spotify = r.status;
          st.spotifyDevices = [];
          st.spotifyError = null;
          ctx.showToast('Spotify Connect scollegato');
          ctx.render();
        }
      }
    }
  };
})();
