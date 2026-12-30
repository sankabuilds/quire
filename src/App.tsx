import { useEffect, useState, useRef, lazy, Suspense } from "react";
import {
  Clock3,
  ChartColumn,
  BookOpen,
  NotebookPen,
  Heart,
  House,
  Library,
  Moon,
  Plus,
  Settings as SettingsIcon,
  Sun,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  add,
  catalog,
  save,
  shelves,
  removeBooks,
  progressOf,
  type Book,
  type Shelf,
} from "./books";
import LibraryView from "./Library";
import Statistics from "./Statistics";
import Settings from "./Settings";
import { shortcutFor, useShortcuts } from "./shortcuts";
import { Modal } from "./BookDetails";
import { WatchFolder } from "./WatchFolder";
const Reader = lazy(() => import("./Reader"));
const About = lazy(() => import("./About"));
import { Dashboard, defaults, type Palette } from "./Annotations";
import "./App.css";

function Cover({ book }: { book: Book }) {
  if (book.customCover || book.cover)
    return (
      <div className="cover">
        <img src={book.customCover ?? book.cover} alt="" loading="lazy" />
      </div>
    );
  const i = parseInt(book.id.slice(0, 2), 16) % 8;
  const [ink, sky, sun] = ["#164841", `hsl(${i * 41},32%,40%)`, "#f6d69d"];
  return (
    <div className="cover" style={{ background: sky }}>
      <svg viewBox="0 0 160 230" aria-hidden="true">
        <circle cx={i % 2 ? 48 : 108} cy={115 + i * 3} r={25 + i} fill={sun} />
        {Array.from({ length: 5 }, (_, n) => (
          <path
            key={n}
            fill={ink}
            opacity={0.25 + n * 0.18}
            d={`M0 ${112 + n * 19} Q${35 + i * 6} ${85 + n * 33} 90 ${135 + n * 16} T170 ${95 + n * 24} V240H0Z`}
          />
        ))}
        <path
          d="M26 103q5 -3 10 2q4 -7 10 -6 M44 90q4 -2 8 2q3 -5 8 -5"
          stroke={ink}
          fill="none"
          strokeWidth="1.6"
        />
      </svg>
      <strong>{book.title}</strong>
      <small>{book.author}</small>
    </div>
  );
}

export default function App() {
  const { bindings } = useShortcuts();
  const [page, setPage] = useState("Home");
  const [palette, setPalette] = useState<Palette>(
    () => JSON.parse(localStorage.categories ?? "null") ?? defaults,
  );
  const [current, setCurrent] = useState<Book>();
  const [books, setBooks] = useState<Book[]>([]);
  const [collections, setCollections] = useState<Shelf[]>([]);
  const [editing, edit] = useState<Partial<Shelf>>();
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [full, setFull] = useState(false);
  async function toggleFullscreen() {
    try {
      if (isTauri()) {
        const win = getCurrentWindow();
        const next = !(await win.isFullscreen());
        await win.setFullscreen(next);
        setFull(next);
      } else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setMessage("Fullscreen unavailable.");
    }
  }
  useEffect(() => {
    if (!isTauri()) {
      const sync = () => setFull(!!document.fullscreenElement);
      document.addEventListener("fullscreenchange", sync);
      return () => document.removeEventListener("fullscreenchange", sync);
    }
    void getCurrentWindow().isFullscreen().then(setFull);
  }, []);
  useEffect(() => {
    if (current) return;
    function keys(e: KeyboardEvent) {
      if (
        shortcutFor(e, bindings) === "fullscreen" ||
        (isTauri() &&
          e.key === "Escape" &&
          full &&
          !document.querySelector("dialog[open]") &&
          !(e.target instanceof HTMLInputElement))
      ) {
        e.preventDefault();
        if (!e.repeat) void toggleFullscreen();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [current, full, bindings]);
  const [drag, setDrag] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const last = books.reduce<Book | undefined>(
    (a, b) => ((b.opened ?? 0) > (a?.opened ?? 0) ? b : a),
    undefined,
  );
  useEffect(() => {
    let active = true;
    Promise.all([catalog(), shelves()])
      .then(([items, groups]) => {
        if (!active) return;
        setBooks(items);
        setCollections(groups);
      })
      .catch((e) => {
        if (active) setMessage(String(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const splash = document.getElementById("splash");
    if (busy || !splash) return;
    let active = true;
    const frame = requestAnimationFrame(async () => {
      await document.fonts.ready;
      if (!active) return;
      document.getElementById("root")!.inert = false;
      splash.style.pointerEvents = "none";
      if (matchMedia("(prefers-reduced-motion: no-preference)").matches)
        await splash.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished;
      splash.remove();
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [busy]);
  async function importFiles(files: File[]) {
    if (busy || !files.length) return;
    setBusy(true);
    const errors: string[] = [];
    let count = 0;
    try {
      for (const file of files) {
        setMessage(`Importing ${file.name}…`);
        try {
          if (await add(file)) count++;
          else errors.push(`${file.name} is already in your library.`);
        } catch (e) {
          errors.push(`${file.name}: ${String(e)}`);
        }
      }
      const items = await catalog();
      setBooks(items);
      navigate("Library");
      setMessage([count ? `Imported ${count}.` : "", ...errors].join(" "));
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  const [dark, setDark] = useState(localStorage.theme === "dark");
  const home = page === "Home";
  function editShelf(s: Partial<Shelf>) {
    edit(s);
    setConfirm(false);
  }
  async function saveShelf(remove = false) {
    if (!editing) return;
    const { id = crypto.randomUUID(), name = "", filter } = editing;
    const next = collections.filter((s) => s.id !== id);
    if (!remove) next.push({ id, name: name.trim(), filter });
    try {
      setCollections(await shelves(next));
      edit(undefined);
      navigate(remove ? "Library" : id);
    } catch (e) {
      edit(undefined);
      setMessage(String(e));
    }
  }
  function navigate(name: string) {
    setPage(name);
    setMessage("");
  }
  function open(book: Book) {
    if (busy) return;
    const next = {
      ...book,
      opened: Date.now(),
      status: book.status === "Want to read" ? "Reading" : book.status,
    };
    update(next);
    setCurrent(next);
  }
  function update(next: Book) {
    change([next]);
  }
  function change(next: Book[]) {
    const updates = new Map(next.map((b) => [b.id, b]));
    setBooks((items) => items.map((b) => updates.get(b.id) ?? b));
    save(next).catch((e) => setMessage(`Could not save: ${e}`));
  }
  async function remove(items: Book[]) {
    const ids = new Set(items.map((b) => b.id));
    setBusy(true);
    try {
      await removeBooks([...ids]);
      setBooks((old) => old.filter((b) => !ids.has(b.id)));
      setMessage(`Removed ${ids.size} from library.`);
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.theme = document.documentElement.dataset.theme;
  }, [dark]);
  if (current)
    return (
      <Suspense fallback={<p role="status">Opening book…</p>}>
        <Reader
          full={full}
          toggleFullscreen={toggleFullscreen}
          palette={palette}
          customize={(next) => {
            setPalette(next);
            localStorage.categories = JSON.stringify(next);
          }}
          book={current}
          update={update}
          close={() => setCurrent(undefined)}
        />
      </Suspense>
    );
  return (
    <div
      className="shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!document.querySelector("dialog[open]"))
          void importFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {drag && <div className="drop">Drop EPUBs to add to Quire</div>}
      <input
        ref={picker}
        type="file"
        hidden
        accept=".epub"
        multiple
        onChange={(e) => {
          void importFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <aside>
        <div className="brand">
          <img src="/quire.svg" alt="" />
          Quire
        </div>
        {[
          "Home",
          "Library",
          "Recent",
          "Favorites",
          "Annotations",
          "Statistics",
        ].map((name, i) => {
          const Icon = [
            House,
            Library,
            Clock3,
            Heart,
            NotebookPen,
            ChartColumn,
          ][i];
          return (
            <button
              key={name}
              aria-current={name === page ? "page" : undefined}
              onClick={() => navigate(name)}
            >
              <Icon />
              {name}
            </button>
          );
        })}
        <details className="shelves" open>
          <summary>Shelves & collections</summary>
          {collections.map((s) => (
            <button
              key={s.id}
              aria-current={s.id === page ? "page" : undefined}
              onClick={() => navigate(s.id)}
            >
              {s.filter ? "✦ " : ""}
              {s.name}
            </button>
          ))}
          <button disabled={busy} onClick={() => editShelf({})}>
            <Plus />
            New shelf
          </button>
        </details>
        <button
          className="primary"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          <Plus />
          Add books
        </button>
        {isTauri() && (
          <WatchFolder
            notify={setMessage}
            onAdd={(fresh) =>
              setBooks((old) => {
                const known = new Set(old.map((b) => b.id));
                return [...fresh.filter((b) => !known.has(b.id)), ...old];
              })
            }
          />
        )}
        <button
          className="theme"
          aria-current={
            page === "Settings" || page === "About" ? "page" : undefined
          }
          onClick={() => navigate("Settings")}
        >
          <SettingsIcon /> Settings
        </button>
        <button onClick={() => setDark(!dark)}>
          {dark ? <Sun /> : <Moon />}
          {dark ? "Light" : "Dark"} mode
        </button>
      </aside>
      <main key={page}>
        {message && <p role="status">{message}</p>}
        {page === "About" ? (
          <Suspense fallback={<p role="status">Loading notices…</p>}>
            <About back={() => navigate("Settings")} />
          </Suspense>
        ) : page === "Settings" ? (
          <Settings
            {...{ books, palette, busy, dark, setDark, remove }}
            about={() => navigate("About")}
            restored={async (colors) => {
              setPalette(colors);
              const [items, groups] = await Promise.all([catalog(), shelves()]);
              setBooks(items);
              setCollections(groups);
            }}
          />
        ) : page === "Statistics" ? (
          <Statistics books={books} open={open} change={change} />
        ) : page === "Annotations" ? (
          <Dashboard
            books={books}
            palette={palette}
            update={update}
            importBooks={async (changes) => {
              await save(changes);
              const updated = new Map(changes.map((b) => [b.id, b]));
              setBooks((items) => items.map((b) => updated.get(b.id) ?? b));
            }}
            open={open}
          />
        ) : (
          <>
            {home && (
              <header>
                <h1>Home</h1>
              </header>
            )}
            {home && !books.length && (
              <section className="hero empty">
                <img src="/quire.svg" width="86" alt="" />
                <div>
                  <small>Your private library</small>
                  <h2>Bring your books to Quire</h2>
                  Drop DRM-free EPUBs here or choose files from your computer.
                  Quire keeps a local copy.
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                  >
                    <BookOpen />
                    Choose EPUBs
                  </button>
                </div>
              </section>
            )}
            {home && last && (
              <section className="hero">
                <Cover book={last} />
                <div>
                  <small>Continue reading</small>
                  <h2>{last.title}</h2>
                  {last.author}
                  <button className="primary" onClick={() => open(last)}>
                    <BookOpen />
                    Continue · {progressOf(last)}%
                  </button>
                </div>
              </section>
            )}
            {(!home || !!books.length) && (
              <LibraryView
                {...{
                  page,
                  books,
                  busy,
                  open,
                  navigate,
                  change,
                  remove,
                  editShelf,
                  Cover,
                }}
                shelves={collections}
                notify={setMessage}
              />
            )}
          </>
        )}
      </main>
      {editing && (
        <Modal
          title={`${editing.id ? "Manage" : "New"} ${editing.filter ? "smart collection" : "shelf"}`}
          close={() => edit(undefined)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveShelf();
            }}
          >
            <label>
              Name
              <input
                autoFocus
                maxLength={60}
                value={editing.name ?? ""}
                onChange={(e) => edit({ ...editing, name: e.target.value })}
              />
            </label>
            {editing.filter && (
              <p>
                Saving uses the current search and filters. Matching books
                appear automatically.
              </p>
            )}
            {confirm && (
              <p>
                Remove this group? All books and annotations will remain in your
                library.
              </p>
            )}
            <div className="tools">
              {editing.id && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => (confirm ? saveShelf(true) : setConfirm(true))}
                >
                  {confirm ? "Confirm deletion" : "Delete"}
                </button>
              )}
              <button type="button" onClick={() => edit(undefined)}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  !editing.name?.trim() ||
                  collections.some(
                    (s) =>
                      s.id !== editing.id &&
                      s.name.toLowerCase() ===
                        editing.name?.trim().toLowerCase(),
                  )
                }
              >
                Save
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
