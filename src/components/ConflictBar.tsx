import { useEffect, useRef } from "react";

interface ConflictBarProps {
    fileName: string;
    /** Replace the buffer with what is on disk, discarding the unsaved edits. */
    onReload: () => void;
    /** Write the buffer over what is on disk. */
    onKeepMine: () => void;
    /** Save the buffer under a new name while keeping the original file. */
    onSaveCopy: () => void;
    focusRequested: boolean;
    onFocusHandled: () => void;
}

/**
 * Shown above the editor while the open file has changed on disk AND the buffer has edits
 * of its own. Autosave stays paused until the conflict is resolved.
 */
export function ConflictBar({ fileName, onReload, onKeepMine, onSaveCopy, focusRequested, onFocusHandled }: ConflictBarProps) {
    const firstRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!focusRequested) return;
        firstRef.current?.focus();
        onFocusHandled();
    }, [focusRequested, onFocusHandled]);

    return (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 min-h-9 px-3 py-1 shrink-0 bg-[var(--bg-secondary)] border-b border-[var(--focus-ring)] text-xs no-select"
        >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--danger)]"></span>
            <span className="text-[var(--text-primary)] font-medium truncate">"{fileName}" changed on disk.</span>
            <span className="text-[var(--text-secondary)] hidden sm:inline">Autosave is paused until you choose:</span>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <button
                    ref={firstRef}
                    onClick={onSaveCopy}
                    className="px-2.5 py-1 rounded-[var(--radius-sm)] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                    Save a copy…
                </button>
                <button
                    onClick={onReload}
                    className="px-2.5 py-1 rounded-[var(--radius-sm)] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                    Reload from disk
                </button>
                <button
                    onClick={onKeepMine}
                    className="px-2.5 py-1 rounded-[var(--radius-sm)] font-medium bg-[var(--accent)] text-[var(--accent-text)] hover:opacity-90 transition-colors"
                >
                    Keep my version
                </button>
            </div>
        </div>
    );
}
