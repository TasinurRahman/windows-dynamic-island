const fs = require("fs");
const os = require("os");
const path = require("path");

const DATA_DIR = path.join(os.homedir(), ".dynamic-island");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");

const THEMES = {
  "system-auto": {
    name: "System Auto (Cherry)",
    auto: true,
    bg: "#050507",
    accent: "#ff1e4d",
    text: "#ffffff",
    muted: "#b8a8ae",
    border: "rgba(255, 30, 77, 0.32)",
    cardBg: "rgba(255, 255, 255, 0.055)",
    opacity: 0.97,
  },
  "black-cherry": {
    name: "Black + Cherry Red",
    bg: "#050507",
    accent: "#ff1e4d",
    text: "#ffffff",
    muted: "#b8a8ae",
    border: "rgba(255, 30, 77, 0.34)",
    cardBg: "rgba(255, 255, 255, 0.055)",
    opacity: 0.97,
  },
  "white-cherry": {
    name: "White + Cherry Red",
    bg: "#ffffff",
    accent: "#e11d48",
    text: "#0f172a",
    muted: "#475569",
    border: "rgba(225, 29, 72, 0.28)",
    cardBg: "rgba(15, 23, 42, 0.055)",
    opacity: 0.97,
  },
  "midnight-black": {
    name: "Midnight Black",
    bg: "#000000",
    accent: "#38bdf8",
    text: "#ffffff",
    muted: "#9aa6bd",
    border: "rgba(255,255,255,0.12)",
    cardBg: "rgba(255, 255, 255, 0.055)",
    opacity: 0.98,
  },
  "cyber-neon": {
    name: "Cyber Neon",
    bg: "#070612",
    accent: "#00f5d4",
    text: "#f0fdf4",
    muted: "#94a3b8",
    border: "rgba(0,245,212,0.34)",
    cardBg: "rgba(255, 255, 255, 0.055)",
    opacity: 0.96,
  },
  custom: {
    name: "Custom Theme",
    bg: "#050507",
    accent: "#ff1e4d",
    text: "#ffffff",
    muted: "#94a3b8",
    border: "rgba(255, 30, 77, 0.28)",
    cardBg: "rgba(255, 255, 255, 0.055)",
    opacity: 0.97,
  },
};

const DEFAULT_SETTINGS = {
  // General
  startWithWindows: true,
  alwaysShow: true,
  soundEffects: true,
  autoExpandMusic: false,
  notificationDurationSec: 5,

  // Appearance, Themes & Crazy Lighting
  theme: "system-auto",
  lightingMode: "cherry-pulse", // cherry-pulse | rgb-aurora | neon-breath | off
  lightingIntensity: 1.0,
  islandWidth: 148,
  islandHeight: 32,
  islandPosition: "top-center",
  topOffset: 4,
  customX: null,
  customY: null,
  cornerRadius: 26,
  animationSpeed: 1.0,
  animationIntensity: 1.0,
  bgColor: "#050507",
  accentColor: "#ff1e4d",
  lightColor: "#ff1e4d",
  cardColor: "#141418",
  textColor: "#ffffff",
  transparency: 0.97,
  shadowIntensity: 0.65,
  fontSize: 12,

  // Modules
  modules: {
    music: true,
    battery: true,
    network: true,
    system: true,
    notifications: true,
    downloads: true,
    weather: true,
    timer: true,
    clipboard: true,
    apps: true,
  },

  // Weather & Downloads
  weatherCity: "",
  downloadsFolder: path.join(os.homedir(), "Downloads"),

  // Privacy
  privacy: {
    clipboardMonitoring: true,
    clipboardLimit: 25,
    notificationIntegration: true,
    downloadMonitoring: true,
  },

  // Shortcuts
  shortcuts: {
    toggleIsland: "Alt+Shift+Space",
    openMusic: "Ctrl+Alt+M",
    openTimer: "Ctrl+Alt+T",
    openSystem: "Ctrl+Alt+S",
    hideIsland: "Ctrl+Alt+H",
  },

  pinnedApps: [],
  hiddenDefaultApps: [],
};

function mergeDeep(base, patch) {
  const out = { ...base };
  if (!patch || typeof patch !== "object") return out;
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      out[k] = mergeDeep(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function loadSettings() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
      return mergeDeep(DEFAULT_SETTINGS, parsed);
    }
  } catch {}
  return mergeDeep(DEFAULT_SETTINGS, {});
}

function saveSettings(patch) {
  const current = loadSettings();
  const next = mergeDeep(current, patch);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), "utf8");
  } catch {}
  return next;
}

function resetSettings() {
  const fresh = mergeDeep(DEFAULT_SETTINGS, {});
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(fresh, null, 2), "utf8");
  } catch {}
  return fresh;
}

module.exports = {
  DATA_DIR,
  SETTINGS_FILE,
  THEMES,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  resetSettings,
};
