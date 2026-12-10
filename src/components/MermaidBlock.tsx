import { useEffect, useState, memo } from "react";
import { useTheme } from "../context/useTheme";
import { themeType, type ThemeDef } from "../themes";
import { cachedMermaid, renderMermaid, type MermaidTheme } from "../utils/mermaidRender";

// Map the app theme to the closest built-in mermaid theme so diagrams match the
// surrounding UI. Dracula is a dark theme (was getting the light "default"), and
// Paper's warm light tone reads better with mermaid's softer "neutral" than the
// stark "default". PREVIEW-03.
//
// Darkness is ASKED FOR, not listed. This was a switch over theme ids with a
// `default: "default"` arm, so every dark theme added after it was written fell
// through to the LIGHT mermaid theme: a white diagram on a black page. Only the
// registry knows a theme's type, and it knows it for user themes too, which a
// literal list here could never have covered.
const themeToMermaid = (t: string, userThemes: readonly ThemeDef[]): MermaidTheme => {
    if (themeType(t, userThemes) === "dark") return "dark";
    // The warm light themes: mermaid's "neutral" is softer than the stark "default"
    // and sits better on a cream page.
    if (t === "paper" || t === "solarized-light") return "neutral";
    return "default";
};

interface MermaidBlockProps {
    code: string;
}

function MermaidBlockImpl({ code }: MermaidBlockProps) {
    // Subscribe to the app theme so diagrams re-render on light/dark switches —
    // previously mermaid.initialize ran once for the app lifetime, so existing
    // diagrams kept their original theme after a switch. PREVIEW-03.
    const { theme, userThemes } = useTheme();
    const [svg, setSvg] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const mermaidTheme = themeToMermaid(theme, userThemes);

    useEffect(() => {
        let cancelled = false;
        setError(null);
        const cached = cachedMermaid(code, mermaidTheme);
        if (cached !== undefined) {
            setSvg(cached);
            return;
        }
        // Re-rendered in the active theme, so diagrams follow light/dark switches.
        renderMermaid(code, mermaidTheme)
            .then((clean) => {
                if (!cancelled) setSvg(clean);
            })
            .catch((err: unknown) => {
                if (cancelled) return;
                const msg = err instanceof Error ? err.message : "Diagram failed to render";
                setError(msg);
            });
        return () => { cancelled = true; };
    }, [code, mermaidTheme]);

    if (error) {
        return (
            <div className="my-4 p-4 border border-[var(--danger)] rounded-lg bg-[var(--bg-secondary)]">
                <div className="text-sm font-semibold text-[var(--danger)] mb-1">Mermaid error</div>
                <div className="text-xs font-mono text-[var(--text-secondary)] whitespace-pre-wrap">{error}</div>
                <pre className="mt-2 text-xs opacity-70 overflow-x-auto">{code}</pre>
            </div>
        );
    }

    if (!svg) {
        return (
            <div className="my-4 p-4 border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-secondary)] animate-pulse text-xs text-[var(--text-secondary)] text-center">
                Rendering diagram…
            </div>
        );
    }

    return (
        <div
            className="my-4 flex justify-center mermaid-rendered overflow-x-auto"
            // The source and theme ride along so the PDF export can re-render a
            // diagram drawn for a dark page in the light theme it prints on.
            data-mermaid-source={code}
            data-mermaid-theme={mermaidTheme}
            // mermaid renders with securityLevel: strict, and its SVG has also been
            // through DOMPurify (utils/mermaidRender) before it gets here.
            dangerouslySetInnerHTML={{ __html: svg }}
        />
    );
}

// Memoized so a parent re-render with unchanged `code` skips re-running the
// effect entirely (the cache covers remounts; memo covers same-position renders).
export const MermaidBlock = memo(MermaidBlockImpl);
