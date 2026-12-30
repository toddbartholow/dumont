import { useEffect, useRef, useState, useCallback } from "react";
import { findAll, matchLength, replaceNext, replaceAllMatches, isValidPattern } from "../utils/findReplace";
import { isImeComposing } from "../utils/ime";
import { runRegex, type RegexMatch } from "../utils/regexSearch";

interface FindReplaceBarProps {
    isOpen: boolean;
    initialMode?: "find" | "replace";
    content: string;
    getCurrentContent?: () => string | undefined;
    documentId?: number;
    selectionStart: number;
    onClose: () => void;
    onReplace: (newContent: string, newCursor: number, expectedContent?: string) => void;
    onJumpTo: (start: number, end: number, expectedContent?: string) => void;
    /** The bar's root, so a caller closing it from outside can tell whether focus
     *  is currently inside it and therefore needs rehoming. */
    rootRef?: React.Ref<HTMLDivElement>;
    /** Bump to refocus and select the query on an already-open bar. The VALUE is
     *  meaningless; only that it changed matters.
     *
     *  Required, not optional. Both real call sites pass it, and the only thing
     *  optionality buys is the ability to forget, which yields a bar that
     *  silently never refocuses. That failure is invisible; a wrong value is not. */
    focusSignal: number;
}

interface MatchResult {
    matches: number[];
    activeIdx: number;
    regexResult?: { spans: RegexMatch[]; content: string; limited: boolean };
}

export function FindReplaceBar({
    isOpen,
    initialMode = "find",
    content,
    getCurrentContent,
    documentId,
    selectionStart,
    onClose,
    onReplace,
    onJumpTo,
    rootRef,
    focusSignal,
}: FindReplaceBarProps) {
    const [query, setQuery] = useState("");
    const [replacement, setReplacement] = useState("");
    const [showReplace, setShowReplace] = useState(initialMode === "replace");
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [regex, setRegex] = useState(false);
    const [match, setMatch] = useState<MatchResult>({ matches: [], activeIdx: -1 });
    const [regexStatus, setRegexStatus] = useState("");
    const replaceJobRef = useRef<AbortController | null>(null);
    const currentDocumentRef = useRef({ content, documentId });
    currentDocumentRef.current = { content, documentId };
    const replacementCursorRef = useRef<{ content: string; cursor: number } | null>(null);
    useEffect(() => () => {
        replaceJobRef.current?.abort();
        replaceJobRef.current = null;
    }, [isOpen, documentId, query, replacement, caseSensitive, regex]);
    // Whether the next auto-jump may move the caret. A search that ran only
    // because the document changed (you are typing in the editor with the bar
    // open) must not: an edit before a match shifts its offset, the result set
    // changes identity, and jumping would select the match under the caret so
    // the next keystroke overwrote it. Searches driven by the bar itself, and
    // Next, Previous and Replace, always reveal.
    const revealRef = useRef(true);
    const searchedRef = useRef<{ query: string; caseSensitive: boolean; regex: boolean; selectionStart: number } | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen) {
            inputRef.current?.focus();
            inputRef.current?.select();
            setShowReplace(initialMode === "replace");
        } else {
            // Drop the matches when the bar closes, and this is load-bearing rather
            // than tidy. This component never unmounts (CodeEditor renders it
            // unconditionally, and the CodeEditor itself has no `key`, so it survives a
            // tab switch), so `match` would otherwise persist across a close, a
            // document edit, and even a change of document. On reopen, the auto-jump
            // effect below sees a leftover `activeIdx >= 0` and fires immediately,
            // before the fresh search can run: pressing Ctrl+S then Ctrl+F would scroll
            // you back to a match you dismissed ten minutes ago. Worse, if the document
            // has shrunk since (a shorter tab, or you selected all and deleted), the
            // stale offset is past the end of it and CodeMirror throws
            // "Selection points outside of document", which unwinds out of a passive
            // effect and into the error boundary. Clearing here means reopen always
            // starts from activeIdx === -1 and the first jump comes from a real search.
            setMatch({ matches: [], activeIdx: -1 });
            // And the first search after reopening counts as the bar's own, so it
            // reveals its match even when the query and caret are unchanged.
            searchedRef.current = null;
        }
    }, [isOpen, initialMode]);

    // Repeat Mod-f while the bar is ALREADY open refocuses it and selects the
    // query, the way browsers and every other editor behave. It needs its own
    // signal because isOpen cannot express it: the keymap sets it true when it
    // is already true, React sees no change, and the effect above never re-runs.
    // Kept separate from that effect rather than folded into its deps, because
    // reusing it would also re-run setShowReplace and collapse the replace field
    // under someone who had just opened it. The cost of the split is that BOTH
    // effects focus on the open transition (isOpen is in this one's deps too).
    // That is idempotent, and dropping the dep would need a lint suppression.
    useEffect(() => {
        if (!isOpen) return;
        inputRef.current?.focus();
        inputRef.current?.select();
    }, [focusSignal, isOpen]);

    // Recompute matches when query or content changes. Bail out by returning
    // `prev` when nothing changed — without this, every editor keystroke causes
    // setMatch to mint a fresh `{ matches: [], activeIdx: -1 }` for an empty
    // query, which re-renders this dialog (and re-fires the auto-jump effect
    // below) on every character typed in the editor.
    useEffect(() => {
        // A CLOSED find bar must not search, and must not jump the caret.
        //
        // This component is mounted unconditionally by CodeEditor and only hides
        // itself with `if (!isOpen) return null` further down, so without this guard
        // its effects keep running after Escape. The query is not cleared on close
        // either, so every keystroke re-ran findAll against the old query, and when an
        // edit shifted a match's offset the bail-out below failed, `match` changed
        // identity, and the auto-jump effect fired onJumpTo: the caret was yanked out
        // from under the user, mid-sentence, to a match they had dismissed. Worse,
        // `selectionStart` is only sampled when Ctrl+F is pressed, so which match it
        // jumped to was arbitrary.
        if (!isOpen) return;
        // Debounce a touch: recomputing on every keystroke is fine for plain
        // text but a pathological regex (e.g. catastrophic backtracking) over a
        // large document shouldn't run once per typed character.
        const controller = new AbortController();
        const id = window.setTimeout(async () => {
            setRegexStatus("");
            const last = searchedRef.current;
            revealRef.current = !(
                last &&
                last.query === query &&
                last.caseSensitive === caseSensitive &&
                last.regex === regex &&
                last.selectionStart === selectionStart
            );
            searchedRef.current = { query, caseSensitive, regex, selectionStart };
            let m: number[];
            let regexResult: MatchResult["regexResult"];
            if (regex && query && isValidPattern(query, true)) {
                setRegexStatus("Searching…");
                const result = await runRegex({ kind: "find", texts: [content], query, caseSensitive,
                    limit: 50_000, includeEmpty: true }, controller.signal);
                if (controller.signal.aborted) return;
                if (result.kind === "matches") {
                    regexResult = { spans: result.matches, content, limited: result.limited };
                    m = result.matches.map(({ start }) => start);
                    setRegexStatus("");
                } else {
                    m = [];
                    setRegexStatus(result.kind === "timed-out" ? "Pattern took too long" : "Regex search unavailable");
                }
            } else {
                m = regex ? [] : findAll(content, query, caseSensitive, false);
            }
            const afterReplace = replacementCursorRef.current;
            const anchor = afterReplace?.content === content ? afterReplace.cursor : selectionStart;
            if (afterReplace?.content === content) {
                replacementCursorRef.current = null;
                revealRef.current = true;
            }
            setMatch((prev) => {
                let active = -1;
                if (m.length > 0) {
                    active = m.findIndex((pos) => pos >= anchor);
                    if (active === -1) active = 0;
                    if (!afterReplace && prev.activeIdx >= 0 && prev.activeIdx < m.length && prev.matches[prev.activeIdx] === m[prev.activeIdx]) {
                        active = prev.activeIdx;
                    }
                }
                // Same activeIdx + same-length + same-positions ⇒ nothing changed.
                if (
                    !regexResult && !prev.regexResult && prev.activeIdx === active &&
                    prev.matches.length === m.length &&
                    prev.matches.every((pos, i) => pos === m[i])
                ) {
                    return prev;
                }
                return { matches: m, activeIdx: active, regexResult };
            });
        }, 100);
        return () => {
            window.clearTimeout(id);
            controller.abort();
        };
    }, [isOpen, documentId, content, query, caseSensitive, regex, selectionStart]);

    // Auto-jump to active match. Guarded on isOpen for the same reason as above: this
    // is the effect that actually moves the caret, so it is the one that must not run
    // for a bar the user has closed.
    useEffect(() => {
        if (!isOpen) return;
        if (match.activeIdx === -1) return;
        if (!revealRef.current) return;
        const start = match.matches[match.activeIdx];
        if (regex) {
            const span = match.regexResult?.spans[match.activeIdx];
            if (span && span.end > span.start && match.regexResult?.content === content) {
                onJumpTo(span.start, span.end, content);
            }
        } else if (!match.regexResult) {
            const len = matchLength(content, start, query, caseSensitive, false);
            if (len > 0) onJumpTo(start, start + len);
        }
        // We intentionally don't depend on onJumpTo to avoid loops
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, match.activeIdx, match.matches]);

    const next = useCallback(() => {
        revealRef.current = true;
        setMatch((prev) => {
            if (prev.matches.length === 0) return prev;
            return { ...prev, activeIdx: (prev.activeIdx + 1) % prev.matches.length };
        });
    }, []);

    const prev = useCallback(() => {
        revealRef.current = true;
        setMatch((prevState) => {
            if (prevState.matches.length === 0) return prevState;
            const next = prevState.activeIdx <= 0 ? prevState.matches.length - 1 : prevState.activeIdx - 1;
            return { ...prevState, activeIdx: next };
        });
    }, []);

    // Both replace actions search `content` as it is now. `match` is refreshed on a
    // 100 ms debounce, so it can lag the text: a second Replace inside that window
    // used to splice at the first press's offsets, which by then pointed into the
    // replacement, and an edit typed just before pressing Replace did the same.
    // The active match's offset is only a hint for WHICH match to take.
    const replaceRegex = useCallback(async (text: string, start?: number) => {
        if (replaceJobRef.current || !query || !isValidPattern(query, true)) return;
        const controller = new AbortController();
        replaceJobRef.current = controller;
        setRegexStatus("Replacing…");
        const result = await runRegex({ kind: "replace", content: text, query, replacement, caseSensitive, start }, controller.signal);
        if (controller.signal.aborted) return;
        replaceJobRef.current = null;
        if (result.kind === "replacement") {
            setRegexStatus("");
            if (result.result && currentDocumentRef.current.documentId === documentId &&
                (getCurrentContent?.() ?? currentDocumentRef.current.content) === text) {
                replacementCursorRef.current = result.result;
                onReplace(result.result.content, result.result.cursor, text);
            }
        } else {
            setRegexStatus(result.kind === "timed-out" ? "Pattern took too long" : "Regex replacement unavailable");
        }
    }, [query, replacement, caseSensitive, documentId, getCurrentContent, onReplace]);

    const replaceCurrent = useCallback(() => {
        if (match.activeIdx === -1) return;
        if (regex) {
            const text = getCurrentContent?.() ?? content;
            const last = replacementCursorRef.current;
            void replaceRegex(text, last?.content === text ? last.cursor : match.matches[match.activeIdx]);
            return;
        }
        const res = replaceNext(content, match.matches[match.activeIdx], query, replacement, caseSensitive, false);
        if (!res) return;
        // Re-search the new text right away and make the next match after the
        // replacement active, rather than waiting for the debounce. Starting after
        // the replacement matters when it contains the query ("cat" -> "cats"):
        // otherwise the next press would replace the same spot again.
        const fresh = findAll(res.content, query, caseSensitive, false);
        let active = fresh.findIndex((pos) => pos >= res.cursor);
        if (active === -1 && fresh.length > 0) active = 0;
        revealRef.current = true;
        setMatch({ matches: fresh, activeIdx: active });
        onReplace(res.content, res.cursor);
    }, [match, content, getCurrentContent, query, replacement, caseSensitive, regex, onReplace, replaceRegex]);

    const replaceAll = useCallback(() => {
        if (regex) { void replaceRegex(getCurrentContent?.() ?? content); return; }
        const res = replaceAllMatches(content, query, replacement, caseSensitive, false);
        if (res) onReplace(res.content, res.cursor);
    }, [content, getCurrentContent, query, replacement, caseSensitive, regex, onReplace, replaceRegex]);

    const handleKey = (e: React.KeyboardEvent) => {
        if (isImeComposing(e)) return;
        if (e.key === "Escape") {
            e.preventDefault();
            onClose();
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) prev();
            else next();
        }
    };

    if (!isOpen) return null;

    // A broken regex and a regex that simply matches nothing both yield an empty
    // result set; tell them apart so a half-typed pattern reads as "Invalid
    // pattern" (in the danger color) instead of a misleading "No results".
    const patternInvalid = !isValidPattern(query, regex);
    const totalLabel = patternInvalid
        ? "Invalid pattern"
        : regex && regexStatus ? regexStatus
        : match.matches.length === 0
            ? "No results"
            : `${match.activeIdx + 1} of ${match.matches.length}${match.regexResult?.limited ? "+" : ""}`;

    return (
        <div
            ref={rootRef}
            role="dialog"
            aria-label="Find and replace"
            className="absolute top-2 right-4 z-40 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg shadow-xl px-2 py-2 flex flex-col gap-2 animate-fade-in-down"
            style={{ minWidth: 360 }}
            onKeyDown={handleKey}
        >
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={() => setShowReplace((v) => !v)}
                    aria-label={showReplace ? "Hide replace" : "Show replace"}
                    className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                >
                    <span className="material-symbols-outlined text-[16px]">
                        {showReplace ? "expand_less" : "expand_more"}
                    </span>
                </button>
                <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find"
                    className="flex-1 px-2 py-1 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    aria-label="Find text"
                />
                <span className={`text-[11px] tabular-nums whitespace-nowrap min-w-[80px] text-right ${patternInvalid ? "text-[var(--danger-text)]" : "text-[var(--text-secondary)]"}`}>
                    {totalLabel}
                </span>
                <button onClick={prev} title="Previous (Shift+Enter)" aria-label="Previous match" className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center">
                    <span className="material-symbols-outlined text-[16px]">keyboard_arrow_up</span>
                </button>
                <button onClick={next} title="Next (Enter)" aria-label="Next match" className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center">
                    <span className="material-symbols-outlined text-[16px]">keyboard_arrow_down</span>
                </button>
                <button
                    onClick={() => setCaseSensitive((v) => !v)}
                    aria-pressed={caseSensitive}
                    title="Match case"
                    className={`w-6 h-6 rounded text-[12px] font-bold flex items-center justify-center ${caseSensitive ? "bg-[var(--accent)] text-[var(--accent-text)]" : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"}`}
                >
                    Aa
                </button>
                <button
                    onClick={() => setRegex((v) => !v)}
                    aria-pressed={regex}
                    title="Regex"
                    className={`w-6 h-6 rounded text-[12px] font-mono flex items-center justify-center ${regex ? "bg-[var(--accent)] text-[var(--accent-text)]" : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"}`}
                >
                    .*
                </button>
                <button onClick={onClose} title="Close (Esc)" aria-label="Close find" className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center">
                    <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
            </div>

            {showReplace && (
                <div className="flex items-center gap-2 pl-8">
                    <input
                        type="text"
                        value={replacement}
                        onChange={(e) => setReplacement(e.target.value)}
                        placeholder="Replace"
                        className="flex-1 px-2 py-1 text-sm bg-[var(--bg-input)] border border-[var(--border)] rounded text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                        aria-label="Replace with"
                    />
                    <button
                        onClick={replaceCurrent}
                        disabled={match.activeIdx === -1}
                        className="px-2 py-1 text-xs rounded bg-[var(--bg-input)] border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Replace
                    </button>
                    <button
                        onClick={replaceAll}
                        disabled={match.matches.length === 0}
                        className="px-2 py-1 text-xs rounded bg-[var(--bg-input)] border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        Replace All
                    </button>
                </div>
            )}
        </div>
    );
}
