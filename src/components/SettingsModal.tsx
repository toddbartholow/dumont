// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and license terms.

import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { SettingsJsonHandle } from "./SettingsJsonEditor";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useTheme } from "../context/useTheme";
import { useSetting, useSettings } from "../settings/useSettings";
import { SETTING_BY_KEY } from "../settings/schema";
import { settingsPath } from "../settings/store";

// Pulls in CodeMirror and the JSON grammar. Most people never open the JSON view,
// and the ones who do can wait a frame for it.
const SettingsJsonEditor = lazy(() =>
    import("./SettingsJsonEditor").then((m) => ({ default: m.SettingsJsonEditor })),
);
// The API key, and only the key. It lives in the OS keychain, not in settings.json,
// because a config file is plaintext and a credential is not a preference. The
// endpoint and the model ARE settings and are read through useSetting below. The
// stored key is never read back into the webview (SECURITY-01); the field can only
// set a new credential or check its status for the displayed address.
import { setAIKey, aiKeyStatus, approveAIKey, type AIKeyStatus } from "../utils/persistence";
import { AI_PROVIDERS, matchProvider, type AIProvider } from "../utils/aiProviders";
import { attachFocusTrap } from "../utils/focusTrap";
import { isValidEndpoint, runAIAction } from "../utils/aiAssist";
import { isPlainHttpToRemoteHost } from "../utils/aiEndpoint";
import { THEMES, FONTS, fontStack, isBundledFont, fontOptionsFor } from "../utils/appearanceOptions";
import { resolveTheme } from "../themes";
import { themesDir } from "../themes/userThemes";
import { FontSizeField } from "./FontSizeField";
import { Select, ThemeSwatch, type SelectOption } from "./Select";
import { READER_WIDTH_TIERS, readerWidthHint } from "../utils/readerWidth";
import { getAppVersion, BUILD_VERSION } from "../utils/appVersion";
import { isImeComposing } from "../utils/ime";

// Platform-aware AI shortcut hint (Windows/Linux: Alt+J; macOS: ⌘J). Windows
// can't use Ctrl+J because WebView2 reserves it for its Downloads UI.
const IS_MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent || "");
const AI_SHORTCUT = IS_MAC ? "⌘J" : "Alt+J";

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    /** Open straight into the raw JSON view. The command palette's "Open Settings
     *  (JSON)" lands here, as in VS Code. */
    initialJson?: boolean;
    onAiKeyChange?: () => void;
    onAiKeyError?: (message: string) => void;
}

type Section = "appearance" | "editor" | "ai" | "about";

const sections: Array<{ id: Section; label: string; icon: string }> = [
    { id: "appearance", label: "Appearance", icon: "palette" },
    { id: "editor", label: "Editor", icon: "edit" },
    { id: "ai", label: "AI", icon: "auto_awesome" },
    { id: "about", label: "About", icon: "info" },
];

// Reader-width dropdown options, derived from the shared tier list so labels,
// hints and order can't drift from the schema and the preview.
const READER_WIDTH_OPTIONS: readonly SelectOption<string>[] = READER_WIDTH_TIERS.map((t) => ({
    value: t.id,
    label: t.label,
    hint: readerWidthHint(t),
}));

// Themes come from utils/appearanceOptions.ts — the same list the gear dropdown
// renders, so the two surfaces can't drift apart again. The fonts arrive as
// combobox options from the same module, via fontOptionsFor().
const themes = THEMES;

interface ToggleRowProps {
    label: string;
    description: string;
    checked: boolean;
    onChange: (v: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className="group w-full flex items-center justify-between gap-4 px-3.5 py-3 hover:bg-[var(--bg-hover)] transition-colors text-left"
        >
            <div className="flex flex-col items-start min-w-0">
                <span className="text-sm font-medium text-[var(--text-primary)]">{label}</span>
                <span className="text-[11px] text-[var(--text-secondary)] mt-0.5">{description}</span>
            </div>
            <span
                className={`relative inline-block w-[42px] h-[24px] rounded-full shrink-0 transition-colors duration-200 ${checked ? "bg-[var(--accent)]" : "bg-[var(--text-muted)]/45 group-hover:bg-[var(--text-muted)]/60"}`}
            >
                <span
                    className={`absolute top-[3px] left-[3px] w-[18px] h-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] transition-transform duration-200 ease-out ${checked ? "translate-x-[18px]" : "translate-x-0"}`}
                />
            </span>
        </button>
    );
}

interface ControlRowProps {
    label: string;
    description: string;
    /**
     * Reserve room under the control for a validation message.
     *
     * FontSizeField positions its `role="alert"` with `top-full`, so inside a
     * divided group it would otherwise be drawn over the next row's label the
     * moment you typed something out of range. Padding is unconditional rather
     * than added when the error appears, because a row that grows mid-keystroke
     * moves everything below it while the user is still typing.
     */
    reserveBelow?: boolean;
    /**
     * Render the label as `<label htmlFor>` rather than a span, giving the
     * control the click-to-focus target a native form row has.
     *
     * Only for a row whose control is a LABELABLE element named by that label
     * alone. Neither combobox qualifies: Select's trigger is a `<button>` named
     * through aria-labelledby so it can append its current value, and
     * FontSizeField points its input AND its listbox at the same id. A `<label>`
     * over either would be a second name for the same control.
     */
    labelable?: boolean;
    /** Given the ids of the row's own label and description, so the control can
     *  point at them instead of carrying a second copy of either. `controlId` is
     *  for the labelable case, where the label points at the control instead. */
    children: (ids: { labelId: string; descriptionId: string; controlId: string }) => ReactNode;
}

/**
 * A settings row whose control is a real form control rather than a switch.
 *
 * Same geometry as ToggleRow, deliberately: label and description on the left,
 * control right-aligned in a fixed 220px slot so four different widgets line up
 * on one spine. That alignment is what makes the group read as one thing; the
 * widgets themselves differ because the choices differ (a listbox for a font, a
 * text field for a family name, an editable combobox for a size).
 *
 * The row owns the label. Each control is told to reference it rather than
 * rendering its own, which is what keeps a row from being labelled twice: the
 * Appearance pane used to stack an <h3> over a control that named itself, three
 * times, and in one case the two names disagreed ("Font size" over a field that
 * called itself "Size").
 */
function ControlRow({ label, description, reserveBelow, labelable, children }: ControlRowProps) {
    const baseId = useId();
    const labelId = `${baseId}-label`;
    const descriptionId = `${baseId}-description`;
    const controlId = `${baseId}-control`;
    const labelClass = "text-sm font-medium text-[var(--text-primary)]";
    return (
        <div className={`w-full flex items-start justify-between gap-4 px-3.5 py-3 ${reserveBelow ? "pb-6" : ""}`}>
            <div className="flex flex-col items-start min-w-0">
                {labelable ? (
                    <label id={labelId} htmlFor={controlId} className={labelClass}>{label}</label>
                ) : (
                    <span id={labelId} className={labelClass}>{label}</span>
                )}
                <span id={descriptionId} className="text-[11px] text-[var(--text-secondary)] mt-0.5">{description}</span>
            </div>
            <div className="w-[220px] shrink-0">{children({ labelId, descriptionId, controlId })}</div>
        </div>
    );
}

interface NumberRowProps {
    settingKey: string;
    label: string;
    description: string;
    value: number;
    onChange: (v: number) => void;
    /** Rendered after the field: "snapshots", "seconds". */
    suffix: string;
}

/**
 * A bounded number, edited as text.
 *
 * The bounds are read from the schema by key, not passed in: they are declared
 * once in schema.ts, where the linter and `coerce` also read them, and a second
 * copy typed into a JSX prop is a second copy to forget to update.
 *
 * The field holds a DRAFT string rather than writing on every keystroke. Typing
 * "120" over "60" passes through "1", and a straight-through write would clamp
 * that to the minimum, land it in settings.json, and leave the user fighting their
 * own text box. The value is committed (and clamped) on blur and on Enter.
 */
function NumberRow({ settingKey, label, description, value, onChange, suffix }: NumberRowProps) {
    const def = SETTING_BY_KEY.get(settingKey);
    const min = def?.min ?? 0;
    const max = def?.max ?? Number.MAX_SAFE_INTEGER;
    const id = useId();
    const [draft, setDraft] = useState(String(value));

    useEffect(() => { setDraft(String(value)); }, [value]);

    const commit = () => {
        const parsed = Number(draft);
        if (!Number.isFinite(parsed)) {
            setDraft(String(value));
            return;
        }
        const clamped = Math.min(max, Math.max(min, Math.round(parsed)));
        setDraft(String(clamped));
        if (clamped !== value) onChange(clamped);
    };

    return (
        <div className="w-full flex items-center justify-between gap-4 px-3.5 py-3">
            <div className="flex flex-col items-start min-w-0">
                <label htmlFor={id} className="text-sm font-medium text-[var(--text-primary)]">{label}</label>
                <span className="text-[11px] text-[var(--text-secondary)] mt-0.5">{description}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
                <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={max}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => { if (e.key === "Enter" && !isImeComposing(e)) { e.preventDefault(); commit(); } }}
                    className="w-[72px] px-2 py-1 text-sm text-right bg-[var(--bg-input)] border border-[var(--border)] rounded-[var(--radius-sm)] text-[var(--text-primary)] outline-none focus:border-[var(--focus-ring)]"
                />
                <span className="text-[11px] text-[var(--text-secondary)] w-[62px]">{suffix}</span>
            </div>
        </div>
    );
}

export function SettingsModal({ isOpen, onClose, initialJson = false, onAiKeyChange, onAiKeyError }: SettingsModalProps) {
    const dialogRef = useRef<HTMLDivElement>(null);
    const [section, setSection] = useState<Section>("appearance");
    const [filter, setFilter] = useState("");
    const [jsonMode, setJsonMode] = useState(initialJson);
    const { theme, setTheme, font, setFont, fontSize, setFontSize, userThemes, themeProblems } = useTheme();
    const [readerWidth, setReaderWidth] = useSetting<string>("appearance.readerWidth");
    const { error: settingsError } = useSettings();

    // Reopening from the palette's JSON command must land in the JSON view even if
    // the modal was last left on a grouped pane.
    useEffect(() => { if (isOpen) setJsonMode(initialJson); }, [isOpen, initialJson]);

    // The theme grid scrolls (see below), so the active theme can sit below its fold:
    // with ten built-ins plus the user's own, opening Settings on Catppuccin Latte
    // showed a grid with nothing selected in it. Pull it into view when the pane
    // appears. `block: "nearest"` scrolls the grid the minimum needed and leaves the
    // panel behind it alone when the grid is already in frame.
    const selectedThemeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!isOpen || jsonMode || section !== "appearance") return;
        selectedThemeRef.current?.scrollIntoView({ block: "nearest" });
    }, [isOpen, jsonMode, section, theme]);

    // Escape, the backdrop and the close button all unmount the JSON editor, and
    // its draft lives inside it. Closing over unsaved edits would destroy them with
    // no warning, so a dirty draft makes the modal ask first.
    const jsonRef = useRef<SettingsJsonHandle>(null);
    const [jsonDirty, setJsonDirty] = useState(false);
    const [confirmClose, setConfirmClose] = useState(false);
    const onJsonDirty = useCallback((d: boolean) => setJsonDirty(d), []);

    // Every exit that unmounts the JSON editor has to come through here, because the
    // draft lives INSIDE that component and dies with it. Escape, the backdrop and
    // the X were guarded; "Done" and the { } toggle were not, and both simply
    // flipped jsonMode, which unmounts the editor exactly as hard as closing the
    // modal does. Typing an unsaved key and clicking Done, the button right next to
    // Save, silently threw it away.
    //
    // `after` is what to do once it is safe: close the modal, or go back to the
    // grouped panes.
    const [pendingExit, setPendingExit] = useState<null | (() => void)>(null);

    const guardExit = useCallback((after: () => void) => {
        if (jsonDirty) { setPendingExit(() => after); setConfirmClose(true); return; }
        after();
    }, [jsonDirty]);

    const requestClose = useCallback(() => guardExit(onClose), [guardExit, onClose]);
    const leaveJsonMode = useCallback(() => guardExit(() => setJsonMode(false)), [guardExit]);

    const finishExit = () => {
        const after = pendingExit ?? onClose;
        setConfirmClose(false);
        setPendingExit(null);
        after();
    };

    const saveAndClose = async () => {
        // A draft that does not parse cannot be saved, and the editor is already
        // saying why. Stay put rather than exiting over the error.
        if (await jsonRef.current?.save()) finishExit();
        else { setConfirmClose(false); setPendingExit(null); }
    };
    const discardAndClose = () => { setJsonDirty(false); finishExit(); };

    const revealThemes = async () => {
        try {
            await revealItemInDir(await themesDir());
        } catch {
            // The directory is created on launch, so this only fails if the config
            // directory itself is unreachable. Nothing useful to say.
        }
    };

    const reveal = async () => {
        try {
            await revealItemInDir(await settingsPath());
        } catch {
            // The file may not exist yet (nothing has been changed from the
            // defaults). Nothing useful to say, and nothing broken.
        }
    };

    // Straight through to settings.json. These used to be three things at once: a
    // local copy of the value, a localStorage write, and a window CustomEvent so
    // App would hear about it. One context replaces all of it, and the value can
    // no longer drift between the two windows that show it.
    const [typewriter, setTypewriter] = useSetting<boolean>("editor.typewriterMode");
    const [toolbar, setToolbar] = useSetting<boolean>("editor.toolbar");
    const [wordWrap, setWordWrap] = useSetting<boolean>("editor.wordWrap");
    const [spellCheck, setSpellCheck] = useSetting<boolean>("editor.spellCheck");
    const [autoSave, setAutoSave] = useSetting<boolean>("files.autoSave");
    const [openInReader, setOpenInReader] = useSetting<boolean>("files.openInReader");
    const [minimap, setMinimap] = useSetting<boolean>("editor.minimap");
    const [readerMinimap, setReaderMinimap] = useSetting<boolean>("editor.readerMinimap");
    const [history, setHistory] = useSetting<boolean>("files.history");
    const [historyLimit, setHistoryLimit] = useSetting<number>("files.historyLimit");
    const [historyInterval, setHistoryInterval] = useSetting<number>("files.historyInterval");

    // Seeded with the build-time constant so the About pane never flashes empty;
    // the async call only confirms it (or corrects it after an auto-update).
    const [version, setVersion] = useState(BUILD_VERSION);
    useEffect(() => {
        let alive = true;
        getAppVersion().then((v) => { if (alive) setVersion(v); });
        return () => { alive = false; };
    }, []);

    // The endpoint and the model are SETTINGS, and now actually read as such. The
    // API key is not: it stays in the OS keychain, because settings.json is
    // plaintext. They used to travel together through localStorage, which is how
    // the schema came to declare ai.endpoint (with completion, and linting, and a
    // description) while nothing in the app ever read the value.
    const [endpoint, setEndpoint] = useSetting<string>("ai.endpoint");
    const [model, setModel] = useSetting<string>("ai.model");
    const [aiEnabled, setAiEnabled] = useSetting<boolean>("ai.enabled");

    // A DRAFT of the text fields, committed on blur.
    //
    // Writing through useSetting on every keystroke would rewrite settings.json
    // once per character, each write firing the file watcher, for a value that is
    // meaningless until it is finished being typed. The draft is seeded from the
    // setting and re-seeded whenever the setting changes underneath it, so an edit
    // made in the JSON view shows up here.
    //
    // The API key draft starts EMPTY and stays a write-only field: the stored key
    // is unreadable from the webview (SECURITY-01), so it cannot be pre-filled.
    const [ai, setAi] = useState({ endpoint, model, apiKey: "" });

    const [keyStatus, setKeyStatus] = useState<{ endpoint: string; status: AIKeyStatus }>();
    const [keyRevision, setKeyRevision] = useState(0);
    const [keyBusy, setKeyBusy] = useState(false);
    const [keyError, setKeyError] = useState("");
    const keyWriteRef = useRef<Promise<boolean> | null>(null);
    useEffect(() => {
        let current = true;
        void aiKeyStatus(endpoint).then((status) => {
            if (current) setKeyStatus({ endpoint, status });
        });
        return () => { current = false; };
    }, [endpoint, keyRevision]);
    const currentKeyStatus = keyStatus?.endpoint === ai.endpoint ? keyStatus.status : undefined;
    const keySaved = currentKeyStatus === "approved";
    const keyNeedsApproval = currentKeyStatus === "unbound" || currentKeyStatus === "otherEndpoint";
    // The key field is only persisted when the user actually edits it, so opening
    // Settings and leaving without touching the key never clears a saved one.
    const keyTouchedRef = useRef(false);

    // Adopt a setting that changed underneath us (the JSON view, or an edit made in
    // another editor), but ONLY for a field the user is not currently editing.
    //
    // The naive version re-seeded both fields whenever either changed, so an external
    // change to ai.model wiped an endpoint the user had typed and not yet committed.
    // A field is "being edited" when the draft has drifted from the setting we last
    // saw, so that is what is compared against.
    const seen = useRef({ endpoint, model });
    useEffect(() => {
        setAi((prev) => {
            const next = { ...prev };
            if (prev.endpoint === seen.current.endpoint) next.endpoint = endpoint;
            if (prev.model === seen.current.model) next.model = model;
            seen.current = { endpoint, model };
            return next;
        });
    }, [endpoint, model]);

    const aiEndpointInvalid = ai.endpoint.length > 0 && !isValidEndpoint(ai.endpoint);
    const aiConfigured = !!ai.endpoint && !aiEndpointInvalid && !!ai.model;
    // Rust will not attach a saved key to a plain-http request for another
    // machine, so say so here rather than let the request fail without a reason.
    // A key typed but not yet committed counts: it is about to be saved.
    const storedKeyExists = keyStatus?.status === "approved" || keyStatus?.status === "unbound" || keyStatus?.status === "otherEndpoint";
    const aiKeyOverPlainHttp = (storedKeyExists || ai.apiKey.length > 0) && isPlainHttpToRemoteHost(ai.endpoint);

    // Connection-test state for the "Test connection" button (AI-04).
    const [aiTest, setAiTest] = useState<{ state: "idle" | "testing" | "ok" | "error"; msg?: string }>({ state: "idle" });

    /** Type into a field. Nothing is persisted yet; commitAi (on blur/unmount)
     *  writes the endpoint, model, and (if edited) the key. */
    const updateAi = (patch: Partial<typeof ai>) => {
        const next = { ...aiRef.current, ...patch };
        aiRef.current = next;
        setAi(next);
        setAiTest({ state: "idle" });
        setKeyError("");
        if (patch.apiKey !== undefined) keyTouchedRef.current = true;
    };

    // The draft, readable from callbacks that were created before the latest render.
    const aiRef = useRef(ai);
    aiRef.current = ai;

    const writeKey = useCallback((action: () => Promise<void>, writtenKey?: string) => {
        setKeyBusy(true);
        setKeyError("");
        const previous = keyWriteRef.current;
        const write = (async () => {
            if (previous) await previous;
            try {
                await action();
                if (writtenKey !== undefined && aiRef.current.apiKey === writtenKey && !keyTouchedRef.current) {
                    aiRef.current = { ...aiRef.current, apiKey: "" };
                    setAi((draft) => draft.apiKey === writtenKey ? { ...draft, apiKey: "" } : draft);
                }
                onAiKeyChange?.();
                setKeyRevision((n) => n + 1);
                return true;
            } catch (err) {
                const message = typeof err === "string" ? err : err instanceof Error ? err.message : "Could not save the AI API key.";
                if (writtenKey && aiRef.current.apiKey === writtenKey) keyTouchedRef.current = true;
                setKeyError(message);
                onAiKeyError?.(message);
                return false;
            }
        })();
        keyWriteRef.current = write;
        void write.then(() => {
            if (keyWriteRef.current !== write) return;
            keyWriteRef.current = null;
            setKeyBusy(false);
        });
        return write;
    }, [onAiKeyChange, onAiKeyError]);

    /** Commit a valid address and any new credential. Clearing a saved credential
     * uses the separate Clear saved key action. */
    const commitAi = useCallback(() => {
        const draft = aiRef.current;
        if (draft.endpoint !== endpoint && (!draft.endpoint || isValidEndpoint(draft.endpoint))) {
            setEndpoint(draft.endpoint);
        }
        if (draft.model !== model) setModel(draft.model);
        if (keyTouchedRef.current && draft.apiKey) {
            if (!isValidEndpoint(draft.endpoint)) {
                setKeyError("Enter a valid service address to save this key.");
                return Promise.resolve(false);
            }
            keyTouchedRef.current = false;
            return writeKey(() => setAIKey(draft.apiKey, draft.endpoint), draft.apiKey);
        }
        return keyWriteRef.current ?? Promise.resolve(true);
    }, [endpoint, model, setEndpoint, setModel, writeKey]);

    // Derived, not stored: the provider pill is whichever preset the current
    // endpoint equals, so hand-edited endpoints simply select nothing.
    const activeProvider = matchProvider(ai.endpoint);
    // Fills endpoint + default model; the key is deliberately left alone so
    // re-picking a provider never wipes a pasted key.
    const applyProvider = (p: AIProvider) => {
        updateAi({ endpoint: p.endpoint, model: p.defaultModel });
        setEndpoint(p.endpoint);
        setModel(p.defaultModel);
    };

    const testAIConnection = async () => {
        // Persist a freshly typed endpoint/model/key first: the request reads the
        // key from the keychain (Rust side), so an uncommitted one would be tested
        // against the previously saved value.
        const { endpoint: testedEndpoint, model: testedModel } = aiRef.current;
        setAiTest({ state: "testing" });
        try {
            if (!await commitAi()) {
                setAiTest({ state: "idle" });
                return;
            }
            if (aiRef.current.endpoint !== testedEndpoint || aiRef.current.model !== testedModel) return;
            await runAIAction("continue", "Reply with: OK", { endpoint: testedEndpoint, model: testedModel });
            setAiTest({ state: "ok" });
        } catch (e) {
            setAiTest({ state: "error", msg: (e as Error).message });
        }
    };


    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                requestClose();
            }
        };
        document.addEventListener("keydown", onKey);
        const detach = attachFocusTrap(dialogRef.current);
        return () => {
            document.removeEventListener("keydown", onKey);
            detach();
        };
    }, [isOpen, requestClose]);

    // Commit the AI fields when this component goes away.
    //
    // On UNMOUNT, not on an isOpen transition. App renders the modal as
    // `{showSettings && <SettingsModal isOpen={showSettings} .../>}`, so isOpen is
    // true for the whole life of the component and false never renders: it unmounts
    // instead. The old effect guarded with `if (isOpen) return`, which therefore
    // returned every single time and committed nothing, ever.
    //
    // That mattered on the keyboard path. Escape is a document-level keydown, so it
    // never blurs the focused input, and React does not fire blur on unmount: type an
    // endpoint, press Escape, and the edit was silently gone. (The X and the backdrop
    // got away with it, because a mousedown moves focus and fires blur first.)
    const commitRef = useRef(commitAi);
    commitRef.current = commitAi;
    useEffect(() => () => { commitRef.current(); }, []);

    if (!isOpen) return null;

    const matches = (text: string) => !filter || text.toLowerCase().includes(filter.toLowerCase());

    // Whether the Appearance row group has anything left to show. Without this a
    // filter matching only "theme" would leave an empty bordered box under the
    // grid, which reads as a rendering fault rather than as a narrowed list.
    //
    // Each guard string must be at least as wide as the row's own label, because
    // `matches` asks whether the guard CONTAINS what you typed. "size" was
    // narrower than the row it guards, so typing "font" showed Font and Custom
    // font and hid Font size, and typing the row's actual name hid all four.
    const appearanceRowsShown =
        matches("font") || matches("custom font") || matches("font size") || matches("reader width");

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center" role="dialog" aria-modal="true" aria-label="Settings">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={requestClose} aria-hidden="true" />

            <div
                ref={dialogRef}
                className="relative z-10 w-[820px] max-w-[95vw] h-[600px] max-h-[90vh] flex bg-[var(--bg-primary)] border border-[var(--border)] rounded-[var(--radius-lg)] shadow-2xl overflow-hidden animate-fade-in"
            >
                {confirmClose && (
                    <div role="alertdialog" aria-label="Unsaved settings" className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 px-4 py-3 border-t border-[var(--border)] bg-[var(--bg-secondary)]">
                        <span className="text-[12px] text-[var(--text-primary)]">
                            settings.json has unsaved changes.
                        </span>
                        <span className="flex gap-2 shrink-0">
                            <button type="button" onClick={() => setConfirmClose(false)}
                                className="px-2.5 py-1 text-[12px] rounded-[var(--radius-sm)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
                                Cancel
                            </button>
                            <button type="button" onClick={discardAndClose}
                                className="px-2.5 py-1 text-[12px] rounded-[var(--radius-sm)] border border-[var(--border)] text-[var(--danger-text)] hover:bg-[var(--bg-hover)]">
                                Discard
                            </button>
                            <button type="button" onClick={() => void saveAndClose()}
                                className="px-2.5 py-1 text-[12px] rounded-[var(--radius-sm)] bg-[var(--accent)] text-[var(--accent-text)]">
                                Save
                            </button>
                        </span>
                    </div>
                )}

                {/* Sidebar — narrower below `sm` so the content pane keeps a
                    usable width when the 95vw modal shrinks on small screens. */}
                {!jsonMode && (
                <aside className="w-36 sm:w-48 shrink-0 bg-[var(--bg-secondary)] border-r border-[var(--border)] flex flex-col">
                    <div className="px-4 py-3 border-b border-[var(--border)]">
                        <input
                            type="text"
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                            placeholder="Search…"
                            aria-label="Search settings"
                            className="w-full px-2 py-1 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded-[var(--radius-md)] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                        />
                    </div>
                    <nav className="flex-1 py-2">
                        {sections.map((s) => (
                            <button
                                key={s.id}
                                onClick={() => setSection(s.id)}
                                className={`w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors ${section === s.id
                                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                                    }`}
                            >
                                <span className="material-symbols-outlined text-[18px]">{s.icon}</span>
                                {s.label}
                            </button>
                        ))}
                    </nav>
                </aside>
                )}

                {/* Body */}
                <div className="flex-1 flex flex-col min-w-0">
                    <header className="flex items-center justify-between px-6 py-3 border-b border-[var(--border)]">
                        <h2 className="text-base font-semibold text-[var(--text-primary)]">
                            {jsonMode ? "settings.json" : sections.find((s) => s.id === section)?.label ?? "Settings"}
                        </h2>
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => void reveal()}
                                aria-label="Show settings.json in the file manager"
                                title="Show settings.json in the file manager"
                                className="w-7 h-7 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors"
                            >
                                <span className="material-symbols-outlined text-[18px]">folder_open</span>
                            </button>
                            <button
                                onClick={() => (jsonMode ? leaveJsonMode() : setJsonMode(true))}
                                aria-pressed={jsonMode}
                                aria-label={jsonMode ? "Edit settings in the grouped view" : "Edit settings.json directly"}
                                title={jsonMode ? "Back to the grouped settings" : "Edit settings.json directly"}
                                className={`w-7 h-7 rounded-[var(--radius-sm)] flex items-center justify-center transition-colors font-mono text-[13px] ${jsonMode
                                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)] ring-1 ring-[var(--focus-ring)]"
                                    : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    }`}
                            >
                                {"{ }"}
                            </button>
                            <button onClick={requestClose} aria-label="Close settings" className="w-7 h-7 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors">
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>
                    </header>

                    {/* A file that does not parse is the one thing the grouped panes
                        cannot tell you about: they would just show defaults and look
                        fine, while the app quietly ignored the user's real file. */}
                    {settingsError && !jsonMode && (
                        <div role="alert" className="flex items-center justify-between gap-3 px-6 py-2 text-[12px] border-b border-[var(--border)] bg-[var(--bg-secondary)]">
                            <span className="text-[var(--danger-text)] min-w-0 truncate">
                                settings.json has an error ({settingsError}), so these are the defaults. Your file has not been changed.
                            </span>
                            <button
                                type="button"
                                onClick={() => setJsonMode(true)}
                                className="shrink-0 px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                            >
                                Fix it
                            </button>
                        </div>
                    )}

                    {jsonMode ? (
                        <div className="flex-1 min-h-0 px-6 py-4">
                            <Suspense fallback={<div className="text-sm text-[var(--text-secondary)]">Loading…</div>}>
                                <SettingsJsonEditor ref={jsonRef} onDone={leaveJsonMode} onDirtyChange={onJsonDirty} />
                            </Suspense>
                        </div>
                    ) : (
                    <div className="flex-1 overflow-y-auto px-6 py-4 space-y-6">
                        {section === "appearance" && (
                            <>
                                {matches("theme") && (
                                    <section>
                                        {/* "Open the themes folder" rides the heading rather than
                                            floating below the grid. It is an affordance about the
                                            theme LIST, so on the list's own header it reads as
                                            attached to something; down there it owned nothing and
                                            still spent a full section gap saying so. */}
                                        <div className="flex items-baseline justify-between gap-3 mb-2">
                                            <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Theme</h3>
                                            <button
                                                type="button"
                                                onClick={() => void revealThemes()}
                                                className="shrink-0 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                                            >
                                                Open the themes folder
                                            </button>
                                        </div>
                                        {/* The tile is a ROW, not a card: a 20px chip and the name
                                            beside it, 40px tall. It was a 48px chip stacked over a
                                            centered label in a 94px card, which is a 2:1 ratio of
                                            padding to content, and that one number was what made
                                            this pane 1000px long. Ten built-ins now occupy 132px
                                            instead of 268, which is what lets Font size and Reader
                                            width sit above the fold at all. A theme is legible from
                                            20px of it: appearanceOptions.ts picks the ACCENT as the
                                            second tone precisely because that is the tone that names
                                            a theme on sight, and 48px did not do that job four times
                                            better than 20px does.

                                            Card-height also used to depend on the theme list, since
                                            a name that wrapped to two lines stretched its whole grid
                                            row. Truncating in one line makes the geometry fixed.

                                            The grid still SCROLLS and is still capped rather than
                                            left to the content: the list is ten built-ins plus
                                            however many themes the user has written, which is
                                            unbounded. The cap is derived from the budget, not
                                            picked: 519px of visible pane, less the heading, the
                                            section gap and the 283px row group below, leaves 184 —
                                            four rows of tiles. Ten built-ins do not scroll, and six
                                            user themes fit before any do.

                                            p-1 is not decoration: the selected tile wears a ring-2
                                            drawn OUTSIDE its border box, and an overflow container
                                            clips it flush at the edges. The padding gives the ring
                                            somewhere to land.

                                            auto-fill, not a fixed column count: a fixed grid-cols-4
                                            left the 5th theme stranded alone on its own row. */}
                                        <div className="max-h-[min(184px,26vh)] overflow-y-auto p-1 -m-1">
                                        <div className="grid [grid-template-columns:repeat(auto-fill,minmax(132px,1fr))] gap-1.5">
                                            {[
                                                ...themes,
                                                // The user's own, with a swatch built from the theme
                                                // itself. A literal could not have done that, which is
                                                // why the built-ins' swatches are derived too. Same pair
                                                // as THEMES uses (page, accent), or a user's theme would
                                                // be the one swatch in the grid drawn to a different rule.
                                                ...userThemes.map((u) => {
                                                    const tokens = resolveTheme(u.id, userThemes);
                                                    return {
                                                        id: u.id,
                                                        name: u.name,
                                                        colors: [tokens["--bg-primary"], tokens["--accent"]] as [string, string],
                                                    };
                                                }),
                                            ].map((t) => (
                                                <button
                                                    key={t.id}
                                                    ref={theme === t.id ? selectedThemeRef : undefined}
                                                    onClick={() => setTheme(t.id)}
                                                    // The ring is the only thing that said which
                                                    // theme was active, and a ring is not exposed
                                                    // to anything: a screen reader heard eleven
                                                    // identical "Nord, button" with no way to tell
                                                    // which one was on. The font cards next door
                                                    // already carried aria-pressed, so this was an
                                                    // inconsistency as well as a defect.
                                                    aria-pressed={theme === t.id}
                                                    className={`h-10 px-2 flex items-center gap-2 rounded-[var(--radius-md)] transition-all ${theme === t.id
                                                        ? "ring-2 ring-[var(--focus-ring)] bg-[var(--bg-hover)]"
                                                        : "hover:bg-[var(--bg-hover)]"
                                                        }`}
                                                    title={t.name}
                                                >
                                                    <ThemeSwatch colors={t.colors} />
                                                    <span className="min-w-0 truncate text-[11px] text-[var(--text-primary)]">{t.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                        </div>
                                    </section>
                                )}
                                {themeProblems.length > 0 && (
                                    <div role="status" className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] text-[var(--text-secondary)] space-y-0.5">
                                        {themeProblems.map((p, i) => (
                                            <div key={i}>
                                                <span className="font-mono text-[var(--text-primary)]">{p.id}</span>: {p.message}
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {/* One divided group, the same pattern the Editor and Files
                                    panes use. It replaces four <section>s that each carried
                                    an <h3>, a control and a paragraph of help, which is what
                                    put Reader width ~900px down a 519px pane.

                                    NO overflow-hidden, unlike the Editor group. That class is
                                    there to clip the row backgrounds at the rounded corners,
                                    and these rows hold controls that open absolutely
                                    positioned listboxes: it would clip them exactly as the
                                    gear panel's own scroll guard once did (see the note in
                                    SettingsMenu.tsx). Nothing here paints to the corners, so
                                    there is nothing to clip anyway. */}
                                {appearanceRowsShown && (
                                    <div className="rounded-[var(--radius-lg)] border border-[var(--border)] divide-y divide-[var(--border-subtle)]">
                                        {matches("font") && (
                                            <ControlRow
                                                label="Font"
                                                description="Body font for the reader and the editor."
                                            >
                                                {({ labelId, descriptionId }) => (
                                                    <Select
                                                        labelledBy={labelId}
                                                        describedBy={descriptionId}
                                                        value={font}
                                                        // Includes the user's own family when they
                                                        // have typed one below, tagged "Custom", so
                                                        // the two rows visibly refer to each other
                                                        // and clearing the field visibly reverts
                                                        // this one. The old copy said so in prose.
                                                        options={fontOptionsFor(font)}
                                                        onChange={setFont}
                                                    />
                                                )}
                                            </ControlRow>
                                        )}
                                        {matches("custom font") && (
                                            <ControlRow
                                                label="Custom font"
                                                description="Any font installed on this machine, named as a CSS family. If it renders in the fallback face, the name did not resolve."
                                                // The one row of the four whose control is a plain
                                                // <input>, so it is the one that can have the
                                                // click-to-focus target a native form row gives you.
                                                labelable
                                            >
                                                {({ descriptionId, controlId }) => (
                                                    <input
                                                        id={controlId}
                                                        type="text"
                                                        value={isBundledFont(font) ? "" : font}
                                                        onChange={(e) => setFont(e.target.value.trim() || FONTS[0].id)}
                                                        placeholder="Iosevka, monospace"
                                                        aria-describedby={descriptionId}
                                                        spellCheck={false}
                                                        // Previews itself in the face being named, which is the
                                                        // only feedback that tells you whether the font is
                                                        // actually installed: a name the system cannot resolve
                                                        // simply renders in the fallback.
                                                        style={{ fontFamily: isBundledFont(font) ? undefined : fontStack(font) }}
                                                        className="w-full h-9 px-3 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded-[var(--radius-md)] text-[var(--text-primary)] outline-none focus:border-[var(--focus-ring)]"
                                                    />
                                                )}
                                            </ControlRow>
                                        )}
                                        {matches("font size") && (
                                            <ControlRow
                                                label="Font size"
                                                description="Headings, line height and the editor scale with it."
                                                reserveBelow
                                            >
                                                {({ labelId, descriptionId }) => (
                                                    <FontSizeField
                                                        labelledBy={labelId}
                                                        describedBy={descriptionId}
                                                        value={fontSize}
                                                        onChange={setFontSize}
                                                    />
                                                )}
                                            </ControlRow>
                                        )}
                                        {matches("reader width") && (
                                            <ControlRow
                                                label="Reader width"
                                                description="Width of the prose column. Code blocks and tables extend wider so they are not clipped."
                                            >
                                                {({ labelId, descriptionId }) => (
                                                    <Select
                                                        labelledBy={labelId}
                                                        describedBy={descriptionId}
                                                        value={readerWidth}
                                                        options={READER_WIDTH_OPTIONS}
                                                        onChange={setReaderWidth}
                                                    />
                                                )}
                                            </ControlRow>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        {section === "editor" && (
                            <div className="rounded-[var(--radius-lg)] border border-[var(--border)] divide-y divide-[var(--border-subtle)] overflow-hidden">
                                {matches("typewriter") && (
                                    <ToggleRow label="Typewriter mode" description="Keep caret vertically centered" checked={typewriter}
                                        onChange={setTypewriter} />
                                )}
                                {matches("toolbar") && (
                                    <ToggleRow label="Show formatting toolbar" description="Toolbar above the editor" checked={toolbar}
                                        onChange={setToolbar} />
                                )}
                                {matches("word wrap") && (
                                    <ToggleRow label="Word wrap" description="Wrap long lines instead of horizontal scroll" checked={wordWrap}
                                        onChange={setWordWrap} />
                                )}
                                {matches("minimap") && (
                                    <ToggleRow label="Minimap" description="Show a document overview in the editor's right margin" checked={minimap}
                                        onChange={setMinimap} />
                                )}
                                {matches("reader minimap") && (
                                    <ToggleRow label="Reader minimap" description="Show a floating document overview in the upper-right corner of Reader mode" checked={readerMinimap}
                                        onChange={setReaderMinimap} />
                                )}
                                {matches("spell check") && (
                                    <ToggleRow label="Spell check" description="Underline misspelled words while you type" checked={spellCheck}
                                        onChange={setSpellCheck} />
                                )}
                                {matches("autosave") && (
                                    <ToggleRow label="Autosave" description="Save automatically a moment after you stop typing" checked={autoSave}
                                        onChange={setAutoSave} />
                                )}
                                {matches("open files in reader mode") && (
                                    // No window event: App reads the flag live at each
                                    // file open (same pattern as toggle-ai-panel).
                                    <ToggleRow label="Open files in reader mode" description="Every file opens read-first; editing stays one click away" checked={openInReader}
                                        onChange={setOpenInReader} />
                                )}
                                {matches("version history snapshots") && (
                                    <ToggleRow label="Version history" description="Snapshot each file as you save it (Ctrl+Shift+H to browse)" checked={history}
                                        onChange={setHistory} />
                                )}
                                {history && matches("version history snapshots limit") && (
                                    <NumberRow
                                        settingKey="files.historyLimit"
                                        label="Snapshots kept"
                                        description="Per file. The oldest are dropped past this."
                                        value={historyLimit}
                                        onChange={setHistoryLimit}
                                        suffix="snapshots"
                                    />
                                )}
                                {history && matches("version history snapshots interval") && (
                                    <NumberRow
                                        settingKey="files.historyInterval"
                                        label="Snapshot interval"
                                        description="A save within this window replaces the last snapshot instead of adding one."
                                        value={historyInterval}
                                        onChange={setHistoryInterval}
                                        suffix="seconds"
                                    />
                                )}
                            </div>
                        )}

                        {section === "ai" && (
                            <>
                                <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden">
                                    <ToggleRow label="Enable AI" description="Show the AI button and assistant in the editor" checked={aiEnabled}
                                        onChange={setAiEnabled} />
                                </div>
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-sm text-[var(--text-secondary)]">
                                        Configure an OpenAI-compatible endpoint to enable inline AI assist
                                        (Rewrite / Shorten / Expand / Continue / Translate). Open it in the editor
                                        with <kbd className="px-1 font-mono rounded border border-[var(--border)] bg-[var(--bg-input)]">{AI_SHORTCUT}</kbd>,
                                        the <span className="material-symbols-outlined text-[14px] align-middle">auto_awesome</span> toolbar button,
                                        or the command palette.
                                    </p>
                                    <span
                                        className={`shrink-0 px-2 py-0.5 rounded-[var(--radius-pill)] text-[11px] font-medium border ${aiEndpointInvalid
                                            ? "text-[var(--danger)] border-[var(--danger)]"
                                            : aiConfigured
                                                ? "text-[var(--status-saved)] border-[var(--status-saved)]"
                                                : "text-[var(--status-unsaved)] border-[var(--status-unsaved)]"
                                            }`}
                                    >
                                        {aiEndpointInvalid ? "Invalid endpoint" : aiConfigured ? "Ready" : "Not configured"}
                                    </span>
                                </div>
                                <div className="space-y-3">
                                    <div>
                                        <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Provider</span>
                                        <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="AI provider presets">
                                            {AI_PROVIDERS.map((p) => {
                                                const active = activeProvider?.id === p.id;
                                                return (
                                                    <button
                                                        key={p.id}
                                                        type="button"
                                                        onClick={() => applyProvider(p)}
                                                        aria-pressed={active}
                                                        className={`px-3 py-1.5 text-sm rounded-[var(--radius-md)] border transition-colors ${active
                                                            ? "bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)]"
                                                            : "border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"}`}
                                                    >
                                                        {p.name}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        <span className="block mt-1 text-[11px] text-[var(--text-secondary)]">
                                            Pick a provider to fill in the endpoint and model; then just paste your API key.
                                            Any other OpenAI-compatible endpoint works too, entered below.
                                        </span>
                                    </div>
                                    <label className="block">
                                        <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Endpoint URL</span>
                                        <input
                                            type="url"
                                            value={ai.endpoint}
                                            onChange={(e) => updateAi({ endpoint: e.target.value })}
                                            onBlur={commitAi}
                                            placeholder="https://api.openai.com/v1/chat/completions"
                                            aria-invalid={aiEndpointInvalid}
                                            className={`mt-1 w-full px-3 py-2 text-sm bg-[var(--bg-input)] border rounded-[var(--radius-md)] text-[var(--text-primary)] outline-none font-mono ${aiEndpointInvalid ? "border-[var(--danger)] focus:border-[var(--danger)]" : "border-[var(--border)] focus:border-[var(--accent)]"}`}
                                        />
                                        {aiEndpointInvalid && (
                                            <span className="block mt-1 text-[11px] text-[var(--danger)]">Must be a valid http:// or https:// URL.</span>
                                        )}
                                        {aiKeyOverPlainHttp && (
                                            <span role="status" className="block mt-1 text-[11px] text-[var(--danger-text)]">
                                                A saved API key requires HTTPS for this address. Keyless requests can use HTTP.
                                            </span>
                                        )}
                                    </label>
                                    <label className="block">
                                        <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Model</span>
                                        <input
                                            type="text"
                                            value={ai.model}
                                            onChange={(e) => updateAi({ model: e.target.value })}
                                            onBlur={commitAi}
                                            placeholder="gpt-4o-mini, claude-haiku-4-5, llama3, …"
                                            className="mt-1 w-full px-3 py-2 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded-[var(--radius-md)] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] font-mono"
                                        />
                                    </label>
                                    <label className="block">
                                        <span className="flex items-center justify-between">
                                            <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">API key</span>
                                            <span className={`text-[11px] ${keySaved ? "text-[var(--status-saved)]" : "text-[var(--text-secondary)]"}`}>
                                                {keySaved ? "A key is saved for this address" : keyNeedsApproval ? "Saved key disconnected" : currentKeyStatus === "unavailable" ? "Keychain unavailable" : currentKeyStatus === "missing" ? "No key saved" : "Checking keychain…"}
                                            </span>
                                        </span>
                                        {/* Write-only: the stored key is unreadable from the webview, so the
                                            field starts empty. When one is saved it shows a masked placeholder;
                                            typing a new key replaces it. */}
                                        <input
                                            type="password"
                                            value={ai.apiKey}
                                            onChange={(e) => updateAi({ apiKey: e.target.value })}
                                            onBlur={commitAi}
                                            autoComplete="off"
                                            spellCheck={false}
                                            placeholder={keySaved ? "••••••••" : activeProvider?.keyOptional ? "(not needed for this provider)" : activeProvider ? `paste your ${activeProvider.name} API key` : "(optional for local providers)"}
                                            className="mt-1 w-full px-3 py-2 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded-[var(--radius-md)] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] font-mono"
                                        />
                                        {activeProvider && (
                                            <span className="block mt-1 text-[11px] text-[var(--text-secondary)]">{activeProvider.keyHint}</span>
                                        )}
                                    </label>
                                    {keyNeedsApproval && (
                                        <p className="text-xs text-[var(--text-secondary)]">Check the full service address above before connecting the saved key.</p>
                                    )}
                                    {(keySaved || keyNeedsApproval) && (
                                        <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
                                            {keyNeedsApproval && (
                                                <button type="button" disabled={!aiConfigured || keyBusy || isPlainHttpToRemoteHost(ai.endpoint)}
                                                    className="underline disabled:opacity-50" onClick={() => void writeKey(() => approveAIKey(ai.endpoint))}>
                                                    Use previous key here
                                                </button>
                                            )}
                                            <button type="button" disabled={keyBusy} className="underline disabled:opacity-50"
                                                onClick={() => void writeKey(() => setAIKey("", ai.endpoint))}>
                                                Clear saved key
                                            </button>
                                        </div>
                                    )}
                                    {keyError && <p role="alert" className="text-xs text-[var(--danger-text)]">{keyError}</p>}
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            onClick={testAIConnection}
                                            disabled={!aiConfigured || keyBusy || aiTest.state === "testing"}
                                            className="px-3 py-1.5 text-sm rounded-[var(--radius-md)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors"
                                        >
                                            {aiTest.state === "testing" ? "Testing…" : "Test connection"}
                                        </button>
                                        {aiTest.state === "ok" && (
                                            <span className="text-[12px] text-[var(--status-saved)]">✓ Connection OK</span>
                                        )}
                                        {aiTest.state === "error" && (
                                            <span className="text-[12px] text-[var(--danger)] truncate" title={aiTest.msg}>{aiTest.msg}</span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                                        <strong>Privacy:</strong> each message in the AI panel sends the <strong>whole open document</strong>, your
                                        selection, and the recent chat history to the endpoint you configure above. The selection bubble's actions send only
                                        the selected text. Over https that traffic is encrypted in transit, but the provider still receives all of it; a plain
                                        http:// endpoint sends it unencrypted.
                                        For private notes, use a local provider (e.g. Ollama at <code>http://localhost:11434/v1/chat/completions</code>) so nothing leaves your machine.
                                        The API key is stored in your operating system's keychain (Windows Credential Manager, macOS Keychain, or Linux Secret Service), not in plaintext.
                                    </p>
                                </div>
                            </>
                        )}

                        {section === "about" && (
                            <div className="text-sm text-[var(--text-secondary)] space-y-2">
                                <div className="flex items-center gap-3">
                                    <img src="/icon.svg" alt="Dumont" className="w-10 h-10" />
                                    <div>
                                        <div className="text-[var(--text-primary)] font-semibold">Dumont</div>
                                        <div className="text-[11px]">A minimal markdown editor</div>
                                        <div className="text-[11px] font-mono text-[var(--text-secondary)] mt-0.5">
                                            Version {version}
                                        </div>
                                    </div>
                                </div>
                                <p>Built with Tauri + React + TypeScript.</p>
                                <p>Press <kbd className="px-1 font-mono rounded border border-[var(--border)] bg-[var(--bg-input)]">?</kbd> to view all keyboard shortcuts.</p>
                            </div>
                        )}
                    </div>
                    )}
                </div>
            </div>
        </div>
    );
}
