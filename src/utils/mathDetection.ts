// Decides whether a document needs KaTeX. The reader lazy-loads the math
// plugins only when this says yes, so a miss leaves the document's math as
// literal dollar signs.
//
// $$...$$ for block math, ```math / ~~~math fences (rehype-katex renders
// `language-math` code), $...$ for inline math not preceded or followed by a
// digit (so "$5 and $10" is not math), and \ce{...} / \pu{...} so mhchem works
// without explicit $$. The inline branch allows a single character: `$x$` and
// `$n$` are math too, and requiring two characters left a document whose only
// math was a single variable unrendered.
const MATH_DETECTION_REGEX =
    /(\$\$[\s\S]+?\$\$)|(^ {0,3}(?:`{3,}|~{3,})[ \t]*math\b)|((?:^|[^\d$])\$(?:[^\s$]|[^\s$][^\n$]*?[^\s$])\$(?!\d))|(\\ce\{)|(\\pu\{)/m;

export const hasMath = (s: string): boolean => MATH_DETECTION_REGEX.test(s);
