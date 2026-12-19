"""Standalone Windows native HUD bridge (stdio JSON lines, pure Python stdlib + win_hud)."""

from __future__ import annotations

import ctypes
import datetime
import json
import os
import subprocess
import sys
import threading
import time
from ctypes import wintypes
from pathlib import Path
from typing import Any

from win_hud import (
    NetworkMonitor,
    SystemTelemetry,
    WindowsNotificationMonitor,
    WinPowerWorker,
    get_foreground_app,
    is_top_area_covered,
    list_running_windowed_apps,
    resolve_installed_apps,
    send_media_key,
)

USAGE_FILE = Path.home() / ".dynamic-island" / "app_usage.json"

user32 = ctypes.WinDLL("user32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

WH_MOUSE_LL = 14
WM_LBUTTONDOWN = 0x0201
WM_RBUTTONDOWN = 0x0204
WM_MBUTTONDOWN = 0x0207
HOOKPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)

user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD]
user32.SetWindowsHookExW.restype = wintypes.HANDLE
user32.UnhookWindowsHookEx.argtypes = [wintypes.HANDLE]
user32.UnhookWindowsHookEx.restype = wintypes.BOOL
user32.CallNextHookEx.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
user32.CallNextHookEx.restype = ctypes.c_ssize_t
user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
user32.GetMessageW.restype = ctypes.c_int
user32.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
user32.GetCursorPos.restype = wintypes.BOOL
user32.GetDC.argtypes = [wintypes.HWND]
user32.GetDC.restype = wintypes.HDC
user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
user32.ReleaseDC.restype = ctypes.c_int
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short
gdi32.GetPixel.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi32.GetPixel.restype = wintypes.DWORD
kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
kernel32.GetModuleHandleW.restype = wintypes.HANDLE

_emit_lock = threading.Lock()


def emit(event_type: str, **payload: Any) -> None:
    line = json.dumps({"type": event_type, "ts": time.time(), **payload}, ensure_ascii=False)
    with _emit_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


def open_target_windows(target: str) -> None:
    t = target.replace("\r", "").replace("\n", "").strip()
    if not t or t.startswith("\\\\"):
        return
    if t.lower().endswith("discord\\update.exe") and Path(t).is_file():
        subprocess.Popen([t, "--processStart", "Discord.exe"], shell=False)
        return
    aliases = {
        "explorer": "explorer.exe",
        "files": "explorer.exe",
        "wifi settings": "ms-settings:network-wifi",
        "bluetooth settings": "ms-settings:bluetooth",
        "sound settings": "ms-settings:sound",
        "display settings": "ms-settings:display",
        "settings": "ms-settings:",
        "notepad": "notepad.exe",
        "calc": "calc.exe",
    }
    low = t.lower()
    if low in aliases:
        cmd = aliases[low]
        if cmd.startswith("ms-"):
            os.startfile(cmd)
        else:
            subprocess.Popen([cmd], shell=False)
        return
    if t.lower().startswith(("https://", "ms-settings:", "shell:appsfolder\\")):
        os.startfile(t)
        return
    p = Path(os.path.expandvars(os.path.expanduser(t)))
    if p.is_file() and str(p).lower().endswith(".exe"):
        subprocess.Popen([str(p)], shell=False)
    elif p.exists():
        os.startfile(str(p))


class UsageTracker:
    """Tracks per-app foreground time by day (1d, 7d) and hour (0..23)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._data: dict[str, Any] = {"days": {}}
        self._last_save = 0.0
        self._load()

    def _load(self) -> None:
        try:
            if USAGE_FILE.is_file():
                loaded = json.loads(USAGE_FILE.read_text(encoding="utf-8"))
                if isinstance(loaded, dict) and isinstance(loaded.get("days"), dict):
                    self._data = loaded
        except Exception:
            pass

    def _save(self, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last_save < 15.0:
            return
        self._last_save = now
        try:
            USAGE_FILE.parent.mkdir(parents=True, exist_ok=True)
            # Keep only the latest 14 days
            cutoff = (datetime.date.today() - datetime.timedelta(days=14)).isoformat()
            days = self._data.get("days", {})
            for k in [d for d in days if d < cutoff]:
                days.pop(k, None)
            USAGE_FILE.write_text(json.dumps(self._data), encoding="utf-8")
        except Exception:
            pass

    def tick(self, dt_sec: int = 2) -> None:
        exe, name = get_foreground_app()
        if not exe:
            return
        now = datetime.datetime.now()
        day_key = now.strftime("%Y-%m-%d")
        hour_key = f"{now.hour:02d}"
        app_key = exe.lower()

        with self._lock:
            days = self._data.setdefault("days", {})
            day_obj = days.setdefault(day_key, {"apps": {}, "hours": {}})
            apps_map = day_obj.setdefault("apps", {})
            entry = apps_map.setdefault(app_key, {"name": name, "target": exe, "sec": 0})
            entry["name"] = name
            entry["sec"] = int(entry.get("sec", 0)) + dt_sec

            hours_map = day_obj.setdefault("hours", {})
            h_obj = hours_map.setdefault(hour_key, {"total": 0, "apps": {}})
            h_obj["total"] = int(h_obj.get("total", 0)) + dt_sec
            h_apps = h_obj.setdefault("apps", {})
            h_apps[app_key] = int(h_apps.get(app_key, 0)) + dt_sec
            self._save()

    def summary(self, icon_getter) -> dict[str, Any]:
        today = datetime.date.today()
        today_key = today.isoformat()
        with self._lock:
            days = self._data.get("days", {})
            t_day = days.get(today_key, {"apps": {}, "hours": {}})

            # Today apps
            today_apps = sorted(t_day.get("apps", {}).values(), key=lambda x: x.get("sec", 0), reverse=True)[:12]
            today_hours = [int(t_day.get("hours", {}).get(f"{h:02d}", {}).get("total", 0)) for h in range(24)]

            # Week (last 7 days)
            week_apps_map: dict[str, dict[str, Any]] = {}
            week_daily: list[dict[str, Any]] = []
            for offset in range(6, -1, -1):
                d = today - datetime.timedelta(days=offset)
                dk = d.isoformat()
                d_obj = days.get(dk, {"apps": {}})
                d_total = 0
                for ak, av in d_obj.get("apps", {}).items():
                    sec = int(av.get("sec", 0))
                    d_total += sec
                    cur = week_apps_map.setdefault(ak, {"name": av.get("name", ""), "target": av.get("target", ""), "sec": 0})
                    cur["sec"] += sec
                week_daily.append({"label": d.strftime("%a"), "sec": d_total})

            week_apps = sorted(week_apps_map.values(), key=lambda x: x.get("sec", 0), reverse=True)[:12]

        # Attach cached icons outside lock
        out_today = []
        for a in today_apps:
            out_today.append({**a, "icon": icon_getter(a.get("target", ""))})
        out_week = []
        for a in week_apps:
            out_week.append({**a, "icon": icon_getter(a.get("target", ""))})

        return {
            "today_total": sum(today_hours),
            "today_apps": out_today,
            "today_hours": today_hours,
            "week_total": sum(d["sec"] for d in week_daily),
            "week_apps": out_week,
            "week_daily": week_daily,
        }

    def flush(self) -> None:
        with self._lock:
            self._save(force=True)


class SystemBridge:
    def __init__(self) -> None:
        self.sys_tel = SystemTelemetry()
        self.net_mon = NetworkMonitor()
        self.win_power = WinPowerWorker()
        self.notif_mon = WindowsNotificationMonitor()
        self.usage = UsageTracker()
        self.stop_event = threading.Event()
        self._apps_cache: list[dict[str, str]] | None = None
        self._icon_cache: dict[str, str] = {}
        self._last_top_covered: bool | None = None
        self._last_running_sig: str = ""
        self._picking_color: bool = False

    def get_icon_cached(self, target: str) -> str:
        clean = str(target or "").replace("\r", "").replace("\n", "").strip()
        if not clean or clean.startswith("ms-"):
            return ""
        low = clean.lower()
        if low in self._icon_cache:
            return self._icon_cache[low]
        res = self.win_power.query(f"APP_ICON {clean}")
        ico = res.get("icon", "") if res.get("ok") else ""
        self._icon_cache[low] = ico
        return ico

    def _mouse_hook_thread(self) -> None:
        def proc(nCode, wParam, lParam):
            if nCode >= 0 and wParam in (WM_LBUTTONDOWN, WM_RBUTTONDOWN, WM_MBUTTONDOWN):
                if not self._picking_color:
                    emit("global_mouse_down")
            return user32.CallNextHookEx(None, nCode, wParam, lParam)

        cb = HOOKPROC(proc)
        hook = user32.SetWindowsHookExW(WH_MOUSE_LL, cb, kernel32.GetModuleHandleW(None), 0)
        if not hook:
            return
        msg = wintypes.MSG()
        try:
            while not self.stop_event.is_set():
                ret = user32.GetMessageW(ctypes.byref(msg), None, 0, 0)
                if ret <= 0:
                    break
        finally:
            user32.UnhookWindowsHookEx(hook)

    def _fg_loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                covered = is_top_area_covered()
                if covered != self._last_top_covered:
                    self._last_top_covered = covered
                    emit("fg_state", top_covered=covered)
            except Exception:
                pass
            self.stop_event.wait(0.32)

    def _usage_loop(self) -> None:
        while not self.stop_event.is_set():
            self.usage.tick(2)
            self.stop_event.wait(2.0)

    def _push_running_apps(self, force: bool = False) -> None:
        running = list_running_windowed_apps()
        sig = "|".join(a["id"] for a in running)
        if not force and sig == self._last_running_sig:
            return
        self._last_running_sig = sig
        for a in running:
            a["icon"] = self.get_icon_cached(a["target"])
        emit("running_apps", apps=running)

    def _resolve_media_app_icon(self, app_aumid: str) -> str:
        raw = str(app_aumid or "").strip().lower()
        if not raw:
            return ""
        # Match against running windowed apps or installed apps first
        for a in list_running_windowed_apps() + self.get_apps():
            name = a.get("name", "").lower()
            tgt = a.get("target", "")
            if not tgt:
                continue
            base = os.path.splitext(os.path.basename(tgt))[0].lower()
            if (base and base in raw) or (name and name in raw):
                ico = self.get_icon_cached(tgt)
                if ico:
                    return ico
        return ""

    def push_hud(self) -> None:
        try:
            sys_data = self.sys_tel.read()
            net_data = self.net_mon.read()
            ps_data = self.win_power.query("STATE")
            if isinstance(ps_data, dict) and ps_data.get("app"):
                ps_data["app_icon"] = self._resolve_media_app_icon(ps_data.get("app", ""))
            new_notifs, init_hist = self.notif_mon.poll()
            if init_hist:
                emit("notif_history", items=init_hist)
            if new_notifs:
                enriched = []
                for nf in new_notifs:
                    item = dict(nf)
                    if not item.get("app_icon"):
                        item["app_icon"] = self._resolve_media_app_icon(item.get("app", ""))
                    enriched.append(item)
                ps_data = dict(ps_data or {})
                ps_data["notifs"] = enriched
                ps_data["notif_status"] = "ok"
            emit("system_hud", sys=sys_data, net=net_data, media=ps_data)
            self._push_running_apps()
        except Exception:
            pass

    def _hud_loop(self) -> None:
        tick = 0
        while not self.stop_event.is_set():
            self.push_hud()
            if tick % 3 == 0:
                emit("app_usage", usage=self.usage.summary(self.get_icon_cached))
            tick += 1
            self.stop_event.wait(1.6)

    def get_apps(self) -> list[dict[str, str]]:
        if self._apps_cache is not None:
            return self._apps_cache
        apps = resolve_installed_apps()
        for app in apps:
            app["icon"] = self.get_icon_cached(app.get("target", ""))
        self._apps_cache = apps
        return apps

    def handle_cmd(self, msg: dict[str, Any]) -> None:
        action = msg.get("action")
        if action == "get_state":
            emit("apps_list", apps=self.get_apps())
            self._push_running_apps(force=True)
            emit("app_usage", usage=self.usage.summary(self.get_icon_cached))
            _, init_hist = self.notif_mon.poll()
            if init_hist:
                emit("notif_history", items=init_hist)
            self.push_hud()
        elif action == "get_usage":
            emit("app_usage", usage=self.usage.summary(self.get_icon_cached))
        elif action == "media_key":
            send_media_key(str(msg.get("key") or ""))
            time.sleep(0.15)
            self.push_hud()
        elif action == "set_volume":
            vol = max(0, min(100, int(msg.get("volume", 50))))
            self.win_power.query(f"VOL_SET {vol}")
            self.push_hud()
        elif action == "toggle_mute":
            self.win_power.query("VOL_MUTE")
            self.push_hud()
        elif action == "set_brightness":
            bright = max(5, min(100, int(msg.get("brightness", 80))))
            self.win_power.query(f"BRIGHT_SET {bright}")
            self.push_hud()
        elif action == "open_app":
            open_target_windows(str(msg.get("target") or ""))
        elif action == "get_app_icon":
            tgt = str(msg.get("target") or "")
            emit("app_icon", target=tgt, icon=self.get_icon_cached(tgt))
        elif action == "get_app_icons_batch":
            targets = msg.get("targets") or []
            icons: dict[str, str] = {}
            for t in targets[:25]:
                tgt = str(t or "")
                if tgt:
                    ico = self.get_icon_cached(tgt)
                    if ico:
                        icons[tgt] = ico
            emit("app_icons_batch", icons=icons)
        elif action == "get_start_apps":
            res = self.win_power.query("START_APPS")
            raw_apps = res.get("apps") or []
            seen: set[str] = set()
            clean: list[dict[str, str]] = []
            for item in raw_apps:
                if not isinstance(item, dict):
                    continue
                nm = str(item.get("name") or "").strip()
                aid = str(item.get("appid") or "").strip()
                if not nm or not aid:
                    continue
                key = nm.lower()
                if key in seen:
                    continue
                seen.add(key)
                clean.append({
                    "id": "start-" + aid[:48],
                    "name": nm,
                    "target": aid if aid.startswith(("http", "ms-")) else f"shell:AppsFolder\\{aid}",
                })
            emit("start_apps", apps=clean)
        elif action == "pick_screen_color":
            field = str(msg.get("field") or "").strip()
            if field in ("lightColor", "bgColor", "cardColor", "textColor", "accentColor"):
                threading.Thread(target=self._pick_screen_color_worker, args=(field,), daemon=True).start()

    def _pick_screen_color_worker(self, field: str) -> None:
        self._picking_color = True
        try:
            # Wait for initial button click release + small settle delay
            deadline = time.monotonic() + 20.0
            while time.monotonic() < deadline and (user32.GetAsyncKeyState(0x01) & 0x8000):
                time.sleep(0.015)
            time.sleep(0.08)
            while time.monotonic() < deadline and not self.stop_event.is_set():
                if (user32.GetAsyncKeyState(0x1B) & 0x8000) or (user32.GetAsyncKeyState(0x02) & 0x8000):
                    emit("screen_color_picked", field=field, color="", cancelled=True)
                    return
                if user32.GetAsyncKeyState(0x01) & 0x8000:
                    pt = wintypes.POINT()
                    if user32.GetCursorPos(ctypes.byref(pt)):
                        hdc = user32.GetDC(0)
                        try:
                            bgr = gdi32.GetPixel(hdc, pt.x, pt.y)
                        finally:
                            user32.ReleaseDC(0, hdc)
                        if bgr != 0xFFFFFFFF:
                            r = bgr & 0xFF
                            g = (bgr >> 8) & 0xFF
                            b = (bgr >> 16) & 0xFF
                            emit("screen_color_picked", field=field, color=f"#{r:02x}{g:02x}{b:02x}")
                            return
                time.sleep(0.015)
            emit("screen_color_picked", field=field, color="", cancelled=True)
        finally:
            time.sleep(0.15)
            self._picking_color = False

    def run(self) -> None:
        threading.Thread(target=self._mouse_hook_thread, daemon=True).start()
        threading.Thread(target=self._fg_loop, daemon=True).start()
        threading.Thread(target=self._usage_loop, daemon=True).start()
        threading.Thread(target=self._hud_loop, daemon=True).start()
        emit("bridge_ready")
        try:
            for raw in sys.stdin:
                line = raw.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                    if isinstance(msg, dict):
                        self.handle_cmd(msg)
                except Exception:
                    pass
        finally:
            self.stop_event.set()
            self.usage.flush()
            self.win_power.close()


if __name__ == "__main__":
    SystemBridge().run()
