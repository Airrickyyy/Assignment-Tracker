// Instagram/YouTube blocking (weekly learning list, Part 2).
//
// The app runs without admin rights, so it can't edit the hosts file itself.
// A one-time, elevated setup (blocker/install-blocker.ps1, bundled as a
// resource) installs a SYSTEM scheduled task that runs every minute and
// applies an "on"/"off" request file to the hosts file. These commands only
// read state, write that request file, or launch the elevated setup/removal
// scripts (Windows shows its admin prompt).

use serde::Serialize;
use std::path::PathBuf;

const HOSTS_MARKER: &str = "# >>> JARVIS blocker:";

#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct BlockerStatus {
    /// Blocking only exists on Windows.
    supported: bool,
    /// The one-time setup has run (task script present).
    installed: bool,
    /// The app is asking for blocking (request file says "on").
    requested: bool,
    /// The hosts file currently blocks the sites.
    active: bool,
}

fn program_data() -> PathBuf {
    std::env::var_os("ProgramData")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"))
}

fn task_script() -> PathBuf {
    program_data().join(r"JARVIS\blocker\sync-block.ps1")
}

fn request_file() -> PathBuf {
    program_data().join(r"JARVIS\blocker-request\request.txt")
}

fn hosts_file() -> PathBuf {
    let root = std::env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    root.join(r"System32\drivers\etc\hosts")
}

fn read_status() -> BlockerStatus {
    if !cfg!(windows) {
        return BlockerStatus { supported: false, installed: false, requested: false, active: false };
    }
    let requested = std::fs::read_to_string(request_file())
        .map(|s| s.trim().eq_ignore_ascii_case("on"))
        .unwrap_or(false);
    let active = std::fs::read_to_string(hosts_file())
        .map(|s| s.contains(HOSTS_MARKER))
        .unwrap_or(false);
    BlockerStatus { supported: true, installed: task_script().exists(), requested, active }
}

/// Runs a bundled script elevated and waits for it. Windows shows the admin
/// prompt; declining it is reported as an error.
#[cfg(windows)]
fn run_elevated(script: PathBuf) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if !script.exists() {
        return Err(format!("Missing {}", script.display()));
    }
    // Start-Process joins -ArgumentList without quoting, so the path is
    // wrapped in double quotes; single quotes are doubled for the outer
    // PowerShell string.
    let path = script.display().to_string().replace('\'', "''");
    let command = format!(
        "try {{ $p = Start-Process -FilePath powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden \
         -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"{path}\"'; exit $p.ExitCode }} \
         catch {{ exit 1223 }}"
    );
    let status = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &command])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|err| format!("Could not start PowerShell: {err}"))?;
    match status.code() {
        Some(0) => Ok(()),
        Some(1223) => Err("Admin approval was declined.".into()),
        code => Err(format!("Setup script failed (exit code {code:?}).")),
    }
}

#[cfg(not(windows))]
fn run_elevated(_script: PathBuf) -> Result<(), String> {
    Err("Blocking is only available on Windows.".into())
}

fn bundled_script(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path()
        .resolve(format!("blocker/{name}"), tauri::path::BaseDirectory::Resource)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn blocker_status() -> BlockerStatus {
    read_status()
}

/// Ask for blocking on or off. Writes the request file only when it changes;
/// the scheduled task applies it within a minute. No-op until set up.
#[tauri::command]
pub fn blocker_set_requested(on: bool) -> Result<BlockerStatus, String> {
    let status = read_status();
    if !status.installed || status.requested == on {
        return Ok(status);
    }
    std::fs::write(request_file(), if on { "on" } else { "off" })
        .map_err(|err| format!("Could not save the blocking request: {err}"))?;
    Ok(read_status())
}

#[tauri::command]
pub async fn blocker_install(app: tauri::AppHandle) -> Result<BlockerStatus, String> {
    let script = bundled_script(&app, "install-blocker.ps1")?;
    tauri::async_runtime::spawn_blocking(move || run_elevated(script))
        .await
        .map_err(|err| err.to_string())??;
    Ok(read_status())
}

/// Removal is refused while blocking is requested: only finishing the
/// learning list unblocks (user decision 2026-11-12).
#[tauri::command]
pub async fn blocker_uninstall(app: tauri::AppHandle) -> Result<BlockerStatus, String> {
    if read_status().requested {
        return Err("Finish your learning list first: blocking can't be removed while it's on.".into());
    }
    let script = bundled_script(&app, "uninstall-blocker.ps1")?;
    tauri::async_runtime::spawn_blocking(move || run_elevated(script))
        .await
        .map_err(|err| err.to_string())??;
    Ok(read_status())
}
