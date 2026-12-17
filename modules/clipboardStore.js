const { clipboard } = require("electron");
const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./settingsStore");

const CLIP_FILE = path.join(DATA_DIR, "island_clipboard.json");

class ClipboardManager {
  constructor(settingsGetter, onChange) {
    this.getSettings = settingsGetter;
    this.onChange = onChange;
    this.items = this._load();
    this.lastText = "";
    this._timer = null;
    try {
      this.lastText = clipboard.readText() || "";
    } catch {}
  }

  _load() {
    try {
      if (fs.existsSync(CLIP_FILE)) {
        const arr = JSON.parse(fs.readFileSync(CLIP_FILE, "utf8"));
        if (Array.isArray(arr)) return arr;
      }
    } catch {}
    return [];
  }

  _save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CLIP_FILE, JSON.stringify(this.items, null, 2), "utf8");
    } catch {}
  }

  _trimToLimit() {
    const limit = Math.max(5, Math.min(100, this.getSettings()?.privacy?.clipboardLimit || 25));
    const pinned = this.items.filter((i) => i.pinned);
    const unpinned = this.items.filter((i) => !i.pinned).slice(0, Math.max(0, limit - pinned.length));
    this.items = [...pinned, ...unpinned];
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.poll(), 900);
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  poll() {
    const cfg = this.getSettings();
    if (cfg?.privacy?.clipboardMonitoring === false || cfg?.modules?.clipboard === false) return;
    try {
      const cur = clipboard.readText();
      if (cur && cur.trim() && cur !== this.lastText) {
        this.lastText = cur;
        const text = cur.slice(0, 3000);
        const existing = this.items.find((i) => i.text === text);
        const pinned = existing ? !!existing.pinned : false;
        this.items = [
          {
            id: Date.now(),
            text,
            pinned,
            ts: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
          ...this.items.filter((i) => i.text !== text),
        ];
        this._trimToLimit();
        this._save();
        this.onChange(this.items);
      }
    } catch {}
  }

  togglePin(id) {
    this.items = this.items.map((i) => (i.id === id ? { ...i, pinned: !i.pinned } : i));
    this._trimToLimit();
    this._save();
    this.onChange(this.items);
    return this.items;
  }

  removeItem(id) {
    this.items = this.items.filter((i) => i.id !== id);
    this._save();
    this.onChange(this.items);
    return this.items;
  }

  copyItem(text) {
    this.lastText = text;
    clipboard.writeText(text);
    return true;
  }

  clearAll() {
    this.items = this.items.filter((i) => i.pinned);
    this._save();
    this.onChange(this.items);
    return this.items;
  }

  wipeAllIncludingPinned() {
    this.items = [];
    this._save();
    this.onChange(this.items);
    return this.items;
  }
}

module.exports = { ClipboardManager };
