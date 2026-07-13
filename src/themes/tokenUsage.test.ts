// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

/**
 * Colour tokens are only legible against the surface they are actually drawn on,
 * and that is a fact about the MARKUP, not about the palette. No amount of
 * checking contrast between token pairs can tell you which pairs meet on screen.
 * This test reads the components and enforces it there.
 *
 * The rule it guards: `--accent` may not be drawn on `--bg-hover`.
 *
 * `--accent` is a FILL token, held to 3:1. In vs2017 it is #007acc, which is
 * 3.70:1 on the panel but only 2.37:1 on --bg-hover. Seven components drew it
 * there anyway (an active toolbar button's text, the title bar's active state,
 * the AI panel's "selection" badge, the settings cards' selected ring, the table
 * of contents' active border), so in that theme those indicators were all but
 * invisible, and the three that were TEXT needed 4.5:1 and had 2.37:1.
 *
 * `--focus-ring` exists for exactly this: things drawn on --bg-hover. It is
 * #4fc1ff in vs2017 (5.29:1 there) and #d6bcfa in dracula (5.42:1).
 *
 * A token-pair contrast checker cannot catch a regression here, because once the
 * usages are fixed the pair no longer co-occurs and measuring it would condemn a
 * theme for a condition that is not on screen. The invariant lives in the markup,
 * so the test does too.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) return sourceFiles(full);
        return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : [];
    });
}

/** A class list that paints --bg-hover AND an --accent foreground on it. */
const DRAWS_ACCENT_ON_HOVER =
    /bg-\[var\(--bg-hover\)\][^"'`]*(?:text|ring|border)-\[var\(--accent\)\]|(?:text|ring|border)-\[var\(--accent\)\][^"'`]*bg-\[var\(--bg-hover\)\]/;

describe("colour tokens are used on surfaces they contrast with", () => {
    it("never draws --accent on --bg-hover (use --focus-ring)", () => {
        const offenders: string[] = [];

        for (const file of sourceFiles("src/components")) {
            readFileSync(file, "utf8").split("\n").forEach((line, i) => {
                if (DRAWS_ACCENT_ON_HOVER.test(line)) offenders.push(`${file}:${i + 1}`);
            });
        }

        expect(
            offenders,
            "--accent is only 2.37:1 on --bg-hover in vs2017. Use --focus-ring for anything drawn on a hover surface.",
        ).toEqual([]);
    });
});
