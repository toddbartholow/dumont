import { describe, it, expect } from "vitest";
import { AI_PROVIDERS, matchProvider, temperatureField } from "./aiProviders";

describe("matchProvider", () => {
    it("matches every preset by its own endpoint", () => {
        for (const p of AI_PROVIDERS) {
            expect(matchProvider(p.endpoint)?.id).toBe(p.id);
        }
    });

    it("tolerates surrounding whitespace and trailing slashes", () => {
        expect(matchProvider("  https://api.openai.com/v1/chat/completions/ ")?.id).toBe("openai");
    });

    it("returns null for empty and hand-configured endpoints", () => {
        expect(matchProvider("")).toBeNull();
        expect(matchProvider("   ")).toBeNull();
        expect(matchProvider("https://my-proxy.example.com/v1/chat/completions")).toBeNull();
    });

    it("every preset endpoint is a valid https/http URL", () => {
        for (const p of AI_PROVIDERS) {
            const u = new URL(p.endpoint);
            expect(["http:", "https:"]).toContain(u.protocol);
        }
    });
});

describe("temperatureField", () => {
    it("passes the temperature through for ordinary endpoints", () => {
        expect(temperatureField("https://api.openai.com/v1/chat/completions", 0.4)).toEqual({ temperature: 0.4 });
        expect(temperatureField("http://localhost:11434/v1/chat/completions", 0.7)).toEqual({ temperature: 0.7 });
        expect(temperatureField("not a url", 0.4)).toEqual({ temperature: 0.4 });
    });

    it("leaves it out for the Claude host, however the URL is written", () => {
        expect(temperatureField("https://api.anthropic.com/v1/chat/completions", 0.4)).toEqual({});
        expect(temperatureField(" https://API.anthropic.com/v1/chat/completions/ ", 0.4)).toEqual({});
    });
});
