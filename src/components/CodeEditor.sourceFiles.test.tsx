// A TOML, YAML or JSON file opens in the same editor as a note, with the
// Markdown behavior switched off: no list continuation, no bold, no smart
// paste, no format toolbar. Tab indents with spaces and Mod-/ comments a line.
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { render, waitFor, cleanup, act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { CodeEditor } from "./CodeEditor";
import { TestProviders } from "../test/providers";
import { installCodeMirrorDomPolyfills } from "../test/codemirrorDom";
import { htmlToMarkdown } from "../utils/smartPaste";
import type { SourceLanguage } from "../utils/sourceFiles";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve([])) }));
vi.mock("../utils/smartPaste", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../utils/smartPaste")>()),
    htmlToMarkdown: vi.fn(async () => "**converted**"),
}));

beforeAll(installCodeMirrorDomPolyfills);
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

async function mount(content: string, language: SourceLanguage | null, showToolbar = false) {
    const ui = (lang: SourceLanguage | null) => (
        <TestProviders>
            <CodeEditor content={content} onChange={() => {}} language={lang} showToolbar={showToolbar} docSwapId={1} />
        </TestProviders>
    );
    const utils = render(ui(language));
    await waitFor(() => expect(utils.container.querySelector(".cm-editor")).toBeTruthy());
    const view = EditorView.findFromDOM(utils.container.querySelector(".cm-editor") as HTMLElement)!;
    return { view, setLanguage: (lang: SourceLanguage | null) => utils.rerender(ui(lang)) };
}

const key = (view: EditorView, k: string, init: KeyboardEventInit = {}) =>
    act(() => {
        view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
    });

function paste(view: EditorView, html: string, text: string) {
    const ev = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "clipboardData", {
        value: { getData: (t: string) => (t === "text/html" ? html : t === "text/plain" ? text : ""), items: [] },
    });
    view.contentDOM.dispatchEvent(ev);
}

describe("a config file in the editor", () => {
    it("does not continue a YAML list item on Enter, as a Markdown list would", async () => {
        const yaml = await mount("- a", "yaml");
        yaml.view.dispatch({ selection: { anchor: 3 } });
        key(yaml.view, "Enter");
        expect(yaml.view.state.doc.toString()).not.toContain("- a\n- ");
        cleanup();

        const md = await mount("- a", null);
        md.view.dispatch({ selection: { anchor: 3 } });
        key(md.view, "Enter");
        expect(md.view.state.doc.toString()).toBe("- a\n- ");
    });

    it("indents with spaces on Tab", async () => {
        const { view } = await mount("key:", "yaml");
        view.dispatch({ selection: { anchor: 0 } });
        key(view, "Tab");
        expect(view.state.doc.toString()).toBe("  key:");
    });

    it("leaves Mod-b alone, and comments the line on Mod-/", async () => {
        const { view } = await mount("a = 1", "toml");
        view.dispatch({ selection: { anchor: 0, head: 5 } });
        key(view, "b", { ctrlKey: true });
        expect(view.state.doc.toString()).toBe("a = 1");
        key(view, "/", { ctrlKey: true });
        expect(view.state.doc.toString()).toBe("# a = 1");
    });

    it("pastes the clipboard's plain text, not HTML turned into Markdown", async () => {
        const { view } = await mount("{}", "json");
        view.dispatch({ selection: { anchor: 1 } });
        paste(view, "<b>x</b>", '"x": 1');
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(htmlToMarkdown).not.toHaveBeenCalled();
        expect(view.state.doc.toString()).toBe('{"x": 1}');
    });

    it("hides the format toolbar", async () => {
        await mount("a = 1", "toml", true);
        expect(screen.queryByTitle("Heading 1")).toBeNull();
    });

    it("switches back to Markdown when a note's tab comes in", async () => {
        const { view, setLanguage } = await mount("x", "toml");
        setLanguage(null);
        view.dispatch({ selection: { anchor: 0, head: 1 } });
        key(view, "b", { ctrlKey: true });
        expect(view.state.doc.toString()).toBe("**x**");
    });
});
