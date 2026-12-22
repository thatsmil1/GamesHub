window.GH_UI_SOUNDS = (function () {
  let ctx = null;
  let enabled = true;

  function ensureCtx() {
    if (!enabled) return null;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  function tone(freqStart, freqEnd, durationMs, gainPeak, type = 'triangle') {
    const c = ensureCtx();
    if (!c) return;
    try {
      const now = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationMs / 1000);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + durationMs / 1000 + 0.015);
    } catch {}
  }

  return {
    setEnabled(val) { enabled = Boolean(val); },
    isEnabled() { return enabled; },
    tick() { tone(520, 420, 28, 0.025, 'sine'); },
    confirm() { tone(440, 740, 70, 0.045, 'triangle'); },
    back() { tone(360, 220, 65, 0.035, 'sine'); },
    tab() { tone(380, 560, 45, 0.03, 'triangle'); }
  };
})();
