window.GH_PLATFORMS = (function () {
  const PLATFORM_BRAND = {
    "Steam":      { color: "#66C0F4", bg: "rgba(23, 37, 59, 0.78)",  border: "rgba(102, 192, 244, 0.48)", glow: "rgba(102, 192, 244, 0.36)" },
    "Xbox":       { color: "#2DD35C", bg: "rgba(12, 42, 20, 0.80)",  border: "rgba(16, 124, 16, 0.78)",  glow: "rgba(45, 211, 92, 0.36)" },
    "GOG":        { color: "#C76CFF", bg: "rgba(43, 18, 61, 0.80)",  border: "rgba(199, 108, 255, 0.52)", glow: "rgba(199, 108, 255, 0.36)" },
    "Epic":       { color: "#F8FAFC", bg: "rgba(24, 24, 28, 0.88)",  border: "rgba(226, 232, 240, 0.42)", glow: "rgba(248, 250, 252, 0.25)" },
    "Amazon":     { color: "#FF9900", bg: "rgba(46, 26, 5, 0.80)",   border: "rgba(255, 153, 0, 0.52)",  glow: "rgba(255, 153, 0, 0.36)" },
    "PS5 Remote": { color: "#3B9EFF", bg: "rgba(8, 28, 62, 0.84)",   border: "rgba(0, 112, 209, 0.72)",  glow: "rgba(0, 112, 209, 0.40)" },
    "EA":         { color: "#FF4747", bg: "rgba(48, 12, 18, 0.80)",  border: "rgba(255, 71, 71, 0.45)",  glow: "rgba(255, 71, 71, 0.30)" },
    "Ubisoft":    { color: "#4C8DFF", bg: "rgba(12, 26, 54, 0.80)",  border: "rgba(76, 141, 255, 0.45)", glow: "rgba(76, 141, 255, 0.30)" },
    "Battle.net": { color: "#00AEFF", bg: "rgba(6, 34, 54, 0.80)",   border: "rgba(0, 174, 255, 0.50)",  glow: "rgba(0, 174, 255, 0.35)" },
    "Local":      { color: "#C4B5FD", bg: "rgba(30, 22, 48, 0.75)",  border: "rgba(167, 139, 250, 0.35)", glow: "rgba(167, 139, 250, 0.25)" }
  };

  const PLATFORM_FILTER_SET = new Set(["Steam", "Xbox", "GOG", "Epic", "Amazon", "PS5 Remote", "EA", "Ubisoft", "Battle.net", "Local"]);

  function platformLogoSvg(platform, size = 16) {
    const s = size;
    switch (platform) {
      case "Steam":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-label="Steam"><path d="M12 2a10 10 0 0 0-9.95 9.04l5.36 2.22a2.84 2.84 0 0 1 1.6-.5l2.39-3.47v-.05a3.79 3.79 0 1 1 3.79 3.79h-.09l-3.42 2.44a2.85 2.85 0 0 1-5.64.68l-3.83-1.58A10 10 0 1 0 12 2zm-3.27 16.25a2.14 2.14 0 0 0 2.09-2.6l-1.52-.63a1.61 1.61 0 1 1-.57 3.23zm6.46-6.48a2.52 2.52 0 1 0 0-5.04 2.52 2.52 0 0 0 0 5.04z"/></svg>`;
      case "Xbox":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-label="Xbox"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm6.1 4.2a8.2 8.2 0 0 1 2.05 5.38c-.96-1.52-2.78-3.6-4.47-4.88.85-.28 1.69-.46 2.42-.5zM12 3.8c1.43 0 2.77.37 3.94 1.02-1.15.22-2.5.75-3.94 1.66-1.44-.91-2.79-1.44-3.94-1.66A8.17 8.17 0 0 1 12 3.8zM5.9 6.2c.73.04 1.57.22 2.42.5-1.69 1.28-3.51 3.36-4.47 4.88A8.2 8.2 0 0 1 5.9 6.2zM12 20.2a8.18 8.18 0 0 1-6.95-3.85c.6-2.25 3.45-6.12 6.95-8.17 3.5 2.05 6.35 5.92 6.95 8.17A8.18 8.18 0 0 1 12 20.2z"/></svg>`;
      case "Epic":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-label="Epic Games"><path d="M4 2h16v14.8L12 22l-8-5.2V2zm4.2 3.6v9.1h7.6v-2h-5.2v-1.7h4.4V9h-4.4V7.6h5.1v-2H8.2z"/></svg>`;
      case "GOG":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-label="GOG"><rect x="2.5" y="2.5" width="19" height="19" rx="4" stroke="currentColor" stroke-width="2"/><text x="12" y="15.2" text-anchor="middle" fill="currentColor" font-size="8.2" font-weight="900" font-family="Chakra Petch, sans-serif">GOG</text></svg>`;
      case "Amazon":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-label="Amazon Games"><path d="M4 15.5c4.5 3.3 11.5 3.3 15.6.3.4-.3.1-.9-.4-.7-4 1.8-9.8 1.9-14.6-.2-.5-.2-.9.3-.6.6zm16.4-1.3c-.4-.5-2.7-.2-3.7-.1-.3 0-.4-.2-.1-.4 1.8-1.3 4.8-.9 5.1-.5.4.4-.1 3.5-1.7 5-.3.2-.5.1-.4-.2.4-.9 1.2-3.2.8-3.8z"/><path d="M6.5 11.5 8 7l4 2.2L16 7l1.5 4.5H6.5z"/></svg>`;
      case "PS5 Remote":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-label="PS5 Remote"><polygon points="6.5,4.2 9.4,9.2 3.6,9.2" stroke="#40E2A0"/><circle cx="17.5" cy="6.8" r="2.6" stroke="#FF6B6B"/><path d="M4.2 14.8l4.8 4.8M9 14.8l-4.8 4.8" stroke="#6AA9FF"/><rect x="14.9" y="14.6" width="5.2" height="5.2" stroke="#F48FB1"/></svg>`;
      case "EA":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-label="EA"><text x="12" y="16" text-anchor="middle" fill="currentColor" font-size="11" font-weight="900" font-family="Chakra Petch, sans-serif">EA</text></svg>`;
      case "Ubisoft":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" aria-label="Ubisoft"><circle cx="12" cy="12" r="8.2"/><path d="M12 6.8a5.2 5.2 0 1 1-4.6 7.6"/><circle cx="12" cy="12" r="2"/></svg>`;
      case "Battle.net":
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-label="Battle.net"><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-25 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>`;
      default:
        return `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-label="Eseguibile locale"><rect x="3" y="5" width="18" height="14"/><path d="M7 10l2.5 2L7 14M12 14h4"/></svg>`;
    }
  }

  function platformBadge(platform, extraClass = "w-7 h-7", size = 15) {
    const b = PLATFORM_BRAND[platform] || PLATFORM_BRAND.Local;
    return `<span title="${platform}" aria-label="${platform}" style="color:${b.color}; background:${b.bg}; border-color:${b.border};" class="gh-cut-sm inline-flex items-center justify-center border backdrop-blur-md ${extraClass}">${platformLogoSvg(platform, size)}</span>`;
  }

  function platformFilterBtn(action, filter, active) {
    const b = PLATFORM_BRAND[filter] || PLATFORM_BRAND.Local;
    const style = active
      ? `color:${b.color}; background:${b.bg}; border-color:${b.color}; box-shadow:0 0 16px -4px ${b.glow};`
      : `color:${b.color}; background:rgba(12, 9, 20, 0.72); border-color:${b.border};`;
    return `<button data-action="${action}" data-filter="${filter}" title="${filter}" aria-label="${filter}" style="${style}" class="gh-cut-sm w-10 h-8 inline-flex items-center justify-center border shrink-0 cursor-pointer transition-transform hover:scale-105">${platformLogoSvg(filter, 16)}</button>`;
  }

  function fallbackCoverSvg(title, platform, wide) {
    const b = PLATFORM_BRAND[platform] || PLATFORM_BRAND.Local;
    const vb = wide ? "0 0 900 300" : "0 0 320 480";
    const w = wide ? 900 : 320;
    const h = wide ? 300 : 480;
    const safeTitle = String(title || '').replace(/[<>&"]/g, '').slice(0, 20).toUpperCase();
    return `
      <svg viewBox="${vb}" preserveAspectRatio="xMidYMid slice" class="gh-cover-img w-full h-full block">
        <defs>
          <linearGradient id="fb_${w}_${platform.replace(/\W/g, '')}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#05060D" />
            <stop offset="55%" stop-color="#140D2A" />
            <stop offset="100%" stop-color="#080511" />
          </linearGradient>
        </defs>
        <rect width="${w}" height="${h}" fill="url(#fb_${w}_${platform.replace(/\W/g, '')})" />
        <circle cx="${w * 0.5}" cy="${h * 0.44}" r="${Math.min(w, h) * 0.34}" fill="none" stroke="${b.color}" stroke-width="2" opacity="0.28" />
        <circle cx="${w * 0.5}" cy="${h * 0.44}" r="${Math.min(w, h) * 0.22}" fill="none" stroke="#A78BFA" stroke-width="1.5" opacity="0.4" />
        <text x="${w * 0.5}" y="${h * 0.47}" text-anchor="middle" fill="#EAE6F8" font-size="${wide ? 32 : 20}" font-weight="900" font-family="Chakra Petch, sans-serif" letter-spacing="2">${platform === 'PS5 Remote' ? 'PS5' : safeTitle}</text>
        <text x="${w * 0.5}" y="${h * 0.57}" text-anchor="middle" fill="${b.color}" font-size="12" font-family="Saira, sans-serif" letter-spacing="3">${platform === 'PS5 Remote' ? 'REMOTE STREAM' : platform.toUpperCase()}</text>
      </svg>
    `;
  }

  return {
    PLATFORM_BRAND,
    PLATFORM_FILTER_SET,
    platformLogoSvg,
    platformBadge,
    platformFilterBtn,
    fallbackCoverSvg
  };
})();
