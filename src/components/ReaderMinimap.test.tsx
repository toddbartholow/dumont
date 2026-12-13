import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, screen, waitFor, act } from "@testing-library/react";
import { MarkdownPreview } from "./MarkdownPreview";
import { SettingsModal } from "./SettingsModal";
import { READER_MINIMAP_WIDTH } from "../utils/readerMinimapLayout";
import { useTheme, type Theme } from "../context/useTheme";
import { TestProviders } from "../test/providers";
import type { Settings } from "../settings/schema";

vi.mock("@tauri-apps/api/core", () => ({
    invoke: vi.fn(async () => null),
    convertFileSrc: (p: string) => p,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
    openUrl: vi.fn(async () => {}),
    revealItemInDir: vi.fn(async () => {}),
}));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const SAMPLE = [
    "# Overview",
    "",
    ...Array.from({ length: 80 }, (_, i) => `Paragraph line ${i + 1} with some sample prose to fill the document.`),
    "",
    "## Code",
    "```ts",
    "const x = 1;",
    "```",
].join("\n");

type PreviewProps = Partial<React.ComponentProps<typeof MarkdownPreview>>;

function preview(props: PreviewProps = {}, settings?: Partial<Settings>) {
    return (
        <TestProviders settings={settings}>
            <MarkdownPreview
                content={SAMPLE}
                fileName="doc.md"
                fileSize={SAMPLE.length}
                onEditClick={() => {}}
                {...props}
            />
        </TestProviders>
    );
}

/** Give an element fixed layout numbers, since jsdom does no layout. */
function setBox(el: HTMLElement, box: Partial<Record<"scrollHeight" | "clientHeight" | "clientWidth" | "offsetWidth", number>>) {
    for (const [key, value] of Object.entries(box)) {
        Object.defineProperty(el, key, { value, configurable: true });
    }
}

/** The map is painted a frame after a render; wait for it to land. */
async function mapHeight(container: HTMLElement): Promise<number> {
    let h = 0;
    await waitFor(() => {
        h = parseFloat(container.querySelector<HTMLCanvasElement>("[data-reader-minimap] canvas")!.style.height);
        expect(h).toBeGreaterThan(0);
    });
    return h;
}

describe("ReaderMinimap", () => {
    it("is absent in Reader mode unless enabled", () => {
        const { container } = render(preview({ minimap: false }));
        expect(container.querySelector("[data-reader-minimap]")).toBeNull();
    });

    it("mounts borderless in the upper-right corner directly against the scrollbar when enabled", async () => {
        const { container } = render(preview({ minimap: true }));
        const card = await waitFor(() => {
            const el = container.querySelector<HTMLElement>("[data-reader-minimap]");
            expect(el).toBeTruthy();
            return el!;
        });

        expect(card.getAttribute("aria-hidden")).toBe("true");
        expect(card.style.width).toBe(`${READER_MINIMAP_WIDTH}px`);
        expect(card.style.top).toBe("0px");
        expect(card.style.right).toBe("0px");
        expect(card.className).not.toContain("border");
        expect(card.className).not.toContain("shadow");
        expect(card.querySelector("canvas")).toBeTruthy();
    });

    it("reserves a gutter on the reader column only while the minimap is shown", () => {
        const { container, rerender } = render(preview({ minimap: true }));
        const column = () => container.querySelector<HTMLElement>(".reader-column")!;
        expect(column().hasAttribute("data-minimap-gutter")).toBe(true);
        // The pane is the gutter's query container.
        expect(container.querySelector("main")!.classList.contains("reader-pane")).toBe(true);

        rerender(preview({ minimap: false }));
        expect(column().hasAttribute("data-minimap-gutter")).toBe(false);
    });

    it("offsets by the exact scrollbar width so it sits flush against the scrollbar", async () => {
        const { container } = render(preview({ minimap: true }));
        // Before the deferred first paint measures the pane.
        setBox(container.querySelector<HTMLElement>("main")!, { offsetWidth: 1200, clientWidth: 1190 });

        await waitFor(() => {
            expect(container.querySelector<HTMLElement>("[data-reader-minimap]")!.style.right).toBe("10px");
        });
    });

    it("shifts below the Reader find bar when find is open", () => {
        const { container, rerender } = render(preview({ minimap: true, findBarOpen: false }));
        const card = container.querySelector<HTMLElement>("[data-reader-minimap]")!;
        expect(card.style.top).toBe("0px");

        rerender(preview({ minimap: true, findBarOpen: true }));
        expect(card.style.top).toBe("60px");
    });

    it("maps a click to the same fraction of the page and centers it in the pane", async () => {
        const { container } = render(preview({ minimap: true }));
        const main = container.querySelector<HTMLElement>("main")!;
        setBox(main, { scrollHeight: 4000, clientHeight: 800, clientWidth: 1200 });
        let scrollTop = 0;
        Object.defineProperty(main, "scrollTop", {
            get: () => scrollTop,
            set: (v: number) => { scrollTop = v; },
            configurable: true,
        });

        const mapH = await mapHeight(container);
        const card = container.querySelector<HTMLElement>("[data-reader-minimap]")!;
        const viewport = card.firstElementChild as HTMLElement;
        vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(
            { top: 22, bottom: 182, left: 1000, right: 1088, width: 88, height: 160, x: 1000, y: 22, toJSON: () => ({}) },
        );

        // At scrollTop 0 the map has not slid, so a point on the card is map
        // y = clientY - top, the same fraction of the 4000px page.
        fireEvent.pointerDown(card, { clientY: 160, pointerId: 1, button: 0 });
        const expected = ((160 - 22) / mapH) * 4000 - 800 / 2;
        expect(scrollTop).toBeCloseTo(Math.max(0, Math.min(3200, expected)), 5);
        fireEvent.pointerUp(card, { pointerId: 1 });
    });

    it("ignores buttons other than the primary one", async () => {
        const { container } = render(preview({ minimap: true }));
        const main = container.querySelector<HTMLElement>("main")!;
        setBox(main, { scrollHeight: 4000, clientHeight: 800, clientWidth: 1200 });
        await mapHeight(container);
        const card = container.querySelector<HTMLElement>("[data-reader-minimap]")!;
        vi.spyOn(card.firstElementChild as HTMLElement, "getBoundingClientRect").mockReturnValue(
            { top: 0, bottom: 160, left: 0, right: 88, width: 88, height: 160, x: 0, y: 0, toJSON: () => ({}) },
        );

        fireEvent.pointerDown(card, { clientY: 150, pointerId: 1, button: 2 });
        expect(main.scrollTop).toBe(0);
    });

    it("forwards wheel scrolling to the Reader pane in pixels, lines or pages, but not a pinch-zoom", () => {
        const { container } = render(preview({ minimap: true }));
        const main = container.querySelector<HTMLElement>("main")!;
        setBox(main, { clientHeight: 800 });
        let scrollTop = 0;
        Object.defineProperty(main, "scrollTop", {
            get: () => scrollTop,
            set: (v: number) => { scrollTop = v; },
            configurable: true,
        });
        const card = container.querySelector<HTMLElement>("[data-reader-minimap]")!;

        fireEvent.wheel(card, { deltaY: 120, deltaMode: 0 });
        expect(scrollTop).toBe(120);
        fireEvent.wheel(card, { deltaY: 3, deltaMode: 1 });
        expect(scrollTop).toBe(240);
        fireEvent.wheel(card, { deltaY: 1, deltaMode: 2 });
        expect(scrollTop).toBe(1040);
        fireEvent.wheel(card, { deltaY: 50, ctrlKey: true });
        expect(scrollTop).toBe(1040);
    });

    it("repaints in the NEW theme's colors after a theme switch", async () => {
        // A recording 2D context: which color each painted bar used.
        let fills: string[] = [];
        const ctx = {
            fillStyle: "",
            globalAlpha: 1,
            setTransform() {},
            clearRect() { fills = []; },
            fillRect() { fills.push(ctx.fillStyle); },
        };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
        // Lay the body's blocks out by source line so there is something to paint.
        const realRect = HTMLElement.prototype.getBoundingClientRect;
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
            const anchor = this.closest(".markdown-body") && !this.classList.contains("markdown-body")
                ? (this.hasAttribute("data-source-line") ? this : this.querySelector("[data-source-line]"))
                : null;
            if (!anchor) return realRect.call(this);
            const line = Number(anchor.getAttribute("data-source-line"));
            return { top: line * 30, bottom: line * 30 + 24, height: 24, left: 0, right: 600, width: 600, x: 0, y: line * 30, toJSON: () => ({}) };
        });

        let setTheme: (t: Theme) => void = () => {};
        function Handle() {
            setTheme = useTheme().setTheme;
            return null;
        }
        const { container } = render(
            <TestProviders settings={{ "appearance.theme": "dark" }}>
                <Handle />
                <MarkdownPreview content={SAMPLE} fileName="doc.md" fileSize={SAMPLE.length} onEditClick={() => {}} minimap />
            </TestProviders>,
        );
        setBox(container.querySelector<HTMLElement>("main")!, { scrollHeight: 3000, clientHeight: 800, clientWidth: 1200 });

        const tokenNow = () => getComputedStyle(document.documentElement).getPropertyValue("--syntax-h1").trim();
        await waitFor(() => expect(fills.length).toBeGreaterThan(0));
        const darkH1 = tokenNow();
        expect(fills).toContain(darkH1);

        act(() => setTheme("light"));
        const lightH1 = tokenNow();
        expect(lightH1).not.toBe(darkH1);
        await waitFor(() => expect(fills).toContain(lightH1));
        expect(fills).not.toContain(darkH1);
    });

    it("has an independent toggle in Settings alongside the editor Minimap toggle", () => {
        render(
            <TestProviders settings={{ "editor.minimap": false, "editor.readerMinimap": false }}>
                <SettingsModal isOpen onClose={() => {}} />
            </TestProviders>,
        );

        fireEvent.click(screen.getByRole("button", { name: /Editor/i }));

        const editorToggle = screen.getByRole("switch", { name: /^Minimap/i });
        const readerToggle = screen.getByRole("switch", { name: /^Reader minimap/i });

        expect(editorToggle).toHaveAttribute("aria-checked", "false");
        expect(readerToggle).toHaveAttribute("aria-checked", "false");

        fireEvent.click(readerToggle);

        expect(readerToggle).toHaveAttribute("aria-checked", "true");
        // Independent: turning on Reader minimap does not flip the editor minimap.
        expect(editorToggle).toHaveAttribute("aria-checked", "false");
    });
});
