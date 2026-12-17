const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("islandAPI", {
  setIgnoreMouse: (ignore) => ipcRenderer.send("set-ignore-mouse", ignore),
  setFocusable: (enable) => ipcRenderer.send("set-focusable", enable),
  resizeIsland: (width, height) => ipcRenderer.send("resize-island", { width, height }),
  moveIslandBy: (dx, dy) => ipcRenderer.send("move-island-by", { dx, dy }),
  saveIslandPos: () => ipcRenderer.send("save-island-pos"),
  hideIsland: () => ipcRenderer.send("hide-island"),

  sendBridge: (payload) => ipcRenderer.invoke("bridge-command", payload),
  onBridgeEvent: (cb) => ipcRenderer.on("bridge-event", (_e, data) => cb(data)),

  getSettings: () => ipcRenderer.invoke("settings-get"),
  saveSettings: (patch) => ipcRenderer.invoke("settings-save", patch),
  resetSettings: () => ipcRenderer.invoke("settings-reset"),
  openSettings: () => ipcRenderer.invoke("open-settings"),
  onSettingsUpdated: (cb) => ipcRenderer.on("settings-updated", (_e, data) => cb(data)),
  onSystemThemeChanged: (cb) => ipcRenderer.on("system-theme-changed", (_e, data) => cb(data)),

  onClipboardUpdated: (cb) => ipcRenderer.on("clipboard-updated", (_e, data) => cb(data)),
  onDownloadsUpdated: (cb) => ipcRenderer.on("downloads-updated", (_e, data) => cb(data)),
  onHotkeyToggle: (cb) => ipcRenderer.on("hotkey-toggle", (_e, data) => cb(data)),
  onHotkeyOpenTab: (cb) => ipcRenderer.on("hotkey-open-tab", (_e, data) => cb(data)),
  onHotkeyHide: (cb) => ipcRenderer.on("hotkey-hide", (_e, data) => cb(data)),
  onEdgeHover: (cb) => ipcRenderer.on("edge-hover", (_e, data) => cb(data)),
  onOutsideClick: (cb) => ipcRenderer.on("outside-click", (_e, data) => cb(data)),
  onCursorPos: (cb) => ipcRenderer.on("cursor-pos", (_e, data) => cb(data)),

  getClipboard: () => ipcRenderer.invoke("clipboard-get"),
  copyClipboard: (text) => ipcRenderer.invoke("clipboard-copy", text),
  pinClipboard: (id) => ipcRenderer.invoke("clipboard-pin", id),
  deleteClipboard: (id) => ipcRenderer.invoke("clipboard-delete", id),
  clearClipboard: () => ipcRenderer.invoke("clipboard-clear"),
  wipeClipboard: () => ipcRenderer.invoke("clipboard-wipe"),

  getNotes: () => ipcRenderer.invoke("notes-get"),
  saveNotes: (text) => ipcRenderer.invoke("notes-save", text),
  getShelf: () => ipcRenderer.invoke("shelf-get"),
  saveShelf: (items) => ipcRenderer.invoke("shelf-save", items),
  openFile: (p) => ipcRenderer.invoke("file-open", p),
  revealFile: (p) => ipcRenderer.invoke("file-reveal", p),
  getPathForFile: (file) => webUtils.getPathForFile(file),

  pickAppFile: () => ipcRenderer.invoke("pick-app-file"),
  pinAppEntry: (entry) => ipcRenderer.invoke("pin-app-entry", entry),
  removePinnedApp: (id) => ipcRenderer.invoke("remove-pinned-app", id),
  restoreDefaultApps: () => ipcRenderer.invoke("restore-default-apps"),

  getWeather: (force = false) => ipcRenderer.invoke("get-weather", force),
  quickSnip: () => ipcRenderer.invoke("quick-snip"),
  lockScreen: () => ipcRenderer.invoke("lock-screen"),
  toggleDarkMode: () => ipcRenderer.invoke("toggle-dark-mode"),
  quitApp: () => ipcRenderer.invoke("app-quit"),
});
