# Quire agent guide

Quire is a Windows-first, GPL-3.0-only desktop reader for people who read and annotate extensively. Keep reading offline, account-free and free of usage quotas, paywalls and telemetry. Support DRM-free, reflowable EPUB 2 and 3. See [README](README.md) for user workflows and limits, [engineering plan](docs/plan.md) for direction, and [contribution guide](CONTRIBUTING.md) for review expectations.

## Maintaining this file

1. Read `AGENTS.md` at the beginning of every session.
2. Update it when architecture, conventions or other significant project decisions change.
3. Remove superseded guidance so instructions stay consistent.
4. Omit temporary tasks, conversation history and trivial implementation details.
5. Avoid duplicating what is easy to discover in source. Prefer rationale, invariants and pointers.
6. Never include credentials, secrets or sensitive information.
7. Keep this guide concise, structured, accurate and token-efficient.
8. Preserve user-defined instructions unless explicitly directed to change them.
9. Before finishing each task, decide whether new knowledge belongs here and update it if needed.

## Architecture and boundaries

- **UI:** React 19, strict TypeScript and Vite run in Tauri 2 (WebView2 on Windows). `src/App.tsx` owns navigation and shared book state. `Library.tsx` and `BookDetails.tsx` manage browsing and edits. `WatchFolder.tsx` checks a single opted-in folder while browsing. Rust validates direct children in `src-tauri/src/folders.rs`. Keep Tauri's native drag handler disabled so WebView file drops reach React.
- **Book safety:** Treat EPUBs as untrusted. `src/epub.ts` bounds ZIP expansion with zip.js, reads metadata with foliate-js and sanitizes chapters with DOMPurify. Preserve both chapter and app content security policies, script isolation and remote-load blocking. `vite.config.ts` excludes Foliate from dependency optimization so the sandbox transform runs in development too. Review the actual iframe sandbox when upgrading Foliate. Keep Tauri capabilities narrow and use native dialogs for filesystem access.
- **Reading:** `Reader.tsx` owns Foliate lifecycle and reflow. `useAnnotations.tsx` handles selections and overlays inside chapter documents; `Annotations.tsx` handles editing, sanitized Markdown previews, search and export. Anchor positions and marks with EPUB CFIs so resizing and typography changes preserve them. Keep old mark shapes readable. Auto-hide must leave page geometry stable.
- **Storage:** `src/books.ts` abstracts Tauri IPC and the separate IndexedDB browser preview (`idb-keyval`). Desktop commands in `src-tauri/src/lib.rs` use bundled SQLite via `rusqlite` and `rfd` dialogs. SHA-256 of original bytes identifies exact duplicates. Keep original EPUBs immutable for export and store edits separately to avoid rewriting blobs. Never delete source files. Preserve queued writes, transactional bulk operations and `PRAGMA user_version` migrations. Test upgrades with disposable data. Preferences live in local storage; resetting them must preserve reading data.

- **Statistics:** `readingTime.ts` tracks focused reading in the reader and chapter documents. Store sessions in optional per-book reading state through the same queued updates as progress. Keep session recording independent of Recent and preserve the opt-out when resetting typography.
- **Desktop backups:** `src-tauri/src/backup.rs` streams versioned `.quire` records. Keep validation compatible with saved book, shelf and palette shapes. Verify integrity before committing replacement in one SQLite transaction. Exclude device permissions and folder paths. Coordinate transfers with queued saves and watched-folder scans using the `quire-library` Web Lock.
- **Storage management:** Measure EPUBs with SQLite `length(epub)` and reusable space with the freelist. Keep compaction separate from removal. Run `VACUUM` outside a transaction under the library mutex and the same Web Lock as backups; allow twice the database size in temporary space.
- **Reading tools:** `Definition.tsx` serves both inline and manual dictionary lookups. Keep online lookup opt-in, limited to one word and one headword reference on the allowed FreeDictionaryAPI path. Preserve the local fallback and chapter network isolation. In `ReadingTools.tsx` only use speech voices reporting `localService`; never fall back to unspecified or remote voices. Cancel playback on section changes and teardown.

## Working conventions

Scope paper and ink overrides to the book pages. Reader controls, panels and category inputs follow the app theme.

Dictionary history is opt-in and device-local in a separate IndexedDB store, excluded from library backups. Key by lowercase word across all books and keep only the most recent book title and timestamp. Merge legacy UUID entries atomically on read. Skip typed previews and keep CSV cells safe for spreadsheets.

Desktop fullscreen belongs to `App.tsx` across reader and library navigation. Keep the initial HTML splash background aligned with the Tauri window color and release the inert root after startup, including on library load errors.

Keep bindings and conflict checks in `src/shortcuts.tsx`. Route reader actions through the same shortcut resolver in the main window and chapter documents. Preserve native input editing, dialog navigation and Escape dismissal.

Keep styles in `index.html` external. An inline style block triggers a Tauri style nonce in packaged builds, which blocks Foliate's injected pagination and typography styles. Verify actual chapter fonts and widths in a disposable desktop build after startup changes.

Keep web search user-initiated with no preselected engine. `WebSearch.tsx` and the desktop `search_web` command validate HTTPS templates with a single `{query}` parameter value. Encode the selection separately and never accept search templates from book content.

Follow existing functional components, typed hooks and colocated types. Clean up document listeners and Foliate resources on navigation. Match surrounding formatting and run rustfmt. Reuse `src/App.css` theme tokens, Lucide icons and locally bundled Fontsource fonts. Check keyboard focus, both themes, reduced motion and the 800 × 560 minimum window. Document permission and migration changes. Keep private books and reading data out of fixtures, logs and screenshots.

## Commands from the repository root

Use Node.js 24, npm, stable Rust and [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) including MSVC and WebView2 on Windows.

```sh
npm ci
npm run tauri dev
```

For browser tests run `npm run dev` instead, then `npm run test:reader` in another terminal. Both dev modes require port 1420; run only one server. Playwright Core uses installed Microsoft Edge and synthetic EPUBs. The blocked remote fixture image is expected. **Tests delete records:** leave `QUIRE_TEST_CDP` unset unless targeting a disposable native build identified as `app.quire.library-test`. Never use the normal desktop profile for tests.

```sh
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

These mirror Windows CI. Run the reader suite separately for UI, rendering and persistence changes. Verify native dialogs and folder monitoring on desktop.

## Packaging and distribution

`npm run build` produces frontend assets only. Use `npm run tauri build -- --debug --no-bundle` for a debug app or `npm run tauri build -- -- --locked` for optimized Windows builds. The latter produces `src-tauri/target/release/quire.exe` and installers under `bundle/nsis` and `bundle/msi` there. Initial packaging may download WiX and NSIS. Check disk space before building.

Keep versions aligned in npm, Cargo, their lockfiles and `tauri.conf.json`. Pushing a `vX.Y.Z` tag runs Windows MSI in GitHub Actions. It builds the tagged source and stages a draft prerelease with an unsigned x64 MSI and SHA-256 in the notes. Manual dispatch accepts an existing tag and leaves existing releases unchanged. Verify the artifact and review the release notes before publication. Do not publish without authorization.

Download each release MSI only once for local verification. Reuse the verified file, check public availability with an anonymous HEAD request, and give the user the local installer path.

About Quire loads offline notices from `src/notices.json`. Regenerate with `npm run licenses` after dependency changes. Review the explicit vendored and shared licenses in `scripts/licenses.mjs`, especially when targeting platforms beyond Windows x64. CI checks the snapshot.
