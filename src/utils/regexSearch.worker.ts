import { evaluateRegex, type RegexRequest } from "./regexOperation";

self.onmessage = ({ data }: MessageEvent<RegexRequest>) => {
    try {
        self.postMessage(evaluateRegex(data));
    } catch {
        self.postMessage({ kind: "unavailable" });
    }
};
self.postMessage("ready");
