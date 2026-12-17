# Windows Dynamic Island

A sleek, Apple-inspired **Dynamic Island** for **Windows 10 & Windows 11**, built with Electron and a native Python/Win32 system bridge.

![Dynamic Island Apps Dock](assets/screenshots/apps-dock.png)

## Highlights & Features

- **Interactive Cartoon Eyes & Auto-Hide**: Expressive eyes follow your mouse cursor, react to events, and auto-hide smoothly when a maximized window covers the top edge (move cursor to the top center to reveal).
- **Live Running App Logos**: Shows icons of active apps (including **WhatsApp**, **Telegram**, browsers, VS Code, etc.) right in the compact pill.
- **Searchable App Dock & Drag-and-Drop Pinning**:
  - Search any installed Windows / Microsoft Store app by name (`+ Search & Pin App`) and pin/unpin with one click.
  - Drag and drop any `.exe` or `.lnk` shortcut directly onto the Island to pin it.
- **Color Studio & Screen Eyedropper**:
  - Auto **Dark + Cherry Red** / **Light + Cherry Red** synced with Windows theme.
  - Dedicated **Color** tab inside the Island (`More → Color`) and in **Settings → Appearance** with preset swatches and **Drop BG / Drop Accent** screen eyedroppers (`EyeDropper` API) to pick any color from your screen.
- **Music & Media Controls**: Real-time Windows SMTC integration (YouTube, Spotify, Media Player) with album art/source logo, play/pause, next/prev, volume, and brightness sliders.
- **App Usage Analytics**: Daily (1D), Weekly (7D), and Hourly app screen-time tracking with an interactive bar chart.
- **System, Network & Weather HUD**: Live CPU, RAM, GPU, Disk, Wi-Fi speed graph, battery alerts, and local weather.
- **Timers, Stopwatch, Clipboard, Notifications & File Shelf**: Multi-timers, searchable clipboard history, Windows notification center mirror, download monitor, and drag-and-drop file shelf + scratchpad.
- **Security Hardened**: Strict CSP, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `shell=False` process spawning, and IPC action allowlisting.

---

## Screenshots

| Compact Pill | Music & Brightness Controls |
| :---: | :---: |
| ![Compact Pill](assets/screenshots/compact-pill.png) | ![Music Controls](assets/screenshots/music-controls.png) |

| Color Studio & Screen Dropper | App Usage Analytics (1D / 7D / Hourly) |
| :---: | :---: |
| ![Color Studio](assets/screenshots/color-studio.png) | ![Usage Analytics](assets/screenshots/usage-analytics.png) |

| Apps & Quick Actions | Search & Pin Any Windows App |
| :---: | :---: |
| ![Apps Dock](assets/screenshots/apps-dock.png) | ![App Search](assets/screenshots/app-search.jpg) |

---

## Easy Installation (Windows 10 / 11)

### Prerequisites
1. **[Node.js (LTS)](https://nodejs.org/)**
2. **[Python 3.10+](https://www.python.org/)** (checked "Add Python to PATH" during install)

### Option 1: One-Click Setup (Recommended)
1. Download or clone this repository:
   ```powershell
   git clone https://github.com/TasinurRahman/windows-dynamic-island.git
   cd windows-dynamic-island
   ```
2. Double-click **`Setup-Dynamic-Island.bat`** (or run it in terminal):
   ```powershell
   .\Setup-Dynamic-Island.bat
   ```
   This automatically installs dependencies, enables Windows startup auto-launch, and starts the Dynamic Island.

### Option 2: Manual Terminal Commands
```powershell
git clone https://github.com/TasinurRahman/windows-dynamic-island.git
cd windows-dynamic-island
npm install
npm start
```

To enable auto-start on Windows boot:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Enable-AutoStart.ps1
```

To stop Dynamic Island anytime:
```powershell
.\Stop-Dynamic-Island.bat
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Alt + Space` | Expand / Collapse Dynamic Island |
| `Ctrl + Alt + M` | Open Music Controls |
| `Ctrl + Alt + T` | Open Timer & Stopwatch |
| `Ctrl + Alt + S` | Open System Monitor |
| `Ctrl + Alt + H` | Hide / Show Dynamic Island |
