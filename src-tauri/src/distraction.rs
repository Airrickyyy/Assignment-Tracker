// Instagram detection during focus sessions (Phase 5C).
//
// While the web app has a focus timer or stopwatch running, it turns the watch
// on (`distraction_watch`). A background thread then checks the window in
// front every 2 seconds. It counts as Instagram only when it is
// - a web browser whose title mentions Instagram (browsers put the page title
//   in the window title: "Instagram", "(3) Instagram • Messages", "… •
//   Instagram photos and videos"), or
// - the Instagram app (window titled exactly "Instagram").
// Other programs are ignored even if their title mentions Instagram (e.g. a
// terminal or editor named after this feature — the first build flagged one).
// On a match it emits DISTRACTION_EVENT to the main window once and turns
// itself off; the web app stops the timer and shows a motivational quote.
//
// Everything is local: no network, no Supabase. Windows only; elsewhere the
// watch is a no-op.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Once;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const DISTRACTION_EVENT: &str = "jarvis:distraction";

const CHECK_EVERY: Duration = Duration::from_secs(2);

static WATCHING: AtomicBool = AtomicBool::new(false);
static START_THREAD: Once = Once::new();

/// Browser executables (lowercase file names) whose window title is the page title.
const BROWSERS: &[&str] = &[
    "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe",
    "opera_gx.exe", "vivaldi.exe", "arc.exe", "chromium.exe",
];

/// Whether the window in front is Instagram. `exe` is the owning program's
/// file name (any case), `title` the window title.
pub fn is_instagram_window(exe: &str, title: &str) -> bool {
    let exe = exe.to_lowercase();
    let title = title.trim();
    let mentions = title.to_lowercase().contains("instagram");
    if BROWSERS.contains(&exe.as_str()) {
        return mentions;
    }
    // The Instagram app (Store app or installed web app) titles its window
    // "Instagram", optionally with an unread count: "(3) Instagram".
    let without_count = title
        .strip_prefix('(')
        .and_then(|rest| rest.split_once(") "))
        .map_or(title, |(_, rest)| rest);
    without_count.eq_ignore_ascii_case("instagram")
}

/// File name of the program that owns process `pid`, e.g. "chrome.exe".
#[cfg(windows)]
fn process_exe(pid: u32) -> Option<String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    };

    // SAFETY: the handle is checked and always closed; the buffer length is
    // passed in and only the written part is read.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit(['\\', '/']).next().map(str::to_string)
    }
}

/// (program file name, title) of the window in front, if it isn't JARVIS.
#[cfg(windows)]
fn foreground_window() -> Option<(String, String)> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    };

    // SAFETY: plain Win32 calls on the foreground window handle; the buffer is
    // sized from GetWindowTextLengthW and only the written part is read.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        // Ignore JARVIS's own windows (an assignment could mention Instagram).
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            return None;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return None;
        }
        let mut buf = vec![0u16; len as usize + 1];
        let written = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if written <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&buf[..written as usize]);
        Some((process_exe(pid)?, title))
    }
}

#[cfg(not(windows))]
fn foreground_window() -> Option<(String, String)> {
    None
}

fn start_thread(app: AppHandle) {
    START_THREAD.call_once(move || {
        std::thread::spawn(move || loop {
            std::thread::sleep(CHECK_EVERY);
            if !WATCHING.load(Ordering::Relaxed) {
                continue;
            }
            if foreground_window().is_some_and(|(exe, title)| is_instagram_window(&exe, &title)) {
                // Fire once per session; the web app turns it back on for the next.
                if WATCHING.swap(false, Ordering::Relaxed) {
                    let _ = app.emit_to("main", DISTRACTION_EVENT, ());
                }
            }
        });
    });
}

/// Turn Instagram detection on while a focus session runs, off otherwise.
#[tauri::command]
pub fn distraction_watch(app: AppHandle, on: bool) {
    if on {
        start_thread(app);
    }
    WATCHING.store(on, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::is_instagram_window;

    #[test]
    fn browsers_on_instagram() {
        assert!(is_instagram_window("chrome.exe", "Instagram - Google Chrome"));
        assert!(is_instagram_window("msedge.exe", "(3) Instagram • Messages - Profile 1 - Microsoft Edge"));
        assert!(is_instagram_window("Chrome.EXE", "natgeo (@natgeo) • Instagram photos and videos - Google Chrome"));
        assert!(is_instagram_window("firefox.exe", "Instagram — Mozilla Firefox"));
    }

    #[test]
    fn instagram_app() {
        assert!(is_instagram_window("ApplicationFrameHost.exe", "Instagram"));
        assert!(is_instagram_window("Instagram.exe", "(2) Instagram"));
    }

    #[test]
    fn ignores_other_programs_mentioning_instagram() {
        assert!(!is_instagram_window("WindowsTerminal.exe", "◐ Jarvis Instagram timer"));
        assert!(!is_instagram_window("Code.exe", "distractionGuard.js - Instagram stop - Visual Studio Code"));
        assert!(!is_instagram_window("explorer.exe", "Instagram photos"));
    }

    #[test]
    fn ignores_browsers_elsewhere() {
        assert!(!is_instagram_window("chrome.exe", "YouTube - Google Chrome"));
        assert!(!is_instagram_window("msedge.exe", ""));
    }
}
