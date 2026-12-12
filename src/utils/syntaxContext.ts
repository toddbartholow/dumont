// Where the caret is in the Markdown syntax tree. Editing helpers that make
// sense in prose (list continuation, table Tab, smart paste, the slash menu)
// must stand down inside code, where the same keys and text mean something
// else.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { matchFrontmatter } from "./frontmatter";

/** Fenced and indented code blocks. */
export const CODE_BLOCK_NODES: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock"]);
/** Code blocks plus inline `code` spans. */
export const CODE_NODES: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock", "InlineCode"]);

/**
 * Whether `pos` sits inside a node named in `names`. Looks at the node ending
 * at `pos` (side -1), so a caret just after the last character of a block
 * still counts as in it. Walks up through mounted trees, so a caret inside a
 * ```js fence (parsed as JavaScript) still finds the FencedCode around it.
 */
export function isInSyntaxNode(state: EditorState, pos: number, names: ReadonlySet<string>): boolean {
    for (let node: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, -1); node; ) {
        if (names.has(node.name)) return true;
        node = node.parent as { name: string; parent: unknown } | null;
    }
    return false;
}

/** Whether `pos` is inside the document's frontmatter block. */
export function isInFrontmatter(state: EditorState, pos: number): boolean {
    // The block is at the very start, so the first few KB are always enough.
    const head = state.doc.sliceString(0, Math.min(state.doc.length, 64 * 1024));
    const m = matchFrontmatter(head);
    return !!m && pos < m.block.length;
}
