/**
 * Which files Dumont opens, and which of them are config files rather than
 * prose. A config file (TOML, YAML, JSON) opens in the editor only: there is no
 * reader view for it, and none of the Markdown machinery (the outline, export,
 * list continuation, smart paste, spellcheck) runs on it.
 *
 * The open dialog and the drag-and-drop handler read OPENABLE_EXTENSIONS, so
 * the two cannot disagree about what Dumont accepts, and src-tauri/src/lib.rs
 * keeps a copy for files the OS hands over (Open With, or a default app picked
 * for `.toml`). The OS file associations and the vault features (file
 * explorer, search, backlinks) stay Markdown-only, as they always were for
 * `.txt`.
 */

export type SourceLanguage = "toml" | "yaml" | "json";

const LANGUAGE_BY_EXTENSION: Record<string, SourceLanguage> = {
    toml: "toml",
    yaml: "yaml",
    yml: "yaml",
    json: "json",
};

export const TEXT_EXTENSIONS = ["md", "markdown", "txt", "text"];
export const SOURCE_EXTENSIONS = Object.keys(LANGUAGE_BY_EXTENSION);
export const OPENABLE_EXTENSIONS = [...TEXT_EXTENSIONS, ...SOURCE_EXTENSIONS];

const extensionOf = (name: string): string => {
    const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
};

/** The config language a file name says it holds, or null for Markdown and text. */
export function sourceLanguageFor(name: string | null | undefined): SourceLanguage | null {
    const ext = name ? extensionOf(name) : "";
    return Object.prototype.hasOwnProperty.call(LANGUAGE_BY_EXTENSION, ext) ? LANGUAGE_BY_EXTENSION[ext] : null;
}

/** Whether Dumont opens this path at all, case-insensitively, as the OS matches extensions. */
export function isOpenablePath(path: string): boolean {
    return OPENABLE_EXTENSIONS.includes(extensionOf(path));
}

/**
 * The save dialog's filters for a file of this name: its own type first, so
 * Save As on `config.toml` offers TOML rather than nudging it toward `.md`.
 */
export function saveFiltersFor(name: string | null | undefined): { name: string; extensions: string[] }[] {
    const markdown = { name: "Markdown", extensions: ["md"] };
    const lang = sourceLanguageFor(name);
    if (lang === "toml") return [{ name: "TOML", extensions: ["toml"] }, markdown];
    if (lang === "yaml") return [{ name: "YAML", extensions: ["yaml", "yml"] }, markdown];
    if (lang === "json") return [{ name: "JSON", extensions: ["json"] }, markdown];
    return [markdown];
}
