import { describe, it, expect, beforeEach } from "vitest";
import {
    getRecentFiles, addRecentFile, removeRecentFile, clearRecentFiles,
    getSplitRatio, setSplitRatio,
    getAIKey, setAIKey,
} from "./persistence";

beforeEach(() => localStorage.clear());

describe("recent files", () => {
    it("adds most-recent first and de-duplicates by path", () => {
        addRecentFile("/a.md", "a");
        addRecentFile("/b.md", "b");
        addRecentFile("/a.md", "a"); // re-open a -> moves to front
        const list = getRecentFiles();
        expect(list.map((f) => f.path)).toEqual(["/a.md", "/b.md"]);
    });

    it("caps the list at 25 entries", () => {
        for (let i = 0; i < 30; i++) addRecentFile(`/f${i}.md`, `f${i}`);
        expect(getRecentFiles()).toHaveLength(25);
    });

    it("removes and clears", () => {
        addRecentFile("/a.md", "a");
        addRecentFile("/b.md", "b");
        removeRecentFile("/a.md");
        expect(getRecentFiles().map((f) => f.path)).toEqual(["/b.md"]);
        clearRecentFiles();
        expect(getRecentFiles()).toEqual([]);
    });
});

describe("split ratio", () => {
    it("defaults to 0.5", () => {
        expect(getSplitRatio()).toBe(0.5);
    });
    it("persists a valid value and rejects out-of-range", () => {
        setSplitRatio(0.3);
        expect(getSplitRatio()).toBe(0.3);
        setSplitRatio(0.99); // out of (0.15, 0.85) -> falls back to 0.5
        expect(getSplitRatio()).toBe(0.5);
    });
});

describe("the AI key", () => {
    it("mirrors the key into the in-memory cache synchronously", () => {
        // The key is keychain-backed (SECURITY-01). setAIKey updates a sync cache
        // that getAIKey reads, so the value is available immediately even though
        // the keychain write happens asynchronously.
        setAIKey("secret");
        expect(getAIKey()).toBe("secret");
    });

    // The endpoint and the model are NOT here any more. They are settings, and
    // live in settings.json; see src/settings/. A credential does not.
});
