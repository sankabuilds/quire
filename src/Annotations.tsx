import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  ArrowUpRight,
  Download,
  Pencil,
  Search,
  Upload,
  X,
} from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { keyOf, type Book, type Kind, type Mark } from "./books";
import { planImport } from "./annotationImport";
import { highlights, hint, useShortcuts } from "./shortcuts";

export const kinds: Record<Kind, string> = {
  highlight: "Highlight",
  underline: "Underline",
  strikethrough: "Strikethrough",
  bookmark: "Bookmark",
};
export const defaults = [
  { name: "Important", hex: "#efb735" },
  { name: "Insight", hex: "#54bb80" },
  { name: "Reference", hex: "#57a9ed" },
  { name: "Favorite", hex: "#eb85a4" },
  { name: "Revisit", hex: "#aa89e6" },
  { name: "Question", hex: "#ec8051" },
];
export type Palette = typeof defaults;

function Markdown({ text }: { text: string }) {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false }), {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "em",
      "del",
      "blockquote",
      "code",
      "pre",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "hr",
    ],
    ALLOWED_ATTR: [],
  });
  return (
    <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
  );
}

export function Swatches({
  palette,
  active,
  choose,
}: {
  palette: Palette;
  active?: number;
  choose: (i: number) => void;
}) {
  const { bindings } = useShortcuts();
  return (
    <div className="swatches">
      {palette.map(({ name, hex }, i) => (
        <button
          key={i}
          title={hint(name, bindings[highlights[i]])}
          aria-label={name}
          aria-pressed={active === i}
          style={{ background: hex }}
          onClick={() => choose(i)}
        />
      ))}
    </div>
  );
}

export function Editor({
  mark,
  palette,
  save,
  remove,
  close,
}: {
  mark: Mark;
  palette: Palette;
  save: (m: Mark) => void;
  remove?: () => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(mark);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="editor"
      onCancel={close}
      aria-label="Edit annotation"
    >
      <header>
        <h2>{draft.kind === "bookmark" ? "Bookmark" : "Passage note"}</h2>
        <button title="Close" onClick={close}>
          <X />
        </button>
      </header>
      <blockquote>{draft.quote}</blockquote>
      <div className="tools">
        {draft.kind !== "bookmark" && (
          <select
            aria-label="Mark style"
            value={draft.kind ?? "highlight"}
            onChange={(e) =>
              setDraft({ ...draft, kind: e.target.value as Kind })
            }
          >
            {Object.entries(kinds)
              .slice(0, 3)
              .map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
          </select>
        )}
        <Swatches
          palette={palette}
          active={draft.color ?? 0}
          choose={(color) => setDraft({ ...draft, color })}
        />
      </div>
      <div className="tools">
        <button aria-pressed={!preview} onClick={() => setPreview(false)}>
          Markdown
        </button>
        <button aria-pressed={preview} onClick={() => setPreview(true)}>
          Preview
        </button>
      </div>
      {preview ? (
        <Markdown text={draft.note || "No note yet."} />
      ) : (
        <textarea
          autoFocus
          aria-label="Note"
          placeholder="Add your thoughts…"
          value={draft.note ?? ""}
          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        />
      )}
      <div className="tools">
        {remove && (
          <button
            className="danger"
            onClick={() => (confirm ? remove() : setConfirm(true))}
          >
            {confirm ? "Confirm deletion" : "Delete"}
          </button>
        )}
        <button style={{ marginLeft: "auto" }} onClick={close}>
          Cancel
        </button>
        <button className="primary" onClick={() => save(draft)}>
          Save
        </button>
      </div>
    </dialog>
  );
}

function dateOf(mark: Mark) {
  if (!mark.created) return "";
  const date = new Date(mark.created);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

async function download(format: "md" | "json", content: string) {
  if (isTauri())
    return invoke<boolean>("export_annotations", { format, content });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  link.download = `Quire annotations.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return true;
}

export function Dashboard({
  books,
  palette,
  update,
  importBooks,
  open,
}: {
  books: Book[];
  palette: Palette;
  update: (b: Book) => void;
  importBooks: (changes: Book[]) => Promise<void>;
  open: (b: Book) => void;
}) {
  const [query, setQuery] = useState("");
  const [id, setId] = useState("");
  const [color, setColor] = useState("");
  const [kind, setKind] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof planImport>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function preview(file: File) {
    setStatus("");
    setError("");
    setPlan(undefined);
    setBusy(true);
    dialog.current?.showModal();
    try {
      setPlan(await planImport(file, books, palette));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function applyImport() {
    if (!plan || !plan.count || busy) return;
    setBusy(true);
    setError("");
    try {
      await importBooks(plan.changes);
      setStatus(
        `Imported ${plan.count} ${plan.count === 1 ? "annotation" : "annotations"}.`,
      );
      dialog.current?.close();
    } catch (e) {
      setError(`Could not save annotations: ${e}`);
    } finally {
      setBusy(false);
    }
  }
  const [edit, setEdit] = useState<{ book: Book; mark: Mark }>();
  const rows = books
    .filter((book) => !id || id === book.id)
    .flatMap((book) => (book.marks ?? []).map((mark) => ({ book, mark })))
    .filter(
      ({ mark }) =>
        (!kind ||
          (kind === "note"
            ? !!mark.note
            : kind === (mark.kind ?? "highlight"))) &&
        (!color || color === String(mark.color ?? 0)) &&
        (!date || date === dateOf(mark)) &&
        `${mark.quote} ${mark.note ?? ""}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => (b.mark.created ?? 0) - (a.mark.created ?? 0));
  async function exportRows(format: "md" | "json") {
    const data = rows.map(({ book, mark }) => ({
      bookId: book.id,
      title: book.title,
      author: book.author,
      ...mark,
      kind: mark.kind ?? "highlight",
      category: palette[mark.color ?? 0],
    }));
    const escape = (s: string) => s.replace(/[\\`*_<>[\]#!|]/g, "\\$&");
    const text =
      format === "json"
        ? JSON.stringify(data, null, 2)
        : "# Quire annotations\n\n" +
          data
            .map(
              (item) =>
                `## ${escape(item.title)} — ${escape(item.author)}\n\n${item.kind} · ${escape(item.category.name)} · ${dateOf(item) || "Undated"}\n\n> ${escape(item.quote).replace(/\n/g, "\n> ")}\n\n${item.note ?? ""}\n\nLocation: \`${item.value}\`\n`,
            )
            .join("\n");
    try {
      setStatus((await download(format, text)) ? "Exported annotations." : "");
    } catch (e) {
      setStatus(String(e));
    }
  }
  function replace(next?: Mark) {
    if (!edit) return;
    const { book, mark } = edit;
    update({
      ...book,
      marks: book.marks!.flatMap((m) =>
        m !== mark ? [m] : next ? [next] : [],
      ),
    });
    setEdit(undefined);
  }
  return (
    <>
      <header>
        <h1>Annotations</h1>
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search passages and notes"
            placeholder="Search annotations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </header>
      <div className="tools filters">
        <select
          aria-label="Filter by book"
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">All books</option>
          {books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title} — {b.author}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="">All types</option>
          {Object.entries(kinds).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
          <option value="note">With notes</option>
        </select>
        <select
          aria-label="Filter by color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
        >
          <option value="">All colors</option>
          {palette.map((c, i) => (
            <option key={i} value={i}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Creation date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="tools">
        <span style={{ marginRight: "auto" }}>
          {rows.length} {rows.length === 1 ? "annotation" : "annotations"}
        </span>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          aria-label="Annotation file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void preview(file);
          }}
        />
        <button onClick={() => picker.current?.click()}>
          <Upload /> Import JSON
        </button>
        <button disabled={!rows.length} onClick={() => exportRows("md")}>
          <Download />
          Markdown
        </button>
        <button disabled={!rows.length} onClick={() => exportRows("json")}>
          <Download />
          JSON
        </button>
      </div>
      <p role="status">{status}</p>
      <dialog
        ref={dialog}
        className="editor annotation-import"
        aria-label="Import annotations"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => setPlan(undefined)}
      >
        <h2>Import annotations</h2>
        {busy && (
          <p role="status">{plan ? "Saving…" : "Checking annotations…"}</p>
        )}
        {error && <p role="alert">{error}</p>}
        {plan && (
          <>
            <p>
              <strong>
                {plan.count} new{" "}
                {plan.count === 1 ? "annotation" : "annotations"}
              </strong>{" "}
              across {plan.changes.length}{" "}
              {plan.changes.length === 1 ? "book" : "books"}.
            </p>
            {!!plan.count && (
              <ul>
                {plan.changes.map((b) => (
                  <li key={b.id}>
                    {b.title} — {b.author}
                  </li>
                ))}
              </ul>
            )}
            <p>
              Skipped: {plan.duplicates} {plan.duplicates === 1 ? "duplicate" : "duplicates"}, {plan.missing} without a
              matching book, {plan.invalid} invalid.
            </p>
            {!!plan.missing && (
              <p>
                Add the same original EPUBs to your library, then import again.
              </p>
            )}
            <p>
              Existing notes and marks stay unchanged. Categories use your local
              palette.
            </p>
          </>
        )}
        <div className="tools">
          <button disabled={busy} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || !plan?.count}
            onClick={applyImport}
          >
            Import annotations
          </button>
        </div>
      </dialog>
      {!rows.length && (
        <p>
          No annotations here yet. Select a passage while reading or change your
          filters.
        </p>
      )}
      {rows.map(({ book, mark }) => {
        const category = palette[mark.color ?? 0];
        return (
          <section
            key={book.id + keyOf(mark)}
            className="entry"
            style={{ borderLeftColor: category.hex }}
          >
            <small>
              {kinds[mark.kind ?? "highlight"]} · {category.name} ·{" "}
              {dateOf(mark) || "Undated"}
            </small>
            <blockquote>{mark.quote}</blockquote>
            {mark.note && <Markdown text={mark.note} />}
            <div className="tools">
              <span style={{ marginRight: "auto" }}>
                {book.title} · {mark.chapter || `Section ${mark.index + 1}`}
              </span>
              <button onClick={() => setEdit({ book, mark })}>
                <Pencil />
                Edit
              </button>
              <button onClick={() => open({ ...book, location: mark.value })}>
                <ArrowUpRight />
                Go to passage
              </button>
            </div>
          </section>
        );
      })}
      {edit && (
        <Editor
          mark={edit.mark}
          palette={palette}
          save={replace}
          remove={() => replace()}
          close={() => setEdit(undefined)}
        />
      )}
    </>
  );
}
