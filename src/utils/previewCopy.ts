/**
 * Clipboard content for a selection in the reader, without the UI controls
 * that live inside the rendered document.
 *
 * Icons are Material Symbols ligatures: the heading permalink button holds
 * the literal text "link" (or "check" right after a copy), and the code
 * block's button holds "Copy". A plain browser copy takes that text along, so
 * copying a heading pasted as "Installationlink".
 *
 * The selection is cloned, controls are stripped, and the fragment is wrapped
 * in shallow clones of its ancestors up to (not including) `root`, so a
 * selection inside one heading or list still pastes as a heading or list
 * rather than bare text or orphan <li>s.
 */
const CONTROL_SELECTOR = "button, .material-symbols-outlined, [data-copy-exclude]";

/**
 * Write each checkbox's live state back into its `checked` attribute, on a
 * DETACHED copy. A task box ticked in the reader (or re-rendered after `[ ]`
 * became `[x]` in the source) changes only the `.checked` property: React 19
 * leaves the attribute as it was at mount, and innerHTML serializes attributes,
 * so exports and copies showed every task as it was when the document opened.
 * A clone keeps each box's live state, so syncing the clone gets it right
 * without touching the DOM React owns.
 */
export function syncCheckedAttributes(root: ParentNode): void {
    root.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]').forEach((box) => {
        if (box.checked) box.setAttribute("checked", "");
        else box.removeAttribute("checked");
    });
}

/** innerHTML of `el` with every checkbox serialized in its current state. */
export function liveInnerHtml(el: Element): string {
    const clone = el.cloneNode(true) as Element;
    syncCheckedAttributes(clone);
    return clone.innerHTML;
}

export function selectionFragment(range: Range, root: Element): HTMLElement {
    const fragment = range.cloneContents();
    fragment.querySelectorAll(CONTROL_SELECTOR).forEach((el) => el.remove());

    let content: Node = fragment;
    const start = range.commonAncestorContainer;
    let ancestor: Node | null = start.nodeType === Node.ELEMENT_NODE ? start : start.parentNode;
    while (ancestor && ancestor !== root && root.contains(ancestor)) {
        const shell = ancestor.cloneNode(false);
        shell.appendChild(content);
        content = shell;
        ancestor = ancestor.parentNode;
    }
    const container = document.createElement("div");
    container.appendChild(content);
    return container;
}

/** Plain text for the clipboard: innerText when laid out, textContent otherwise. */
export function fragmentText(container: HTMLElement): string {
    // innerText needs the node in the document to apply block and line breaks.
    container.style.position = "fixed";
    container.style.left = "-99999px";
    container.style.top = "0";
    document.body.appendChild(container);
    try {
        return container.innerText ?? container.textContent ?? "";
    } finally {
        container.remove();
        container.removeAttribute("style");
    }
}

/**
 * The body of a copy handler: writes the cleaned selection as HTML and plain
 * text. Returns false (leave the browser's default copy alone) when the
 * selection is empty or reaches outside `root`.
 */
export function writeCleanSelection(selection: Selection | null, root: Element, data: DataTransfer): boolean {
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return false;
    const container = selectionFragment(range, root);
    syncCheckedAttributes(container);
    const html = container.innerHTML;
    const text = fragmentText(container);
    data.setData("text/html", html);
    data.setData("text/plain", text);
    return true;
}
