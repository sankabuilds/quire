# Product and engineering plan

## What readers should be able to count on

Read local DRM-free EPUB 2 and 3 books offline without an account. Keep every highlight, note and bookmark without subscriptions or usage quotas. Take annotations and reading history to another computer. Avoid telemetry and external requests by default.

## Current implementation

The WebView file picker and drop events supply selected EPUB bytes. `src/epub.ts` bounds ZIP expansion, extracts metadata with foliate-js, sanitizes chapter markup and produces thumbnails. Vite strips script permission from the paginator sandbox. `Reader.tsx` stores EPUB CFIs for positions and highlights, plus quoted text for future recovery.

`src/books.ts` identifies exact duplicates by SHA-256. SQLite schema version 1 migrates reading state into a separate table keyed by book ID. Edits and progress changes no longer rewrite EPUB blobs. Shelf definitions and the watched directory live in settings. Native dialogs select export destinations and the watched folder. The folder reader accepts only direct EPUB filenames with matching modification stamps. Browser previews use separate IndexedDB storage. Typography, category colors and layout preferences use local storage.

## Design system

`src/App.css` defines light and dark tokens. Use paper for reading, panel for navigation, surface for inputs and accent for actions and active states. Pair Newsreader headings with Inter controls and Literata prose. Offer Source Serif 4 and Inter as reading alternatives. Reserve JetBrains Mono for code. Fonts ship locally.

Keep the reading column near 690 px at default size. Use visible keyboard focus and respect reduced motion. Check the minimum 800 × 560 window, default 1240 × 820, and increased text size. Do not convey annotation categories through color alone.

## Milestones and acceptance criteria

1. **Rendering coverage.** Expand fixture coverage to footnotes, multilingual texts, large books and complex publisher styles.
2. **Local library.** v0.3 adds shelves, smart collections, metadata editing, bulk changes, removal, EPUB export and folder monitoring. Next: full-text indexing, on-demand cover loading and performance tests with large libraries.
3. **Annotations.** v0.2 adds colors, notes, bookmarks, global search and Markdown/JSON export. Next: tags, context recovery and unresolved anchor review. Expand tests for repeated phrases, cross-paragraph selections, resizing and font changes.
4. **Reading tools.** v0.4 adds optional session recording, idle detection, time estimates, streaks and daily goals. v0.5 adds offline English definitions and local speech for selections and sections. Verify voice support on target Windows installations.
5. **Release.** Verify backup and restore on a clean profile, keyboard and screen reader access, offline operation, font notices, license compatibility and signed desktop packaging.

## Content boundary for EPUB import

Treat book contents as untrusted. Limit archive expansion, reject unsafe paths, disable book scripts and remote loads, and isolate book documents from Tauri IPC. Keep file permissions scoped to user-selected material. Verify isolation with local test fixtures before enabling imports.
