import { useState, useEffect, useCallback, useRef, useMemo, useReducer, lazy, Suspense, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { recentPathFromMenuId } from "./utils/menuActions";
import { open, save, ask } from "@tauri-apps/plugin-dialog";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { Window } from "@tauri-apps/api/window";

import { revealItemInDir } from "@tauri-apps/plugin-opener";

import { ThemeProvider } from "./context/ThemeContext";
import { useTheme } from "./context/useTheme";
import { TitleBar } from "./components/TitleBar";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { CodeEditor, type FindActionRunner } from "./components/CodeEditor";
// Already in the main chunk with CodeEditor; used to focus the editor after a tab click.
import { EditorView } from "@codemirror/view";
import { StatusBar } from "./components/StatusBar";
import { ModeToggle, type ViewMode } from "./components/ModeToggle";
import { isOpenablePath, OPENABLE_EXTENSIONS, saveFiltersFor, SOURCE_EXTENSIONS, sourceLanguageFor, TEXT_EXTENSIONS } from "./utils/sourceFiles";
import { ToastStack } from "./components/Toast";
import { SplitDivider } from "./components/SplitDivider";
import { usePaletteCommands } from "./hooks/usePaletteCommands";
import { useModals } from "./hooks/useModals";
import { useToast } from "./hooks/useToast";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useDebouncedValue } from "./hooks/useDebouncedValue";
import { usePersistedState } from "./hooks/usePersistedState";
import { useSetting, useSettings } from "./settings/useSettings";
import { useFullscreen } from "./hooks/useFullscreen";
import { useScrollSync } from "./hooks/useScrollSync";
import { useAutosave } from "./hooks/useAutosave";
import { useExternalChangeWatcher } from "./hooks/useExternalChangeWatcher";

// === Lazy-loaded screens / dialogs ===
//
// Cold-start budget: the welcome screen is what the user sees first, and it
// doesn't need react-markdown, the export module, the settings modal, the
// command palette, or any sidebar panel to render. Importing them eagerly meant
// 300 kB+ of JS had to parse before the welcome screen could paint. Each of
// these is now its own chunk, fetched only when its surface is mounted.
//
// React.lazy expects a default export; our components are named exports, so
// we adapt with the `.then(m => ({ default: m.X }))` shim.
const MarkdownPreview = lazy(() =>
    import("./components/MarkdownPreview").then((m) => ({ default: m.MarkdownPreview }))
);
const FileExplorer = lazy(() =>
    import("./components/FileExplorer").then((m) => ({ default: m.FileExplorer }))
);
const TableOfContents = lazy(() =>
    import("./components/TableOfContents").then((m) => ({ default: m.TableOfContents }))
);
const BacklinksPanel = lazy(() =>
    import("./components/BacklinksPanel").then((m) => ({ default: m.BacklinksPanel }))
);
const SettingsModal = lazy(() =>
    import("./components/SettingsModal").then((m) => ({ default: m.SettingsModal }))
);
const StatsDialog = lazy(() =>
    import("./components/StatsDialog").then((m) => ({ default: m.StatsDialog }))
);
const CommandPalette = lazy(() =>
    import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette }))
);
const GlobalSearch = lazy(() =>
    import("./components/GlobalSearch").then((m) => ({ default: m.GlobalSearch }))
);
const ShortcutCheatsheet = lazy(() =>
    import("./components/ShortcutCheatsheet").then((m) => ({ default: m.ShortcutCheatsheet }))
);
const UnsavedChangesDialog = lazy(() =>
    import("./components/UnsavedChangesDialog").then((m) => ({ default: m.UnsavedChangesDialog }))
);
const AIPanel = lazy(() =>
    import("./components/AIPanel").then((m) => ({ default: m.AIPanel }))
);
const HistoryPanel = lazy(() =>
    import("./components/HistoryPanel").then((m) => ({ default: m.HistoryPanel }))
);
// Update popup — mounts on every launch, renders nothing unless a newer
// signed release is found on GitHub (and the user hasn't skipped it).
const UpdateDialog = lazy(() =>
    import("./components/UpdateDialog").then((m) => ({ default: m.UpdateDialog }))
);
import { getRecentFiles } from "./utils/persistence";
import {
  addRecentFile,
  clearRecentFiles,
  aiKeyStatus,
  initAIKey,
  getLastFile,
  getSavedViewMode,
  getSession,
  setSession,
  getSplitRatio,
  setLastFile,
  setSavedViewMode,
  setSplitRatio,
  type SessionTab,
} from "./utils/persistence";
import { readDrafts, restoreDraft, writeDrafts, type RecoveryDraft } from "./utils/draftRecovery";
import { claimBoot } from "./utils/boot";
import { resolveRelativePath } from "./utils/resolveRelativePath";
import { errMessage } from "./utils/errors";
import { revealMainWindow } from "./utils/appWindow";
// Every write to a document goes through saveDocument, which is also what records
// a version-history snapshot. See src/utils/saveDocument.ts for the one exception.
import { isConflictError, saveDocument } from "./utils/saveDocument";
import { recordAutosaveFailure, type AutosaveFailure } from "./utils/autosaveRetry";
import { saveThenClose } from "./utils/saveCloseTab";
import { setHistoryConfig } from "./utils/history";
import { TabBar, type TabBarItem } from "./components/TabBar";
import { ConflictBar } from "./components/ConflictBar";
import { TabContextMenu } from "./components/TabContextMenu";
import {
  findTabByPath,
  nextActiveAfterClose,
  nextUntitledName,
  findReusableUntitledTab,
  mergeRestoredTabs,
  computeTabLabels,
  moveTab,
  closeTabDecision,
  resolveTab,
  backgroundTabsToAutosave,
  markTabSaved,
  externalChangeDecision,
  collectDirtyTabs as computeDirtyTabs,
  type TabState,
} from "./utils/tabsModel";
import { countSourceWords, countWords } from "./utils/documentStats";
import { liveInnerHtml } from "./utils/previewCopy";
import { PreviewFindBar } from "./components/PreviewFindBar";
// The interactive feature guide, shipped as raw markdown so it opens as a real,
// editable document (offered at the end of the welcome tour / from the palette).
import tutorialMarkdown from "./assets/tutorial.md?raw";

interface FileData {
  path: string;
  name: string;
  content: string;
  size: number;
  line_count: number;
  /** Last-modified time (ms since epoch) — used to detect external edits. */
  modified: number;
}

/** The left sidebar holds exactly one panel at a time, or none. */
type OpenLeftPanel = "explorer" | "toc" | "backlinks" | "history";
type LeftPanel = OpenLeftPanel | null;

// Platform-aware AI shortcut hint. Windows uses Alt+J because WebView2 reserves
// Ctrl+J for its Downloads UI before the page sees it; macOS shows ⌘J. (AI-02.)

// Width of the right-side AI panel; the editor/preview area reserves this much
// padding-right when it's open so content reflows beside it (not under it).
const AI_PANEL_WIDTH = 400;

// Width of whichever left panel is open, and the same reservation on the other
// side. Keep it in step with the `w-72` on the asides in FileExplorer,
// TableOfContents, BacklinksPanel and HistoryPanel; all four are 18rem.
//
// The left side went without this for a long time and looked fine, because reader
// mode centers its column inside margins wide enough to hide the overlap. It stops
// looking fine the moment anything is flush left: restoring a snapshot drops the
// editor into split mode, and the merge view's diff gutter and the opening words of
// every changed line end up underneath the panel.
const LEFT_PANEL_WIDTH = 288;

// The padding that keeps a region clear of the open side panels. The widths are
// variables set on the app root (panelInsetVars); see there. RLL-03.
const PANEL_INSET_STYLE: CSSProperties = {
  paddingLeft: "var(--panel-inset-left)",
  paddingRight: "var(--panel-inset-right)",
  transition: "padding-left 0.15s ease, padding-right 0.15s ease",
};

// What the review banner says when Agent mode is the one proposing the change. A
// version-history restore drives the same merge view and supplies its own label.
const AI_REVIEW_LABEL = "AI suggested changes";

// The palette's theme commands come from the same list Settings renders, which is
// the registry (src/themes). This was a fifth hand-kept copy of the theme names.

function AppContent() {
  const { theme, setTheme } = useTheme();
  // File state
  const [filePath, setFilePath] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [content, setContent] = useState<string>("");
  const [originalContent, setOriginalContent] = useState<string>("");
  const [fileSize, setFileSize] = useState<number>(0);

  // UI state
  const [savedMode, setMode] = usePersistedState<ViewMode>(getSavedViewMode, setSavedViewMode);
  // A TOML, YAML or JSON file has no reader view: it is always shown in the
  // editor. That is derived here rather than written into the saved mode, so the
  // next Markdown tab comes back in whatever view the user left it in.
  const sourceLang = sourceLanguageFor(fileName);
  const mode: ViewMode = sourceLang ? "code" : savedMode;
  const sourceLangRef = useRef(sourceLang);
  sourceLangRef.current = sourceLang;
  // The view switches a user reaches for (shortcuts, palette) do nothing on a
  // config file, rather than silently changing the view of the next Markdown tab.
  const setUserMode = useCallback((m: ViewMode | ((prev: ViewMode) => ViewMode)) => {
    if (!sourceLangRef.current) setMode(m);
  }, [setMode]);
  // Every dialog, as one thing. See useModals: it also hands out a STABLE onClose per
  // dialog, which is what stops the focus traps being torn down and re-attached on every
  // render of this component.
  const modals = useModals();
  // Depend on these, not on `modals`. The object itself is rebuilt whenever a dialog opens
  // or closes (it carries `open`), so a callback listing `modals` would churn on every
  // dialog toggle. `showModal`/`hideModal` are []-stable, and `modals.close` is memoised.
  const { settingsJson, openSettings, show: showModal, hide: hideModal, close: closeModal } = modals;
  const showCheatsheet = modals.open.cheatsheet;
  const showPalette = modals.open.palette;
  const showSettings = modals.open.settings;
  const showStats = modals.open.stats;
  const showSearch = modals.open.search;
  const showUnsavedBeforeClose = modals.open.unsavedBeforeClose;

  // Settings' close does one extra thing, so it cannot be the bare closer. Memoised for
  // the same reason the closers are: SettingsModal keys its focus trap on onClose, and
  // changing the theme from inside it re-renders App, so a fresh arrow here would tear the
  // trap down and throw the user's keyboard position away mid-dialog.
  const handleCloseSettings = useCallback(() => {
    closeModal.settings();
  }, [closeModal]);
  // Open-file tabs. The live state above is always the ACTIVE tab; `tabs` holds
  // the snapshots of every open file (incl. the active one). TABS-01.
  const [tabs, setTabs] = useState<TabState[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  // Tabs whose file changed on disk while they held edits of their own. Neither version is
  // obviously the one to keep, so autosave skips these until the user picks one. EXT-03.
  const [conflictedTabs, setConflictedTabs] = useState<ReadonlySet<string>>(() => new Set());
  const conflictedTabsRef = useRef(conflictedTabs);
  conflictedTabsRef.current = conflictedTabs;
  const markConflicted = useCallback((id: string | null) => {
    if (id === null || conflictedTabsRef.current.has(id)) return;
    const next = new Set(conflictedTabsRef.current).add(id);
    conflictedTabsRef.current = next;
    setConflictedTabs(next);
  }, []);
  const clearConflict = useCallback((id: string | null) => {
    if (id === null || !conflictedTabsRef.current.has(id)) return;
    const next = new Set(conflictedTabsRef.current);
    next.delete(id);
    conflictedTabsRef.current = next;
    setConflictedTabs(next);
  }, []);
  const [conflictFocus, setConflictFocus] = useState<string | null>(null);
  const clearConflictFocus = useCallback(() => setConflictFocus(null), []);
  // Bumped on every genuine document swap (tab switch, file open, new file) so
  // the editor can reset its undo history and Ctrl+Z can't reach into the
  // previously-shown document. See CodeEditor's docSwapId effect. TABS-03.
  const [docSwapId, setDocSwapId] = useState(0);
  const bumpDocSwap = useCallback(() => setDocSwapId((n) => n + 1), []);
  const [splitRatio, setSplitRatioState] = usePersistedState<number>(getSplitRatio, setSplitRatio);
  // The endpoint and model come from settings.json. The API KEY stays in the OS
  // keychain and never enters the webview (SECURITY-01): Rust reads it itself when
  // it makes a request, so the config the AI surfaces receive carries no secret.
  // All the frontend keeps is whether a key EXISTS, to prompt the user when one
  // does not.
  const { values: settingValues } = useSettings();
  const [hasAiKey, setHasAiKey] = useState(false);
  const [aiKeyRevision, refreshAiKey] = useReducer((revision: number) => revision + 1, 0);
  const aiConfig = useMemo(() => ({
    endpoint: (settingValues["ai.endpoint"] as string) ?? "",
    model: (settingValues["ai.model"] as string) ?? "",
  }), [settingValues]);
  // Preferences, from settings.json. Every consumer reads the same context, so
  // a change made in the Settings window, from the command palette, or by
  // hand-editing the file arrives here the same way.
  const [aiEnabled] = useSetting<boolean>("ai.enabled");
  // The Alt+J listener below mounts once, so it reads the flag through a ref
  // rather than capturing a stale value.
  const aiEnabledRef = useRef(aiEnabled);
  aiEnabledRef.current = aiEnabled;

  // The same trick, for the same reason. loadFileDirect is deliberately a stable
  // callback (its identity is load-bearing: see the DRAG_DROP listener below), so it
  // captured settingValues from the FIRST render and kept them forever. Toggling
  // "open files in reader mode" therefore did nothing at all until the app was
  // restarted, while the comment at the read site promised it applied live.
  const settingsRef = useRef(settingValues);
  settingsRef.current = settingValues;
  useEffect(() => { if (!aiEnabled) setShowAIPanel(false); }, [aiEnabled]);
  const [typewriterModeEnabled, setTypewriterModeEnabled] = useSetting<boolean>("editor.typewriterMode");
  const [toolbarVisible, setToolbarVisible] = useSetting<boolean>("editor.toolbar");
  const [wordWrapEnabled] = useSetting<boolean>("editor.wordWrap");
  const [readerWidth] = useSetting<string>("appearance.readerWidth");
  const [spellCheckEnabled] = useSetting<boolean>("editor.spellCheck");
  const [minimapEnabled, setMinimapEnabled] = useSetting<boolean>("editor.minimap");
  const [readerMinimapEnabled, setReaderMinimapEnabled] = useSetting<boolean>("editor.readerMinimap");
  const [autoSaveEnabled] = useSetting<boolean>("files.autoSave");
  const [historyEnabled, setHistoryEnabled] = useSetting<boolean>("files.history");
  const [historyLimit] = useSetting<number>("files.historyLimit");
  const [historyInterval] = useSetting<number>("files.historyInterval");

  // Push the history settings to the save path. saveDocument() is called from a
  // hook and from five callbacks, none of which should have to carry three
  // preferences to reach it, so the module holds them and this keeps them current.
  // Runs before any save can: an effect on mount beats the user's first keystroke.
  useEffect(() => {
    setHistoryConfig({
      enabled: historyEnabled,
      limit: historyLimit,
      intervalSecs: historyInterval,
    });
  }, [historyEnabled, historyLimit, historyInterval]);

  const [cursorPosition, setCursorPosition] = useState({ line: 1, col: 1 });
  // True while the launch-time file resolution (OS-opened CLI file, then
  // last-session restore) is still in flight. Shows a neutral splash instead
  // of flashing the WelcomeScreen for a frame. Starts true unconditionally:
  // whether a CLI file exists is only known after asking the backend, and the
  // no-file case resolves in a couple of milliseconds anyway.
  const [booting, setBooting] = useState<boolean>(true);
  // Editor selection range. Collapsed (start === end) means no selection;
  // when start < end we surface a "N words selected" chip in the status bar.
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [isLoading, setIsLoading] = useState(false);

  // Unsaved-changes dialog for window close (Alt+F4, taskbar close, the title
  // bar X). The Tauri close-requested handler below intercepts ALL of them.
  // Pending dirty-tab close, awaiting the Save/Discard/Cancel dialog. TABS-05.
  const [closeTabPrompt, setCloseTabPrompt] = useState<{ id: string; fileName: string } | null>(null);
  // Find bar over the reader-mode preview (Mod+F when mode === "preview").
  const [previewFindOpen, setPreviewFindOpen] = useState(false);
  // Bumped on every request to OPEN the reader find bar. See the same signal in
  // CodeEditor: a repeat Mod+F has to refocus a bar that is already open, and
  // "open" is not a state change when it is already true.
  const [previewFindFocusSignal, setPreviewFindFocusSignal] = useState(0);
  // The editor's own find bar lives inside CodeEditor, which registers an action
  // here on mount. Held in a ref, not state: storing the callback in state would
  // re-render App on every editor mount, and nothing renders off its value.
  const editorFindActionRef = useRef<FindActionRunner | null>(null);
  const registerFindAction = useCallback((run: FindActionRunner | null) => {
    editorFindActionRef.current = run;
  }, []);
  // Whether the editor's bar is open. This one IS state, unlike the callback
  // above, because the title-bar button renders its pressed state from it.
  const [editorFindOpen, setEditorFindOpen] = useState(false);
  // Autosave: save a moment after the user stops typing (Settings → Editor).

  // Sidebar panel state.
  //
  // The LEFT panels share one strip of screen, so at most one is ever open. They
  // used to be independent booleans, with each toggle responsible for clearing
  // every other one by hand. That is fine for two and a liability at four: it is
  // twelve calls that all have to stay in step, and the one you forget does not
  // fail loudly, it just quietly draws two panels on top of each other. One slot
  // makes the exclusion structural, so a fifth panel cannot reintroduce the bug.
  const [leftPanel, setLeftPanel] = useState<LeftPanel>(null);
  const showFileExplorer = leftPanel === "explorer";
  const showTOC = leftPanel === "toc";
  const showBacklinks = leftPanel === "backlinks";
  const showHistory = leftPanel === "history";

  // The AI panel is on the RIGHT and coexists with any of the above.
  const [showAIPanel, setShowAIPanel] = useState(false);
  // Bumped when some OTHER document lands on disk, which is the only thing that can
  // change the open document's backlinks. Backlinks are links FROM other files TO
  // this one, so saving the file you are looking at cannot alter them, and bumping
  // on its autosave would make the panel re-walk the entire folder every 1.5 s while
  // you type, to render the identical list straight back. Save As needs no bump
  // either: it changes the path, which re-keys the panel's scan on its own.
  const [savedTick, setSavedTick] = useState(0);
  const bumpSaved = useCallback(() => setSavedTick((n) => n + 1), []);
  // Proposed document from Agent mode, shown as an inline diff for accept/reject.
  const [proposedDoc, setProposedDoc] = useState<string | null>(null);
  // What the review banner calls the proposal. The merge view is shared between
  // Agent mode and a version-history restore, and they are not the same claim: a
  // restore is the user's own older draft, and announcing it as "AI suggested
  // changes" would credit an AI with the writing and misdescribe what accepting a
  // chunk actually does.
  const [reviewLabel, setReviewLabel] = useState(AI_REVIEW_LABEL);

  // Preview scroll position
  const [previewLine, setPreviewLine] = useState(1);

  // Toast notifications (state + show/hide helpers live in a hook).
  const { toasts, showToast, dismissToast } = useToast();

  // Export HTML content ref - captures from visible preview
  const previewRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  // Bidirectional scroll sync between editor and preview (split mode only).
  const { registerCodeScroller, registerPreviewScroller, onCodeScrollFraction, onPreviewScrollFraction } =
    useScrollSync(mode);

  // Reader-mode find only makes sense over the preview; close it (and drop
  // its highlights) when the user switches to code or split.
  useEffect(() => {
    if (mode !== "preview") setPreviewFindOpen(false);
  }, [mode]);

  // Reveal the window once the tree has mounted and painted the themed
  // background. The window is created hidden (visible:false) so the webview's
  // white pre-load surface never reaches the screen (#98). A failsafe timeout in
  // main.tsx and a fallback in the ErrorBoundary guarantee it still shows even
  // if a crash stops this effect from running.
  useEffect(() => {
    revealMainWindow();
  }, []);

  // Derived state
  const isDirty = content !== originalContent;
  // "Has a buffer" — true once a file is opened OR a blank Untitled buffer is started
  const hasFile = filePath !== null || fileName !== null;

  // The editor's find bar reports its own state up, but only while it is
  // mounted: closing the last tab unmounts CodeEditor and no close is ever
  // reported, so a bar that was open leaves editorFindOpen stuck true. Reopen a
  // file and the Find button would paint pressed over a closed bar until the
  // remounted editor's report corrects it a commit later. Pairs with the
  // preview-side reset on mode above.
  useEffect(() => {
    if (!hasFile) setEditorFindOpen(false);
  }, [hasFile]);

  // Keep the native window title (taskbar / Alt-Tab) in step with the active
  // file and its dirty state, so two Dumont windows are distinguishable and
  // a leading bullet flags unsaved work. Keyed on the dirty BOOLEAN (not raw
  // content) so it doesn't fire an IPC call on every keystroke. TITLE-01.
  useEffect(() => {
    const title = fileName ? `${isDirty ? "• " : ""}${fileName} - Dumont` : "Dumont";
    Window.getCurrent().setTitle(title).catch(() => {/* browser dev mode */});
  }, [fileName, isDirty]);

  // PERF: Typing in the editor calls setContent on every keystroke, which would
  // synchronously re-render every consumer of `content` — including the markdown
  // preview, which runs remark-gfm + rehype-highlight + react-markdown over the
  // entire document. On a few-hundred-line file that's 50-200ms of work and the
  // textarea feels laggy because React can't commit the new value until the tree
  // is reconciled.
  //
  // We debounce the value passed to those heavy consumers by ~80ms — short
  // enough to feel real-time during a normal pause between keystrokes, long
  // enough that fast typing skips many intermediate re-renders. The editor
  // itself still uses live `content` so the glyph you typed appears immediately.
  // (We previously used useDeferredValue here, but under React StrictMode + the
  // bursty state churn at file-open it could starve and leave the preview
  // showing the empty initial value.)
  // Scale the debounce with document size: tiny docs feel instant at 80ms, but a
  // multi-thousand-line doc benefits from coalescing more keystrokes before the
  // (still heavy) full re-parse fires. Combined with the preview's startTransition
  // render, this keeps typing responsive on large files. PREVIEW-01.
  const previewDebounceMs = content.length > 40_000 ? 250 : content.length > 12_000 ? 160 : 80;
  const previewSource = useMemo(() => ({ content, docSwapId }), [content, docSwapId]);
  const deferredSource = useDebouncedValue(previewSource, previewDebounceMs);
  const deferredContent = deferredSource.docSwapId === docSwapId ? deferredSource.content : content;
  // What the Markdown readers (the preview, the outline, the palette's heading
  // list) see. Nothing, for a config file: a `# comment` in TOML or YAML is not
  // a heading, and rendering a large JSON file as prose is wasted work.
  const markdownContent = sourceLang ? "" : deferredContent;

  // Word/char counts feed the status bar — fine to lag a frame behind on huge
  // docs, so they read deferred too. countSourceWords is the SAME pipeline the
  // stats dialog uses (strips frontmatter/code, ignores markdown syntax), so
  // the status bar and the dialog always agree. STATS-01.
  const wordCount = useMemo(() => countSourceWords(deferredContent), [deferredContent]);
  const charCount = deferredContent.length;
  // Selection word count, when the user has a non-empty range highlighted.
  // Reads LIVE `content` (not deferredContent) since the selection range and
  // the underlying text must agree — sliding by 80ms would briefly count words
  // from a stale buffer right after a fast edit. The slice is cheap regardless.
  // Uses countWords (no frontmatter/code stripping): a selection inside a code
  // block should still report what's selected.
  const selectionLength = selectionRange.end - selectionRange.start;
  const selectionWordCount = useMemo(
    () => (selectionLength > 0 ? countWords(content.slice(selectionRange.start, selectionRange.end)) : 0),
    [content, selectionRange.start, selectionRange.end, selectionLength]
  );
  // Average adult reading speed for prose: ~200 wpm.
  const readingTimeMin = useMemo(() => wordCount / 200, [wordCount]);

  // Known on-disk modified time (ms). Compared against a fresh stat on window
  // focus to detect the file changing under us (sync tools, other editors).
  const knownMtimeRef = useRef<number>(0);

  // === Tabs (snapshot-swap) ===
  // The live state (filePath/content/…) IS the active tab. `tabsRef`/`liveRef`
  // mirror state synchronously so the open/switch/close helpers can read and
  // commit without waiting for a re-render. We snapshot the active tab before
  // leaving it and restore the target's snapshot into the live state — so every
  // single-file system (autosave, AI review, external-change) is untouched. TABS-01.
  const tabSeqRef = useRef(0);
  const tabsRef = useRef<TabState[]>([]);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string | null>(null);
  activeTabIdRef.current = activeTabId;
  // Stack of recently-closed tabs (path + caret line) for Ctrl+Shift+T. Only
  // saved files are recoverable; untitled buffers aren't pushed. TABS-15.
  const closedTabsRef = useRef<{ path: string; cursorLine?: number }[]>([]);
  const liveRef = useRef({ filePath, fileName, content, originalContent, fileSize });
  liveRef.current = { filePath, fileName, content, originalContent, fileSize };
  const unavailableTabsRef = useRef<SessionTab[]>([]);
  const draftStoreReady = useRef(false);
  const draftWritesSuspended = useRef(false);
  const draftWarningShown = useRef(false);
  // The line we'd return to when this file is re-activated: the caret line while
  // editing, or the top-visible line in reader mode. TABS-02.
  const currentLineRef = useRef(1);
  currentLineRef.current = mode === "preview" ? previewLine : cursorPosition.line;

  const commitTabs = useCallback((next: TabState[]) => {
    tabsRef.current = next;
    setTabs(next);
  }, []);
  // Counts every change of the tab in front. A file read that comes back to find it moved
  // (the user switched tabs, opened another file or started a note while the disk was slow)
  // must not pull them back or replace the buffer they are now in. See loadFileDirect.
  const activeSeqRef = useRef(0);
  const loadingCountRef = useRef(0);
  const setActiveTab = useCallback((id: string | null) => {
    activeSeqRef.current += 1;
    activeTabIdRef.current = id;
    setActiveTabId(id);
  }, []);
  const newTabId = useCallback(() => `tab-${++tabSeqRef.current}`, []);

  // Every open tab that has unsaved changes, reading the ACTIVE tab from live
  // state (its stored snapshot lags until the next switch) and the rest from
  // their snapshots. Used by the window-close guard so background tabs can't be
  // discarded silently. The dirty-collection logic itself is a pure helper so it
  // stays unit-testable; this wrapper just feeds it the current refs. TABS-04.
  const collectDirtyTabs = useCallback(
    () => computeDirtyTabs(tabsRef.current, activeTabIdRef.current, liveRef.current),
    []
  );

  // Write the live editor state back into the active tab's entry.
  const snapshotActiveTab = useCallback(() => {
    const id = activeTabIdRef.current;
    if (!id) return;
    const live = liveRef.current;
    commitTabs(tabsRef.current.map((t) => (t.id === id ? {
      ...t,
      filePath: live.filePath,
      fileName: live.fileName ?? "Untitled.md",
      content: live.content,
      originalContent: live.originalContent,
      fileSize: live.fileSize,
      knownMtime: knownMtimeRef.current,
      cursorLine: currentLineRef.current,
    } : t)));
  }, [commitTabs]);

  // Load a tab's stored snapshot into the live editor state.
  const applyTabToLive = useCallback((tab: TabState) => {
    setProposedDoc(null); // an AI review belongs to the file we're leaving
    bumpDocSwap(); // new document → editor resets undo history. TABS-03.
    liveRef.current = { ...tab };
    setFilePath(tab.filePath);
    setFileName(tab.fileName);
    setContent(tab.content);
    setOriginalContent(tab.originalContent);
    setFileSize(tab.fileSize);
    knownMtimeRef.current = tab.knownMtime;
    if (tab.filePath) setLastFile(tab.filePath);
    // Restore where you were in this tab — jump to the remembered line, or fall
    // back to the top for a never-focused / line-1 tab. TABS-02.
    const line = tab.cursorLine ?? 1;
    requestAnimationFrame(() => {
      if (line > 1) window.dispatchEvent(new CustomEvent("dumont:goto-line", { detail: { line } }));
      else window.dispatchEvent(new CustomEvent("dumont:scroll-top"));
    });
  }, [bumpDocSwap]);

  // Switch to an already-open tab, snapshotting the current one first.
  const activateTab = useCallback((id: string) => {
    if (id === activeTabIdRef.current) return;
    snapshotActiveTab();
    const target = tabsRef.current.find((t) => t.id === id);
    if (!target) return;
    setActiveTab(id);
    applyTabToLive(target);
  }, [snapshotActiveTab, setActiveTab, applyTabToLive]);

  // Switch to the previous / next tab (Alt+Left / Alt+Right), wrapping around.
  const cycleTab = useCallback((delta: number) => {
    const list = tabsRef.current;
    if (list.length < 2) return;
    const idx = list.findIndex((t) => t.id === activeTabIdRef.current);
    if (idx === -1) return;
    const next = list[(idx + delta + list.length) % list.length];
    activateTab(next.id);
  }, [activateTab]);

  // Load file from path (with unsaved changes check)
  // Declared HERE, above loadFileDirect, because loadFileDirect calls it and therefore
  // has to list it as a dependency. It used to live 1000 lines further down, and the
  // forward reference worked only because the callback body does not run during render.
  // The moment the dependency is declared honestly, a `const` referenced above its own
  // declaration is a temporal-dead-zone ReferenceError at render, not a lint nit.
  const pushRecentsToMenu = useCallback(async () => {
    try {
      await invoke("set_recent_files", {
        files: getRecentFiles().map((f) => ({ path: f.path, name: f.name })),
      });
    } catch {
      // The command exists on every platform but only DOES anything on macOS, where
      // the menu lives (see src-tauri/src/menu.rs). Off macOS it stores the list and
      // installs nothing. A failure here costs the user an Open Recent submenu, which
      // is not worth a toast.
    }
  }, []);

  // `stillWanted`, if given, is asked once the read has come back, and a false answer drops the
  // result: the external-change watcher uses it so a reload judged safe before the read cannot
  // land on a buffer the user typed into during it. Resolves to whether the file was installed.
  const loadFileDirect = useCallback(async (path: string, stillWanted?: () => boolean): Promise<boolean> => {
    const outgoing = filePathRef.current;
    const seq = activeSeqRef.current;
    // Preserve the file we're leaving in its tab before overwriting live state.
    snapshotActiveTab();
    loadingCountRef.current += 1;
    setIsLoading(true);
    try {
      const fileData = await invoke<FileData>("read_file", { path });
      if (stillWanted && !stillWanted()) return false;
      // Another tab came to the front while the read was out. Taking over now would yank the
      // user back and replace whatever is in front with this file, so the file opens behind
      // it instead. A file that already has a tab is left alone: refreshing that tab is the
      // external-change check's job, and it knows whether the tab holds edits.
      if (activeSeqRef.current !== seq) {
        if (findTabByPath(tabsRef.current, fileData.path)) return false;
        addRecentFile(fileData.path, fileData.name);
        void pushRecentsToMenu();
        commitTabs([...tabsRef.current, {
          id: newTabId(), filePath: fileData.path, fileName: fileData.name,
          content: fileData.content, originalContent: fileData.content,
          fileSize: fileData.size, knownMtime: fileData.modified ?? 0,
        }]);
        return true;
      }
      // Snapshot again: the snapshot above is from before the read, and anything typed into
      // the outgoing file while it was out would go with the buffer about to be replaced.
      if (filePathRef.current !== fileData.path) snapshotActiveTab();
      // A pending AI or history review is a diff over the buffer it was made from, and
      // that buffer is about to be replaced. applyTabToLive and handleNewFile already
      // dropped it; this path did not, so opening a file left the previous file's
      // proposal up over the new one, where accepting it wrote the old text in.
      setProposedDoc(null);
      bumpDocSwap(); // new document → editor resets undo history. TABS-03.
      setFilePath(fileData.path);
      setFileName(fileData.name);
      setContent(fileData.content);
      setOriginalContent(fileData.content);
      setFileSize(fileData.size);
      knownMtimeRef.current = fileData.modified ?? 0;
      // Track recents + last-opened for restore-on-launch
      addRecentFile(fileData.path, fileData.name);
      void pushRecentsToMenu();
      setLastFile(fileData.path);
      // Upsert the tab: reuse an existing tab for this path (e.g. a reload),
      // otherwise open a new one. Either way it becomes active. TABS-01.
      const loaded = {
        filePath: fileData.path, fileName: fileData.name,
        content: fileData.content, originalContent: fileData.content,
        fileSize: fileData.size, knownMtime: fileData.modified ?? 0,
      };
      const existing = findTabByPath(tabsRef.current, fileData.path);
      if (existing) {
        commitTabs(tabsRef.current.map((t) => (t.id === existing.id ? { ...t, ...loaded } : t)));
        setActiveTab(existing.id);
      } else {
        const id = newTabId();
        commitTabs([...tabsRef.current, { id, ...loaded }]);
        setActiveTab(id);
      }
      // Snap the new file to the top — but not on a same-path external reload,
      // which should keep the reader where they were. NAV-04.
      if (outgoing !== fileData.path) {
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("dumont:scroll-top")));
      }
      // "Open files in reader" applies to every USER file open, read live so
      // a Settings change takes effect without a restart. Mode is global
      // across tabs, so opening a file mid-edit flips the view — that's the
      // setting's promise. Same-path reloads are excluded: the external-change
      // watcher reloads silently through here (EXT-01) and must not yank an
      // editing session back to preview. New files still force code mode
      // (handleNewFile). READ-01.
      if (outgoing !== fileData.path && settingsRef.current["files.openInReader"]) setMode("preview");
      return true;
    } catch (err) {
      console.error("Failed to load file:", err);
      // Surface the actual error from Rust so "File too large" / "File not
      // found" reaches the user instead of a generic message — without this,
      // hitting the new 50 MB cap looked exactly like a permission error.
      const msg = errMessage(err);
      showToast(msg || "Failed to open file", "error");
      return false;
    } finally {
      // Two opens can overlap, and the first to finish must not end the other's spinner.
      loadingCountRef.current -= 1;
      if (loadingCountRef.current === 0) setIsLoading(false);
    }
  }, [showToast, snapshotActiveTab, commitTabs, setActiveTab, newTabId, bumpDocSwap, setMode, pushRecentsToMenu]);

  // Settings flags above persist themselves via usePersistedState; the matching
  // setters (setSavedViewMode, setSplitRatio, …) are passed into that hook.

  // Cross-component event listeners. The per-toggle events that used to live
  // here are gone: Settings and App both read settings.json through the same
  // context now, so there is nothing to notify. What remains are the events
  // that are genuinely commands, not state changes.
  useEffect(() => {
    const handlers: Array<[string, (e: Event) => void]> = [
      // Opened from the title-bar settings dropdown's "More settings…" entry.
      ["dumont:open-settings", () => openSettings()],
      // Alt+J with no selection opens the docked AI side panel. The editor's
      // ai-assist handler decides bubble (selection) vs panel (no selection).
      // Reads the persisted flag live (this effect mounts once) so the panel
      // can't be opened while AI is switched off in Settings.
      ["dumont:toggle-ai-panel", () => { if (aiEnabledRef.current) setShowAIPanel((v) => !v); }],
    ];
    handlers.forEach(([k, h]) => window.addEventListener(k, h));

    // Note: there used to be a `storage` event listener here that re-read the
    // AI config. It was dead code — the spec only fires `storage` events on
    // OTHER documents/tabs that mutate localStorage, never on the writing
    // document. The actual refresh path is the explicit `setAiConfigState(
    // getAIConfig())` call in SettingsModal's onClose, which works correctly.

    return () => {
      handlers.forEach(([k, h]) => window.removeEventListener(k, h));
    };
    // openSettings is a []-stable useCallback, so listing it honestly costs nothing:
    // the listeners are still attached exactly once.
  }, [openSettings]);

  // Prefetch the heaviest lazy chunks during browser idle so the first time
  // the user actually opens a file or a sidebar, the bundle is already in
  // cache. Without this we'd block the file-open click on a network fetch
  // for ~340 kB of react-markdown. The prefetch is fire-and-forget; if the
  // user never opens a file before closing the app, no harm done.
  useEffect(() => {
    type IdleApi = (cb: () => void, opts?: { timeout?: number }) => number;
    const ric: IdleApi = (typeof window !== "undefined" && (window as unknown as { requestIdleCallback?: IdleApi }).requestIdleCallback)
        ? (window as unknown as { requestIdleCallback: IdleApi }).requestIdleCallback
        : ((cb) => window.setTimeout(cb, 600) as unknown as number);
    const id = ric(() => {
      // Markdown rendering pipeline is the single biggest deferred chunk;
      // pull it in the moment the welcome screen has settled. The other
      // dialogs are tiny and aren't worth racing the network for.
      import("./components/MarkdownPreview").catch(() => {/* offline / cancelled */ });
    }, { timeout: 1500 });
    return () => {
      const cancel = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (cancel) cancel(id);
      else window.clearTimeout(id);
    };
  }, []);

  // Migrate any legacy plaintext key into the keychain, then record whether a key
  // is now saved so the AI surfaces can prompt for one when it is missing. The key
  // itself is never fetched into the webview (SECURITY-01).
  const aiEndpoint = aiConfig.endpoint;
  useEffect(() => {
    let current = true;
    void initAIKey().then(() => aiKeyStatus(aiEndpoint)).then((status) => {
      if (current) setHasAiKey(status === "approved");
    });
    return () => { current = false; };
  }, [aiEndpoint, aiKeyRevision]);

  useEffect(() => {
    // Resolve the launch file once on app start. PULL model: ask the backend
    // for an OS-opened file (double-clicked .md → CLI arg) when WE are ready,
    // instead of the backend pushing an event after an arbitrary delay. The
    // old push design raced the webview: on slow cold starts the event fired
    // before the listener existed and was lost, so the last-session restore
    // won and the app reopened the previous file instead of the clicked one.
    // Once per webview load, StrictMode remounts included: see claimBoot.
    if (!claimBoot()) return;
    (async () => {
      let cliFiles: string[] = [];
      try {
        // `?? []` guards the browser dev path and any backend that answers with
        // null instead of an empty list; the boot logic below assumes an array.
        cliFiles = (await invoke<string[] | null>("get_cli_files")) ?? [];
      } catch {
        // Browser dev mode / older backend without the command — restore only.
      }

      // Assemble the ordered list of paths to reopen and which one is active.
      // Prefer the full saved session (TABS-07); fall back to the single
      // lastFile for sessions saved before multi-tab restore existed.
      const session = getSession();
      const drafts = readDrafts();
      const savedDrafts = new Map<string, RecoveryDraft>();
      for (const draft of drafts ?? []) {
        if (draft.filePath) savedDrafts.set(draft.filePath, draft);
      }
      const cursorByPath = new Map<string, number | undefined>();
      let paths: string[] = [];
      let activePath: string | null = null;
      if (session) {
        paths = session.tabs.map((t) => t.path);
        session.tabs.forEach((t) => cursorByPath.set(t.path, t.cursorLine));
        activePath = session.tabs[session.activeIndex]?.path ?? paths[0] ?? null;
      } else {
        const last = getLastFile();
        if (last) { paths = [last]; activePath = last; }
      }
      // CLI / double-clicked files are always opened, and several can arrive at
      // once (multiple files selected in Finder or Explorer, opened from cold).
      // Append each new one and make the first the active tab.
      if (cliFiles.length > 0) {
        for (const f of cliFiles) {
          if (!paths.includes(f)) paths.push(f);
        }
        activePath = cliFiles[0];
      }
      paths = [...new Set([...paths, ...savedDrafts.keys()])];
      const restorablePaths = new Set(session?.tabs.map((tab) => tab.path) ?? paths.filter((p) => !cliFiles.includes(p)));

      const restored: TabState[] = [];
      let activeId: string | null = null;
      // Bound the number of concurrent reads. Give the active path the first slot.
      const readPaths = activePath ? [activePath, ...paths.filter((p) => p !== activePath)] : paths;
      const results = new Map<string, FileData>();
      for (let start = 0; start < readPaths.length; start += 6) {
        await Promise.all(readPaths.slice(start, start + 6).map(async (p) => {
          try {
            results.set(p, await invoke<FileData>("read_file", { path: p }));
          } catch (err) {
            if (restorablePaths.has(p)) unavailableTabsRef.current.push({ path: p, cursorLine: cursorByPath.get(p) });
            if (cliFiles.includes(p)) showToast(`Could not open file: ${errMessage(err) || p}`, "error");
          }
        }));
      }
      const pendingDrafts = new Set(drafts ?? []);
      for (const p of paths) {
        const fd = results.get(p);
        if (!fd) continue;
        const draft = savedDrafts.get(p);
        const id = newTabId();
        const disk: TabState = {
          id, filePath: fd.path, fileName: fd.name,
          content: fd.content, originalContent: fd.content,
          fileSize: fd.size, knownMtime: fd.modified ?? 0,
          cursorLine: cursorByPath.get(p),
        };
        if (draft && !findTabByPath(tabsRef.current, fd.path)) {
          const recovered = restoreDraft(id, draft, disk);
          restored.push(recovered.tab);
          if (recovered.conflicted) markConflicted(id);
          pendingDrafts.delete(draft);
        } else {
          restored.push(disk);
        }
        if (p === activePath) activeId = id;
      }
      for (const draft of pendingDrafts) {
        restored.push(restoreDraft(newTabId(), draft).tab);
      }
      draftStoreReady.current = drafts !== null;
      if (drafts === null) showToast("Draft recovery storage could not be read. Save your work to keep it.", "error");
      if (drafts?.length) showToast("Unsaved drafts recovered", "info");
      const unavailable = unavailableTabsRef.current.length;
      if (unavailable) showToast(`Could not reopen ${unavailable} ${unavailable === 1 ? "file" : "files"}. Dumont will try again on the next launch.`, "error");

      if (restored.length === 0) {
        setBooting(false);
        return;
      }
      // The user already opened or started something while the restore was reading
      // (Ctrl+N and typing, a dropped file, a .md forwarded by the single-instance
      // plugin). Committing the restored list by itself used to discard that tab
      // and everything typed into it. Merge the restored tabs in instead, and leave
      // the user's tab, which is the live buffer, on screen. BOOT-01.
      if (tabsRef.current.length > 0) {
        commitTabs(mergeRestoredTabs(restored, tabsRef.current));
        setBooting(false);
        return;
      }
      const activeTabData = restored.find((t) => t.id === activeId) ?? restored[0];

      bumpDocSwap(); // restored document → editor starts with clean undo history
      commitTabs(restored);
      setActiveTab(activeTabData.id);
      setFilePath(activeTabData.filePath);
      setFileName(activeTabData.fileName);
      setContent(activeTabData.content);
      setOriginalContent(activeTabData.originalContent);
      setFileSize(activeTabData.fileSize);
      knownMtimeRef.current = activeTabData.knownMtime;
      if (activeTabData.filePath) {
        addRecentFile(activeTabData.filePath, activeTabData.fileName);
        setLastFile(activeTabData.filePath);
      }
      // Restore the active tab's caret line once the editor has mounted.
      const line = activeTabData.cursorLine ?? 1;
      if (line > 1) {
        window.setTimeout(
          () => window.dispatchEvent(new CustomEvent("dumont:goto-line", { detail: { line } })),
          150
        );
      }
      // Applied once for the whole restored session, not per tab. READ-01.
      if (!activeTabData.filePath) setMode("code");
      else if (settingValues["files.openInReader"]) setMode("preview");
      setBooting(false);
    })();
    // Run only once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Latest content + originalContent are read via refs inside `loadFile` so
  // its identity stays stable across keystrokes. Without this, every typed
  // character would change `loadFile`'s reference, which would tear down and
  // re-register the Tauri DRAG_DROP listener, the file-open-from-cli listener,
  // and the global keydown handler — all of which depend on `loadFile` —
  // causing per-keystroke listener churn (and a small but real OS-level IPC
  // round-trip for the Tauri ones).
  const contentRef = useRef(content);
  contentRef.current = content;
  const originalContentRef = useRef(originalContent);
  originalContentRef.current = originalContent;
  const filePathRef = useRef(filePath);
  filePathRef.current = filePath;
  // Whether an AI review is pending, mirrored into a ref for the focus-time
  // external-change watcher (registered once, so it can't read state directly).
  // AI-01.
  const reviewActiveRef = useRef(false);
  reviewActiveRef.current = proposedDoc != null;

  // The unsaved-changes dialog guards two exits: closing the window, and the
  // restart that installs an update. A window close ends by destroying the window;
  // an update parks a resolver here instead, because the updater has to do the
  // exiting itself and only needs a yes or no. UPD-02.
  const restartGateRef = useRef<((proceed: boolean) => void) | null>(null);
  const [unsavedBefore, setUnsavedBefore] = useState("closing");
  const settleRestartGate = useCallback((proceed: boolean) => {
    const gate = restartGateRef.current;
    restartGateRef.current = null;
    gate?.(proceed);
  }, []);
  const confirmRestart = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        if (collectDirtyTabs().length === 0) {
          if (draftStoreReady.current) writeDrafts([]);
          resolve(true);
          return;
        }
        settleRestartGate(false);
        restartGateRef.current = resolve;
        setUnsavedBefore("restarting to update");
        showModal("unsavedBeforeClose");
      }),
    [collectDirtyTabs, settleRestartGate, showModal]
  );

  // Intercept EVERY window-close path (Alt+F4, taskbar close, the title bar X,
  // OS shutdown) and route dirty buffers through the unsaved-changes dialog.
  // Previously only the custom X button checked isDirty, so Alt+F4 silently
  // discarded unsaved work. The title bar X calls Window.close(), which also
  // fires this event — one interception point for all of them. CLOSE-01.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let mounted = true;
    try {
      Window.getCurrent()
        .onCloseRequested((event) => {
          // Guard ALL tabs, not just the active one — a dirty background tab used
          // to be discarded silently on Alt+F4 / taskbar close. TABS-04.
          if (collectDirtyTabs().length > 0) {
            event.preventDefault();
            // A close outranks a restart that was waiting on the same dialog:
            // the user asked to quit, not to install.
            settleRestartGate(false);
            setUnsavedBefore("closing");
            showModal("unsavedBeforeClose");
          } else if (draftStoreReady.current) {
            writeDrafts([]);
          }
        })
        .then((fn) => {
          if (mounted) unlisten = fn;
          else fn();
        })
        .catch(() => {/* browser dev mode — no Tauri window */});
    } catch {/* browser dev mode */}
    return () => {
      mounted = false;
      unlisten?.();
    };
    // Registered once; collectDirtyTabs is stable (reads refs).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close-dialog handlers. destroy() skips the close-requested event, so we
  // don't loop back into the dialog we just answered.
  const forceCloseWindow = useCallback(() => {
    Window.getCurrent().destroy().catch(() => {
      draftWritesSuspended.current = false;
      showToast("The window could not close.", "error");
    });
  }, [showToast]);
  // The dialog was answered with save or discard: let a waiting update restart,
  // or else close the window.
  const proceedPastUnsaved = useCallback(() => {
    draftWritesSuspended.current = true;
    if (draftStoreReady.current) writeDrafts([]);
    if (restartGateRef.current) settleRestartGate(true);
    else forceCloseWindow();
  }, [settleRestartGate, forceCloseWindow]);
  const cancelUnsavedDialog = useCallback(() => {
    closeModal.unsavedBeforeClose();
    settleRestartGate(false);
  }, [closeModal, settleRestartGate]);

  // A finished save belongs to the tab it was STARTED from, which need not be the one in
  // front by the time the write comes back. Applied to the live state regardless, A's saved
  // text became B's baseline (B then read clean or dirty against the wrong document), and a
  // Save As handed A's new path to B. So the result goes to the tab that asked: the live
  // state if it is still active, its snapshot if not, and nowhere if it has been closed.
  const recordSave = useCallback(
    (tabId: string | null, written: string, mtime: number, as?: { filePath: string; fileName: string }) => {
      if (tabId !== null && tabId !== activeTabIdRef.current) {
        commitTabs(markTabSaved(tabsRef.current, tabId, written, mtime, as));
        return;
      }
      knownMtimeRef.current = mtime;
      liveRef.current = { ...liveRef.current, ...as, originalContent: written };
      setOriginalContent(written);
      if (as) {
        setFilePath(as.filePath);
        setFileName(as.fileName);
        // Keep the active tab's entry in step with the new path/name so reopening
        // the just-saved file switches to this tab instead of duplicating it. TABS-01.
        if (tabId !== null) {
          commitTabs(tabsRef.current.map((t) => (t.id === tabId ? {
            ...t, ...as, content: liveRef.current.content, originalContent: written, knownMtime: mtime,
          } : t)));
        }
      }
    },
    [commitTabs]
  );

  // The mtime a tab's file had when this app last read or wrote it. The active tab's is live
  // in knownMtimeRef; its snapshot in the array lags until the next switch.
  const knownMtimeOf = useCallback((id: string) => (
    id === activeTabIdRef.current
      ? knownMtimeRef.current
      : tabsRef.current.find((t) => t.id === id)?.knownMtime ?? 0
  ), []);

  // A save on the way out (closing the window or a tab) found the file changed on disk. Keep
  // the tab, bring it to the front with its ConflictBar, and let the user choose. The dialogs
  // used to write straight over the other edit: the one save path EXT-03 had not reached.
  const holdForConflict = useCallback((id: string, fileName: string) => {
    markConflicted(id);
    activateTab(id);
    showToast(`"${fileName}" changed on disk. Choose which version to keep, then close again.`, "error");
    setConflictFocus(id);
  }, [markConflicted, activateTab, showToast]);

  // Save EVERY dirty tab, then close. An untitled tab prompts for a location;
  // cancelling that (or any failed save) aborts the close so nothing is lost. TABS-04.
  // A file that changed on disk is not overwritten either: the close stops at that tab
  // (holdForConflict). EXT-03.
  const handleSaveAndCloseWindow = useCallback(async () => {
    hideModal("unsavedBeforeClose");
    const dirty = collectDirtyTabs();
    // Already in conflict: the user has yet to say which version wins, and "Save" in a
    // closing dialog is not that answer.
    const parked = dirty.find((t) => conflictedTabsRef.current.has(t.id));
    if (parked) {
      settleRestartGate(false);
      holdForConflict(parked.id, parked.fileName);
      return;
    }
    for (const { id } of dirty) {
      const t = collectDirtyTabs().find((tab) => tab.id === id);
      if (!t) continue;
      let path = t.filePath;
      if (!path) {
        const selected = await save({
          filters: [{ name: "Markdown", extensions: ["md"] }],
          defaultPath: t.fileName,
        });
        if (!selected) {
          settleRestartGate(false);
          return; // cancelled a save-as → keep the app open
        }
        path = selected;
      }
      try {
        // Await the snapshot too, unlike every other save. `forceCloseWindow()` below
        // destroys the window, and a fire-and-forget snapshot still in flight when the
        // process dies is simply lost. That would make the version saved on the way
        // out, the last one the user ever wrote, the one version reliably absent from
        // its own history. Nothing is racing us for latency here; the app is quitting.
        const mtime = await saveDocument(path, t.content, {
          awaitSnapshot: true,
          expectedMtime: t.filePath ? knownMtimeOf(t.id) : undefined,
        });
        // Record it, in case a later tab stops the close: this one must not stay dirty, or
        // keep the old mtime and conflict with its own write the next time it is saved.
        recordSave(t.id, t.content, mtime, t.filePath ? undefined : {
          filePath: path,
          fileName: path.replace(/\\/g, "/").split("/").pop() || t.fileName,
        });
      } catch (err) {
        settleRestartGate(false);
        if (isConflictError(err)) {
          holdForConflict(t.id, t.fileName);
          return;
        }
        const msg = errMessage(err);
        showToast(msg || `Failed to save ${t.fileName}`, "error");
        return; // don't close on a failed save — the user would lose the buffer
      }
    }
    if (collectDirtyTabs().length > 0) {
      showModal("unsavedBeforeClose");
      return;
    }
    proceedPastUnsaved();
  }, [collectDirtyTabs, proceedPastUnsaved, settleRestartGate, showToast, hideModal, showModal, knownMtimeOf, recordSave, holdForConflict]);

  const handleDiscardAndCloseWindow = useCallback(() => {
    hideModal("unsavedBeforeClose");
    proceedPastUnsaved();
  }, [proceedPastUnsaved, hideModal]);

  // External-change detection: on window focus, stat the open file and reload
  // (clean buffer) or mark it conflicted (dirty buffer). EXT-01. Callbacks are memoised so
  // the focus listener stays registered across renders.
  const handleExternalReloaded = useCallback(
    () => showToast("File changed on disk, reloaded the latest version", "info"),
    [showToast]
  );
  // The watcher only reports a conflict for the document still in front (EXT-02), so the
  // active tab is the one it means. The ConflictBar that appears is the message; it used to
  // be a toast saying a save would overwrite, while autosave went ahead and did. EXT-03.
  const handleExternalConflict = useCallback(
    () => markConflicted(activeTabIdRef.current),
    [markConflicted]
  );
  useExternalChangeWatcher({
    filePathRef, contentRef, originalContentRef, knownMtimeRef,
    isReviewActiveRef: reviewActiveRef,
    reload: loadFileDirect,
    onReloaded: handleExternalReloaded,
    onConflict: handleExternalConflict,
  });

  // Autosave 1.5s after the last edit. See useAutosave for the throttling and
  // the AI-review guard (AI-01). Callbacks are memoised so the debounce timer
  // isn't reset on every unrelated re-render.
  const handleAutosaved = useCallback(
    (mtime: number, saved: string, tabId: string | null) => recordSave(tabId, saved, mtime),
    [recordSave]
  );
  const handleAutosaveError = useCallback((msg: string) => showToast(msg, "error"), [showToast]);
  const getKnownMtime = useCallback(() => knownMtimeRef.current, []);
  useAutosave({
    enabled: autoSaveEnabled,
    filePath,
    content,
    originalContent,
    isReviewActive: proposedDoc != null,
    documentId: activeTabId,
    onSaved: handleAutosaved,
    onError: handleAutosaveError,
    getKnownMtime,
    isConflicted: activeTabId !== null && conflictedTabs.has(activeTabId),
    onConflict: markConflicted,
  });

  // Autosave dirty BACKGROUND tabs too (useAutosave above only covers the active
  // buffer). A background tab's content only changes when you switch away from
  // it, so this effect keys on `tabs` — it never re-runs on active-tab keystrokes
  // (those live in `content`, not the snapshot). Saved tabs get their
  // originalContent/knownMtime updated, which clears them from the dirty set so
  // the effect settles without looping. TABS-06.
  //
  // A failed write is remembered per tab (SAVE-03). It used to be swallowed whole, and since
  // this effect re-runs only when the tab list changes, a tab whose write failed once sat
  // dirty with no message and no second attempt for as long as it stayed in the background.
  // Now the user is told which file, at most every 30 s, and the write is retried with a
  // backoff (autosaveRetry), the same rules the active tab's autosave follows.
  const bgFailuresRef = useRef(new Map<string, AutosaveFailure>());
  // Bumped after a failed write so the effect runs again and schedules the retry.
  const [bgRetryTick, setBgRetryTick] = useState(0);
  useEffect(() => {
    if (!autoSaveEnabled) return;
    const dirtyBg = backgroundTabsToAutosave(tabs, activeTabIdRef.current).filter((t) => !conflictedTabs.has(t.id));
    const failures = bgFailuresRef.current;
    // A tab that is no longer waiting here (saved, closed, brought to the front) starts over.
    for (const id of [...failures.keys()]) {
      if (!dirtyBg.some((t) => t.id === id)) failures.delete(id);
    }
    if (dirtyBg.length === 0) return;
    // The debounce, or the soonest any failed tab's backoff ends, whichever is later.
    const due = Math.min(...dirtyBg.map((t) => failures.get(t.id)?.retryAt ?? 0));
    const delay = Math.max(1500, due - Date.now());
    // Which tabs are due is judged against the time this timer is FOR, not the clock when it
    // fires. A timer can fire a few ms early by Date.now() (Node and the browser measure it
    // from a cached loop time), and judged by the clock, the very tab it was set for read as
    // not yet due: skipped, with nothing written and nothing failed, so no retry was ever
    // scheduled and the tab sat unsaved until something else changed the tab list.
    const firesAt = Date.now() + delay;
    const timer = window.setTimeout(async () => {
      let wrote = false;
      let failed = false;
      let waiting = false;
      for (const t of dirtyBg) {
        const prev = failures.get(t.id);
        if (prev && prev.retryAt > firesAt) {
          waiting = true;
          continue;
        }
        try {
          const mtime = await saveDocument(t.filePath!, t.content, { expectedMtime: t.knownMtime });
          failures.delete(t.id);
          // markTabSaved refuses to mark it clean if its content moved while the write was in
          // flight: the user can switch to a background tab and type into it mid-save, and
          // calling that saved would quietly lose what they typed.
          commitTabs(markTabSaved(tabsRef.current, t.id, t.content, mtime));
          wrote = true;
        } catch (err) {
          // Someone else wrote the file since this tab last read it. EXT-03.
          if (isConflictError(err)) {
            markConflicted(t.id);
            showToast(`"${t.fileName}" changed on disk in a background tab. Its autosave is paused until you choose which version to keep.`, "error");
            continue;
          }
          const { failure, notify } = recordAutosaveFailure(prev, Date.now());
          failures.set(t.id, failure);
          if (notify) showToast(`Couldn't autosave "${t.fileName}": ${errMessage(err) || "the write failed"}`, "error");
          failed = true;
        }
      }
      // A background tab that just landed on disk may be the thing that links
      // here, so the backlinks panel has to re-scan. Nothing else would tell it:
      // the folder did change, but the window never lost focus.
      if (wrote) bumpSaved();
      // Run again for a failure's retry, and for any tab still backing off: nothing else is
      // guaranteed to.
      if (failed || waiting) setBgRetryTick((n) => n + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [tabs, conflictedTabs, autoSaveEnabled, commitTabs, bumpSaved, markConflicted, showToast, bgRetryTick]);

  // External-change detection for BACKGROUND tabs. The active tab is handled by
  // useExternalChangeWatcher; on window focus we also stat every other open
  // file. A clean background tab silently refreshes its snapshot; a dirty one
  // is marked conflicted, which parks its autosave, and gets a one-time warning.
  useEffect(() => {
    const onFocus = async () => {
      const activeId = activeTabIdRef.current;
      const bg = tabsRef.current.filter((t) => t.id !== activeId && t.filePath && !conflictedTabsRef.current.has(t.id));
      for (const t of bg) {
        try {
          const info = await invoke<{ modified: number }>("get_file_info", { path: t.filePath! });
          const decision = externalChangeDecision(t, info.modified);
          if (decision.action === "none") continue;
          if (decision.action === "reload") {
            const fd = await invoke<FileData>("read_file", { path: t.filePath! });
            // `t` was judged clean before two awaits. Judge again: the tab may have been
            // closed, brought to the front (its live state is then the truth, not this
            // snapshot), or typed into, and a reload now would replace those edits.
            const now = tabsRef.current.find((x) => x.id === t.id);
            if (!now || now.id === activeTabIdRef.current || now.filePath !== t.filePath ||
                now.knownMtime !== t.knownMtime || now.content !== t.content || now.originalContent !== t.originalContent) {
              continue;
            }
            commitTabs(
              tabsRef.current.map((x) =>
                x.id === t.id
                  ? { ...x, content: fd.content, originalContent: fd.content, fileSize: fd.size, knownMtime: fd.modified ?? 0 }
                  : x
              )
            );
          } else {
            const now = tabsRef.current.find((x) => x.id === t.id);
            if (!now || now.id === activeTabIdRef.current || now.filePath !== t.filePath ||
                now.knownMtime !== t.knownMtime || conflictedTabsRef.current.has(t.id)) continue;
            markConflicted(t.id);
            showToast(`"${t.fileName}" changed on disk in a background tab. Its autosave is paused until you choose which version to keep.`, "error");
          }
        } catch {/* file gone / stat failed — surfaced when that tab is saved */}
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [commitTabs, showToast, markConflicted]);

  const persistDrafts = useCallback(() => {
    if (!draftStoreReady.current || draftWritesSuspended.current) return;
    const dirty = collectDirtyTabs();
    const activeIndex = dirty.findIndex((tab) => tab.id === activeTabIdRef.current);
    if (activeIndex > 0) dirty.unshift(...dirty.splice(activeIndex, 1));
    const drafts = dirty.map((tab): RecoveryDraft => {
      const active = tab.id === activeTabIdRef.current;
      const snapshot = tabsRef.current.find((entry) => entry.id === tab.id);
      return {
        filePath: tab.filePath, fileName: tab.fileName, content: tab.content,
        originalContent: active ? liveRef.current.originalContent : snapshot?.originalContent ?? "",
        cursorLine: active ? currentLineRef.current : snapshot?.cursorLine,
        conflicted: conflictedTabsRef.current.has(tab.id),
      };
    });
    if (writeDrafts(drafts)) {
      draftWarningShown.current = false;
    } else if (!draftWarningShown.current) {
      draftWarningShown.current = true;
      showToast("Some drafts could not be backed up. Save them to keep your latest edits.", "error");
    }
  }, [collectDirtyTabs, showToast]);

  const resumeDraftRecovery = useCallback(() => {
    draftWritesSuspended.current = false;
    persistDrafts();
  }, [persistDrafts]);

  useEffect(() => {
    if (booting) return;
    const timer = window.setTimeout(persistDrafts, 350);
    return () => window.clearTimeout(timer);
  }, [activeTabId, booting, conflictedTabs, content, originalContent, persistDrafts, tabs]);

  useEffect(() => {
    window.addEventListener("pagehide", persistDrafts);
    return () => window.removeEventListener("pagehide", persistDrafts);
  }, [persistDrafts]);

  // Persist the whole open-tab session (paths + which is active) so a relaunch
  // reopens everything, not just one file. Runs whenever the tab list or the
  // active tab changes. Untitled buffers have no path and are omitted. The
  // active tab's caret line comes from the live currentLineRef (its snapshot
  // lags until the next switch). TABS-07.
  //
  // Not while booting. This effect also runs on mount, with no tabs yet, and it used to
  // write an empty session straight over the saved one before the restore had read it
  // (the restore awaits get_cli_files first), so only the single last file came back.
  // Any tab opened during the restore is persisted once the restore has merged it in.
  useEffect(() => {
    if (booting) return;
    const activeId = activeTabIdRef.current;
    const persistable = tabs.filter((t) => t.filePath);
    const sessTabs = persistable.map((t) => ({
      path: t.filePath!,
      cursorLine: t.id === activeId ? currentLineRef.current : t.cursorLine,
    }));
    const openPaths = new Set(sessTabs.map((t) => t.path));
    unavailableTabsRef.current = unavailableTabsRef.current.filter((t) => !openPaths.has(t.path));
    const remembered = [...sessTabs, ...unavailableTabsRef.current];
    const activeIdx = persistable.findIndex((t) => t.id === activeId);
    setSession(remembered.length ? { tabs: remembered, activeIndex: Math.max(0, activeIdx) } : null);
  }, [tabs, activeTabId, booting]);

  // Open a file: if it's already in a tab, just switch to it (preserving any
  // unsaved edits there); otherwise load it into a new tab. With tabs there's no
  // need to prompt before opening — the current file stays open in its own tab.
  const loadFile = useCallback(async (path: string) => {
    const existing = findTabByPath(tabsRef.current, path);
    if (existing) { activateTab(existing.id); return; }
    await loadFileDirect(path);
  }, [activateTab, loadFileDirect]);

  // Reopen the most recently closed (saved) tab, restoring its caret line. TABS-15.
  const reopenClosedTab = useCallback(() => {
    const entry = closedTabsRef.current.pop();
    if (!entry) return;
    loadFile(entry.path);
    if (entry.cursorLine && entry.cursorLine > 1) {
      const line = entry.cursorLine;
      window.setTimeout(
        () => window.dispatchEvent(new CustomEvent("dumont:goto-line", { detail: { line } })),
        150
      );
    }
  }, [loadFile]);

  // Jump to a tab by position (Ctrl+1..8); index -1 means the last tab (Ctrl+9,
  // browser convention). TABS-16.
  const gotoTabByIndex = useCallback((index: number) => {
    const list = tabsRef.current;
    if (list.length === 0) return;
    const target = index === -1 ? list[list.length - 1] : list[index];
    if (target) activateTab(target.id);
  }, [activateTab]);

  // Remove a tab and refocus a neighbour (or fall back to the welcome screen).
  // No dirty check here — callers decide whether to prompt first. TABS-01.
  const finalizeCloseTab = useCallback((id: string) => {
    // Remember saved tabs so Ctrl+Shift+T can reopen them. TABS-15.
    const closing = tabsRef.current.find((t) => t.id === id);
    if (closing?.filePath) {
      const isActiveClosing = id === activeTabIdRef.current;
      closedTabsRef.current.push({
        path: closing.filePath,
        cursorLine: isActiveClosing ? currentLineRef.current : closing.cursorLine,
      });
      if (closedTabsRef.current.length > 25) closedTabsRef.current.shift();
    }
    const isActive = id === activeTabIdRef.current;
    const nextId = nextActiveAfterClose(tabsRef.current, id);
    const remaining = tabsRef.current.filter((t) => t.id !== id);
    commitTabs(remaining);
    clearConflict(id);
    if (!isActive) return;
    const target = nextId ? remaining.find((t) => t.id === nextId) : undefined;
    if (target) {
      setActiveTab(target.id);
      applyTabToLive(target);
    } else {
      // Last tab closed — return to the clean welcome state.
      setActiveTab(null);
      setProposedDoc(null);
      bumpDocSwap();
      setFilePath(null);
      setFileName(null);
      setContent("");
      setOriginalContent("");
      setFileSize(0);
      knownMtimeRef.current = 0;
      setLastFile(null);
    }
  }, [commitTabs, setActiveTab, applyTabToLive, bumpDocSwap, clearConflict]);

  // Close a tab. A clean tab closes immediately; a dirty one opens the
  // Save / Discard / Cancel dialog (TABS-05) rather than the old two-button
  // discard-or-cancel prompt.
  // The gate between Ctrl+W and a lost draft. The decision is a pure function now
  // (tabsModel.closeTabDecision) rather than a dirty check hand-rolled here, a few feet away
  // from the exported, TESTED isTabDirty that this code did not call. The tested function and
  // the running function were two different functions, which is the shape of a bug waiting.
  const closeTab = useCallback((id: string) => {
    const decision = closeTabDecision(tabsRef.current, id, activeTabIdRef.current, liveRef.current);
    if (decision.action === "gone") return;
    if (decision.action === "prompt") {
      setCloseTabPrompt({ id, fileName: decision.fileName });
      return;
    }
    finalizeCloseTab(id);
  }, [finalizeCloseTab]);

  // The effective save target for a tab. Reads through resolveTab so the active tab's LIVE
  // buffer is merged in: its snapshot in the array is stale by design.
  const getTabSaveData = useCallback((id: string) => {
    return resolveTab(tabsRef.current, id, activeTabIdRef.current, liveRef.current);
  }, []);

  // "Save" in the close-tab dialog: persist the tab (prompting a location for an
  // untitled buffer), then close it. Cancel/failure keeps the tab open. TABS-05.
  // A file that changed on disk is not overwritten: the tab stays, with its ConflictBar. EXT-03.
  const handleSaveCloseTab = useCallback(async () => {
    const prompt = closeTabPrompt;
    if (!prompt) return;
    const data = getTabSaveData(prompt.id);
    if (!data) { setCloseTabPrompt(null); return; }
    if (conflictedTabsRef.current.has(prompt.id)) {
      setCloseTabPrompt(null);
      holdForConflict(prompt.id, data.fileName);
      return;
    }

    // The tab survives unless its contents reached the disk. That guarantee used to be two
    // bare `return`s inline here; it is saveThenClose's whole job now, and it has tests.
    // expectedMtime is 0 for an untitled buffer, and saveDocument sends none then.
    const expectedMtime = data.filePath ? knownMtimeOf(prompt.id) : undefined;
    const outcome = await saveThenClose(data, {
      pickPath: (defaultName) =>
        save({ filters: [{ name: "Markdown", extensions: ["md"] }], defaultPath: defaultName }),
      save: async (path, content) => {
        const mtime = await saveDocument(path, content, { expectedMtime });
        recordSave(prompt.id, content, mtime, data.filePath ? undefined : {
          filePath: path,
          fileName: path.replace(/\\/g, "/").split("/").pop() || data.fileName,
        });
      },
      onError: (msg) => showToast(msg || "Failed to save file", "error"),
      isConflict: isConflictError,
    });
    if (outcome.action === "keep-open") {
      if (outcome.reason === "conflict") {
        setCloseTabPrompt(null);
        holdForConflict(prompt.id, data.fileName);
      }
      return;
    }
    // The tab we just wrote is usually NOT the one on screen, and it may be the file
    // that links here: close a tab holding an unsaved `[[Foo]]` while Foo.md is open
    // and the mention only now exists on disk. Nothing else would tell the panel, as
    // the window never lost focus.
    bumpSaved();
    if (collectDirtyTabs().some((tab) => tab.id === prompt.id)) return;
    setCloseTabPrompt(null);
    finalizeCloseTab(prompt.id);
  }, [closeTabPrompt, getTabSaveData, showToast, finalizeCloseTab, bumpSaved, knownMtimeOf, holdForConflict, recordSave, collectDirtyTabs]);

  const handleDiscardCloseTab = useCallback(() => {
    const prompt = closeTabPrompt;
    setCloseTabPrompt(null);
    if (prompt) {
      finalizeCloseTab(prompt.id);
      persistDrafts();
    }
  }, [closeTabPrompt, finalizeCloseTab, persistDrafts]);

  // Listen for Tauri drag-drop events
  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | undefined;

    listen<{ paths: string[] }>(TauriEvent.DRAG_DROP, async (event) => {
      // Open EVERY dropped markdown / text / config file in its own tab (the
      // last one wins focus), rather than only the first. TABS-11 / TXT-01.
      const paths = (event.payload.paths ?? []).filter(isOpenablePath);
      for (const p of paths) {
        await loadFile(p);
      }
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn(); // Component already unmounted, clean up immediately
      }
    });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [loadFile]);

  // Offer to create a note that a link points at but doesn't exist yet, then
  // open it. Used by both wikilinks and relative links. NAV-07.
  const offerCreateNote = useCallback(async (path: string, displayName: string) => {
    const confirmed = await ask(`"${displayName}" doesn't exist yet. Create it?`, {
      title: "Create note",
      kind: "info",
    });
    if (!confirmed) return;
    try {
      // NOT saveDocument: this writes an empty brand-new file, and a snapshot of
      // nothing, taken before the note exists, is not history. It is a junk first
      // entry in the list of every note ever created this way.
      await invoke<number>("save_file", { path, content: "" });
      await loadFile(path);
    } catch (err) {
      const msg = errMessage(err);
      showToast(msg || "Could not create note", "error");
    }
  }, [loadFile, showToast]);

  // Wikilink click: resolve target relative to the current file's folder.
  // Tries `<target>.md` first, then `<target>` literal. Silently fails if neither exists.
  // SECURITY: rejects path-traversal and absolute paths so a crafted document
  // can't load arbitrary files outside the current folder.
  const handleWikilinkClick = useCallback(async (target: string) => {
    if (!filePath) return;
    const cleaned = target.trim();
    // Block traversal (`..`), path separators, drive letters, and absolute paths.
    // Wikilinks should only reference siblings in the same folder.
    if (
      !cleaned ||
      cleaned.includes("..") ||
      cleaned.includes("/") ||
      cleaned.includes("\\") ||
      cleaned.includes("\0") ||
      /^[a-zA-Z]:/.test(cleaned)
    ) {
      showToast(`Invalid wikilink target: [[${target}]]`, "error");
      return;
    }
    const lastSep = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
    const dir = lastSep > 0 ? filePath.slice(0, lastSep) : "";
    const sep = filePath.includes("\\") ? "\\" : "/";
    const candidates = [
      `${dir}${sep}${cleaned}.md`,
      `${dir}${sep}${cleaned}.markdown`,
      `${dir}${sep}${cleaned}`,
    ];
    for (const c of candidates) {
      try {
        // get_file_info errors when the file doesn't exist; use it as a probe
        await invoke("get_file_info", { path: c });
        loadFile(c);
        return;
      } catch {/* try next */}
    }
    // Nothing matched — offer to create the note next to the current file, the
    // way Obsidian turns a dangling [[link]] into a new file. NAV-07.
    offerCreateNote(`${dir}${sep}${cleaned}.md`, `${cleaned}.md`);
  }, [filePath, loadFile, showToast, offerCreateNote]);

  // Standard relative markdown links — `[text](note.md)`, `[x](sub/note.md)`,
  // `[y](../other.md)` — open in-app like wikilinks (the preview only routes
  // local .md/.markdown hrefs here). Resolve against the current file's folder,
  // normalizing `.`/`..` segments. A missing file surfaces via loadFile. NAV-05.
  const handleNavigateRelative = useCallback(async (href: string) => {
    if (!filePath) return;
    // Relative links follow browser semantics ON PURPOSE and are deliberately NOT
    // confined to the open file's folder: `[glossary](../shared/glossary.md)` is a
    // normal, wanted link across a multi-folder notes tree. resolveRelativePath
    // resolves `..` without confining to that folder (on POSIX it stops at the
    // filesystem root; a Windows drive path can be climbed to a bare relative
    // name), so a crafted link CAN resolve to a .md elsewhere on disk.
    // Security-audit Finding 4 accepted this:
    // the exposure is low (read-only, requires a click, the anchor renderer only
    // navigates .md/.markdown hrefs, and the target opens into the user's own
    // editor), and confining it would break legitimate cross-folder links.
    // Wikilinks take the opposite, also-deliberate stance, because they are a
    // vault-internal scheme: handleNavigateWikilink rejects `..`, separators, drive
    // letters, and absolute paths.
    const resolved = resolveRelativePath(filePath, href);
    if (!resolved) return;
    try {
      // Probe first so a link to a not-yet-created note offers creation rather
      // than flashing a "failed to open" error. NAV-07.
      await invoke("get_file_info", { path: resolved });
      loadFile(resolved);
    } catch {
      const name = resolved.replace(/\\/g, "/").split("/").pop() || resolved;
      offerCreateNote(resolved, name);
    }
  }, [filePath, loadFile, offerCreateNote]);

  // Open a cross-file search result: load the file (if not already open) and
  // jump to the matching line once it has rendered. The goto-line event is the
  // same one the TOC/palette use, so it lands correctly in any view mode. SEARCH-01.
  const handleOpenSearchResult = useCallback(async (path: string, line: number) => {
    // Wait for the file to actually load before jumping, instead of racing a
    // fixed timeout that a large document could lose (landing at the top). SEARCH-01.
    if (path !== filePathRef.current) {
      await loadFile(path);
    }
    requestAnimationFrame(() =>
      window.dispatchEvent(new CustomEvent("dumont:goto-line", { detail: { line } }))
    );
  }, [loadFile]);

  // Folder the cross-file search runs in: the open file's directory.
  const currentDirectory = useMemo(() => {
    if (!filePath) return null;
    const lastSep = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
    return lastSep > 0 ? filePath.slice(0, lastSep) : null;
  }, [filePath]);

  // New file: opens a fresh Untitled buffer in its own tab (the current file
  // stays open in its tab, so nothing is discarded). Reuses a pristine empty
  // untitled tab if one exists, and numbers new ones Untitled-N.md. TABS-01/08.
  const handleNewFile = useCallback(() => {
    // Snapshot BEFORE looking for a reusable tab. The active tab's entry lags the live
    // buffer, so an Untitled tab the user has just typed into still reads empty there:
    // it was "reused", which meant staying put, and New File did nothing. TABS-17.
    snapshotActiveTab();
    const reusable = findReusableUntitledTab(tabsRef.current);
    if (reusable) {
      if (reusable.id !== activeTabIdRef.current) activateTab(reusable.id);
      setMode("code");
      return;
    }
    bumpDocSwap(); // fresh Untitled buffer → editor resets undo history. TABS-03.
    const id = newTabId();
    const name = nextUntitledName(tabsRef.current);
    commitTabs([...tabsRef.current, {
      id, filePath: null, fileName: name,
      content: "", originalContent: "", fileSize: 0, knownMtime: 0,
    }]);
    setActiveTab(id);
    setProposedDoc(null);
    setFilePath(null);
    setFileName(name);
    setContent("");
    setOriginalContent("");
    setFileSize(0);
    knownMtimeRef.current = 0;
    setLastFile(null);
    setMode("code");
  }, [snapshotActiveTab, commitTabs, setActiveTab, newTabId, bumpDocSwap, activateTab, setMode]);

  // Open the interactive feature guide (offered at the end of the tour and from
  // the command palette). It opens as a real, editable document so users can
  // poke at live math, diagrams and tables. Reuses a pristine empty untitled
  // buffer when one exists;
  // otherwise opens a new tab so the current file is left untouched. Split view
  // shows the markdown and the rendered result side by side.
  const handleOpenTutorial = useCallback(() => {
    const name = "Welcome to Dumont.md";
    const bytes = new TextEncoder().encode(tutorialMarkdown).length;

    // Snapshot first so the active tab's latest edits are preserved even when we
    // switch to (or reuse) a different tab. snapshotActiveTab updates tabsRef
    // synchronously, so the reuse lookup below sees the up-to-date list.
    snapshotActiveTab();
    bumpDocSwap(); // fresh document → reset the editor's undo history. TABS-03.

    const reusable = findReusableUntitledTab(tabsRef.current);
    const id = reusable ? reusable.id : newTabId();

    const entry: TabState = {
      id, filePath: null, fileName: name,
      content: tutorialMarkdown, originalContent: tutorialMarkdown,
      fileSize: bytes, knownMtime: 0,
    };
    commitTabs(
      reusable
        ? tabsRef.current.map((t) => (t.id === id ? entry : t))
        : [...tabsRef.current, entry]
    );
    setActiveTab(id);
    setProposedDoc(null);
    setFilePath(null);
    setFileName(name);
    setContent(tutorialMarkdown);
    setOriginalContent(tutorialMarkdown);
    setFileSize(bytes);
    knownMtimeRef.current = 0;
    setLastFile(null);
    setMode("split");
  }, [snapshotActiveTab, commitTabs, setActiveTab, newTabId, bumpDocSwap, setMode]);

  // Open file dialog
  const handleOpenFile = useCallback(async () => {
    try {
      // Allow selecting several files at once — each opens in its own tab. TABS-11.
      // Plain-text files open too (rendered as markdown, which degrades fine). TXT-01.
      // TOML, YAML and JSON open in the editor only (utils/sourceFiles).
      const selected = await open({
        multiple: true,
        filters: [
          { name: "Markdown, text & config", extensions: OPENABLE_EXTENSIONS },
          { name: "Markdown & text", extensions: TEXT_EXTENSIONS },
          { name: "Config (TOML, YAML, JSON)", extensions: SOURCE_EXTENSIONS },
        ],
      });

      if (typeof selected === "string") {
        await loadFile(selected);
      } else if (Array.isArray(selected)) {
        for (const p of selected) await loadFile(p);
      }
    } catch (err) {
      console.error("Failed to open file dialog:", err);
    }
  }, [loadFile]);

  // Save As — always prompts for a new path, even if a path is already set.
  // Reads the live buffer through liveRef rather than closing over `content`.
  //
  // This is what makes the command palette's useMemo actually hold. That memo lists
  // handleSaveFile, which lists handleSaveAs, which listed `content`, so the whole chain
  // changed identity on every keystroke and the memo rebuilt its ~40 items every time a
  // character was typed. The comment on that memo has always said this must not happen; it
  // was happening anyway, and the linter is what finally made the chain visible. liveRef is
  // written during render (App.tsx, "the live state IS the active tab"), so it is never
  // staler than the closure it replaces.
  const saveAs = useCallback(async (createOnly: boolean) => {
    const { content: live, fileName: liveName } = liveRef.current;
    // Taken BEFORE the dialog and the write: both await, and the tab in front afterwards
    // need not be the one being saved (see recordSave).
    const tabId = activeTabIdRef.current;
    const selected = await save({
      filters: saveFiltersFor(liveName),
      defaultPath: liveName ?? undefined,
    });
    if (!selected) return;
    try {
      const mtime = await saveDocument(selected, live, { createOnly });
      const name = selected.replace(/\\/g, "/").split("/").pop() || "Untitled";
      recordSave(tabId, live, mtime, { filePath: selected, fileName: name });
      // The buffer belongs to the new path now; whatever happened to the old one is moot.
      clearConflict(tabId);
      addRecentFile(selected, name);
      setLastFile(selected);
      showToast("File saved", "success");
    } catch (err) {
      console.error("Failed to save file:", err);
      const msg = errMessage(err);
      showToast(msg || "Failed to save file", "error");
    }
  }, [showToast, recordSave, clearConflict]);
  const handleSaveAs = useCallback(() => saveAs(false), [saveAs]);
  const handleConflictSaveCopy = useCallback(() => saveAs(true), [saveAs]);

  // Save file (Save As if no path yet). Reads the live buffer from liveRef for the same
  // reason handleSaveAs does: this callback is what the command palette's memo hangs off,
  // so closing over `content` made that memo rebuild on every keystroke.
  //
  // It checks the disk too (EXT-03). A change made while the window kept focus is never seen
  // by the focus watcher, and Ctrl+S is a habit, not a decision to overwrite someone else's
  // edit. On a tab already known to be conflicted it goes to the bar, which asks.
  const handleSaveFile = useCallback(async () => {
    const { filePath: path, content: live } = liveRef.current;
    if (!path) {
      await handleSaveAs();
      return;
    }
    const tabId = activeTabIdRef.current;
    if (tabId !== null && conflictedTabsRef.current.has(tabId)) {
      setConflictFocus(tabId);
      return;
    }
    try {
      recordSave(tabId, live, await saveDocument(path, live, { expectedMtime: knownMtimeRef.current }));
      showToast("File saved", "success");
    } catch (err) {
      if (isConflictError(err)) {
        markConflicted(tabId);
        return;
      }
      console.error("Failed to save file:", err);
      const msg = errMessage(err);
      showToast(msg || "Failed to save file", "error");
    }
  }, [showToast, handleSaveAs, recordSave, markConflicted]);

  // Conflict actions capture the tab and text when the user makes their choice.
  const handleConflictReload = useCallback(async () => {
    const tabId = activeTabIdRef.current;
    const { filePath: path, content: shown } = liveRef.current;
    if (tabId === null || !path) return;
    // loadFileDirect reuses this tab for the same path and installs the file as its baseline.
    if (await loadFileDirect(path, () => activeTabIdRef.current === tabId &&
        liveRef.current.filePath === path && liveRef.current.content === shown)) {
      clearConflict(tabId);
    }
  }, [loadFileDirect, clearConflict]);
  const handleConflictKeepMine = useCallback(async () => {
    const tabId = activeTabIdRef.current;
    const { filePath: path, content: live } = liveRef.current;
    if (tabId === null || !path) return;
    try {
      // No expected mtime: overwriting what is on disk is exactly what was asked for.
      recordSave(tabId, live, await saveDocument(path, live));
      clearConflict(tabId);
      bumpSaved();
      showToast("File saved", "success");
    } catch (err) {
      console.error("Failed to save file:", err);
      showToast(errMessage(err) || "Failed to save file", "error");
    }
  }, [recordSave, clearConflict, bumpSaved, showToast]);

  // Runtime file-open forwards. Cold-start CLI files are handled by the pull
  // in the boot effect above; this event now arrives only from the
  // single-instance plugin, when the user double-clicks another .md while
  // Dumont is already running and the second launch hands us its path.
  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | undefined;

    listen<string>("file-open-from-cli", async (event) => {
      const filePath = event.payload;
      if (filePath) {
        await loadFile(filePath);
      }
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [loadFile]);

  // Toggle between preview and code (skips split — split has its own shortcut)
  const handleToggleMode = useCallback(() => {
    setUserMode((prev) => (prev === "code" ? "preview" : "code"));
  }, [setUserMode]);

  const handleToggleSplit = useCallback(() => {
    setUserMode((prev) => (prev === "split" ? "preview" : "split"));
  }, [setUserMode]);

  // Open the named left panel, or close it if it is the one already open. The
  // other three need no mention: holding a single slot is what closes them.
  const toggleLeftPanel = useCallback(
    (panel: OpenLeftPanel) => setLeftPanel((cur) => (cur === panel ? null : panel)),
    []
  );

  const handleToggleFileExplorer = useCallback(() => toggleLeftPanel("explorer"), [toggleLeftPanel]);
  const handleToggleTOC = useCallback(() => toggleLeftPanel("toc"), [toggleLeftPanel]);
  const handleToggleBacklinks = useCallback(() => toggleLeftPanel("backlinks"), [toggleLeftPanel]);
  const handleToggleHistory = useCallback(() => toggleLeftPanel("history"), [toggleLeftPanel]);

  // Toggle the right-side AI assistant panel.
  const handleToggleAI = useCallback(() => setShowAIPanel((v) => !v), []);

  // Agent proposed an edited document → show it as a diff to accept/reject.
  // Ensure the editor (where the diff renders) is visible.
  //
  // Only over the document the edits were made from. The panel already checks the
  // tab, but the review is a replacement of the whole buffer, so it is checked
  // again at the one place that can show it: wrong tab, or text that moved since
  // the edits were applied, and the proposal is refused rather than shown. AI-06.
  const handleProposeEdit = useCallback((doc: string, from: { documentId: string | null; base: string }) => {
    if (from.documentId !== activeTabIdRef.current || from.base !== liveRef.current.content) return false;
    setProposedDoc(doc);
    setReviewLabel(AI_REVIEW_LABEL);
    setMode((m) => (m === "preview" ? "split" : m));
    return true;
  }, [setMode]);

  // Review finished: commit the accepted document (or keep the original on reject).
  const handleReviewResolve = useCallback((finalDoc: string | null) => {
    if (finalDoc != null) setContent(finalDoc);
    setProposedDoc(null);
  }, []);

  // Close whichever left panel is open. This is what every left panel is handed as
  // its onClose, and what Escape reaches.
  const closeAllPanels = useCallback(() => setLeftPanel(null), []);

  // Restore a snapshot, by proposing it rather than performing it.
  //
  // This reuses the AI review flow exactly: the snapshot becomes the editor's doc
  // and the CURRENT document becomes the merge view's `original`, so the user gets
  // a per-chunk diff with accept/reject, autosave parks itself while it is up
  // (isReviewActive), and nothing reaches the disk until they press Ctrl+S. There
  // is deliberately no Rust command that overwrites the file with a snapshot: that
  // would be the single irreversible act in a feature whose entire purpose is
  // reversibility, and it would be the one that destroys the work the user did
  // since the snapshot was taken.
  const handleRestoreSnapshot = useCallback((text: string, label: string) => {
    setProposedDoc(text);
    setReviewLabel(label);
    setMode((m) => (m === "preview" ? "split" : m));
    showToast("Snapshot shown as a proposed change. Accept what you want, then save.", "info");
  }, [showToast, setMode]);

  // Handle file drop
  const handleFileDrop = useCallback(
    (path: string) => {
      loadFile(path);
    },
    [loadFile]
  );

// Handle content change
  const handleContentChange = useCallback((newContent: string) => {
    liveRef.current.content = newContent;
    contentRef.current = newContent;
    setContent(newContent);
  }, []);
  const getLiveContent = useCallback(() => liveRef.current.content, []);

  // Stable cursor + preview-line setters. Critical that these are useCallback
  // (not inline arrows): CodeEditor wires `onCursorChange` into a useEffect via
  // `updateCursorPosition`, and an unstable callback ref would re-run that
  // effect on every parent render, calling `updateCursorPosition()` again,
  // which itself calls `setCursorPosition({ line, col })` with a fresh object
  // — fresh object refs bypass React's bail-out and feed the cycle.
  // The functional-update form bails out (returns the previous state) when the
  // values haven't actually changed, breaking the loop on idle re-renders.
  const handleCursorChange = useCallback((line: number, col: number) => {
    setCursorPosition((prev) => (prev.line === line && prev.col === col ? prev : { line, col }));
  }, []);
  // Bail out via functional update when the range hasn't actually changed —
  // selectionchange fires constantly while typing even when caret is at the
  // same offset, and we don't want to mint a fresh `{ start, end }` object
  // (and trigger a status-bar re-render) on every keystroke.
  const handleSelectionChange = useCallback((start: number, end: number) => {
    setSelectionRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);
  const handlePreviewLineChange = useCallback((line: number) => {
    setPreviewLine((prev) => (prev === line ? prev : line));
  }, []);

  // Handle image paste success
  const handleImagePaste = useCallback(() => {
    showToast('Image pasted successfully!', 'success');
  }, [showToast]);

  // Handle error messages from child components
  const handleError = useCallback((message: string) => {
    showToast(message, 'error');
  }, [showToast]);

  // Neutral info toast (distinct from error). Used e.g. when AI assist is
  // invoked before it's configured, so the action isn't a silent no-op.
  const handleNotice = useCallback((message: string) => {
    showToast(message, 'info');
  }, [showToast]);

  // Fullscreen (F11). The hook masks the resize behind a fade and works around
  // two Windows frameless-window footguns — see useFullscreen. The "press F11 to
  // exit" hint surfaces as an info toast via handleNotice. FULLSCREEN-01.
  const { isFullscreen, fsTransition, toggleFullscreen } = useFullscreen(handleNotice);

  // Stable export-result callbacks so TitleBar's props are reference-equal
  // across renders. Inline arrows here would re-create the closures on every
  // App render and defeat any downstream memoization.
  const handleExportSuccess = useCallback(
    (fmt: string) => showToast(`Exported as ${fmt}`, "success"),
    [showToast]
  );
  const handleExportError = useCallback(
    (fmt: string) => showToast(`Failed to export ${fmt}`, "error"),
    [showToast]
  );

  // Open Recent is drawn by the OS, but the list lives here (it is session state,
  // not settings), so Rust has to be told about it. Pushed on mount and after every
  // open, which is exactly when it changes.
  useEffect(() => { void pushRecentsToMenu(); }, [pushRecentsToMenu]);

  // The native menu bar (macOS).
  //
  // The menu implements nothing: Rust emits the id of whatever was chosen, and it
  // lands on the same handler the keyboard shortcut already calls. One place knows
  // how to open a file.
  //
  // The action table goes through a REF and the effect is mounted ONCE. Written the
  // obvious way (no dependency array, closing over the handlers) it tore down and
  // re-registered the Tauri listener on every render: App re-renders on every
  // keystroke, so that was two IPC round trips per character, each with a brief
  // window in which no menu handler was registered at all. The codebase already
  // guards the drag-drop and CLI-file listeners against exactly this.
  //
  // Same handlers, so the same gates: the ones useGlobalShortcuts applies to the
  // keyboard path. Ungated, File > Save on the welcome screen opened a Save As
  // dialog for an empty buffer that belongs to no tab, and the View items changed
  // state (the persisted view mode, the left panel) with nothing open to show it.
  const menuActions = useRef<Record<string, () => void>>({});
  const canSave = hasFile || content !== "";
  menuActions.current = {
    "file.new": handleNewFile,
    "file.open": () => { void handleOpenFile(); },
    "file.save": () => { if (canSave) void handleSaveFile(); },
    "file.saveAs": () => { if (canSave) void handleSaveAs(); },
    "file.closeTab": () => { if (activeTabIdRef.current) closeTab(activeTabIdRef.current); },
    // Clear Menu sat in the menu, enabled and clickable, and did nothing: there was
    // no entry here for its id, and `actions[id]?.()` swallowed it silently. The
    // optional call exists to tolerate an id from a NEWER build, not to excuse a
    // missing handler for one this build emits.
    "file.recent.clear": () => { clearRecentFiles(); void pushRecentsToMenu(); },
    "app.settings": () => openSettings(),
    "view.toggleMode": () => { if (hasFile) handleToggleMode(); },
    "view.split": () => { if (hasFile) handleToggleSplit(); },
    "view.explorer": () => { if (hasFile) handleToggleFileExplorer(); },
    "view.toc": () => { if (hasFile) handleToggleTOC(); },
    "view.backlinks": () => { if (hasFile) handleToggleBacklinks(); },
    "view.history": () => { if (hasFile) handleToggleHistory(); },
    "view.palette": () => showModal("palette"),
    "help.shortcuts": () => showModal("cheatsheet"),
  };

  const loadFileRef = useRef(loadFile);
  loadFileRef.current = loadFile;

  useEffect(() => {
    const un = listen<string>("menu", (e) => {
      const id = e.payload;
      // Open Recent carries the path in its id, so opening it needs no lookup.
      const recent = recentPathFromMenuId(id);
      if (recent) {
        void loadFileRef.current(recent);
        return;
      }
      menuActions.current[id]?.();
    });
    return () => { void un.then((f) => f()); };
  }, []);

  // The title-bar search button. One button, two destinations, because "find"
  // means a different bar depending on what is on screen: the reader's searches
  // rendered text, the editor's searches the source and can replace. Routing on
  // mode is what lets the button mean "find in what I am looking at" in both.
  // Split mode counts as editor: that is where the caret is.
  // Toggles rather than opens: the button is the only find control that is
  // always on screen, so a second click has to be the way back out. Clicking it
  // while the bar is open is otherwise a dead click on the one affordance a
  // mouse user has.
  const handleFind = useCallback(() => {
    if (mode === "preview") setPreviewFindOpen((open) => !open);
    else editorFindActionRef.current?.("toggle");
  }, [mode]);

  // Mod+F. Opens rather than toggles, and refocuses a bar that is already open,
  // which is what browsers and editors do and what the title-bar button must NOT
  // do. Routed on mode exactly like the button, so split view sends it to the
  // editor's bar (the reader bar is deliberately reader-mode only, see the reset
  // effect above) and the two affordances never disagree about which bar is
  // "the" find bar for the current view.
  // Any dialog up. Mod+F must not open a find bar behind one; see the field's
  // note in useGlobalShortcuts for what that looks like when it goes wrong.
  const anyModalOpen = Object.values(modals.open).some(Boolean);

  const handleFindShortcut = useCallback(() => {
    if (mode === "preview") {
      setPreviewFindOpen(true);
      setPreviewFindFocusSignal((n) => n + 1);
    } else {
      editorFindActionRef.current?.("open");
    }
  }, [mode]);

  // App-wide keyboard shortcuts (window-level, mounted once). See the hook.
  useGlobalShortcuts({
    handleOpenFile, handleSaveFile, handleSaveAs, handleNewFile,
    handleToggleMode, handleToggleSplit, handleToggleFileExplorer, handleToggleTOC,
    handleToggleBacklinks,
    handleToggleHistory,
    toggleFullscreen,
    openCheatsheet: () => showModal("cheatsheet"),
    openPalette: () => showModal("palette"),
    // Through the helper, not setShowSettings: Ctrl+, must land on the grouped
    // panes even if the last open was the palette's JSON command.
    openSettings: () => openSettings(),
    // Mod+F. The editor's own keymap still handles it whenever the editor has
    // focus; this is the fallback for every other case, including split view
    // with the caret in the preview pane. FIND-01.
    openFind: handleFindShortcut,
    openSearch: () => showModal("search"),
    closeActiveTab: () => { if (activeTabIdRef.current) closeTab(activeTabIdRef.current); },
    prevTab: () => cycleTab(-1),
    nextTab: () => cycleTab(1),
    reopenClosedTab,
    gotoTab: gotoTabByIndex,
    hasFile, content,
    // `mode` used to be passed here and is deliberately gone: the hook stopped
    // routing find on it when Mod+F started covering every view, and a field
    // nothing reads invites the next reader to look in the wrong file. The view
    // routing lives in handleFindShortcut above.
    modalOpen: anyModalOpen,
  });

  // Get export HTML from the visible preview on demand (avoids duplicate rendering)
  const getExportHtml = useCallback((): string => {
    if (previewRef.current) {
      return liveInnerHtml(previewRef.current);
    }
    return "";
  }, []);

  // The command palette's items. Lifted into a hook: it was 380 lines of pure projection
  // from state into a list, read by nothing else, sitting in the middle of this file.
  //
  // The long argument list is the coupling made countable, not coupling introduced. The
  // palette is the one surface that can reach every other feature, so it genuinely does
  // depend on every other feature's entry point.
  const fullPaletteItems = usePaletteCommands({
    handleNewFile, handleOpenFile, handleSaveFile, handleSaveAs, handleOpenTutorial,
    loadFile, closeTab, filePath, fileName, hasFile,
    handleToggleSplit, handleToggleFileExplorer, handleToggleTOC, handleToggleBacklinks,
    handleToggleHistory, toggleFullscreen, setMode: setUserMode,
    openSettings, showModal, showPalette,
    typewriterModeEnabled, setTypewriterModeEnabled,
    toolbarVisible, setToolbarVisible,
    minimapEnabled, setMinimapEnabled,
    readerMinimapEnabled, setReaderMinimapEnabled,
    aiEnabled, theme, setTheme,
    tabs, activeTabId, activateTab, deferredContent: markdownContent,
    showToast,
  });

  // Tab-bar items. The active tab's name/dirty come from live state (its stored
  // snapshot lags until the next switch); inactive tabs read their snapshot.
  // `label` disambiguates duplicate file names by folder (TABS-09); `name` is
  // the bare file name (title/aria). Keyed on `isDirty` (a boolean) so typing
  // within an already-dirty file doesn't churn this list. TABS-01.
  const tabBarItems = useMemo<TabBarItem[]>(() => {
    const resolved = tabs.map((t) => {
      const active = t.id === activeTabId;
      return {
        id: t.id,
        fileName: active ? (fileName ?? "Untitled.md") : t.fileName,
        filePath: active ? filePath : t.filePath,
        dirty: active ? isDirty : t.content !== t.originalContent,
      };
    });
    const labels = computeTabLabels(resolved);
    return resolved.map((t) => ({
      id: t.id,
      name: t.fileName,
      label: labels.get(t.id) ?? t.fileName,
      dirty: t.dirty,
    }));
  }, [tabs, activeTabId, fileName, filePath, isDirty]);

  // Drag-reorder: move a tab to a new index. TABS-10.
  const handleReorderTab = useCallback((fromIndex: number, toIndex: number) => {
    commitTabs(moveTab(tabsRef.current, fromIndex, toIndex));
  }, [commitTabs]);

  // Close a set of tabs, but only the CLEAN ones — dirty tabs are kept open
  // (never silently discarded) and reported. Used by the context-menu
  // "Close others / Close to the right" actions. TABS-12.
  const closeManyClean = useCallback((ids: string[]) => {
    let keptDirty = 0;
    for (const id of ids) {
      const t = tabsRef.current.find((x) => x.id === id);
      if (!t) continue;
      const dirty = id === activeTabIdRef.current
        ? liveRef.current.content !== liveRef.current.originalContent
        : t.content !== t.originalContent;
      if (dirty) { keptDirty++; continue; }
      finalizeCloseTab(id);
    }
    if (keptDirty > 0) {
      showToast(`Kept ${keptDirty} unsaved tab${keptDirty > 1 ? "s" : ""} open`, "info");
    }
  }, [finalizeCloseTab, showToast]);

  const handleTabMenuAction = useCallback((action: "closeOthers" | "closeRight", id: string) => {
    const list = tabsRef.current;
    if (action === "closeOthers") {
      closeManyClean(list.filter((t) => t.id !== id).map((t) => t.id));
    } else {
      const idx = list.findIndex((t) => t.id === id);
      if (idx >= 0) closeManyClean(list.slice(idx + 1).map((t) => t.id));
    }
    // Keep the anchor tab focused if it survived.
    if (tabsRef.current.some((t) => t.id === id) && id !== activeTabIdRef.current) {
      activateTab(id);
    }
  }, [closeManyClean, activateTab]);

  // A mouse click on a tab means "show me this note", so the note takes focus, as in
  // VS Code. Focus used to stay on the tab: typing went nowhere, and Backspace, then one
  // of the tab strip's keyboard close keys, closed the document. Keyboard navigation of
  // the strip does not come through here and keeps focus. FOCUS-01.
  //
  // One frame later, so it runs after the browser's own mousedown focus (which lands on
  // the tab) and after the activated tab has rendered. Whichever view is visible wins:
  // the editor in code and split, the reader in preview.
  const focusDocument = useCallback(() => {
    requestAnimationFrame(() => {
      const root = splitContainerRef.current;
      if (!root) return;
      const editorPane = root.querySelector<HTMLElement>("[data-split-left]");
      const editorDom = editorPane?.querySelector<HTMLElement>(".cm-editor");
      if (editorPane && editorPane.style.display !== "none" && editorDom) {
        // The view's own focus(), not the content element's: it puts CodeMirror's
        // selection back in the DOM, where a bare focus() lets the browser drop the
        // caret at the top of the document.
        EditorView.findFromDOM(editorDom)?.focus();
        return;
      }
      // The reader's scroller, so Space, PageDown and the arrows scroll it. It is not
      // focusable on its own; -1 keeps it out of the Tab order.
      const reader = root.querySelector<HTMLElement>("[data-split-right] main");
      if (!reader) return;
      if (!reader.hasAttribute("tabindex")) reader.tabIndex = -1;
      reader.focus({ preventScroll: true });
    });
  }, []);

  // Space reserved on BOTH sides for whichever panels are open, so what is under them
  // (the tab bar, the conflict bar, the editor and preview) reflows beside them instead
  // of being covered. The panels are `fixed` (left-0 / right-0, from just below the
  // title bar to just above the status bar), which is what keeps the window controls
  // at the edge, and it is also why they take no layout space of their own and this
  // padding has to stand in for them. min() mirrors each panel's own max width so a
  // narrow window reserves only as much as the panel actually takes.
  //
  // Set once, as variables on the app root, and read by every inset region through
  // PANEL_INSET_STYLE, so the regions cannot drift apart. Only the content used to be
  // inset, and an open panel covered the first tabs. RLL-03.
  const panelInsetVars = useMemo(() => ({
    "--panel-inset-left": leftPanel ? `min(${LEFT_PANEL_WIDTH}px, 90vw)` : "0px",
    "--panel-inset-right": showAIPanel ? `min(${AI_PANEL_WIDTH}px, 90vw)` : "0px",
  }) as CSSProperties, [leftPanel, showAIPanel]);

  // Right-click menu on a tab: {id, x, y} while open. TABS-12.
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const handleTabContextMenu = useCallback((id: string, x: number, y: number) => {
    setTabMenu({ id, x, y });
  }, []);

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-primary)] overflow-hidden transition-colors" style={panelInsetVars}>
      <TitleBar
        fileName={fileName ?? undefined}
        isDirty={isDirty}
        filePath={filePath ?? undefined}
        onOpenFile={handleOpenFile}
        onNewFile={handleNewFile}
        onSaveFile={handleSaveFile}
        onSaveAs={handleSaveAs}
        onFind={handleFind}
        viewMode={mode}
        findActive={mode === "preview" ? previewFindOpen : editorFindOpen}
        // Export renders the reader view, which a config file does not have.
        getExportHtml={sourceLang ? undefined : getExportHtml}
        onExportSuccess={handleExportSuccess}
        onExportError={handleExportError}
        onToggleAI={aiEnabled ? handleToggleAI : undefined}
        aiActive={showAIPanel}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
      />

      {/* Tab bar — always shown once a file is open (even with one tab), with a
          + button, so it's clear more files can be opened in tabs. TABS-01. */}
      {/* Both bars sit under the side panels (which start right below the title
          bar), so they take the same inset as the content. Without it the open
          panel covered the first tabs, and the start of the conflict bar. The
          wrapper, not the tab strip, is padded: padding inside the strip's own
          scroller would let scrollIntoView park the active tab under the panel.
          RLL-03. */}
      {hasFile && tabBarItems.length >= 1 && (
        <div className="shrink-0 bg-[var(--bg-titlebar)]" style={PANEL_INSET_STYLE}>
          <TabBar
            tabs={tabBarItems}
            activeId={activeTabId}
            onSelect={activateTab}
            onClose={closeTab}
            onNewTab={handleNewFile}
            onReorder={handleReorderTab}
            onContextMenu={handleTabContextMenu}
            onPointerActivate={focusDocument}
          />
        </div>
      )}
      {hasFile && activeTabId !== null && conflictedTabs.has(activeTabId) && (
        <div className="shrink-0" style={PANEL_INSET_STYLE}>
          <ConflictBar
            fileName={fileName ?? "This file"}
            onReload={handleConflictReload}
            onKeepMine={handleConflictKeepMine}
            onSaveCopy={handleConflictSaveCopy}
            focusRequested={conflictFocus === activeTabId}
            onFocusHandled={clearConflictFocus}
          />
        </div>
      )}

      {/* Startup update check; invisible unless an update is actually available. */}
      <Suspense fallback={null}>
        <UpdateDialog confirmRestart={confirmRestart} onInstallFailed={resumeDraftRecovery} />
      </Suspense>

      {!hasFile ? (
        booting ? (
          // Neutral splash while the last-opened file is being restored — avoids
          // a one-frame WelcomeScreen flash before the editor mounts.
          <div className="flex-1 flex items-center justify-center bg-[var(--bg-primary)]">
            <span className="material-symbols-outlined text-[28px] text-[var(--text-muted)] animate-spin">progress_activity</span>
          </div>
        ) : (
          <WelcomeScreen
            onRecentsChanged={() => { void pushRecentsToMenu(); }}
            onOpenFile={handleOpenFile}
            onNewFile={handleNewFile}
            // openSettings(), not showModal("settings"): the helper is what RESETS the
            // json flag. Going straight to showModal leaves it wherever the last opener put
            // it, so opening the JSON view from the palette, closing it, and then clicking
            // Settings on the welcome screen reopened the raw file rather than the panes.
            onOpenSettings={() => openSettings()}
            onFileDrop={handleFileDrop}
            onOpenRecent={loadFile}
          />
        )
      ) : (
        <>
          {/* Split-aware layout. Both views always mounted; CSS toggles their display
              and width so editor/preview state (scroll, selection) is preserved across
              mode switches. */}
          <div
            ref={splitContainerRef}
            className="flex-1 overflow-hidden flex flex-row"
            style={PANEL_INSET_STYLE}
          >
            <div
              data-split-left
              className="overflow-hidden flex flex-col"
              style={{
                display: mode === "code" || mode === "split" ? "flex" : "none",
                flexBasis: mode === "split" ? `${splitRatio * 100}%` : "100%",
                flexGrow: mode === "split" ? 0 : 1,
                flexShrink: 0,
                minWidth: 0,
              }}
            >
              <CodeEditor
                content={content}
                language={sourceLang}
                docSwapId={docSwapId}
                onChange={handleContentChange}
                onCursorChange={handleCursorChange}
                onSelectionChange={handleSelectionChange}
                onImagePaste={handleImagePaste}
                onError={handleError}
                onNotice={handleNotice}
                filePath={filePath}
                onScrollFraction={onCodeScrollFraction}
                registerScroller={registerCodeScroller}
                registerFindAction={registerFindAction}
                onFindOpenChange={setEditorFindOpen}
                typewriterMode={typewriterModeEnabled}
                showToolbar={toolbarVisible}
                wordWrap={wordWrapEnabled}
                minimap={minimapEnabled}
                spellCheck={spellCheckEnabled}
                aiConfig={aiConfig}
                reviewDoc={proposedDoc}
                reviewLabel={reviewLabel}
                onReviewResolve={handleReviewResolve}
              />
            </div>

            {mode === "split" && (
              <SplitDivider onDrag={setSplitRatioState} containerRef={splitContainerRef} />
            )}

            <div
              data-split-right
              className="overflow-hidden flex flex-col relative"
              style={{
                display: mode === "preview" || mode === "split" ? "flex" : "none",
                flexBasis: mode === "split" ? `${(1 - splitRatio) * 100}%` : "100%",
                flexGrow: mode === "split" ? 0 : 1,
                flexShrink: 0,
                minWidth: 0,
              }}
            >
              {/* MarkdownPreview is lazy-loaded — its react-markdown +
                  remark-gfm + rehype-highlight stack is ~250 kB and
                  doesn't need to ship with the welcome screen. The
                  fallback is invisible since the parent column already
                  has a background; a brief flash on first render is
                  preferable to a spinner that pre-empts the layout. */}
              <Suspense fallback={null}>
                <MarkdownPreview
                  content={markdownContent}
                  fileName={fileName || ""}
                  fileSize={fileSize}
                  onEditClick={handleToggleMode}
                  onLineChange={handlePreviewLineChange}
                  filePath={filePath}
                  markdownBodyRef={previewRef}
                  onContentChange={handleContentChange}
                  getLiveContent={getLiveContent}
                  documentId={docSwapId}
                  onScrollFraction={onPreviewScrollFraction}
                  registerScroller={registerPreviewScroller}
                  onWikilinkClick={handleWikilinkClick}
                  onNavigateRelative={handleNavigateRelative}
                  readerWidth={readerWidth}
                  minimap={readerMinimapEnabled && mode === "preview"}
                  findBarOpen={previewFindOpen}
                  onNotify={showToast}
                />
              </Suspense>

              {/* Reader-mode find. Searches the rendered preview text and
                  highlights matches via the CSS Custom Highlight API. */}
              {previewFindOpen && (
                <PreviewFindBar
                  rootRef={previewRef}
                  documentId={docSwapId}
                  focusSignal={previewFindFocusSignal}
                  onClose={() => setPreviewFindOpen(false)}
                />
              )}
            </div>
          </div>

          {!sourceLang && <ModeToggle mode={mode} onSetMode={setMode} aiPanelOpen={showAIPanel} />}

          {/* Sidebar Panels — only mount when actually open so they don't
              load their module until first use. */}
          {showFileExplorer && (
            <Suspense fallback={null}>
              <FileExplorer
                isOpen={showFileExplorer}
                currentFilePath={filePath}
                onFileSelect={loadFile}
                onClose={closeAllPanels}
              />
            </Suspense>
          )}
          {showTOC && (
            <Suspense fallback={null}>
              <TableOfContents
                isOpen={showTOC}
                content={markdownContent}
                onClose={closeAllPanels}
                activeLine={mode === "preview" ? previewLine : cursorPosition.line}
              />
            </Suspense>
          )}
          {showBacklinks && (
            <Suspense fallback={null}>
              <BacklinksPanel
                isOpen={showBacklinks}
                currentFilePath={filePath}
                currentFileName={fileName}
                refreshKey={savedTick}
                onOpenResult={handleOpenSearchResult}
                onClose={closeAllPanels}
              />
            </Suspense>
          )}

          {showHistory && (
            <Suspense fallback={null}>
              <HistoryPanel
                isOpen={showHistory}
                filePath={filePath}
                enabled={historyEnabled}
                onEnable={() => setHistoryEnabled(true)}
                onPreview={handleRestoreSnapshot}
                onError={handleError}
                onClose={closeAllPanels}
              />
            </Suspense>
          )}

          {/* Right-side AI assistant panel. Reads the live document + current
              selection; chat is read-only for now (edit/agent flow is next). */}
          {aiEnabled && showAIPanel && (
            <Suspense fallback={null}>
              <AIPanel
                isOpen={showAIPanel}
                onClose={() => setShowAIPanel(false)}
                note={content}
                fileName={fileName || ""}
                selectionText={content.slice(selectionRange.start, selectionRange.end)}
                aiConfig={aiConfig}
                hasKey={hasAiKey}
                documentId={activeTabId}
                onProposeEdit={handleProposeEdit}
              />
            </Suspense>
          )}

<StatusBar
            isSaved={!isDirty}
            lineNumber={mode === "preview" ? previewLine : cursorPosition.line}
            columnNumber={cursorPosition.col}
            mode={mode}
            showFileExplorer={showFileExplorer}
            showTOC={showTOC}
            showBacklinks={showBacklinks}
            showHistory={showHistory}
            onToggleFileExplorer={handleToggleFileExplorer}
            onToggleTOC={handleToggleTOC}
            onToggleBacklinks={handleToggleBacklinks}
            onToggleHistory={handleToggleHistory}
            wordCount={wordCount}
            charCount={charCount}
            readingTimeMin={readingTimeMin}
            selectionLength={mode !== "preview" ? selectionLength : 0}
            selectionWordCount={selectionWordCount}
          />
        </>
      )}

      {/* Unsaved-changes dialog for window close — fed by the Tauri
          close-requested interception above, so it covers Alt+F4 and the
          taskbar close, not just the title bar X. */}
      {showUnsavedBeforeClose && (
        <Suspense fallback={null}>
          <UnsavedChangesDialog
            isOpen={showUnsavedBeforeClose}
            onClose={cancelUnsavedDialog}
            onDiscard={handleDiscardAndCloseWindow}
            onSave={handleSaveAndCloseWindow}
            dirtyNames={tabBarItems.filter((t) => t.dirty).map((t) => t.name)}
            before={unsavedBefore}
          />
        </Suspense>
      )}

      {/* Save/Discard/Cancel when closing a single dirty tab (Ctrl+W, the tab's
          × or middle-click). TABS-05. */}
      {closeTabPrompt && (
        <Suspense fallback={null}>
          <UnsavedChangesDialog
            isOpen={!!closeTabPrompt}
            onClose={() => setCloseTabPrompt(null)}
            onDiscard={handleDiscardCloseTab}
            onSave={handleSaveCloseTab}
            dirtyNames={[closeTabPrompt.fileName]}
          />
        </Suspense>
      )}

      {/* Fullscreen transition cover. Fades in over 150ms (we wait for that
          before resizing, so the mid-resize reflow is fully masked), then fades
          out over 300ms to reveal the settled layout — a smooth dip in and out.
          The 150ms fade-in duration is mirrored by FS_FADE_IN_MS. Sits above
          everything; pointer-events-none so it never eats a click. */}
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-[200] bg-[var(--bg-primary)] pointer-events-none transition-[opacity,visibility] ease-out ${fsTransition ? "opacity-100 duration-150" : "opacity-0 invisible duration-300"}`}
      />

      {/* Loading overlay */}
      {isLoading && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[var(--bg-primary)]/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[32px] text-[var(--accent)] animate-spin">progress_activity</span>
            <span className="text-sm text-[var(--text-secondary)]">Loading...</span>
          </div>
        </div>
      )}

      {/* Heavy modal surfaces — palette, settings, stats, cheatsheet — are
          off the cold-start critical path. They mount only when first
          opened so their bundles only download on demand. */}
      {showCheatsheet && (
        <Suspense fallback={null}>
          <ShortcutCheatsheet isOpen={showCheatsheet} onClose={closeModal.cheatsheet} />
        </Suspense>
      )}
      {/* Stats dialog reads LIVE `content`, not the debounced version. The
          dialog opens on a discrete user action (palette command), not while
          typing, so the typing-fast-path argument doesn't apply — and a user
          who opens "Show document statistics" expects the numbers to match
          what they just typed. */}
      {showStats && (
        <Suspense fallback={null}>
          <StatsDialog isOpen={showStats} content={content} onClose={closeModal.stats} />
        </Suspense>
      )}
      {showPalette && (
        <Suspense fallback={null}>
          <CommandPalette isOpen={showPalette} items={fullPaletteItems} onClose={closeModal.palette} />
        </Suspense>
      )}
      {showSearch && (
        <Suspense fallback={null}>
          <GlobalSearch
            isOpen={showSearch}
            directory={currentDirectory}
            onClose={closeModal.search}
            onOpenResult={handleOpenSearchResult}
          />
        </Suspense>
      )}
      {showSettings && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={showSettings}
            initialJson={settingsJson}
            onClose={handleCloseSettings}
            onAiKeyChange={refreshAiKey}
            onAiKeyError={(message) => showToast(message, "error")}
          />
        </Suspense>
      )}

      {/* Tab right-click menu. TABS-12. */}
      {tabMenu && (() => {
        const menuTab = tabs.find((t) => t.id === tabMenu.id);
        const isActiveMenu = tabMenu.id === activeTabId;
        const menuPath = isActiveMenu ? filePath : (menuTab?.filePath ?? null);
        const idx = tabs.findIndex((t) => t.id === tabMenu.id);
        const hasRight = idx >= 0 && idx < tabs.length - 1;
        const others = tabs.length > 1;
        return (
          <TabContextMenu
            x={tabMenu.x}
            y={tabMenu.y}
            onClose={() => setTabMenu(null)}
            actions={[
              { label: "Close", icon: "close", onClick: () => closeTab(tabMenu.id) },
              { label: "Close others", icon: "close_fullscreen", disabled: !others, onClick: () => handleTabMenuAction("closeOthers", tabMenu.id) },
              { label: "Close to the right", icon: "keyboard_tab", disabled: !hasRight, onClick: () => handleTabMenuAction("closeRight", tabMenu.id) },
              {
                label: "Copy path", icon: "content_copy", dividerBefore: true, disabled: !menuPath,
                onClick: () => { if (menuPath) navigator.clipboard.writeText(menuPath).then(() => showToast("File path copied", "success"), () => showToast("Could not copy path", "error")); },
              },
              {
                label: "Reveal in folder", icon: "folder_open", disabled: !menuPath,
                onClick: () => { if (menuPath) revealItemInDir(menuPath).catch(() => showToast("Could not reveal file", "error")); },
              },
            ]}
          />
        );
      })()}

      {/* Toast notifications */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
