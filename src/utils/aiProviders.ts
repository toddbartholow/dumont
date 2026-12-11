// Provider presets for the AI settings page: picking one fills the endpoint
// and a sensible default model, leaving only the API key to paste. Every
// preset speaks the OpenAI Chat Completions protocol (Gemini through its
// and Claude through their OpenAI-compatibility layers), which is the one
// protocol the app implements, so the only per-provider request difference is
// the temperature rule below. AI-05.

export interface AIProvider {
    id: string;
    name: string;
    endpoint: string;
    defaultModel: string;
    /** Shown under the API key field while this provider is selected. */
    keyHint: string;
    /** Local providers need no key; relaxes the field's placeholder. */
    keyOptional?: boolean;
    /** The API rejects a `temperature` field (Claude 4.7 and later return 400
     *  for any value below 1), so requests to this host leave it out. */
    omitTemperature?: boolean;
}

export const AI_PROVIDERS: AIProvider[] = [
    {
        id: "gemini",
        name: "Google Gemini",
        endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        defaultModel: "gemini-3.8-flash",
        keyHint: "Get a free key at aistudio.google.com/apikey and paste it above.",
    },
    {
        id: "openai",
        name: "OpenAI",
        endpoint: "https://api.openai.com/v1/chat/completions",
        defaultModel: "gpt-4o-mini",
        keyHint: "Create a key at platform.openai.com/api-keys and paste it above.",
    },
    {
        id: "claude",
        name: "Anthropic Claude",
        endpoint: "https://api.anthropic.com/v1/chat/completions",
        defaultModel: "claude-haiku-5-5",
        keyHint: "Create a key at platform.claude.com/keys/api-keys and paste it above.",
        omitTemperature: true,
    },
    {
        id: "ollama",
        name: "Ollama (local)",
        endpoint: "http://localhost:11434/v1/chat/completions",
        defaultModel: "llama3.2",
        keyHint: "No key needed. Everything stays on your machine.",
        keyOptional: true,
    },
];

const normalize = (url: string) => url.trim().replace(/\/+$/, "");

/** The preset whose endpoint matches, or null (empty or hand-configured). */
export function matchProvider(endpoint: string): AIProvider | null {
    const e = normalize(endpoint);
    if (!e) return null;
    return AI_PROVIDERS.find((p) => normalize(p.endpoint) === e) ?? null;
}

const hostOf = (url: string): string | null => {
    try {
        return new URL(url.trim()).host.toLowerCase();
    } catch {
        return null;
    }
};

/**
 * The sampling fields for a request body: `{ temperature }`, or nothing for a
 * host that rejects it. Matched by host rather than by exact endpoint, so a
 * hand-typed variant of the Claude URL is covered too.
 */
export function temperatureField(endpoint: string, temperature: number): { temperature?: number } {
    const host = hostOf(endpoint);
    const omit = host !== null && AI_PROVIDERS.some((p) => p.omitTemperature && hostOf(p.endpoint) === host);
    return omit ? {} : { temperature };
}
