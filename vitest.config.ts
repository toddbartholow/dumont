/// <reference types="vitest/config" />
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";

// Standalone test config so Vitest's options/types never leak into the Tauri +
// Vite production build (vite.config.ts). Vitest uses this file in preference to
// vite.config.ts when present. QUALITY-01.
export default defineConfig({
    plugins: [react()],
    // Mirrors vite.config.ts — appVersion.ts reads this constant, so it must
    // exist under test too (there is no Tauri bridge in jsdom to fall back on).
    define: {
        __APP_VERSION__: JSON.stringify(pkg.version),
    },
    resolve: {
        // Some @codemirror/lang-* packages carry their own nested copy of
        // @codemirror/state|view; without dedupe, vitest resolves two instances
        // and EditorState.create rejects extensions built by the other copy
        // ("Unrecognized extension value"). Vite's dep pre-bundling hides this
        // in dev/build, so it only bites in tests.
        dedupe: ["@codemirror/state", "@codemirror/view", "@codemirror/language", "@codemirror/autocomplete", "@codemirror/lint"],
    },
    test: {
        environment: "jsdom",
        // Vitest normally hands node_modules to Node's resolver, which happily
        // loads the nested copies and ignores `resolve.dedupe` above — inline
        // the CodeMirror family so the deduped Vite resolution is used.
        server: { deps: { inline: [/@codemirror[\\/]/] } },
        setupFiles: ["./src/test/setup.ts"],
        include: ["src/**/*.{test,spec}.{ts,tsx}"],
        css: false,
        clearMocks: true,
        restoreMocks: true,
    },
});
