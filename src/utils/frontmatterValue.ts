/**
 * What the YAML, TOML and JSON frontmatter editors share: the value type the
 * Properties card works in, the test for "the card left this alone", and the
 * rewriting of an array that keeps the layout it was written in.
 */

export type FrontmatterValue = string | number | boolean | string[];

/**
 * Whether the card left a value alone.
 *
 * A text input cannot hold a newline: the browser strips them from its value. So
 * a multi-line value that comes back with exactly its newlines missing was only
 * focused and blurred, not edited, and must not be flattened onto one line.
 */
export function sameValue(next: FrontmatterValue, old: FrontmatterValue): boolean {
    if (Array.isArray(next) && Array.isArray(old)) {
        return next.length === old.length && next.every((x, i) => x === old[i]);
    }
    if (typeof next === "string" && typeof old === "string" && old.includes("\n")) {
        return next === old || next === old.replace(/[\r\n]/g, "");
    }
    return next === old;
}

/**
 * The card's new list of item strings, mapped back to the items as written: an
 * item that survived keeps its original text (its quoting, or its type in a
 * list of numbers), and only a new item goes through `fresh`.
 */
export function keepSurvivors<T>(shown: string[], written: T[], next: string[], fresh: (s: string) => T): T[] {
    const used = new Set<number>();
    return next.map((s) => {
        const k = shown.findIndex((x, n) => x === s && !used.has(n) && n < written.length);
        if (k === -1) return fresh(s);
        used.add(k);
        return written[k];
    });
}

export interface ArrayItem {
    /** The item as written. */
    raw: string;
    /** A comment after the item on its line, `#` included (TOML only). */
    comment?: string;
}

/**
 * Write `items` as an array laid out like `original`, the old array's text with
 * its brackets. A one-line array stays on one line with the same separator and
 * padding; a multi-line one keeps one item per line at the old indentation.
 * `trailingComma` puts a comma after the last item of a multi-line array.
 */
export function layoutArray(original: string, items: ArrayItem[], trailingComma: boolean): string {
    if (!original.includes("\n")) {
        if (items.length === 0) return "[]";
        const sep = items.length > 1 && !/,\s/.test(original) && original.includes(",") ? "," : ", ";
        const pad = /^\[[ \t]/.test(original) ? " " : "";
        return `[${pad}${items.map((x) => x.raw).join(sep)}${pad}]`;
    }
    if (items.length === 0) return "[]";
    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    const lines = original.split(/\r?\n/);
    const indent = lines.slice(1).find((l) => l.trim() && l.trim() !== "]")?.match(/^[ \t]*/)?.[0] || "  ";
    const closeIndent = /^[ \t]*\]$/.test(lines[lines.length - 1]) ? lines[lines.length - 1].slice(0, -1) : "";
    const body = items.map((x, n) => {
        const comma = n < items.length - 1 || trailingComma ? "," : "";
        return indent + x.raw + comma + (x.comment ? ` ${x.comment}` : "");
    });
    return `[${eol}${body.join(eol)}${eol}${closeIndent}]`;
}
