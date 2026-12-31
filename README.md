<h1 align="center">
  <img src="public/quire.svg" width="96" height="96" alt="">
  <br>
  Quire
</h1>

Read EPUBs offline on Windows. Organize books on shelves, highlight passages, and search notes across your library. Quire keeps your books and reading history on your device. No account or subscription required.

[Download v0.6.6 beta for Windows x64](https://github.com/sankabuilds/quire/releases/download/v0.6.6/Quire_0.6.6_x64_en-US.msi) · [Release notes and SHA-256](https://github.com/sankabuilds/quire/releases/tag/v0.6.6) · [Report a bug or suggest a feature](https://github.com/sankabuilds/quire/issues/new/choose)

![Quire’s online dictionary showing the pronunciation and definition of “starlight” beside the selected word](docs/reading-beta.png)

## Install the public beta

1. Close Quire if it’s running. Download the MSI above. **The installer is unsigned.** Windows may show an unknown publisher warning. To check the download, run `Get-FileHash .\Quire_0.6.6_x64_en-US.msi` in PowerShell in your download folder and compare it with the release checksum. Stop if they differ.
2. Run the MSI. Quire uses Microsoft Edge WebView2. If the runtime is missing, installation may require an internet connection.
3. Choose **Add books** or drop a DRM-free, reflowable EPUB 2 or 3 onto Home or Library. Select text to add a highlight or note. Open **Annotations** to search or export your work.

**Keep your original EPUBs.** Quire stores copies in `%LOCALAPPDATA%\app.quire.reader\library.sqlite3`. Use **Settings → Create backup** before upgrading or restoring. Backups are unencrypted, and restoring replaces the entire library.

### Known limitations

- Fixed-layout and DRM-protected books are unsupported. Scripts and remote book resources are blocked. Complex publisher styling may change.
- Read-aloud needs a compatible local Windows voice. The offline English dictionary has limited modern vocabulary.
- This is a beta. Please report problems using a short example and remove personal information from screenshots. Never attach a private book, backup or database.

<details>
<summary>Preview reading preferences and settings</summary>

![Quire browser preview showing typography and layout settings](docs/settings-beta.png)

The browser preview shows the reading controls. Library backup and restore are available in the desktop app.
</details>

## Run from source

Use Node.js 24, npm, stable Rust and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your desktop. On Windows these include MSVC build tools and WebView2.

```sh
npm ci
npm run tauri dev
```

For a browser preview only, run `npm run dev` and visit http://localhost:1420. Use one development server at a time. Browser and desktop previews have separate local storage.

## Settings and backups

Open **Settings** in the sidebar to change the app theme, typeface, text size, layout and session recording. These preferences are shared with the reader and Statistics.

**Settings → About Quire** shows the version, GPL text and dictionary credits. Search offline notices by package, font, version or license, or filter by Interface, Fonts or Desktop.

On desktop, choose **Settings → Create backup** and save the `.quire` file somewhere safe. It contains the original EPUBs, metadata edits, custom covers, shelves, smart collections, annotations and categories, reading positions and sessions. The file is unencrypted. Keep a copy on another drive and only restore backups you trust.

**Restore backup** asks for confirmation and replaces the entire library, including books added since the backup. Create a fresh backup first. Close other Quire windows and allow enough disk space for the replacement and SQLite rollback journal. Quire checks the backup version, record sizes, book hashes and file checksum before committing. Device preferences, online permissions, watched folder and its scan history stay on this device.

### Storage

**Settings → Storage** shows the desktop database size, including original EPUBs, reading data, covers, database overhead and reusable space. Expand **EPUBs by size** to review the largest files first. Removing a book requires confirmation and deletes its reading data. Source files stay on disk.

SQLite can reuse space after books are removed. **Compact library** returns unused space to the drive without deleting books. Keep Quire open while it runs. Allow up to twice the database size in temporary space. The button is disabled when there are no free database pages or Windows reports insufficient space. Backup files and browser data are outside the database. The browser preview reports only EPUB sizes.

### Reading

Use the contents button, arrows or Page Up/Down to navigate. The three layout buttons switch between one page, two pages on wide windows, and continuous scrolling. Select **Aa** to preview fonts and adjust text size. Open **Reading preferences** to adjust paper color, paragraph width, margins, line spacing and the six category names and colors. Paper color applies only to the book pages. Panels and controls follow the app theme. Category settings apply across books.

Open **Contents** to jump to a chapter. Quire highlights the current entry and scrolls it into view. Parts and subsections follow the book’s own table of contents. Press Escape to close the panel.

**Auto-hide toolbar** is off by default. Enable it in Reading preferences to reclaim reading space. Move the pointer to the top edge or use the footer button to reveal the toolbar. Open panels keep the toolbar visible.

**Paragraph width** sets the maximum column width before margins. Narrow windows can reduce the visible width. One-page and scrolling modes share a setting (default 800 px). Two-page mode remembers its own width per page (default 620 px). **Reset width** restores the current layout's default.

Choose **Reading preferences → Reset all reading preferences → Restore defaults** to reset typography, layout, both widths, spacing, paper and highlight settings, including category names and colors. Books, reading positions and annotations are kept.

## Advanced reading tools

Quire opens maximized on Windows, with the title bar and window controls visible. Use **F11** by default or the fullscreen button in the reading toolbar to toggle fullscreen. **Esc** exits fullscreen after dismissing open reader controls.

### Keyboard shortcuts

In **Settings → Keyboard shortcuts**, choose an action, press a new key combination and select **Save shortcut**. Conflicts show the action already using that combination. **Clear shortcut** frees a key, and **Reset all shortcuts** restores just the keyboard defaults. Each alternate binding can be changed independently. Shortcuts stay on this device and are inactive in text fields and dialogs. Escape remains available for dismissal. Windows may intercept some combinations.

- Select a word or phrase and click the **Search web** globe beside Copy. On first use, choose Bing, Brave Search, DuckDuckGo, Google or a custom HTTPS search URL such as `https://example.org/search?q={query}`. No engine is preselected. **Save and search** opens the selection (up to 500 characters) in your default browser and remembers the engine across books. Change it under **Reading preferences → Search engine**. Web search works independently of the online dictionary setting.

- Double-click an English word to see its definition next to the selection. The annotation toolbar stays available. Press Escape or click outside to dismiss. You can also select a word and choose **Define**, or open **Dictionary** in the footer and type a word.
- In **Settings → Dictionary history** or the reader’s **Dictionary**, enable **Save dictionary lookups on this device**. Recording is off by default. Successful lookups save only the word, book title and time. For typed words, press Enter or choose **Look up**; typing previews are ignored.
- Choose **View lookup history** to review words across all books, export as CSV or JSON, or clear the list. Each word appears once, regardless of capitalization. Looking it up again updates the book title and time and moves it to the top. Opening history merges existing duplicates, keeping the newest entry. Exports use UTC timestamps. Turning recording off keeps past entries. History stays on this device, separate from library backups, and survives removing a book or restoring a library.
- Enable **Send words to FreeDictionaryAPI.com** once for online definitions, pronunciation and examples where available. This preference applies across books until unchecked. Quire sends the lookup word and, when applicable, its dictionary headword to the service, which also sees your IP address. For manual online searches, press Enter or **Look up**. No book metadata or surrounding sentences are sent.
- Online data: [FreeDictionaryAPI.com](https://freedictionaryapi.com) via [Wiktionary](https://en.wiktionary.org/) ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). The free service limits requests to 1,000 per hour per IP; resolving an inflection may use two requests. Offline or if the service fails, Quire uses the [bundled historical Webster’s dictionary](docs/dictionary.md). Its spelling rules are approximate and modern vocabulary is limited.
- Choose **Read selection aloud** after selecting text, or use **Read chapter aloud** in the footer to start from the beginning of the current EPUB section. Pick a local voice and speed, then press **Play**. Pause, resume or stop in the panel. Closing it, changing sections or leaving the book stops speech. The last voice and speed are saved on this device.
- Voice availability depends on Windows and WebView2. Only voices identified as local by the speech engine are offered. If none appear, check the installed speech languages. Turn off **Highlight on selection** to show the selection menu.

## Reading statistics

Open **Statistics** to see your last seven days, current streak, time by book and recent sessions. A streak counts consecutive days with recorded time ending today or yesterday. Set a daily goal (default 20 minutes) or choose **Off**. Remaining time is a rough estimate based on recorded progress. Jumping ahead or rereading can skew it.

Session recording starts enabled. Timing begins once a book opens, pauses when Quire loses focus and stops counting after two minutes without input. Sessions split at local midnight. Quire saves every 15 seconds while reading and when you return to the library. A sudden exit may lose the latest interval.

Uncheck **Record reading sessions** to stop timing future sessions. **Clear session history** deletes recorded times across the library. Both controls leave Recent, saved positions and annotations intact. Removing a book also removes its sessions from all totals. Session data stays in the existing local book state; no database migration is required.

## Library management

The first launch upgrades the SQLite library in a transaction. Close older builds before upgrading. Older builds do not read the new state table.

- **Book details:** Right-click a book or use its three-dot menu. Edit metadata, choose a cover, set reading status, rate the book and write a review. Separate tags and genres with commas. Edits stay in Quire. **Export EPUB** saves the original imported bytes.
- **Shelves:** Create a shelf in the sidebar. Use **Library → Select → Shelf action** to organize multiple books or use the checkboxes in Book details. Deleting a shelf keeps its books.
- **Smart collections:** Combine a search with **Library → Filters → Save smart collection**. Results update as books change. Open the collection, adjust filters and use **Manage collection** to save new rules.
- **Browsing:** Sort by author or series for grouped results. Use **Recent** for reading history. **Select all** includes all matching books, including those beyond the first 100 displayed.
- **Removal:** Confirming **Remove from library** permanently deletes Quire's copy, personal edits, progress and annotations. The source file stays on disk. Back up your library before bulk removal.
- **Watch folder** (desktop only): Quire checks one selected folder every 30 seconds while browsing, and when returning from the reader. It ignores subfolders and skips unchanged files, even after library removal. A changed EPUB with new contents is imported as a separate book. Stopping monitoring or switching folders clears the file history but keeps imported books.

## Annotations

Select text to highlight, underline, strike through, copy or attach a Markdown note. Click a marked passage to edit or delete it. Enable **Highlight on selection** to apply the current color automatically as you finish selecting with the pointer. There is no highlight quota.

| Shortcut | Action |
| --- | --- |
| Alt+1 through Alt+6 | Highlight the selection with a category |
| Ctrl+B | Bookmark the current reading location |
| Ctrl+Z / Ctrl+Y | Undo / redo in the reader |

The **Annotations** screen searches passages and notes across books. Filter by book, category, type or creation date, jump to a passage or export the filtered results as Markdown or JSON. Earlier highlights appear as undated entries in the first category. Undo history is session-local; after reopening a book the undo button can still remove the latest saved mark. Dashboard edits are saved directly.

To transfer annotations, export **JSON** on the first device. Add the same original EPUBs on the second device, then choose **Annotations → Import JSON** and review the preview. Quire matches books by file contents, so renaming a file is fine. Existing annotations win if the same passage has a different note or style. A bookmark and a text mark can coexist at one location. Categories match by name and color, falling back to the same palette slot. Import skips invalid rows and missing books. For files over 32 MiB, export smaller groups using filters. **Markdown** is for reading or editing outside Quire.

Fixed layouts, protected books, interactive scripts and remote resources are unsupported. For resource safety, archives are limited to 100 MiB, 15,000 files, 32 MiB per expanded entry and 400 MiB expanded overall. Publisher styling may change during sanitization. Annotation exports do not include the books.

## Project

- [Requirements, architecture, design and milestones](docs/plan.md)
- [Development and review checklist](CONTRIBUTING.md)

Quire is licensed under [GNU GPL version 3 only](LICENSE) (`GPL-3.0-only`). Third-party components retain their respective licenses. After updating dependencies, run `npm run licenses` to regenerate `src/notices.json` from the installed npm packages and the locked Windows x64 Cargo dependency tree. Review bundled code and shared notice sources in `scripts/licenses.mjs` before distributing a build. Run `npm run licenses -- --check` to check the snapshot.
