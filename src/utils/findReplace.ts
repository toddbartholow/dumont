// Pure find-and-replace primitives, extracted from FindReplaceBar so the search
// and replacement logic can be unit-tested in isolation (the component only
// wires these to inputs and the editor). Plain-text and regex modes are both
// supported; invalid regex is treated as "no match" rather than throwing, so a
// half-typed pattern never breaks the editor. QUALITY-01.

export interface FindOptions {
    caseSensitive: boolean;
    regex: boolean;
}

/**
 * A user's regex, compiled the one way every function here uses it. `m` so `^`
 * and `$` match at line starts and ends: a document is many lines, and without
 * it `^#` found only a heading on the very first line.
 */
const userRegex = (needle: string, caseSensitive: boolean): RegExp =>
    new RegExp(needle, caseSensitive ? "gm" : "gim");

// Anything outside ASCII, lone surrogates included.
const NON_ASCII = /[\u0080-\uFFFF]/;
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Case-insensitive plain search over text that is not pure ASCII. Lowercasing
 * the haystack, as the ASCII path does, can change its length (`İ` lowercases
 * to two code units), which shifted every later offset. Unicode case folding
 * in the regex engine matches without rewriting the text, so offsets stay put.
 */
const foldingRegex = (needle: string): RegExp => new RegExp(escapeRegExp(needle), "giu");
const needsFolding = (haystack: string, needle: string, caseSensitive: boolean): boolean =>
    !caseSensitive && (NON_ASCII.test(haystack) || NON_ASCII.test(needle));

/**
 * Whether `needle` is a usable search pattern. Plain text is always valid; in
 * regex mode a pattern the engine can't compile (a half-typed `[`, a stray
 * `\d++`) is not. Lets the UI tell "invalid pattern" apart from "no matches",
 * which `findAll` collapses into the same empty result.
 */
export function isValidPattern(needle: string, regex: boolean): boolean {
    if (!regex || !needle) return true;
    try {
        userRegex(needle, true);
        return true;
    } catch {
        return false;
    }
}

export interface ReplaceResult {
    /** The full document text after the replacement. */
    content: string;
    /** Where the caret should land afterwards. */
    cursor: number;
}

/**
 * All start indices of `needle` in `haystack`, left to right. Returns `[]` for
 * an empty needle or an invalid regex. Matches never overlap: plain mode steps
 * past each hit, and regex mode advances past zero-width matches so a pattern
 * like `a*` can't loop forever.
 */
export function findAll(haystack: string, needle: string, caseSensitive: boolean, regex: boolean): number[] {
    if (!needle) return [];
    const result: number[] = [];

    if (regex || needsFolding(haystack, needle, caseSensitive)) {
        try {
            const re = regex ? userRegex(needle, caseSensitive) : foldingRegex(needle);
            let m: RegExpExecArray | null;
            while ((m = re.exec(haystack)) !== null) {
                result.push(m.index);
                if (m.index === re.lastIndex) re.lastIndex++; // avoid zero-width loops
            }
        } catch {
            return [];
        }
        return result;
    }

    const h = caseSensitive ? haystack : haystack.toLowerCase();
    const n = caseSensitive ? needle : needle.toLowerCase();
    let i = h.indexOf(n);
    while (i !== -1) {
        result.push(i);
        i = h.indexOf(n, i + Math.max(1, n.length));
    }
    return result;
}

/**
 * Every non-empty match of `needle` in `haystack` as `[start, end)` spans, left
 * to right. Zero-width regex matches (`x*`, `^`) are dropped: there is nothing
 * to highlight or step to, and a pattern like `x*` would otherwise produce one
 * per character. Used by the reader's find bar, which needs the length of each
 * hit to build a DOM Range, not just where it starts.
 */
export function findSpans(haystack: string, needle: string, caseSensitive: boolean, regex: boolean): Array<[number, number]> {
    const spans: Array<[number, number]> = [];
    for (const start of findAll(haystack, needle, caseSensitive, regex)) {
        const len = matchLength(haystack, start, needle, caseSensitive, regex);
        if (len > 0) spans.push([start, start + len]);
    }
    return spans;
}

/**
 * Length of the match that begins exactly at `idx`, or `0` if there is no match
 * there. Regex mode re-runs the pattern anchored at `idx`; plain mode checks that
 * the needle is genuinely present at that offset.
 *
 * That check is the point. Plain mode used to return `needle.length` unconditionally,
 * without ever looking at `haystack`, so a STALE offset produced a confident non-zero
 * length rather than the `0` that means "not here". The caller uses the pair to build a
 * CodeMirror selection, and an offset past the end of a document that has since shrunk
 * throws "Selection points outside of document" from inside a passive effect, which
 * unwinds into the error boundary and takes the app down. Regex mode was accidentally
 * immune, because it re-execs against the current haystack. An offset that no longer
 * matches must be a no-op, never a crash.
 */
export function matchLength(haystack: string, idx: number, needle: string, caseSensitive: boolean, regex: boolean): number {
    if (idx < 0 || idx > haystack.length) return 0;
    if (regex) {
        // No length check against `needle` here: a pattern's source length says
        // nothing about its match length. `\d+` is three characters and matches
        // one, so bounding on it rejected every regex hit near the end of the text.
        try {
            const re = userRegex(needle, caseSensitive);
            re.lastIndex = idx;
            const m = re.exec(haystack);
            return m && m.index === idx ? m[0].length : 0;
        } catch {
            return 0;
        }
    }
    if (needsFolding(haystack, needle, caseSensitive)) {
        const re = foldingRegex(needle);
        re.lastIndex = idx;
        const m = re.exec(haystack);
        return m && m.index === idx ? m[0].length : 0;
    }
    if (idx + needle.length > haystack.length) return 0;
    const found = haystack.slice(idx, idx + needle.length);
    const there = caseSensitive ? found === needle : found.toLowerCase() === needle.toLowerCase();
    return there ? needle.length : 0;
}

/**
 * Expand a regex replacement template the way `String.prototype.replace` does:
 * `$1`..`$99`, `$<name>`, `$&` (the match), `` $` `` and `$'` (the text before
 * and after it) and `$$` (a literal `$`). Without this, `$1` would be inserted
 * literally, defeating the point of regex mode. Replace All goes through the
 * native replace, so the two have to agree. A reference to a group that does
 * not exist is left as written, and `$10` with fewer than ten groups is `$1`
 * followed by `0`, both as in the native method.
 */
export function expandReplacement(m: RegExpExecArray, template: string): string {
    return template.replace(/\$(\$|&|`|'|\d{1,2}|<([^>]*)>)/g, (whole, g: string, name: string | undefined) => {
        if (g === "$") return "$";
        if (g === "&") return m[0];
        if (g === "`") return m.input.slice(0, m.index);
        if (g === "'") return m.input.slice(m.index + m[0].length);
        if (name !== undefined) {
            // Without named groups in the pattern, `$<` is literal text.
            if (!m.groups) return whole;
            return m.groups[name] ?? "";
        }
        const two = Number(g);
        if (g.length === 2 && two >= 1 && two < m.length) return m[two] ?? "";
        const one = Number(g[0]);
        if (one >= 1 && one < m.length) return (m[one] ?? "") + g.slice(1);
        return whole;
    });
}

/**
 * Replace the single match starting at `start`. The match must actually be
 * there in `content`: regex mode re-runs the pattern anchored at `start` (and
 * supports `$n`/`$&`/`$$` in the replacement), and plain mode checks that the
 * needle is present at that offset. Returns `null` when there's nothing valid
 * to replace (no match at `start`, a zero-length match, or an invalid regex) so
 * the caller can no-op cleanly.
 *
 * Plain mode used to splice `query.length` characters at `start` without
 * looking, so a stale offset cut a piece out of whatever text had moved there.
 */
export function replaceOne(
    content: string,
    start: number,
    query: string,
    replacement: string,
    caseSensitive: boolean,
    regex: boolean
): ReplaceResult | null {
    let len: number;
    let actual = replacement;

    if (regex) {
        try {
            const re = userRegex(query, caseSensitive);
            re.lastIndex = start;
            const m = re.exec(content);
            if (!m || m.index !== start) return null;
            len = m[0].length;
            actual = expandReplacement(m, replacement);
        } catch {
            return null;
        }
    } else {
        len = matchLength(content, start, query, caseSensitive, false);
    }

    if (len === 0) return null;
    const next = content.slice(0, start) + actual + content.slice(start + len);
    return { content: next, cursor: start + actual.length };
}

/**
 * Replace the match the user is on, searching `content` as it is NOW rather
 * than trusting an offset computed earlier. `from` is where the find bar thinks
 * the active match starts: if a match still starts there it is the one
 * replaced, otherwise the first match after `from` is (wrapping to the first
 * match in the document). Returns `null` when nothing in `content` matches.
 *
 * The find bar refreshes its match list on a 100 ms debounce, so a second
 * Replace pressed inside that window used to splice at the first press's
 * offsets, which by then pointed into the replacement text. Here the offset is
 * a hint, never a promise.
 */
export function replaceNext(
    content: string,
    from: number,
    query: string,
    replacement: string,
    caseSensitive: boolean,
    regex: boolean
): ReplaceResult | null {
    if (regex) {
        if (!query) return null;
        try {
            const re = userRegex(query, caseSensitive);
            let first: RegExpExecArray | null = null;
            let match: RegExpExecArray | null;
            while ((match = re.exec(content)) !== null) {
                if (match[0].length === 0) {
                    re.lastIndex++;
                    continue;
                }
                first ??= match;
                if (match.index >= from) break;
            }
            const target = match ?? first;
            if (!target) return null;
            const actual = expandReplacement(target, replacement);
            const start = target.index;
            return {
                content: content.slice(0, start) + actual + content.slice(start + target[0].length),
                cursor: start + actual.length,
            };
        } catch {
            return null;
        }
    }
    const starts = findSpans(content, query, caseSensitive, regex).map(([s]) => s);
    if (starts.length === 0) return null;
    const target = starts.find((s) => s >= from) ?? starts[0];
    return replaceOne(content, target, query, replacement, caseSensitive, regex);
}

/**
 * Replace every match in `content`. Regex mode defers to the native
 * `String.replace` (one pass, correct `$n` expansion and zero-width handling);
 * plain mode finds the matches in `content` itself and splices them in reverse
 * so earlier indices stay valid. It takes no precomputed match list on purpose:
 * the find bar's list lags the text by a debounce, and splicing at stale
 * offsets corrupted the document. The caret is kept near the first replacement
 * rather than jumped to the end of the document. Returns `null` when there's
 * nothing to do or the regex is invalid.
 */
export function replaceAllMatches(
    content: string,
    query: string,
    replacement: string,
    caseSensitive: boolean,
    regex: boolean
): ReplaceResult | null {
    if (regex) {
        if (!query) return null;
        try {
            const re = userRegex(query, caseSensitive);
            const first = re.exec(content);
            if (!first) return null;
            const updated = content.replace(re, replacement);
            return { content: updated, cursor: Math.min(first.index + replacement.length, updated.length) };
        } catch {
            return null;
        }
    }
    const matches = findAll(content, query, caseSensitive, regex);
    if (matches.length === 0) return null;

    // In plain mode, keep each match's own length for Unicode case folding.
    const parts: string[] = [];
    let cursor = 0;
    for (const start of matches) {
        const len = matchLength(content, start, query, caseSensitive, false);
        if (len === 0 || start < cursor) continue;
        parts.push(content.slice(cursor, start), replacement);
        cursor = start + len;
    }
    parts.push(content.slice(cursor));
    const updated = parts.join("");

    return { content: updated, cursor: Math.min(matches[0] + replacement.length, updated.length) };
}
