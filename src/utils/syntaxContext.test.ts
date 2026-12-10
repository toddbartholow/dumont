import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { CODE_BLOCK_NODES, CODE_NODES, isInFrontmatter, isInSyntaxNode } from "./syntaxContext";

// The same language setup as the editor.
const state = (doc: string) => EditorState.create({ doc, extensions: [markdown()] });
const at = (doc: string, marker: string) => doc.indexOf(marker);

describe("isInSyntaxNode", () => {
    const doc = "Prose /here\n\n```\nls /etc\n```\n\n    indented /code\n\nInline `a/b` and after.\n";
    const s = state(doc);

    it("finds fenced and indented code blocks", () => {
        expect(isInSyntaxNode(s, at(doc, "/etc") + 1, CODE_BLOCK_NODES)).toBe(true);
        expect(isInSyntaxNode(s, at(doc, "/code") + 1, CODE_BLOCK_NODES)).toBe(true);
    });

    it("finds inline code only when asked for it", () => {
        expect(isInSyntaxNode(s, at(doc, "a/b") + 2, CODE_NODES)).toBe(true);
        expect(isInSyntaxNode(s, at(doc, "a/b") + 2, CODE_BLOCK_NODES)).toBe(false);
    });

    it("says no for prose", () => {
        expect(isInSyntaxNode(s, at(doc, "/here") + 1, CODE_NODES)).toBe(false);
        expect(isInSyntaxNode(s, at(doc, "and after"), CODE_NODES)).toBe(false);
    });
});

describe("isInFrontmatter", () => {
    it("is true inside the block and false after it", () => {
        const doc = "---\ntitle: A\n---\nbody";
        expect(isInFrontmatter(state(doc), at(doc, "title"))).toBe(true);
        expect(isInFrontmatter(state(doc), at(doc, "body"))).toBe(false);
    });

    it("is false for a document that opens with a horizontal rule", () => {
        const doc = "---\nJust prose.\n---\n";
        expect(isInFrontmatter(state(doc), at(doc, "prose"))).toBe(false);
    });
});
