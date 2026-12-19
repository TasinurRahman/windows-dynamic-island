const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  clipboard,
  shell,
  globalShortcut,
  nativeImage,
  nativeTheme,
  desktopCapturer,
  dialog,
  session,
} = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn, execFile } = require("child_process");

const { hardenFramelessWindow } = require("./modules/nativeWindow");
const {
  DATA_DIR,
  THEMES,
  loadSettings,
  saveSettings,
  resetSettings,
} = require("./modules/settingsStore");
const { DownloadMonitor } = require("./modules/downloadMonitor");
const { ClipboardManager } = require("./modules/clipboardStore");
const { fetchWeather } = require("./modules/weatherService");

const NOTES_FILE = path.join(DATA_DIR, "island_notes.json");
const SHELF_FILE = path.join(DATA_DIR, "island_shelf.json");
const IS_SMOKE = process.argv.includes("--smoke");

if (!IS_SMOKE) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on("second-instance", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (!mainWindow.isVisible()) mainWindow.showInactive();
        sendToRenderer("hotkey-toggle", {});
      }
    });
  }
}

let mainWindow = null;
let settingsWindow = null;
let dropperWindow = null;
let dropperFollowTimer = null;
let tray = null;
let bridgeProc = null;
let isQuitting = false;
let currentSettings = loadSettings();
let clipboardMgr = null;
let downloadMgr = null;

function ensureDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {}
}

function readJsonSafe(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    }
  } catch {}
  return fallback;
}

function writeJsonSafe(file, val) {
  try {
    ensureDataDir();
    fs.writeFileSync(file, JSON.stringify(val, null, 2), "utf8");
  } catch {}
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendToSettings(channel, payload) {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send(channel, payload);
  }
}

function createTrayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect x="2" y="9" width="28" height="14" rx="7" fill="#050507" stroke="#ff1e4d" stroke-width="2"/>
    <circle cx="11" cy="16" r="3" fill="#ff1e4d"/>
    <rect x="17" y="14" width="8" height="4" rx="2" fill="#ffffff"/>
  </svg>`;
  return nativeImage
    .createFromDataURL("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"))
    .resize({ width: 16, height: 16 });
}

function startSystemBridge(cmdIdx = 0) {
  const bridgeScript = path.join(__dirname, "bridge", "system_bridge.py");
  const candidates = [
    ["python", [bridgeScript]],
    ["py", ["-3", bridgeScript]],
    ["python3", [bridgeScript]],
  ];
  const [bin, args] = candidates[cmdIdx] || candidates[0];
  bridgeProc = spawn(bin, args, {
    cwd: path.join(__dirname, "bridge"),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
  bridgeProc.on("error", (err) => {
    if (err && err.code === "ENOENT" && cmdIdx + 1 < candidates.length && !isQuitting) {
      startSystemBridge(cmdIdx + 1);
    }
  });

  let stdoutBuf = "";
  bridgeProc.stdout.on("data", (chunk) => {
    stdoutBuf += chunk.toString("utf8");
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const evt = JSON.parse(line);
        if (evt.type === "global_mouse_down") {
          if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
            const pt = screen.getCursorScreenPoint();
            const b = mainWindow.getBounds();
            const outside = pt.x < b.x || pt.x > b.x + b.width || pt.y < b.y || pt.y > b.y + b.height;
            if (outside) {
              sendToRenderer("outside-click", {});
            }
          }
          continue;
        }
        if (evt.type === "screen_color_picked") {
          stopDropperOverlay();
          if (evt.color && evt.field) {
            const patch = { theme: "custom", [evt.field]: evt.color };
            if (evt.field === "lightColor") patch.accentColor = evt.color;
            currentSettings = saveSettings(patch);
            sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
            sendToSettings("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
          }
          sendToRenderer("bridge-event", evt);
          sendToSettings("bridge-event", evt);
          continue;
        }
        sendToRenderer("bridge-event", evt);
        if (evt.type === "bridge_ready") {
          sendBridgeCommand({ action: "get_state" });
          const pinnedTargets = (currentSettings.pinnedApps || []).map((p) => p.target).filter(Boolean);
          if (pinnedTargets.length) {
            sendBridgeCommand({ action: "get_app_icons_batch", targets: pinnedTargets });
          }
          if (IS_SMOKE) {
            setTimeout(() => {
              console.log("SMOKE_OK");
              isQuitting = true;
              app.quit();
            }, 500);
          }
        }
      } catch {}
    }
  });

  bridgeProc.on("exit", () => {
    bridgeProc = null;
    if (!isQuitting) {
      setTimeout(() => {
        if (!isQuitting) startSystemBridge();
      }, 1500);
    }
  });
}

function sendBridgeCommand(payload) {
  if (bridgeProc && bridgeProc.stdin && !bridgeProc.stdin.destroyed) {
    try {
      bridgeProc.stdin.write(JSON.stringify(payload) + "\n");
      return true;
    } catch {}
  }
  return false;
}

function computeIslandBounds(contentW, contentH) {
  const display = screen.getPrimaryDisplay();
  const area = display.workArea;
  const winW = Math.min(area.width - 8, Math.max(168, Math.round((contentW || 152) + 16)));
  const winH = Math.min(area.height - 8, Math.max(44, Math.round((contentH || 34) + 12)));

  if (typeof currentSettings.customX === "number" && typeof currentSettings.customY === "number") {
    const cx = Math.max(area.x, Math.min(area.x + area.width - winW, Math.round(currentSettings.customX - winW / 2)));
    const cy = Math.max(area.y, Math.min(area.y + area.height - winH, Math.round(currentSettings.customY)));
    return { x: cx, y: cy, width: winW, height: winH };
  }

  const pos = currentSettings.islandPosition || "top-center";
  const offset = Math.max(0, Math.min(120, Number(currentSettings.topOffset ?? 4)));

  let x = Math.round(area.x + (area.width - winW) / 2);
  let y = Math.round(area.y + offset);

  if (pos === "top-left") x = Math.round(area.x + 12);
  else if (pos === "top-right") x = Math.round(area.x + area.width - winW - 12);
  else if (pos === "bottom-center") y = Math.round(area.y + area.height - winH - offset);
  return { x, y, width: winW, height: winH };
}

function createWindow() {
  const bounds = computeIslandBounds(currentSettings.islandWidth || 148, currentSettings.islandHeight || 32);

  mainWindow = new BrowserWindow({
    ...bounds,
    title: "",
    frame: false,
    transparent: true,
    thickFrame: false,
    roundedCorners: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    focusable: true,
    backgroundColor: "#00000000",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.setBackgroundColor("#00000000");
    hardenFramelessWindow(mainWindow, true);
    mainWindow.setAlwaysOnTop(true, "screen-saver");
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
    if (currentSettings.alwaysShow !== false) {
      mainWindow.showInactive();
    }
  });

  const keepTransparent = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBackgroundColor("#00000000");
  };
  mainWindow.on("show", () => {
    keepTransparent();
    hardenFramelessWindow(mainWindow, false);
  });
  mainWindow.on("focus", keepTransparent);
  mainWindow.on("blur", keepTransparent);

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function startDropperOverlay() {
  stopDropperOverlay();
  const pt = screen.getCursorScreenPoint();
  dropperWindow = new BrowserWindow({
    x: Math.round(pt.x + 12),
    y: Math.round(pt.y - 34),
    width: 34,
    height: 34,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: false,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  dropperWindow.setAlwaysOnTop(true, "screen-saver");
  dropperWindow.setIgnoreMouseEvents(true);
  dropperWindow.loadFile(path.join(__dirname, "renderer", "dropper.html"));
  dropperFollowTimer = setInterval(() => {
    if (!dropperWindow || dropperWindow.isDestroyed()) return;
    const p = screen.getCursorScreenPoint();
    dropperWindow.setPosition(Math.round(p.x + 12), Math.round(p.y - 34), false);
  }, 16);
}

function stopDropperOverlay() {
  if (dropperFollowTimer) {
    clearInterval(dropperFollowTimer);
    dropperFollowTimer = null;
  }
  if (dropperWindow && !dropperWindow.isDestroyed()) {
    dropperWindow.close();
  }
  dropperWindow = null;
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 800,
    height: 600,
    minWidth: 680,
    minHeight: 500,
    title: "Dynamic Island Settings",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0c0d12" : "#f8fafc",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  settingsWindow.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });
  settingsWindow.loadFile(path.join(__dirname, "renderer", "settings.html"));
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function applyAutoStart(enabled) {
  if (IS_SMOKE) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      path: process.execPath,
      args: [__dirname],
    });
  } catch {}
  if (process.platform === "win32") {
    const psScript = enabled
      ? path.join(__dirname, "Enable-AutoStart.ps1")
      : `Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) 'Dynamic Island.lnk') -Force -ErrorAction SilentlyContinue; Remove-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'DynamicIsland' -ErrorAction SilentlyContinue`;
    const args = enabled
      ? ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psScript]
      : ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psScript];
    try {
      execFile("powershell.exe", args, { windowsHide: true }, () => {});
    } catch {}
  }
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const s = currentSettings.shortcuts || {};
  const reg = (accel, fn) => {
    if (!accel) return;
    try {
      globalShortcut.register(accel, fn);
    } catch {}
  };

  reg(s.toggleIsland || "Alt+Shift+Space", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    mainWindow.setIgnoreMouseEvents(false);
    sendToRenderer("hotkey-toggle", {});
  });

  reg(s.openMusic || "Ctrl+Alt+M", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    sendToRenderer("hotkey-open-tab", { tab: "media" });
  });

  reg(s.openTimer || "Ctrl+Alt+T", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    sendToRenderer("hotkey-open-tab", { tab: "timer" });
  });

  reg(s.openSystem || "Ctrl+Alt+S", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    sendToRenderer("hotkey-open-tab", { tab: "system" });
  });

  reg(s.hideIsland || "Ctrl+Alt+H", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) mainWindow.showInactive();
    sendToRenderer("hotkey-hide", {});
  });
}

function toggleWindowsDarkMode() {
  const ps = `
$p = 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
$cur = (Get-ItemProperty -Path $p -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme
$next = if ($cur -eq 0) { 1 } else { 0 }
Set-ItemProperty -Path $p -Name AppsUseLightTheme -Value $next
Set-ItemProperty -Path $p -Name SystemUsesLightTheme -Value $next
Write-Output $next
`;
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true }, (err, stdout) => {
      if (err) resolve({ ok: false });
      else resolve({ ok: true, light: stdout.trim() === "1" });
    });
  });
}

function registerIpc() {
  ipcMain.on("set-ignore-mouse", (_evt, ignore) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (ignore) mainWindow.setIgnoreMouseEvents(true, { forward: true });
    else mainWindow.setIgnoreMouseEvents(false);
  });

  ipcMain.on("set-focusable", (_evt, enable) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (enable) {
      if (typeof app.focus === "function") app.focus({ steal: true });
      mainWindow.focus();
      mainWindow.webContents.focus();
    }
  });

  ipcMain.on("resize-island", (_evt, { width, height }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBounds(computeIslandBounds(width, height), false);
  });

  ipcMain.on("move-island-by", (_evt, { dx, dy }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    const display = screen.getPrimaryDisplay().workArea;
    const nx = Math.max(display.x, Math.min(display.x + display.width - b.width, Math.round(b.x + dx)));
    const ny = Math.max(display.y, Math.min(display.y + display.height - b.height, Math.round(b.y + dy)));
    mainWindow.setPosition(nx, ny, false);
  });

  ipcMain.on("save-island-pos", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    currentSettings = saveSettings({ customX: Math.round(b.x + b.width / 2), customY: b.y });
  });

  ipcMain.on("hide-island", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendToRenderer("hotkey-hide", { forceHide: true });
    }
  });

  const ALLOWED_BRIDGE_ACTIONS = new Set([
    "media_key",
    "toggle_mute",
    "set_volume",
    "set_brightness",
    "open_app",
    "get_app_icon",
    "get_app_icons_batch",
    "get_start_apps",
    "pick_screen_color",
  ]);
  ipcMain.handle("bridge-command", (_evt, payload) => {
    if (!payload || typeof payload !== "object" || !ALLOWED_BRIDGE_ACTIONS.has(payload.action)) {
      return false;
    }
    if (payload.action === "pick_screen_color") {
      startDropperOverlay();
    }
    return sendBridgeCommand(payload);
  });

  ipcMain.handle("settings-get", () => ({
    settings: currentSettings,
    themes: THEMES,
    systemDark: nativeTheme.shouldUseDarkColors,
  }));

  ipcMain.handle("settings-save", (_evt, patch) => {
    const prevShortcuts = JSON.stringify(currentSettings.shortcuts);
    const prevStart = currentSettings.startWithWindows;
    if ("islandPosition" in patch || "topOffset" in patch) {
      patch.customX = null;
      patch.customY = null;
    }
    currentSettings = saveSettings(patch);
    if (prevStart !== currentSettings.startWithWindows) applyAutoStart(currentSettings.startWithWindows);
    if (prevShortcuts !== JSON.stringify(currentSettings.shortcuts)) registerShortcuts();

    sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    sendToSettings("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    return currentSettings;
  });

  ipcMain.handle("settings-reset", () => {
    currentSettings = resetSettings();
    registerShortcuts();
    applyAutoStart(currentSettings.startWithWindows);
    sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    sendToSettings("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    return currentSettings;
  });

  ipcMain.handle("open-settings", () => {
    openSettingsWindow();
    return true;
  });

  // Clipboard
  ipcMain.handle("clipboard-get", () => (clipboardMgr ? clipboardMgr.items : []));
  ipcMain.handle("clipboard-copy", (_evt, text) => (clipboardMgr ? clipboardMgr.copyItem(text) : false));
  ipcMain.handle("clipboard-pin", (_evt, id) => (clipboardMgr ? clipboardMgr.togglePin(id) : []));
  ipcMain.handle("clipboard-delete", (_evt, id) => (clipboardMgr ? clipboardMgr.removeItem(id) : []));
  ipcMain.handle("clipboard-clear", () => (clipboardMgr ? clipboardMgr.clearAll() : []));
  ipcMain.handle("clipboard-wipe", () => (clipboardMgr ? clipboardMgr.wipeAllIncludingPinned() : []));

  // Notes & Shelf
  ipcMain.handle("notes-get", () => readJsonSafe(NOTES_FILE, { text: "" }));
  ipcMain.handle("notes-save", (_evt, text) => {
    writeJsonSafe(NOTES_FILE, { text: String(text || "") });
    return true;
  });
  ipcMain.handle("shelf-get", () => readJsonSafe(SHELF_FILE, []));
  ipcMain.handle("shelf-save", (_evt, items) => {
    writeJsonSafe(SHELF_FILE, Array.isArray(items) ? items.slice(0, 24) : []);
    return true;
  });

  ipcMain.handle("file-open", (_evt, filePath) => {
    const p = String(filePath || "").trim();
    if (!p || p.startsWith("\\\\") || !fs.existsSync(p)) return false;
    return shell.openPath(p);
  });
  ipcMain.handle("file-reveal", (_evt, filePath) => {
    const p = String(filePath || "").trim();
    if (!p || p.startsWith("\\\\") || !fs.existsSync(p)) return false;
    shell.showItemInFolder(p);
    return true;
  });

  ipcMain.handle("pick-app-file", async () => {
    const res = await dialog.showOpenDialog({
      title: "Select Windows Application to Pin",
      filters: [{ name: "Applications", extensions: ["exe", "lnk"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const target = res.filePaths[0];
    const name = path.basename(target, path.extname(target));
    const entry = { id: "custom-" + Date.now(), name, target };
    const pinned = [...(currentSettings.pinnedApps || []), entry];
    currentSettings = saveSettings({ pinnedApps: pinned });
    sendBridgeCommand({ action: "get_app_icon", target });
    sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    return entry;
  });

  ipcMain.handle("pin-app-entry", (_evt, entry) => {
    if (!entry || !entry.name || !entry.target) return currentSettings.pinnedApps || [];
    const pinned = [...(currentSettings.pinnedApps || [])];
    if (!pinned.some((a) => a.target === entry.target)) {
      pinned.push({ id: entry.id || "pin-" + Date.now(), name: entry.name, target: entry.target });
      currentSettings = saveSettings({ pinnedApps: pinned });
      if (!entry.target.startsWith("ms-")) {
        sendBridgeCommand({ action: "get_app_icon", target: entry.target });
      }
      sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    }
    return currentSettings.pinnedApps;
  });

  ipcMain.handle("remove-pinned-app", (_evt, id) => {
    const pinned = (currentSettings.pinnedApps || []).filter((a) => a.id !== id);
    const hidden = [...(currentSettings.hiddenDefaultApps || [])];
    if (!pinned.length && (currentSettings.pinnedApps || []).length === 0) {
      // May be a default app id
    }
    if (typeof id === "string" && !hidden.includes(id) && !(currentSettings.pinnedApps || []).some((a) => a.id === id)) {
      hidden.push(id);
    }
    currentSettings = saveSettings({ pinnedApps: pinned, hiddenDefaultApps: hidden });
    sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    return { pinned, hidden };
  });

  ipcMain.handle("restore-default-apps", () => {
    currentSettings = saveSettings({ hiddenDefaultApps: [] });
    sendToRenderer("settings-updated", { settings: currentSettings, systemDark: nativeTheme.shouldUseDarkColors });
    return true;
  });

  ipcMain.handle("get-weather", (_evt, force = false) =>
    fetchWeather(currentSettings.weatherCity || "", force)
  );

  ipcMain.handle("quick-snip", async () => {
    try {
      const primary = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: primary.size.width, height: primary.size.height },
      });
      if (sources[0]) {
        clipboard.writeImage(sources[0].thumbnail);
        return { ok: true };
      }
      return { ok: false, error: "No screen source" };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle("lock-screen", () => {
    execFile("rundll32.exe", ["user32.dll,LockWorkStation"], { windowsHide: true });
    return true;
  });

  ipcMain.handle("toggle-dark-mode", () => toggleWindowsDarkMode());

  ipcMain.handle("app-quit", () => {
    isQuitting = true;
    app.quit();
  });
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("Dynamic Island");
  const menu = Menu.buildFromTemplate([
    {
      label: "Show / Hide Island (Ctrl+Alt+H)",
      click: () => {
        if (!mainWindow) return;
        if (!mainWindow.isVisible()) mainWindow.showInactive();
        sendToRenderer("hotkey-hide", {});
      },
    },
    {
      label: "Reset Island Position",
      click: () => {
        currentSettings = saveSettings({ customX: null, customY: null });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setBounds(computeIslandBounds(148, 32), false);
          mainWindow.showInactive();
        }
      },
    },
    {
      label: "Settings...",
      click: () => openSettingsWindow(),
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.showInactive();
      sendToRenderer("hotkey-toggle", {});
    }
  });
}

let edgeTimer = null;
let lastEdgeHot = false;
let lastCursorX = -1;
let lastCursorY = -1;
function startEdgeWatcher() {
  if (edgeTimer) return;
  edgeTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
    try {
      const pt = screen.getCursorScreenPoint();
      const area = screen.getPrimaryDisplay().workArea;
      const cx = area.x + area.width / 2;
      const hot = pt.y <= area.y + 8 && Math.abs(pt.x - cx) <= 200;
      if (hot !== lastEdgeHot) {
        lastEdgeHot = hot;
        sendToRenderer("edge-hover", { hot });
      }
      if (pt.x !== lastCursorX || pt.y !== lastCursorY) {
        lastCursorX = pt.x;
        lastCursorY = pt.y;
        const b = mainWindow.getBounds();
        const eyeX = b.x + 28;
        const eyeY = b.y + 20;
        const dx = Math.max(-1, Math.min(1, (pt.x - eyeX) / 360));
        const dy = Math.max(-1, Math.min(1, (pt.y - eyeY) / 260));
        sendToRenderer("cursor-pos", { dx, dy });
      }
    } catch {}
  }, 65);
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  ensureDataDir();
  registerIpc();
  createWindow();
  setupTray();
  registerShortcuts();
  startEdgeWatcher();

  nativeTheme.on("updated", () => {
    const systemDark = nativeTheme.shouldUseDarkColors;
    sendToRenderer("system-theme-changed", { systemDark });
    sendToSettings("system-theme-changed", { systemDark });
  });

  const refitDisplay = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    mainWindow.setBounds(computeIslandBounds(b.width, b.height - 12), false);
  };
  screen.on("display-metrics-changed", refitDisplay);
  screen.on("display-added", refitDisplay);
  screen.on("display-removed", refitDisplay);

  clipboardMgr = new ClipboardManager(
    () => currentSettings,
    (items) => sendToRenderer("clipboard-updated", items)
  );
  clipboardMgr.start();

  downloadMgr = new DownloadMonitor(
    () => currentSettings.downloadsFolder,
    () => currentSettings.modules?.downloads !== false && currentSettings.privacy?.downloadMonitoring !== false,
    (payload) => sendToRenderer("downloads-updated", payload)
  );
  downloadMgr.start();

  startSystemBridge();
});

app.on("will-quit", () => {
  isQuitting = true;
  if (edgeTimer) clearInterval(edgeTimer);
  globalShortcut.unregisterAll();
  if (clipboardMgr) clipboardMgr.stop();
  if (downloadMgr) downloadMgr.stop();
  if (bridgeProc && bridgeProc.pid) {
    try {
      if (process.platform === "win32") {
        spawn("taskkill", ["/PID", String(bridgeProc.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      } else {
        bridgeProc.kill();
      }
    } catch {}
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
