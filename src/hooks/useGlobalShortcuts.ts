import { useEffect, useRef } from "react";
import { IS_MAC } from "../utils/platform";
import { shortcutKey } from "../utils/shortcutKey";

/** Everything the global keyboard handler needs. Kept in a ref so the window
 *  listener is attached once and never re-bound on a handler/state change. */
export interface ShortcutHandlers {
    handleOpenFile: () => void;
    handleSaveFile: () => void;
    handleSaveAs: () => void;
    handleNewFile: () => void;
    handleToggleMode: () => void;
    handleToggleSplit: () => void;
    /** Toggle OS fullscreen (F11). Cross-platform via the Tauri window API. */
    toggleFullscreen: () => void;
    handleToggleFileExplorer: () => void;
    handleToggleTOC: () => void;
    /** Toggle the backlinks panel (Ctrl+Shift+B). */
    handleToggleBacklinks: () => void;
    /** Toggle the version-history panel (Ctrl+Shift+H). */
    handleToggleHistory: () => void;
    openCheatsheet: () => void;
    openPalette: () => void;
    openSettings: () => void;
    /** Open (never toggle) the find bar for the current view, and focus it. Only
     *  invoked when the editor's own keymap has not already claimed the key. */
    openFind?: () => void;
    /** Open cross-file search (Ctrl+Shift+F). */
    openSearch?: () => void;
    /** Close the active tab (Ctrl+W). */
    closeActiveTab?: () => void;
    /** Switch to the previous/next tab (Alt+Left/Right, Ctrl+Shift+Tab / Ctrl+Tab). */
    prevTab?: () => void;
    nextTab?: () => void;
    /** Reopen the most recently closed tab (Ctrl+Shift+T; Cmd+Shift+T on macOS). */
    reopenClosedTab?: () => void;
    /** Jump to a tab by index; -1 means the last tab (Ctrl+1..9; Cmd+1..9 on macOS). */
    gotoTab?: (index: number) => void;
    hasFile: boolean;
    content: string;
    /**
     * True while any dialog is up. Only Mod+F reads it, and only because find is
     * the shortcut whose failure mode is actively harmful: the find bar renders
     * at z-40, every dialog overlays it at z-100 or above, and the bar takes
     * focus when it opens. Without this the user types into an input they cannot
     * see, behind the dialog they are looking at, and Escape closes the find bar
     * instead of the dialog. The other shortcuts here also fire under a dialog,
     * which is worth revisiting, but they do not steal focus to do it.
     */
    modalOpen?: boolean;
}

// Inputs that hold no caret. A clicked checkbox keeps focus on Windows, and the
// reader's task checkboxes are exactly that: counting them as text fields made
// Alt+Left/Right stop switching tabs after ticking a task.
const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "color", "range", "image"]);

/** True when the key went to something the user is typing into. */
function isEditable(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el) return false;
    if (el.tagName === "INPUT") return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type);
    return el.tagName === "TEXTAREA" || el.isContentEditable === true;
}

/**
 * App-wide keyboard shortcuts, mounted once on the window. Reads the latest
 * handlers/state through a ref so the listener never has to be torn down and
 * re-added on a keystroke (which an effect dep-array on `content` would force).
 *
 * `mac` defaults to the real platform; tests pass it to exercise the other one.
 */
export function useGlobalShortcuts(handlers: ShortcutHandlers, { mac = IS_MAC }: { mac?: boolean } = {}) {
    const ref = useRef(handlers);
    ref.current = handlers;

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const s = ref.current;
            // The physical key on a non-Latin layout, so Ctrl+S is still save. SHC-13.
            const key = shortcutKey(e);
            // The tab chords no menu accelerator covers (reopen, jump to N). Cmd on
            // macOS, where the cheatsheet advertises it, and Ctrl as well there
            // because it was the only chord that worked before. Off macOS, Meta is
            // the Windows / Super key and belongs to the OS (Win+1 launches the
            // first taskbar app), so only Ctrl counts. Never both held together.
            const tabMod = mac ? e.metaKey !== e.ctrlKey : e.ctrlKey && !e.metaKey;
            // F11 - Toggle fullscreen. The universal fullscreen key on Windows
            // and Linux. macOS reserves F11 for Show Desktop, so there it is the
            // native View menu's Toggle Full Screen (⌃⌘F, menu.rs) or the
            // palette's Toggle fullscreen, and the cheatsheet says so. No file
            // needed: it works on the welcome screen too. FULLSCREEN-01.
            if (key === "F11") {
                e.preventDefault();
                s.toggleFullscreen();
                return;
            }
            // Mod+Shift+E - Toggle file explorer (check before Mod+E).
            // Match both cases: with CapsLock on, Shift INVERTS it, so Shift+e reports
            // "e" and a check for "E" alone silently does nothing. Every other shortcut
            // in this file already guards for that; these two were missed.
            //
            // Takes Cmd as well as Ctrl, unlike the Ctrl+E toggle-mode handler below,
            // and the asymmetry is the point: the File Explorer menu item carries no
            // accelerator (menu.rs), so nothing else covers Cmd+Shift+E and a
            // ctrlKey-only test left it dead on macOS. Cmd+E IS a menu accelerator,
            // so widening that one would toggle the mode twice and look like nothing
            // happened. !altKey for the AltGr reason noted on the F handlers below.
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (key === "e" || key === "E")) {
                e.preventDefault();
                if (s.hasFile) s.handleToggleFileExplorer();
                return;
            }
            // Ctrl+Shift+O - Toggle TOC (check before Ctrl+O). Same CapsLock trap.
            if (e.ctrlKey && e.shiftKey && (key === "o" || key === "O")) {
                e.preventDefault();
                if (s.hasFile) s.handleToggleTOC();
                return;
            }
            // Ctrl+Shift+B - Toggle the backlinks panel. Shift is what makes this
            // safe to bind: the editor owns Mod-b (bold), and taking Ctrl+B here
            // would silently break it.
            if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && (key === "b" || key === "B")) {
                e.preventDefault();
                if (s.hasFile) s.handleToggleBacklinks();
                return;
            }
            // Ctrl+Shift+H - Toggle version history. Nothing else claims it: the
            // editor binds Mod-h for replace, which is unshifted.
            if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && (key === "h" || key === "H")) {
                e.preventDefault();
                if (s.hasFile) s.handleToggleHistory();
                return;
            }
            // Ctrl+O - Open file (without Shift). Match both cases so CapsLock
            // (where an unshifted key reports uppercase) doesn't dead-zone it.
            if (e.ctrlKey && !e.shiftKey && (key === "o" || key === "O")) {
                e.preventDefault();
                s.handleOpenFile();
            }
            // Ctrl+S - Save file. Match "s" AND "S": with CapsLock on, an unshifted
            // Ctrl+S reports e.key === "S", which previously fell through and made
            // the keypress silently do nothing (while Ctrl+Shift+S still worked).
            if (e.ctrlKey && !e.shiftKey && (key === "s" || key === "S")) {
                e.preventDefault();
                if (s.hasFile || s.content) s.handleSaveFile();
            }
            // Ctrl+Shift+S - Save As
            if (e.ctrlKey && e.shiftKey && (key === "s" || key === "S")) {
                e.preventDefault();
                if (s.hasFile || s.content) s.handleSaveAs();
            }
            // Ctrl+N - New file (case-insensitive for the CapsLock case)
            if (e.ctrlKey && !e.shiftKey && (key === "n" || key === "N")) {
                e.preventDefault();
                s.handleNewFile();
            }
            // Ctrl+E - Toggle preview/code mode (without Shift, case-insensitive)
            if (e.ctrlKey && !e.shiftKey && (key === "e" || key === "E")) {
                e.preventDefault();
                if (s.hasFile) s.handleToggleMode();
            }
            // Ctrl+\ - Toggle split view
            if (e.ctrlKey && !e.shiftKey && key === "\\") {
                e.preventDefault();
                if (s.hasFile) s.handleToggleSplit();
            }
            // Ctrl+W - close the active tab (falls back to the welcome screen
            // when it's the last one). The webview doesn't reserve Ctrl+W.
            if (e.ctrlKey && !e.shiftKey && (key === "w" || key === "W")) {
                e.preventDefault();
                if (s.hasFile) s.closeActiveTab?.();
                return;
            }
            // Mod+Shift+F - search across all files in the folder (checked
            // before the unshifted Mod+F find-in-document below).
            //
            // Both F shortcuts accept Cmd as well as Ctrl, and that is the one
            // thing to preserve here. Find is deliberately absent from the
            // native menu (see menu.rs), so unlike Cmd+Shift+O / B / H there is
            // no accelerator quietly covering the mac case: a ctrlKey-only test
            // left both of these dead on macOS while the cheatsheet advertised
            // them as ⌘. Do NOT "tidy" this into the ctrlKey-only form the
            // Ctrl+Shift+B / H handlers above use. Those stay Ctrl-only because
            // their menu accelerator already fires on macOS and handling the key
            // here too would run them twice. (Their !e.metaKey guard is not what
            // does that work; REQUIRING e.ctrlKey is. !e.metaKey only rejects
            // Ctrl and Cmd held together.)
            //
            // !altKey on all three widened handlers: it keeps Opt+Cmd+F for the
            // editor's replace, and on Windows and Linux it keeps AltGr chords
            // out, since AltGr reports as ctrlKey+altKey and would otherwise be
            // swallowed here.
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (key === "f" || key === "F")) {
                e.preventDefault();
                if (s.hasFile) s.openSearch?.();
                return;
            }
            // Mod+F - find in the current view. !altKey keeps Opt+Cmd+F, the
            // editor's replace, out of here.
            //
            // The defaultPrevented check is what lets this cover code and split
            // view as well as the reader. CodeMirror's own Mod-f binding lives on
            // the editor's DOM and preventDefaults when it fires (because its run
            // returns true); this listener is on window in the BUBBLE phase, so by
            // the time it runs the editor has already had its say. Flag set means
            // a focused editor handled it; flag clear means none did, which is the
            // case that used to fall through to nothing: split view with the caret
            // in the preview pane, or code mode with focus on <body>.
            //
            // It is belt and braces rather than load-bearing, and that is worth
            // knowing before anyone is afraid to touch it. If both paths ever ran,
            // the keymap and the "open" action do the same idempotent thing, so
            // the user would see one bar and one focus. Choosing "open" over
            // "toggle" for the keyboard is what makes that true: a toggle would
            // have opened and immediately closed.
            //
            // Do NOT switch this listener to capture phase. In capture, window
            // runs FIRST, the flag is always clear, and the editor's own binding
            // stops being reachable at all.
            //
            // modalOpen is a separate gate and NOT redundant: no dialog in this app
            // preventDefaults an F chord, so without it Mod+F opens the find bar
            // underneath whatever dialog is up and steals focus into it.
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (key === "f" || key === "F")) {
                if (s.hasFile && !s.modalOpen && !e.defaultPrevented && s.openFind) {
                    e.preventDefault();
                    s.openFind();
                }
            }
            // Alt+Left / Alt+Right - switch to the previous/next tab. Alt (not
            // Ctrl) keeps Ctrl+Arrow free for word-wise caret movement in the
            // editor. TABS-01.
            //
            // Only when nothing that edits text has the key. Alt+Arrow is caret
            // movement too: word-wise on macOS (CodeMirror's standardKeymap) and
            // syntax-wise elsewhere (its defaultKeymap's cursorSyntaxLeft), and
            // plain inputs move by word natively. Without this one keypress moved
            // the caret AND switched tabs. defaultPrevented is the same signal the
            // Mod+F handler reads: a CodeMirror binding preventDefaults when its
            // run returns true, and this listener is in the bubble phase, so it
            // sees that. The editable-target test covers the rest: a native input
            // moves its caret without preventDefault, and cursorSyntaxLeft returns
            // false at the start of a document, which would otherwise let a
            // keypress in the editor switch tabs only sometimes. Inside the editor
            // the tab route is Ctrl+Tab / Ctrl+PageUp / Ctrl+PageDown below.
            if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (key === "ArrowLeft" || key === "ArrowRight")) {
                if (e.defaultPrevented || isEditable(e.target)) return;
                e.preventDefault();
                if (s.hasFile) (key === "ArrowLeft" ? s.prevTab : s.nextTab)?.();
                return;
            }
            // Ctrl+Tab / Ctrl+Shift+Tab - cycle tabs (the browser/VS Code pair),
            // and Ctrl+PageDown / Ctrl+PageUp as the other common alias. TABS-16.
            if (e.ctrlKey && !e.altKey && !e.metaKey && key === "Tab") {
                e.preventDefault();
                if (s.hasFile) (e.shiftKey ? s.prevTab : s.nextTab)?.();
                return;
            }
            if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && key === "PageDown") {
                e.preventDefault();
                if (s.hasFile) s.nextTab?.();
                return;
            }
            if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && key === "PageUp") {
                e.preventDefault();
                if (s.hasFile) s.prevTab?.();
                return;
            }
            // Mod+Shift+T - reopen the most recently closed tab. TABS-15.
            if (tabMod && e.shiftKey && !e.altKey && (key === "t" || key === "T")) {
                e.preventDefault();
                s.reopenClosedTab?.();
                return;
            }
            // Mod+1..9 - jump to tab N (Mod+9 = last tab, like browsers). TABS-16.
            if (tabMod && !e.altKey && !e.shiftKey && key >= "1" && key <= "9") {
                e.preventDefault();
                if (s.hasFile) s.gotoTab?.(key === "9" ? -1 : Number(key) - 1);
                return;
            }
            // ? - Show cheatsheet (only when no input is focused)
            if (key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
                if (!isEditable(e.target)) {
                    e.preventDefault();
                    s.openCheatsheet();
                }
            }
            // Ctrl+P / Ctrl+Shift+P - command palette
            if ((e.ctrlKey || e.metaKey) && (key === "p" || key === "P")) {
                e.preventDefault();
                s.openPalette();
            }
            // Ctrl+, - Settings
            if ((e.ctrlKey || e.metaKey) && key === ",") {
                e.preventDefault();
                s.openSettings();
            }
            // AI assist - Alt+J everywhere, Cmd+J on macOS. Handled here (window
            // level) rather than only in the editor so it fires regardless of
            // focus; the editor opens the bubble via the dumont:ai-assist
            // listener. (Ctrl+J is reserved by WebView2 on Windows, hence Alt+J.)
            const isAltJ = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (key === "j" || key === "J" || e.code === "KeyJ");
            const isCmdJ = e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (key === "j" || key === "J");
            if (isAltJ || isCmdJ) {
                e.preventDefault();
                window.dispatchEvent(new CustomEvent("dumont:ai-assist"));
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        // Defense-in-depth for Ctrl+J: Edge/Chrome/WebView2 treat Ctrl+J as a
        // "browser accelerator" for Downloads. On WebView2 (Windows) the page
        // never sees this keydown, so JS can't help — users have Alt+J as the
        // working alias there. On WebKitGTK (Linux) and WKWebView (macOS) the
        // event DOES reach the page; we capture-phase preventDefault here so the
        // host webview's default action is suppressed regardless of which
        // element is focused (textarea, palette input, settings, etc.).
        const blockCtrlJ = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && shortcutKey(e).toLowerCase() === "j") {
                e.preventDefault();
            }
        };
        window.addEventListener("keydown", blockCtrlJ, { capture: true });

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keydown", blockCtrlJ, { capture: true } as EventListenerOptions);
        };
    }, [mac]);
}
