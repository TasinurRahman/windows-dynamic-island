const { spawn, spawnSync } = require("child_process");

const WINFIX_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinFix {
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll", EntryPoint="SetClassLongPtrW")] public static extern IntPtr SetClassLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
    [DllImport("user32.dll", EntryPoint="SetClassLongW")] public static extern IntPtr SetClassLong32(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
    public static void Apply(long raw) {
        IntPtr h = new IntPtr(raw);
        const int GWL_STYLE = -16;
        const int GWL_EXSTYLE = -20;
        const int GCLP_HBRBACKGROUND = -10;
        const int WS_CAPTION = 0x00C00000;
        const int WS_THICKFRAME = 0x00040000;
        const int WS_BORDER = 0x00800000;
        const int WS_DLGFRAME = 0x00400000;
        const int WS_SYSMENU = 0x00080000;
        const int WS_EX_TOOLWINDOW = 0x00000080;
        const int WS_EX_APPWINDOW = 0x00040000;
        int style = GetWindowLong(h, GWL_STYLE);
        style &= ~(WS_CAPTION | WS_THICKFRAME | WS_BORDER | WS_DLGFRAME | WS_SYSMENU);
        SetWindowLong(h, GWL_STYLE, style);
        int ex = GetWindowLong(h, GWL_EXSTYLE);
        ex = (ex | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
        SetWindowLong(h, GWL_EXSTYLE, ex);
        try {
            if (IntPtr.Size == 8) SetClassLongPtr64(h, GCLP_HBRBACKGROUND, IntPtr.Zero);
            else SetClassLong32(h, GCLP_HBRBACKGROUND, IntPtr.Zero);
        } catch {}
        int policy = 1; // DWMNCRP_DISABLED
        DwmSetWindowAttribute(h, 2, ref policy, 4);
        int corner = 1; // DWMWCP_DONOTROUND
        DwmSetWindowAttribute(h, 33, ref corner, 4);
        int colorNone = unchecked((int)0xFFFFFFFE); // DWMWA_COLOR_NONE
        DwmSetWindowAttribute(h, 34, ref colorNone, 4); // DWMWA_BORDER_COLOR
        DwmSetWindowAttribute(h, 35, ref colorNone, 4); // DWMWA_CAPTION_COLOR
        SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, 0x0027);
    }
}
"@
`;

/**
 * Strips Windows non-client caption/border styles, background brush, and DWM
 * frame attributes so Windows 10/11 never paints a white box behind the pill.
 */
function hardenFramelessWindow(browserWindow, sync = false) {
  if (process.platform !== "win32" || !browserWindow || browserWindow.isDestroyed()) {
    return;
  }
  const buf = browserWindow.getNativeWindowHandle();
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : buf.readUInt32LE(0).toString();
  const ps = `${WINFIX_SCRIPT}\n[WinFix]::Apply(${hwnd})\n`;
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps];

  try {
    if (sync) {
      spawnSync("powershell.exe", args, { windowsHide: true, stdio: "ignore", timeout: 4000 });
    } else {
      const child = spawn("powershell.exe", args, { windowsHide: true, stdio: "ignore" });
      child.unref();
    }
  } catch {}
}

module.exports = { hardenFramelessWindow };
