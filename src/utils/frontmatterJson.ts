/**
 * JSON frontmatter: a JSON object at the very top of a note, as Hugo reads it.
 *
 * The object must start at the first character, end with `}` on a line of its
 * own content, and parse as strict JSON. A note that opens with a template tag
 * like `{{< figure >}}` fails the parse and stays prose.
 *
 * Edits are surgical: a changed value has exactly its own span replaced, so the
 * object's indentation and key order survive. Arrays keep their layout, which
 * jsonc-parser's formatter would not (it spreads a one-line array over lines).
 */

import { applyEdits, findNodeAtLocation, modify, parseTree, type FormattingOptions } from "jsonc-parser";
import { keepSurvivors, layoutArray, sameValue, type FrontmatterValue } from "./frontmatterValue";

type Kind = "scalar" | "array" | "raw";

const isScalar = (x: unknown): x is string | number | boolean =>
    typeof x === "string" || typeof x === "number" || typeof x === "boolean";

/** One past the `}` that closes the object opening at 0, or -1. */
function objectEnd(s: string): number {
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '"') {
            for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++;
        } else if (c === "{" || c === "[") {
            depth++;
        } else if (c === "}" || c === "]") {
            if (--depth === 0) return c === "}" ? i + 1 : -1;
        }
    }
    return -1;
}

/** The object and the line break after it, or null when the source does not open with one. */
export function matchJson(source: string): { block: string; inner: string } | null {
    if (!source.startsWith("{")) return null;
    const end = objectEnd(source);
    if (end === -1) return null;
    const after = /^[ \t]*(?:\r?\n|$)/.exec(source.slice(end));
    if (!after) return null;
    const inner = source.slice(0, end);
    try {
        const v: unknown = JSON.parse(inner);
        if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    } catch {
        return null;
    }
    return { block: inner + after[0], inner };
}

function classify(v: unknown): { value: FrontmatterValue; kind: Kind } {
    if (isScalar(v)) return { value: v, kind: "scalar" };
    if (Array.isArray(v) && v.every(isScalar)) return { value: v.map(String), kind: "array" };
    // null, a nested object, a list of objects: shown as its JSON text.
    return { value: JSON.stringify(v), kind: "raw" };
}

function readObject(inner: string): Record<string, unknown> {
    return JSON.parse(inner) as Record<string, unknown>;
}

export function parseJson(inner: string): Record<string, FrontmatterValue> {
    const data: Record<string, FrontmatterValue> = {};
    for (const [k, v] of Object.entries(readObject(inner))) data[k] = classify(v).value;
    return data;
}

function formatting(inner: string): FormattingOptions {
    const indent = /\n([ \t]+)"/.exec(inner)?.[1] ?? "  ";
    return {
        insertSpaces: !indent.startsWith("\t"),
        tabSize: indent.startsWith("\t") ? 4 : indent.length,
        eol: inner.includes("\r\n") ? "\r\n" : "\n",
    };
}

/** The new text for a value whose span is `raw`. */
function rewrite(old: unknown, kind: Kind, v: FrontmatterValue, raw: string): string {
    if (Array.isArray(v) && kind === "array") {
        const items = old as (string | number | boolean)[];
        // Each surviving item keeps its text, a number stays a number.
        const kept = keepSurvivors(items.map(String), items.map((x) => ({ raw: JSON.stringify(x) })), v, (s) => ({
            raw: JSON.stringify(s),
        }));
        return layoutArray(raw, kept, false);
    }
    if (kind === "raw" && typeof v === "string") {
        // An edit that is still JSON goes back as written; anything else is a string.
        try {
            JSON.parse(v);
            return v.trim();
        } catch {
            return JSON.stringify(v);
        }
    }
    return JSON.stringify(v);
}

/**
 * Apply the card's new map to the object, touching only what changed. Returns
 * the new object text, or null when no key is left and the block should go.
 */
export function updateJson(inner: string, next: Record<string, FrontmatterValue>): string | null {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(next, k);
    const old = readObject(inner);
    const root = parseTree(inner);

    // Changed values first, all against the one tree, bottom up.
    const ops: { offset: number; length: number; text: string }[] = [];
    for (const [k, v] of Object.entries(old)) {
        if (!has(k)) continue;
        const { value, kind } = classify(v);
        if (sameValue(next[k], value)) continue;
        const node = root && findNodeAtLocation(root, [k]);
        if (!node) continue;
        const raw = inner.slice(node.offset, node.offset + node.length);
        ops.push({ offset: node.offset, length: node.length, text: rewrite(v, kind, next[k], raw) });
    }
    ops.sort((a, b) => b.offset - a.offset);
    let out = inner;
    for (const op of ops) out = out.slice(0, op.offset) + op.text + out.slice(op.offset + op.length);

    // Removed and added keys reshape the object, which is what modify() is for.
    const formattingOptions = formatting(inner);
    for (const k of Object.keys(old)) {
        if (!has(k)) out = applyEdits(out, modify(out, [k], undefined, { formattingOptions }));
    }
    for (const k of Object.keys(next)) {
        if (!Object.prototype.hasOwnProperty.call(old, k)) {
            out = applyEdits(out, modify(out, [k], next[k], { formattingOptions }));
        }
    }

    return Object.keys(readObject(out)).length === 0 ? null : out;
}
