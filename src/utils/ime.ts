// Whether a keydown belongs to an IME composition in progress. The Enter that
// commits a Chinese, Japanese or Korean composition reaches keydown too (macOS
// WebKit reports it as keyCode 229), and acting on it ran a palette command,
// jumped the find bar or sent a half-typed AI prompt while the user was only
// confirming the characters they had typed.
export function isImeComposing(e: { nativeEvent?: { isComposing?: boolean }; isComposing?: boolean; keyCode?: number }): boolean {
    return !!(e.nativeEvent?.isComposing ?? e.isComposing) || e.keyCode === 229;
}
