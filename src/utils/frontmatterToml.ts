/**
 * TOML frontmatter: the `+++` block Hugo and Zola put at the top of a note.
 *
 * Like the YAML editor, this one is surgical. A scan finds every `key = value`
 * and the exact span of its value, and an edit from the Properties card
 * replaces only that span, so comments, key order, quoting and layout survive.
 * Decoding a value (escapes, multi-line strings, `1_000`, dates) is left to a
 * real TOML parser rather than reimplemented here.
 *
 * The card shows the keys of the root table and of each `[table]`, the latter
 * as `table.key`. Keys under an `[[array of tables]]` repeat once per element,
 * so they are not shown and never touched.
 */

import { parse } from "smol-toml";
import { keepSurvivors, layoutArray, sameValue, type ArrayItem, type FrontmatterValue } from "./frontmatterValue";

/** Fenced by `+++` lines, the closer optionally at the very end of the file. */
export const TOML_FENCE = /^\+\+\+[ \t]*\r?\n([\s\S]*?)\r?\n\+\+\+[ \t]*(?:\r?\n|$)/;

type Kind = "scalar" | "date" | "array" | "raw";

interface Entry {
    /** The key as the card shows it: `table.key` inside a `[table]`. */
    key: string;
    value: FrontmatterValue;
    kind: Kind;
    /** Start of the entry's first line, and the end of its last (before the EOL). */
    start: number;
    end: number;
    /** The value as written, trailing comment and whitespace excluded. */
    valueStart: number;
    valueEnd: number;
}

interface Scan {
    entries: Entry[];
    /** Whether every line read as TOML: a key, a table header, a comment or blank. */
    ok: boolean;
}

/** One past the end of the string that opens at `i`, single-line or multi-line. */
function skipString(s: string, i: number): number {
    const triple = s.slice(i, i + 3);
    if (triple === '"""' || triple === "'''") {
        let j = i + 3;
        while (j < s.length) {
            if (triple === '"""' && s[j] === "\\") { j += 2; continue; }
            if (s.startsWith(triple, j)) {
                j += 3;
                // Up to two quotes may sit against the closer: """a"""" is `a"`.
                for (let extra = 0; extra < 2 && s[j] === triple[0]; extra++) j++;
                return j;
            }
            j++;
        }
        return s.length;
    }
    const q = s[i];
    let j = i + 1;
    while (j < s.length && s[j] !== q && s[j] !== "\n") j += q === '"' && s[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, s.length);
}

/**
 * Walk from `i` past strings, nested brackets and comments, and return the first
 * index where `stop` holds at the starting depth.
 */
function scanTo(s: string, i: number, stop: (c: string) => boolean): number {
    let depth = 0;
    while (i < s.length) {
        const c = s[i];
        if (depth === 0 && stop(c)) return i;
        if (c === '"' || c === "'") { i = skipString(s, i); continue; }
        if (c === "#") {
            const nl = s.indexOf("\n", i);
            i = nl === -1 ? s.length : nl;
            continue;
        }
        if (c === "[" || c === "{") depth++;
        else if (c === "]" || c === "}") depth--;
        i++;
    }
    return i;
}

/** The end of the value that starts at `i`: where its line ends or its comment starts, whitespace trimmed. */
function valueEnd(s: string, i: number): number {
    let end = scanTo(s, i, (c) => c === "\n" || c === "#");
    while (end > i && /\s/.test(s[end - 1])) end--;
    return end;
}

function decode(raw: string): { value: FrontmatterValue; kind: Kind } {
    let v: unknown;
    try {
        v = parse(`v = ${raw}`).v;
    } catch {
        return { value: raw, kind: "raw" };
    }
    if (typeof v === "string" || typeof v === "boolean") return { value: v, kind: "scalar" };
    if (typeof v === "number") return Number.isFinite(v) ? { value: v, kind: "scalar" } : { value: raw, kind: "raw" };
    // TomlDate extends Date. Shown as written, since that is the TOML form.
    if (v instanceof Date) return { value: raw, kind: "date" };
    if (Array.isArray(v) && v.every((x) => ["string", "number", "boolean"].includes(typeof x))) {
        return { value: v.map(String), kind: "array" };
    }
    return { value: raw, kind: "raw" };
}

const BARE_KEY = "[A-Za-z0-9_-]+";
const QUOTED_KEY = `"(?:[^"\\\\\\n]|\\\\.)*"|'[^'\\n]*'`;
const SIMPLE_KEY = `(?:${BARE_KEY}|${QUOTED_KEY})`;
const KEY_LINE = new RegExp(`^[ \\t]*(${SIMPLE_KEY}(?:[ \\t]*\\.[ \\t]*${SIMPLE_KEY})*)[ \\t]*=[ \\t]*`);
const HEADER = new RegExp(`^(\\[\\[?)[ \\t]*(${SIMPLE_KEY}(?:[ \\t]*\\.[ \\t]*${SIMPLE_KEY})*)[ \\t]*\\]\\]?[ \\t]*(?:#.*)?$`);

function scan(s: string): Scan {
    const entries: Entry[] = [];
    let table = "";
    let arrayTable = false;
    let ok = true;
    let i = 0;
    while (i < s.length) {
        let nl = s.indexOf("\n", i);
        if (nl === -1) nl = s.length;
        const line = s.slice(i, nl);
        const t = line.trim();

        if (!t || t.startsWith("#")) { i = nl + 1; continue; }

        if (t.startsWith("[")) {
            const h = HEADER.exec(t);
            if (!h) ok = false;
            arrayTable = !!h && h[1] === "[[";
            table = h ? h[2] : "";
            i = nl + 1;
            continue;
        }

        const k = KEY_LINE.exec(line);
        if (!k) { ok = false; i = nl + 1; continue; }

        const vStart = i + k[0].length;
        const vEnd = valueEnd(s, vStart);
        let next = s.indexOf("\n", vEnd);
        if (next === -1) next = s.length;
        const end = s[next - 1] === "\r" ? next - 1 : next;
        if (!arrayTable) {
            entries.push({
                key: (table ? `${table}.` : "") + k[1],
                ...decode(s.slice(vStart, vEnd)),
                start: i,
                end,
                valueStart: vStart,
                valueEnd: vEnd,
            });
        }
        i = next + 1;
    }
    return { entries, ok };
}

/** Whether a `+++` block's contents read as TOML, so a ruled-off passage of prose is not taken for one. */
export function looksLikeToml(inner: string): boolean {
    return scan(inner).ok;
}

export function parseToml(inner: string): Record<string, FrontmatterValue> {
    const data: Record<string, FrontmatterValue> = {};
    for (const e of scan(inner).entries) data[e.key] = e.value;
    return data;
}

const ESCAPES: Record<string, string> = { "\\": "\\\\", '"': '\\"', "\n": "\\n", "\t": "\\t", "\r": "\\r", "\b": "\\b", "\f": "\\f" };

const basicString = (v: string): string =>
    // eslint-disable-next-line no-control-regex
    `"${v.replace(/[\\"\u0000-\u001f\u007f]/g, (c) => ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`;

function formatNumber(v: number): string {
    if (Number.isNaN(v)) return "nan";
    if (!Number.isFinite(v)) return v > 0 ? "inf" : "-inf";
    return String(v);
}

/** A string in the quoting style the old value used, where that style can hold it. */
function formatString(v: string, raw: string): string {
    // eslint-disable-next-line no-control-regex
    if (raw.startsWith("'") && !raw.startsWith("'''") && !/['\u0000-\u001f\u007f]/.test(v)) return `'${v}'`;
    return basicString(v);
}

/** Whether `text` is a TOML value of its own, and if `want` is given, of that kind. */
function validValue(text: string, want?: "date"): boolean {
    try {
        const v = parse(`v = ${text}`).v;
        return want !== "date" || v instanceof Date;
    } catch {
        return false;
    }
}

/** The items of an array as written, each with the comment on its line. */
function arrayItems(raw: string): { items: ArrayItem[]; trailingComma: boolean } {
    const items: ArrayItem[] = [];
    let trailingComma = false;
    let newlineSinceItem = true;
    let i = 1;
    const close = raw.length - 1;
    while (i < close) {
        const c = raw[i];
        if (c === "\n") { newlineSinceItem = true; i++; continue; }
        if (/\s/.test(c)) { i++; continue; }
        if (c === ",") { trailingComma = true; i++; continue; }
        if (c === "#") {
            let nl = raw.indexOf("\n", i);
            if (nl === -1 || nl > close) nl = close;
            const comment = raw.slice(i, nl).trimEnd();
            // A comment on an item's own line travels with it; a comment on a
            // line by itself has no item to follow, and goes when the list is edited.
            if (items.length && !newlineSinceItem) items[items.length - 1].comment = comment;
            i = nl;
            continue;
        }
        const end = scanTo(raw, i, (ch) => ch === "," || ch === "]" || ch === "#" || ch === "\n");
        items.push({ raw: raw.slice(i, end).trim() });
        trailingComma = false;
        newlineSinceItem = false;
        i = end;
    }
    return { items, trailingComma };
}

function rewrite(e: Entry, v: FrontmatterValue, s: string): string {
    const raw = s.slice(e.valueStart, e.valueEnd);
    if (Array.isArray(v)) {
        if (e.kind === "array") {
            const { items, trailingComma } = arrayItems(raw);
            const kept = keepSurvivors(e.value as string[], items, v, (x) => ({ raw: basicString(x) }));
            return layoutArray(raw, kept, trailingComma);
        }
        return `[${v.map(basicString).join(", ")}]`;
    }
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number") return formatNumber(v);
    if (e.kind === "date") return validValue(v, "date") ? v.trim() : basicString(v);
    // An inline table or the like, shown as its TOML text: an edit that is still
    // valid TOML goes back as written, anything else becomes a string.
    if (e.kind === "raw") return validValue(v) ? v.trim() : basicString(v);
    return formatString(v, raw);
}

const formatKey = (k: string): string => (/^[A-Za-z0-9_-]+$/.test(k) ? k : basicString(k));

function formatNew(v: FrontmatterValue): string {
    if (Array.isArray(v)) return `[${v.map(basicString).join(", ")}]`;
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number") return formatNumber(v);
    return basicString(v);
}

/**
 * Apply the card's new map to the block's contents, touching only what changed.
 * Returns the new contents, or null when no key is left and the block should go.
 */
export function updateToml(inner: string, next: Record<string, FrontmatterValue>): string | null {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(next, k);
    const eol = inner.includes("\r\n") ? "\r\n" : "\n";
    const { entries } = scan(inner);
    const current = new Map<string, Entry>();
    for (const e of entries) current.set(e.key, e);

    const ops: { from: number; to: number; text: string }[] = [];
    for (const e of entries) {
        if (has(e.key)) continue;
        // The whole line goes, with its line break (or the one before it, on the last line).
        let from = e.start;
        let to = e.end;
        if (inner.startsWith(eol, to)) to += eol.length;
        else if (from >= eol.length && inner.slice(from - eol.length, from) === eol) from -= eol.length;
        ops.push({ from, to, text: "" });
    }
    for (const [key, e] of current) {
        if (!has(key) || sameValue(next[key], e.value)) continue;
        ops.push({ from: e.valueStart, to: e.valueEnd, text: rewrite(e, next[key], inner) });
    }

    // A new key belongs to the root table, so it goes after the last root key
    // (or at the top), never under whatever [table] happens to come last.
    const added = Object.keys(next).filter((k) => !current.has(k)).map((k) => `${formatKey(k)} = ${formatNew(next[k])}`);
    if (added.length > 0) {
        const firstHeader = /^[ \t]*\[/m.exec(inner)?.index ?? Infinity;
        const lastRoot = entries.filter((e) => e.start < firstHeader).pop();
        if (lastRoot) ops.push({ from: lastRoot.end, to: lastRoot.end, text: eol + added.join(eol) });
        else if (inner.trim()) ops.push({ from: 0, to: 0, text: added.join(eol) + eol });
        else ops.push({ from: 0, to: inner.length, text: added.join(eol) });
    }

    ops.sort((a, b) => b.from - a.from);
    let out = inner;
    for (const op of ops) out = out.slice(0, op.from) + op.text + out.slice(op.to);

    // Nothing left at all: drop the block, as the YAML editor does.
    return out.trim() ? out : null;
}
