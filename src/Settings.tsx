import { useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Archive, ArchiveRestore, Database, Info } from "lucide-react";
import { transferLibrary, type Book } from "./books";
import type { Palette } from "./Annotations";
import { ShortcutSettings } from "./shortcuts";
import { Storage } from "./Storage";
import { LookupHistory } from "./LookupHistoryPanel";

export default function Settings({
  books,
  palette,
  dark,
  setDark,
  busy,
  restored,
  remove,
  about,
}: {
  books: Book[];
  palette: Palette;
  dark: boolean;
  setDark: (dark: boolean) => void;
  busy: boolean;
  restored: (colors: Palette) => Promise<void>;
  remove: (items: Book[]) => Promise<void>;
  about: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState("");
  const marks = books.reduce((n, b) => n + (b.marks?.length ?? 0), 0);

  async function transfer(restore: boolean) {
    setStatus("");
    setWorking(restore ? "Restoring library…" : "Creating backup…");
    dialog.current?.showModal();
    let committed = false;
    try {
      const result = await transferLibrary(restore, JSON.stringify(palette));
      if (!result) return;
      if (typeof result === "string") {
        committed = true;
        await restored(JSON.parse(result));
        localStorage.categories = result;
        setStatus("Library restored.");
      } else setStatus("Backup saved.");
    } catch (e) {
      if (committed) {
        // Never leave editable, stale book state after a successful replacement.
        window.location.reload();
        return;
      }
      setStatus(
        `${restore ? "Restore" : "Backup"} failed. Your library is unchanged. ${e}`,
      );
    } finally {
      dialog.current?.close();
      setWorking("");
    }
  }

  return (
    <div className="app-settings">
      <header className="settings-heading">
        <h1>Settings</h1>
        <button onClick={about}>
          <Info /> About Quire
        </button>
      </header>
      <section>
        <h2>Library backup</h2>
        <div className="library-count">
          <Database size={17} />
          {books.length} {books.length === 1 ? "book" : "books"} · {marks}{" "}
          {marks === 1 ? "annotation" : "annotations"}
        </div>
        <p>
          Save original EPUBs, book edits, shelves, collections, annotations,
          highlight categories, reading positions and sessions in one .quire
          file. Keep it private. Backups are unencrypted.
        </p>
        {isTauri() ? (
          <>
            <div className="tools">
              <button
                className="primary"
                disabled={busy || !!working}
                onClick={() => transfer(false)}
              >
                <Archive /> Create backup
              </button>
              <button
                disabled={busy || !!working}
                onClick={() => transfer(true)}
              >
                <ArchiveRestore /> Restore backup
              </button>
            </div>
            <p>
              Restoring replaces this library. Device preferences and watched
              folder settings stay as they are.
            </p>
            {status && <strong role="status">{status}</strong>}
          </>
        ) : (
          <p>Backup and restore are available in the desktop app.</p>
        )}
      </section>
      <Storage {...{ books, busy, remove }} />
      <section>
        <h2>Dictionary history</h2>
        <LookupHistory />
      </section>
      <section>
        <h2>Appearance & reading</h2>
        <p>Changes save automatically on this device and apply across books.</p>
        <label>
          App theme
          <select
            value={dark ? "Dark" : "Light"}
            onChange={(e) => setDark(e.target.value === "Dark")}
          >
            <option>Light</option>
            <option>Dark</option>
          </select>
        </label>
        <label>
          Typeface
          <select
            defaultValue={localStorage.font ?? "Literata"}
            onChange={(e) => (localStorage.font = e.target.value)}
          >
            {["Literata", "Source Serif 4", "Inter"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Text size
          <select
            defaultValue={localStorage.size ?? "20"}
            onChange={(e) => (localStorage.size = e.target.value)}
          >
            {Array.from({ length: 10 }, (_, i) => 14 + 2 * i).map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </label>
        <label>
          Page layout
          <select
            defaultValue={localStorage.layout ?? "Single"}
            onChange={(e) => (localStorage.layout = e.target.value)}
          >
            <option value="Single">One page</option>
            <option value="Spread">Two pages</option>
            <option value="Scroll">Continuous scroll</option>
          </select>
        </label>
        <label>
          Record reading sessions
          <input
            type="checkbox"
            defaultChecked={localStorage.readingHistory !== "off"}
            onChange={(e) =>
              (localStorage.readingHistory = e.target.checked ? "on" : "off")
            }
          />
        </label>
      </section>
      <ShortcutSettings palette={palette} />
      <dialog
        className="editor"
        ref={dialog}
        onCancel={(e) => e.preventDefault()}
      >
        <h2 role="status">{working}</h2>
        <p>Keep Quire open until this finishes.</p>
      </dialog>
    </div>
  );
}
