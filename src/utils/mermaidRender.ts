// Rendering Mermaid source to sanitized SVG, shared by the reader's diagrams and
// the PDF export (which re-renders them in the light theme).
import { sanitizeDiagramSvg } from "./diagramSanitize";

export type MermaidTheme = "default" | "dark" | "neutral";

type Mermaid = (typeof import("mermaid"))["default"];

// Single shared mermaid module promise, loaded only on first use.
let mermaidPromise: Promise<Mermaid> | null = null;
const loadMermaid = (): Promise<Mermaid> => {
    mermaidPromise ??= import("mermaid").then((m) => m.default);
    return mermaidPromise;
};

// initialize() sets mermaid's GLOBAL config, and render() reads it. The reader's
// diagrams all wanted the same theme, so interleaving never showed; a PDF export
// re-rendering in the light theme while the reader renders in dark would. Each
// initialize-then-render runs alone, in order.
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: (mermaid: Mermaid) => Promise<T>): Promise<T> {
    const run = queue.then(async () => fn(await loadMermaid()));
    queue = run.catch(() => undefined);
    return run;
}

// Cache rendered SVG keyed by theme + source. Without this, a doc re-render
// (every debounce tick, or when react-markdown remounts the block because blocks
// above it changed height while typing) re-ran mermaid.render(), a full SVG
// layout pass, for diagrams the user never touched. Bounded: the oldest entry
// goes when over the cap. PREVIEW-03.
const svgCache = new Map<string, string>();
const SVG_CACHE_CAP = 64;

let nextId = 0;

/** Sanitized SVG for `code` in mermaid's `theme`. Rejects if it does not parse. */
export function renderMermaid(code: string, theme: MermaidTheme): Promise<string> {
    const key = `${theme}\u0000${code}`;
    const cached = svgCache.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    return serialized(async (mermaid) => {
        mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict", // disallow embedded scripts
            theme,
            fontFamily: "var(--font-body)",
        });
        const { svg } = await mermaid.render(`dumont-mermaid-${++nextId}`, code);
        // Sanitized once, before it is cached, so a cache hit is never the raw
        // render. Same pass the exports run (utils/diagramSanitize).
        const clean = sanitizeDiagramSvg(svg);
        svgCache.set(key, clean);
        if (svgCache.size > SVG_CACHE_CAP) {
            const oldest = svgCache.keys().next().value;
            if (oldest !== undefined) svgCache.delete(oldest);
        }
        return clean;
    });
}

/** The cached SVG, if this diagram has already been rendered in this theme. */
export function cachedMermaid(code: string, theme: MermaidTheme): string | undefined {
    return svgCache.get(`${theme}\u0000${code}`);
}
