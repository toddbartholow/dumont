import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { SlashMenu } from "./SlashMenu";

afterEach(cleanup);

const keydown = (init: KeyboardEventInit) => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    document.body.dispatchEvent(e);
    return e;
};

const mount = (query: string, onSelect = vi.fn(), onClose = vi.fn()) => {
    render(<SlashMenu isOpen position={{ x: 0, y: 0 }} query={query} onSelect={onSelect} onClose={onClose} />);
    return { onSelect, onClose };
};

describe("SlashMenu keys", () => {
    // " /etc/hosts" opens the menu, matches nothing and renders nothing. Its
    // handler still prevented the arrows and Escape, so the caret was stuck.
    it("leaves every key alone while nothing matches", () => {
        const { onClose, onSelect } = mount("zzzznothing");
        for (const key of ["ArrowDown", "ArrowUp", "Escape", "Enter", "Tab"]) {
            expect(keydown({ key }).defaultPrevented).toBe(false);
        }
        expect(onClose).not.toHaveBeenCalled();
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("takes the arrows and Enter while it shows commands", () => {
        const { onSelect } = mount("");
        expect(keydown({ key: "ArrowDown" }).defaultPrevented).toBe(true);
        expect(keydown({ key: "Enter" }).defaultPrevented).toBe(true);
        expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it("does not pick a command with the Enter that ends an IME composition", () => {
        const { onSelect } = mount("");
        expect(keydown({ key: "Enter", isComposing: true }).defaultPrevented).toBe(false);
        expect(onSelect).not.toHaveBeenCalled();
    });
});
