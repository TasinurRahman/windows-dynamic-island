const { spawn } = require("child_process");

/**
 * Strips Windows non-client caption/border styles and disables DWM non-client
 * rendering on an Electron frameless transparent HWND so Windows 10/11 never
 * paints a white titlebar strip behind the Dynamic Island pill.
 */
function hardenFramelessWindow(browserWindow) {
  if (process.platform !== "win32" || !browserWindow || browserWindow.isDestroyed()) {
    return;
  }
  const buf = browserWindow.getNativeWindowHandle();
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : buf.readUInt32LE(0).toString();

  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WinFix {
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
    public static void Apply(long raw) {
        IntPtr h = new IntPtr(raw);
        const int GWL_STYLE = -16;
        const int GWL_EXSTYLE = -20;
        const int WS_CAPTION = 0x00C00000;
        const int WS_THICKFRAME = 0x00040000;
        const int WS_BORDER = 0x00800000;
        const int WS_EX_TOOLWINDOW = 0x00000080;
        const int WS_EX_APPWINDOW = 0x00040000;
        int style = GetWindowLong(h, GWL_STYLE);
        style &= ~(WS_CAPTION | WS_THICKFRAME | WS_BORDER);
        SetWindowLong(h, GWL_STYLE, style);
        int ex = GetWindowLong(h, GWL_EXSTYLE);
        ex = (ex | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
        SetWindowLong(h, GWL_EXSTYLE, ex);
        int policy = 1; // DWMNCRP_DISABLED
        DwmSetWindowAttribute(h, 2, ref policy, 4);
        int corner = 1; // DWMWCP_DONOTROUND
        DwmSetWindowAttribute(h, 33, ref corner, 4);
        SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, 0x0027); // SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED
    }
}
"@
[WinFix]::Apply(${hwnd})
`;

  try {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
      { windowsHide: true, stdio: "ignore" }
    );
    child.unref();
  } catch {}
}

module.exports = { hardenFramelessWindow };
