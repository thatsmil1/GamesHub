window.GH_PRICE_CHART = (function () {
  const MAX_CONTINUOUS_SNAPSHOT_GAP_MS = 48 * 3600 * 1000;

  function fmtPrice(val, currency) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return 'Non noto';
    const n = Number(val);
    if (n <= 0) return 'GRATIS';
    return currency === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2).replace('.', ',')} €`;
  }

  function fmtDate(ts, tf, spanMs) {
    const d = new Date(ts);
    if (tf === '1D') {
      return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    }
    if (tf === 'MAX') {
      const multiYear = (spanMs || 0) > 2 * 365 * 86400 * 1000;
      return d.toLocaleDateString('it-IT', { month: '2-digit', year: multiYear ? 'numeric' : '2-digit' });
    }
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
  }

  function fmtFullDate(ts, tf) {
    const d = new Date(ts);
    if (tf === '1D') {
      return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function isKnownSegment(a, b, isPartial) {
    if (!a || !b) return false;
    const dt = Math.max(0, (b.ts || 0) - (a.ts || 0));
    if (!isPartial) {
      // Even with ITAD history, a gap between Day 1 release anchor and first ITAD event is unmeasured
      if (a.kind === 'day1' && b.kind === 'itad' && dt > 7 * 86400 * 1000) return false;
      return true;
    }
    // Partial mode (no ITAD): only treat closely spaced real local snapshots as continuous
    const continuousStart = a.kind === 'snapshot' || a.kind === 'current' || a.kind === 'carried';
    const continuousEnd = b.kind === 'snapshot' || b.kind === 'current';
    return continuousStart && continuousEnd && dt <= MAX_CONTINUOUS_SNAPSHOT_GAP_MS;
  }

  function slicePoints(allPoints, tf, isPartial = false, nowOverride = null) {
    const now = typeof nowOverride === 'number' ? nowOverride : Date.now();
    const pts = (Array.isArray(allPoints) ? allPoints : []).slice().sort((a, b) => a.ts - b.ts);
    if (!pts.length) {
      return {
        points: [],
        windowStart: now - 86400 * 1000,
        windowEnd: now,
        periodStartKnown: false,
        carriedAnchor: null,
        realCount: 0,
        tf
      };
    }

    if (tf === 'MAX') {
      if (pts.length === 1) {
        return {
          points: pts,
          windowStart: pts[0].ts - 7 * 86400 * 1000,
          windowEnd: pts[0].ts,
          periodStartKnown: false,
          carriedAnchor: null,
          realCount: 1,
          tf
        };
      }
      return {
        points: pts,
        windowStart: pts[0].ts,
        windowEnd: Math.max(pts[pts.length - 1].ts, pts[0].ts + 60000),
        periodStartKnown: true,
        carriedAnchor: null,
        realCount: pts.length,
        tf
      };
    }

    let windowStart = now - 86400 * 1000;
    if (tf === '1D') windowStart = now - 86400 * 1000;
    else if (tf === '1W') windowStart = now - 7 * 86400 * 1000;
    else if (tf === '1M') windowStart = now - 30 * 86400 * 1000;
    else if (tf === 'YTD') windowStart = new Date(new Date(now).getFullYear(), 0, 1).getTime();

    const windowEnd = Math.max(now, windowStart + 60000);
    const before = pts.filter(p => p.ts <= windowStart);
    const inside = pts.filter(p => p.ts > windowStart);
    const prev = before.length ? before[before.length - 1] : null;

    // A start-of-period price is genuinely known ONLY when:
    // 1. We have authoritative ITAD event history before windowStart, OR
    // 2. We have a recent local snapshot within 48h prior to windowStart
    const hasAuthoritativeStart = Boolean(
      prev && (
        (!isPartial && prev.kind === 'itad') ||
        ((prev.kind === 'snapshot' || prev.kind === 'current') && (windowStart - prev.ts) <= MAX_CONTINUOUS_SNAPSHOT_GAP_MS)
      )
    );

    if (hasAuthoritativeStart) {
      const carriedAnchor = {
        ...prev,
        ts: windowStart,
        synthetic: true,
        carriedFromTs: prev.ts,
        kind: 'carried',
        sourceKind: prev.kind
      };
      return {
        points: [carriedAnchor, ...inside],
        windowStart,
        windowEnd,
        periodStartKnown: true,
        carriedAnchor,
        realCount: inside.length,
        tf
      };
    }

    // Do NOT fabricate a synthetic point at windowStart when the price there is unknown!
    const startsNearWindow = Boolean(inside.length && (inside[0].ts - windowStart) <= 3600 * 1000);
    return {
      points: inside,
      windowStart,
      windowEnd,
      periodStartKnown: startsNearWindow,
      carriedAnchor: null,
      realCount: inside.length,
      tf
    };
  }

  function formatReadout(info, historyData) {
    const currency = (historyData && historyData.currency) || 'EUR';
    if (!info) return (historyData && historyData.sourceLabel) || 'Nessun dato disponibile';

    const tf = info.timeframe || 'MAX';
    if (info.unknown) {
      return `${fmtFullDate(info.ts, tf)} · Prezzo non noto (nessuna rilevazione in questo tratto)`;
    }

    const priceStr = fmtPrice(info.price, currency);
    const cutStr = info.cut > 0 ? ` (-${info.cut}%)` : '';
    const dateStr = fmtFullDate(info.ts, tf);

    if (info.synthetic && info.carriedFromTs) {
      const origDate = new Date(info.carriedFromTs).toLocaleDateString('it-IT');
      return `${dateStr} · ${priceStr}${cutStr} · Prezzo in vigore dal ${origDate} (nessun nuovo cambio in questa data)`;
    }

    if (info.isDefault) {
      if (!info.periodStartKnown && tf !== 'MAX') {
        return `Inizio ${tf}: prezzo non noto · Ultima rilevazione (${dateStr}): ${priceStr}${cutStr} · ${info.store || 'Store'}`;
      }
      if (!info.periodStartKnown && tf === 'MAX' && (info.realCount || 0) <= 1) {
        return `Solo rilevazione attuale (${dateStr}): ${priceStr}${cutStr} · nessuno storico precedente`;
      }
    }

    const kindSuffix = info.kind === 'day1'
      ? ' · Listino Day 1'
      : (info.kind === 'current' ? ' · Attuale' : '');
    return `${dateStr} · ${priceStr}${cutStr} · ${info.store || historyData?.sourceLabel || 'Store'}${kindSuffix}`;
  }

  function mount(containerEl, historyData, opts = {}) {
    if (!containerEl) return { setTimeframe() {}, destroy() {} };
    let timeframe = opts.timeframe || 'MAX';
    let hoverIdx = -1;
    let hoverUnknown = null; // { x, ts }
    let rafId = 0;
    const onReadout = typeof opts.onReadout === 'function' ? opts.onReadout : null;
    const currency = (historyData && historyData.currency) || 'EUR';
    const allPoints = (historyData && historyData.points) || [];
    const regularPrice = Number(historyData?.regularPrice || 0);
    const allTimeLow = historyData?.allTimeLow !== undefined && historyData?.allTimeLowInSeries !== false
      ? Number(historyData.allTimeLow)
      : null;
    const isPartial = Boolean(historyData && historyData.isPartialHistory);

    containerEl.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'crosshair';
    containerEl.appendChild(canvas);

    let slice = slicePoints(allPoints, timeframe, isPartial);
    let coords = [];
    let layout = { padL: 14, padR: 70, padT: 18, padB: 26, cw: 200, ch: 120, minTs: 0, maxTs: 1 };

    function draw() {
      const rect = containerEl.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Background
      ctx.fillStyle = '#07040F';
      ctx.fillRect(0, 0, w, h);

      const padL = 14;
      const padR = 70;
      const padT = 18;
      const padB = 26;
      const cw = w - padL - padR;
      const ch = h - padT - padB;

      slice = slicePoints(allPoints, timeframe, isPartial);
      const series = slice.points;
      if (!series.length) {
        coords = [];
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.font = '12px Saira, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`Nessuna rilevazione reale nel periodo ${timeframe}`, padL + cw / 2, h / 2);
        if (onReadout) {
          onReadout({ ts: slice.windowStart, price: null, unknown: true, timeframe, periodStartKnown: false }, timeframe);
        }
        return;
      }

      const values = series.map(p => p.price);
      if (regularPrice > 0) values.push(regularPrice);
      if (allTimeLow !== null && allTimeLow >= 0) values.push(allTimeLow);
      const minRaw = Math.min(...values);
      const maxRaw = Math.max(...values);
      const span = Math.max(1, maxRaw - minRaw);
      const minP = Math.max(0, minRaw - span * 0.14);
      const maxP = maxRaw + span * 0.14;
      const minTs = slice.windowStart;
      const maxTs = Math.max(minTs + 1, slice.windowEnd);

      layout = { padL, padR, padT, padB, cw, ch, minTs, maxTs };

      const xOf = ts => padL + Math.max(0, Math.min(1, (ts - minTs) / (maxTs - minTs))) * cw;
      const yOf = p => padT + (1 - (p - minP) / (maxP - minP)) * ch;

      // Grid lines & price axis
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.10)';
      ctx.lineWidth = 1;
      ctx.font = '10px Saira, sans-serif';
      ctx.fillStyle = 'rgba(242, 240, 250, 0.55)';
      ctx.textAlign = 'left';
      for (let i = 0; i <= 4; i++) {
        const val = minP + ((maxP - minP) * i) / 4;
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
        ctx.fillText(fmtPrice(val, currency), w - padR + 6, y + 3);
      }

      // Date axis ticks
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(242, 240, 250, 0.50)';
      for (let i = 0; i <= 4; i++) {
        const ts = minTs + ((maxTs - minTs) * i) / 4;
        const x = xOf(ts);
        const clampedX = i === 0 ? Math.max(padL + 18, x) : (i === 4 ? Math.min(w - padR - 18, x) : x);
        ctx.fillText(fmtDate(ts, timeframe, maxTs - minTs), clampedX, h - 8);
      }

      // Regular price dashed baseline
      if (regularPrice > 0) {
        const yReg = yOf(regularPrice);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.beginPath();
        ctx.moveTo(padL, yReg);
        ctx.lineTo(w - padR, yReg);
        ctx.stroke();
        ctx.restore();
      }

      // Same-currency verified Historical Low dashed line + pill
      if (allTimeLow !== null && allTimeLow >= 0) {
        const yAtl = yOf(allTimeLow);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.beginPath();
        ctx.moveTo(padL, yAtl);
        ctx.lineTo(w - padR, yAtl);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = 'rgba(251, 191, 36, 0.92)';
        ctx.fillRect(w - padR + 2, yAtl - 8, padR - 4, 16);
        ctx.fillStyle = '#090612';
        ctx.textAlign = 'left';
        ctx.font = 'bold 9px Saira, sans-serif';
        ctx.fillText(fmtPrice(allTimeLow, currency), w - padR + 5, yAtl + 3);
      }

      coords = series.map(p => ({ x: xOf(p.ts), y: yOf(p.price), point: p }));

      // Missing start-of-period zone (never invent a line where start price is unknown)
      if (!slice.periodStartKnown && coords.length && coords[0].x > padL + 14) {
        const gapW = coords[0].x - padL;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
        ctx.fillRect(padL, padT, gapW, ch);
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.beginPath();
        ctx.moveTo(coords[0].x, padT);
        ctx.lineTo(coords[0].x, padT + ch);
        ctx.stroke();
        if (gapW >= 125) {
          ctx.fillStyle = 'rgba(242, 240, 250, 0.42)';
          ctx.font = '10px Saira, sans-serif';
          ctx.textAlign = 'center';
          const msg = timeframe === 'MAX'
            ? 'Nessuno storico precedente'
            : `Inizio ${timeframe}: prezzo non noto`;
          ctx.fillText(msg, padL + gapW / 2, padT + ch / 2);
        }
        ctx.restore();
      }

      // Area fill ONLY under known (continuous) step segments — zero fill under unknown gaps
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ch);
      grad.addColorStop(0, 'rgba(167, 139, 250, 0.28)');
      grad.addColorStop(1, 'rgba(167, 139, 250, 0.01)');
      for (let i = 1; i < coords.length; i++) {
        const c0 = coords[i - 1];
        const c1 = coords[i];
        if (!isKnownSegment(c0.point, c1.point, isPartial)) continue;
        ctx.beginPath();
        ctx.moveTo(c0.x, padT + ch);
        ctx.lineTo(c0.x, c0.y);
        ctx.lineTo(c1.x, c0.y);
        ctx.lineTo(c1.x, padT + ch);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // ALWAYS draw a STEP chart (horizontal hold, then vertical jump/drop):
      // solid for verified continuous segments, dashed for unmeasured gaps
      for (let i = 1; i < coords.length; i++) {
        const c0 = coords[i - 1];
        const c1 = coords[i];
        const known = isKnownSegment(c0.point, c1.point, isPartial);
        ctx.save();
        if (known) {
          ctx.setLineDash([]);
          ctx.strokeStyle = '#A78BFA';
          ctx.lineWidth = 2.2;
        } else {
          ctx.setLineDash([4, 5]);
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.48)';
          ctx.lineWidth = 1.6;
        }
        ctx.beginPath();
        ctx.moveTo(c0.x, c0.y);
        ctx.lineTo(c1.x, c0.y);
        ctx.lineTo(c1.x, c1.y);
        ctx.stroke();
        ctx.restore();
      }

      // Explicitly mark every real data point; draw carried boundary as hollow ring
      const dense = !isPartial && coords.length > 24;
      const dotRadius = dense ? 2.6 : 4.5;
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const kind = c.point.kind || '';
        if (c.point.synthetic) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = '#07040F';
          ctx.fill();
          ctx.strokeStyle = '#A78BFA';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          continue;
        }
        const col = kind === 'atl'
          ? '#FBBF24'
          : (kind === 'day1' ? '#38BDF8' : (kind === 'current' ? '#34D399' : '#C4B5FD'));
        ctx.beginPath();
        ctx.arc(c.x, c.y, kind === 'current' ? 4.8 : dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = kind === 'current' ? '#FFFFFF' : '#07040F';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if ((isPartial || coords.length <= 8) && (kind === 'day1' || kind === 'atl' || kind === 'current')) {
          const tag = kind === 'day1' ? 'Day 1' : (kind === 'atl' ? 'ATL' : 'Oggi');
          ctx.font = 'bold 9px Saira, sans-serif';
          ctx.fillStyle = col;
          const nearLeft = c.x < padL + 42;
          const nearRight = c.x > (w - padR - 42);
          ctx.textAlign = nearLeft ? 'left' : (nearRight ? 'right' : 'center');
          const tx = nearLeft ? c.x + 6 : (nearRight ? c.x - 6 : c.x);
          const ty = Math.max(padT + 10, c.y - 10);
          ctx.fillText(tag, tx, ty);
        }
      }

      // Crosshair / hover readout
      if (hoverUnknown) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hoverUnknown.x, padT);
        ctx.lineTo(hoverUnknown.x, padT + ch);
        ctx.stroke();
        ctx.restore();
        if (onReadout) {
          onReadout({ ts: hoverUnknown.ts, price: null, unknown: true, timeframe, periodStartKnown: false }, timeframe);
        }
      } else if (hoverIdx >= 0 && coords[hoverIdx]) {
        const c = coords[hoverIdx];
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(c.x, padT);
        ctx.lineTo(c.x, padT + ch);
        ctx.moveTo(padL, c.y);
        ctx.lineTo(w - padR, c.y);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(c.x, c.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = c.point.synthetic ? '#07040F' : '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#A78BFA';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (onReadout) {
          onReadout({ ...c.point, timeframe, periodStartKnown: slice.periodStartKnown, realCount: slice.realCount, isPartial }, timeframe);
        }
      } else if (onReadout) {
        const lastReal = [...coords].reverse().find(c => !c.point.synthetic) || coords[coords.length - 1];
        if (lastReal) {
          onReadout({
            ...lastReal.point,
            isDefault: true,
            timeframe,
            periodStartKnown: slice.periodStartKnown,
            realCount: slice.realCount,
            isPartial
          }, timeframe);
        }
      }
    }

    function pickNearestX(clientX) {
      if (!coords.length) return;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;

      // Hovering inside the unmeasured start-of-period gap reports "Prezzo non noto"
      if (!slice.periodStartKnown && mx >= layout.padL && mx < coords[0].x - 10) {
        const ratio = Math.max(0, Math.min(1, (mx - layout.padL) / Math.max(1, layout.cw)));
        const ts = layout.minTs + ratio * (layout.maxTs - layout.minTs);
        hoverIdx = -1;
        hoverUnknown = { x: mx, ts };
        draw();
        return;
      }

      hoverUnknown = null;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < coords.length; i++) {
        const d = Math.abs(coords[i].x - mx);
        if (d < bestDist) { bestDist = d; best = i; }
      }
      if (best !== hoverIdx) {
        hoverIdx = best;
        draw();
      }
    }

    function onMove(ev) { pickNearestX(ev.clientX); }
    function onTouch(ev) {
      if (ev.touches && ev.touches[0]) pickNearestX(ev.touches[0].clientX);
    }

    function onLeave() {
      hoverIdx = -1;
      hoverUnknown = null;
      draw();
    }

    function onResize() {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(draw);
    }

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    canvas.addEventListener('touchstart', onTouch, { passive: true });
    canvas.addEventListener('touchmove', onTouch, { passive: true });
    canvas.addEventListener('touchend', onLeave, { passive: true });
    window.addEventListener('resize', onResize);
    rafId = requestAnimationFrame(draw);

    return {
      setTimeframe(tf) {
        timeframe = tf;
        hoverIdx = -1;
        hoverUnknown = null;
        draw();
      },
      destroy() {
        cancelAnimationFrame(rafId);
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        canvas.removeEventListener('touchstart', onTouch);
        canvas.removeEventListener('touchmove', onTouch);
        canvas.removeEventListener('touchend', onLeave);
        window.removeEventListener('resize', onResize);
      }
    };
  }

  return { mount, fmtPrice, slicePoints, formatReadout, isKnownSegment };
})();
