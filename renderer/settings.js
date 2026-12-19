const toast = document.getElementById("save-toast");
let toastTimer = null;
function showSaved(msg = "Saved") {
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${btn.dataset.page}`));
  });
});

let settings = {};
let themes = {};

const MODULE_LABELS = {
  music: ["Music & Video Player", "Media controls, video/app logos & album art"],
  battery: ["Battery Monitor", "Charging, discharging, and low battery alerts"],
  network: ["Network Monitor", "Wi-Fi SSID, signal, and live bandwidth"],
  system: ["System Monitor", "CPU, RAM, GPU, and Disk usage"],
  notifications: ["Notification Center", "Incoming Windows toast mirror"],
  downloads: ["Download Manager", "Active transfers in Downloads folder"],
  weather: ["Weather Widget", "Temperature, humidity, and wind"],
  timer: ["Clock & Timers", "Countdown, multiple timers, and stopwatch"],
  clipboard: ["Clipboard Manager", "Searchable clipboard history"],
  apps: ["App Dock", "Quick launch installed Windows apps"],
};

async function savePatch(patch) {
  settings = await window.islandAPI.saveSettings(patch);
  showSaved();
}

const COLOR_PRESETS = [
  { name: "Cherry Red", accent: "#ff1e4d", bg: "#050507" },
  { name: "Sky Cyan", accent: "#38bdf8", bg: "#060b14" },
  { name: "Neon Purple", accent: "#a855f7", bg: "#0b0714" },
  { name: "Emerald", accent: "#34d399", bg: "#05110c" },
  { name: "Sunset", accent: "#f97316", bg: "#140905" },
  { name: "Solar Gold", accent: "#eab308", bg: "#120f05" },
  { name: "Hot Pink", accent: "#ec4899", bg: "#14060e" },
  { name: "Frost White", accent: "#ff1e4d", bg: "#f8fafc" },
];

function renderColorPresets() {
  const wrap = document.getElementById("color-presets");
  if (!wrap) return;
  wrap.innerHTML = "";
  for (const p of COLOR_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = p.name;
    btn.style.cssText = `width:22px;height:22px;border-radius:50%;border:2px solid ${
      settings.theme === "custom" && settings.accentColor === p.accent && settings.bgColor === p.bg
        ? "#ffffff"
        : "rgba(255,255,255,0.2)"
    };background:linear-gradient(135deg, ${p.bg} 45%, ${p.accent} 45%);cursor:pointer;padding:0;`;
    btn.addEventListener("click", async () => {
      document.getElementById("s-bgColor").value = p.bg;
      document.getElementById("s-accentColor").value = p.accent;
      await savePatch({ theme: "custom", bgColor: p.bg, accentColor: p.accent });
      renderThemes();
      renderColorPresets();
    });
    wrap.appendChild(btn);
  }
}

function renderThemes() {
  const grid = document.getElementById("themes-grid");
  grid.innerHTML = "";
  for (const [id, t] of Object.entries(themes)) {
    const card = document.createElement("div");
    card.className = "theme-card" + (settings.theme === id ? " active" : "");
    card.innerHTML = `
      <div class="theme-preview" style="background:${t.bg};color:${t.text};border-color:${t.border}">
        <span style="width:8px;height:8px;border-radius:50%;background:${t.accent}"></span>
        <span>12:00</span>
      </div>
      <div class="theme-name">${t.name}</div>
    `;
    card.onclick = async () => {
      await savePatch({ theme: id });
      renderThemes();
    };
    grid.appendChild(card);
  }
}

function renderModules() {
  const card = document.getElementById("modules-card");
  card.innerHTML = "";
  const mods = settings.modules || {};
  for (const [k, [title, desc]] of Object.entries(MODULE_LABELS)) {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `<div class="row-info"><strong>${title}</strong><span>${desc}</span></div>`;
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = mods[k] !== false;
    chk.onchange = () => savePatch({ modules: { [k]: chk.checked } });
    row.appendChild(chk);
    card.appendChild(row);
  }
}

function populateFields() {
  for (const k of ["startWithWindows", "soundEffects", "autoExpandMusic"]) {
    const el = document.getElementById(`s-${k}`);
    if (el) el.checked = !!settings[k];
  }
  for (const k of [
    "notificationDurationSec",
    "weatherCity",
    "downloadsFolder",
    "lightingMode",
    "islandPosition",
    "topOffset",
    "cornerRadius",
    "shadowIntensity",
    "fontSize",
    "bgColor",
    "lightColor",
    "cardColor",
    "textColor",
    "transparency",
    "animationSpeed",
    "animationIntensity",
  ]) {
    const el = document.getElementById(`s-${k}`);
    if (el && settings[k] !== undefined) el.value = settings[k];
  }

  const priv = settings.privacy || {};
  document.getElementById("p-clipboardMonitoring").checked = priv.clipboardMonitoring !== false;
  document.getElementById("p-clipboardLimit").value = priv.clipboardLimit || 25;
  document.getElementById("p-notificationIntegration").checked = priv.notificationIntegration !== false;
  document.getElementById("p-downloadMonitoring").checked = priv.downloadMonitoring !== false;

  const sc = settings.shortcuts || {};
  for (const k of ["toggleIsland", "openMusic", "openTimer", "openSystem", "hideIsland"]) {
    const el = document.getElementById(`sc-${k}`);
    if (el) el.value = sc[k] || "";
  }

  renderThemes();
  renderColorPresets();
  renderModules();
}

function bindLiveInputs() {
  for (const k of ["startWithWindows", "soundEffects", "autoExpandMusic"]) {
    document.getElementById(`s-${k}`).addEventListener("change", (e) => savePatch({ [k]: e.target.checked }));
  }
  for (const k of [
    "notificationDurationSec",
    "weatherCity",
    "downloadsFolder",
    "lightingMode",
    "islandPosition",
    "topOffset",
    "cornerRadius",
    "shadowIntensity",
    "fontSize",
    "bgColor",
    "lightColor",
    "cardColor",
    "textColor",
    "transparency",
    "animationSpeed",
    "animationIntensity",
  ]) {
    const el = document.getElementById(`s-${k}`);
    if (!el) continue;
    const ev = el.tagName === "INPUT" && el.type === "text" ? "change" : "input";
    el.addEventListener(ev, async () => {
      const val = el.type === "range" || el.type === "number" ? parseFloat(el.value) : el.value;
      if (k === "bgColor" || k === "lightColor" || k === "cardColor" || k === "textColor") {
        const patch = { theme: "custom", [k]: val };
        if (k === "lightColor") patch.accentColor = val;
        await savePatch(patch);
        renderThemes();
        renderColorPresets();
      } else {
        savePatch({ [k]: val });
      }
    });
  }

  function pickScreenColor(field) {
    showSaved("Click anywhere on screen...");
    window.islandAPI.sendBridge({ action: "pick_screen_color", field });
  }
  document.getElementById("btn-eyedrop-light")?.addEventListener("click", () => pickScreenColor("lightColor"));
  document.getElementById("btn-eyedrop-bg")?.addEventListener("click", () => pickScreenColor("bgColor"));
  document.getElementById("btn-eyedrop-card")?.addEventListener("click", () => pickScreenColor("cardColor"));
  document.getElementById("btn-eyedrop-text")?.addEventListener("click", () => pickScreenColor("textColor"));

  window.islandAPI.onBridgeEvent((evt) => {
    if (evt?.type === "screen_color_picked") {
      if (evt.color && evt.field) {
        const el = document.getElementById(`s-${evt.field}`);
        if (el) el.value = evt.color;
        settings = { ...settings, theme: "custom", [evt.field]: evt.color };
        renderThemes();
        renderColorPresets();
        showSaved(`Picked ${evt.color}`);
      } else if (evt.cancelled) {
        showSaved("Dropper cancelled");
      }
    }
  });

  for (const k of ["clipboardMonitoring", "notificationIntegration", "downloadMonitoring"]) {
    document.getElementById(`p-${k}`).addEventListener("change", (e) => savePatch({ privacy: { [k]: e.target.checked } }));
  }
  document.getElementById("p-clipboardLimit").addEventListener("change", (e) =>
    savePatch({ privacy: { clipboardLimit: parseInt(e.target.value, 10) || 25 } })
  );
  document.getElementById("btn-wipe-clip").addEventListener("click", async () => {
    await window.islandAPI.wipeClipboard();
    showSaved("Clipboard Wiped");
  });

  for (const k of ["toggleIsland", "openMusic", "openTimer", "openSystem", "hideIsland"]) {
    document.getElementById(`sc-${k}`).addEventListener("change", (e) =>
      savePatch({ shortcuts: { [k]: e.target.value.trim() } })
    );
  }

  document.getElementById("btn-restore-apps")?.addEventListener("click", async () => {
    settings = await window.islandAPI.restoreDefaultApps();
    showSaved("Default Apps Restored");
  });

  document.getElementById("btn-reset-all").addEventListener("click", async () => {
    settings = await window.islandAPI.resetSettings();
    populateFields();
    renderColorPresets();
    showSaved("Reset to Defaults");
  });
}

window.islandAPI.getSettings().then((res) => {
  settings = res.settings || {};
  themes = res.themes || {};
  populateFields();
  bindLiveInputs();
});
