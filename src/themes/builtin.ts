// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

/**
 * The five themes Dumont ships, lifted verbatim out of the [data-theme] blocks
 * that used to live in index.css. These are the shipped colours: the comments
 * that carry a contrast ratio came with the value and are the reason it is what
 * it is, so they travelled with it.
 *
 * None of them uses `extends`. They look like they could (four of them are
 * variations on "a dark editor"), but they share almost no literal values: light
 * and dark agree on exactly one of the 37 tokens. Inheriting to save a line would
 * mean a tweak to dark silently repainting Dracula. `extends` exists for a user's
 * "dark, but with a red accent", which overrides three tokens and means it.
 */
import type { ThemeDef } from "./types";

const dark: ThemeDef = {
    id: "dark",
    name: "Dark",
    type: "dark",
    tokens: {
        "--bg-primary": "#0a0a0a",
        "--bg-secondary": "#141414",
        "--bg-titlebar": "#0a0a0a",
        "--bg-editor": "#0a0a0a",
        "--bg-gutter": "#0f0f0f",
        "--bg-hover": "#1f1f1f",
        "--bg-input": "#141414",

        "--text-primary": "#ffffff",
        // #737373 was 3.89:1 on --bg-secondary, below the 4.5:1 AA floor for the
        // secondary labels it is used for.
        "--text-secondary": "#8a8a8a", // 4.77:1 on --bg-hover, 5.34:1 on --bg-secondary
        "--text-muted": "#525252",

        "--accent": "#ffffff",
        "--accent-hover": "rgba(255, 255, 255, 0.9)",
        "--focus-ring": "#ffffff", // 16.48:1 on --bg-hover
        "--accent-text": "#0a0a0a",

        "--border": "#262626",
        "--border-subtle": "#1a1a1a",

        "--code-bg": "#141414",
        "--code-text": "#a3a3a3",
        "--blockquote-bg": "rgba(20, 20, 20, 0.8)",

        "--syntax-h1": "#ffffff",
        "--syntax-h2": "#e5e5e5",
        "--syntax-h3": "#d4d4d4",
        "--syntax-link": "#a3a3a3",
        "--syntax-bold": "#ffffff",
        "--syntax-list": "#a3a3a3",
        "--syntax-number": "#a3a3a3",
        "--syntax-quote": "#737373",
        "--syntax-code": "#737373",

        "--status-saved": "#22c55e",
        "--status-unsaved": "#f59e0b",
        "--danger": "#ef4444",
        "--danger-text": "#ef4444", // 4.90:1 on --bg-secondary

        "--scrollbar-track": "#0a0a0a",
        "--scrollbar-thumb": "#262626",
        "--scrollbar-hover": "#404040",

        "--selection-bg": "#404040",
        "--selection-text": "#ffffff",
    },
};

// A soft, warm-neutral light. The faint warmth gives it a gentle character
// without drifting toward the cream Paper theme. Only the surface and border
// tokens are warmed; the text colours are the neutral greys, so the contrast
// ratios hold.
const light: ThemeDef = {
    id: "light",
    name: "Light",
    type: "light",
    tokens: {
        "--bg-primary": "#ffffff",
        "--bg-secondary": "#faf9f7",
        "--bg-titlebar": "#f4f2ee",
        "--bg-editor": "#ffffff",
        "--bg-gutter": "#faf9f7",
        "--bg-hover": "#efece8",
        "--bg-input": "#faf9f7",

        "--text-primary": "#171717",
        "--text-secondary": "#525252",
        "--text-muted": "#a3a3a3",

        "--accent": "#171717",
        "--accent-hover": "rgba(23, 23, 23, 0.9)",
        "--focus-ring": "#171717", // 15.22:1
        "--accent-text": "#ffffff",

        "--border": "#e8e4de",
        "--border-subtle": "#efece8",

        "--code-bg": "#f4f2ee",
        "--code-text": "#dc2626",
        "--blockquote-bg": "rgba(244, 242, 238, 0.8)",

        "--syntax-h1": "#171717",
        "--syntax-h2": "#262626",
        "--syntax-h3": "#404040",
        "--syntax-link": "#2563eb",
        "--syntax-bold": "#171717",
        "--syntax-list": "#525252",
        "--syntax-number": "#525252",
        "--syntax-quote": "#737373",
        "--syntax-code": "#737373",

        "--status-saved": "#16a34a",
        "--status-unsaved": "#d97706",
        "--danger": "#dc2626",
        "--danger-text": "#dc2626", // 4.59:1

        "--scrollbar-track": "#fafafa",
        "--scrollbar-thumb": "#d4d4d4",
        "--scrollbar-hover": "#a3a3a3",

        "--selection-bg": "#171717",
        "--selection-text": "#ffffff",
    },
};

const paper: ThemeDef = {
    id: "paper",
    name: "Paper",
    type: "light",
    tokens: {
        "--bg-primary": "#f5f0e6",
        "--bg-secondary": "#ebe5d8",
        "--bg-titlebar": "#e0d9cc",
        "--bg-editor": "#faf8f3",
        "--bg-gutter": "#ebe5d8",
        "--bg-hover": "#ddd6c6",
        "--bg-input": "#ebe5d8",

        "--text-primary": "#3d3d3d",
        "--text-secondary": "#5a5340",
        "--text-muted": "#7a7160", // AA on --bg-primary (~4.6:1); was #9a8f7a (~2.7:1, fail)

        "--accent": "#5c4033",
        "--accent-hover": "rgba(92, 64, 51, 0.9)",
        "--focus-ring": "#5c4033", // 6.49:1
        "--accent-text": "#faf8f3",

        "--border": "#d4cfc2",
        "--border-subtle": "#e0d9cc",

        "--code-bg": "#ebe5d8",
        "--code-text": "#8b5a2b",
        "--blockquote-bg": "rgba(235, 229, 216, 0.6)",

        "--syntax-h1": "#3d3029",
        "--syntax-h2": "#5c4033",
        "--syntax-h3": "#6b5344",
        "--syntax-link": "#2d5a7b",
        "--syntax-bold": "#5c4033",
        "--syntax-list": "#6b5344",
        "--syntax-number": "#8b5a2b",
        "--syntax-quote": "#6b6352",
        "--syntax-code": "#6b6352",

        "--status-saved": "#5a7d5a",
        "--status-unsaved": "#b8860b",
        "--danger": "#cd5c5c",
        "--danger-text": "#b03a3a", // #cd5c5c was 3.17:1 as text; this is 4.76:1

        "--scrollbar-track": "#ebe5d8",
        "--scrollbar-thumb": "#c9c0ae",
        "--scrollbar-hover": "#a69d8d",

        "--selection-bg": "#5c4033",
        "--selection-text": "#faf8f3",
    },
};

const dracula: ThemeDef = {
    id: "dracula",
    name: "Dracula",
    type: "dark",
    tokens: {
        "--bg-primary": "#282a36",
        "--bg-secondary": "#343746",
        "--bg-titlebar": "#21222c",
        "--bg-editor": "#282a36",
        "--bg-gutter": "#21222c",
        "--bg-hover": "#44475a",
        "--bg-input": "#343746",

        "--text-primary": "#f8f8f2",
        "--text-secondary": "#d6d6d6",
        "--text-muted": "#6272a4",

        "--accent": "#bd93f9",
        "--accent-hover": "#a679f7",
        "--focus-ring": "#d6bcfa", // 5.42:1 on --bg-hover. It carries ACTIVE TEXT there, so the bar is 4.5, not 3
        "--accent-text": "#282a36",

        "--border": "#44475a",
        "--border-subtle": "#3a3d4d",

        "--code-bg": "#21222c",
        "--code-text": "#f8f8f2",
        "--blockquote-bg": "rgba(68, 71, 90, 0.35)",

        "--syntax-h1": "#ff79c6",
        "--syntax-h2": "#ff79c6",
        "--syntax-h3": "#bd93f9",
        "--syntax-link": "#8be9fd",
        "--syntax-bold": "#f8f8f2",
        "--syntax-list": "#ffb86c",
        "--syntax-number": "#bd93f9",
        "--syntax-quote": "#6272a4",
        "--syntax-code": "#50fa7b",

        "--status-saved": "#50fa7b",
        "--status-unsaved": "#ffb86c",
        "--danger": "#ff5555",
        "--danger-text": "#ff7b7b", // #ff5555 was 3.75:1 as text; this is 4.70:1

        "--scrollbar-track": "#21222c",
        "--scrollbar-thumb": "#44475a",
        "--scrollbar-hover": "#6272a4",

        "--selection-bg": "#44475a",
        "--selection-text": "#f8f8f2",
    },
};

// Visual Studio 2017's dark IDE chrome with its C/C++ editor palette: keyword
// blue for headings, type teal for h3, string salmon for code, comment green for
// quotes, VS-blue accent and selection.
//
// It is the one built-in that declares its own --hljs-* colours. Those ARE the
// theme: a code block that does not look like Visual Studio is not vs2017-dark,
// however well the generic derivation would have done. All ten are spelled out,
// including the two the derivation would have produced anyway (keyword, params),
// so that a later tweak to --syntax-h2 cannot quietly repaint VS's keywords.
const vs2017Dark: ThemeDef = {
    id: "vs2017-dark",
    name: "VS 2017 Dark",
    type: "dark",
    tokens: {
        "--bg-primary": "#1e1e1e",
        "--bg-secondary": "#252526",
        "--bg-titlebar": "#2d2d30",
        "--bg-editor": "#1e1e1e",
        "--bg-gutter": "#252526",
        "--bg-hover": "#3e3e40",
        "--bg-input": "#333337",

        "--text-primary": "#dcdcdc",
        "--text-secondary": "#b0b0b0", // #9d9d9d was 3.93:1 on --bg-hover; this is 4.92:1
        "--text-muted": "#808080",

        "--accent": "#007acc",
        "--accent-hover": "#1c97ea",
        "--focus-ring": "#4fc1ff", // #007acc was 2.37:1 on --bg-hover; this is 5.29:1
        "--accent-text": "#ffffff",

        "--border": "#3f3f46",
        "--border-subtle": "#2d2d30",

        "--code-bg": "#252526",
        "--code-text": "#d69d85",
        "--blockquote-bg": "rgba(37, 37, 38, 0.8)",

        "--syntax-h1": "#569cd6",
        "--syntax-h2": "#569cd6",
        "--syntax-h3": "#4ec9b0",
        "--syntax-link": "#9cdcfe",
        "--syntax-bold": "#dcdcdc",
        "--syntax-list": "#b5cea8",
        "--syntax-number": "#b5cea8",
        "--syntax-quote": "#57a64a",
        "--syntax-code": "#d69d85",

        "--status-saved": "#57a64a",
        "--status-unsaved": "#d7ba7d",
        "--danger": "#f44747",
        "--danger-text": "#ff8577", // #f44747 was 3.50:1 as text; this is 5.32:1

        "--scrollbar-track": "#1e1e1e",
        "--scrollbar-thumb": "#424242",
        "--scrollbar-hover": "#686868",

        "--selection-bg": "#264f78",
        "--selection-text": "#ffffff",

        // Visual Studio's own C/C++ editor colours. Note the plain (uncoloured)
        // function names: that is not an omission, it is what the real IDE does.
        "--hljs-keyword": "#569cd6",
        "--hljs-string": "#d69d85",
        "--hljs-number": "#b5cea8",
        "--hljs-literal": "#b5cea8",
        "--hljs-params": "#b5cea8",
        "--hljs-function": "#dcdcdc",
        "--hljs-title": "#dcdcdc",
        "--hljs-comment": "#57a64a",
        "--hljs-built-in": "#4ec9b0",
        "--hljs-attr": "#9cdcfe",
    },
};

/** In display order: this is the order the Settings lists render. */
export const BUILTIN_THEMES: readonly ThemeDef[] = [dark, light, paper, dracula, vs2017Dark];
