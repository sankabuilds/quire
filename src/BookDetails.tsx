import { useRef, useEffect, useState, type ReactNode } from "react";
import { Download, X } from "lucide-react";
import { exportBook, statuses, statusOf, type Book, type Shelf } from "./books";

export function Modal({
  title,
  close,
  children,
  onKeyDown,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="editor library-modal"
      aria-label={title}
      ref={ref}
      onCancel={close}
      onKeyDown={onKeyDown}
    >
      <header>
        <h2>{title}</h2>
        <button title="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function RemoveDialog({
  books,
  busy,
  close,
  confirm,
}: {
  books: Book[];
  busy: boolean;
  close: () => void;
  confirm: () => void;
}) {
  return (
    <Modal title="Remove from library?" close={close}>
      <p>
        Remove{" "}
        {books.length === 1 ? `“${books[0].title}”` : `${books.length} books`}{" "}
        and permanently delete their Quire copies, notes, highlights, reviews,
        reading sessions and progress? Original files stay on disk.
      </p>
      <div className="tools">
        <button onClick={close}>Cancel</button>
        <button
          className="danger"
          disabled={busy}
          onClick={() => {
            confirm();
            close();
          }}
        >
          Confirm removal
        </button>
      </div>
    </Modal>
  );
}

export function BookDetails({
  book,
  shelves,
  save,
  close,
}: {
  book: Book;
  shelves: Shelf[];
  save: (book: Book) => void;
  close: () => void;
}) {
  const [draft, set] = useState(book);
  const [message, report] = useState("");
  const [loading, setLoading] = useState(false);
  async function changeCover(file: File) {
    setLoading(true);
    try {
      if (
        file.size > 12 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type)
      )
        throw Error("Choose a JPEG, PNG or WebP up to 12 MiB.");
      const { resizeCover } = await import("./epub");
      const customCover = await resizeCover(file);
      set((d) => ({ ...d, customCover }));
      report("");
    } catch (e) {
      report(String(e));
    } finally {
      setLoading(false);
    }
  }
  const fields = [
    "title",
    "author",
    "series",
    "genre",
    "publisher",
    "language",
    "tags",
  ] as const;
  const cover = draft.customCover ?? draft.cover;
  return (
    <Modal title="Book details" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save({
            ...draft,
            title: draft.title.trim(),
            author: draft.author.trim() || "Unknown author",
          });
        }}
      >
        <div className="cover-edit">
          {cover && <img width="88" src={cover} alt="Cover preview" />}
          <div>
            <label>
              Custom cover
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={loading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void changeCover(file);
                  e.target.value = "";
                }}
              />
            </label>
            {draft.customCover && (
              <button
                type="button"
                onClick={() => set({ ...draft, customCover: undefined })}
              >
                Use original cover
              </button>
            )}
          </div>
        </div>
        <div className="fields">
          {fields.map((field) => (
            <label key={field}>
              {field[0].toUpperCase() + field.slice(1)}
              <input
                value={draft[field] ?? ""}
                placeholder={
                  field === "tags" || field === "genre" ? "Comma separated" : ""
                }
                onChange={(e) => set({ ...draft, [field]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Reading status
            <select
              value={statusOf(draft)}
              onChange={(e) => set({ ...draft, status: e.target.value })}
            >
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Rating
            <select
              value={draft.rating ?? 0}
              onChange={(e) =>
                set({ ...draft, rating: Number(e.target.value) })
              }
            >
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n ? "★".repeat(n) : "Unrated"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Review
          <textarea
            value={draft.review ?? ""}
            onChange={(e) => set({ ...draft, review: e.target.value })}
          />
        </label>
        {shelves.some((s) => !s.filter) && (
          <fieldset>
            <legend>Shelves</legend>
            {shelves
              .filter((s) => !s.filter)
              .map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={draft.shelfIds?.includes(s.id) ?? false}
                    onChange={(e) =>
                      set({
                        ...draft,
                        shelfIds: e.target.checked
                          ? [...(draft.shelfIds ?? []), s.id]
                          : draft.shelfIds?.filter((id) => id !== s.id),
                      })
                    }
                  />
                  {s.name}
                </label>
              ))}
          </fieldset>
        )}
        <p role="status">
          {message ||
            "Edits apply to Quire only. The original EPUB stays unchanged."}
        </p>
        <div className="tools">
          <button
            type="button"
            onClick={() =>
              exportBook(book)
                .then((ok) => ok && report("EPUB exported."))
                .catch((e) => report(String(e)))
            }
          >
            <Download />
            Export EPUB
          </button>
          <button type="button" style={{ marginLeft: "auto" }} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={loading || !draft.title.trim()}>
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
