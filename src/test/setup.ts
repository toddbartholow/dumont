// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

// Extends Vitest's `expect` with jest-dom matchers (toBeInTheDocument, etc.) and
// their TypeScript types. Loaded via vitest.config.ts `setupFiles`.
import { vi } from "vitest";
import "@testing-library/jest-dom/vitest";

// There is no Tauri backend under jsdom. SettingsProvider writes settings.json
// through invoke(), and a component test that toggles a setting must not fail on
// the absence of a filesystem. Individual tests still override these when they
// care about what was invoked.
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => { }) }));

// Node >= 22 ships an experimental global `localStorage` that is `undefined`
// unless the process is started with --localstorage-file — and because the
// property already exists on globalThis, it shadows the working implementation
// jsdom would otherwise provide. Every suite that touches persistence
// (ThemeContext, persistence.ts) then crashes with "Cannot read properties of
// undefined". Install a functional in-memory Storage whenever the global is
// broken.
// jsdom implements no layout, so it has no scrollIntoView. Listboxes call it to
// keep the active option in view while arrowing.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => { };
}

// jsdom ships no ResizeObserver; components that watch their own box (the
// minimap, the editor's narrow-pane guard) construct one on mount.
if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
        observe() { }
        unobserve() { }
        disconnect() { }
    } as unknown as typeof ResizeObserver;
}

if (globalThis.localStorage == null) {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
        get length() {
            return store.size;
        },
        clear: () => store.clear(),
        getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        removeItem: (key: string) => {
            store.delete(key);
        },
        setItem: (key: string, value: string) => {
            store.set(key, String(value));
        },
    };
    Object.defineProperty(globalThis, "localStorage", {
        value: memoryStorage,
        configurable: true,
        writable: true,
    });
}
