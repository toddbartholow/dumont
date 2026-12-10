import { describe, it, expect } from "vitest";
import { hasMath } from "./mathDetection";

describe("hasMath", () => {
    it.each([
        ["single-character inline math", "where $x$ is the input"],
        ["a single variable at the start of a line", "$n$ items"],
        ["longer inline math", "energy $E = mc^2$ here"],
        ["block math", "$$\n\\int_0^1 x\\,dx\n$$"],
        ["a backtick math fence", "```math\na^2 + b^2 = c^2\n```"],
        ["a tilde math fence, indented", "   ~~~ math\nx\n~~~"],
        ["mhchem without dollars", "\\ce{H2O}"],
        ["mhchem units", "\\pu{123 kJ/mol}"],
    ])("detects %s", (_, doc) => {
        expect(hasMath(doc)).toBe(true);
    });

    it.each([
        ["prices", "costs $5 and $10 today"],
        ["a lone dollar sign", "pay in $ only"],
        ["dollars with spaces inside", "a $ b $ c"],
        ["empty dollars", "$$ alone"],
        ["a fence that is not math", "```mathematica\nx\n```"],
        ["a fence indented four spaces (a code block)", "    ```math\nx\n```"],
        ["plain prose", "nothing to see here"],
    ])("ignores %s", (_, doc) => {
        expect(hasMath(doc)).toBe(false);
    });
});
