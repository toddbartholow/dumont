# Changelog

All notable changes to Dumont are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Dumont is a fork of [Paperling](https://github.com/Razee4315/Paperling) and its
version numbering starts fresh at 0.1.0. Everything below the "Paperling history"
divider is the upstream project's changelog, retained for provenance.

## [Unreleased]

## [1.1.15] - 2026-12-30

- **Unsaved drafts recover after an unexpected exit.** Dumont keeps a local
  recovery copy of dirty tabs and remembers files it could not reopen,
  including notes on an unavailable drive.
- **Keep both versions of a conflicted file.** Use **Save a copy…** to write
  your draft to a new filename. Failed reloads leave the last known disk
  revision intact, and closing after a save checks for edits made during the
  write.
- **Reader tasks update the source** in numbered lists, quotes, and callouts.
  In Split view, ticking a task preserves recent edits.
- **Regex Find and Replace stays responsive.** Matching and replacement run in
  a worker with a time limit.
- **API keys are tied to their service address.** Check the address in
  Settings → AI and choose **Use previous key here** to reconnect an existing
  key after upgrading.
- **Patched the Linux D-Bus dependencies.** Updated `zbus` and `zvariant` to
  address RUSTSEC-2026-0724, RUSTSEC-2026-0740, and RUSTSEC-2026-0741.

## [1.1.14] - 2026-12-15

### Changed

- **New app identifier, `com.toddbartholow.dumont`.** Settings, open tabs and
  recent files start fresh, because the identifier names the folder they are
  kept in. The AI API key is in the OS keychain and carries over.
- **Updates are signed with a new key.** Version 1.1.13 and earlier will not
  install this update; download and install it by hand once, and the in-app
  updater works again from then on.

## [1.1.13] - 2026-12-13

### Added

- **Minimap in Reader mode.** Turn on *Reader minimap* in Settings -> Editor
  (`editor.readerMinimap`, or *Show reader minimap* in the command palette) to
  show a borderless document overview tucked into the upper-right corner against
  the scrollbar. The overview is the rendered page in miniature, so images,
  diagrams and the frontmatter card take their real space and a click lands
  where the map says. The reading column makes room for it rather than running
  underneath. It is independent of the editor minimap, stays out of Split view,
  shifts below the find bar when Find is open, and supports clicking, dragging
  and wheel scrolling.

## [1.1.12] - 2026-12-12

### Fixed

- **Opening a TOML, YAML, JSON or text file with Open With.** Choosing Dumont
  for one of these files, with Open With or as its default app, opened an empty
  window: the file was handed over and then dropped because it was not
  Markdown. Such files now open as they do from File -> Open. Dumont still
  registers itself as the default app for Markdown only.

## [1.1.11] - 2026-12-12

### Added

- **TOML and JSON frontmatter.** A note that opens with a `+++` TOML block or
  a JSON object, as Hugo and Zola write them, now gets the same Properties card
  as YAML instead of showing the raw block as body text. Keys under a `[table]`
  appear as `table.key`. Edits from the card rewrite only the value that
  changed, so comments, quoting and layout stay as written.
- **TOML, YAML and JSON files open in the editor.** File -> Open and
  drag-and-drop accept `.toml`, `.yaml`, `.yml` and `.json`, highlighted in a
  monospace face. A config file has no reader view, so it always opens in the
  editor, and the next Markdown tab comes back in whatever view you left it in.
  The Markdown helpers stay out of the way there: Enter does not continue a
  list, paste inserts plain text, Tab indents with spaces, and Mod-/ comments
  the line. The outline and export are off for these files. The file explorer,
  search and backlinks still list Markdown only.

## [1.1.10] - 2026-12-11

### Added

- **Claude is an AI provider preset.** Pick Anthropic Claude in Settings -> AI
  and the endpoint and model (Claude Haiku 5.5) fill in; paste an API key from
  the Claude Console. Requests to Claude leave out the temperature setting,
  which its current models reject.

### Changed

- **The Gemini preset uses Gemini 3.8 Flash.** Its old default,
  `gemini-2.5-flash`, was shut down on December 1, 2026, and Google now
  answers it with the smaller Flash-Lite model. A saved setup keeps working;
  click Google Gemini again in Settings -> AI to move to the new model.

## [1.1.9] - 2026-12-11

### Security

- **Math renders with KaTeX 0.18.** KaTeX before 0.18.2 let a separate
  prototype-pollution bug switch on commands its trust setting is meant to
  refuse (GHSA-238p-pmpm-9mq7). Equations look the same; equation numbers
  keep their muted color.
- **The app no longer has blanket access to your files.** Exports were
  written through a filesystem permission that let the app's web view read,
  list and overwrite any file you can. Exports now go through one narrow
  command that writes only the file you picked in the save dialog, atomically.
- **The AI key is no longer sent over plain http to another machine.** An
  `http://` endpoint on a remote host would have carried the key in clear
  text. Use `https://`, or remove the key for a server that does not need one.
  Local servers on `localhost` and keyless endpoints work as before, and
  Settings warns when a saved key meets a plain-http remote endpoint.
- **Links in AI replies no longer navigate the app.** A reply can be steered
  by the open document, and clicking a link in it loaded the page in the app
  window itself, discarding unsaved work. Web and mail links now open in your
  browser or mail app, other links are plain text, and images in replies show
  their alt text instead of loading.
- **Links to other files no longer navigate Dumont away from your document.**
  Clicking a relative link to a PDF, image or folder replaced the app window
  with that file, losing unsaved edits. It now shows the file in your file
  manager. Middle-clicks on links are blocked too.
- **Mermaid diagrams are sanitized before they are shown.** The reader now
  runs mermaid's SVG through the same DOMPurify pass exports use, instead of
  relying on mermaid's strict mode alone. Diagrams with HTML labels keep them.
- **The updater unpacks downloads with a patched zip library.** On Windows
  the updater extracted update archives with `zip` 4.6, which has three
  published advisories (RUSTSEC-2026-0429, -0545, -0548). Tauri moves to 2.13
  and the updater plugin to 2.14, which uses `zip` 9. The same update takes
  `serde_json`, `cookie` and `url` past their own advisories.
- **Images in a document load only from image files.** `![](notes.txt)` or
  `![](.env)` read that file, and an export would have embedded it in the
  HTML you share. Only PNG, JPEG, GIF, WebP, BMP and SVG files load now.

### Changed

- **The AI key is stored through keyring 4.** The keychain code moves from
  the `keyring` 3 crate to `keyring-core` with one store per platform, which
  drops a D-Bus library the app never used (and its unmaintained-crate
  alerts) from the dependency list. A key saved by an earlier release is
  found where it was.

### Fixed

- **A slow file open no longer lands on top of what you did meanwhile.** If you
  switched tabs while a file was still loading, it pulled you back and
  replaced the tab you were in; now it opens behind it. Text typed into the
  previous file during the load is kept too.
- **Diagrams in a PDF are drawn for white paper.** With a dark theme, Mermaid
  diagrams were copied into the PDF in their dark-theme colors, light lines
  and text that almost vanished on the page. They are now redrawn in the
  light style for PDF and print.
- **Typing Chinese, Japanese or Korean no longer triggers Enter actions.** The
  Enter that confirms a composition ran the highlighted palette command,
  jumped the find bar, sent a half-typed AI prompt or picked a slash
  command. Those fields now wait until the composition is finished.
- **Keyboard shortcuts work on non-Latin keyboard layouts.** With a Russian,
  Greek, Hebrew, Arabic or similar layout, Ctrl+S, Ctrl+O, Ctrl+N, the
  palette, Ctrl+1 to 9 and the other letter shortcuts did nothing on Windows
  and Linux. They now follow the physical key.
- **Editing keys behave inside code blocks and tables.** In a code block,
  Enter no longer continues lines that look like list items or quotes, and
  Tab indents instead of jumping table cells. In tables, Tab skips over
  escaped `\|` pipes and lands at the start of cells without padding.
  Shift+Tab removes a single leading space or tab. Ctrl+/ and the toolbar's
  list and quote buttons work at the very start of a line and on several
  selected lines at once.
- **Pasting into a code block keeps the code as it was.** Code copied from
  VS Code or a terminal was converted to Markdown inside a fence, losing its
  indentation and adding escape characters. In code and in the properties
  block, a paste is now plain text, with no link or table conversion.
- **The slash menu no longer traps the arrow keys or opens in code.** Typing
  a path like ` /etc/hosts` left a hidden menu that swallowed the arrow keys
  and Escape. The menu also opened inside code blocks, where Enter could
  insert a command instead of a new line.
- **Regex find matches line by line.** `^` and `$` matched only at the start
  and end of the whole document, so `^#` found just the first line's heading.
  Replacements also understand `$<name>`, `` $` ``, `$'` and two-digit groups.
- **Find without Match case lands on the right text in non-English
  documents.** A letter like `İ` shifted every later match by one character,
  so the selection and replacements landed slightly off.
- **AI edits can delete text, and AI errors are shown.** An edit that removed
  text without replacing it was silently skipped. An error the AI service
  reported partway through a reply (common with OpenRouter) gave an empty
  reply and no message; it now shows the service's error.
- **Exports and copies show task checkboxes as they are now.** A task you
  ticked in the reader, or changed from `[ ]` to `[x]` in the source, came out
  in its original state in HTML, PDF and Word exports and when copied.
- **A note that starts with a horizontal rule shows all its text.** If the
  note began with `---` and had another `---` further down, everything
  between them was taken for properties and disappeared behind an empty
  Properties card. Properties now have to look like properties, and YAML's
  `...` closing line is accepted too.
- **Single-letter math renders.** A document whose only math was something
  like `$x$`, or a ```` ```math ```` block, showed the dollar signs and
  source as plain text.
- **Typing with the find bar open no longer jumps to a match.** An edit
  above a match moved it, and the find bar selected it again, so the next
  key you typed replaced the match. Only searching, Enter and Replace move
  the cursor now.
- **Enter in the command palette runs the highlighted command.** Results are
  grouped by section, but Enter picked by score, so a search whose matches
  spanned sections could run a different command than the one shown.
- **Exports keep their local images.** HTML, PDF and Word exports were
  meant to embed images from your folder, but the app's security policy
  blocked the step that reads them, so exported files showed broken images.
- **The last session reopens every tab again.** At launch the app saved an
  empty session over the real one before reading it back, so only the single
  last file came back.
- **A tab you open while the last session is restoring is kept.** The restore
  replaced the whole tab list when it finished, so a note started with Ctrl+N,
  a dropped file, or a file double-clicked during startup was lost along with
  its text. The restored tabs are now added alongside it, and your tab stays
  in front.
- **New File works after typing in a fresh Untitled tab.** It mistook the tab
  you were typing in for an empty one and did nothing.
- **Opening a file clears the previous file's pending review.** An AI
  suggestion or a version-history restore left on screen when you opened
  another file appeared over the new file, and accepting it wrote the old
  file's text in.
- **Pressing Replace twice quickly no longer corrupts the text.** A second
  Replace inside the find bar's refresh window cut at the old positions,
  turning "foo foo foo" into "xoo foo". Replace and Replace All now search the
  text as it is when you press them.
- **A paste that takes a moment lands where you pasted it.** Rich-text and
  image pastes read the cursor only after converting or saving, so typing in
  the meantime moved the paste, and switching tabs put it in the other
  document. They now go where you pasted, and are dropped if the document is
  gone.
- **The AI assist bubble no longer replaces the wrong text.** Replace used the
  positions from when the bubble opened, so typing above the selection while
  the AI worked overwrote other words. It now follows the selection through
  your edits, refuses with a message if you changed the selected words, and
  closes when you switch tabs.
- **The AI review closes once every change is accepted or rejected.**
  Resolving changes one at a time left the review banner up with nothing left
  in it. The same applies when restoring a version from history.
- **Tab and Enter in lists behave like other Markdown editors.** Tab and
  Shift+Tab nest or un-nest the whole item, indenting under `1.` by three
  spaces so it really nests. Enter on an empty nested item steps out one level
  instead of ending the list, and Enter right after the marker of an item with
  text no longer deletes the marker. Tab with a few words selected indents the
  line instead of deleting them.
- **Tab in the last cell of a table at the end of a document adds a row.** It
  used to insert two spaces in the cell instead.
- **Selected text is readable in the light themes.** In Light, Paper,
  Solarized Light and Catppuccin Latte, selected text turned dark on dark
  whenever the editor lost focus, and on every extra selection range. Each now
  uses a light selection color behind dark text. Solarized Dark's selection is
  a step lighter so it stands out from the page.
- **Images refresh when they change on disk.** An edited screenshot now
  updates when you switch back to Dumont, without flashing a placeholder. A
  note that embeds the same image many times reads it once.
- **Embedded base64 images display.** PNG, JPEG, GIF, WebP, BMP and AVIF data
  images now render, including in untitled documents. An image that cannot be
  loaded shows an error card instead of a placeholder that never finishes.
- **Copying from the reader leaves out icon text.** Copying a heading no
  longer pastes "link" after it, and copying code no longer picks up the
  "Copy" button label.
- **`[[...]]` inside code stays code.** Wikilink syntax in code blocks, inline
  code and math is no longer turned into links.
- **Headings in non-Latin scripts get their own anchors.** Chinese, Japanese,
  Cyrillic and Greek headings each get a distinct id, instead of all becoming
  "section".
- **The outline and the palette's heading list show only real headings.** `#`
  lines inside code blocks and frontmatter are no longer listed, titles show
  text instead of raw Markdown, and setext headings appear.
- **One task item no longer removes the bullets from a whole list.** Only the
  task items lose their bullets, in the reader and in exports.
- **Math renders correctly in HTML and PDF exports.** Exports now include
  KaTeX's stylesheet and the fonts the formulas use.
- **Wikilinks export as text instead of dead links.** HTML, PDF and Word
  exports no longer contain links that go nowhere, or stray internal
  attributes.
- **Files that start with a UTF-8 byte order mark show their frontmatter
  again.** The invisible mark kept the YAML block from being recognized. It is
  stripped on open and put back on save, so the file on disk keeps it.
- **Editing in the Properties card keeps your frontmatter's comments and
  formatting.** Any change in the card rewrote the whole YAML block, deleting
  comments and re-quoting values. Now only the line of the field you changed
  is rewritten.
- **PDF export no longer leaves temporary files behind.** On Windows each
  export left a copy of the document in the temp folder, and a failed export
  always did.
- **The AI privacy note says what is actually sent.** It claimed only your
  selected text was sent, unencrypted. The AI panel sends the whole open
  document and recent chat history, and https endpoints are encrypted in
  transit.
- **Clicking a tab puts the cursor in the note.** Focus stayed on the tab, so
  typing went nowhere and Backspace closed the document. Backspace no longer
  closes a tab; Delete on a tab you have tabbed to still does.
- **Unsaved tabs show a bullet before the name.** A dirty tab now reads
  "• name", like the window title, and screen readers hear "name (unsaved
  changes)".
- **Side panels no longer cover the first tabs.** With a side panel open, the
  tab bar and the changed-on-disk bar now sit beside it, as the document
  already did.
- **The Files panel stays open after you pick a file.** Opening the next file
  took two clicks.
- **Screen readers no longer read the status bar on every keystroke.** Only
  Saved and Unsaved are announced now, and the word count says "1 word"
  instead of "1 words".
- **Image placeholders no longer produce invalid HTML.** Loading and error
  placeholders were `<div>`s inside paragraphs.

## [1.1.8] - 2026-11-01

### Fixed

- **Mermaid and KaTeX no longer load at startup.** A build setting made the
  diagram library a hard dependency of the app's entry code, so all 3 MB of it
  was fetched and run on every launch, even with no document open. Both now
  load the first time a document needs them, and only the diagram types it
  uses. With an empty window, the JS heap drops from 23 MB to 8 MB.

## [1.1.7] - 2026-10-31

### Fixed

- **Find in the reader now has Match case and Regex.** Only the editor's find
  bar had them, so Find behaved differently depending on which view you were
  in. The reader's bar now has the same two toggles and says "Invalid pattern"
  for a regex that does not compile.
- **A regex match near the end of the document is selected in the editor.** A
  match was dropped when the pattern itself was longer than the text left after
  it (`\d+` against a final `5`), so it counted toward the total but the cursor
  never moved to it.

## [1.1.6] - 2026-10-26

### Fixed

- **Saving while closing no longer overwrites a file changed elsewhere.** Ctrl+S
  and autosave already refused to write over a change another program had made
  to the file, but "Save" in the unsaved-changes dialog, when closing the window
  or a tab, wrote straight over it. Now the close stops at that file, shows it
  with the "changed on disk" bar so you can choose which version to keep, and
  you close again once you have. Other files in the same close are still saved.
- **Home and End move the cursor in the font-size field, even with its list
  open.** With the preset list open they jumped the highlight to the first or
  last size instead, so the cursor could not reach either end of what you were
  typing.

## [1.1.5] - 2026-10-26

### Fixed

- **No white square in the editor's corner with word wrap off.** Where the
  vertical and horizontal scrollbars meet, Windows drew a white square that
  stood out on a dark theme. It now takes the scrollbar track's colour.

## [1.1.4] - 2026-10-26

### Added

- **Save and Save As buttons in the title bar.** On Windows and Linux there is
  no File menu, so saving meant knowing Ctrl+S, finding it in the command
  palette, or waiting for the prompt on close. The buttons sit beside New and
  Open, and their tooltips give the shortcuts.

### Fixed

- **Updating no longer discards unsaved work.** "Update now" installed and
  restarted straight away, and on Windows the installer ends the app with no
  chance to save, so an untitled note was lost outright. The update now
  downloads first, then asks to save or discard unsaved changes, the same
  question closing the window asks. Cancel keeps everything open, and the
  downloaded update waits behind a "Restart now" button.
- **Saving keeps the newest text, the file's permissions, and its symlinks.**
  Two saves of one document (autosave and Ctrl+S, say) now run one after the
  other, so a slow older save can no longer land last and put stale text back
  on disk. On macOS and Linux a save keeps the file's permissions instead of
  resetting them, so a private note stays private. Saving a note opened through
  a symlink now updates the file it points to, instead of replacing the link
  with a separate copy.
- **AI edits stay with the document they were asked about.** Switching tabs
  while the assistant was drafting edits used to show those edits over the
  new tab, and accepting them replaced it with a changed copy of the other
  document. The assistant now leaves them unapplied and says why. Text typed
  into the same document while it worked is kept: the edits are applied to
  the document as it is when the reply arrives.
- **Reloading a file changed by another program no longer loses your
  typing.** When Dumont regains focus it reloads files that changed on disk,
  if you have not edited them. Anything typed while that reload was reading
  the file, in the open tab or in another tab you switched to and back from,
  could be replaced by the version on disk. The reload is now dropped instead,
  and you get the usual "changed on disk" warning. Switching tabs while the
  check runs no longer reloads the wrong file.
- **Autosave no longer overwrites a file another program changed.** When a
  file changed on disk while you had unsaved edits in it, Dumont warned that
  saving would overwrite the other version, then autosaved over it anyway a
  moment later. A change made while Dumont kept focus was not noticed at all.
  Every autosave and Ctrl+S now checks that the file is still the version it
  last read or saved. If it is not, nothing is written: a bar above the editor
  offers "Reload from disk" or "Keep my version", and autosave waits for that
  choice. Background tabs get the same check.
- **A failed autosave is reported and retried.** When autosave could not
  write a file in a background tab (a full disk, a permissions problem, a
  network drive that dropped), it said nothing and never tried again, so the
  tab stayed unsaved until you went back to it. You now get a message naming
  the file, at most once every 30 seconds, and autosave keeps retrying, waiting
  longer each time up to a minute, until the write succeeds. The open tab's
  autosave retries the same way instead of waiting for your next keystroke.
- **A misbehaving AI endpoint can no longer use up the app's memory.** A
  reply was held in full however large it grew, twice over in the AI panel,
  and one that never sent a line break or never finished was kept waiting on
  indefinitely. Replies are now limited to 32 MB, and to 8 MB without a line
  break, and an error reply is cut to the part the message shows. In the AI
  panel, a reply that sends nothing for two minutes is stopped with a message
  saying so. A slow reply that keeps sending is never cut off, and Stop still
  ends a long one.
- **Search in files no longer opens a result for a search you cleared.**
  Clearing the box or closing the panel while a search was still running let
  its results arrive afterwards and fill the list, and Enter on the empty box
  opened one of them. A cleared or closed search is now dropped, and Enter
  opens a match only once the results are for what is in the box. The file
  explorer had a similar slip: moving between folders quickly could show the
  previous folder's files under the new one's name.
- **The AI assist bubble stays busy until its own reply arrives.** Closing
  the bubble while it worked and asking again before the first request had
  wound down re-enabled its buttons while the second request was still
  running. Each request now affects the bubble only while it is the current
  one.
- **A save that finishes after you switch tabs updates the right tab.** Saves
  run in the background, and one still in flight when you changed tabs was
  applied to the tab you switched to: that tab could show as unsaved when it
  was not, and a Save As could give it the other document's name and path.
  The result now goes to the tab that was saved.
- **Option+Arrow in the editor no longer also switches tabs.** Alt+Left and
  Alt+Right (Option on a Mac) move the caret by word in the editor, and the same
  keypress used to switch to the neighboring tab as well. They now switch tabs
  only when the caret is not in the editor or a text field; inside the editor,
  Ctrl+Tab, Ctrl+Shift+Tab and Ctrl+PageUp/PageDown still do.
- **Cmd+Shift+T and Cmd+1 to Cmd+9 work on macOS.** The shortcuts cheatsheet
  listed them, but only the Ctrl versions did anything. Reopen closed tab and
  jump to tab now take Cmd on macOS, and the Ctrl versions keep working.
- **Shortcut hints name the right key on macOS.** Tooltips, the command
  palette and the welcome screen said Ctrl for shortcuts that are Cmd on a Mac.
  They now show the macOS menu form there (⌘S, ⇧⌘S) and Ctrl elsewhere. The
  split view tooltip also stops showing a doubled backslash, and the settings
  file editor no longer suggests Cmd+Space, which is Spotlight.
- **The keyboard shortcuts cheatsheet matches what the keys do.** On macOS it
  listed Cmd+Tab and Cmd+Shift+Tab for switching tabs (they are Ctrl+Tab and
  Ctrl+Shift+Tab; Cmd+Tab is the app switcher) and F11 for fullscreen (F11 is
  Show Desktop; the View menu's ⌃⌘F is the key). On Linux it listed Ctrl+J for
  AI assist, which does nothing there; it is Alt+J. New tab and Close tab are no
  longer listed twice.
- **The macOS menu bar does nothing on the welcome screen that the keyboard
  would not.** File > Save opened a Save As dialog for an empty, tabless
  buffer, and the View menu's items changed the view mode and side panel with
  no document open. They now follow the same rules as their shortcuts.
- **The title bar knows when the window is fullscreen, however it got there.**
  Entering fullscreen from the macOS View menu (⌃⌘F) left the title bar's
  square button offering Maximize, and the next fullscreen toggle did nothing
  visible. The app now follows the window's real state on macOS, and leaving
  fullscreen no longer re-maximizes a window that was not maximized when it
  went in. The exit hint and the fullscreen notice also name ⌃⌘F on macOS
  instead of F11, which is Show Desktop there.
- **Alt+Left and Alt+Right keep switching tabs after you tick a task.** A
  clicked task checkbox in the reader keeps focus on Windows, and the tab keys
  treated it as a text field and stood down. Only fields with a caret count now.
- **The cheatsheet filter finds macOS shortcuts by name.** With the keys shown
  as ⌘ and ⇧, typing "shift", "cmd+s", "option+cmd+f" or "ctrl+shift+s" found
  nothing. Each key now also matches its chord written out with Mac modifier
  names, in either order, and its Windows and Linux spelling.
- **The settings file editor says its list of settings opens as you type.**
  The hint named only a key, and on a Mac that key, ⌃Space, is the default
  shortcut for switching input sources.
- **The built-in tutorial gives the Mac keys for bold, italic and link.** It
  said Ctrl+B, Ctrl+I and Ctrl+K. In the macOS editor Ctrl+B moves the caret
  back a character, Ctrl+K deletes to the end of the line, and Ctrl+I does
  nothing; the tutorial now names Cmd on macOS.

## [1.1.3] - 2026-10-10

## [1.1.2] - 2026-10-09

### Fixed

- **A selection changed color on the line under the pointer.** Dragging across
  several paragraphs in the editor showed the selection color everywhere except
  the paragraph holding the end of the selection, which turned the gray of the
  current-line highlight. That highlight is opaque and is drawn on top of the
  selection, so it covered it. The current line is now highlighted only while
  nothing is selected, in the editor and in the settings JSON editor.

### Security

- **Updated the HTTP stack behind AI requests and update downloads** past two
  Rust advisories: h2 0.4.20 for RUSTSEC-2026-0258, where a server could make
  the connection queue empty frames without limit until it ran out of memory,
  and rustls 0.23.45 for RUSTSEC-2026-0285, where a TLS 1.3 handshake message
  was accepted at the wrong encryption level.
- **Updated DOMPurify to 3.4.16**, the sanitizer behind HTML export and mermaid
  diagrams. The fixes since 3.4.12 cover in-place sanitizing and specific hook
  paths that neither the export nor mermaid reaches, so this is precautionary
  rather than a fix for a reachable hole.

## [1.1.1] - 2026-07-29

### Added

- **A Find button in the title bar.** Search had no clickable affordance at all:
  every one of the three find surfaces was keyboard-only, and none of them
  appeared in the command palette either, so there was no way to discover that
  the app could search except by guessing the shortcut. The button toggles
  whichever bar matches the current view, the reader's find-in-page in reader
  mode and the editor's find bar in code or split mode, and it names the one it
  will open in its tooltip and label. It toggles rather than only opens because
  it is the one find control always on screen, so a second click has to be the
  way back out.

### Changed

- **Ctrl+F on an already-open find bar now takes you back to the search box**
  instead of doing nothing. It refocuses the field and selects the query, the way
  browsers and other editors behave. The search origin is left alone on a repeat
  press, so coming back to a search in progress does not silently move which
  match Enter jumps to next. The title-bar button still toggles, because a button
  that is always on screen needs a second click that closes.
- **Em dashes are gone from the text the app displays.** The house style has
  banned them since the fork, but the strings had never been swept: the window
  title, the tab label for two same-named files, the cheatsheet's group headings,
  the unsaved-changes tooltip, the AI placeholder and error messages, the update
  dialog, and the fullscreen toast all carried one. They are now commas, colons,
  parentheses or two sentences. Code comments still have them and are left for a
  separate pass.

### Fixed

- **Reader-mode Cmd+F and Cmd+Shift+F did nothing on macOS.** Both tested
  `ctrlKey` alone, so find-in-page in reader mode and search-across-files needed
  a literal Control key on a Mac, while the shortcut cheatsheet advertised them
  as ⌘F and ⌘⇧F. The neighboring toggles that look like the same bug are not:
  Cmd+Shift+O, B and H are registered as native menu accelerators, which is why
  those handlers stay Ctrl-only. Find is deliberately kept out of the menu (a
  menu accelerator would take Mod+F away from the editor), so nothing was
  covering the Mac case for these two.
- **Ctrl+F did nothing in split view with the caret in the preview pane**, and in
  code mode whenever focus had fallen outside the editor (after a dialog closed,
  say). Find in code and split view comes from the editor's own keymap, which
  needs editor focus, and the app's handler only covered reader mode, so those
  cases fell through to nothing on every platform. The handler now covers them,
  and keeps out of the focused-editor case by checking whether the editor already
  claimed the key rather than by guessing from the view mode.
- **Cmd+Shift+E did nothing on macOS.** Same cause as the find shortcuts: the
  File Explorer menu item deliberately carries no accelerator, so the keyboard
  handler was the only thing covering it, and it tested `ctrlKey` alone. Cmd+E
  (toggle reader/editor) is left alone on purpose, because that one IS a menu
  accelerator and widening it would toggle the mode twice.
- **Ctrl+F opened a find bar behind an open dialog.** With the command palette,
  settings or cross-file search up, Ctrl+F opened the find bar underneath the
  dialog's overlay and moved the cursor into a field that could not be seen, so
  typing went nowhere visible and Escape closed the hidden bar instead of the
  dialog. Nothing in the app claims an F chord, so the check that keeps Ctrl+F
  out of the focused editor did not cover this and a separate one was needed.
- **Ctrl+F threw away an open replace box.** Opening find and replace with
  Ctrl+H, clicking back into the text, then pressing Ctrl+F to return to the
  search field collapsed the replace row and discarded whatever had been typed
  in it. The editor's keymap and the title-bar button reached the same bar by two
  routes that disagreed, and which one ran depended only on where the cursor was.
- **The cheatsheet listed only one of the two find bars.** Reader-mode find was
  missing entirely; the single Find row sat under the editor group, so the bar
  that opens in the default view was undocumented.
- **Shortcut hints could name the wrong modifier key.** Four surfaces each kept a
  private copy of the "is this a Mac" test, in two different flavors, and the two
  that checked only the deprecated `navigator.platform` would fall back to
  showing Ctrl on a Mac wherever that returns empty. They now share one
  definition, which keeps the userAgent fallback.

## [1.1.0] - 2026-07-28

### Changed

- **Every Appearance setting now fits on one screen.** The pane was about twice as
  tall as the window it opened in, so Font size and Reader width sat below the
  fold behind a wall of theme swatches, and Reader width in particular was
  effectively undiscoverable: you had to scroll past everything else to learn it
  existed. The theme tiles are now a compact row with the color chip beside the
  name rather than a card stacked above it, which reclaims more than half the
  height on its own, and Font, Custom font, Font size and Reader width sit in one
  divided group of rows, the same shape the Editor and Files panes already used.
  "Open the themes folder" moved onto the Theme heading, next to the list it
  opens.

### Fixed

- **Dropdowns at the foot of the Settings panes no longer open into a wall.** A
  list decided whether it had room below it by measuring against the window,
  which is the wrong edge when the control sits inside a scrolling pane: the
  Reader width list would open downward and be clipped by the pane it lives in
  rather than flipping to open upward. It now measures against whatever actually
  clips it.

- **Screen readers can tell which theme is selected.** The theme tiles marked the
  active theme with a ring and nothing else, so assistive technology heard a row
  of identically named buttons with no indication of which one was on.

- **The font size field's error message is announced again.** "Size must be
  between 11 and 32" was hidden with `display: none` until it had something to
  say, which takes it out of the accessibility tree entirely, so the live region
  meant to speak it had nothing to announce. It is the only feedback for a bad
  size.

- **The keyboard focus ring is visible on every theme.** It was drawn in the
  accent color, and because the ring sits just outside the element it lands on
  the input background, where VS 2017 Dark's blue is 2.79:1 against the 3:1 an
  indicator needs. It now uses the token that exists for keyboard cursors, which
  is between 5.5:1 and 19.8:1 there across all ten themes, and is the same color
  on four of them. The dashed outline shown when you drag a file onto the welcome
  screen had the same problem and the same fix.

- **Each Appearance setting is announced by one name instead of two.** Reader
  width was labelled twice over, and the font size control called itself "Size"
  under a heading that said "Font size". Each row now carries a single label that
  its control refers to.

- **The check mark on the selected font meets the contrast floor.** It was drawn
  in the accent color, which falls to 2.37:1 against a hovered row in the VS 2017
  Dark theme, well under the 3:1 a non-text indicator needs.

- **Searching the settings for "font" now finds Font size.** The row was matched
  against the word "size" alone, so the obvious search for it hid it, and typing
  its actual name hid every Appearance setting at once.

## [1.0.0] - 2026-07-18

### Changed

- **Version 1.0.0.** The feature set that accumulated through the 0.x series is
  declared stable: the reader-first views, settings.json configuration, themes,
  exports, AI editing, and the security hardening around all of them. No
  functional changes since 0.5.0. The project history was consolidated to a
  single root commit and the 0.x releases were retired.

## [0.5.0] - 2026-07-16

### Fixed

- **Opening several Markdown files at once now opens all of them.** Selecting multiple `.md`
  files in Finder or Explorer and opening them while Dumont was not yet running opened only one
  and silently dropped the rest, because the launch path that hands the files to the app held a
  single slot. It is a queue now: every file opens as a tab, with the first as the active one.
  (Opening several while the app was already running always worked, and still does.)

- **The version-history store no longer grows without bound.** History is keyed by the file's
  path, so renaming or deleting a note stranded its snapshots under the old key forever, with
  nothing to ever reclaim them. A one-time sweep at startup now retires the history of a note
  that has been deleted, adopts a snapshot that a crash left written-but-unrecorded, and clears
  the temporary file an interrupted save leaves behind. It is deliberately careful with notes
  that live on external or network drives: a file that is missing only because its volume is
  unplugged keeps its history, which returns intact when the drive does.

## [0.4.2] - 2026-07-15

### Added

- **The reading column has a width setting, and code blocks and tables use the space they
  need.** The reader view capped every document at an 800px column. On a large screen that
  wasted most of the width, and worse, it squeezed wide code blocks and tables into the same
  narrow measure and clipped their long lines behind a scrollbar while the rest of the window
  sat empty. Reader width is now a setting (Appearance > Reader width) with four tiers, narrow
  through full width; the default is wider than the old fixed column and tuned for a maximized
  1920px window. At the narrow, medium and wide tiers the prose stays at a comfortable measure
  while code blocks and tables break out wider, so their long lines and extra columns are no
  longer clipped; the full tier fills the window with both. A table
  that is still too wide for the broken-out column (an unbreakable token, many columns, a large
  body font) now scrolls sideways inside its own box, the way code blocks already do, instead of
  being cut off or pushing the whole page sideways. A narrower window shrinks each tier to fit.

## [0.4.1] - 2026-07-15

### Security

- **The AI API key no longer enters the webview.** It was read out of the OS keychain into
  the preview and passed back on every request, so a single cross-site-scripting bug in
  rendered content could have read it with one call. Now Rust reads the key from the keychain
  itself when it makes the request and attaches the header there; the command that returned
  the key is gone, replaced by one that only reports whether a key is saved. The Settings
  field is write-only to match: it shows that a key exists without ever showing the value.
  The key lives in the keychain and nowhere else, with no plaintext fallback.

- **Exported HTML from a shared note can no longer run script or phone home.** A Mermaid
  diagram is the one piece of rendered content that skips the Markdown sanitizer, and a
  standalone exported file has no content-security-policy to fall back on. Exports now
  re-sanitize every diagram: any script, event handler, or javascript: link is removed, and a
  remote stylesheet import or image URL hidden in a diagram's styles, which would quietly fetch
  from a stranger's server when the file is opened, is neutralized. The diagram itself is
  unchanged.

- **The document view can no longer reach arbitrary HTTPS hosts.** The content-security-policy
  allowed connections to any https host, which nothing in the app needs (AI requests and
  update checks go through the Rust backend, not the web view), so the allowance only stood as
  a ready outbound path if a script ever ran in the preview. It is gone; the view can reach the
  app itself and a local AI endpoint, and nothing else.

### Fixed

- **Most of the app's small print was unreadable, on every theme.** Setting descriptions,
  backlink line numbers, command-palette shortcut hints, recent-file paths and timestamps,
  empty-state copy, placeholders: sixty places where you are meant to read something, all
  painted in a gray that clears the contrast floor on none of the ten themes. It is 2.11:1 on
  Nord, and even Paper, the best case, only reaches 4.24:1 against a 4.5:1 requirement. They
  are all in a readable color now, between 5.34:1 and 8.11:1, and still visibly quieter than
  the labels they sit under.

## [0.4.0] - 2026-07-14

### Fixed

- **Two saves of the same document at once could corrupt it. Update from 0.3.0.**
  `save_file` built its temporary file's name from the document's path and the process
  id alone, so two saves of one document computed the same temp path. Creating a file
  truncates it, so the second writer truncated the first mid-write, the two interleaved
  at their own offsets, and whichever finished first renamed a splice of both over the
  document. The other then reported "Failed to save file" for a save that had just
  helped destroy it. A test that runs forty concurrent pairs corrupted the file on the
  first round; the temp name now carries a per-call counter, and that test pins it.

  This was not exotic. Autosave arms its timer on your last keystroke, and Ctrl+S does
  not change the text, so the timer is never cleared and both saves end up in flight.
  Two quick presses of Ctrl+S did it just as well.

- **A closed find bar could yank the caret out of the sentence you were typing.** The
  bar is mounted even when hidden and did not clear its query on Escape, so it went on
  searching. Once an edit shifted a match's offset it would jump the selection back to
  a match you had already dismissed, at a position decided by wherever the cursor
  happened to be when you first pressed Ctrl+F.

- **Exporting to HTML while using a theme of your own painted the document in the
  built-in dark theme instead.** The export resolved the theme without being told about
  user themes, so a custom id was not found and quietly fell back to the base palette.

- **An edit to `settings.json` made outside Dumont could be swallowed for good.** The
  app remembers what it last wrote so it can ignore the echo of its own save, but it
  never forgot it, so "the echo of our last write" had really come to mean "any text
  this app has ever written, forever". Edit the file by hand, then undo that edit back
  to something Dumont had written before, and the app never noticed the undo and later
  wrote its stale copy back over it.

- **A file named `NOTES.MD` was invisible to the app that had just opened it.** Every
  place that decides what counts as a markdown file spelled the test out for itself,
  and all of them compared the extension case-sensitively. macOS and Windows match file
  associations without regard to case, so the system really does hand an uppercase file
  to Dumont: double-clicking it raised the window and did nothing, and the file was
  missing from the explorer, from search and from backlinks, while File > Open opened it
  quite happily. There is one definition of "markdown file" now, and it ignores case.

- **`Ctrl+Shift+E` and `Ctrl+Shift+O` did nothing with CapsLock on.** CapsLock inverts
  Shift, so the key arrives lowercase and the two shortcuts were testing for the
  uppercase letter only. The file explorer and the outline are reachable again.

- **The placeholder shown while an image loads was invisible on every theme.** It was
  painted with a color token that no theme defines.

- **Exported code blocks lost their monospace fallback on Linux.** The export carried
  its own copy of the font stack and the copy had drifted, dropping the one entry that
  Linux actually resolves. It now uses the same stack as the app.

### Changed

- **The app is a third smaller and no longer freezes while it starts.** There was no
  release profile at all, so it shipped with link-time optimization off, sixteen
  codegen units and every debug symbol still in the binary: 17.1 MB of executable, now
  10.7 MB, with no change in behavior. (Optimizing for size rather than speed would
  save another 2 MB, and aborting on panic another 4, but the first slows down the
  cross-file search and the backlink scan, and the second turns any panic into an
  instant kill with your unsaved work in memory. Neither is a good trade in an editor.)

  Separately, six commands that read and write files were being dispatched onto the
  main thread, so the window could not paint or respond while they ran. Saving a
  setting fsynced there, which on a busy or network-mounted disk is tens to hundreds of
  milliseconds of frozen window in response to clicking a checkbox. Worse, reading the
  AI key from the OS keychain ran there too, and on an unsigned build macOS answers that
  with a permission prompt and blocks until you dismiss it, which it does while the app
  is starting. All six now run off the main thread.

- **Version history is off by default** (`files.history`). It would otherwise be the
  only default that writes to your disk unasked, keeping a second copy of every
  document you save in a directory you have never heard of, and that is a decision to
  hand to you rather than make for you. The History panel says so plainly instead of
  showing an empty list, warns that nothing before now is recorded, and turns it on in
  a click.

- **The AI assistant is off by default** (`ai.enabled`). Dumont is a prose editor
  first, and the writer opening a Markdown file has not asked for an assistant. The
  setting gates the titlebar button, the panel, the command palette entries and Alt+J,
  so off means the app has no AI surface in it at all rather than a dormant one. Turn
  it on in Settings > AI, which is where its endpoint and model have to be configured
  in any case. Word wrap is now the only thing switched on out of the box.

## [0.3.0] - 2026-07-14

### Added

- **Backlinks (linked mentions).** A left-hand panel listing every `[[wikilink]]`
  that points at the open note: which file it is in, which line, the line itself,
  and the alias when the link carries one. Clicking a mention opens that file at
  that line. Ctrl+Shift+B, the status bar's link button, View > Backlinks, or the
  command palette.

  It scans the open note's OWN FOLDER, one level, and does not recurse. That is
  the wikilink resolver's rule rather than a shortcut: `[[Foo]]` resolves against
  the folder of the file it is written in, so a `[[Foo]]` in `sub/Baz.md` opens
  `sub/Foo.md` and not the `Foo.md` one level up. Listing it under the wrong
  note's backlinks would be a lie about where the link goes.

  Matching is case-insensitive, also for a reason: macOS and Windows both resolve
  `[[foo]]` to `Foo.md`, and Dumont's resolver probes the filesystem, so on those
  platforms the link really does open the note. A `[[Foobar]]` is still a
  different note, and a target the resolver would refuse (anything with a path
  separator or a `..`) is not counted at all.

- **Local version history: every save takes a snapshot, and any snapshot can be
  brought back.** `Ctrl+Shift+H`, the clock icon in the status bar, View > Version
  History, or the command palette. On by default (`files.history`), because a
  safety net you have to know about and go and switch on is not one: the moment it
  becomes useful is the moment it is too late to have enabled it. Snapshots live in
  the app's data directory, not next to the document, so nothing appears in the
  user's folders and nothing lands in their git repo.

  Restoring is a PROPOSAL, not an act. Picking a snapshot loads it into the same
  diff view the AI review uses: the old text arrives as a proposed change against
  what is on screen now, with per-chunk accept and reject, and nothing reaches the
  disk until Ctrl+S. The banner names the version on offer ("Snapshot from 3 minutes
  ago") rather than the AI review's wording, because the text is the writer's own
  earlier draft and crediting it to an AI would misdescribe what accepting it does.
  There is deliberately no command that overwrites the file with a snapshot. That
  would be the one irreversible operation in a feature whose whole purpose is
  reversibility, and it would be the one that quietly destroys whatever the user
  wrote since the snapshot was taken.

  The number that makes it work is `files.historyInterval` (60 seconds by default).
  Autosave writes 1.5 seconds after you stop typing, so a snapshot per save is a
  snapshot every couple of seconds, and ten minutes of writing would push the
  user's actual history out through the retention cap: a version history that
  destroys history, silently, and worst for the people who write the most. So a
  save that lands inside the interval is not recorded at all.

  Skipping such a save is not the same as folding its content into the newest
  snapshot, and the difference is the difference between a safety net and a trap.
  Take the case the feature exists for: you delete three paragraphs and save. Fold
  that content in and the newest snapshot becomes the DAMAGED one, thirty seconds
  after the good copy was taken, and the good copy is gone. Skip it and the newest
  snapshot still predates the deletion, which is the version you are reaching for.
  A snapshot's content is always the document as it stood at that snapshot's
  timestamp, never later. What you wrote in the last minute is not in the history,
  but it is not lost either: autosave has already written it to the file itself.

  `files.historyLimit` (50) caps how many are kept per file; the oldest are pruned,
  content and all.

  Writes are atomic (sibling temp file, fsync, rename), the same as settings.json
  and the document itself. Without the fsync a crash can leave a snapshot that
  exists, is named correctly, and is empty, which is precisely the failure this
  feature exists to prevent. Snapshotting is fire-and-forget: it is never awaited,
  it swallows its own errors, and it never raises a toast, so a full disk in the
  history store cannot slow down or fail a save that in fact succeeded.

- **Five more built-in themes: Solarized Dark, Solarized Light, Nord, Catppuccin
  Mocha and Catppuccin Latte.** Ten in total now, and a real light/dark balance:
  the five that shipped before were three darks (two of them high-chroma IDE
  themes built to make code tokens pop) against two lights, which is a strange
  lineup for an app whose default view is prose. All five new palettes carry
  their own code-block colors rather than deriving them, for the reason the VS
  2017 theme already did: Solarized sets strings in cyan and keywords in green,
  and a Solarized code block that does neither is not Solarized.

  The hues are the published ones; some of the lightness is not. Every theme
  Dumont ships has to clear the same contrast floors, and several of these
  palettes do not come close: Nord sets code comments at 1.4:1 against the
  surface a code block is drawn on, Catppuccin Latte its yellow at 2.15:1, and
  Solarized Light's own body tone is 4.13:1 on Solarized Light's own background,
  under the 4.5:1 that text needs. Every theme Dumont shipped before this one
  puts its code comments at 5:1 or better. So where a color could not carry a
  word, it was moved along one axis only: hue and saturation are the palette's,
  lightness is whatever clears the floor. Latte moves furthest, because a light
  pastel palette cannot hold 4.5:1 and stay pastel, so its peach reads as a burnt
  orange and its yellow as an ocher. Catppuccin Mocha needed nothing at all.

  Each adjustment carries its measured ratio in `src/themes/builtin.ts`, and the
  floor is enforced by a test rather than by good intentions.

### Changed

- **The theme picker scrolls, and its swatches show each theme's accent.** With
  ten themes plus however many the user has written, the grid pushed Font and
  Font size off the bottom of the Appearance pane; it now has a fixed height and
  scrolls, and it opens scrolled to whichever theme is active. The swatch used to
  be the page color beside the panel color, which told the five original themes
  apart only because they happened to have a visible step between the two.
  Solarized Dark is `#002b36` on `#00212b`: a flat square. The second tone is now
  the accent, which is the color anyone choosing Dracula over Nord is actually
  choosing.

### Fixed

- **The left sidebar panels covered the editor instead of sitting beside it.** Each
  one is a `fixed left-0` aside 288px wide, and the editor still began at the window
  edge underneath it, so the leftmost 288px of the text was hidden. It never showed,
  because reader mode centers its column inside margins wide enough to swallow the
  overlap, and the File Explorer and outline are usually read against reader mode.
  Restoring a snapshot is what exposed it: that drops the editor into split mode, and
  the diff's line numbers and the opening words of every changed line disappeared
  under the History panel. The editor area now reserves room on the left exactly as
  it already did on the right for the AI panel.

- **The split divider fought the cursor whenever a side panel was open.** It measured
  the pointer against the container's border box, which includes padding, while the
  panes size themselves with a percentage `flex-basis`, which resolves against the
  content box. The two are the same rectangle only while there is no padding. With
  the AI panel open the ratio was merely scaled wrong; with a left panel open the
  origin shifts too, so grabbing the divider where it was drawn made it leap about
  100px out from under the pointer on the first pixel of movement, and the arrow keys
  inverted: with a left panel open, ArrowRight made the editor narrower, and both
  arrows walked it down to the 20% floor. It measures the content box now.

- **Mermaid diagrams rendered light on a dark theme.** The mapping from an app
  theme to a mermaid one was a switch over theme ids whose default arm was the
  light diagram, so every dark theme added after it was written fell through to a
  white diagram on a black page. It asks the theme registry for the theme's type
  instead, which also means a user's own dark theme gets dark diagrams, something
  a hardcoded list of ids could never have covered.

### Security

- **A user theme's colors are now validated as colors, not scrubbed of unsafe
  characters.** A theme file is untrusted input (people share them), and every
  color in it is interpolated straight into a `<style>` block when a document is
  exported, so a token value is one string concatenation away from the exported
  HTML. The old guard removed dangerous characters and kept the remainder, which
  was safe but let inert non-colors through whole (`expression(...)`, `url(...)`)
  and could turn a typo into a truncated value. A value must now BE a color, a
  hex literal, a named color, or a call to a known color function
  (`rgb()`/`hsl()`/`color-mix()`/`var()` and the like), or it is dropped entirely.
  The live app was never exposed: it applies colors through `style.setProperty`,
  which cannot be made to escape a declaration. This hardens the export path and
  turns the check from a scrub into a lint, with the injection cases pinned by
  tests in `src/themes/themes.test.ts`.

## [0.1.2] - 2026-07-13

### Changed

- **The AI button no longer shimmers.** Its sparkle swept a gradient across
  itself on a loop, forever, while nothing was happening. The icon now takes the
  button's own colour, so it follows the hover and active states the label beside
  it always did.

### Fixed

- **Dropdown options and command palette rows did not respond to a click on
  Windows.** Both lists scrolled the row under the pointer "into view" on hover,
  which moved it out from under the press. A click only fires where pointerdown
  and pointerup land on the same element, so the browser synthesised it on the
  enclosing list instead and the choice was silently dropped. Hovering no longer
  scrolls (only the keyboard cursor does, which is all that ever needed it), and
  a choice commits on pointerup. Scrolling either list with the wheel no longer
  snaps it back, either.

- **The outline could scroll a heading out from under your click.** Jumping to a
  heading scrolls the document smoothly, and the outline follows the document, so
  a second click made during that animation landed on a moving row and was
  dropped. The outline now holds still while you are pressing it.

- **Screen readers announced nothing while you arrowed through the command
  palette.** Focus stays in the search box, so the results need
  `aria-activedescendant` to report which row the cursor is on, and there was
  none: Enter ran a command the user had never been told about. The palette is now
  a proper combobox, its sections are named groups, and an empty result set is
  announced rather than passing in silence.

## [0.1.1] - 2026-07-13

The first release of Dumont. It went out as 0.1.1 rather than 0.1.0 because a
v0.1.0 tag already existed on the fork commit, and the release workflow bumps the
patch whenever the current version is already tagged.

### Added

- **Settings live in a file you can edit.** Preferences are kept in a real
  `settings.json`, not in the webview's internal storage (on macOS, a SQLite blob
  inside the app's WebKit container: not editable, not diffable, not portable):

  - macOS: `~/Library/Application Support/com.toddbartholow.dumont/settings.json`
  - Windows: `%APPDATA%\com.toddbartholow.dumont\settings.json`
  - Linux: `~/.config/com.toddbartholow.dumont/settings.json`

  The file is written the first time you change a setting. A setting you have
  never touched is absent from it rather than written out with its default, which
  is how the app knows it may still follow your OS light/dark preference.

- **Edit settings.json in the app, or in any editor.** The `{ }` button in the
  Settings header opens the raw file, with syntax highlighting, completion for
  every setting key and value, and warnings for unknown keys and out-of-range
  values. The grouped panes and the file are two views of the same thing: a
  toggle flipped in the UI shows up in the JSON, and a key typed in the JSON
  takes effect on save. Comments and trailing commas are allowed, and changing a
  setting from the UI leaves your comments and key order exactly as they were.

  Edits made outside the app apply live, without a restart. New commands in the
  palette: `Preferences: Open Settings`, `Preferences: Open Settings (JSON)`, and
  `Preferences: Show settings.json in the file manager`.

- **VS 2017 Dark theme.** A new theme modeled on Visual Studio 2017's dark
  IDE with its C/C++ editor palette: keyword-blue headings, type-teal
  subheadings, string-salmon code, comment-green quotes, and the classic
  VS-blue accent and selection.
- **Hack Nerd Font Mono.** A sixth body-font option, bundled with the app
  (regular/bold/italic/bold-italic, full Nerd-icon glyph set) so it works
  offline like every other font and needs no system install.

- **Minimap.** An opt-in VS Code-style document overview down the editor's
  right margin, with a draggable viewport indicator and click-to-jump. Toggle
  it in Settings → Editor, or from the command palette.
- **Any font size you like.** The size setting is no longer three fixed steps:
  pick a preset (12–24 px) or type any size from 11 to 32. Headings, line
  height, the editor and every export scale with it. Existing Small / Medium /
  Large choices carry over to 14 / 16 / 18 px.
- **The app version** is now shown in Settings → About.

### Changed

- **The quick settings menu is a menu again.** The gear dropdown had grown to
  a wall of swatches and buttons that broke its own layout as themes and fonts
  were added. Theme, font and size are now three compact dropdowns — arrow
  through themes or fonts to preview them live, Escape to back out. Everything
  else lives in the full Settings window, one click away.

### Fixed

- **The welcome screen's keyboard hints no longer break mid-phrase.** Under a
  monospace body font the line ran past the column it sits in and wrapped
  wherever it ran out of room, stranding "for shortcuts" on a line of its own,
  away from the key it names.
- **The window remembers its size and position.** Every launch reset it to a
  fixed 1000x700 and re-centered it, so a resized window had to be resized again
  every time. Size, position, maximized and fullscreen now persist between
  launches.
- **Double-clicking a `.md` file in Finder now opens it (macOS).** If Dumont
  was already running, the window came to the front but the document never
  loaded — only drag-and-drop and File → Open worked. macOS hands a
  double-clicked document to the running app as an Apple Event rather than as a
  command-line argument, and that path was never handled.
- **The font and size now apply to the editor, not just the preview.** The
  editor's typeface was hard-coded to JetBrains Mono and its size to a fixed
  value, so both Settings controls silently did nothing to the markdown source.
  The editor now follows your choices, and JetBrains Mono joins the font list
  (it was already bundled) for anyone who wants the old look back. Code spans
  and fenced blocks stay monospace whatever the body font is, so indentation
  and tables still line up.
- **The theme grid no longer wraps awkwardly** in the Settings window when the
  theme count isn't a multiple of four.

---

## Paperling history

Everything below was released by the upstream project, before the fork.

## [1.0.49] - 2026-07-12

### Added

- **More markdown syntax.** `==highlight==`, superscript (`x^2^`), subscript
  (`H~2~O`), definition lists (`Term` / `: definition`) and custom heading ids
  (`# Title {#my-id}`) now render in the preview and in every export. Note: a
  single `~tilde~` now means subscript; `~~double~~` is still strikethrough.
- **One-click AI setup.** The AI settings page now has provider presets
  (Google Gemini, OpenAI, Ollama): pick one and the endpoint and model fill
  themselves, so you only paste your API key.
- **"Open files in reader mode" setting.** When on, every file you open starts
  in the comfortable reading view; editing stays one click away. New files
  still open in the editor.
- **Subfolders in the file explorer.** Nested folders now show up and can be
  browsed without leaving Paperling.
- **Windows on ARM.** Releases now include a native arm64 installer.

### Fixed

- **Find could edit your document.** Typing in the find bar moved focus into
  the document a moment later, so your next keystroke overwrote the matched
  text. Focus now stays in the find bar, and Enter / Shift+Enter cycle through
  matches from the keyboard.
- **Selected text was unreadable.** The editor painted every selection in a
  fixed pale lavender regardless of theme. Selections now use each theme's own
  colors in all four themes.
- **Custom AI endpoints.** OpenAI-compatible endpoints failed with "Failed to
  fetch" even though they worked in curl. AI requests now go through the app
  itself instead of the browser layer, so any endpoint curl can reach works,
  including plain-http servers on your local network. Wrong keys, timeouts and
  unreachable servers now show clear messages.
- **Word export.** Exporting to .docx failed with an internal error; it now
  produces a proper Word document.
- **Footnote links.** Clicking a footnote reference now scrolls to the note
  and the return arrow scrolls back, in the app and in exported HTML.
- **Local links in exported HTML.** Links to other .md files used to export as
  dead "#" anchors; they now keep their real target.
- **Small Mermaid diagrams.** Diagrams now scale to the reading column so
  their text is legible, in the app and in exports.
- **Phantom unsaved changes on Windows files.** Opening a file with Windows
  (CRLF) line endings immediately marked it as modified. Files open clean, and
  saving preserves the file's original line-ending style.
- **White flash at startup.** The window now appears only after your theme has
  painted, so dark-theme users no longer get a white flare on launch.
- **A friendlier welcome tour.** The first card asks before starting, skipping
  is impossible to miss, the tour covers just the three least discoverable
  features, and its buttons no longer wrap onto two lines.
- **macOS: PDF export.** Exporting to PDF used to spin forever and produce
  nothing; it now saves directly through the system's native PDF path.
- **Linux: launch crash on GNOME/Wayland** (WebKitGTK DMABUF "Error 71
  Protocol error") is fixed.

### Thanks

This release was shaped by the community, and it shows:

- [Andreu Rodríguez Donaire](https://github.com/anrodon) contributed the
  subfolder support in the file explorer.
- [Eli Pinkerton](https://github.com/wallstop) contributed Windows on ARM
  support.
- [techie-monk0](https://github.com/techie-monk0) added supply chain security
  scanning to every build.
- The detailed reviews and bug reports from Reddit users CodenameFlux,
  Individual-Diet-5051, Fantastic_Back3191 and Cast_Iron_Skillet drove most of
  the fixes above. Thank you for taking the time to write them up.

## [1.0.48] - 2026-07-04

### Fixed

- **Tab "unsaved" indicator.** The mark showing a tab has unsaved edits rendered
  as a hollow ring next to the close button, which looked broken and unclear. It
  is now a small filled dot in the same amber as the status bar's "Unsaved"
  indicator, and it cleanly becomes the close (×) button on hover.

## [1.0.47] - 2026-07-04

### Added

- **Interactive feature guide.** The welcome tour now ends with "Open the
  guide", which opens a real, editable document that shows off live math,
  Mermaid diagrams, tables, task lists, code blocks and frontmatter, so you can
  try every feature hands-on. Open it anytime from the command palette with
  "Open the interactive guide".
- **The tour covers more of the app.** Added steps that point out the file
  explorer and the document outline so new users find them right away.

### Fixed

- **Export button icon.** The Export button used a download arrow that read like
  an import action; it now uses a clearer export icon.

## [1.0.46] - 2026-07-02

## [1.0.45] - 2026-06-28

### Added

- **Tabs remember your place.** Switching back to a tab returns you to the line
  you were on instead of jumping to the top.

## [1.0.44] - 2026-06-28

## [1.0.43] - 2026-06-28

### Added

- **Multiple tabs.** Open several files at once. Opening a file (or following a
  link) opens it in a new tab instead of replacing what you're reading. The tab
  bar is always shown once a file is open and has a **+** button to open more.
  `Ctrl+N` opens a new tab, `Ctrl+W` closes one, middle-click closes too, and
  `Alt+←` / `Alt+→` move to the previous/next tab. Unsaved tabs prompt before
  closing.

### Changed

- The title bar's back/forward arrows are gone — tabs (and `Alt+←` / `Alt+→`)
  cover moving between files now.

## [1.0.42] - 2026-06-28

## [1.0.41] - 2026-06-28

### Added

- **Search across files** (`Ctrl+Shift+F`). Search the text of every markdown
  file in the current folder, grouped by file with line numbers; pick a result
  to jump straight to that line. Also in the command palette.
- **`[[` autocomplete.** Typing `[[` in the editor now suggests the other
  markdown files in the folder, so linking is a couple of keystrokes.
- **Create missing notes.** Clicking a `[[link]]` or relative link to a file
  that doesn't exist yet offers to create it and opens the new note.

## [1.0.40] - 2026-06-28

### Added

- **Link navigation with history.** Clicking a `[[wikilink]]` or a standard
  relative `[text](note.md)` link now opens that file in-app. Back and forward
  buttons (and `Alt+←` / `Alt+→`) move through the files you've visited, and
  opening a file now starts you at the top instead of the previous scroll spot.

## [1.0.39] - 2026-06-28

## [1.0.38] - 2026-06-28

### Added

- **Word (.docx) export.** Export → Word writes a real Office Open XML document
  from the current file, with headings, lists, tables, bold/italic, links, and
  images carried over. Like PDF, it's a clean light document for sharing.

## [1.0.37] - 2026-06-28

## [1.0.36] - 2026-06-28

## [1.0.35] - 2026-06-22

### Added

- The Export and Settings dropdown menus are now fully keyboard-operable: focus
  moves into the menu on open, Arrow/Home/End move between items, and Escape
  closes and returns focus to the button.
- The file explorer refreshes when the window regains focus and gained a manual
  refresh button, so its list no longer goes stale after files change on disk.

### Changed

- **PDF export now saves directly.** On Windows, "Export → PDF" asks where to
  save and writes the file straight away, instead of opening the system print
  dialog. The PDF keeps selectable text and working links.
- The theme now matches your operating system's light/dark setting on first
  launch, and follows it until you pick a theme yourself.
- Notifications stack instead of replacing one another, and error messages stay
  on screen longer than confirmations.
- The Light theme has a softer, warmer tone for a bit more character.

### Removed

- The GitHub theme. (Light covers the same clean, bright look.)

### Fixed

- Find & Replace now shows "Invalid pattern" for an unparseable regex instead of
  a misleading "No results".
- Cancelling the export save dialog no longer shows a false "Exported" message.
- A persistent autosave failure keeps reminding you (throttled) instead of
  going quiet after the first warning.

## [1.0.34] - 2026-06-22

## [1.0.33] - 2026-06-18

## [1.0.32] - 2026-06-18

## [1.0.31] - 2026-06-18

## [1.0.30] - 2026-06-18

### Changed

- The "What's new" update popup now shows a concise summary of just the latest
  release's changes, instead of the full changelog history.

## [1.0.29] - 2026-06-18

### Added

- **Fullscreen mode (F11)** for distraction-free writing on Windows, Linux, and
  macOS. The title bar stays visible so there is always an obvious way out, with
  a one-time hint. Also available from the command palette.
- **Automatic updates.** Paperling checks for new versions on launch and offers
  a one-click update when a newer version is available. Update packages are
  signed and verified before installing.
- **Enable AI toggle** (Settings → AI). Turning AI off hides every AI surface:
  the title-bar button, the side panel, the toolbar sparkle, Alt+J, and the
  command palette entry.
- **Visual table editor.** A floating toolbar appears inside a Markdown table to
  insert or delete rows and columns, set per-column alignment, and re-align the
  layout.
- **Chemistry notation in math.** KaTeX now renders `\ce{...}` and `\pu{...}`
  (mhchem), with a `/chem` slash command to insert a starter snippet.
- **Document statistics** dialog — words, characters, sentences, paragraphs,
  headings, links, images, code blocks, and reading time.
- **Word wrap** and **spell check** toggles in Settings → Editor.
- **Selected word count** in the status bar, plus command-palette actions to
  reveal the current file in its folder and copy its path.

### Changed

- **Relicensed to Apache 2.0** — free for personal and commercial use, with an
  explicit patent grant.
- **Works fully offline.** All fonts and the icon set are now bundled, so the
  editor looks identical online and offline, and HTML export no longer depends
  on Google Fonts.
- **Book-style math typography** — display equations are centered with proper
  spacing and scroll horizontally on narrow screens instead of overflowing.

### Fixed

- List bullets and numbers render in the preview again.
- Ctrl+S / Ctrl+O / Ctrl+N / Ctrl+E now work with CapsLock on.
- Clicking a heading's anchor link copies a section link and confirms with a
  checkmark.
- Alt+J reliably opens the AI panel on Windows, where WebView2 had reserved
  Ctrl+J for its Downloads UI.
- The caret no longer drifts off the text after scrolling large documents.
- Clearer file-operation error messages (for example "File too large") instead
  of generic failures.
- Security hardening across file, image, AI, and wikilink handling: size limits,
  filename and path-traversal sanitizing, an AI request timeout and response
  cap, and a tightened Content Security Policy.

### Removed

- Retired dead auto-save / focus-mode storage helpers left over from 0.6.1.

### Performance

- Faster cold start and a much smaller initial bundle — the welcome screen no
  longer loads the markdown, export, or dialog code until it is needed — plus
  smoother typing and scrolling on large documents.

## [0.6.1] - 2026-04-30

### Fixed

- "This file was deleted or moved" banner appearing on every opened file (false positive in mtime polling) — feature removed
- Outline panel: scrolling broken and last item bleeding into status bar (missing `flex flex-col` + `min-h-0` chain on the panel)
- TOC links inside markdown body (e.g. `[Q1](#q1)`) not navigating to their headings — explicit click handler added with fuzzy heading-text fallback for non-matching slugs
- New File button doing nothing visible — `hasFile` now considers a blank `Untitled.md` buffer as "open"
- Command palette on the welcome screen exposing Save / Save As / view toggles that wouldn't work without a buffer

### Removed

- Auto-save toggle (UI removed from Settings dropdown, Settings modal, command palette, status bar)
- Focus-mode dimming of non-active editor lines — all lines now render at full opacity (typewriter mode kept)
- External-change polling that was watching the open file's mtime

### Changed

- Wikilink resolution and recent-file existence checks use the existing `get_file_info` Rust command instead of the fs plugin's `stat`

## [0.6.0] - 2026-04-29

### Added — Editor

- Tab / Shift+Tab indent (multi-line aware)
- Auto-pair for `()`, `[]`, `{}`, `` ` ``, `""`, `''` — wraps selection or inserts pair, type-past closer, atomic backspace
- Enter continues lists, blockquotes, and task items
- Markdown formatting shortcuts: Ctrl+B / Ctrl+I / Ctrl+K / Ctrl+/
- Find & Replace (Ctrl+F / Ctrl+H) with regex, case-sensitive, match counter
- Slash commands `/` with 13 block transformations
- Smart paste: URL → link, plain URL → autolink, rich HTML → markdown (Turndown), TSV → GFM table
- Tab navigation inside markdown tables (skips separator, creates rows)
- Formatting toolbar above editor (toggleable)
- Focus mode (dim non-active lines)
- Typewriter mode (caret stays vertically centered)
- Active-line highlight in editor and gutter

### Added — Preview

- Code blocks have a hover-revealed Copy button
- Headings get GitHub-style stable slug IDs and clickable anchor links
- Click-to-zoom image lightbox
- Lazy image loading
- Interactive task checkboxes — toggling writes back to source
- KaTeX math rendering (`$inline$`, `$$block$$`) — lazy-loaded
- Mermaid diagrams (` ```mermaid `) — lazy-loaded
- YAML frontmatter parsed and rendered as a collapsible, editable Properties card
- Wikilinks `[[Foo]]` and `[[Foo|alias]]` clickable in preview

### Added — App

- Split view (Ctrl+\\) with draggable, keyboard-resizable divider
- Bidirectional scroll sync between editor and preview in split mode
- Restore last opened file on launch
- View mode and split ratio persist across sessions
- Recent files list on welcome screen with parent folder, time-ago, remove button; missing files struck through
- New File (Ctrl+N) and Save As (Ctrl+Shift+S)
- External-change detection — banner offers Reload/Keep mine when the file is modified outside MarkLite
- Auto-save toggle (1.5s debounce) with status chip in StatusBar
- Command palette (Ctrl+P) with fuzzy ranking — searches commands, files, headings, toggles
- Settings modal (Ctrl+,) with sidebar navigation and search
- Keyboard cheatsheet modal (`?`)
- Outline pane highlights the heading the cursor is in; filter input for large docs
- AI assist scaffold (Ctrl+J) — Rewrite / Shorten / Expand / Continue / Translate via configurable OpenAI-compatible endpoint (Ollama, llama.cpp, OpenAI, etc.)
- Reading time and character count in StatusBar

### Fixed

- Caret no longer drifts vertically between the textarea and syntax-highlight overlay (font metric alignment, empty-line rendering, rAF-driven scroll sync)
- Paper theme `--text-muted` darkened to pass WCAG AA contrast
- Sidebar panels (FileExplorer, TableOfContents) now trap focus
- Toast errors announce as `role="alert"` / `aria-live="assertive"`
- `prefers-reduced-motion` is respected globally

### Changed

- Visible focus rings on all interactive elements (keyboard focus only)
- Design tokens for radius and spacing in `:root`
- StatusBar replaces inert "UTF-8" with icons next to word count and reading time
- TitleBar shows a hint when no file is open
- Welcome screen lists New File alongside Open File and surfaces Ctrl+P / `?` hints

### Removed

- The hidden off-screen markdown renderer used for export — capture happens directly from the visible preview now

## [0.5.1] - 2026-01-XX

### Added

- Error boundary
- Unsaved-changes protection on close
- Loading state during file open

## [0.1.0] - 2025-01-01

### Added

- Initial release of MarkLite
- Clean markdown preview with live rendering
- Code editor with syntax highlighting
- Three themes: Dark, Light, and Paper
- Five font options: Inter, Merriweather, Lora, Source Serif, Fira Sans
- Three font sizes: Small, Medium, Large
- Keyboard shortcuts (Ctrl+O, Ctrl+S, Ctrl+E)
- Cross-platform support (Windows, macOS, Linux)
- Custom titlebar with window controls
- Settings menu for theme and font customization
- Drag and drop support for markdown files
- Auto-save indicator in status bar
