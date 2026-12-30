import { replaceAllMatches, replaceNext, type ReplaceResult } from "./findReplace";

type Pattern = { query: string; caseSensitive: boolean };
export type RegexRequest = Pattern & (
    | { kind: "find"; texts: string[]; limit: number; includeEmpty?: boolean }
    | { kind: "replace"; content: string; replacement: string; start?: number }
);
export type RegexMatch = { textIndex: number; start: number; end: number };
export type RegexResult =
    | { kind: "matches"; matches: RegexMatch[]; limited: boolean }
    | { kind: "replacement"; result: ReplaceResult | null }
    | { kind: "timed-out" | "unavailable" | "canceled" };

/** Run inside the worker. Match offsets and replacement text come back ready
 * for the UI to use without evaluating the pattern again. */
export function evaluateRegex(request: RegexRequest): RegexResult {
    const { query, caseSensitive } = request;
    if (request.kind === "replace") {
        const { content, replacement, start } = request;
        return { kind: "replacement", result: start === undefined
            ? replaceAllMatches(content, query, replacement, caseSensitive, true)
            : replaceNext(content, start, query, replacement, caseSensitive, true) };
    }

    const pattern = new RegExp(query, caseSensitive ? "gm" : "gim");
    const matches: RegexMatch[] = [];
    for (const [textIndex, text] of request.texts.entries()) {
        pattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(text)) !== null) {
            const { index: start } = match;
            const end = pattern.lastIndex;
            if (request.includeEmpty || end !== start) {
                if (matches.length === request.limit) return { kind: "matches", matches, limited: true };
                matches.push({ textIndex, start, end });
            }
            if (end === start) pattern.lastIndex++;
        }
    }
    return { kind: "matches", matches, limited: false };
}
