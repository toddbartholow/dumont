// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

import { describe, it, expect } from "vitest";
import {
    BUILTIN_THEMES,
    CODE_TOKEN_NAMES,
    CODE_TOKEN_SOURCE,
    THEME_TOKEN_NAMES,
    findTheme,
    resolveCodeTokens,
    resolveTheme,
    resolveThemeStyles,
    themeTokenNames,
    themeType,
    type ThemeDef,
} from "./index";

describe("the built-in themes", () => {
    // A theme whose id changes is a theme every settings.json naming it stops
    // finding, silently, on the next launch. The ids are part of the app's public
    // surface; the names are not.
    it("keeps the five shipped ids", () => {
        expect(BUILTIN_THEMES.map((t) => t.id)).toEqual([
            "dark",
            "light",
            "paper",
            "dracula",
            "vs2017-dark",
        ]);
    });

    // The point of the test: a token nobody defines is an element nobody styles,
    // and you find out by looking at it. Here you find out by running the suite.
    it.each(BUILTIN_THEMES.map((t) => t.id))("%s defines or inherits all 37 tokens", (id) => {
        const tokens = resolveTheme(id);
        expect(Object.keys(tokens).sort()).toEqual([...THEME_TOKEN_NAMES].sort());
        for (const name of THEME_TOKEN_NAMES) {
            expect(tokens[name], `${id} ${name}`).toMatch(/\S/);
        }
    });

    // Catches --bg-primry, which would otherwise resolve to nothing at all and
    // leave the surface it names unpainted.
    it.each(BUILTIN_THEMES.map((t) => t.id))("%s declares no unknown token", (id) => {
        const known = new Set<string>([...THEME_TOKEN_NAMES, ...CODE_TOKEN_NAMES]);
        for (const name of Object.keys(findTheme(id)!.tokens)) {
            expect(known.has(name), `${id} declares unknown token ${name}`).toBe(true);
        }
    });

    // Spot checks on the colours that were lifted out of index.css. Not every
    // value (that would just be builtin.ts typed twice), but the three that carry a
    // contrast fix and the one the export table had gone stale on.
    it("ships the accessible values, not the ones they replaced", () => {
        expect(resolveTheme("dark")["--text-secondary"]).toBe("#8a8a8a"); // not #737373
        expect(resolveTheme("paper")["--text-muted"]).toBe("#7a7160"); // not #9a8f7a
        expect(resolveTheme("vs2017-dark")["--text-secondary"]).toBe("#b0b0b0"); // not #9d9d9d
        expect(resolveTheme("vs2017-dark")["--focus-ring"]).toBe("#4fc1ff"); // not --accent
    });

    it("knows which OS appearance each theme answers to", () => {
        expect(themeType("dark")).toBe("dark");
        expect(themeType("paper")).toBe("light");
        expect(themeType("dracula")).toBe("dark");
        // An id nobody has follows the base rather than throwing.
        expect(themeType("no-such-theme")).toBe("dark");
    });
});

describe("resolveTheme", () => {
    it("returns the base theme for an id nobody has", () => {
        // A corrupt settings.json must not leave the app unpainted, and the schema
        // already coerces an unknown theme back to the default anyway.
        expect(resolveTheme("no-such-theme")).toEqual(resolveTheme("dark"));
    });

    it("fills in from the base, so a theme may name three tokens and mean it", () => {
        const sparse: ThemeDef = {
            id: "sparse",
            name: "Sparse",
            type: "dark",
            tokens: { "--accent": "#ff0000" },
        };
        const tokens = resolveTheme("sparse", [sparse]);
        expect(tokens["--accent"]).toBe("#ff0000");
        expect(tokens["--bg-primary"]).toBe(resolveTheme("dark")["--bg-primary"]);
        expect(Object.keys(tokens)).toHaveLength(37);
    });

    it("lets an extra theme replace a built-in by id", () => {
        const shadow: ThemeDef = {
            id: "dark",
            name: "Dark (theirs)",
            type: "dark",
            tokens: { "--bg-primary": "#000000" },
        };
        expect(resolveTheme("dark", [shadow])["--bg-primary"]).toBe("#000000");
    });

    it("strips anything that could escape the declaration it is written into", () => {
        // Token values are interpolated into a <style> block on export, so once a
        // theme can come from a user's file this is the same injection surface
        // sanitizeFontStack() closes for the font.
        const hostile: ThemeDef = {
            id: "hostile",
            name: "Hostile",
            type: "dark",
            tokens: { "--bg-primary": "#fff; } body { display: none } .x {" },
        };
        const value = resolveTheme("hostile", [hostile])["--bg-primary"];
        expect(value).not.toMatch(/[;{}]/);
        // A legitimate colour goes through untouched.
        expect(resolveTheme("dark")["--accent-hover"]).toBe("rgba(255, 255, 255, 0.9)");
    });
});

describe("extends", () => {
    const base: ThemeDef = {
        id: "child-base",
        name: "Base",
        type: "light",
        tokens: { "--bg-primary": "#111111", "--accent": "#222222", "--border": "#333333" },
    };
    const child: ThemeDef = {
        id: "child",
        name: "Child",
        type: "light",
        extends: "child-base",
        tokens: { "--accent": "#ff0000" },
    };

    it("inherits the parent's tokens and lets the child win", () => {
        const tokens = resolveTheme("child", [base, child]);
        expect(tokens["--accent"]).toBe("#ff0000"); // the child's
        expect(tokens["--bg-primary"]).toBe("#111111"); // the parent's
        expect(tokens["--border"]).toBe("#333333"); // the parent's
        // And everything neither of them mentioned still exists.
        expect(tokens["--scrollbar-thumb"]).toBe(resolveTheme("dark")["--scrollbar-thumb"]);
    });

    it("merges a chain deeper than one link", () => {
        const grandchild: ThemeDef = {
            id: "grandchild",
            name: "Grandchild",
            type: "light",
            extends: "child",
            tokens: { "--border": "#00ff00" },
        };
        const tokens = resolveTheme("grandchild", [base, child, grandchild]);
        expect(tokens["--border"]).toBe("#00ff00"); // its own
        expect(tokens["--accent"]).toBe("#ff0000"); // its parent's
        expect(tokens["--bg-primary"]).toBe("#111111"); // its grandparent's
    });

    it("inherits from the base when it names a theme nobody has", () => {
        const orphan: ThemeDef = {
            id: "orphan",
            name: "Orphan",
            type: "dark",
            extends: "no-such-theme",
            tokens: { "--accent": "#ff0000" },
        };
        const tokens = resolveTheme("orphan", [orphan]);
        expect(tokens["--accent"]).toBe("#ff0000");
        expect(tokens["--bg-primary"]).toBe(resolveTheme("dark")["--bg-primary"]);
    });

    // A hand-written theme file can say anything, including something circular. It
    // must be a broken theme, never a hung app: the chain walk stops at the repeat.
    it("does not hang on a cycle, and still resolves every token", () => {
        const a: ThemeDef = { id: "a", name: "A", type: "dark", extends: "b", tokens: { "--accent": "#aaaaaa" } };
        const b: ThemeDef = { id: "b", name: "B", type: "dark", extends: "a", tokens: { "--border": "#bbbbbb" } };

        const tokens = resolveTheme("a", [a, b]);
        expect(Object.keys(tokens)).toHaveLength(37);
        expect(tokens["--accent"]).toBe("#aaaaaa"); // a's own token still wins
        expect(tokens["--bg-primary"]).toBe(resolveTheme("dark")["--bg-primary"]);
    });

    it("does not hang on a theme that extends itself", () => {
        const self: ThemeDef = {
            id: "self",
            name: "Self",
            type: "dark",
            extends: "self",
            tokens: { "--accent": "#ff0000" },
        };
        expect(resolveTheme("self", [self])["--accent"]).toBe("#ff0000");
    });
});

describe("code-block colours", () => {
    it("derives from the theme's own syntax tokens by default", () => {
        for (const id of ["dark", "light", "paper", "dracula"]) {
            const tokens = resolveTheme(id);
            const code = resolveCodeTokens(id);
            for (const [name, source] of Object.entries(CODE_TOKEN_SOURCE)) {
                expect(code[name], `${id} ${name}`).toBe(tokens[source]);
            }
        }
    });

    // Visual Studio's C/C++ palette is what that theme IS. The generic derivation
    // would paint its function names green, which no VS user has ever seen.
    it("lets a theme keep its own palette", () => {
        const code = resolveCodeTokens("vs2017-dark");
        expect(code["--hljs-string"]).toBe("#d69d85");
        expect(code["--hljs-comment"]).toBe("#57a64a");
        expect(code["--hljs-function"]).toBe("#dcdcdc"); // plain, as in the real IDE
        expect(code["--hljs-built-in"]).toBe("#4ec9b0");
        // And it is NOT the generic mapping's answer.
        expect(code["--hljs-function"]).not.toBe(resolveTheme("vs2017-dark")["--status-saved"]);
    });

    it("gives an inherited theme its parent's palette", () => {
        const variant: ThemeDef = {
            id: "vs-variant",
            name: "VS variant",
            type: "dark",
            extends: "vs2017-dark",
            tokens: { "--accent": "#ff0000" },
        };
        expect(resolveCodeTokens("vs-variant", [variant])["--hljs-string"]).toBe("#d69d85");
    });
});

describe("the registry's shape", () => {
    it("names all 37 tokens, and no more", () => {
        expect(themeTokenNames()).toHaveLength(37);
        expect(new Set(themeTokenNames()).size).toBe(37);
    });

    it("hands out a copy, so a caller cannot edit the vocabulary", () => {
        const names = themeTokenNames();
        names.push("--nonsense");
        expect(themeTokenNames()).toHaveLength(37);
    });

    it("resolveThemeStyles is the theme tokens plus the code tokens", () => {
        const styles = resolveThemeStyles("dracula");
        expect(Object.keys(styles)).toHaveLength(37 + CODE_TOKEN_NAMES.length);
        expect(styles).toEqual({ ...resolveTheme("dracula"), ...resolveCodeTokens("dracula") });
    });
});
