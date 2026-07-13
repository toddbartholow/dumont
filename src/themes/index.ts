// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

/**
 * The theme registry: the ONE place a theme id becomes colours.
 *
 * Three consumers, and they must never disagree:
 *   - ThemeProvider writes the resolved tokens onto <html>, which is how the app
 *     is painted (index.css is `var(--bg-primary)` all the way down).
 *   - exportUtils bakes the same record into exported HTML/PDF, which is how an
 *     export comes out looking like the app the user is staring at.
 *   - appearanceOptions/schema list the themes and their swatches.
 *
 * There used to be no such place, and the export's private copy of the colours had
 * drifted: seven stale values across four of the five themes, plus a green for code
 * function names that belonged to the dark theme and was painted on all of them.
 * Nobody noticed, because nothing in the codebase could compare the two.
 */
import { BUILTIN_THEMES } from "./builtin";
import { CODE_TOKEN_NAMES, deriveCodeTokens } from "./highlight";
import { BASE_THEME_ID, THEME_TOKEN_NAMES, type ThemeDef, type ThemeTokens } from "./types";

export { BUILTIN_THEMES } from "./builtin";
export { CODE_TOKEN_NAMES, CODE_TOKEN_SOURCE } from "./highlight";
export { BASE_THEME_ID, THEME_TOKEN_NAMES } from "./types";
export type { ThemeDef, ThemeTokens } from "./types";

/** The canonical token names, as a plain array a caller may iterate or sort. */
export function themeTokenNames(): string[] {
    return [...THEME_TOKEN_NAMES];
}

/** Look a theme up among the built-ins and any extras the caller supplies. */
export function findTheme(id: string, extra: readonly ThemeDef[] = []): ThemeDef | undefined {
    // Extras first: a user theme may deliberately replace a built-in by id.
    return extra.find((t) => t.id === id) ?? BUILTIN_THEMES.find((t) => t.id === id);
}

const BASE = BUILTIN_THEMES.find((t) => t.id === BASE_THEME_ID)!;

/**
 * Strip anything that could escape the declaration a colour is written into.
 *
 * Token values are interpolated straight into a <style> block when exporting, so
 * once themes can come from a user's file this is an injection surface, the same
 * one sanitizeFontStack() closes for the font stack. Keep the characters a colour
 * can legitimately need (hex, rgb()/hsl()/color-mix(), a named colour, var()) and
 * drop the rest; the shipped values pass through untouched.
 */
function sanitizeColor(raw: string): string {
    return raw.replace(/[^#0-9a-zA-Z(),.%\s-]/g, "").trim().slice(0, 120);
}

/**
 * Merge a theme's `extends` chain into one record, child last.
 *
 * A cycle (a -> b -> a) is a broken theme file, not a reason to hang the app: stop
 * at the repeat, and resolve what is left against the base. Same for an `extends`
 * that names a theme nobody has: inherit from the base rather than from nothing,
 * so the result is still a complete, legible theme.
 */
function mergeChain(id: string, extra: readonly ThemeDef[]): Partial<ThemeTokens> {
    const chain: ThemeDef[] = [];
    const seen = new Set<string>();

    let current = findTheme(id, extra);
    while (current && !seen.has(current.id)) {
        seen.add(current.id);
        chain.unshift(current);
        current = current.extends ? findTheme(current.extends, extra) : undefined;
    }

    // Base first, so every token exists even for a theme that names three of them.
    const merged: Partial<ThemeTokens> = { ...BASE.tokens };
    for (const def of chain) Object.assign(merged, def.tokens);
    return merged;
}

function pickTokens(merged: Partial<ThemeTokens>): ThemeTokens {
    const out: ThemeTokens = {};
    for (const name of THEME_TOKEN_NAMES) {
        // The `??` cannot fire for a well-formed theme: BASE defines all 37, and it
        // is merged in first. It fires for a BASE with a token missing, which the
        // completeness test exists to prevent.
        out[name] = sanitizeColor(merged[name] ?? "");
    }
    return out;
}

function pickCodeTokens(merged: Partial<ThemeTokens>, tokens: ThemeTokens): ThemeTokens {
    const derived = deriveCodeTokens(tokens, merged);
    const out: ThemeTokens = {};
    for (const name of CODE_TOKEN_NAMES) out[name] = sanitizeColor(derived[name] ?? "");
    return out;
}

/**
 * A theme id to its full set of colours: all 37, always, with the `extends` chain
 * merged and the child winning. An unknown id resolves to the base theme rather
 * than to a half-painted app.
 */
export function resolveTheme(id: string, extra: readonly ThemeDef[] = []): ThemeTokens {
    return pickTokens(mergeChain(id, extra));
}

/** The ten code-block colours for a theme: derived from its tokens unless it
 *  declares its own (as vs2017-dark does). See highlight.ts. */
export function resolveCodeTokens(id: string, extra: readonly ThemeDef[] = []): ThemeTokens {
    const merged = mergeChain(id, extra);
    return pickCodeTokens(merged, pickTokens(merged));
}

/**
 * Every custom property the app writes onto <html> for a theme.
 *
 * ThemeProvider applies this record and the export bakes it. Both call THIS
 * function: that is the whole point of the refactor, and parity.test.tsx fails if
 * either one starts computing its colours some other way.
 */
export function resolveThemeStyles(id: string, extra: readonly ThemeDef[] = []): ThemeTokens {
    const merged = mergeChain(id, extra);
    const tokens = pickTokens(merged);
    return { ...tokens, ...pickCodeTokens(merged, tokens) };
}

/** Which OS appearance a theme answers to. Unknown ids follow the base. */
export function themeType(id: string, extra: readonly ThemeDef[] = []): "dark" | "light" {
    return findTheme(id, extra)?.type ?? BASE.type;
}
