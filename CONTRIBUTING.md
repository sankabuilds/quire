# Contributing to Quire

Follow the README setup. Keep changes focused and include reproduction steps for bugs. Use synthetic or freely distributable books for tests. Keep private reading data out of logs and issue reports.

Before review, run:

```sh
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Run `npm run test:reader` with the Vite server running and Microsoft Edge installed. This creates synthetic EPUB 2 and 3 fixtures inside a temporary browser context. The remote image in each fixture should be blocked by the chapter security policy.

For interface changes check both themes, keyboard focus, grid and list views, and highlight restoration after reloading. Include screenshots when the layout changes. Document new Tauri permissions and storage migrations. Submit contributions under GPL-3.0-only.
