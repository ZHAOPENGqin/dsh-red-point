param(
  [string]$ProcessName = 'DeepSeek Harness'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing

$source = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;

[ComImport]
[Guid("56FDF344-FD6D-11d0-958A-006097C9A090")]
public class TaskbarListClass { }

[ComImport]
[Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ITaskbarList3
{
    void HrInit();
    void AddTab(IntPtr hwnd);
    void DeleteTab(IntPtr hwnd);
    void ActivateTab(IntPtr hwnd);
    void SetActiveAlt(IntPtr hwnd);
    void MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fullscreen);
    void SetProgressValue(IntPtr hwnd, ulong completed, ulong total);
    void SetProgressState(IntPtr hwnd, int state);
    void RegisterTab(IntPtr hwndTab, IntPtr hwndMDI);
    void UnregisterTab(IntPtr hwndTab);
    void SetTabOrder(IntPtr hwndTab, IntPtr hwndInsertBefore);
    void SetTabActive(IntPtr hwndTab, IntPtr hwndInsertBefore, uint reserved);
    void ThumbBarAddButtons(IntPtr hwnd, uint count, IntPtr buttons);
    void ThumbBarUpdateButtons(IntPtr hwnd, uint count, IntPtr buttons);
    void ThumbBarSetImageList(IntPtr hwnd, IntPtr imageList);
    void SetOverlayIcon(IntPtr hwnd, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string description);
    void SetThumbnailTooltip(IntPtr hwnd, [MarshalAs(UnmanagedType.LPWStr)] string tooltip);
    void SetThumbnailClip(IntPtr hwnd, IntPtr clip);
}

public static class DshBadge
{
    private static readonly Dictionary<int, IntPtr> Icons = new Dictionary<int, IntPtr>();

    private static ITaskbarList3 Taskbar()
    {
        var taskbar = (ITaskbarList3)new TaskbarListClass();
        taskbar.HrInit();
        return taskbar;
    }

    public static void Apply(IntPtr hwnd, int count)
    {
        if (hwnd == IntPtr.Zero) return;
        var description = count == 1 ? "1 session completed" : count + " sessions completed";
        Taskbar().SetOverlayIcon(hwnd, IconFor(count), description);
    }

    public static void Clear(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero) return;
        Taskbar().SetOverlayIcon(hwnd, IntPtr.Zero, "");
    }

    private static IntPtr IconFor(int count)
    {
        IntPtr cached;
        if (Icons.TryGetValue(count, out cached)) return cached;

        IntPtr icon;
        using (var bitmap = new Bitmap(32, 32))
        {
            using (var graphics = Graphics.FromImage(bitmap))
            {
                graphics.SmoothingMode = SmoothingMode.AntiAlias;
                graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                graphics.Clear(Color.Transparent);
                using (var background = new SolidBrush(Color.FromArgb(232, 55, 60)))
                {
                    graphics.FillEllipse(background, 0, 0, 31, 31);
                }
                using (var font = new Font("Segoe UI", count > 9 ? 15f : 19f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                using (var foreground = new SolidBrush(Color.White))
                {
                    graphics.DrawString(count.ToString(), font, foreground, new RectangleF(0, 0, 32, 32), format);
                }
            }
            icon = bitmap.GetHicon();
        }
        Icons[count] = icon;
        return icon;
    }
}
'@

Add-Type -TypeDefinition $source -ReferencedAssemblies System.Drawing

function Find-DshWindow {
    try {
        foreach ($process in [System.Diagnostics.Process]::GetProcessesByName($ProcessName)) {
            if ($process.MainWindowHandle -ne [IntPtr]::Zero) {
                return $process.MainWindowHandle
            }
        }
    } catch {
    }
    return [IntPtr]::Zero
}

$hwnd = [IntPtr]::Zero
try {
    while ($null -ne ($line = [Console]::In.ReadLine())) {
        if ($line -eq 'EXIT') {
            break
        }
        if ($line -eq 'CLEAR') {
            if ($hwnd -eq [IntPtr]::Zero) {
                $hwnd = Find-DshWindow
            }
            if ($hwnd -ne [IntPtr]::Zero) {
                try {
                    [DshBadge]::Clear($hwnd)
                } catch {
                    $hwnd = [IntPtr]::Zero
                }
            }
            continue
        }
        if ($line -match '^SET (\d{1,2})$') {
            $count = [int]$Matches[1]
            $found = Find-DshWindow
            if ($found -ne [IntPtr]::Zero) {
                $hwnd = $found
            }
            if ($hwnd -ne [IntPtr]::Zero) {
                try {
                    [DshBadge]::Apply($hwnd, $count)
                } catch {
                    $hwnd = [IntPtr]::Zero
                }
            }
        }
    }
} finally {
    if ($hwnd -ne [IntPtr]::Zero) {
        try {
            [DshBadge]::Clear($hwnd)
        } catch {
        }
    }
}

exit 0