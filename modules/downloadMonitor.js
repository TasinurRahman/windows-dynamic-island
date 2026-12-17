const fs = require("fs");
const path = require("path");

const TEMP_EXTS = [".crdownload", ".part", ".tmp", ".opdownload", ".download"];

class DownloadMonitor {
  constructor(folderGetter, enabledGetter, onUpdate) {
    this.getFolder = folderGetter;
    this.isEnabled = enabledGetter;
    this.onUpdate = onUpdate;
    this._tracked = new Map();
    this._timer = null;
    this._lastSig = "";
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.poll(), 1200);
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  poll() {
    if (!this.isEnabled()) {
      if (this._tracked.size > 0 || this._lastSig !== "disabled") {
        this._tracked.clear();
        this._lastSig = "disabled";
        this.onUpdate({ active: [], completed: [] });
      }
      return;
    }

    const dir = this.getFolder();
    if (!dir || !fs.existsSync(dir)) return;

    const now = Date.now();
    const seen = new Set();
    const active = [];
    const completed = [];

    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isFile()) continue;
        const lower = ent.name.toLowerCase();
        const ext = TEMP_EXTS.find((e) => lower.endsWith(e));
        if (!ext) continue;

        const fullPath = path.join(dir, ent.name);
        let st;
        try {
          st = fs.statSync(fullPath);
        } catch {
          continue;
        }
        if (now - st.mtimeMs > 120000) continue; // ignore old abandoned temp files

        seen.add(fullPath);
        const prev = this._tracked.get(fullPath);
        let speedBps = 0;
        if (prev && now > prev.ts && st.size >= prev.size) {
          speedBps = Math.round(((st.size - prev.size) / (now - prev.ts)) * 1000);
        }
        this._tracked.set(fullPath, {
          name: ent.name.slice(0, ent.name.length - ext.length) || ent.name,
          size: st.size,
          ts: now,
          speedBps,
        });
        active.push({
          id: fullPath,
          name: ent.name.slice(0, ent.name.length - ext.length) || ent.name,
          bytes: st.size,
          speedBps,
        });
      }
    } catch {}

    // Detect completed downloads when temp file disappears and final file exists
    for (const [tempPath, info] of Array.from(this._tracked.entries())) {
      if (!seen.has(tempPath)) {
        this._tracked.delete(tempPath);
        const finalPath = path.join(dir, info.name);
        if (fs.existsSync(finalPath)) {
          let finalSize = info.size;
          try {
            finalSize = fs.statSync(finalPath).size;
          } catch {}
          completed.push({
            id: finalPath,
            name: info.name,
            bytes: finalSize,
            path: finalPath,
            ts: now,
          });
        }
      }
    }

    const sig = JSON.stringify({ active: active.map((a) => [a.name, a.bytes, a.speedBps]), completed: completed.map((c) => c.name) });
    if (sig !== this._lastSig || completed.length > 0) {
      this._lastSig = sig;
      this.onUpdate({ active, completed });
    }
  }
}

module.exports = { DownloadMonitor };
