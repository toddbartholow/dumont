// The key a Ctrl/Cmd shortcut should match against.
//
// On a non-Latin layout (Russian, Greek, Hebrew, Arabic and so on) Ctrl+S
// reports e.key === "ы", so a handler testing for "s" never fires and save,
// open, new tab and the rest are all dead. With a modifier held and a
// non-ASCII character reported, fall back to the PHYSICAL key in e.code.
// Logical Latin layouts (Dvorak, Colemak) report an ASCII letter, so they keep
// their own mapping: Ctrl+S on Dvorak is wherever S is printed, as it should
// be. CodeMirror's own keymap already falls back the same way.

const PHYSICAL_PUNCTUATION: Record<string, string> = {
    Comma: ",",
    Backslash: "\\",
};

export function shortcutKey(e: KeyboardEvent): string {
    const key = e.key;
    if (!(e.ctrlKey || e.metaKey) || key.length !== 1 || key.charCodeAt(0) < 0x80) return key;
    const letter = /^Key([A-Z])$/.exec(e.code);
    if (letter) return e.shiftKey ? letter[1] : letter[1].toLowerCase();
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (digit) return digit[1];
    return PHYSICAL_PUNCTUATION[e.code] ?? key;
}
