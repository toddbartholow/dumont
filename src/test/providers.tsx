// Modified by Todd Bartholow (2026) from an Apache-2.0 licensed original.
// See NOTICE for attribution and licence terms.

/**
 * The provider stack a component sees in the real app, for tests.
 *
 * ThemeProvider reads the theme, font and size from settings.json through
 * SettingsProvider, so a component that consumes the theme cannot be rendered
 * without both. Tests pass settings in directly rather than reaching for the
 * file: there is no Tauri backend under jsdom, and a test that wanted a specific
 * font should say so rather than depend on what happens to be on disk.
 */
import type { ReactNode } from "react";
import { SettingsProvider } from "../settings/SettingsProvider";
import { ThemeProvider } from "../context/ThemeContext";
import { defaultSettings, type Settings } from "../settings/schema";

interface Props {
    children: ReactNode;
    /** Overrides on top of the defaults, e.g. { "editor.minimap": true }. */
    settings?: Partial<Settings>;
}

export function TestProviders({ children, settings }: Props) {
    const values = { ...defaultSettings(), ...settings };
    return (
        <SettingsProvider
            initial={{
                values,
                // Every key counts as explicitly set: a test that asks for a theme
                // wants that theme, not the OS's opinion of one.
                present: new Set(Object.keys(values)),
                text: JSON.stringify(values, null, 2),
                error: null,
            }}
        >
            <ThemeProvider>{children}</ThemeProvider>
        </SettingsProvider>
    );
}
