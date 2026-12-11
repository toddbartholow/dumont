import { describe, it, expect, vi } from "vitest";
import { buildAskMessages, parseEdits, streamChat, type ChatMessage } from "./aiChat";
import { aiFetch } from "./aiTransport";
import type { AIConfig } from "./aiAssist";

vi.mock("./aiTransport", () => ({ aiFetch: vi.fn() }));
const mockAiFetch = vi.mocked(aiFetch);

const cfg: AIConfig = {
    endpoint: "https://api.test/v1/chat/completions",
    model: "test-model",
};
const messages: ChatMessage[] = [{ role: "user", content: "hi" }];

/** Make aiFetch behave like the Rust transport: status first, then chunks. Like the real
 *  aiFetch, it hands back no body for a success when the chunks had a consumer. */
const streamResponse = (status: number, chunks: string[]) =>
    mockAiFetch.mockImplementation(async (_endpoint, _body, opts) => {
        opts.onStatus?.(status);
        for (const chunk of chunks) opts.onChunk?.(chunk);
        const ok = status >= 200 && status < 300;
        return { status, body: ok && opts.onChunk ? "" : chunks.join("") };
    });

describe("streamChat", () => {
    it("sends a temperature, except to Claude, which rejects one", async () => {
        streamResponse(200, ['data: {"choices":[{"delta":{"content":"ok"}}]}\n']);
        await streamChat(messages, cfg, { temperature: 0.2 });
        expect(JSON.parse(mockAiFetch.mock.lastCall![1])).toHaveProperty("temperature", 0.2);

        await streamChat(messages, { ...cfg, endpoint: "https://api.anthropic.com/v1/chat/completions" });
        expect(JSON.parse(mockAiFetch.mock.lastCall![1])).not.toHaveProperty("temperature");
    });

    it("emits SSE deltas through onToken and returns the full text", async () => {
        streamResponse(200, [
            'data: {"choices":[{"delta":{"content":"Hel"}}]}\n',
            // Two events in one chunk, plus the [DONE] sentinel.
            'data: {"choices":[{"delta":{"content":"lo"}}]}\ndata: [DONE]\n',
        ]);
        const tokens: string[] = [];
        const out = await streamChat(messages, cfg, { onToken: (d) => tokens.push(d) });
        expect(tokens).toEqual(["Hel", "lo"]);
        expect(out).toBe("Hello");
    });

    it("falls back to a single onToken when the endpoint ignores stream:true", async () => {
        streamResponse(200, [JSON.stringify({ choices: [{ message: { content: "whole reply" } }] })]);
        const tokens: string[] = [];
        const out = await streamChat(messages, cfg, { onToken: (d) => tokens.push(d) });
        expect(tokens).toEqual(["whole reply"]);
        expect(out).toBe("whole reply");
    });

    it("maps a non-OK status to the existing error message using the body", async () => {
        streamResponse(500, ["upstream exploded"]);
        await expect(streamChat(messages, cfg)).rejects.toThrow(
            "AI service unavailable (500). Try again later.\nupstream exploded"
        );
    });

    // AI-07: an endpoint that goes quiet mid-reply is ended by the transport's idle timeout.
    it("asks the transport for an idle timeout, and explains a stall in its own words", async () => {
        mockAiFetch.mockRejectedValue(new Error("stalled"));
        await expect(streamChat(messages, cfg)).rejects.toThrow(/stopped sending for 120s/);
        expect(mockAiFetch.mock.calls.at(-1)![2].idleTimeoutMs).toBe(120_000);
    });

    it("propagates an AbortError from the transport", async () => {
        mockAiFetch.mockRejectedValue(new DOMException("The operation was aborted.", "AbortError"));
        await expect(streamChat(messages, cfg)).rejects.toMatchObject({ name: "AbortError" });
    });
});

describe("streamChat and error payloads", () => {
    // OpenRouter and other OpenAI-compatible servers report a failure after the
    // 200 as an error frame. It was ignored, so the user got an empty reply.
    it("rejects with the message of an SSE error frame", async () => {
        streamResponse(200, [
            'data: {"choices":[{"delta":{"content":"Par"}}]}\n',
            'data: {"error":{"message":"Provider returned error","code":502}}\n',
        ]);
        await expect(streamChat(messages, cfg)).rejects.toThrow("AI request failed: Provider returned error");
    });

    it("accepts a bare string error", async () => {
        streamResponse(200, ['data: {"error":"model overloaded"}\n']);
        await expect(streamChat(messages, cfg)).rejects.toThrow("AI request failed: model overloaded");
    });

    it("rejects a non-streamed body that is an error", async () => {
        streamResponse(200, [JSON.stringify({ error: { message: "quota exceeded" } })]);
        await expect(streamChat(messages, cfg)).rejects.toThrow("AI request failed: quota exceeded");
    });
});

describe("parseEdits", () => {
    const block = (s: string, r: string) => `<<<<<<< SEARCH\n${s}\n=======\n${r}\n>>>>>>> REPLACE`;

    // A deletion has nothing between the two markers. The regex required a
    // line there, so the block did not parse and the deletion was dropped.
    it("applies a block whose REPLACE half is empty", () => {
        const resp = "<<<<<<< SEARCH\nDelete me.\n=======\n>>>>>>> REPLACE";
        const res = parseEdits(resp, "Keep.\nDelete me.\nAlso keep.\n");
        expect(res).toMatchObject({ hasEdits: true, applied: 1, failed: 0 });
        expect(res.proposedDoc).toBe("Keep.\nAlso keep.\n");
        expect(res.explanation).toBe("");
    });

    it("deletes text inside a line without touching the line break", () => {
        const resp = "<<<<<<< SEARCH\n very\n=======\n>>>>>>> REPLACE";
        expect(parseEdits(resp, "a very good line\nnext\n").proposedDoc).toBe("a good line\nnext\n");
    });

    it("applies a single SEARCH/REPLACE block", () => {
        const doc = "# Title\n\nHello world.\n";
        const res = parseEdits(block("Hello world.", "Hello, brave new world!"), doc);
        expect(res.hasEdits).toBe(true);
        expect(res.applied).toBe(1);
        expect(res.failed).toBe(0);
        expect(res.proposedDoc).toBe("# Title\n\nHello, brave new world!\n");
    });

    it("applies multiple blocks in order", () => {
        const doc = "alpha\nbravo\ncharlie\n";
        const resp = block("alpha", "ALPHA") + "\n" + block("charlie", "CHARLIE");
        const res = parseEdits(resp, doc);
        expect(res.applied).toBe(2);
        expect(res.proposedDoc).toBe("ALPHA\nbravo\nCHARLIE\n");
    });

    it("counts a non-matching block as failed and leaves it out", () => {
        const doc = "one two three";
        const res = parseEdits(block("nonexistent", "x"), doc);
        expect(res.applied).toBe(0);
        expect(res.failed).toBe(1);
        expect(res.proposedDoc).toBe(doc);
    });

    it("treats a plain answer (no blocks) as not-an-edit", () => {
        const res = parseEdits("This document is about robots.", "anything");
        expect(res.hasEdits).toBe(false);
        expect(res.explanation).toContain("robots");
    });

    it("separates the summary sentence from the blocks", () => {
        const resp = "Tightened the intro.\n" + block("old", "new");
        const res = parseEdits(resp, "old text");
        expect(res.applied).toBe(1);
        expect(res.explanation).toBe("Tightened the intro.");
    });

    it("rewrites the whole document when SEARCH is the entire doc", () => {
        const doc = "completely\nold\ncontent";
        const res = parseEdits(block(doc, "brand new content"), doc);
        expect(res.proposedDoc).toBe("brand new content");
    });
});

describe("buildAskMessages", () => {
    it("puts the system prompt first and the document only in the latest turn", () => {
        const history = [
            { role: "user" as const, content: "hi" },
            { role: "assistant" as const, content: "hello" },
        ];
        const msgs = buildAskMessages(history, "# My Note\nbody", "", "summarize it");

        expect(msgs[0].role).toBe("system");
        // History is carried through verbatim and stays document-free (token efficiency).
        expect(msgs.some((m) => m.content === "hi")).toBe(true);
        // Assert on what buildAskMessages RETURNED, not on `history`, which is this
        // test's own literal declared six lines up. The old assertion read
        // `history.every(...)`, and since buildAskMessages spreads `...history` and
        // never mutates it, that assertion was structurally incapable of failing: it
        // would have stayed green if the function had started stuffing the whole
        // document into every history turn, which is the exact regression the comment
        // above says it is here to catch.
        const carried = msgs.slice(1, -1);
        expect(carried.map((m) => m.content)).toEqual(["hi", "hello"]);
        expect(carried.every((m) => !m.content.includes("My Note"))).toBe(true);

        const last = msgs[msgs.length - 1];
        expect(last.role).toBe("user");
        expect(last.content).toContain("# My Note");
        expect(last.content).toContain("summarize it");
    });

    it("includes the selected passage when present", () => {
        const msgs = buildAskMessages([], "full document text", "the selected bit", "what is this");
        const last = msgs[msgs.length - 1];
        expect(last.content).toContain("the selected bit");
        expect(last.content.toLowerCase()).toContain("selected");
    });
});
