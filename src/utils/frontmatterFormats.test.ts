// TOML (`+++`) and JSON (`{`) frontmatter, as Hugo and Zola write it. Same
// contract as the YAML editor: the card reads a flat map, and an edit rewrites
// only the span of the value that changed.
import { describe, it, expect } from "vitest";
import { matchFrontmatter, parseFrontmatter, updateFrontmatter, type FrontmatterValue } from "./frontmatter";
import { countSourceWords } from "./documentStats";

const toml = (...lines: string[]) => ["+++", ...lines, "+++", "Body text."].join("\n");
const edit = (src: string, patch: Record<string, FrontmatterValue>) =>
    updateFrontmatter(src, { ...parseFrontmatter(src).data, ...patch });

describe("TOML frontmatter", () => {
    it("parses scalars, arrays and table keys, and strips the block from the body", () => {
        const r = parseFrontmatter(toml(
            "# Post metadata",
            'title = "Say \\"hi\\""',
            "path = 'C:\\notes'",
            "count = 1_000",
            "ratio = 1.5",
            "draft = false",
            "date = 2024-05-01T09:30:00Z",
            'tags = ["a", "b"] # topics',
            "",
            "[params]",
            'author = "Kim"',
            "",
            "[[resources]]",
            'src = "a.png"',
        ));
        expect(r.hasFrontmatter).toBe(true);
        expect(r.body).toBe("Body text.");
        expect(r.data).toEqual({
            title: 'Say "hi"',
            path: "C:\\notes",
            count: 1000,
            ratio: 1.5,
            draft: false,
            date: "2024-05-01T09:30:00Z",
            tags: ["a", "b"],
            "params.author": "Kim",
        });
    });

    it("reads multi-line arrays and strings", () => {
        const r = parseFrontmatter(toml("tags = [", '  "a", # first', '  "b",', "]", 'summary = """', "one", 'two"""', "n = 1"));
        expect(r.data).toEqual({ tags: ["a", "b"], summary: "one\ntwo", n: 1 });
    });

    it("shows an inline table or a mixed array as its TOML text", () => {
        expect(parseFrontmatter(toml("menu = { main = 1 }", "mixed = [[1], 2]")).data).toEqual({
            menu: "{ main = 1 }",
            mixed: "[[1], 2]",
        });
    });

    it("does not take a ruled-off passage of prose for a TOML block", () => {
        const src = "+++\nSome prose here.\n+++\nBody";
        expect(parseFrontmatter(src)).toMatchObject({ hasFrontmatter: false, body: src });
    });

    it("accepts a closer at the very end of the file", () => {
        expect(parseFrontmatter('+++\ntitle = "A"\n+++')).toMatchObject({ hasFrontmatter: true, body: "", data: { title: "A" } });
    });

    it("is skipped by the word count and the editor's frontmatter test", () => {
        const src = toml('title = "one two three"');
        expect(countSourceWords(src)).toBe(2);
        expect(matchFrontmatter(src)).toMatchObject({ format: "toml", inner: 'title = "one two three"', innerStart: 4 });
    });
});

describe("updateFrontmatter on TOML edits only what changed", () => {
    it("rewrites one value, keeping comments, spacing and the quoting style", () => {
        const src = toml("# meta", "title   = 'Old'  # shown in the tab", "", 'other = "x"');
        expect(edit(src, { title: "New" })).toBe(toml("# meta", "title   = 'New'  # shown in the tab", "", 'other = "x"'));
    });

    it("falls back to a basic string when the literal style cannot hold the value", () => {
        expect(edit(toml("t = 'a'"), { t: "it's" })).toBe(toml('t = "it\'s"'));
        expect(edit(toml('t = "a"'), { t: 'q"\\' })).toBe(toml('t = "q\\"\\\\"'));
    });

    it("edits numbers and booleans", () => {
        expect(edit(toml("n = 1_000", "d = false"), { n: 7, d: true })).toBe(toml("n = 7", "d = true"));
    });

    it("keeps a date unquoted while it is still a date", () => {
        expect(edit(toml("date = 2024-05-01"), { date: "2024-06-02" })).toBe(toml("date = 2024-06-02"));
        expect(edit(toml("date = 2024-05-01"), { date: "soon" })).toBe(toml('date = "soon"'));
    });

    it("writes an edited inline table back as written while it is still TOML", () => {
        expect(edit(toml("menu = { main = 1 }"), { menu: "{ main = 2 }" })).toBe(toml("menu = { main = 2 }"));
        expect(edit(toml("menu = { main = 1 }"), { menu: "{ broken" })).toBe(toml('menu = "{ broken"'));
    });

    it("removes an item from a one-line array, keeping the others as written", () => {
        expect(edit(toml("tags = ['a', \"b\", 'c'] # note"), { tags: ["a", "c"] })).toBe(toml("tags = ['a', 'c'] # note"));
    });

    it("keeps a multi-line array one item per line, with its comments", () => {
        const src = toml("tags = [", '  "a", # first', '  "b",', '  "c",', "]", "n = 1");
        expect(edit(src, { tags: ["a", "c"] })).toBe(toml("tags = [", '  "a", # first', '  "c",', "]", "n = 1"));
        expect(edit(src, { tags: ["a", "b", "c", "d"] })).toBe(
            toml("tags = [", '  "a", # first', '  "b",', '  "c",', '  "d",', "]", "n = 1"),
        );
    });

    it("keeps a list of numbers numeric", () => {
        expect(edit(toml("ids = [1, 2, 3]"), { ids: ["1", "3"] })).toBe(toml("ids = [1, 3]"));
    });

    it("edits a key inside a [table] without touching the root key of the same name", () => {
        const src = toml('author = "Root"', "[params]", 'author = "Kim"');
        expect(edit(src, { "params.author": "Lee" })).toBe(toml('author = "Root"', "[params]", 'author = "Lee"'));
    });

    it("never touches an [[array of tables]]", () => {
        const src = toml('t = "a"', "[[resources]]", 'src = "x.png"', "[[resources]]", 'src = "y.png"');
        expect(edit(src, { t: "b" })).toBe(toml('t = "b"', "[[resources]]", 'src = "x.png"', "[[resources]]", 'src = "y.png"'));
    });

    it("adds a new key to the root table, not under the last [table]", () => {
        const src = toml('title = "A"', "", "[params]", "x = 1");
        expect(edit(src, { draft: true })).toBe(toml('title = "A"', "draft = true", "", "[params]", "x = 1"));
    });

    it("removes a key's whole line, and drops the block when nothing is left", () => {
        expect(updateFrontmatter(toml('a = "1"', 'b = "2"'), { b: "2" })).toBe(toml('b = "2"'));
        expect(updateFrontmatter(toml('a = "1"', 'b = "2"'), { a: "1" })).toBe(toml('a = "1"'));
        expect(updateFrontmatter(toml('a = "1"'), {})).toBe("Body text.");
    });

    it("keeps CRLF line endings", () => {
        const src = '+++\r\ntitle = "A"\r\ntags = [\r\n  "x",\r\n  "y",\r\n]\r\n+++\r\nBody';
        expect(edit(src, { title: "B", tags: ["y"] })).toBe('+++\r\ntitle = "B"\r\ntags = [\r\n  "y",\r\n]\r\n+++\r\nBody');
    });

    it("leaves a multi-line string alone when the card only focused it", () => {
        const src = toml('summary = """', "one", 'two"""');
        expect(edit(src, { summary: "onetwo" })).toBe(src);
    });
});

describe("JSON frontmatter", () => {
    const json = (obj: string) => `${obj}\nBody text.`;

    it("parses an object at the top of the note", () => {
        const r = parseFrontmatter(json('{\n  "title": "A",\n  "tags": ["x", "y"],\n  "n": 2,\n  "draft": true,\n  "params": {"a": 1},\n  "none": null\n}'));
        expect(r).toMatchObject({ hasFrontmatter: true, body: "Body text." });
        expect(r.data).toEqual({ title: "A", tags: ["x", "y"], n: 2, draft: true, params: '{"a":1}', none: "null" });
    });

    it("does not take a template tag, invalid JSON or trailing text for frontmatter", () => {
        for (const src of ['{{< figure src="a.png" >}}\nText', "{ not json }\nText", '{"a": 1} trailing\nText', '["a"]\nText']) {
            expect(parseFrontmatter(src)).toMatchObject({ hasFrontmatter: false, body: src });
        }
    });

    it("handles braces inside strings", () => {
        expect(parseFrontmatter('{"t": "a } b {"}\nBody').data).toEqual({ t: "a } b {" });
    });

    it("rewrites one value and keeps the object's layout", () => {
        const src = json('{\n    "title": "A",\n    "n": 1\n}');
        expect(edit(src, { title: "B" })).toBe(json('{\n    "title": "B",\n    "n": 1\n}'));
    });

    it("keeps a one-line array on one line, and its numbers numeric", () => {
        expect(edit(json('{"tags": ["x", "y", "z"]}'), { tags: ["x", "z"] })).toBe(json('{"tags": ["x", "z"]}'));
        expect(edit(json('{"ids": [1, 2]}'), { ids: ["1", "2", "3"] })).toBe(json('{"ids": [1, 2, "3"]}'));
    });

    it("keeps a multi-line array one item per line", () => {
        const src = json('{\n  "tags": [\n    "x",\n    "y"\n  ]\n}');
        expect(edit(src, { tags: ["y"] })).toBe(json('{\n  "tags": [\n    "y"\n  ]\n}'));
    });

    it("writes an edited nested value back as written while it is still JSON", () => {
        expect(edit(json('{"p": {"a": 1}}'), { p: '{"a": 2}' })).toBe(json('{"p": {"a": 2}}'));
        expect(edit(json('{"p": {"a": 1}}'), { p: "{oops" })).toBe(json('{"p": "{oops"}'));
    });

    it("removes and adds keys, and drops the block when nothing is left", () => {
        expect(updateFrontmatter(json('{\n  "a": 1,\n  "b": 2\n}'), { b: 2 })).toBe(json('{\n  "b": 2\n}'));
        expect(updateFrontmatter(json('{\n  "a": 1\n}'), { a: 1, c: "x" })).toBe(json('{\n  "a": 1,\n  "c": "x"\n}'));
        expect(updateFrontmatter(json('{"a": 1}'), {})).toBe("Body text.");
    });
});
