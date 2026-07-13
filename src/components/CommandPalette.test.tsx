// The palette's rows had the same defect as the settings Selects: hovering a row
// scrolled it "into view", which moved it out from under the press, and since the
// command hung off the row's click — and a click only fires when pointerdown and
// pointerup land on the same element — WebView2 dropped it. macOS never showed
// it, because WKWebView is forgiving about the same sequence.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";

afterEach(cleanup);

const COMMANDS: PaletteCommand[] = [
    { id: "open", label: "Open File", section: "File", run: vi.fn() },
    { id: "save", label: "Save File", section: "File", run: vi.fn() },
    { id: "theme", label: "Change Theme", section: "View", run: vi.fn() },
];

const setup = (items = COMMANDS) => {
    const onClose = vi.fn();
    render(<CommandPalette isOpen items={items} onClose={onClose} />);
    return { onClose, rows: () => screen.getAllByRole("option") };
};

describe("CommandPalette", () => {
    it("runs the command released on, even if the press began on another row", () => {
        const run = vi.fn();
        const { rows } = setup([...COMMANDS.slice(0, 2), { id: "x", label: "Export", section: "File", run }]);
        fireEvent.pointerDown(rows()[0]);
        fireEvent.pointerUp(rows()[2]);
        expect(run).toHaveBeenCalled();
    });

    // pointerup fires for every mouse button; click fired for none but the
    // primary. Without the guard, middle-clicking a row ran its command.
    it("runs a command on the primary button only", () => {
        const run = vi.fn();
        const { rows } = setup([...COMMANDS.slice(0, 2), { id: "x", label: "Export", section: "File", run }]);
        for (const button of [1, 2]) {   // middle, secondary
            fireEvent.pointerDown(rows()[2], { button });
            fireEvent.pointerUp(rows()[2], { button });
        }
        expect(run).not.toHaveBeenCalled();
    });

    // A press stamped by a gesture that ended elsewhere reads like a fresh one, so
    // the next release over a row would run a command nobody pressed.
    it("does not run a command from a press that began outside the list", () => {
        const run = vi.fn();
        const { rows } = setup([...COMMANDS.slice(0, 2), { id: "x", label: "Export", section: "File", run }]);
        const input = screen.getByLabelText("Search commands");

        fireEvent.pointerDown(rows()[0]);   // a press on a row...
        fireEvent.pointerUp(input);         // ...abandoned off the list
        expect(run).not.toHaveBeenCalled();

        fireEvent.pointerDown(input);       // the next press starts outside it
        fireEvent.pointerUp(rows()[2]);
        expect(run).not.toHaveBeenCalled();
    });

    it("scrolls the list for the keyboard cursor but never for the pointer", () => {
        const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
        const { rows } = setup();
        scrollIntoView.mockClear();   // the first row scrolls into view on open

        fireEvent.pointerEnter(rows()[2]);
        expect(scrollIntoView).not.toHaveBeenCalled();

        // On the input, which is where the trap puts focus — the palette's keydown
        // handler is on the inner panel, not the overlay that carries role=dialog.
        fireEvent.keyDown(screen.getByLabelText("Search commands"), { key: "ArrowDown" });
        expect(scrollIntoView).toHaveBeenCalled();
        scrollIntoView.mockRestore();
    });

    it("does not run a command when the list scrolled under the press", () => {
        const run = vi.fn();
        const { rows } = setup([...COMMANDS.slice(0, 2), { id: "x", label: "Export", section: "File", run }]);

        // jsdom has no layout, so scrollTop is a constant 0. Fake the scroll.
        let scrollTop = 0;
        Object.defineProperty(screen.getByRole("listbox"), "scrollTop", {
            get: () => scrollTop,
            configurable: true,
        });

        fireEvent.pointerDown(rows()[2], { pointerType: "touch" });
        scrollTop = 40;   // the finger dragged the list
        fireEvent.pointerUp(rows()[2]);
        expect(run).not.toHaveBeenCalled();
    });

    // These rows are real buttons inside a focus trap, unlike the Selects' <li>,
    // so Tab reaches them and Space has to keep working. A keyboard-synthesised
    // click carries detail === 0; the pointer's click is ignored because pointerup
    // already ran the command, and letting both through would run it twice.
    it("activates from the keyboard without double-running the pointer's command", () => {
        const run = vi.fn();
        const { rows } = setup([...COMMANDS.slice(0, 2), { id: "x", label: "Export", section: "File", run }]);

        fireEvent.click(rows()[2], { detail: 0 });   // Space on a focused row
        expect(run).toHaveBeenCalledTimes(1);

        // A full mouse press: pointerup runs it, the trailing click must not.
        fireEvent.pointerDown(rows()[2]);
        fireEvent.pointerUp(rows()[2]);
        fireEvent.click(rows()[2], { detail: 1 });
        expect(run).toHaveBeenCalledTimes(2);
    });
});
