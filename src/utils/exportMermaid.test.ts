import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
// Stand-in for mermaid: the SVG names the theme it was drawn in.
vi.mock("mermaid", () => ({
    default: {
        initialize: vi.fn(),
        render: vi.fn(),
    },
}));

const mermaid = (await import("mermaid")).default;
const { prepareExportHtml } = await import("./exportUtils");

let theme = "";
beforeEach(() => {
    vi.mocked(mermaid.initialize).mockImplementation((cfg) => { theme = String(cfg.theme); });
    vi.mocked(mermaid.render).mockImplementation(async (_id, code) => {
        if (code.includes("broken")) throw new Error("parse error");
        return { svg: `<svg><text>${theme}:${code}</text></svg>` } as Awaited<ReturnType<typeof mermaid.render>>;
    });
});

const diagram = (source: string, drawnIn: string) =>
    `<div class="mermaid-rendered" data-mermaid-source="${source}" data-mermaid-theme="${drawnIn}"><svg><text>${drawnIn}:${source}</text></svg></div>`;

// A dark app theme draws diagrams with light strokes and text, and the PDF
// copied them onto white paper.
describe("prepareExportHtml and diagrams", () => {
    it("re-renders dark-theme diagrams in the light theme for print", async () => {
        const out = await prepareExportHtml(diagram("graph TD; A-->B", "dark"), { lightDiagrams: true });
        expect(out).toContain("default:graph TD; A--&gt;B");
        expect(out).not.toContain("dark:");
    });

    it("leaves a diagram already in the light theme alone", async () => {
        const out = await prepareExportHtml(diagram("graph LR; X", "default"), { lightDiagrams: true });
        expect(mermaid.render).not.toHaveBeenCalled();
        expect(out).toContain("default:graph LR; X");
    });

    it("keeps the reader's diagram when the re-render fails", async () => {
        const out = await prepareExportHtml(diagram("broken", "dark"), { lightDiagrams: true });
        expect(out).toContain("dark:broken");
    });

    it("keeps the theme's diagrams for HTML export, and drops the plumbing attributes", async () => {
        const out = await prepareExportHtml(diagram("graph TD; Q", "dark"));
        expect(out).toContain("dark:graph TD; Q");
        expect(out).not.toContain("data-mermaid-source");
        expect(out).not.toContain("data-mermaid-theme");
    });
});
