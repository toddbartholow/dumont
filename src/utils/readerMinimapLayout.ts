// Layout for the Reader-mode minimap (components/ReaderMinimap.tsx), kept apart
// from the component so it can be tested without a DOM.
//
// The editor's overview is laid out from the text, which is fine there: an
// editor line is about as tall as its text. A rendered page is not. An image or
// a diagram is one line of source and hundreds of pixels on screen, headings and
// code blocks carry their own margins, and the frontmatter card is not in the
// body text at all. A map laid out from the text drifts away from the page, so
// a click on a heading in the map lands somewhere else.
//
// So the Reader map is the rendered page shrunk uniformly. Every top-level block
// already carries the source line it came from (data-source-line, stamped by the
// preview's rehype plugin), so each block's source text is painted inside that
// block's own rendered box. Position is exact at block granularity; only the
// wrap texture inside a block is estimated.
import { classifyLine, wrapSlices, type LineKind, type MapBox, type MapRow } from "./minimapCanvas";
import { readerMapScale, rowsForLine } from "./minimapGeometry";

/** Width of the Reader-mode minimap card, px. Mirrored by the gutter in
 *  index.css (`.reader-column[data-minimap-gutter]`): keep the two in step. */
export const READER_MINIMAP_WIDTH = 80;
/** Below this pane width the minimap is hidden so it never crowds a very
 *  narrow window. Mirrored by the gutter's container query in index.css. */
export const READER_MINIMAP_MIN_PANE_WIDTH = 420;

export type BlockKind = "heading" | "code" | "quote" | "media" | "text";

/** A rendered top-level block, measured in document coordinates (px from the
 *  top of the scroll content). */
export interface MeasuredBlock {
    /** 1-based source line in the rendered body (data-source-line). */
    line: number;
    top: number;
    height: number;
    kind: BlockKind;
}

/** A region with no source text of its own, such as the frontmatter card. */
export interface MeasuredBox {
    top: number;
    height: number;
}

export interface ReaderMapInput {
    /** The rendered body's source, split into lines. */
    lines: readonly string[];
    /** Top-level blocks in document order. */
    blocks: readonly MeasuredBlock[];
    boxes?: readonly MeasuredBox[];
    /** Full scroll height of the Reader pane, px. */
    docH: number;
    /** Line height of body prose, px. */
    proseLineH: number;
    /** Estimated characters per line of prose, for the wrap texture. */
    cols: number;
}

export interface ReaderMapLayout {
    /** Map height in CSS px: docH times scale. */
    mapH: number;
    /** Map px per document px. */
    scale: number;
    rows: MapRow[];
    boxes: MapBox[];
}

const FENCE = /^\s*(```|~~~)/;
const UNINDENTED_FENCE = /^(```|~~~)/;

export function layoutReaderMap(input: ReaderMapInput): ReaderMapLayout {
    const { lines, blocks, docH, proseLineH, cols } = input;
    const scale = readerMapScale(docH, proseLineH);
    if (!scale) return { mapH: 0, scale: 0, rows: [], boxes: [] };

    const mapH = Math.max(1, Math.ceil(docH * scale));
    // A row never grows past one prose line's worth of map, so a heading's tall
    // box shows as one bar plus its margin, not as a slab.
    const maxRowH = scale * Math.max(1, proseLineH);
    const rows: MapRow[] = [];
    const boxes: MapBox[] = (input.boxes ?? [])
        .filter((b) => b.height > 0)
        .map((b) => ({ y: b.top * scale, h: b.height * scale }));

    for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const spanH = b.height * scale;
        if (!(spanH > 0)) continue;
        const y0 = b.top * scale;

        if (b.kind === "media") {
            boxes.push({ y: y0, h: spanH });
            continue;
        }
        const textKind = b.kind;

        // The block's source runs from its own line to the next block's.
        const start = Math.max(0, b.line - 1);
        const next = blocks[i + 1];
        const end = next ? Math.max(start + 1, next.line - 1) : lines.length;
        const source = lines.slice(start, end);
        while (source.length && source[source.length - 1].trim() === "") source.pop();
        if (textKind === "code") {
            // The fences are not on the page.
            if (source.length && FENCE.test(source[0])) source.shift();
            if (source.length && FENCE.test(source[source.length - 1])) source.pop();
        } else {
            // A fence at the margin never belongs to a prose block. It is the
            // start of a block with no anchor of its own (a Mermaid diagram
            // drops data-source-line), which is drawn as a box from its own
            // rendered geometry instead.
            const cut = source.findIndex((t, n) => n > 0 && UNINDENTED_FENCE.test(t));
            if (cut > 0) source.length = cut;
            while (source.length && source[source.length - 1].trim() === "") source.pop();
        }
        if (!source.length) continue;

        // Code does not wrap (a <pre> scrolls sideways): one row per line.
        const spans = source.map((t) => rowsForLine(t.length, textKind === "code" ? 0 : cols));
        const total = spans.reduce((a, s) => a + s, 0);
        const rowH = Math.min(maxRowH, spanH / total);

        let row = 0;
        source.forEach((text, n) => {
            const kind: LineKind = textKind === "text" ? classifyLine(text) : textKind;
            wrapSlices(text, spans[n]).forEach((slice, r) => {
                if (slice.trim()) rows.push({ y: y0 + (row + r) * rowH, h: rowH, text: slice, kind });
            });
            row += spans[n];
        });
    }

    return { mapH, scale, rows, boxes };
}
