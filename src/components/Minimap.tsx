import { useEffect, useRef, useState, useCallback } from "react";
import { EditorView } from "@codemirror/view";
import { useTheme } from "../context/useTheme";
import { mapOffset, sliderRect } from "../utils/minimapGeometry";
import { MINIMAP_PAD_X, paintMinimapCanvas } from "../utils/minimapCanvas";

/** Width of the minimap column, px. Mirrored by the width the editor container
 *  reserves in CodeEditor.tsx — keep the two in step. */
export const MINIMAP_WIDTH = 80;

interface MinimapProps {
    view: EditorView;
    /** The current document. Not read directly — it's the redraw signal, since
     *  the canvas has to repaint whenever the text changes. */
    content: string;
    /** Whether the editor wraps long lines. Decides how many rows a line occupies
     *  in the overview, so the map has to be repainted when it changes. */
    wordWrap: boolean;
}

/**
 * A VS Code-style document overview down the editor's right margin.
 *
 * Deliberately NOT a CodeMirror extension — it only needs to read the view's
 * geometry, and staying outside CM's internals keeps it clear of the height
 * map, the merge view's compartment, and the facet system. It's a canvas plus a
 * viewport indicator, positioned by the editor's own layout.
 *
 * Two things it must never do:
 *  - count logical lines. Word wrap is ON by default and this is a prose
 *    editor, so one markdown paragraph is routinely one logical line and twenty
 *    visual rows. All geometry comes from view.lineBlockAt() / contentHeight,
 *    which are wrap-aware.
 *  - cache its colors across a theme switch. Themes here flip a `data-theme`
 *    attribute on <html> rather than touching the editor's DOM, so the redraw
 *    is keyed off the theme from context.
 */
export function Minimap({ view, content, wordWrap }: MinimapProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const [indicator, setIndicator] = useState({ top: 0, height: 0 });
    /** How far the map is slid within the column. Applied as a transform, so
     *  scrolling never touches the canvas. */
    const [offset, setOffset] = useState(0);
    /** Height of the whole map, px — the canvas is this tall, not the column. */
    const [mapHeight, setMapHeight] = useState(0);
    const [dragging, setDragging] = useState(false);
    const [hovering, setHovering] = useState(false);
    // Identity, not value: CodeMirror dedupes measure requests carrying the same
    // key, so a burst of edits collapses into one repaint per cycle.
    const measureKeyRef = useRef({});
    /** The map's own height, read by the scroll handler without re-subscribing. */
    const mapHeightRef = useRef(0);

    // Theme changes the colors the canvas is painted with; font and size change
    // the editor's character width, which changes where lines wrap and therefore
    // how many rows each occupies.
    const { theme, font, fontSize } = useTheme();

    /** Columns across the editor — how many characters fit before it wraps.
     *  Depends only on the font and the pane width, never on scrolling. */
    const columnsPerRow = useCallback((): number => {
        if (!wordWrap) return Infinity;
        const charW = view.defaultCharacterWidth || 8;
        const contentW = view.contentDOM.clientWidth || view.scrollDOM.clientWidth;
        if (!contentW || !charW) return Infinity;
        return Math.max(20, Math.floor(contentW / charW));
    }, [view, wordWrap]);

    /** Move the map and its slider. Runs on every scroll frame and does NOT
     *  repaint: the canvas holds the whole document, so scrolling only translates
     *  it. Driven by the scroll FRACTION, so CodeMirror revising its height
     *  estimates can nudge the slide but can never re-lay-out the map. */
    const syncIndicator = useCallback(() => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        const scroller = view.scrollDOM;
        const columnH = wrap.clientHeight;
        const scrollH = scroller.scrollHeight;
        const viewportH = scroller.clientHeight;
        // Hidden (reader mode) or not laid out yet — nothing to divide by.
        if (!columnH || !viewportH || !scrollH) return;

        const mapH = mapHeightRef.current;
        if (!mapH) return;

        const maxScroll = Math.max(1, scrollH - viewportH);
        const scrollFraction = scroller.scrollTop / maxScroll;
        const visibleFraction = viewportH / scrollH;

        setIndicator(sliderRect(mapH, columnH, scrollFraction, visibleFraction));
        setOffset(mapOffset(mapH, columnH, scrollFraction));
    }, [view]);

    /** Repaint the document overview — the WHOLE document, onto a canvas as tall
     *  as the map needs to be. Scrolling only slides it. */
    const draw = useCallback(() => {
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap) return;

        const cssW = MINIMAP_WIDTH - MINIMAP_PAD_X * 2;
        const columnH = wrap.clientHeight;
        // display:none (reader mode) or nothing laid out yet: bail before dividing.
        if (!columnH) return;

        const doc = view.state.doc;
        // Lay the map out ourselves, from the text, not from view.lineBlockAt():
        // CodeMirror revises height estimates as lines scroll into view, which
        // would make the overview jump under the slider.
        const cssH = paintMinimapCanvas(
            canvas,
            { count: doc.lines, lineAt: (i) => doc.line(i + 1).text },
            columnsPerRow(),
            cssW,
        );
        if (!cssH) return;
        setMapHeight(cssH);
        mapHeightRef.current = cssH;
    }, [view, columnsPerRow]);

    /**
     * Queue a repaint through CodeMirror's own measure cycle rather than a bare
     * requestAnimationFrame.
     *
     * Two reasons, both bugs we'd otherwise own. CodeMirror re-measures its
     * height map in a frame it schedules itself, and React runs child effects
     * before parent ones — so a raw rAF booked here fires BEFORE the editor has
     * re-measured after a font or size change, and the canvas would be scaled
     * from a stale contentHeight until the next keystroke. A `read` handler is
     * run inside CM's measure pass, after the layout it depends on is settled.
     *
     * It also removes the frame-handle bookkeeping (a cancelled handle left
     * behind would have latched the "already scheduled" guard on forever, and
     * StrictMode's mount→cleanup→remount does exactly that). `key` dedupes
     * repeated requests within a cycle, so a burst of keystrokes still paints
     * once, and CM drops the request outright if the view is destroyed first.
     */
    const scheduleDraw = useCallback(() => {
        view.requestMeasure({
            key: measureKeyRef.current,
            read: () => {
                draw();
                syncIndicator();
            },
        });
    }, [view, draw, syncIndicator]);

    // Scrolling NEVER repaints — it only slides the canvas and moves the slider.
    // That is the whole point of laying the map out from the text rather than from
    // CodeMirror's height map: there is nothing left for a scroll to invalidate.
    // Resizing does repaint, because the pane width decides where lines wrap.
    useEffect(() => {
        const scroller = view.scrollDOM;
        const onScroll = () => syncIndicator();
        scroller.addEventListener("scroll", onScroll, { passive: true });

        const ro = new ResizeObserver(scheduleDraw);
        ro.observe(scroller);
        if (wrapRef.current) ro.observe(wrapRef.current);

        scheduleDraw();
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            ro.disconnect();
        };
    }, [view, scheduleDraw, syncIndicator]);

    // Repaint when the text changes, when the theme changes the colors, and when
    // the font, size or wrap mode changes where lines break.
    useEffect(() => {
        scheduleDraw();
    }, [content, theme, font, fontSize, wordWrap, scheduleDraw]);

    /** Scroll the document so the clicked point sits mid-viewport. Inverts exactly
     *  the same slide offset the canvas is drawn with, or a click would land
     *  wherever the map happened to be slid to. */
    const scrollToY = useCallback((clientY: number) => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        const rect = wrap.getBoundingClientRect();
        const scroller = view.scrollDOM;
        const mapH = mapHeightRef.current;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (!mapH || !maxScroll) return;

        const slid = mapOffset(mapH, rect.height, scroller.scrollTop / maxScroll);
        // Where in the map you clicked, as a fraction of the document.
        const fraction = Math.min(1, Math.max(0, (clientY - rect.top + slid) / mapH));
        const target = fraction * scroller.scrollHeight - scroller.clientHeight / 2;
        scroller.scrollTop = Math.max(0, Math.min(maxScroll, target));
    }, [view]);

    // Pointer events cover mouse, trackpad and touch in one path. Capture means
    // a drag that leaves the minimap keeps scrolling until release.
    const onPointerDown = (e: React.PointerEvent) => {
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

    // Forward the wheel to the document, so the strip doesn't feel like a dead zone.
    const onWheel = (e: React.WheelEvent) => {
        view.scrollDOM.scrollTop += e.deltaY;
    };

    // VS Code's slider: a flat translucent band across the overview, square, no
    // border. It only reads as a "box" if its height is wrong — with the row
    // height capped it now frames exactly the lines on screen. Alphas are VS
    // Code's own: subtle at rest, brighter on hover, brightest while dragged.
    const sliderAlpha = dragging ? 30 : hovering ? 20 : 10;

    return (
        <div
            ref={wrapRef}
            aria-hidden="true"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerEnter={() => setHovering(true)}
            onPointerLeave={() => setHovering(false)}
            onWheel={onWheel}
            style={{ width: MINIMAP_WIDTH }}
            className="absolute inset-y-0 right-0 z-10 cursor-pointer select-none overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-gutter)]"
        >
            {/* The canvas holds the WHOLE document and is taller than the column
                when the map is at full density; the column clips it and this
                transform slides it. Scrolling therefore never repaints and never
                rescales — it only moves. */}
            <canvas
                ref={canvasRef}
                className="absolute top-0 will-change-transform"
                style={{
                    left: MINIMAP_PAD_X,
                    height: mapHeight || undefined,
                    transform: `translateY(${-offset}px)`,
                }}
            />
            <div
                className="absolute left-0 right-0 pointer-events-none transition-[background-color] duration-100"
                style={{
                    top: indicator.top,
                    height: indicator.height,
                    backgroundColor: `color-mix(in srgb, var(--text-primary) ${sliderAlpha}%, transparent)`,
                }}
            />
        </div>
    );
}
