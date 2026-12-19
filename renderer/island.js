const island = document.getElementById("island-root");
const compactBar = document.getElementById("compact-bar");
const expandedPanel = document.getElementById("expanded-panel");
const pillEye = document.getElementById("pill-eye");
const eyePupil = document.getElementById("eye-pupil");
const pillMediaLogo = document.getElementById("pill-media-logo");
const miniEq = document.getElementById("mini-eq");
const compactStatus = document.getElementById("compact-status");
const compactTicker = document.getElementById("compact-ticker");
const compactClock = document.getElementById("compact-clock");
const compactBat = document.getElementById("compact-bat");
const batFill = document.getElementById("bat-fill");
const batPct = document.getElementById("bat-pct");
const compactTimerBadge = document.getElementById("compact-timer-badge");
const compactDlBadge = document.getElementById("compact-dl-badge");
const pillRunningApps = document.getElementById("pill-running-apps");
const multiActivityBar = document.getElementById("multi-activity-bar");

const alertBanner = document.getElementById("alert-banner");
const alertIcon = document.getElementById("alert-icon");
const alertTitle = document.getElementById("alert-title");
const alertDesc = document.getElementById("alert-desc");
const alertActions = document.getElementById("alert-actions");

const btnPin = document.getElementById("btn-pin");
const btnCollapse = document.getElementById("btn-collapse");

let isExpanded = false;
let isPinned = false;
let currentSettings = {};
let themesMap = {};
let systemDark = true;
let alertAutoHideTimer = null;
let topCovered = false;
let edgeHot = false;
let alertVisible = false;
let manualHidden = false;
let hideCooldownUntil = 0;
let edgeLeaveTimer = null;
let teaseTickerText = "";
let teaseTimer = null;

let prevCharging = null;
let lowBatWarned = false;
let fullBatWarned = false;
let prevWifiConnected = null;
let netHistory = [];
let clipItems = [];
let shelfItems = [];
let notificationsList = [];
let installedApps = [];
let runningApps = [];
let usageData = null;
let usagePeriod = "today";
let customIcons = {};
let activeDownloads = [];
let mediaPlaying = false;
let mediaTitle = "";
let focusRemaining = 25 * 60;
let focusDuration = 25 * 60;
let focusRunning = false;
let extraTimers = [];

// Dynamic window size sync
let resizeLockTimer = null;
function syncWindowBounds() {
  const rect = island.getBoundingClientRect();
  const w = Math.max(146, Math.ceil(rect.width));
  const h = Math.max(32, Math.ceil(rect.height));
  window.islandAPI.resizeIsland(w, h);
}

const ro = new ResizeObserver(() => {
  if (isExpanded || island.classList.contains("closing")) return;
  clearTimeout(resizeLockTimer);
  resizeLockTimer = setTimeout(syncWindowBounds, 32);
});
ro.observe(island);

// Exact pill hit-testing + smart auto-hide
let mouseInsidePill = false;
function updateAutoHideVisibility() {
  const shouldShow =
    (!topCovered && !manualHidden) ||
    edgeHot ||
    isExpanded ||
    isPinned ||
    alertVisible ||
    mouseInsidePill;
  island.classList.toggle("auto-hidden", !shouldShow);
  if (!shouldShow) {
    window.islandAPI.setIgnoreMouse(true);
  }
}

window.addEventListener("mousemove", (e) => {
  if (island.classList.contains("auto-hidden")) {
    window.islandAPI.setIgnoreMouse(true);
    return;
  }
  const r = island.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (inside !== mouseInsidePill) {
    mouseInsidePill = inside;
    window.islandAPI.setIgnoreMouse(!inside);
    if (!inside && (topCovered || manualHidden)) {
      clearTimeout(edgeLeaveTimer);
      edgeLeaveTimer = setTimeout(updateAutoHideVisibility, 320);
    }
  }
});

document.addEventListener("mouseleave", () => {
  mouseInsidePill = false;
  if (!isPinned) window.islandAPI.setIgnoreMouse(true);
  if (topCovered || manualHidden) {
    clearTimeout(edgeLeaveTimer);
    edgeLeaveTimer = setTimeout(updateAutoHideVisibility, 320);
  }
});

document.addEventListener("pointerdown", (e) => {
  const el = e.target;
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
    window.islandAPI.setFocusable(true);
    setTimeout(() => {
      if (document.activeElement !== el) el.focus();
    }, 30);
  }
}, true);

document.addEventListener("focusin", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") {
    window.islandAPI.setFocusable(true);
  }
});
document.addEventListener("focusout", () => {
  if (isExpanded) return;
  setTimeout(() => {
    const tag = document.activeElement?.tagName;
    if (!isExpanded && tag !== "INPUT" && tag !== "TEXTAREA") {
      window.islandAPI.setFocusable(false);
    }
  }, 80);
});

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// Apply Theme (Auto Black+Cherry / White+Cherry with Windows Dark/Light mode) + Crazy Lighting
function applySettings(cfg, isSysDark = systemDark) {
  currentSettings = cfg || {};
  systemDark = !!isSysDark;

  let themeKey = cfg.theme || "system-auto";
  if (themeKey === "system-auto") {
    themeKey = systemDark ? "black-cherry" : "white-cherry";
  }

  const theme = themesMap[themeKey] || themesMap["black-cherry"] || {};
  const useCustom = cfg.theme === "custom";
  const root = document.documentElement.style;

  const customBg = cfg.bgColor || "#050507";
  const customLight = cfg.lightColor || cfg.accentColor || "#ff1e4d";
  const customCard = cfg.cardColor || "";
  const customText = cfg.textColor || "";
  const bgRgb = useCustom ? hexToRgb(customBg) : null;
  const lightRgb = useCustom ? hexToRgb(customLight) : null;
  const cardRgb = useCustom ? hexToRgb(customCard) : null;
  const textRgb = useCustom ? hexToRgb(customText) : null;
  const isCustomLight = bgRgb ? (0.299 * bgRgb.r + 0.587 * bgRgb.g + 0.114 * bgRgb.b) / 255 > 0.58 : false;

  root.setProperty("--bg", useCustom ? customBg : (theme.bg || "#050507"));
  root.setProperty("--accent", useCustom ? customLight : (theme.accent || "#ff1e4d"));
  root.setProperty("--light-color", useCustom ? customLight : (theme.accent || "#ff1e4d"));
  root.setProperty(
    "--text",
    useCustom ? (customText || (isCustomLight ? "#0f172a" : "#ffffff")) : (theme.text || "#ffffff")
  );
  root.setProperty(
    "--muted",
    useCustom
      ? (textRgb ? `rgba(${textRgb.r},${textRgb.g},${textRgb.b},0.68)` : (isCustomLight ? "#475569" : "#b8a8ae"))
      : (theme.muted || "#b8a8ae")
  );
  root.setProperty(
    "--border",
    useCustom && lightRgb
      ? `rgba(${lightRgb.r},${lightRgb.g},${lightRgb.b},0.46)`
      : (theme.border || "rgba(255,30,77,0.34)")
  );
  root.setProperty(
    "--card-bg",
    useCustom
      ? (cardRgb ? `rgba(${cardRgb.r},${cardRgb.g},${cardRgb.b},0.82)` : (isCustomLight ? "rgba(15,23,42,0.06)" : "rgba(255,255,255,0.055)"))
      : (theme.cardBg || "rgba(255,255,255,0.055)")
  );
  root.setProperty("--opacity", String(useCustom ? (cfg.transparency ?? 0.97) : (theme.opacity ?? 0.97)));
  root.setProperty("--shadow-alpha", String(cfg.shadowIntensity ?? 0.65));
  root.setProperty("--radius", `${cfg.cornerRadius ?? 26}px`);
  root.setProperty("--font-size", `${cfg.fontSize ?? 12}px`);
  const dur = 0.42 / Math.max(0.4, Math.min(2.0, cfg.animationSpeed ?? 1.0));
  root.setProperty("--anim-dur", `${dur.toFixed(2)}s`);

  island.dataset.lighting = cfg.lightingMode || "cherry-pulse";
  window.soundFX?.setEnabled(cfg.soundEffects !== false);

  renderIslandColors(cfg);
  renderAppsDock();
  syncWindowBounds();
}

const ISLAND_COLOR_PRESETS = [
  { name: "Cherry Red", accent: "#ff1e4d", bg: "#050507", card: "#141418", text: "#ffffff" },
  { name: "Sky Cyan", accent: "#38bdf8", bg: "#060b14", card: "#0f1a2c", text: "#f0f9ff" },
  { name: "Neon Purple", accent: "#a855f7", bg: "#0b0714", card: "#181029", text: "#faf5ff" },
  { name: "Emerald", accent: "#34d399", bg: "#05110c", card: "#0d241b", text: "#ecfdf5" },
  { name: "Sunset", accent: "#f97316", bg: "#140905", card: "#24120b", text: "#fff7ed" },
  { name: "Solar Gold", accent: "#eab308", bg: "#120f05", card: "#211c0a", text: "#fefce8" },
  { name: "Hot Pink", accent: "#ec4899", bg: "#14060e", card: "#260d1b", text: "#fdf2f8" },
  { name: "Frost White", accent: "#ff1e4d", bg: "#f8fafc", card: "#e2e8f0", text: "#0f172a" },
];

function renderIslandColors(cfg = currentSettings) {
  const wrap = document.getElementById("island-color-presets");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const p of ISLAND_COLOR_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = p.name;
    b.className =
      "color-swatch-btn" +
      (cfg.theme === "custom" && (cfg.lightColor || cfg.accentColor) === p.accent && cfg.bgColor === p.bg ? " active" : "");
    b.style.background = `linear-gradient(135deg, ${p.bg} 45%, ${p.accent} 45%)`;
    b.onclick = () =>
      window.islandAPI.saveSettings({
        theme: "custom",
        bgColor: p.bg,
        accentColor: p.accent,
        lightColor: p.accent,
        cardColor: p.card,
        textColor: p.text,
      });
    wrap.appendChild(b);
  }
  const lightIn = document.getElementById("island-light-picker");
  const bgIn = document.getElementById("island-bg-picker");
  const cardIn = document.getElementById("island-card-picker");
  const textIn = document.getElementById("island-text-picker");
  if (lightIn) lightIn.value = cfg.lightColor || cfg.accentColor || "#ff1e4d";
  if (bgIn) bgIn.value = cfg.bgColor || "#050507";
  if (cardIn) cardIn.value = cfg.cardColor || "#141418";
  if (textIn) textIn.value = cfg.textColor || "#ffffff";
  document.querySelectorAll(".island-theme-btn").forEach((btn) => {
    btn.classList.toggle("active", (cfg.theme || "system-auto") === btn.dataset.theme);
  });
}

document.querySelectorAll(".island-theme-btn").forEach((btn) => {
  btn.addEventListener("click", () => window.islandAPI.saveSettings({ theme: btn.dataset.theme }));
});
document.getElementById("island-light-picker")?.addEventListener("input", (e) => {
  window.islandAPI.saveSettings({ theme: "custom", lightColor: e.target.value, accentColor: e.target.value });
});
document.getElementById("island-bg-picker")?.addEventListener("input", (e) => {
  window.islandAPI.saveSettings({ theme: "custom", bgColor: e.target.value });
});
document.getElementById("island-card-picker")?.addEventListener("input", (e) => {
  window.islandAPI.saveSettings({ theme: "custom", cardColor: e.target.value });
});
document.getElementById("island-text-picker")?.addEventListener("input", (e) => {
  window.islandAPI.saveSettings({ theme: "custom", textColor: e.target.value });
});
let colorPickerOpen = false;
let isPickingScreenColor = false;
let colorPickerTimer = null;

function markColorPickerOpen() {
  colorPickerOpen = true;
  clearTimeout(colorPickerTimer);
  colorPickerTimer = setTimeout(() => { colorPickerOpen = false; }, 12000);
}
document.querySelectorAll('input[type="color"]').forEach((inp) => {
  inp.addEventListener("pointerdown", markColorPickerOpen);
  inp.addEventListener("focus", markColorPickerOpen);
  inp.addEventListener("change", () => {
    clearTimeout(colorPickerTimer);
    colorPickerTimer = setTimeout(() => { colorPickerOpen = false; }, 350);
  });
});

function runIslandDropper(field, btnId) {
  isPickingScreenColor = true;
  document.getElementById("dropper-hint")?.classList.remove("hidden");
  document.querySelectorAll(".drop-svg-btn").forEach((b) => b.classList.remove("picking"));
  if (btnId) document.getElementById(btnId)?.classList.add("picking");
  window.islandAPI.sendBridge({ action: "pick_screen_color", field });
}
document.getElementById("island-drop-light")?.addEventListener("click", () => runIslandDropper("lightColor", "island-drop-light"));
document.getElementById("island-drop-bg")?.addEventListener("click", () => runIslandDropper("bgColor", "island-drop-bg"));
document.getElementById("island-drop-card")?.addEventListener("click", () => runIslandDropper("cardColor", "island-drop-card"));
document.getElementById("island-drop-text")?.addEventListener("click", () => runIslandDropper("textColor", "island-drop-text"));

let closeAnimTimer = null;
function setExpanded(expand) {
  isExpanded = expand;
  clearTimeout(closeAnimTimer);
  if (expand) {
    window.islandAPI.resizeIsland(544, 464);
    island.classList.remove("compact", "closing", "alert-open", "auto-hidden");
    island.classList.add("expanded");
    expandedPanel.classList.remove("hidden");
    window.islandAPI.setIgnoreMouse(false);
    window.islandAPI.setFocusable(true);
    window.soundFX?.playExpand();
    updateAutoHideVisibility();
  } else {
    isPinned = false;
    btnPin.classList.remove("active");
    island.classList.add("closing");
    island.classList.remove("expanded");
    island.classList.add("compact");
    window.islandAPI.setFocusable(false);
    closeAnimTimer = setTimeout(() => {
      if (!isExpanded) {
        expandedPanel.classList.add("hidden");
        island.classList.remove("closing");
        if (!mouseInsidePill) window.islandAPI.setIgnoreMouse(true);
        syncWindowBounds();
        updateAutoHideVisibility();
      }
    }, 95);
  }
}

// Drag pill to move anywhere, click to expand/collapse
let dragState = null;
compactBar.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  dragState = { x: e.screenX, y: e.screenY, moved: false };
});
window.addEventListener("mousemove", (e) => {
  if (!dragState) return;
  const dx = e.screenX - dragState.x;
  const dy = e.screenY - dragState.y;
  if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragState.moved = true;
  if (dragState.moved) {
    window.islandAPI.moveIslandBy(dx, dy);
    dragState.x = e.screenX;
    dragState.y = e.screenY;
  }
});
window.addEventListener("mouseup", () => {
  if (dragState && dragState.moved) {
    window.islandAPI.saveIslandPos();
    setTimeout(() => { dragState = null; }, 40);
  } else {
    dragState = null;
  }
});

compactBar.addEventListener("click", () => {
  if (dragState && dragState.moved) return;
  setExpanded(!isExpanded);
});
compactBar.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  window.islandAPI.hideIsland();
});

document.getElementById("btn-hide-pill").addEventListener("click", () => window.islandAPI.hideIsland());
btnCollapse.addEventListener("click", (e) => { e.stopPropagation(); setExpanded(false); });
btnPin.addEventListener("click", () => { isPinned = !isPinned; btnPin.classList.toggle("active", isPinned); });
document.getElementById("btn-open-settings").addEventListener("click", () => window.islandAPI.openSettings());

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isExpanded) setExpanded(false);
});

// Tabs
function switchTab(name) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `tab-${name}`));
  syncWindowBounds();
}
document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

document.querySelectorAll(".more-sub").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".more-sub").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".sub-pane").forEach((p) => p.classList.toggle("active", p.id === `sub-${btn.dataset.sub}`));
  });
});

// Clock
function updateClock() {
  const now = new Date();
  compactClock.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const d = document.getElementById("full-date-clock");
  if (d) d.textContent = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
updateClock();
setInterval(updateClock, 5000);

// Interactive Expressive Eye Companion
const EYE_MOODS = ["happy", "laugh", "angry", "cry", "cheeky"];
const TEASE_LINES = {
  happy: ["Looking good!", "Hey there!", "Vibe check: 10/10"],
  laugh: ["Hehe, funny!", "Catch me if you can!", "Haha nice one!"],
  angry: ["Hey! Stop poking!", "I am watching you!", "Grumpy mode ON"],
  cry: ["Why ignore me?", "Miss me already?", "Give me a click..."],
  cheeky: ["Doing secret stuff?", "I see everything!", "Psst... take a break!"],
};

let eyeMoodTimer = null;
function setEyeMood(mood, durationMs = 3200, withTease = false) {
  pillEye.classList.remove("mood-normal", "mood-happy", "mood-laugh", "mood-angry", "mood-cry", "mood-cheeky");
  pillEye.classList.add(`mood-${mood}`);
  clearTimeout(eyeMoodTimer);
  if (withTease) {
    const lines = TEASE_LINES[mood] || [];
    if (lines.length) {
      teaseTickerText = lines[Math.floor(Math.random() * lines.length)];
      refreshCompactActivity();
      clearTimeout(teaseTimer);
      teaseTimer = setTimeout(() => {
        teaseTickerText = "";
        refreshCompactActivity();
      }, durationMs);
    }
  }
  if (mood !== "normal") {
    eyeMoodTimer = setTimeout(() => {
      pillEye.classList.remove("mood-happy", "mood-laugh", "mood-angry", "mood-cry", "mood-cheeky");
      pillEye.classList.add("mood-normal");
    }, durationMs);
  }
}

// Natural periodic blink + random playful teasing
setInterval(() => {
  if (!pillEye.classList.contains("mood-normal")) return;
  pillEye.classList.add("blinking");
  setTimeout(() => pillEye.classList.remove("blinking"), 140);
}, 3800);

setInterval(() => {
  if (isExpanded || manualHidden || topCovered || mediaPlaying) return;
  const mood = EYE_MOODS[Math.floor(Math.random() * EYE_MOODS.length)];
  setEyeMood(mood, 3400, true);
}, 26000);

pillEye.addEventListener("click", (e) => {
  e.stopPropagation();
  const mood = EYE_MOODS[Math.floor(Math.random() * EYE_MOODS.length)];
  setEyeMood(mood, 2800, true);
});

window.islandAPI.onCursorPos(({ dx, dy }) => {
  const ox = Math.max(-2.6, Math.min(2.6, (dx || 0) * 2.6));
  const oy = Math.max(-3.0, Math.min(3.0, (dy || 0) * 3.0));
  pillEye.style.setProperty("--eye-x", `${ox.toFixed(1)}px`);
  pillEye.style.setProperty("--eye-y", `${oy.toFixed(1)}px`);
});

window.islandAPI.onOutsideClick(() => {
  if (isPickingScreenColor) return;
  if (colorPickerOpen) {
    colorPickerOpen = false;
    clearTimeout(colorPickerTimer);
    return;
  }
  if (isExpanded && !isPinned) {
    setExpanded(false);
  }
});

// Compact Activity
function refreshCompactActivity() {
  const activities = [];
  if (mediaPlaying && mediaTitle) activities.push({ id: "media", label: mediaTitle.slice(0, 16) });
  if (focusRunning) activities.push({ id: "timer", label: `Timer ${compactTimerBadge.textContent}` });
  if (activeDownloads.length) activities.push({ id: "more", label: `DL ${activeDownloads[0].name.slice(0, 14)}` });

  if (activities.length > 1) {
    multiActivityBar.classList.remove("hidden");
    multiActivityBar.innerHTML = "";
    for (const act of activities) {
      const b = document.createElement("button");
      b.className = "multi-pill";
      b.textContent = act.label;
      b.onclick = () => switchTab(act.id);
      multiActivityBar.appendChild(b);
    }
  } else {
    multiActivityBar.classList.add("hidden");
  }

  island.classList.toggle("has-activity", activities.length === 1 || !!teaseTickerText);
  island.classList.toggle("has-multi", activities.length > 1);
  island.classList.toggle("has-running-apps", runningApps.length > 0);
  island.classList.toggle("music-reactive", mediaPlaying);
  pillMediaLogo.classList.toggle("hidden", !mediaPlaying);
  miniEq.classList.toggle("hidden", !mediaPlaying);
  compactDlBadge.classList.toggle("hidden", activeDownloads.length === 0);

  if (teaseTickerText && !mediaPlaying) {
    compactStatus.textContent = "";
    compactTicker.classList.remove("hidden");
    compactTicker.textContent = teaseTickerText;
  } else if (mediaPlaying && mediaTitle) {
    compactStatus.textContent = "";
    compactTicker.classList.remove("hidden");
    compactTicker.textContent = mediaTitle;
  } else {
    compactStatus.textContent = "";
    compactTicker.textContent = "";
  }
  syncWindowBounds();
}

function renderRunningAppsPill() {
  pillRunningApps.innerHTML = "";
  const shown = runningApps.slice(0, 6);
  for (const a of shown) {
    if (a.icon) {
      const img = document.createElement("img");
      img.className = "pill-app-ico";
      img.src = `data:image/png;base64,${a.icon}`;
      img.title = a.name;
      pillRunningApps.appendChild(img);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "pill-app-ico";
      wrap.title = a.name;
      wrap.innerHTML = getAppLogoFallback(a.name || a.id);
      if (wrap.firstElementChild) {
        wrap.firstElementChild.setAttribute("width", "13");
        wrap.firstElementChild.setAttribute("height", "13");
        pillRunningApps.appendChild(wrap);
      }
    }
  }
  pillRunningApps.classList.toggle("hidden", shown.length === 0);
  refreshCompactActivity();
}

function fmtDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function renderUsage() {
  if (!usageData) return;
  const isWeek = usagePeriod === "week";
  const totalSec = isWeek ? (usageData.week_total || 0) : (usageData.today_total || 0);
  document.getElementById("usage-total").textContent = `Total: ${fmtDuration(totalSec)}`;

  // Draw Graph
  const canvas = document.getElementById("usage-canvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ff1e4d";
    const muted = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#9aa6bd";
    const vals = isWeek
      ? (usageData.week_daily || []).map((d) => d.sec)
      : (usageData.today_hours || []);
    const labels = isWeek
      ? (usageData.week_daily || []).map((d) => d.label)
      : Array.from({ length: 24 }, (_, i) => (i % 6 === 0 ? `${i}h` : ""));
    const maxV = Math.max(60, ...vals);

    const n = vals.length || 1;
    const gap = isWeek ? 14 : 4;
    const barW = Math.max(4, (W - gap * (n + 1)) / n);
    const chartH = H - 16;

    vals.forEach((v, i) => {
      const x = gap + i * (barW + gap);
      const bh = Math.max(2, (v / maxV) * (chartH - 4));
      const y = chartH - bh;
      ctx.fillStyle = v > 0 ? accent : "rgba(255,255,255,0.12)";
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bh, 3);
      ctx.fill();

      if (labels[i]) {
        ctx.fillStyle = muted;
        ctx.font = "9px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(labels[i], x + barW / 2, H - 2);
      }
    });
  }

  // App list
  const list = document.getElementById("usage-list");
  list.innerHTML = "";
  const apps = isWeek ? (usageData.week_apps || []) : (usageData.today_apps || []);
  if (!apps.length) {
    list.innerHTML = '<div class="empty-hint">No app usage recorded yet.</div>';
    return;
  }
  const topSec = Math.max(1, apps[0].sec || 1);
  for (const a of apps) {
    const row = document.createElement("div");
    row.className = "usage-row";
    if (a.icon) {
      const img = document.createElement("img");
      img.src = `data:image/png;base64,${a.icon}`;
      row.appendChild(img);
    }
    const mid = document.createElement("div");
    mid.className = "usage-row-mid";
    const pct = Math.min(100, Math.round(((a.sec || 0) / topSec) * 100));
    const topRow = document.createElement("div");
    topRow.className = "usage-row-top";
    const nameSpan = document.createElement("span");
    nameSpan.textContent = a.name || "";
    const durStrong = document.createElement("strong");
    durStrong.textContent = fmtDuration(a.sec);
    topRow.append(nameSpan, durStrong);
    const barTrack = document.createElement("div");
    barTrack.className = "usage-bar-track";
    const barFill = document.createElement("div");
    barFill.className = "usage-bar-fill";
    barFill.style.width = `${pct}%`;
    barTrack.appendChild(barFill);
    mid.append(topRow, barTrack);
    row.appendChild(mid);
    list.appendChild(row);
  }
}

document.querySelectorAll(".usage-period").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".usage-period").forEach((x) => x.classList.toggle("active", x === b));
    usagePeriod = b.dataset.period;
    renderUsage();
  });
});

const BELL_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;

function isDarkAppearance() {
  const k = currentSettings.theme || "system-auto";
  if (k === "system-auto") return systemDark;
  if (k === "white-cherry") return false;
  return true;
}

// Transient Alert Banner
function showTransientAlert({ icon, iconHtml, title, desc, actions = [], autoHideMs = 4500, isNotification = false }) {
  clearTimeout(alertAutoHideTimer);
  alertVisible = true;
  if (iconHtml) {
    alertIcon.innerHTML = iconHtml;
    alertIcon.classList.remove("hidden");
  } else if (icon) {
    alertIcon.textContent = icon;
    alertIcon.classList.remove("hidden");
  } else {
    alertIcon.innerHTML = "";
    alertIcon.classList.add("hidden");
  }
  alertTitle.textContent = title || "";
  alertDesc.textContent = desc || "";
  alertActions.innerHTML = "";
  for (const act of actions) {
    const b = document.createElement("button");
    b.className = act.cls || "chip-btn";
    b.textContent = act.label;
    b.onclick = act.onClick;
    alertActions.appendChild(b);
  }
  alertBanner.classList.remove("notif-dark-contrast", "notif-light-contrast");
  if (isNotification) {
    alertBanner.classList.add(isDarkAppearance() ? "notif-dark-contrast" : "notif-light-contrast");
  }
  alertBanner.classList.remove("hidden");
  if (!isExpanded) island.classList.add("alert-open");
  updateAutoHideVisibility();
  syncWindowBounds();
  if (autoHideMs > 0) {
    alertAutoHideTimer = setTimeout(() => hideAlertBanner(), autoHideMs);
  }
}

function hideAlertBanner() {
  clearTimeout(alertAutoHideTimer);
  alertVisible = false;
  alertBanner.classList.add("hidden");
  alertBanner.classList.remove("notif-dark-contrast", "notif-light-contrast");
  island.classList.remove("alert-open");
  syncWindowBounds();
  updateAutoHideVisibility();
}

// App Logos & Video Source Logos
const FALLBACK_LOGOS = {
  brave: `<svg viewBox="0 0 24 24"><path fill="#fb542b" d="M12 2l7 3 2 6-3 8-6 3-6-3-3-8 2-6z"/><path fill="#fff" d="M12 6l3 4-3 7-3-7z"/></svg>`,
  chrome: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#fbbc05"/><path fill="#ea4335" d="M12 3a9 9 0 0 1 7.8 4.5H12z"/><circle cx="12" cy="12" r="4" fill="#4285f4" stroke="#fff" stroke-width="1.5"/></svg>`,
  edge: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#0078d4"/><path fill="#38bdf8" d="M5 13a7 7 0 0 1 13-3c-3 0-5 2-5 5 0 2 2 4 4 4A8 8 0 0 1 5 13z"/></svg>`,
  vscode: `<svg viewBox="0 0 24 24"><path fill="#007acc" d="M17 2l5 2.5v15L17 22l-9-8-4 3-2-1.5 5-3.5-5-3.5 2-1.5 4 3z"/></svg>`,
  "vs code": `<svg viewBox="0 0 24 24"><path fill="#007acc" d="M17 2l5 2.5v15L17 22l-9-8-4 3-2-1.5 5-3.5-5-3.5 2-1.5 4 3z"/></svg>`,
  terminal: `<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="3" fill="#2b2f3a"/><path stroke="#ff1e4d" stroke-width="2" fill="none" d="M6 9l4 3-4 3M12 15h5"/></svg>`,
  explorer: `<svg viewBox="0 0 24 24"><path fill="#fbbf24" d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
  telegram: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#229ED9"/><path fill="#fff" d="M16.9 7.6L6.4 11.7c-.7.3-.7.7-.1.9l2.7.8 6.2-3.9c.3-.2.6-.1.3.1l-5 4.5-.2 2.8c.3 0 .4-.1.6-.3l1.4-1.3 2.8 2.1c.5.3.9.1 1-.5l1.8-8.6c.2-.8-.3-1.1-1-.7z"/></svg>`,
  whatsapp: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#25D366"/><path fill="#fff" d="M16.5 14.3c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8.9-.1.1-.3.2-.5.1-.3-.1-1.1-.4-2-1.2-.7-.7-1.2-1.5-1.4-1.7-.1-.3 0-.4.1-.5l.4-.4c.1-.1.2-.3.2-.4.1-.1 0-.3 0-.4-.1-.1-.6-1.4-.8-1.9-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9.6.3 1.1.4 1.5.5.6.2 1.2.2 1.6.1.5-.1 1.4-.6 1.6-1.1.2-.5.2-1 .1-1.1-.1-.1-.2-.1-.4-.2z"/></svg>`,
  discord: `<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="5" fill="#5865F2"/><circle cx="9" cy="12" r="1.8" fill="#fff"/><circle cx="15" cy="12" r="1.8" fill="#fff"/></svg>`,
  youtube: `<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4" fill="#ff0033"/><polygon points="10,9 16,12 10,15" fill="#ffffff"/></svg>`,
  spotify: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#1DB954"/><path stroke="#000" stroke-width="2" fill="none" d="M7 9.5c3.5-1 7-.7 10 .8M8 12.8c2.8-.7 5.8-.5 8 .6"/></svg>`,
  vlc: `<svg viewBox="0 0 24 24"><path fill="#ff6d00" d="M12 2l5 16H7z"/><rect x="5" y="18" width="14" height="3" rx="1" fill="#e65100"/></svg>`,
  player: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#ff1e4d"/><polygon points="10,8 17,12 10,16" fill="#fff"/></svg>`,
};

function getRealAppLogoHtml(appName, b64Icon) {
  if (typeof b64Icon === "string" && /^[A-Za-z0-9+/=]+$/.test(b64Icon)) {
    return `<img src="data:image/png;base64,${b64Icon}" alt="" />`;
  }
  const q = String(appName || "").trim().toLowerCase();
  if (!q) return "";
  for (const a of runningApps) {
    if (a.icon && a.name && (a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase()))) {
      return `<img src="data:image/png;base64,${a.icon}" alt="" />`;
    }
  }
  for (const a of installedApps) {
    const ic = a.icon || customIcons[a.target];
    if (ic && a.name && (a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase()))) {
      return `<img src="data:image/png;base64,${ic}" alt="" />`;
    }
  }
  for (const key of Object.keys(FALLBACK_LOGOS)) {
    if (q.includes(key)) return FALLBACK_LOGOS[key];
  }
  return "";
}

function getAppLogoFallback(nameOrId) {
  const raw = String(nameOrId || "").trim();
  const k = raw.toLowerCase();
  for (const key of Object.keys(FALLBACK_LOGOS)) {
    if (k.includes(key)) return FALLBACK_LOGOS[key];
  }
  const letters = (raw.replace(/[^a-zA-Z0-9 ]/g, "").trim().slice(0, 2) || "AP").toUpperCase();
  let hash = 0;
  for (let i = 0; i < k.length; i++) hash = (hash * 31 + k.charCodeAt(i)) | 0;
  const hue = Math.abs(hash) % 360;
  return `<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="hsl(${hue},68%,46%)"/><text x="12" y="15.5" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="9.5" font-weight="700" fill="#ffffff">${letters}</text></svg>`;
}

function getMediaLogoSvg(appId, title) {
  const a = String(appId || "").toLowerCase();
  const t = String(title || "").toLowerCase();
  if (a.includes("spotify")) return FALLBACK_LOGOS.spotify;
  if (a.includes("vlc")) return FALLBACK_LOGOS.vlc;
  if (t.includes("youtube") || a.includes("youtube")) return FALLBACK_LOGOS.youtube;
  if (a.includes("brave") || a.includes("chrome") || a.includes("edge") || a.includes("firefox")) {
    // Browser playing video/audio -> show YouTube/Video play logo
    return FALLBACK_LOGOS.youtube;
  }
  if (a.includes("zune") || a.includes("media")) return FALLBACK_LOGOS.player;
  return FALLBACK_LOGOS.player;
}

const KEEP_DEFAULT_APP_IDS = new Set(["brave", "chrome", "vscode", "terminal", "explorer"]);

let startAppsCatalog = [];
const requestedDockIcons = new Set();

function renderAppsDock() {
  const grid = document.getElementById("apps-grid");
  if (!grid) return;
  const pinned = currentSettings.pinnedApps || [];
  const hiddenDefaults = new Set(currentSettings.hiddenDefaultApps || []);
  const filtered = installedApps.filter((a) => KEEP_DEFAULT_APP_IDS.has(a.id) && !hiddenDefaults.has(a.id));
  const missingDock = [];
  for (const p of pinned) {
    if (p.target && !customIcons[p.target] && !p.icon && !requestedDockIcons.has(p.target)) {
      requestedDockIcons.add(p.target);
      missingDock.push(p.target);
    }
  }
  if (missingDock.length) {
    window.islandAPI.sendBridge({ action: "get_app_icons_batch", targets: missingDock });
  }
  const all = [
    ...filtered,
    ...pinned.map((p) => ({ ...p, custom: true, icon: customIcons[p.target] || p.icon })),
  ];
  grid.innerHTML = "";
  if (!all.length) {
    grid.innerHTML = '<div class="empty-hint">No pinned apps. Use "+ Search & Pin App" above.</div>';
    return;
  }
  for (const app of all) {
    const btn = document.createElement("button");
    btn.className = "app-tile";
    btn.title = app.target;
    if (app.icon) {
      const img = document.createElement("img");
      img.src = `data:image/png;base64,${app.icon}`;
      btn.appendChild(img);
    } else {
      const known = getRealAppLogoHtml(app.name || app.id, "");
      if (known) {
        const wrap = document.createElement("div");
        wrap.innerHTML = known;
        if (wrap.firstElementChild) btn.appendChild(wrap.firstElementChild);
      }
    }
    const label = document.createElement("span");
    label.textContent = app.name;
    btn.appendChild(label);

    const rm = document.createElement("span");
    rm.className = "app-remove";
    rm.title = "Unpin app";
    rm.textContent = "×";
    rm.onclick = (e) => {
      e.stopPropagation();
      window.islandAPI.removePinnedApp(app.id);
    };
    btn.appendChild(rm);

    btn.onclick = () => {
      window.islandAPI.sendBridge({ action: "open_app", target: app.target });
      if (!isPinned) setExpanded(false);
    };
    grid.appendChild(btn);
  }
}

const requestedBatchIcons = new Set();

function renderAppSearchResults() {
  const wrap = document.getElementById("app-search-results");
  const q = (document.getElementById("inp-app-search")?.value || "").trim().toLowerCase();
  if (!wrap) return;
  wrap.innerHTML = "";
  if (!startAppsCatalog.length) {
    wrap.innerHTML = '<div class="empty-hint">Loading installed Windows apps...</div>';
    return;
  }
  const matches = (q ? startAppsCatalog.filter((a) => a.name.toLowerCase().includes(q)) : startAppsCatalog).slice(0, 25);
  if (!matches.length) {
    wrap.innerHTML = '<div class="empty-hint">No matching app found.</div>';
    return;
  }
  const missingTargets = [];
  const pinnedTargets = new Set((currentSettings.pinnedApps || []).map((p) => p.target));
  for (const a of matches) {
    const row = document.createElement("div");
    row.className = "list-row";
    const ico = customIcons[a.target];
    if (ico) {
      const img = document.createElement("img");
      img.className = "search-app-ico";
      img.src = `data:image/png;base64,${ico}`;
      row.appendChild(img);
    } else {
      const icoWrap = document.createElement("span");
      icoWrap.className = "search-app-ico";
      icoWrap.innerHTML = getAppLogoFallback(a.name);
      if (icoWrap.firstElementChild) {
        icoWrap.firstElementChild.setAttribute("width", "18");
        icoWrap.firstElementChild.setAttribute("height", "18");
      }
      row.appendChild(icoWrap);
      if (!requestedBatchIcons.has(a.target)) {
        requestedBatchIcons.add(a.target);
        missingTargets.push(a.target);
      }
    }
    const nm = document.createElement("span");
    nm.className = "row-text";
    nm.textContent = a.name;
    const isP = pinnedTargets.has(a.target);
    const btn = document.createElement("button");
    btn.className = "clip-btn" + (isP ? " pinned" : "");
    btn.innerHTML = isP ? `${PIN_SVG} Pinned` : "Pin";
    btn.style.display = "inline-flex";
    btn.style.alignItems = "center";
    btn.style.gap = "4px";
    btn.title = isP ? "Click to Unpin" : "Pin to Apps Dock";
    btn.onclick = async () => {
      if (isP) {
        const existing = (currentSettings.pinnedApps || []).find((p) => p.target === a.target);
        if (existing) await window.islandAPI.removePinnedApp(existing.id);
      } else {
        await window.islandAPI.pinAppEntry(a);
      }
      renderAppSearchResults();
    };
    row.append(nm, btn);
    wrap.appendChild(row);
  }
  if (missingTargets.length) {
    window.islandAPI.sendBridge({ action: "get_app_icons_batch", targets: missingTargets });
  }
}

document.getElementById("btn-toggle-app-search").addEventListener("click", () => {
  const drawer = document.getElementById("app-search-drawer");
  const opening = drawer.classList.contains("hidden");
  drawer.classList.toggle("hidden", !opening);
  if (opening) {
    if (!startAppsCatalog.length) window.islandAPI.sendBridge({ action: "get_start_apps" });
    renderAppSearchResults();
    window.islandAPI.setFocusable(true);
    setTimeout(() => document.getElementById("inp-app-search")?.focus(), 40);
  }
  syncWindowBounds();
});
document.getElementById("btn-close-app-search")?.addEventListener("click", () => {
  document.getElementById("app-search-drawer").classList.add("hidden");
  document.getElementById("inp-app-search").value = "";
  syncWindowBounds();
});
document.getElementById("inp-app-search").addEventListener("input", renderAppSearchResults);
document.getElementById("btn-pin-app").addEventListener("click", async () => {
  await window.islandAPI.pickAppFile();
});

// Quick actions
document.querySelectorAll(".qa-btn[data-open]").forEach((b) => {
  b.addEventListener("click", () => window.islandAPI.sendBridge({ action: "open_app", target: b.dataset.open }));
});
const BOLT_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#10b981" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
const BAT_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="18" height="10" rx="2"/><line x1="22" y1="11" x2="22" y2="13"/></svg>`;
const WARN_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#f59e0b" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#10b981" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>`;
const WIFI_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>`;
const CAM_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;

document.getElementById("qa-snip").addEventListener("click", async () => {
  const res = await window.islandAPI.quickSnip();
  showTransientAlert({ iconHtml: CAM_SVG, title: "Screenshot", desc: res.ok ? "Copied to clipboard" : "Snip failed", autoHideMs: 2800, isNotification: true });
});
document.getElementById("qa-lock").addEventListener("click", () => window.islandAPI.lockScreen());
const THEME_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/></svg>`;
document.getElementById("qa-dark").addEventListener("click", async () => {
  const res = await window.islandAPI.toggleDarkMode();
  if (res.ok) showTransientAlert({ iconHtml: THEME_SVG, title: "Windows Theme", desc: res.light ? "Switched to Light Mode" : "Switched to Dark Mode", autoHideMs: 2600, isNotification: true });
});

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function fmtRate(kbps) {
  if (kbps >= 1024) return `${(kbps / 1024).toFixed(1)} MB/s`;
  return `${Math.round(kbps)} KB/s`;
}
function fmtBytes(b) {
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(b / 1024)} KB`;
}

function drawNetSpark() {
  const c = document.getElementById("net-spark");
  if (!c) return;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  if (netHistory.length < 2) return;
  const max = Math.max(10, ...netHistory);
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent") || "#ff1e4d";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  netHistory.forEach((v, idx) => {
    const x = (idx / (netHistory.length - 1)) * c.width;
    const y = c.height - 2 - (v / max) * (c.height - 4);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

// Bridge Events
window.islandAPI.onBridgeEvent((evt) => {
  switch (evt.type) {
    case "apps_list":
      installedApps = evt.apps || [];
      renderAppsDock();
      break;

    case "screen_color_picked":
      isPickingScreenColor = false;
      document.getElementById("dropper-hint")?.classList.add("hidden");
      document.querySelectorAll(".drop-svg-btn").forEach((b) => b.classList.remove("picking"));
      break;

    case "start_apps":
      startAppsCatalog = evt.apps || [];
      renderAppSearchResults();
      break;

    case "running_apps":
      runningApps = evt.apps || [];
      renderRunningAppsPill();
      break;

    case "app_usage":
      usageData = evt.usage || null;
      renderUsage();
      break;

    case "notif_history":
      if (Array.isArray(evt.items) && evt.items.length) {
        const seenIds = new Set(notificationsList.map((n) => n.id));
        for (const item of evt.items) {
          if (!seenIds.has(item.id)) notificationsList.push(item);
        }
        notificationsList.sort((a, b) => (b.ts_ms || 0) - (a.ts_ms || 0));
        notificationsList = notificationsList.slice(0, 40);
        renderNotifications();
      }
      break;

    case "app_icon":
      if (evt.target && evt.icon) {
        customIcons[evt.target] = evt.icon;
        renderAppsDock();
        if (!document.getElementById("app-search-drawer")?.classList.contains("hidden")) {
          renderAppSearchResults();
        }
      }
      break;

    case "app_icons_batch":
      if (evt.icons && typeof evt.icons === "object") {
        Object.assign(customIcons, evt.icons);
        if (!document.getElementById("app-search-drawer")?.classList.contains("hidden")) {
          renderAppSearchResults();
        }
        renderAppsDock();
      }
      break;

    case "fg_state":
      topCovered = !!evt.top_covered;
      updateAutoHideVisibility();
      break;

    case "global_mouse_down":
      if (colorPickerOpen || isPickingScreenColor) break;
      if (isExpanded && !isPinned && !mouseInsidePill) {
        setExpanded(false);
      }
      break;

    case "system_hud": {
      const s = evt.sys || {};
      const n = evt.net || {};
      const m = evt.media || {};

      if (typeof s.cpu === "number") {
        document.getElementById("hud-cpu").textContent = `${Math.round(s.cpu)}%`;
        document.getElementById("bar-cpu").style.width = `${Math.min(100, s.cpu)}%`;
      }
      if (typeof s.ram_pct === "number") {
        document.getElementById("hud-ram").textContent = `${s.ram_pct}%`;
        document.getElementById("hud-ram-sub").textContent = `${s.ram_used_gb}/${s.ram_total_gb} GB`;
        document.getElementById("bar-ram").style.width = `${s.ram_pct}%`;
      }
      document.getElementById("hud-gpu").textContent = typeof s.gpu === "number" ? `${Math.round(s.gpu)}%` : "--%";
      document.getElementById("hud-disk-sub").textContent = typeof s.disk_pct === "number" ? `Disk ${Math.round(s.disk_pct)}%` : "Disk --";
      if (s.foreground_title) document.getElementById("hud-fg-app").textContent = `Active: ${s.foreground_title}`;

      if (s.has_battery && typeof s.battery_pct === "number" && currentSettings.modules?.battery !== false) {
        const showCompactBat = (!!s.charging && s.battery_pct < 100) || s.battery_pct <= 20;
        compactBat.classList.toggle("hidden", !showCompactBat);
        batPct.textContent = `${s.battery_pct}%`;
        batFill.style.width = `${s.battery_pct}%`;
        batFill.classList.toggle("charging", !!s.charging);
        batFill.classList.toggle("low", s.battery_pct <= 20 && !s.charging);
        document.getElementById("hud-bat").textContent = `${s.battery_pct}%`;
        document.getElementById("bar-bat").style.width = `${s.battery_pct}%`;
        const remText = s.battery_remaining_s ? ` • ${Math.floor(s.battery_remaining_s / 3600)}h ${Math.floor((s.battery_remaining_s % 3600) / 60)}m` : "";
        document.getElementById("hud-bat-sub").textContent = (s.charging ? "Charging" : "Battery") + remText;

        if (prevCharging !== null && prevCharging !== s.charging) {
          if (s.charging) {
            window.soundFX?.playCharging();
            island.classList.remove("charging-flash");
            void island.offsetWidth;
            island.classList.add("charging-flash");
            setTimeout(() => island.classList.remove("charging-flash"), 1800);
            showTransientAlert({ iconHtml: BOLT_SVG, title: "Charging", desc: `Battery at ${s.battery_pct}%`, autoHideMs: 2200, isNotification: true });
          } else {
            showTransientAlert({ iconHtml: BAT_SVG, title: "Not Charging", desc: `${s.battery_pct}% remaining${remText}`, autoHideMs: 2200, isNotification: true });
          }
        }
        prevCharging = s.charging;

        if (!s.charging && s.battery_pct <= 15 && !lowBatWarned) {
          lowBatWarned = true;
          showTransientAlert({ iconHtml: WARN_SVG, title: "Low Battery", desc: `${s.battery_pct}% remaining — connect charger`, autoHideMs: 4500, isNotification: true });
        } else if (s.battery_pct > 20) {
          lowBatWarned = false;
        }
        if (s.charging && s.battery_pct === 100 && !fullBatWarned) {
          fullBatWarned = true;
          showTransientAlert({ iconHtml: CHECK_SVG, title: "Fully Charged", desc: "Battery reached 100%", autoHideMs: 2600, isNotification: true });
        } else if (s.battery_pct < 98) {
          fullBatWarned = false;
        }
      } else {
        compactBat.classList.add("hidden");
      }

      if (currentSettings.modules?.network !== false) {
        const ssid = n.wifi_connected ? (n.ssid || "Wi-Fi") : (n.internet ? "Ethernet" : "Disconnected");
        document.getElementById("net-ssid").textContent = ssid;
        document.getElementById("net-down").textContent = fmtRate(n.down_kbps || 0);
        document.getElementById("net-up").textContent = fmtRate(n.up_kbps || 0);
        document.getElementById("net-sig").textContent = n.signal_pct != null ? `${n.signal_pct}%` : "";
        netHistory.push((n.down_kbps || 0) + (n.up_kbps || 0));
        if (netHistory.length > 24) netHistory.shift();
        drawNetSpark();

        if (prevWifiConnected !== null && prevWifiConnected !== n.wifi_connected) {
          showTransientAlert({
            iconHtml: WIFI_SVG,
            title: n.wifi_connected ? `Connected to ${n.ssid || "Wi-Fi"}` : "Wi-Fi Disconnected",
            desc: n.wifi_connected ? `Signal ${n.signal_pct ?? "--"}%` : "Check network connection",
            autoHideMs: 4000,
            isNotification: true,
          });
        }
        prevWifiConnected = n.wifi_connected;
      }

      // Media & Video Thumbnail / Source Logo
      const wasPlaying = mediaPlaying;
      mediaPlaying = m.status === "Playing";
      mediaTitle = m.title || "";
      document.getElementById("media-title").textContent = m.title || "Nothing Playing";
      document.getElementById("media-artist").textContent = m.artist || (m.title ? (m.app || "Windows Media") : "Play YouTube, Spotify, or Media Player");
      document.getElementById("media-app").textContent = m.status || "Stopped";
      document.getElementById("btn-play-pause").textContent = mediaPlaying ? "⏸" : "▶";
      document.getElementById("media-eq").classList.toggle("playing", mediaPlaying);

      const art = document.getElementById("media-art");
      const srcLogo = document.getElementById("media-source-logo");
      const appBadge = document.getElementById("media-app-badge");
      const safeAppIcon = typeof m.app_icon === "string" && /^[A-Za-z0-9+/=]+$/.test(m.app_icon) ? m.app_icon : "";
      const logoMarkup = safeAppIcon
        ? `<img src="data:image/png;base64,${safeAppIcon}" alt="" />`
        : getMediaLogoSvg(m.app, m.title);

      if (m.app || m.title) {
        pillMediaLogo.innerHTML = logoMarkup;
      } else {
        pillMediaLogo.innerHTML = "";
      }

      if (m.thumb) {
        art.style.backgroundImage = `url("data:image/png;base64,${m.thumb}")`;
        srcLogo.innerHTML = "";
        appBadge.innerHTML = logoMarkup;
        appBadge.classList.remove("hidden");
      } else {
        art.style.backgroundImage = "";
        srcLogo.innerHTML = logoMarkup;
        appBadge.innerHTML = "";
        appBadge.classList.add("hidden");
      }

      const pos = m.pos || 0;
      const dur = m.dur || 0;
      document.getElementById("media-pos").textContent = fmtTime(pos);
      document.getElementById("media-dur").textContent = fmtTime(dur);
      document.getElementById("media-progress").style.width = dur > 0 ? `${Math.min(100, (pos / dur) * 100)}%` : "0%";

      if (!wasPlaying && mediaPlaying && currentSettings.autoExpandMusic && !isExpanded) {
        setExpanded(true);
        switchTab("media");
      }

      if (typeof m.volume === "number" && m.volume >= 0) {
        const rngV = document.getElementById("rng-volume");
        if (document.activeElement !== rngV) {
          rngV.value = m.volume;
          document.getElementById("val-volume").textContent = `${m.volume}%`;
        }
        document.getElementById("btn-mute").textContent = m.muted ? "Mute" : "Vol";
      }
      if (typeof m.brightness === "number" && m.brightness >= 0) {
        const rngB = document.getElementById("rng-brightness");
        if (document.activeElement !== rngB) {
          rngB.value = m.brightness;
          document.getElementById("val-brightness").textContent = `${m.brightness}%`;
        }
      }

      if (m.notif_status && m.notif_status !== "ok") {
        document.getElementById("notif-status-lbl").textContent = `Windows Notifications (${m.notif_status})`;
      }
      if (Array.isArray(m.notifs) && m.notifs.length && currentSettings.privacy?.notificationIntegration !== false) {
        for (const nf of m.notifs) {
          if (!notificationsList.some((x) => x.id === nf.id)) notificationsList.unshift(nf);
        }
        notificationsList = notificationsList.slice(0, 40);
        renderNotifications();
        const latest = m.notifs[0];
        window.soundFX?.playNotification();
        setEyeMood("happy", 2600, false);
        if (!isExpanded) {
          const appLogo = getRealAppLogoHtml(latest.app, latest.app_icon);
          const sameTitle = latest.app && latest.title && latest.app.trim().toLowerCase() === latest.title.trim().toLowerCase();
          const notifTitle = sameTitle
            ? latest.title
            : (latest.app ? `${latest.app} • ${latest.title}` : (latest.title || "Notification"));
          showTransientAlert({
            iconHtml: appLogo,
            title: notifTitle,
            desc: latest.body || "",
            autoHideMs: (currentSettings.notificationDurationSec || 5) * 1000,
            isNotification: true,
          });
        }
      }

      refreshCompactActivity();
      break;
    }
  }
});

// Media controls
document.querySelectorAll(".media-btn").forEach((b) => {
  b.addEventListener("click", () => window.islandAPI.sendBridge({ action: "media_key", key: b.dataset.media }));
});
document.getElementById("btn-mute").addEventListener("click", () => window.islandAPI.sendBridge({ action: "toggle_mute" }));
document.getElementById("rng-volume").addEventListener("input", (e) => {
  document.getElementById("val-volume").textContent = `${e.target.value}%`;
  window.islandAPI.sendBridge({ action: "set_volume", volume: parseInt(e.target.value, 10) });
});
document.getElementById("rng-brightness").addEventListener("input", (e) => {
  document.getElementById("val-brightness").textContent = `${e.target.value}%`;
  window.islandAPI.sendBridge({ action: "set_brightness", brightness: parseInt(e.target.value, 10) });
});

// Weather
const SUN_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fbbf24" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
async function refreshWeather(force = false) {
  const w = await window.islandAPI.getWeather(force);
  document.getElementById("weather-icon").innerHTML = SUN_SVG;
  document.getElementById("weather-temp").textContent = `${w.temp_c}°C`;
  document.getElementById("weather-desc").textContent = w.desc || "Offline";
  document.getElementById("weather-city").textContent = w.city ? `• ${w.city}` : "";
  document.getElementById("weather-extra").textContent = `Humidity ${w.humidity}% • Wind ${w.wind_kmph} km/h`;
}
refreshWeather(false);
setInterval(() => refreshWeather(false), 15 * 60 * 1000);
document.getElementById("btn-refresh-weather").addEventListener("click", () => refreshWeather(true));

// Timers & Stopwatch
let focusInterval = null;
function renderFocus() {
  const m = String(Math.floor(focusRemaining / 60)).padStart(2, "0");
  const s = String(focusRemaining % 60).padStart(2, "0");
  const str = `${m}:${s}`;
  document.getElementById("focus-display").textContent = str;
  compactTimerBadge.textContent = str;
  compactTimerBadge.classList.toggle("hidden", !focusRunning && focusRemaining === focusDuration);
  refreshCompactActivity();
}

document.querySelectorAll(".timer-mode").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".timer-mode").forEach((x) => x.classList.toggle("active", x === b));
    const sw = b.dataset.tmode === "stopwatch";
    document.getElementById("view-countdown").classList.toggle("hidden", sw);
    document.getElementById("view-stopwatch").classList.toggle("hidden", !sw);
  });
});

document.querySelectorAll(".focus-preset").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll(".focus-preset").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    focusRunning = false;
    clearInterval(focusInterval);
    focusDuration = parseInt(b.dataset.mins, 10) * 60;
    focusRemaining = focusDuration;
    document.getElementById("btn-focus-toggle").textContent = "Start";
    renderFocus();
  });
});

document.getElementById("btn-focus-toggle").addEventListener("click", () => {
  focusRunning = !focusRunning;
  const btn = document.getElementById("btn-focus-toggle");
  if (focusRunning) {
    btn.textContent = "Pause";
    focusInterval = setInterval(() => {
      focusRemaining = Math.max(0, focusRemaining - 1);
      renderFocus();
      if (focusRemaining === 0) {
        clearInterval(focusInterval);
        focusRunning = false;
        btn.textContent = "Start";
        window.soundFX?.playComplete();
        showTransientAlert({ icon: "⏱", title: "Timer Finished", desc: "Your focus countdown is complete!", autoHideMs: 6000 });
      }
    }, 1000);
  } else {
    btn.textContent = "Resume";
    clearInterval(focusInterval);
  }
  renderFocus();
});

document.getElementById("btn-focus-reset").addEventListener("click", () => {
  focusRunning = false;
  clearInterval(focusInterval);
  focusRemaining = focusDuration;
  document.getElementById("btn-focus-toggle").textContent = "Start";
  renderFocus();
});

document.getElementById("btn-focus-add").addEventListener("click", () => {
  extraTimers.push({ id: Date.now(), name: `Timer #${extraTimers.length + 1}`, rem: 300 });
  renderExtraTimers();
});

setInterval(() => {
  if (!extraTimers.length) return;
  let changed = false;
  extraTimers = extraTimers.map((t) => {
    if (t.rem > 0) { changed = true; return { ...t, rem: t.rem - 1 }; }
    return t;
  });
  if (changed) renderExtraTimers();
}, 1000);

function renderExtraTimers() {
  const wrap = document.getElementById("multi-timers-list");
  wrap.innerHTML = "";
  for (const t of extraTimers) {
    const row = document.createElement("div");
    row.className = "list-row";
    const tName = document.createElement("span");
    tName.textContent = t.name || "";
    const tRem = document.createElement("strong");
    tRem.textContent = fmtTime(t.rem);
    const rm = document.createElement("button");
    rm.className = "mini-link";
    rm.textContent = "✕";
    rm.onclick = () => { extraTimers = extraTimers.filter((x) => x.id !== t.id); renderExtraTimers(); };
    row.append(tName, tRem, rm);
    wrap.appendChild(row);
  }
}

let swMs = 0, swRunning = false, swTimer = null;
document.getElementById("btn-sw-toggle").addEventListener("click", () => {
  swRunning = !swRunning;
  document.getElementById("btn-sw-toggle").textContent = swRunning ? "Pause" : "Resume";
  if (swRunning) {
    let last = performance.now();
    swTimer = setInterval(() => {
      const now = performance.now();
      swMs += now - last;
      last = now;
      const tot = Math.floor(swMs / 100);
      const mins = String(Math.floor(tot / 600)).padStart(2, "0");
      const secs = String(Math.floor((tot % 600) / 10)).padStart(2, "0");
      document.getElementById("sw-display").textContent = `${mins}:${secs}.${tot % 10}`;
    }, 100);
  } else {
    clearInterval(swTimer);
  }
});
document.getElementById("btn-sw-reset").addEventListener("click", () => {
  swRunning = false;
  clearInterval(swTimer);
  swMs = 0;
  document.getElementById("btn-sw-toggle").textContent = "Start";
  document.getElementById("sw-display").textContent = "00:00.0";
});

const PIN_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M16 3l5 5-2 2-1-1-4 4 1 4-2 2-3.5-3.5L5 20l-1-1 4.5-4.5L5 11l2-2 4 1 4-4-1-1z"/></svg>`;

// Clipboard, Notifications, Downloads, Shelf
function renderClipboard() {
  const list = document.getElementById("clip-list");
  const q = (document.getElementById("clip-search")?.value || "").toLowerCase();
  const items = q ? clipItems.filter((i) => i.text.toLowerCase().includes(q)) : clipItems;
  list.innerHTML = "";
  if (!items.length) {
    list.innerHTML = '<div class="empty-hint">No matching clipboard items.</div>';
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "list-row";
    if (item.pinned) {
      const pinIco = document.createElement("span");
      pinIco.className = "clip-pin-ico";
      pinIco.title = "Pinned";
      pinIco.innerHTML = PIN_SVG;
      row.appendChild(pinIco);
    }
    const span = document.createElement("span");
    span.className = "row-text";
    span.textContent = item.text;
    span.title = item.text;

    const pinB = document.createElement("button");
    pinB.className = "clip-btn" + (item.pinned ? " pinned" : "");
    pinB.textContent = item.pinned ? "Unpin" : "Pin";
    pinB.onclick = () => window.islandAPI.pinClipboard(item.id);

    const copyB = document.createElement("button");
    copyB.className = "clip-btn";
    copyB.textContent = "Copy";
    copyB.onclick = async () => {
      await window.islandAPI.copyClipboard(item.text);
      copyB.textContent = "Copied";
      copyB.classList.add("copied");
      setTimeout(() => {
        copyB.textContent = "Copy";
        copyB.classList.remove("copied");
      }, 1400);
    };

    const delB = document.createElement("button");
    delB.className = "clip-btn";
    delB.textContent = "✕";
    delB.title = "Delete";
    delB.onclick = () => window.islandAPI.deleteClipboard(item.id);

    row.append(span, pinB, copyB, delB);
    list.appendChild(row);
  }
}

document.getElementById("clip-search").addEventListener("input", renderClipboard);
document.getElementById("btn-clear-clip").addEventListener("click", () => window.islandAPI.clearClipboard());

function fmtTimeAgo(tsMs) {
  if (!tsMs) return "";
  const sec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (sec < 60) return "Just now";
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function renderNotifications() {
  const list = document.getElementById("notif-list");
  list.innerHTML = "";
  if (!notificationsList.length) {
    list.innerHTML = '<div class="empty-hint">No notifications captured yet.</div>';
    return;
  }
  for (const nf of notificationsList) {
    const row = document.createElement("div");
    row.className = "list-row";
    const txt = document.createElement("span");
    txt.className = "row-text";
    const ago = fmtTimeAgo(nf.ts_ms);
    const when = [nf.time, ago].filter(Boolean).join(" • ");
    txt.textContent = `[${nf.app || "Win"}] ${nf.title}${nf.body ? ": " + nf.body : ""}`;
    txt.title = `${when}\n${txt.textContent}`;
    const timeSpan = document.createElement("span");
    timeSpan.style.cssText = "font-size:10px;color:var(--muted);flex-shrink:0;";
    timeSpan.textContent = ago || nf.time || "";
    const rm = document.createElement("button");
    rm.className = "mini-link";
    rm.textContent = "✕";
    rm.onclick = () => {
      notificationsList = notificationsList.filter((x) => x.id !== nf.id);
      renderNotifications();
    };
    row.append(txt, timeSpan, rm);
    list.appendChild(row);
  }
}
setInterval(() => {
  if (isExpanded && notificationsList.length) renderNotifications();
}, 30000);
document.getElementById("btn-clear-notifs").addEventListener("click", () => {
  notificationsList = [];
  renderNotifications();
});

function renderDownloads(payload) {
  activeDownloads = payload?.active || [];
  const completed = payload?.completed || [];
  if (completed.length) {
    window.soundFX?.playComplete();
    showTransientAlert({
      iconHtml: CHECK_SVG,
      title: "Download Complete",
      desc: `${completed[0].name} (${fmtBytes(completed[0].bytes)})`,
      autoHideMs: 4500,
      isNotification: true,
    });
  }
  const list = document.getElementById("dl-list");
  list.innerHTML = "";
  if (!activeDownloads.length) {
    list.innerHTML = '<div class="empty-hint">No active downloads in Downloads folder.</div>';
  } else {
    for (const d of activeDownloads) {
      const row = document.createElement("div");
      row.className = "list-row";
      const dName = document.createElement("span");
      dName.className = "row-text";
      dName.textContent = d.name || "";
      const dMeta = document.createElement("span");
      dMeta.textContent = `${fmtBytes(d.bytes)} • ${fmtRate((d.speedBps || 0) / 1024)}`;
      row.append(dName, dMeta);
      list.appendChild(row);
    }
  }
  refreshCompactActivity();
}

function renderShelf() {
  const list = document.getElementById("shelf-list");
  list.innerHTML = "";
  if (!shelfItems.length) {
    list.innerHTML = '<div class="empty-hint">Drop any file onto the Island.</div>';
    return;
  }
  for (const f of shelfItems) {
    const row = document.createElement("div");
    row.className = "list-row";
    const nm = document.createElement("span");
    nm.className = "row-text";
    nm.textContent = f.name;
    const openB = document.createElement("button");
    openB.className = "mini-link";
    openB.textContent = "Open";
    openB.onclick = () => window.islandAPI.openFile(f.path);
    const revB = document.createElement("button");
    revB.className = "mini-link";
    revB.textContent = "Show";
    revB.onclick = () => window.islandAPI.revealFile(f.path);
    row.append(nm, openB, revB);
    list.appendChild(row);
  }
}

island.addEventListener("dragover", (e) => {
  e.preventDefault();
  island.classList.add("drag-over");
  window.islandAPI.setIgnoreMouse(false);
  if (!isExpanded) {
    setExpanded(true);
  }
});
island.addEventListener("dragleave", () => island.classList.remove("drag-over"));
island.addEventListener("drop", async (e) => {
  e.preventDefault();
  island.classList.remove("drag-over");
  let pinnedAny = false;
  let shelvedAny = false;
  for (const f of [...(e.dataTransfer?.files || [])]) {
    const p = window.islandAPI.getPathForFile(f);
    if (!p) continue;
    if (/\.(exe|lnk)$/i.test(p)) {
      const name = String(f.name || p.split(/[\\/]/).pop() || "App").replace(/\.(exe|lnk)$/i, "");
      await window.islandAPI.pinAppEntry({
        id: "drop-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        name,
        target: p,
      });
      pinnedAny = true;
    } else if (!shelfItems.some((x) => x.path === p)) {
      shelfItems.unshift({ name: f.name, path: p });
      shelvedAny = true;
    }
  }
  if (pinnedAny) {
    switchTab("apps");
  }
  if (shelvedAny) {
    shelfItems = shelfItems.slice(0, 20);
    renderShelf();
    await window.islandAPI.saveShelf(shelfItems);
    if (!pinnedAny) switchTab("more");
  }
});

document.getElementById("btn-clear-shelf").addEventListener("click", async () => {
  shelfItems = [];
  renderShelf();
  await window.islandAPI.saveShelf([]);
});

const notesArea = document.getElementById("notes-area");
let notesTimer = null;
notesArea.addEventListener("input", () => {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => window.islandAPI.saveNotes(notesArea.value), 350);
});

// Init & Subscriptions
window.islandAPI.getSettings().then(({ settings, themes, systemDark: sd }) => {
  themesMap = themes || {};
  applySettings(settings, sd);
});
window.islandAPI.onSettingsUpdated(({ settings, systemDark: sd }) => applySettings(settings, sd));
window.islandAPI.onSystemThemeChanged(({ systemDark: sd }) => applySettings(currentSettings, sd));

window.islandAPI.getClipboard().then((items) => { clipItems = items || []; renderClipboard(); });
window.islandAPI.onClipboardUpdated((items) => { clipItems = items || []; renderClipboard(); });
window.islandAPI.onDownloadsUpdated(renderDownloads);
window.islandAPI.getShelf().then((items) => { shelfItems = items || []; renderShelf(); });
window.islandAPI.getNotes().then((n) => { if (n?.text) notesArea.value = n.text; });

window.islandAPI.onHotkeyToggle(() => {
  manualHidden = false;
  setExpanded(!isExpanded);
});
window.islandAPI.onHotkeyOpenTab(({ tab }) => {
  manualHidden = false;
  setExpanded(true);
  switchTab(tab || "media");
});
window.islandAPI.onHotkeyHide(({ forceHide } = {}) => {
  if (forceHide || !manualHidden) {
    manualHidden = true;
    mouseInsidePill = false;
    edgeHot = false;
    hideCooldownUntil = Date.now() + 750;
    if (isExpanded) setExpanded(false);
    else updateAutoHideVisibility();
  } else {
    manualHidden = false;
    updateAutoHideVisibility();
  }
});
window.islandAPI.onEdgeHover(({ hot }) => {
  if (Date.now() < hideCooldownUntil) return;
  edgeHot = !!hot;
  if (edgeHot) {
    clearTimeout(edgeLeaveTimer);
    manualHidden = false;
    updateAutoHideVisibility();
  } else if ((topCovered || manualHidden) && !mouseInsidePill) {
    clearTimeout(edgeLeaveTimer);
    edgeLeaveTimer = setTimeout(updateAutoHideVisibility, 350);
  }
});

syncWindowBounds();
