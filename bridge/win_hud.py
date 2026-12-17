"""Windows native telemetry, network, WinRT media/notifications, and SAPI speech helpers."""

from __future__ import annotations

import base64
import ctypes
import datetime
import io
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
import wave
import xml.etree.ElementTree as ET
from ctypes import wintypes
from pathlib import Path
from typing import Any

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
user32 = ctypes.WinDLL("user32", use_last_error=True)
iphlpapi = ctypes.WinDLL("iphlpapi", use_last_error=True)
pdh = ctypes.WinDLL("pdh", use_last_error=True)


class FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", wintypes.DWORD),
        ("dwMemoryLoad", wintypes.DWORD),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("sullAvailExtendedVirtual", ctypes.c_uint64),
    ]


class SYSTEM_POWER_STATUS(ctypes.Structure):
    _fields_ = [
        ("ACLineStatus", ctypes.c_byte),
        ("BatteryFlag", ctypes.c_byte),
        ("BatteryLifePercent", ctypes.c_byte),
        ("SystemStatusFlag", ctypes.c_byte),
        ("BatteryLifeTime", wintypes.DWORD),
        ("BatteryFullLifeTime", wintypes.DWORD),
    ]


class MIB_IFROW(ctypes.Structure):
    _fields_ = [
        ("wszName", wintypes.WCHAR * 256),
        ("dwIndex", wintypes.DWORD),
        ("dwType", wintypes.DWORD),
        ("dwMtu", wintypes.DWORD),
        ("dwSpeed", wintypes.DWORD),
        ("dwPhysAddrLen", wintypes.DWORD),
        ("bPhysAddr", ctypes.c_ubyte * 8),
        ("dwAdminStatus", wintypes.DWORD),
        ("dwOperStatus", wintypes.DWORD),
        ("dwLastChange", wintypes.DWORD),
        ("dwInOctets", wintypes.DWORD),
        ("dwInUcastPkts", wintypes.DWORD),
        ("dwInNUcastPkts", wintypes.DWORD),
        ("dwInDiscards", wintypes.DWORD),
        ("dwInErrors", wintypes.DWORD),
        ("dwInUnknownProtos", wintypes.DWORD),
        ("dwOutOctets", wintypes.DWORD),
        ("dwOutUcastPkts", wintypes.DWORD),
        ("dwOutNUcastPkts", wintypes.DWORD),
        ("dwOutDiscards", wintypes.DWORD),
        ("dwOutErrors", wintypes.DWORD),
        ("dwOutQLen", wintypes.DWORD),
        ("dwDescrLen", wintypes.DWORD),
        ("bDescr", ctypes.c_ubyte * 256),
    ]


class PDH_FMT_COUNTERVALUE(ctypes.Structure):
    class _U(ctypes.Union):
        _fields_ = [
            ("longValue", ctypes.c_long),
            ("doubleValue", ctypes.c_double),
            ("largeValue", ctypes.c_int64),
            ("AnsiStringValue", ctypes.c_char_p),
            ("WideStringValue", ctypes.c_wchar_p),
        ]

    _fields_ = [("CStatus", wintypes.DWORD), ("u", _U)]


def _ft_to_int(ft: FILETIME) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime


class GpuMonitor:
    """Lightweight PDH 3D GPU engine utilization reader."""

    def __init__(self) -> None:
        self._query = wintypes.HANDLE()
        self._counter = wintypes.HANDLE()
        self._ready = False
        try:
            pdh.PdhOpenQueryW.argtypes = [wintypes.LPCWSTR, ctypes.c_size_t, ctypes.POINTER(wintypes.HANDLE)]
            pdh.PdhOpenQueryW.restype = ctypes.c_long
            pdh.PdhAddEnglishCounterW.argtypes = [wintypes.HANDLE, wintypes.LPCWSTR, ctypes.c_size_t, ctypes.POINTER(wintypes.HANDLE)]
            pdh.PdhAddEnglishCounterW.restype = ctypes.c_long
            pdh.PdhCollectQueryData.argtypes = [wintypes.HANDLE]
            pdh.PdhCollectQueryData.restype = ctypes.c_long
            pdh.PdhGetFormattedCounterValue.argtypes = [
                wintypes.HANDLE,
                wintypes.DWORD,
                ctypes.POINTER(wintypes.DWORD),
                ctypes.POINTER(PDH_FMT_COUNTERVALUE),
            ]
            pdh.PdhGetFormattedCounterValue.restype = ctypes.c_long

            if pdh.PdhOpenQueryW(None, 0, ctypes.byref(self._query)) == 0:
                path = r"\GPU Engine(*engtype_3D)\Utilization Percentage"
                if pdh.PdhAddEnglishCounterW(self._query, path, 0, ctypes.byref(self._counter)) == 0:
                    pdh.PdhCollectQueryData(self._query)
                    self._ready = True
        except Exception:
            self._ready = False

    def read(self) -> float | None:
        if not self._ready:
            return None
        try:
            if pdh.PdhCollectQueryData(self._query) != 0:
                return None
            val = PDH_FMT_COUNTERVALUE()
            ctype = wintypes.DWORD()
            # PDH_FMT_DOUBLE = 0x00000200
            if pdh.PdhGetFormattedCounterValue(self._counter, 0x00000200, ctypes.byref(ctype), ctypes.byref(val)) == 0:
                return round(max(0.0, min(100.0, float(val.u.doubleValue))), 1)
        except Exception:
            pass
        return None


class SystemTelemetry:
    def __init__(self) -> None:
        self._prev_idle = 0
        self._prev_kernel = 0
        self._prev_user = 0
        self._sample_times()
        self._gpu = GpuMonitor()

    def _sample_times(self) -> tuple[int, int, int]:
        idle, kernel, user = FILETIME(), FILETIME(), FILETIME()
        kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user))
        return _ft_to_int(idle), _ft_to_int(kernel), _ft_to_int(user)

    def cpu_percent(self) -> float:
        idle, kernel, user = self._sample_times()
        d_idle = idle - self._prev_idle
        d_kernel = kernel - self._prev_kernel
        d_user = user - self._prev_user
        self._prev_idle, self._prev_kernel, self._prev_user = idle, kernel, user
        total = d_kernel + d_user
        if total <= 0:
            return 0.0
        busy = max(0, total - d_idle)
        return round(min(100.0, (busy / total) * 100.0), 1)

    def read(self) -> dict[str, Any]:
        mem = MEMORYSTATUSEX()
        mem.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        kernel32.GlobalMemoryStatusEx(ctypes.byref(mem))
        total_gb = round(mem.ullTotalPhys / (1024**3), 1)
        used_gb = round((mem.ullTotalPhys - mem.ullAvailPhys) / (1024**3), 1)

        pwr = SYSTEM_POWER_STATUS()
        kernel32.GetSystemPowerStatus(ctypes.byref(pwr))
        has_battery = (pwr.BatteryFlag & 128) == 0 and pwr.BatteryLifePercent <= 100
        bat_pct = int(pwr.BatteryLifePercent) if has_battery else None
        charging = pwr.ACLineStatus == 1
        life_s = int(pwr.BatteryLifeTime) if has_battery and pwr.BatteryLifeTime not in (0xFFFFFFFF, 0) else None

        disk_pct = None
        disk_free_gb = None
        try:
            d_total, d_used, d_free = shutil.disk_usage(os.environ.get("SystemDrive", "C:") + "\\")
            disk_pct = round((d_used / d_total) * 100.0, 1)
            disk_free_gb = round(d_free / (1024**3), 1)
        except Exception:
            pass

        fg_title = ""
        try:
            hwnd = user32.GetForegroundWindow()
            if hwnd:
                buf = ctypes.create_unicode_buffer(256)
                user32.GetWindowTextW(hwnd, buf, 256)
                fg_title = buf.value.strip()
        except Exception:
            pass

        return {
            "cpu": self.cpu_percent(),
            "ram_pct": int(mem.dwMemoryLoad),
            "ram_used_gb": used_gb,
            "ram_total_gb": total_gb,
            "gpu": self._gpu.read(),
            "disk_pct": disk_pct,
            "disk_free_gb": disk_free_gb,
            "has_battery": has_battery,
            "battery_pct": bat_pct,
            "charging": charging,
            "battery_remaining_s": life_s,
            "foreground_title": fg_title,
        }


def is_top_area_covered() -> bool:
    """True when a maximized or fullscreen non-desktop window covers the top bar."""
    try:
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return False
        cls_buf = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(hwnd, cls_buf, 64)
        cls_name = cls_buf.value
        if cls_name in ("Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "NotifyIconOverflowWindow"):
            return False
        if bool(user32.IsZoomed(hwnd)):
            return True
        rect = wintypes.RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            return False
        sw = user32.GetSystemMetrics(0)
        sh = user32.GetSystemMetrics(1)
        width = rect.right - rect.left
        height = rect.bottom - rect.top
        # Fullscreen or near-maximized window touching the top edge
        if rect.top <= 10 and width >= int(sw * 0.78) and height >= int(sh * 0.72):
            return True
        return False
    except Exception:
        return False


_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD

_WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.EnumWindows.argtypes = [_WNDENUMPROC, wintypes.LPARAM]
user32.EnumWindows.restype = wintypes.BOOL
user32.EnumChildWindows.argtypes = [wintypes.HWND, _WNDENUMPROC, wintypes.LPARAM]
user32.EnumChildWindows.restype = wintypes.BOOL
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetWindowLongW.restype = ctypes.c_long

_TH32CS_SNAPPROCESS = 0x00000002


class PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [
        ("dwSize", wintypes.DWORD),
        ("cntUsage", wintypes.DWORD),
        ("th32ProcessID", wintypes.DWORD),
        ("th32DefaultHeapID", ctypes.c_size_t),
        ("th32ModuleID", wintypes.DWORD),
        ("cntThreads", wintypes.DWORD),
        ("th32ParentProcessID", wintypes.DWORD),
        ("pcPriClassBase", ctypes.c_long),
        ("dwFlags", wintypes.DWORD),
        ("szExeFile", wintypes.WCHAR * 260),
    ]


kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
kernel32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
kernel32.Process32FirstW.restype = wintypes.BOOL
kernel32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
kernel32.Process32NextW.restype = wintypes.BOOL

_IGNORED_EXES = {
    "applicationframehost.exe",
    "shellexperiencehost.exe",
    "searchhost.exe",
    "startmenuexperiencehost.exe",
    "textinputhost.exe",
    "lockapp.exe",
    "systemsettings.exe",
    "idle",
}

_TRAY_USER_APPS = {
    "telegram.exe": "Telegram",
    "whatsapp.root.exe": "WhatsApp",
    "whatsapp.exe": "WhatsApp",
    "discord.exe": "Discord",
    "spotify.exe": "Spotify",
    "slack.exe": "Slack",
}


def _exe_for_hwnd(hwnd: int) -> str:
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return ""
    hproc = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
    if not hproc:
        return ""
    try:
        size = wintypes.DWORD(512)
        buf = ctypes.create_unicode_buffer(512)
        if kernel32.QueryFullProcessImageNameW(hproc, 0, buf, ctypes.byref(size)):
            return buf.value
        return ""
    finally:
        kernel32.CloseHandle(hproc)


def get_foreground_app() -> tuple[str, str]:
    """Return (exe_path, friendly_name) of the current foreground window."""
    try:
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return "", ""
        cls_buf = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(hwnd, cls_buf, 64)
        if cls_buf.value in ("Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
            return "", ""
        exe = _exe_for_hwnd(hwnd)
        if not exe:
            return "", ""
        base = os.path.basename(exe)
        if base.lower() in _IGNORED_EXES:
            return "", ""
        # Skip our own Dynamic Island overlay
        if base.lower() == "electron.exe" and "dynamic-island" in exe.lower():
            return "", ""
        name = os.path.splitext(base)[0]
        return exe, name
    except Exception:
        return "", ""


def _friendly_app_name(exe_path: str) -> str:
    base = os.path.splitext(os.path.basename(exe_path))[0]
    low = base.lower()
    if low.startswith("whatsapp"):
        return "WhatsApp"
    if low == "telegram":
        return "Telegram"
    if low == "code":
        return "VS Code"
    return base


def _resolve_uwp_child_exe(parent_hwnd: int) -> str:
    parent_pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(parent_hwnd, ctypes.byref(parent_pid))
    found = [""]

    def child_cb(ch, _lp):
        cpid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(ch, ctypes.byref(cpid))
        if cpid.value and cpid.value != parent_pid.value:
            cexe = _exe_for_hwnd(ch)
            if cexe and os.path.basename(cexe).lower() not in _IGNORED_EXES:
                found[0] = cexe
                return False
        return True

    user32.EnumChildWindows(parent_hwnd, _WNDENUMPROC(child_cb), 0)
    return found[0]


def list_running_windowed_apps() -> list[dict[str, str]]:
    """Return unique visible windowed apps + running tray messenger/media apps (Telegram, WhatsApp, Discord, Spotify)."""
    seen: set[str] = set()
    apps: list[dict[str, str]] = []

    def add_exe(exe: str) -> None:
        low = exe.lower()
        base = os.path.basename(low)
        if base in _IGNORED_EXES:
            return
        if base == "electron.exe" and "dynamic-island" in low:
            return
        key = _friendly_app_name(exe).lower()
        if key not in seen:
            seen.add(key)
            apps.append({
                "id": key,
                "name": _friendly_app_name(exe),
                "target": exe,
            })

    def cb(hwnd, _lparam):
        try:
            if not user32.IsWindowVisible(hwnd):
                return True
            ex_style = user32.GetWindowLongW(hwnd, -20)
            if (ex_style & 0x80) and not (ex_style & 0x40000):
                return True
            buf = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, buf, 256)
            if not buf.value.strip():
                return True
            exe = _exe_for_hwnd(hwnd)
            if not exe:
                return True
            if os.path.basename(exe).lower() == "applicationframehost.exe":
                child_exe = _resolve_uwp_child_exe(hwnd)
                if child_exe:
                    exe = child_exe
                else:
                    return True
            add_exe(exe)
        except Exception:
            pass
        return True

    user32.EnumWindows(_WNDENUMPROC(cb), 0)

    # Also detect tray-minimized communication/media apps (e.g. Telegram, WhatsApp)
    snap = kernel32.CreateToolhelp32Snapshot(_TH32CS_SNAPPROCESS, 0)
    if snap and snap != wintypes.HANDLE(-1).value:
        try:
            pe = PROCESSENTRY32W()
            pe.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            if kernel32.Process32FirstW(snap, ctypes.byref(pe)):
                while True:
                    bname = pe.szExeFile.lower()
                    if bname in _TRAY_USER_APPS:
                        hproc = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pe.th32ProcessID)
                        if hproc:
                            try:
                                sz = wintypes.DWORD(512)
                                eb = ctypes.create_unicode_buffer(512)
                                if kernel32.QueryFullProcessImageNameW(hproc, 0, eb, ctypes.byref(sz)):
                                    add_exe(eb.value)
                            finally:
                                kernel32.CloseHandle(hproc)
                    if not kernel32.Process32NextW(snap, ctypes.byref(pe)):
                        break
        finally:
            kernel32.CloseHandle(snap)

    return apps[:10]


class WindowsNotificationMonitor:
    """Reads all Windows 10/11 toast notifications from wpndatabase.db safely."""

    def __init__(self) -> None:
        self._db_src = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db")
        self._tmp_dir = tempfile.mkdtemp(prefix="di_wpn_")
        self._last_id = 0
        self._initialized = False

    def _friendly_app(self, primary_id: str) -> str:
        raw = str(primary_id or "").strip()
        if not raw:
            return "Windows"
        if "!" in raw:
            raw = raw.split("!")[-1]
        if "." in raw:
            parts = [p for p in raw.split(".") if p and p.lower() not in ("app", "electron", "com", "microsoft")]
            if parts:
                raw = parts[-1]
        raw = raw.split("_")[0]
        return raw[:24] or "Windows"

    def _parse_payload(self, payload: bytes | str | None) -> tuple[str, str]:
        if not payload:
            return "", ""
        try:
            text = payload.decode("utf-8", errors="replace") if isinstance(payload, bytes) else str(payload)
            root = ET.fromstring(text)
            texts = ["".join(el.itertext()).strip() for el in root.findall(".//text")]
            texts = [t for t in texts if t]
            title = texts[0] if len(texts) >= 1 else ""
            body = " • ".join(texts[1:3]) if len(texts) >= 2 else ""
            return title, body
        except Exception:
            return "", ""

    def poll(self) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Returns (new_notifications, initial_history_if_first_run)."""
        if not os.path.isfile(self._db_src):
            return [], []
        tmp_db = os.path.join(self._tmp_dir, "wpndatabase.db")
        try:
            shutil.copy2(self._db_src, tmp_db)
            for suffix in ("-wal", "-shm"):
                src_ext = self._db_src + suffix
                dst_ext = tmp_db + suffix
                if os.path.isfile(src_ext):
                    shutil.copy2(src_ext, dst_ext)
                elif os.path.isfile(dst_ext):
                    os.remove(dst_ext)
        except Exception:
            return [], []

        new_items: list[dict[str, Any]] = []
        history_items: list[dict[str, Any]] = []
        try:
            con = sqlite3.connect(tmp_db, timeout=1.0)
            cur = con.cursor()
            if not self._initialized:
                rows = cur.execute(
                    "SELECT n.Id, n.ArrivalTime, h.PrimaryId, n.Payload "
                    "FROM Notification n LEFT JOIN NotificationHandler h ON n.HandlerId = h.RecordId "
                    "WHERE n.Type = 'toast' ORDER BY n.Id DESC LIMIT 20"
                ).fetchall()
                max_row = cur.execute("SELECT COALESCE(MAX(Id), 0) FROM Notification").fetchone()
                self._last_id = int(max_row[0]) if max_row else 0
                self._initialized = True
                for nid, arr, pid, payload in rows:
                    title, body = self._parse_payload(payload)
                    if not (title or body):
                        continue
                    unix_ms = max(0, int((int(arr or 0) - 116444736000000000) / 10000))
                    dt = datetime.datetime.fromtimestamp(unix_ms / 1000.0) if unix_ms > 0 else datetime.datetime.now()
                    history_items.append({
                        "id": str(nid),
                        "app": self._friendly_app(pid),
                        "title": title or self._friendly_app(pid),
                        "body": body,
                        "ts_ms": unix_ms or int(time.time() * 1000),
                        "time": dt.strftime("%I:%M %p").lstrip("0"),
                    })
            else:
                rows = cur.execute(
                    "SELECT n.Id, n.ArrivalTime, h.PrimaryId, n.Payload "
                    "FROM Notification n LEFT JOIN NotificationHandler h ON n.HandlerId = h.RecordId "
                    "WHERE n.Type = 'toast' AND n.Id > ? ORDER BY n.Id ASC",
                    (self._last_id,),
                ).fetchall()
                for nid, arr, pid, payload in rows:
                    self._last_id = max(self._last_id, int(nid))
                    title, body = self._parse_payload(payload)
                    if not (title or body):
                        continue
                    unix_ms = max(0, int((int(arr or 0) - 116444736000000000) / 10000))
                    dt = datetime.datetime.fromtimestamp(unix_ms / 1000.0) if unix_ms > 0 else datetime.datetime.now()
                    new_items.append({
                        "id": str(nid),
                        "app": self._friendly_app(pid),
                        "title": title or self._friendly_app(pid),
                        "body": body,
                        "ts_ms": unix_ms or int(time.time() * 1000),
                        "time": dt.strftime("%I:%M %p").lstrip("0"),
                    })
            con.close()
        except Exception:
            pass
        return new_items, history_items


class NetworkMonitor:
    """Reads live Win32 adapter bytes/sec (GetIfTable) + Wi-Fi SSID/signal via netsh (no passwords)."""

    def __init__(self) -> None:
        self._prev_rx = 0
        self._prev_tx = 0
        self._prev_t = 0.0
        self._last_wlan_t = 0.0
        self._wlan_cache: dict[str, Any] = {
            "ssid": "",
            "interface": "",
            "signal_pct": None,
            "wifi_connected": False,
            "internet": False,
        }

    def _read_octets(self) -> tuple[int, int]:
        size = wintypes.DWORD(0)
        # 234 = ERROR_INSUFFICIENT_BUFFER
        iphlpapi.GetIfTable(None, ctypes.byref(size), False)
        if not size.value:
            return 0, 0
        buf = (ctypes.c_ubyte * size.value)()
        if iphlpapi.GetIfTable(ctypes.byref(buf), ctypes.byref(size), False) != 0:
            return 0, 0
        num = ctypes.cast(buf, ctypes.POINTER(wintypes.DWORD)).contents.value
        row_size = ctypes.sizeof(MIB_IFROW)
        base = ctypes.addressof(buf) + ctypes.sizeof(wintypes.DWORD)
        rx_total = 0
        tx_total = 0
        for i in range(num):
            row = MIB_IFROW.from_address(base + i * row_size)
            # dwType 6 = Ethernet, 71 = IEEE802.11 Wi-Fi; dwOperStatus >= 4 (Operational/Connected)
            if row.dwType in (6, 71) and row.dwOperStatus >= 4:
                rx_total += int(row.dwInOctets)
                tx_total += int(row.dwOutOctets)
        return rx_total, tx_total

    def _refresh_wlan(self) -> None:
        now = time.monotonic()
        if now - self._last_wlan_t < 5.0:
            return
        self._last_wlan_t = now
        try:
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            out = subprocess.check_output(
                ["netsh", "wlan", "show", "interfaces"],
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=2.5,
                startupinfo=startupinfo,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            state_m = re.search(r"^\s*State\s*:\s*(.+)$", out, re.MULTILINE)
            ssid_m = re.search(r"^\s*SSID\s*:\s*(.+)$", out, re.MULTILINE)
            iface_m = re.search(r"^\s*Name\s*:\s*(.+)$", out, re.MULTILINE)
            sig_m = re.search(r"^\s*Signal\s*:\s*(\d+)%", out, re.MULTILINE)
            connected = bool(state_m and "connected" in state_m.group(1).lower() and "disconnected" not in state_m.group(1).lower())
            self._wlan_cache = {
                "wifi_connected": connected,
                "ssid": ssid_m.group(1).strip() if (connected and ssid_m) else "",
                "interface": iface_m.group(1).strip() if iface_m else "",
                "signal_pct": int(sig_m.group(1)) if (connected and sig_m) else None,
                "internet": connected,
            }
        except Exception:
            pass

    def read(self) -> dict[str, Any]:
        self._refresh_wlan()
        now = time.monotonic()
        rx, tx = self._read_octets()
        down_kbps = 0.0
        up_kbps = 0.0
        if self._prev_t > 0 and now > self._prev_t:
            dt = now - self._prev_t
            if rx >= self._prev_rx:
                down_kbps = round(((rx - self._prev_rx) / dt) / 1024.0, 1)
            if tx >= self._prev_tx:
                up_kbps = round(((tx - self._prev_tx) / dt) / 1024.0, 1)
        self._prev_rx, self._prev_tx, self._prev_t = rx, tx, now
        return {
            **self._wlan_cache,
            "down_kbps": down_kbps,
            "up_kbps": up_kbps,
            "internet": self._wlan_cache["wifi_connected"] or (rx > 0),
        }


VK_MEDIA_MAP = {
    "play_pause": 0xB3,
    "next": 0xB0,
    "prev": 0xB1,
    "vol_mute": 0xAD,
    "vol_down": 0xAE,
    "vol_up": 0xAF,
}


def send_media_key(action: str) -> bool:
    vk = VK_MEDIA_MAP.get(action)
    if vk is None:
        return False
    KEYEVENTF_EXTENDEDKEY = 0x0001
    KEYEVENTF_KEYUP = 0x0002
    user32.keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY, 0)
    user32.keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0)
    return True


def pcm_to_temp_wav(pcm: bytes, rate: int = 24000) -> str:
    fd, path = tempfile.mkstemp(prefix="freefall_stt_", suffix=".wav")
    os.close(fd)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm)
    return path


_PS_WORKER_SCRIPT = r"""
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Drawing
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr pNotify);
    int UnregisterControlChangeNotify(IntPtr pNotify);
    int GetChannelCount(out uint pnChannelCount);
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
    int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
    int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class WinAudio {
    static IAudioEndpointVolume GetVol() {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object obj;
        dev.Activate(ref iid, 23, IntPtr.Zero, out obj);
        return (IAudioEndpointVolume)obj;
    }
    public static int GetPercent() {
        float val;
        GetVol().GetMasterVolumeLevelScalar(out val);
        return (int)Math.Round(val * 100f);
    }
    public static bool GetMuted() {
        bool m;
        GetVol().GetMute(out m);
        return m;
    }
    public static void SetPercent(int pct) {
        float v = Math.Max(0f, Math.Min(1f, pct / 100f));
        Guid g = Guid.Empty;
        GetVol().SetMasterVolumeLevelScalar(v, ref g);
    }
    public static void ToggleMute() {
        bool m;
        var vol = GetVol();
        vol.GetMute(out m);
        Guid g = Guid.Empty;
        vol.SetMute(!m, ref g);
    }
}
"@ -ErrorAction SilentlyContinue

$script:synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$script:synth.Rate = 1
$script:lastThumbKey = ""
$script:lastThumbB64 = ""
$script:seenNotifs = @{}

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $cmd = $line.Trim()
    if ($cmd -eq "EXIT") { break }
    try {
        if ($cmd -eq "STATE") {
            $title = ""; $artist = ""; $status = "Stopped"; $app = ""; $pos = 0; $dur = 0; $thumb = ""
            try {
                $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
                $sess = $mgr.GetCurrentSession()
                if ($sess) {
                    $props = Await ($sess.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
                    $info = $sess.GetPlaybackInfo()
                    $tl = $sess.GetTimelineProperties()
                    $title = [string]$props.Title
                    $artist = [string]$props.Artist
                    $status = [string]$info.PlaybackStatus
                    $app = [string]$sess.SourceAppUserModelId
                    $pos = [Math]::Round($tl.Position.TotalSeconds, 1)
                    $dur = [Math]::Round($tl.EndTime.TotalSeconds, 1)
                    $tKey = "$app|$title|$artist"
                    if ($tKey -ne $script:lastThumbKey) {
                        $script:lastThumbKey = $tKey
                        $script:lastThumbB64 = ""
                        if ($null -ne $props.Thumbnail) {
                            try {
                                $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
                                $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
                                $ms = New-Object System.IO.MemoryStream
                                $netStream.CopyTo($ms)
                                $script:lastThumbB64 = [Convert]::ToBase64String($ms.ToArray())
                                $ms.Dispose()
                                $netStream.Dispose()
                            } catch {}
                        }
                    }
                    $thumb = $script:lastThumbB64
                }
            } catch {}
            $vol = -1; $muted = $false
            try { $vol = [WinAudio]::GetPercent(); $muted = [WinAudio]::GetMuted() } catch {}
            $bright = -1
            try { $bright = [int](Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness } catch {}

            $notifs = @()
            $notifStatus = "ok"
            try {
                $nl = [Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications.Management, ContentType=WindowsRuntime]::Current
                $acc = Await ($nl.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
                if ("$acc" -eq "Allowed") {
                    $all = Await ($nl.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
                    foreach ($n in $all) {
                        $nid = [string]$n.Id
                        if ($script:seenNotifs.ContainsKey($nid)) { continue }
                        $script:seenNotifs[$nid] = $true
                        $appName = ""
                        try { $appName = [string]$n.AppInfo.DisplayInfo.DisplayName } catch {}
                        $ntitle = ""; $nbody = ""
                        try {
                            $binding = $n.Notification.Visual.GetBinding("ToastGeneric")
                            if ($binding) {
                                $texts = @($binding.GetTextElements())
                                if ($texts.Count -ge 1) { $ntitle = [string]$texts[0].Text }
                                if ($texts.Count -ge 2) { $nbody = [string]$texts[1].Text }
                            }
                        } catch {}
                        if ($ntitle -or $nbody) {
                            $notifs += [PSCustomObject]@{ id=$nid; app=$appName; title=$ntitle; body=$nbody; time=(Get-Date -Format "HH:mm") }
                        }
                    }
                } else {
                    $notifStatus = "denied:$acc"
                }
            } catch {
                $notifStatus = "unsupported"
            }

            [PSCustomObject]@{
                title=$title; artist=$artist; status=$status; app=$app; pos=$pos; dur=$dur; thumb=$thumb;
                volume=$vol; muted=$muted; brightness=$bright;
                notifs=$notifs; notif_status=$notifStatus
            } | ConvertTo-Json -Compress -Depth 4
        } elseif ($cmd.StartsWith("VOL_SET ")) {
            $v = [int]$cmd.Substring(8)
            [WinAudio]::SetPercent($v)
            [PSCustomObject]@{ ok=$true; volume=[WinAudio]::GetPercent() } | ConvertTo-Json -Compress
        } elseif ($cmd -eq "VOL_MUTE") {
            [WinAudio]::ToggleMute()
            [PSCustomObject]@{ ok=$true; muted=[WinAudio]::GetMuted() } | ConvertTo-Json -Compress
        } elseif ($cmd.StartsWith("BRIGHT_SET ")) {
            $b = [Math]::Max(5, [Math]::Min(100, [int]$cmd.Substring(11)))
            $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
            Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$b } | Out-Null
            [PSCustomObject]@{ ok=$true; brightness=$b } | ConvertTo-Json -Compress
        } elseif ($cmd.StartsWith("SPEAK ")) {
            $txt = $cmd.Substring(6)
            $script:synth.SpeakAsyncCancelAll()
            $null = $script:synth.SpeakAsync($txt)
            '{"ok":true}'
        } elseif ($cmd -eq "SPEAK_STOP") {
            $script:synth.SpeakAsyncCancelAll()
            '{"ok":true}'
        } elseif ($cmd.StartsWith("STT_WAV ")) {
            $wav = $cmd.Substring(8).Trim()
            $text = ""
            $err = ""
            try {
                $fullWav = [System.IO.Path]::GetFullPath($wav)
                $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
                $dict = New-Object System.Speech.Recognition.DictationGrammar
                $rec.LoadGrammar($dict)
                $fs = [System.IO.File]::OpenRead($fullWav)
                $rec.SetInputToWaveStream($fs)
                $res = $rec.Recognize()
                if ($null -ne $res -and $res.Text) { $text = $res.Text.Trim() }
                $fs.Dispose()
                $rec.Dispose()
            } catch {
                $err = $_.Exception.Message
            }
            [PSCustomObject]@{ ok=($err -eq ""); text=$text; error=$err } | ConvertTo-Json -Compress
        } elseif ($cmd -eq "START_APPS") {
            $list = @()
            try {
                $list = Get-StartApps | Sort-Object Name | ForEach-Object {
                    [PSCustomObject]@{ name=[string]$_.Name; appid=[string]$_.AppID }
                }
            } catch {}
            [PSCustomObject]@{ ok=$true; apps=$list } | ConvertTo-Json -Compress -Depth 3
        } elseif ($cmd.StartsWith("APP_ICON ")) {
            $path = $cmd.Substring(9).Trim()
            $b64 = ""
            try {
                if ($path.StartsWith("shell:", [System.StringComparison]::OrdinalIgnoreCase)) {
                    if (-not ("ShellIconHelper" -as [type])) {
                        Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class ShellIconHelper {
    [StructLayout(LayoutKind.Sequential)]
    public struct SIZE { public int cx; public int cy; public SIZE(int w, int h) { cx = w; cy = h; } }

    [StructLayout(LayoutKind.Sequential)]
    struct BITMAP {
        public int bmType; public int bmWidth; public int bmHeight;
        public int bmWidthBytes; public short bmPlanes; public short bmBitsPixel; public IntPtr bmBits;
    }

    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory {
        [PreserveSig]
        int GetImage([In, MarshalAs(UnmanagedType.Struct)] SIZE size, [In] int flags, [Out] out IntPtr phbm);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    static extern int SHCreateItemFromParsingName([MarshalAs(UnmanagedType.LPWStr)] string pszPath, IntPtr pbc, ref Guid riid, out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")] static extern int GetObject(IntPtr hObj, int cb, out BITMAP bm);
    [DllImport("gdi32.dll")] static extern int GetBitmapBits(IntPtr hbmp, int cbBuffer, byte[] lpvBits);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr hObject);

    public static string GetShellIconBase64(string parsingName) {
        Guid iid = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
        IShellItemImageFactory factory = null;
        if (SHCreateItemFromParsingName(parsingName, IntPtr.Zero, ref iid, out factory) != 0 || factory == null)
            return "";
        IntPtr hbm = IntPtr.Zero;
        try {
            int hr = factory.GetImage(new SIZE(32, 32), 0x08 | 0x01, out hbm);
            if (hr != 0 || hbm == IntPtr.Zero)
                hr = factory.GetImage(new SIZE(32, 32), 0x00, out hbm);
            if (hr != 0 || hbm == IntPtr.Zero) return "";

            BITMAP bm;
            if (GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm) == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0)
                return "";
            if (bm.bmBitsPixel == 32) {
                int len = bm.bmWidthBytes * bm.bmHeight;
                byte[] bytes = new byte[len];
                GetBitmapBits(hbm, len, bytes);
                using (Bitmap bmp = new Bitmap(bm.bmWidth, bm.bmHeight, PixelFormat.Format32bppArgb)) {
                    BitmapData bd = bmp.LockBits(new Rectangle(0, 0, bm.bmWidth, bm.bmHeight), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
                    Marshal.Copy(bytes, 0, bd.Scan0, len);
                    bmp.UnlockBits(bd);
                    using (MemoryStream ms = new MemoryStream()) {
                        bmp.Save(ms, ImageFormat.Png);
                        return Convert.ToBase64String(ms.ToArray());
                    }
                }
            } else {
                using (Bitmap bmp = Image.FromHbitmap(hbm))
                using (MemoryStream ms = new MemoryStream()) {
                    bmp.Save(ms, ImageFormat.Png);
                    return Convert.ToBase64String(ms.ToArray());
                }
            }
        } finally {
            if (hbm != IntPtr.Zero) DeleteObject(hbm);
            if (factory != null) Marshal.ReleaseComObject(factory);
        }
    }
}
"@
                    }
                    $b64 = [ShellIconHelper]::GetShellIconBase64($path)
                } elseif (Test-Path $path) {
                    $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($path)
                    if ($ico) {
                        $bmp = $ico.ToBitmap()
                        $ms = New-Object System.IO.MemoryStream
                        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                        $b64 = [Convert]::ToBase64String($ms.ToArray())
                        $ms.Dispose(); $bmp.Dispose(); $ico.Dispose()
                    }
                }
            } catch {}
            [PSCustomObject]@{ ok=($b64 -ne ""); icon=$b64 } | ConvertTo-Json -Compress
        } else {
            '{"ok":false}'
        }
    } catch {
        '{"ok":false}'
    }
}
"""


class WinPowerWorker:
    """Single persistent PowerShell child for WinRT Media/Notifications, CoreAudio, Brightness, SAPI TTS/STT, and App Icons."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: subprocess.Popen[str] | None = None

    def _ensure(self) -> subprocess.Popen[str]:
        if self._proc is None or self._proc.poll() is not None:
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            self._proc = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", _PS_WORKER_SCRIPT],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
                startupinfo=startupinfo,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        return self._proc

    def query(self, cmd: str) -> dict[str, Any]:
        with self._lock:
            try:
                proc = self._ensure()
                assert proc.stdin is not None and proc.stdout is not None
                proc.stdin.write(cmd.replace("\r", " ").replace("\n", " ") + "\n")
                proc.stdin.flush()
                line = proc.stdout.readline().strip()
                if not line:
                    return {}
                return json.loads(line)
            except Exception:
                return {}

    def close(self) -> None:
        with self._lock:
            if self._proc is not None and self._proc.poll() is None:
                try:
                    assert self._proc.stdin is not None
                    self._proc.stdin.write("EXIT\n")
                    self._proc.stdin.flush()
                    self._proc.wait(timeout=2)
                except Exception:
                    self._proc.kill()
            self._proc = None


def resolve_installed_apps() -> list[dict[str, str]]:
    """Discover real installed Windows apps on this laptop for the Island App Dock."""
    candidates = [
        ("brave", "Brave", [
            r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
            os.path.expandvars(r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"),
        ]),
        ("chrome", "Chrome", [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]),
        ("edge", "Edge", [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ]),
        ("vscode", "VS Code", [
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"),
            r"C:\Program Files\Microsoft VS Code\Code.exe",
        ]),
        ("terminal", "Terminal", [
            os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\wt.exe"),
            r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe",
        ]),
        ("explorer", "Files", [r"C:\Windows\explorer.exe"]),
        ("spotify", "Spotify", [
            os.path.expandvars(r"%APPDATA%\Spotify\Spotify.exe"),
            os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\Spotify.exe"),
        ]),
        ("discord", "Discord", [
            os.path.expandvars(r"%LOCALAPPDATA%\Discord\Update.exe"),
        ]),
        ("notepad", "Notepad", [r"C:\Windows\System32\notepad.exe"]),
        ("calc", "Calculator", [r"C:\Windows\System32\calc.exe"]),
        ("settings", "Settings", ["ms-settings:"]),
    ]

    found: list[dict[str, str]] = []
    for app_id, name, paths in candidates:
        resolved = ""
        for p in paths:
            if p.startswith("ms-"):
                resolved = p
                break
            if os.path.isfile(p):
                resolved = p
                break
        if resolved:
            found.append({"id": app_id, "name": name, "target": resolved})
    return found
