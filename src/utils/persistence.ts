/**
 * localStorage-backed persistence for app STATE across sessions: open tabs, the
 * recent-file list, the last file, the view mode, the split ratio.
 *
 * SETTINGS do not live here. They are in settings.json (see src/settings/), which
 * the user can read, edit and keep in version control. What is left here is the
 * stuff that would be noise in a config file and meaningless on another machine.
 *
 * There is no migration from an earlier key prefix, and no migration into
 * settings.json: Dumont starts from a clean slate, with no installed base to
 * carry forward.
 */

const KEY_RECENT_FILES = "dumont:recentFiles";
const KEY_LAST_FILE = "dumont:lastFile";
const KEY_VIEW_MODE = "dumont:viewMode";
const KEY_SPLIT_RATIO = "dumont:splitRatio";

// Multi-file/tab workflows make 10 feel tight; 25 keeps the palette's recents
// useful without unbounded growth.
const MAX_RECENT = 25;

const safeGet = <T>(key: string, fallback: T): T => {
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
        return fallback;
    }
};

const safeSet = (key: string, value: unknown): void => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {/* storage may be full / disabled */}
};

export interface RecentFile {
    path: string;
    name: string;
    openedAt: number;
}

export const getRecentFiles = (): RecentFile[] => safeGet<RecentFile[]>(KEY_RECENT_FILES, []);

export const addRecentFile = (path: string, name: string): RecentFile[] => {
    const list = getRecentFiles().filter((f) => f.path !== path);
    list.unshift({ path, name, openedAt: Date.now() });
    const trimmed = list.slice(0, MAX_RECENT);
    safeSet(KEY_RECENT_FILES, trimmed);
    return trimmed;
};

export const removeRecentFile = (path: string): RecentFile[] => {
    const list = getRecentFiles().filter((f) => f.path !== path);
    safeSet(KEY_RECENT_FILES, list);
    return list;
};

export const clearRecentFiles = (): void => safeSet(KEY_RECENT_FILES, []);

export const getLastFile = (): string | null => safeGet<string | null>(KEY_LAST_FILE, null);
export const setLastFile = (path: string | null): void => safeSet(KEY_LAST_FILE, path);

// Full multi-tab session, so a relaunch reopens every tab the user had — not
// just the single last file. Only files with a path are stored (untitled
// buffers have no content persisted here); `activeIndex` points into `tabs`.
// getLastFile stays as a migration fallback for sessions saved before this. TABS-07.
const KEY_SESSION = "dumont:session";
export interface SessionTab {
    path: string;
    /** 1-based caret/scroll line to restore. */
    cursorLine?: number;
}
export interface SessionState {
    tabs: SessionTab[];
    activeIndex: number;
}
export const getSession = (): SessionState | null => {
    const s = safeGet<SessionState | null>(KEY_SESSION, null);
    if (!s || !Array.isArray(s.tabs)) return null;
    // Defend against a malformed/hand-edited value.
    const tabs = s.tabs.filter((t): t is SessionTab => !!t && typeof t.path === "string");
    if (tabs.length === 0) return null;
    const activeIndex = Number.isInteger(s.activeIndex) ? Math.min(Math.max(0, s.activeIndex), tabs.length - 1) : 0;
    return { tabs, activeIndex };
};
export const setSession = (s: SessionState | null): void => safeSet(KEY_SESSION, s);

export const getSavedViewMode = (): "preview" | "code" | "split" =>
    safeGet<"preview" | "code" | "split">(KEY_VIEW_MODE, "preview");
export const setSavedViewMode = (m: "preview" | "code" | "split"): void => safeSet(KEY_VIEW_MODE, m);

export const getSplitRatio = (): number => {
    const r = safeGet<number>(KEY_SPLIT_RATIO, 0.5);
    return Number.isFinite(r) && r > 0.15 && r < 0.85 ? r : 0.5;
};
export const setSplitRatio = (r: number): void => safeSet(KEY_SPLIT_RATIO, r);

// The SETTINGS that used to live here (typewriter mode, the toolbar, word wrap,
// spell check, the minimap, autosave, open-in-reader, the AI switch) are in
// settings.json now. See src/settings/. Their accessors are gone rather than
// left as a second way in: two ways to read a preference is one too many, and
// the stale one wins by accident. The editor toolbar's AI sparkle did exactly
// that for a while, reading a value here that nothing wrote any more.

// Version the user chose to skip in the update popup, so we don't nag about
// it on every launch. A newer release has a different version string and
// prompts again.
const KEY_SKIPPED_UPDATE = "dumont:skippedUpdateVersion";
export const getSkippedUpdateVersion = (): string | null =>
    safeGet<string | null>(KEY_SKIPPED_UPDATE, null);
export const setSkippedUpdateVersion = (v: string): void => safeSet(KEY_SKIPPED_UPDATE, v);

const KEY_AI_API_KEY = "dumont:aiApiKey";

// AI API key now lives in the OS keychain (SECURITY-01), accessed via the
// get_ai_key / set_ai_key Tauri commands. To keep getAIKey() synchronous (it
// seeds React useState initializers), the key is mirrored into a module cache
// that initAIKey() hydrates once at startup. A localStorage fallback covers
// environments without a keychain (e.g. a headless Linux box) so AI never
// silently breaks.
let cachedAIKey = "";
let aiKeyLoaded = false;

export async function initAIKey(): Promise<void> {
    if (aiKeyLoaded) return;
    aiKeyLoaded = true;
    try {
        const { invoke } = await import("@tauri-apps/api/core");
        cachedAIKey = await invoke<string>("get_ai_key");
        // One-time migration: move any legacy plaintext key into the keychain.
        if (!cachedAIKey) {
            const legacy = safeGet<string>(KEY_AI_API_KEY, "");
            if (legacy) {
                cachedAIKey = legacy;
                try {
                    await invoke("set_ai_key", { key: legacy });
                    localStorage.removeItem(KEY_AI_API_KEY);
                } catch {/* keychain unavailable — leave the localStorage copy */}
            }
        }
    } catch {
        // No keychain available — fall back to the legacy localStorage value.
        cachedAIKey = safeGet<string>(KEY_AI_API_KEY, "");
    }
}

/**
 * The API KEY only. The endpoint and the model are settings and live in
 * settings.json; they were declared there from the start, with completion and
 * linting, while the app went on reading them from localStorage. So the JSON
 * editor happily accepted "ai.endpoint": "http://localhost:11434/..." and the AI
 * panel then called whatever localStorage held. The schema was not lying about
 * where they belong, only about where they were read from.
 *
 * The key does NOT move with them: settings.json is plaintext and a credential
 * has no business in it. It stays in the OS keychain.
 */
export const getAIKey = (): string =>
    // Prefer the hydrated keychain value; fall back to a (legacy) localStorage key
    // before initAIKey() has resolved or when no keychain is present.
    cachedAIKey || safeGet<string>(KEY_AI_API_KEY, "");

export const setAIKey = (key: string): void => {
    cachedAIKey = key;
    import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke("set_ai_key", { key }))
        .then(() => { try { localStorage.removeItem(KEY_AI_API_KEY); } catch {/* ignore */} })
        .catch(() => safeSet(KEY_AI_API_KEY, key));
};
