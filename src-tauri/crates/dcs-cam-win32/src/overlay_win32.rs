use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowLongPtrW, IsIconic, IsWindowVisible, SetForegroundWindow,
    SetLayeredWindowAttributes, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
    HWND_NOTOPMOST, HWND_TOPMOST, LWA_ALPHA, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_RESTORE, SW_SHOW, SW_SHOWNOACTIVATE, WS_EX_APPWINDOW,
    WS_EX_LAYERED, WS_EX_TOOLWINDOW,
};

#[inline]
fn to_hwnd(raw: isize) -> HWND {
    raw as HWND
}

pub fn ensure_layered(hwnd_raw: isize) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if (ex & WS_EX_LAYERED as isize) == 0 {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | (WS_EX_LAYERED as isize));
        }
    }
}

pub fn set_opacity(hwnd_raw: isize, opacity: f64) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    ensure_layered(hwnd_raw);
    let alpha = (opacity.clamp(0.0, 1.0) * 255.0).round() as u8;
    unsafe {
        SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);
    }
}

pub fn show_inactive(hwnd_raw: isize) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
}

pub fn show_and_focus(hwnd_raw: isize) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        ShowWindow(hwnd, SW_SHOW);
        SetForegroundWindow(hwnd);
    }
}

pub fn hide_window(hwnd_raw: isize) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        ShowWindow(hwnd, SW_HIDE);
    }
}

pub fn restore_if_minimized(hwnd_raw: isize) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        if IsIconic(hwnd) != 0 {
            ShowWindow(hwnd, SW_RESTORE);
        }
    }
}

pub fn is_visible_unminimized(hwnd_raw: isize) -> bool {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return false;
    }
    unsafe { IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0 }
}

pub fn is_focused(hwnd_raw: isize) -> bool {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return false;
    }
    unsafe { GetForegroundWindow() == hwnd }
}

pub fn set_tool_window(hwnd_raw: isize, enabled: bool) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next = if enabled {
            (ex | (WS_EX_TOOLWINDOW as isize)) & !(WS_EX_APPWINDOW as isize)
        } else {
            ex & !(WS_EX_TOOLWINDOW as isize)
        };
        if next != ex {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

pub fn focus_dcs_window() -> bool {
    crate::win32_hook_thread::focus_dcs_window()
}

pub fn set_topmost(hwnd_raw: isize, topmost: bool) {
    let hwnd = to_hwnd(hwnd_raw);
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let insert_after = if topmost {
            HWND_TOPMOST
        } else {
            HWND_NOTOPMOST
        };
        SetWindowPos(
            hwnd,
            insert_after,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
}
