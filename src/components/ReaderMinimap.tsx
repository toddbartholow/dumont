import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../context/useTheme";
import { mapOffset, readerCardViewportHeight, sliderRect } from "../utils/minimapGeometry";
import { paintMap } from "../utils/minimapCanvas";
import {
    READER_MINIMAP_MIN_PANE_WIDTH,
    READER_MINIMAP_WIDTH,
    layoutReaderMap,
    type BlockKind,
    type MeasuredBlock,
    type MeasuredBox,
    type ReaderMapInput,
} from "../utils/readerMinimapLayout";

const PAD_X = 4;
const PAD_Y = 4;
const TOP_REST = 0;
/** Clears PreviewFindBar (top-2 + ~46px height) when Reader find is open. */
const TOP_BELOW_FIND = 60;
/** Pixels per line for a wheel event that reports lines (deltaMode 1). */
const WHEEL_LINE_PX = 40;
const MEDIA = "img, svg, video, canvas, picture, iframe";

export interface ReaderMinimapProps {
    /** The scrolling `<main>` container of MarkdownPreview. */
    scrollRef: React.RefObject<HTMLElement | null>;
    /** The reader column inside the scroller: holds the frontmatter card and the
     *  rendered `.markdown-body`. Observed for height changes when images,
     *  diagrams, math or frontmatter resize the document. */
    contentRef: React.RefObject<HTMLElement | null>;
    /** Markdown source of the rendered body (frontmatter already stripped), so
     *  its line numbers match the blocks' data-source-line anchors. */
    content: string;
    /** Shift below the Reader find bar when it is open. */
    findBarOpen?: boolean;
    /** Current reader width tier: a change re-lays out the page, so repaint. */
    readerWidth?: string;
}

/** Card height before the pane has been measured (first frame, jsdom). */
function cardHeight(mapH: number, paneH: number): number {
    return paneH > 0
        ? readerCardViewportHeight(mapH, paneH)
        : Math.min(280, Math.max(48, mapH || 120));
}

function blockKind(anchor: HTMLElement, box: HTMLElement): BlockKind {
    if (/^H[1-6]$/.test(anchor.tagName)) return "heading";
    if (anchor.tagName === "PRE" || anchor.querySelector("pre")) return "code";
    if (anchor.tagName === "BLOCKQUOTE") return "quote";
    const hasMedia = box.matches(MEDIA) || box.querySelector(MEDIA) !== null;
    if (hasMedia && (box.textContent ?? "").trim().length < 2) return "media";
    return "text";
}

/** Read the rendered page's geometry: every top-level block of the body, with
 *  its source line, in document coordinates. */
function measureDocument(
    scroller: HTMLElement,
    column: HTMLElement,
    lines: readonly string[],
    fallbackFontPx: number,
): ReaderMapInput {
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const body = column.querySelector<HTMLElement>(".markdown-body");
    const blocks: MeasuredBlock[] = [];
    const boxes: MeasuredBox[] = [];

    for (const child of Array.from(column.children) as HTMLElement[]) {
        if (child === body) continue;
        // The frontmatter card: page space with no body source behind it.
        const r = child.getBoundingClientRect();
        boxes.push({ top: r.top - base, height: r.height });
    }

    if (body) {
        for (const child of Array.from(body.children) as HTMLElement[]) {
            const anchor = child.hasAttribute("data-source-line")
                ? child
                : child.querySelector<HTMLElement>("[data-source-line]");
            const r = child.getBoundingClientRect();
            const line = Number(anchor?.getAttribute("data-source-line"));
            if (!anchor || !line) {
                boxes.push({ top: r.top - base, height: r.height });
                continue;
            }
            blocks.push({ line, top: r.top - base, height: r.height, kind: blockKind(anchor, child) });
        }
    }

    const cs = body ? getComputedStyle(body) : null;
    const fontPx = parseFloat(cs?.fontSize ?? "") || fallbackFontPx;
    const proseLineH = parseFloat(cs?.lineHeight ?? "") || fontPx * 1.6;
    // Prose wraps at the body's measure, not at the column's (wider) width.
    const proseW = body?.clientWidth ?? 0;
    const cols = proseW > 0
        ? Math.max(30, Math.min(110, Math.floor(proseW / Math.max(6, fontPx * 0.55))))
        : 80;

    return { lines, blocks, boxes, docH: scroller.scrollHeight, proseLineH, cols };
}

/**
 * Compact floating document overview tucked into the upper-right corner of
 * Reader mode.
 *
 * The map is the rendered page shrunk uniformly (utils/readerMinimapLayout), so
 * the slider frames exactly what the pane shows and a click lands where the map
 * says. It floats as a height-capped card rather than a full-height column, well
 * above the bottom-right view-mode pill; the reader column reserves a gutter for
 * it (index.css) so it never covers the text.
 */
export function ReaderMinimap({
    scrollRef,
    contentRef,
    content,
    findBarOpen = false,
    readerWidth,
}: ReaderMinimapProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const [mapHeight, setMapHeight] = useState(0);
    const [paneHeight, setPaneHeight] = useState(0);
    const [scrollbarWidth, setScrollbarWidth] = useState(0);
    const [paneTooNarrow, setPaneTooNarrow] = useState(false);
    const [indicator, setIndicator] = useState({ top: 0, height: 0 });
    const [offset, setOffset] = useState(0);
    const [dragging, setDragging] = useState(false);
    const [hovering, setHovering] = useState(false);

    const mapHeightRef = useRef(0);
    const viewportHeightRef = useRef(0);
    const rafRef = useRef(0);

    const { theme, font, fontSize } = useTheme();
    const lines = useMemo(() => content.split(/\r?\n/), [content]);

    const viewportHeight = cardHeight(mapHeight, paneHeight);
    viewportHeightRef.current = viewportHeight;

    const syncIndicator = useCallback(() => {
        const scroller = scrollRef.current;
        const viewport = viewportRef.current;
        if (!scroller || !viewport) return;

        // The ref first: draw() sets it before React has resized the card, so
        // the slider lands right on the same pass instead of one render later.
        const columnH = viewportHeightRef.current || viewport.clientHeight;
        const scrollH = scroller.scrollHeight;
        const clientH = scroller.clientHeight;
        const mapH = mapHeightRef.current;
        if (!columnH || !clientH || !scrollH || !mapH) return;

        const maxScroll = Math.max(0, scrollH - clientH);
        const scrollFraction = maxScroll > 0 ? scroller.scrollTop / maxScroll : 0;
        const visibleFraction = Math.min(1, clientH / scrollH);

        setIndicator(sliderRect(mapH, columnH, scrollFraction, visibleFraction));
        setOffset(mapOffset(mapH, columnH, scrollFraction));
    }, [scrollRef]);

    const measurePane = useCallback((scroller: HTMLElement) => {
        const { clientWidth, clientHeight } = scroller;
        if (clientWidth > 0) setPaneTooNarrow(clientWidth < READER_MINIMAP_MIN_PANE_WIDTH);
        if (clientHeight > 0) setPaneHeight(clientHeight);
        setScrollbarWidth(Math.max(0, scroller.offsetWidth - clientWidth));
    }, []);

    const draw = useCallback(() => {
        const scroller = scrollRef.current;
        if (!scroller) return;
        measurePane(scroller);

        const canvas = canvasRef.current;
        const column = contentRef.current;
        if (!canvas || !column) return;

        const layout = layoutReaderMap(measureDocument(scroller, column, lines, fontSize));
        if (layout.mapH) {
            paintMap(canvas, READER_MINIMAP_WIDTH - PAD_X * 2, layout.mapH, layout.rows, layout.boxes);
        }
        mapHeightRef.current = layout.mapH;
        setMapHeight(layout.mapH);
        viewportHeightRef.current = cardHeight(layout.mapH, scroller.clientHeight);
        syncIndicator();
    }, [scrollRef, contentRef, lines, fontSize, measurePane, syncIndicator]);

    // The frame callback reads the latest draw, so a frame scheduled before a
    // content change never paints the old text.
    const drawRef = useRef(draw);
    drawRef.current = draw;

    const scheduleDraw = useCallback(() => {
        if (rafRef.current) return;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = 0;
            drawRef.current();
        });
    }, []);

    // Scroll only moves the slider and translates the canvas; it never repaints.
    // A resize of the pane or of the rendered page (an image loading, a diagram
    // rendering, math arriving) re-lays out the map.
    useEffect(() => {
        const scroller = scrollRef.current;
        if (!scroller) return;

        const onScroll = () => syncIndicator();
        scroller.addEventListener("scroll", onScroll, { passive: true });

        const ro = new ResizeObserver(() => scheduleDraw());
        ro.observe(scroller);
        const column = contentRef.current;
        if (column) ro.observe(column);

        return () => {
            scroller.removeEventListener("scroll", onScroll);
            ro.disconnect();
            if (rafRef.current) {
                cancelAnimationFrame(rafRef.current);
                rafRef.current = 0;
            }
        };
    }, [scrollRef, contentRef, syncIndicator, scheduleDraw]);

    // Repaint when the text, the theme, the typography, the reader column, or
    // visibility (widening the window back past the minimum) changes. Deferred a
    // frame, never painted in this effect: ThemeProvider writes the new theme's
    // color tokens onto <html> in its own effect, and React runs a child's
    // effects before its ancestors', so painting here would read the colors of
    // the theme being replaced. The same goes for the type scale.
    useEffect(() => {
        scheduleDraw();
    }, [lines, theme, font, fontSize, readerWidth, paneTooNarrow, scheduleDraw]);

    const scrollToY = useCallback((clientY: number) => {
        const viewport = viewportRef.current;
        const scroller = scrollRef.current;
        if (!viewport || !scroller) return;

        const rect = viewport.getBoundingClientRect();
        const mapH = mapHeightRef.current;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (!mapH || !maxScroll || !rect.height) return;

        // The map is the page scaled, so a point on it is the same fraction of
        // the page. Center that point in the pane.
        const slid = mapOffset(mapH, rect.height, scroller.scrollTop / maxScroll);
        const fraction = Math.min(1, Math.max(0, (clientY - rect.top + slid) / mapH));
        const target = fraction * scroller.scrollHeight - scroller.clientHeight / 2;
        scroller.scrollTop = Math.max(0, Math.min(maxScroll, target));
    }, [scrollRef]);

    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDragging(true);
        scrollToY(e.clientY);
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (dragging) scrollToY(e.clientY);
    };
    const endDrag = (e: React.PointerEvent) => {
        (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
        setDragging(false);
    };

    const onWheel = (e: React.WheelEvent) => {
        // A trackpad pinch arrives as a wheel event with ctrlKey set: that is a
        // zoom, not a scroll.
        if (e.ctrlKey) return;
        const scroller = scrollRef.current;
        if (!scroller) return;
        const unit = e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? scroller.clientHeight : 1;
        scroller.scrollTop += e.deltaY * unit;
    };

    if (paneTooNarrow) return null;

    const sliderAlpha = dragging ? 30 : hovering ? 20 : 12;

    return (
        <div
            data-reader-minimap
            aria-hidden="true"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerEnter={() => setHovering(true)}
            onPointerLeave={() => setHovering(false)}
            onWheel={onWheel}
            style={{
                width: READER_MINIMAP_WIDTH,
                top: findBarOpen ? TOP_BELOW_FIND : TOP_REST,
                right: scrollbarWidth,
                padding: `${PAD_Y}px ${PAD_X}px`,
            }}
            className={`absolute z-20 cursor-pointer select-none bg-[var(--bg-primary)]/85 backdrop-blur-sm transition-[top,opacity] duration-150 ${dragging || hovering ? "opacity-100" : "opacity-80"}`}
        >
            <div
                ref={viewportRef}
                className="relative w-full overflow-hidden"
                style={{ height: viewportHeight }}
            >
                <canvas
                    ref={canvasRef}
                    className="absolute top-0 left-0 will-change-transform"
                    style={{
                        height: mapHeight || undefined,
                        transform: `translateY(${-offset}px)`,
                    }}
                />
                <div
                    data-minimap-slider
                    className="absolute left-0 right-0 pointer-events-none transition-[background-color] duration-100"
                    style={{
                        top: indicator.top,
                        height: indicator.height,
                        backgroundColor: `color-mix(in srgb, var(--text-primary) ${sliderAlpha}%, transparent)`,
                    }}
                />
            </div>
        </div>
    );
}
