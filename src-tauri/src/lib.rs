// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and license terms.

mod ai;
mod commands;
mod history;
mod menu;
mod pdf;
mod settings;
mod themes;

use commands::{read_file, save_file, get_file_info, list_directory_files, search_files, find_backlinks, save_image, read_image_file, get_ai_key, set_ai_key};
use tauri::{Manager, Emitter};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

/// The file the OS asked us to open, and whether the frontend is up yet.
///
/// Two delivery routes have to converge here, because the platforms disagree:
///   * Windows / Linux pass the path in argv — either to this process, or to a
///     second launch that the single-instance plugin forwards to us.
///   * macOS passes it in NEITHER. Finder sends an Apple Event, which Tauri
///     surfaces as `RunEvent::Opened`, and it does so whether or not the app is
///     already running (it never spawns a second process for a document open).
///
/// `ready` decides which way the path travels. Before the webview has booted,
/// there is no listener, so we park the path in `path` for the frontend to pull.
/// Afterwards the pull already happened, so we push an event instead.
#[derive(Default)]
struct LaunchFile {
    path: Mutex<Option<String>>,
    ready: AtomicBool,
}

fn is_markdown(path: &str) -> bool {
    // One definition, shared with the explorer, search and the backlink scan. This
    // used to be its own case-SENSITIVE `ends_with(".md")`, which is why double-
    // clicking `NOTES.MD` in Finder raised the window and then did nothing: macOS and
    // Windows match file associations case-insensitively, so the OS handed us the file
    // and we said it was not markdown.
    commands::is_markdown_path(std::path::Path::new(path))
}

/// First markdown path among the process arguments (skipping argv[0]).
fn md_arg(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| is_markdown(a))
        .cloned()
}

/// Hand a freshly opened path to the frontend, or hold it until the frontend
/// exists. Used by both the single-instance (argv) and macOS (Apple Event) routes.
fn deliver_launch_file(app: &tauri::AppHandle, path: String) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    let state = app.state::<LaunchFile>();
    if state.ready.load(Ordering::SeqCst) {
        // The webview has already pulled once; it is listening now.
        let _ = app.emit("file-open-from-cli", path);
    } else {
        // Too early for a listener — park it for the frontend's boot-time pull.
        *state.path.lock().unwrap() = Some(path);
    }
}

/// PULL model for the OS-opened file. The old design pushed an event after a
/// fixed 500 ms sleep, which raced the webview: on slow cold starts the event
/// fired before the JS listener existed and was silently lost, so the
/// last-session restore won and the app showed the previous file instead of
/// the one the user double-clicked. Now the frontend asks for the path when
/// it is actually ready, before deciding whether to restore the last session.
/// `take()` so a webview reload doesn't re-open it.
///
/// Calling this also marks the frontend live, so any later OS open is pushed
/// as an event rather than parked for a pull that will never come.
#[tauri::command]
fn get_cli_file(state: tauri::State<LaunchFile>) -> Option<String> {
    state.ready.store(true, Ordering::SeqCst);
    state.path.lock().unwrap().take()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cli_file = md_arg(&std::env::args().collect::<Vec<_>>());

    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default()
        // Must be the first plugin so it wins the instance lock race.
        // A second launch (double-clicking another .md while Dumont runs)
        // forwards its argv here and exits; we surface the window and hand
        // the path to the existing frontend listener. This is the Windows /
        // Linux route — macOS never gets here for a document open (see the
        // RunEvent::Opened handler at the bottom).
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = md_arg(&argv) {
                deliver_launch_file(app, path);
            } else if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));

    // Remember the window's size, position and maximized state between launches.
    // Without this every launch reset the window to the 1000x700 in
    // tauri.conf.json and re-centered it, so a resized window had to be resized
    // again every single time.
    //
    // It has to be registered HERE, on the builder, not inside setup(): setup()
    // runs after the main window already exists, so the plugin never sees it get
    // created, never hooks it, and writes an empty state file.
    //
    // The flags are listed explicitly rather than taking the default of "all",
    // because two of them would break this app:
    //   * DECORATIONS — the window is `decorations: false` and draws its own
    //     titlebar. Restoring native decorations would give it two.
    //   * VISIBLE — the window is created hidden on purpose, and the webview's
    //     white pre-paint surface only stays off screen because the frontend
    //     reveals it once it has painted (#98). Restoring visibility from the
    //     saved state would put that flash straight back.
    #[cfg(desktop)]
    {
        use tauri_plugin_window_state::StateFlags;
        builder = builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE
                        | StateFlags::POSITION
                        | StateFlags::MAXIMIZED
                        | StateFlags::FULLSCREEN,
                )
                .build(),
        );
    }

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Updater (GitHub latest.json) + process (relaunch after install)
            // are desktop-only plugins, hence registered here behind cfg
            // instead of in the unconditional plugin chain above.
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }
            // UI-automation bridge for the Tauri MCP server. Debug builds
            // only; bound to localhost so nothing on the network can drive
            // the app.
            // Watch settings.json so an external edit applies without a restart.
            settings::watch_settings(app.handle());
            // Same for the themes directory: a theme edited in another editor, or
            // a new one dropped in, repaints the app rather than waiting for a
            // relaunch. Both watchers fail soft; neither can stop the app booting.
            themes::watch_themes(app.handle());

            // The native menu bar. macOS only: this window has no decorations, so on
            // Windows and Linux there is no frame to hang a menu on, and registering
            // its accelerators there would let a shortcut fire twice with no visible
            // menu to explain it. See src/menu.rs.
            #[cfg(target_os = "macos")]
            menu::install(app.handle());

            #[cfg(debug_assertions)]
            {
                app.handle().plugin(
                    tauri_plugin_mcp_bridge::Builder::new()
                        .bind_address("127.0.0.1")
                        .build(),
                )?;
            }
            Ok(())
        })
        .manage(LaunchFile {
            path: Mutex::new(cli_file),
            ready: AtomicBool::new(false),
        })
        .manage(ai::AiCancel::default())
        .manage(settings::SettingsState::default())
        .manage(menu::MenuState::default())
        .on_menu_event(|app, event| {
            // Every action lives in the frontend, next to the keyboard shortcut that
            // already does the same thing. The menu only says which one.
            menu::on_menu_event(app, event.id().as_ref());
        })
        .invoke_handler(tauri::generate_handler![
            read_file,
            save_file,
            get_file_info,
            list_directory_files,
            search_files,
            find_backlinks,
            save_image,
            read_image_file,
            get_ai_key,
            set_ai_key,
            get_cli_file,
            menu::set_recent_files,
            settings::read_settings,
            settings::write_settings,
            settings::get_settings_path,
            themes::read_themes,
            themes::get_themes_dir,
            history::snapshot_file,
            history::list_snapshots,
            history::read_snapshot,
            history::clear_history,
            pdf::export_pdf,
            ai::ai_request,
            ai::ai_cancel
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS hands a double-clicked document to the ALREADY-RUNNING app as
            // an Apple Event, not as argv and not as a second process — so neither
            // the argv scan nor the single-instance plugin ever sees it. Without
            // this arm, double-clicking a .md in Finder raised the window and did
            // nothing else, while drag-drop and File > Open worked fine.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        let path = path.to_string_lossy().to_string();
                        if is_markdown(&path) {
                            deliver_launch_file(_app, path);
                            // One document per open; ignore any extras rather than
                            // racing several loads into the same window.
                            break;
                        }
                    }
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::md_arg;

    fn v(args: &[&str]) -> Vec<String> {
        args.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn md_arg_skips_argv0_and_finds_markdown() {
        assert_eq!(md_arg(&v(&["dumont.exe", "C:\\notes\\a.md"])), Some("C:\\notes\\a.md".into()));
        assert_eq!(md_arg(&v(&["dumont.exe", "C:\\notes\\b.markdown"])), Some("C:\\notes\\b.markdown".into()));
    }

    #[test]
    fn md_arg_ignores_non_markdown_and_flags() {
        assert_eq!(md_arg(&v(&["dumont.exe"])), None);
        assert_eq!(md_arg(&v(&["dumont.exe", "--flag", "notes.txt"])), None);
        // argv[0] itself never matches, even if the exe path looked odd
        assert_eq!(md_arg(&v(&["weird.md"])), None);
    }

    #[test]
    fn md_arg_takes_first_markdown_among_args() {
        assert_eq!(
            md_arg(&v(&["dumont.exe", "--verbose", "x.md", "y.md"])),
            Some("x.md".into())
        );
    }
}
