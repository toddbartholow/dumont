// Shared canvas renderer for both the editor margin minimap and the floating
// Reader-mode minimap. Each lays its rows out its own way (the editor from the
// text, the Reader from the rendered page) and hands them here to be painted, so
// neither duplicates line classification, token color lookups or the drawing.
import { rowHeight, rowsForLine, wordRuns } from "./minimapGeometry";

/** Horizontal inset inside the minimap strip, px. */
export const MINIMAP_PAD_X = 4;
/** Columns that fit across the overview. Text past this is clipped rather than
 *  squeezed, so the character width stays constant and indentation still reads. */
const MAX_LINE_CHARS = 110;
/** Never paint a run thinner than this, so a one-character word is still visible. */
const MIN_RUN_W = 1;
/** Never paint a row shorter than this. */
const MIN_BAR_H = 1;
/** Upper bound on geometry lookups per repaint. */
const MAX_SAMPLED_LINES = 4000;

export type LineKind = "heading" | "code" | "quote" | "list" | "text";

/** Classify a line from its markdown prefix. A regex, not a Lezer walk: the
 *  minimap only needs a color per line, and this runs over the whole document
 *  on every redraw. */
export function classifyLine(text: string): LineKind {
    const t = text.trimStart();
    if (t === "") return "text";
    if (t.startsWith("#")) return "heading";
    if (t.startsWith("```") || t.startsWith("~~~") || /^ {4,}\S/.test(text)) return "code";
    if (t.startsWith(">")) return "quote";
    if (/^([-*+]|\d+[.)])\s/.test(t)) return "list";
    return "text";
}

/** Minimal line-indexed view over either a CodeMirror Text or a string array. */
export interface LineSource {
    readonly count: number;
    lineAt(index: number): string;
}

/** One painted row of the overview: the text it stands for, at a position in
 *  map CSS pixels. */
export interface MapRow {
    y: number;
    h: number;
    text: string;
    kind: LineKind;
}

/** A block with no text to draw (an image, a diagram, the frontmatter card),
 *  painted as a faint filled box so the map keeps its shape. */
export interface MapBox {
    y: number;
    h: number;
}

/**
 * Split a logical line into the rows it wraps to. A wrapped paragraph is ONE
 * logical line across many rows: paint each row, or it smears into a single
 * tall block and the texture is lost.
 */
export function wrapSlices(text: string, span: number): string[] {
    if (span <= 1) return [text];
    const perRow = Math.ceil(text.length / span);
    const out: string[] = [];
    for (let r = 0; r < span; r++) out.push(text.slice(r * perRow, (r + 1) * perRow));
    return out;
}

/**
 * Paint the editor's overview from the text alone.
 *
 * Returns the map's CSS height in pixels (0 when there is nothing to draw).
 * Computes and returns the height even when `getContext("2d")` is unavailable
 * (e.g. jsdom), so layout state stays accurate in unit tests.
 */
export function paintMinimapCanvas(
    canvas: HTMLCanvasElement,
    source: LineSource,
    cols: number,
    cssW: number,
): number {
    if (source.count <= 0 || cssW <= 0) return 0;

    // Lay the map out ourselves, from the text. Depends only on the text and
    // the column count, so the overview holds perfectly still while scrolling.
    const step = Math.max(1, Math.ceil(source.count / MAX_SAMPLED_LINES));
    const lines: { row: number; span: number; text: string }[] = [];
    let totalRows = 0;
    for (let i = 0; i < source.count; i += step) {
        const text = source.lineAt(i);
        const span = rowsForLine(text.length, cols);
        if (text.length > 0) lines.push({ row: totalRows, span, text });
        totalRows += span;
    }
    if (!totalRows) return 0;

    const rowH = rowHeight(totalRows);
    const cssH = Math.max(1, Math.ceil(totalRows * rowH));
    const rows: MapRow[] = [];
    for (const { row, span, text } of lines) {
        const kind = classifyLine(text);
        wrapSlices(text, span).forEach((slice, r) => {
            if (slice) rows.push({ y: (row + r) * rowH, h: rowH, text: slice, kind });
        });
    }
    paintMap(canvas, cssW, cssH, rows, []);
    return cssH;
}

/**
 * Size `canvas` to `cssW` x `cssH` CSS pixels and paint `rows` and `boxes`
 * onto it. A no-op past the sizing when there is no 2D context (jsdom).
 */
export function paintMap(
    canvas: HTMLCanvasElement,
    cssW: number,
    cssH: number,
    rows: readonly MapRow[],
    boxes: readonly MapBox[],
): void {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const css = getComputedStyle(document.documentElement);
    const colors: Record<LineKind, string> = {
        heading: css.getPropertyValue("--syntax-h1").trim() || "#888",
        code: css.getPropertyValue("--syntax-code").trim() || "#888",
        quote: css.getPropertyValue("--syntax-quote").trim() || "#888",
        list: css.getPropertyValue("--syntax-list").trim() || "#888",
        // NOT --text-secondary. That token is bound by a contrast floor (it
        // labels real UI), and raising it for AA made the overview brighter
        // than the document it summarizes. The minimap is decorative and
        // aria-hidden, so no contrast rule applies to it: it should read as
        // a faint shadow of the text, never compete with it.
        text: css.getPropertyValue("--text-muted").trim() || "#888",
    };

    // Media and the frontmatter card: a faint plate, well under the text.
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = colors.text;
    for (const { y, h } of boxes) ctx.fillRect(0, y, cssW, Math.max(MIN_BAR_H, h));

    // Fixed column width, so a word always lands at its real indent: the
    // overview reads like text rather than like a bar chart of line lengths.
    const colW = cssW / MAX_LINE_CHARS;
    for (const { y, h, text, kind } of rows) {
        // Solid bars carry far more ink than the thin antialiased glyphs they
        // stand for, so at full strength the overview reads BRIGHTER than the
        // document. Held well back: prose recedes, structure stays picked out.
        ctx.globalAlpha = kind === "text" ? 0.42 : 0.6;
        ctx.fillStyle = colors[kind];
        const barH = Math.max(MIN_BAR_H, h);
        for (const run of wordRuns(text, MAX_LINE_CHARS)) {
            const x = run.start * colW;
            const w = Math.max(MIN_RUN_W, (run.end - run.start) * colW);
            ctx.fillRect(x, y, w, barH);
        }
    }
    ctx.globalAlpha = 1;
}
