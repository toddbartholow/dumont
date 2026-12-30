import type { RegexRequest, RegexResult } from "./regexOperation";
export type { RegexMatch } from "./regexOperation";

export function runRegex(request: RegexRequest, signal: AbortSignal): Promise<RegexResult> {
    if (signal.aborted) return Promise.resolve({ kind: "canceled" });
    return new Promise((resolve) => {
        let worker: Worker;
        try {
            worker = new Worker(new URL("./regexSearch.worker.ts", import.meta.url), { type: "module" });
        } catch {
            resolve({ kind: "unavailable" });
            return;
        }

        let finished = false;
        const finish = (result: RegexResult) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            worker.terminate();
            resolve(result);
        };
        const cancel = () => finish({ kind: "canceled" });
        let timer = setTimeout(() => finish({ kind: "unavailable" }), 5_000);
        signal.addEventListener("abort", cancel, { once: true });
        worker.onerror = worker.onmessageerror = () => finish({ kind: "unavailable" });
        worker.onmessage = ({ data }: MessageEvent<"ready" | RegexResult>) => {
            if (finished) return;
            if (data !== "ready") {
                finish(data);
                return;
            }
            clearTimeout(timer);
            timer = setTimeout(() => finish({ kind: "timed-out" }), 1_000);
            try {
                worker.postMessage(request);
            } catch {
                finish({ kind: "unavailable" });
            }
        };
    });
}
