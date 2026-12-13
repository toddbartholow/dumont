import { describe, it, expect } from "vitest";
import { layoutReaderMap, type MeasuredBlock } from "./readerMinimapLayout";
import { readerMapScale } from "./minimapGeometry";

const LINE_H = 25;   // prose line height, px: one line maps to a 2px row
const SCALE = 2 / LINE_H;

function layout(lines: string[], blocks: MeasuredBlock[], extra: Partial<Parameters<typeof layoutReaderMap>[0]> = {}) {
    return layoutReaderMap({ lines, blocks, docH: 2000, proseLineH: LINE_H, cols: 80, ...extra });
}

describe("readerMapScale", () => {
    it("maps one prose line to a 2px row", () => {
        expect(readerMapScale(2000, 25)).toBeCloseTo(0.08);
    });

    it("compresses a very tall document to the canvas ceiling", () => {
        expect(readerMapScale(1_000_000, 25) * 1_000_000).toBeCloseTo(12000);
    });

    it("is zero before the page has any height", () => {
        expect(readerMapScale(0, 25)).toBe(0);
        expect(readerMapScale(NaN, 25)).toBe(0);
    });
});

describe("layoutReaderMap", () => {
    it("is the page scaled uniformly: map height and block positions follow the rendered page", () => {
        const lines = ["# Title", "", "Prose."];
        const r = layout(lines, [
            { line: 1, top: 48, height: 40, kind: "heading" },
            { line: 3, top: 900, height: 25, kind: "text" },
        ]);
        expect(r.scale).toBeCloseTo(SCALE);
        expect(r.mapH).toBe(Math.ceil(2000 * SCALE));
        const heading = r.rows.find((row) => row.text === "# Title")!;
        const prose = r.rows.find((row) => row.text === "Prose.")!;
        expect(heading.kind).toBe("heading");
        expect(heading.y).toBeCloseTo(48 * SCALE);
        // The prose sits where the page puts it, not right under the heading as
        // a text-only layout would have it.
        expect(prose.y).toBeCloseTo(900 * SCALE);
    });

    it("draws an image as a box over its rendered height instead of one line of text", () => {
        const lines = ["![diagram](a.png)", "", "After."];
        const r = layout(lines, [
            { line: 1, top: 0, height: 600, kind: "media" },
            { line: 3, top: 620, height: 25, kind: "text" },
        ]);
        expect(r.boxes).toEqual([{ y: 0, h: 600 * SCALE }]);
        expect(r.rows.map((row) => row.text)).toEqual(["After."]);
    });

    it("draws the frontmatter card as a box", () => {
        const r = layout(["Body."], [{ line: 1, top: 300, height: 25, kind: "text" }], {
            boxes: [{ top: 48, height: 200 }],
        });
        expect(r.boxes[0]).toEqual({ y: 48 * SCALE, h: 200 * SCALE });
    });

    it("drops a code block's fences and paints every line as code, one row each", () => {
        const long = "x".repeat(300);
        const lines = ["```ts", "const a = 1;", long, "```"];
        const r = layout(lines, [{ line: 1, top: 0, height: 75, kind: "code" }]);
        expect(r.rows.map((row) => row.text)).toEqual(["const a = 1;", long]);
        expect(r.rows.every((row) => row.kind === "code")).toBe(true);
    });

    it("wraps a long prose line into rows inside its block", () => {
        const text = Array.from({ length: 40 }, () => "word").join(" ");   // 199 chars
        const r = layout([text], [{ line: 1, top: 0, height: 75, kind: "text" }]);
        expect(r.rows).toHaveLength(3);
        expect(r.rows[1].y - r.rows[0].y).toBeCloseTo(2);
    });

    it("keeps a tall block's rows one prose line high, not stretched to fill it", () => {
        const r = layout(["# Big heading"], [{ line: 1, top: 0, height: 120, kind: "heading" }]);
        expect(r.rows[0].h).toBeCloseTo(2);
    });

    it("squeezes rows to fit when a block is shorter than its source estimates", () => {
        const lines = ["a", "b", "c", "d"];
        const r = layout(lines, [{ line: 1, top: 0, height: 25, kind: "text" }]);
        expect(r.rows).toHaveLength(4);
        const last = r.rows[3];
        expect(last.y + last.h).toBeCloseTo(25 * SCALE);
    });

    it("classifies list lines inside a prose block", () => {
        const r = layout(["- one", "- two"], [{ line: 1, top: 0, height: 50, kind: "text" }]);
        expect(r.rows.every((row) => row.kind === "list")).toBe(true);
    });

    it("does not paint an unanchored diagram's source into the block above it", () => {
        // A Mermaid diagram renders without a data-source-line anchor, so its
        // source falls inside the previous block's line range.
        const lines = ["Intro.", "", "```mermaid", "graph TD", "A-->B", "```", "", "Outro."];
        const r = layout(lines, [
            { line: 1, top: 0, height: 25, kind: "text" },
            { line: 8, top: 500, height: 25, kind: "text" },
        ]);
        expect(r.rows.map((row) => row.text)).toEqual(["Intro.", "Outro."]);
    });

    it("lays out nothing before the page has height", () => {
        expect(layout(["a"], [{ line: 1, top: 0, height: 25, kind: "text" }], { docH: 0 }))
            .toEqual({ mapH: 0, scale: 0, rows: [], boxes: [] });
    });
});
