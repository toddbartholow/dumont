import { describe, it, expect } from "vitest";
import { findAll, findSpans, matchLength, expandReplacement, replaceOne, replaceNext, replaceAllMatches, isValidPattern } from "./findReplace";

describe("findSpans", () => {
    it("returns start and end for plain and regex matches", () => {
        expect(findSpans("Foo foo", "foo", false, false)).toEqual([[0, 3], [4, 7]]);
        expect(findSpans("Foo foo", "foo", true, false)).toEqual([[4, 7]]);
        expect(findSpans("a1 b22", "\\d+", false, true)).toEqual([[1, 2], [4, 6]]);
    });

    it("drops zero-width regex matches", () => {
        expect(findSpans("abc", "x*", false, true)).toEqual([]);
        expect(findSpans("axxb", "x*", false, true)).toEqual([[1, 3]]);
    });

    it("returns nothing for an invalid regex", () => {
        expect(findSpans("abc", "(", false, true)).toEqual([]);
    });
});

describe("matchLength near the end of the text", () => {
    // The pattern's source is longer than the text left after the match. That
    // used to fail a length check meant for plain mode and come back 0.
    it("measures a regex match shorter than its pattern", () => {
        expect(matchLength("x 5", 2, "\\d+", false, true)).toBe(1);
        expect(matchLength("5", 0, "[0-9]+\\s*", false, true)).toBe(1);
    });

    it("still rejects a plain needle that would run past the end", () => {
        expect(matchLength("abc", 2, "cd", false, false)).toBe(0);
    });
});

describe("findAll", () => {
    it("returns no matches for an empty needle", () => {
        expect(findAll("abc", "", false, false)).toEqual([]);
        expect(findAll("abc", "", false, true)).toEqual([]);
    });

    it("finds all plain, non-overlapping matches", () => {
        expect(findAll("the cat sat", "at", false, false)).toEqual([5, 9]);
        // Non-overlapping: "aa" in "aaaa" steps past each hit.
        expect(findAll("aaaa", "aa", false, false)).toEqual([0, 2]);
    });

    it("is case-insensitive by default and case-sensitive when asked", () => {
        expect(findAll("Foo foo FOO", "foo", false, false)).toEqual([0, 4, 8]);
        expect(findAll("Foo foo FOO", "foo", true, false)).toEqual([4]);
    });

    it("finds regex matches", () => {
        expect(findAll("a1 b2 c3", "[a-z]\\d", false, true)).toEqual([0, 3, 6]);
    });

    it("respects the regex case-sensitivity flag", () => {
        expect(findAll("Ab ab AB", "ab", true, true)).toEqual([3]);
        expect(findAll("Ab ab AB", "ab", false, true)).toEqual([0, 3, 6]);
    });

    it("advances past zero-width regex matches instead of looping forever", () => {
        // `x*` matches the empty string at every position (4 in "abc").
        expect(findAll("abc", "x*", false, true)).toEqual([0, 1, 2, 3]);
    });

    it("returns [] for an invalid regex instead of throwing", () => {
        expect(findAll("abc", "(", false, true)).toEqual([]);
    });
});

describe("matchLength", () => {
    it("returns the needle length in plain mode", () => {
        expect(matchLength("hello", 0, "hel", false, false)).toBe(3);
    });

    it("returns the matched length for a regex anchored at the index", () => {
        expect(matchLength("aaa123", 3, "\\d+", false, true)).toBe(3);
    });

    it("returns 0 when the regex does not match at the given index", () => {
        expect(matchLength("aaa123", 0, "\\d+", false, true)).toBe(0);
    });

    it("returns 0 for an invalid regex", () => {
        expect(matchLength("abc", 0, "(", false, true)).toBe(0);
    });
});

describe("expandReplacement", () => {
    const exec = (pattern: string, input: string): RegExpExecArray => {
        const m = new RegExp(pattern).exec(input);
        if (!m) throw new Error("pattern did not match the test input");
        return m;
    };

    it("expands numbered capture groups", () => {
        const m = exec("(\\w+)@(\\w+)", "user@host");
        expect(expandReplacement(m, "$2/$1")).toBe("host/user");
    });

    it("expands $& to the whole match", () => {
        const m = exec("\\d+", "abc123");
        expect(expandReplacement(m, "[$&]")).toBe("[123]");
    });

    it("treats $$ as a literal dollar sign", () => {
        const m = exec("\\d+", "5");
        expect(expandReplacement(m, "$$$&")).toBe("$5");
    });

    it("leaves an out-of-range group reference verbatim", () => {
        const m = exec("(\\d)", "7");
        expect(expandReplacement(m, "$2")).toBe("$2");
    });
});

describe("replaceOne", () => {
    it("replaces a plain match at the given index and positions the caret after it", () => {
        // "the cat sat" → replace "at" at index 5 with "X".
        expect(replaceOne("the cat sat", 5, "at", "X", false, false)).toEqual({
            content: "the cX sat",
            cursor: 6,
        });
    });

    it("expands regex backreferences in the replacement", () => {
        expect(replaceOne("user@host", 0, "(\\w+)@(\\w+)", "$2/$1", false, true)).toEqual({
            content: "host/user",
            cursor: 9,
        });
    });

    it("returns null when the regex does not match at the index", () => {
        expect(replaceOne("abc 123", 0, "\\d+", "#", false, true)).toBeNull();
    });

    it("returns null for an invalid regex", () => {
        expect(replaceOne("abc", 0, "(", "x", false, true)).toBeNull();
    });

    it("returns null for an empty plain query (zero-length match)", () => {
        expect(replaceOne("abc", 0, "", "x", false, false)).toBeNull();
    });
});

describe("replaceAllMatches", () => {
    it("replaces every plain match, keeping the caret near the first one", () => {
        expect(replaceAllMatches("the cat sat", "at", "X", false, false)).toEqual({
            content: "the cX sX",
            cursor: 6,
        });
    });

    it("handles a multi-character replacement that shifts later indices", () => {
        expect(replaceAllMatches("a a a", "a", "bb", false, false)).toEqual({
            content: "bb bb bb",
            cursor: 2,
        });
    });

    it("uses native regex replacement with backreferences", () => {
        // Cursor uses the replacement template length ("$2$1" → 4), matching the
        // existing behavior: min(matches[0] + 4, content length).
        expect(replaceAllMatches("a1 b2", "([a-z])(\\d)", "$2$1", false, true)).toEqual({
            content: "1a 2b",
            cursor: 4,
        });
    });

    it("returns null when there are no matches", () => {
        expect(replaceAllMatches("abc", "x", "y", false, false)).toBeNull();
    });

    it("returns null for an invalid regex", () => {
        expect(replaceAllMatches("abc", "(", "y", false, true)).toBeNull();
    });

    it("finds its own matches, so text that moved since the last search is replaced intact", () => {
        // The find bar's match list was [0, 4] for "foo foo"; the user then typed
        // "XY" at the front. Splicing at the old offsets would cut "XYf" and "o f".
        expect(replaceAllMatches("XYfoo foo", "foo", "bar", false, false)).toEqual({
            content: "XYbar bar",
            cursor: 5,
        });
    });

    it("respects match case when it finds the matches", () => {
        expect(replaceAllMatches("Foo foo", "foo", "x", true, false)?.content).toBe("Foo x");
    });
});

describe("replaceOne verifies the match is really there", () => {
    it("returns null when a plain needle is no longer at the offset", () => {
        // Used to splice three characters out of "x foo" at 0 and give "xoo".
        expect(replaceOne("x foo", 0, "foo", "x", false, false)).toBeNull();
    });

    it("honors match case in plain mode", () => {
        expect(replaceOne("Foo", 0, "foo", "x", true, false)).toBeNull();
        expect(replaceOne("Foo", 0, "foo", "x", false, false)).toEqual({ content: "x", cursor: 1 });
    });
});

describe("replaceNext (recomputes against the current text)", () => {
    // The double-press case: the first Replace turned "foo foo foo" into
    // "x foo foo", but the bar's debounced match list still says [0, 4, 8] with
    // the first one active. The second press passes that stale 0.
    it("replaces the next real match when a plain offset has gone stale", () => {
        const once = replaceNext("foo foo foo", 0, "foo", "x", false, false)!;
        expect(once).toEqual({ content: "x foo foo", cursor: 1 });
        const twice = replaceNext(once.content, 0, "foo", "x", false, false)!;
        expect(twice).toEqual({ content: "x x foo", cursor: 3 });
    });

    it("does the same in match-case mode, skipping a match of the wrong case", () => {
        const once = replaceNext("foo Foo foo", 0, "foo", "x", true, false)!;
        expect(once.content).toBe("x Foo foo");
        expect(replaceNext(once.content, 0, "foo", "x", true, false)!.content).toBe("x Foo x");
    });

    it("does the same in regex mode, with backreferences", () => {
        const once = replaceNext("a1 b2 c3", 0, "([a-z])(\\d)", "$2$1", false, true)!;
        expect(once.content).toBe("1a b2 c3");
        // Stale 0 now points at "1a", which the pattern does not match.
        expect(replaceNext(once.content, 0, "([a-z])(\\d)", "$2$1", false, true)!.content).toBe("1a 2b c3");
    });

    it("replaces the match at the offset when it is still there", () => {
        expect(replaceNext("foo foo", 4, "foo", "x", false, false)).toEqual({ content: "foo x", cursor: 5 });
    });

    it("follows a match that moved because text was typed before it", () => {
        expect(replaceNext("XYfoo bar", 0, "foo", "x", false, false)!.content).toBe("XYx bar");
    });

    it("wraps to the first match when none is left after the offset", () => {
        expect(replaceNext("foo bar", 5, "foo", "x", false, false)!.content).toBe("x bar");
    });

    it("returns null when nothing matches any more", () => {
        expect(replaceNext("bar", 0, "foo", "x", false, false)).toBeNull();
    });
});

describe("isValidPattern", () => {
    it("treats plain text as always valid", () => {
        expect(isValidPattern("(", false)).toBe(true);
        expect(isValidPattern("", false)).toBe(true);
    });

    it("treats an empty regex query as valid (nothing to compile yet)", () => {
        expect(isValidPattern("", true)).toBe(true);
    });

    it("accepts a well-formed regex", () => {
        expect(isValidPattern("\\d+", true)).toBe(true);
    });

    it("rejects an uncompilable regex", () => {
        expect(isValidPattern("(", true)).toBe(false);
        expect(isValidPattern("[", true)).toBe(false);
    });
});

describe("regex find works line by line", () => {
    // Without the m flag, ^ and $ matched only at the ends of the document.
    const doc = "intro\n# One\ntext\n# Two\n";

    it("anchors ^ and $ at every line", () => {
        expect(findAll(doc, "^# ", true, true)).toEqual([6, 17]);
        expect(findAll(doc, "t$", true, true)).toEqual([15]);
        expect(matchLength(doc, 17, "^# \\w+$", true, true)).toBe(5);
    });

    it("replaces at line anchors, one at a time and all at once", () => {
        expect(replaceOne(doc, 17, "^# ", "## ", true, true)?.content).toBe("intro\n# One\ntext\n## Two\n");
        expect(replaceAllMatches(doc, "^# ", "## ", true, true)?.content).toBe("intro\n## One\ntext\n## Two\n");
    });
});

describe("case-insensitive find keeps offsets on non-ASCII text", () => {
    // "İ".toLowerCase() is two code units, so lowercasing the whole text moved
    // every match after it one place to the right.
    const doc = "İstanbul and istanbul and ISTANBUL";

    it("reports offsets into the original text", () => {
        const starts = findAll(doc, "and", false, false);
        expect(starts.map((i) => doc.slice(i, i + 3))).toEqual(["and", "and"]);
        expect(starts).toEqual([doc.indexOf("and"), doc.lastIndexOf("and")]);
    });

    it("matches accented letters across case and replaces the right text", () => {
        const text = "Ärger, ärger, ÄRGER";
        expect(findAll(text, "ärger", false, false)).toEqual([0, 7, 14]);
        expect(replaceAllMatches(text, "ärger", "x", false, false)?.content).toBe("x, x, x");
        expect(replaceOne(text, 7, "ÄRGER", "y", false, false)?.content).toBe("Ärger, y, ÄRGER");
    });

    it("treats regex characters in a plain query as text", () => {
        expect(findAll("ünï (a+b) (A+B)", "(a+b)", false, false)).toEqual([4, 10]);
    });
});

describe("expandReplacement mirrors String.prototype.replace", () => {
    const cases: Array<[string, string, string]> = [
        ["(\\w+)@(\\w+)", "$2 at $1", "mail me@host now"],
        ["(?<user>\\w+)@(?<host>\\w+)", "$<host>/$<user>", "mail me@host now"],
        ["@", "[$`|$']", "a@b"],
        ["(a)", "$10", "xax"],
        ["(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)", "$10-$1", "abcdefghij"],
        ["(a)", "$2$0$$", "xax"],
        ["a", "$<x>", "xax"],
    ];
    it.each(cases)("expands like the native method (case %#)", (pattern, template, input) => {
        const re = new RegExp(pattern, "g");
        const m = re.exec(input)!;
        const native = input.replace(new RegExp(pattern), template);
        const ours = input.slice(0, m.index) + expandReplacement(m, template) + input.slice(m.index + m[0].length);
        expect(ours).toBe(native);
    });
});
