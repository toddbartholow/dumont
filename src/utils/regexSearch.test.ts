import { afterEach, describe, expect, it, vi } from "vitest";
import { runRegex } from "./regexSearch";

class SearchWorker {
    static latest: SearchWorker;
    onmessage?: (event: { data: unknown }) => void;
    terminate = vi.fn();
    postMessage = vi.fn();

    constructor() {
        SearchWorker.latest = this;
    }
}

const query = { kind: "find" as const, texts: ["sample"], limit: 10, query: "sample", caseSensitive: false };

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("regex worker lifecycle", () => {
    it("terminates work that exceeds the matching budget", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("Worker", SearchWorker);
        const result = runRegex(query, new AbortController().signal);
        const worker = SearchWorker.latest;
        worker.onmessage?.({ data: "ready" });
        expect(worker.postMessage).toHaveBeenCalledWith(query);
        await vi.advanceTimersByTimeAsync(1_000);
        await expect(result).resolves.toEqual({ kind: "timed-out" });
        expect(worker.terminate).toHaveBeenCalledOnce();
    });

    it("terminates a stale search without affecting a concurrent one", async () => {
        vi.stubGlobal("Worker", SearchWorker);
        const stale = new AbortController();
        const first = runRegex(query, stale.signal);
        const worker = SearchWorker.latest;
        const second = runRegex(query, new AbortController().signal);
        stale.abort();
        await expect(first).resolves.toEqual({ kind: "canceled" });
        expect(worker.terminate).toHaveBeenCalledOnce();
        expect(SearchWorker.latest.terminate).not.toHaveBeenCalled();

        const matches = { kind: "matches", matches: [{ textIndex: 0, start: 0, end: 6 }], limited: false };
        SearchWorker.latest.onmessage?.({ data: matches });
        await expect(second).resolves.toEqual(matches);
    });
});
