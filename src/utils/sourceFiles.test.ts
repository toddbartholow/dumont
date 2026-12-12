import { describe, it, expect } from "vitest";
import { isOpenablePath, saveFiltersFor, sourceLanguageFor } from "./sourceFiles";

describe("sourceLanguageFor", () => {
    it("maps config extensions to their language, case-insensitively", () => {
        expect(sourceLanguageFor("config.toml")).toBe("toml");
        expect(sourceLanguageFor("C:\\site\\hugo.TOML")).toBe("toml");
        expect(sourceLanguageFor("/a/b/ci.yml")).toBe("yaml");
        expect(sourceLanguageFor("compose.yaml")).toBe("yaml");
        expect(sourceLanguageFor("package.json")).toBe("json");
    });

    it("is null for Markdown, text, no name, and names that only look like one", () => {
        for (const name of ["note.md", "README.markdown", "a.txt", "toml", ".json", "x.json.md", "", null, undefined]) {
            expect(sourceLanguageFor(name)).toBeNull();
        }
    });

    it("does not read a dotted folder name as the file's extension", () => {
        expect(sourceLanguageFor("/home/me/.config.json/notes")).toBeNull();
    });
});

describe("isOpenablePath", () => {
    it("accepts Markdown, text and config files, case-insensitively", () => {
        for (const p of ["a.md", "A.MD", "b.markdown", "c.txt", "d.text", "e.toml", "f.yaml", "g.yml", "h.JSON"]) {
            expect(isOpenablePath(p)).toBe(true);
        }
    });

    it("refuses everything else", () => {
        for (const p of ["a.png", "b.pdf", "c", "d.jsonc", "e.ini"]) expect(isOpenablePath(p)).toBe(false);
    });
});

describe("saveFiltersFor", () => {
    it("offers the file's own type first, and Markdown for a note", () => {
        expect(saveFiltersFor("hugo.toml")[0]).toEqual({ name: "TOML", extensions: ["toml"] });
        expect(saveFiltersFor("ci.yml")[0].extensions).toContain("yml");
        expect(saveFiltersFor("note.md")).toEqual([{ name: "Markdown", extensions: ["md"] }]);
        expect(saveFiltersFor(null)).toEqual([{ name: "Markdown", extensions: ["md"] }]);
    });
});
