import type { TabState } from "./tabsModel";

const KEY = "dumont:drafts";
const MAX_DRAFTS = 20;
const MAX_CHARS = 3_000_000;

export type RecoveryDraft = Pick<TabState,
    "filePath" | "fileName" | "content" | "originalContent" | "cursorLine"> & { conflicted?: boolean };

export function readDrafts(): RecoveryDraft[] | null {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
        if (!Array.isArray(stored)) return null;
        return stored.filter((draft): draft is RecoveryDraft =>
            !!draft && (draft.filePath === null || typeof draft.filePath === "string") &&
            typeof draft.fileName === "string" && typeof draft.content === "string" &&
            typeof draft.originalContent === "string");
    } catch {
        return null;
    }
}

/** Return false if any whole draft could not be stored. On a write error the
 * previous snapshot stays intact. */
export function writeDrafts(drafts: RecoveryDraft[]): boolean {
    const selected: RecoveryDraft[] = [];
    const omitted: RecoveryDraft[] = [];
    let remaining = MAX_CHARS;
    for (const draft of drafts) {
        const size = draft.content.length + draft.originalContent.length;
        if (selected.length === MAX_DRAFTS || size > remaining) {
            omitted.push(draft);
            continue;
        }
        selected.push(draft);
        remaining -= size;
    }
    // A growing draft can outgrow the budget. Keep its previous whole copy if it fits.
    if (omitted.length && selected.length < MAX_DRAFTS) {
        const previous = readDrafts();
        for (const draft of omitted) {
            if (selected.length === MAX_DRAFTS) break;
            const backup = previous?.find((old) => old.filePath === draft.filePath && old.fileName === draft.fileName);
            if (!backup || selected.includes(backup)) continue;
            const size = backup.content.length + backup.originalContent.length;
            if (size > remaining) continue;
            selected.push(backup);
            remaining -= size;
        }
    }
    try {
        if (selected.length === 0 && drafts.length > 0) return false;
        if (selected.length > 0) localStorage.setItem(KEY, JSON.stringify(selected));
        else localStorage.removeItem(KEY);
        return omitted.length === 0;
    } catch {
        return false;
    }
}

export function restoreDraft(id: string, draft: RecoveryDraft, disk?: TabState): {
    tab: TabState;
    conflicted: boolean;
} {
    if (disk) {
        return {
            tab: { ...disk, content: draft.content, cursorLine: draft.cursorLine ?? disk.cursorLine },
            conflicted: draft.content !== disk.content &&
                (draft.conflicted === true || draft.originalContent !== disk.content),
        };
    }
    return {
        tab: {
            id, filePath: null, knownMtime: 0, fileSize: 0,
            fileName: draft.filePath ? `Recovered ${draft.fileName}` : draft.fileName,
            content: draft.content, cursorLine: draft.cursorLine,
            // A recovered deletion is still a draft even though its text is empty.
            originalContent: draft.content ? "" : "\0",
        },
        conflicted: false,
    };
}
