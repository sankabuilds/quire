import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  ArrowRight,
  Ellipsis,
  Heart,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { BookDetails, Modal } from "./BookDetails";
import {
  emptyFilter,
  exportBook,
  matches,
  parts,
  progressOf,
  statusOf,
  statuses,
  type Book,
  type Filter,
  type Shelf,
} from "./books";

type Props = {
  page: string;
  books: Book[];
  shelves: Shelf[];
  busy: boolean;
  Cover: ComponentType<{ book: Book }>;
  open: (book: Book) => void;
  navigate: (page: string) => void;
  change: (books: Book[]) => void;
  remove: (books: Book[]) => Promise<void>;
  notify: (s: string) => void;
  editShelf: (shelf: Partial<Shelf>) => void;
};
const sorts = [
  "Recently added",
  "Recently opened",
  "Title",
  "Author",
  "Series",
  "Rating",
  "Progress",
];
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
function order(sort: string, a: Book, b: Book) {
  switch (sort) {
    case "Recently opened":
      return (b.opened ?? 0) - (a.opened ?? 0);
    case "Title":
      return collator.compare(a.title, b.title);
    case "Author":
      return collator.compare(a.author, b.author);
    case "Series":
      return collator.compare(a.series || "~", b.series || "~");
    case "Rating":
      return (b.rating ?? 0) - (a.rating ?? 0);
    case "Progress":
      return progressOf(b) - progressOf(a);
    default:
      return b.added - a.added;
  }
}
function Filters({
  books,
  filter,
  set,
}: {
  books: Book[];
  filter: Filter;
  set: (f: Filter) => void;
}) {
  const choices = {
    status: statuses,
    author: books.map((b) => b.author),
    series: books.map((b) => b.series || ""),
    genre: books.flatMap((b) => parts(b.genre)),
    tag: books.flatMap((b) => parts(b.tags)),
    rating: ["1", "2", "3", "4", "5"],
  };
  return (
    <div className="tools filters refine">
      {Object.entries(choices).map(([name, values]) => (
        <select
          key={name}
          aria-label={`Filter by ${name}`}
          value={filter[name as keyof typeof choices]}
          onChange={(e) => set({ ...filter, [name]: e.target.value })}
        >
          <option value="">Any {name}</option>
          {[...new Set(values.filter(Boolean))]
            .sort(collator.compare)
            .map((v) => (
              <option key={v} value={v}>
                {name === "rating" ? `${v}+ stars` : v}
              </option>
            ))}
        </select>
      ))}
      <label>
        <input
          type="checkbox"
          checked={filter.favorite}
          onChange={(e) => set({ ...filter, favorite: e.target.checked })}
        />{" "}
        Favorites only
      </label>
      <button onClick={() => set(emptyFilter)}>Clear filters</button>
    </div>
  );
}

export default function Library({
  page,
  books,
  shelves,
  busy,
  Cover,
  open,
  navigate,
  change,
  remove,
  notify,
  editShelf,
}: Props) {
  const home = page === "Home";
  const shelf = shelves.find((s) => s.id === page);
  const [query, setQuery] = useState<Filter>(shelf?.filter ?? emptyFilter);
  const [refine, toggle] = useState(!!shelf?.filter);
  const [list, setList] = useState(!home && localStorage.bookView === "list");
  const [size, setSize] = useState(Number(localStorage.coverSize ?? 148));
  const [sort, setSort] = useState(
    page === "Recent" ? "Recently opened" : "Recently added",
  );
  const [selection, setSelection] = useState<string[] | null>(null);
  const [detail, setDetail] = useState<Book>();
  const [deleting, setDeleting] = useState<Book[]>([]);
  const [menu, setMenu] = useState<{ book: Book; x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(100);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(undefined);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(undefined);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    window.addEventListener("wheel", away, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("wheel", away, true);
    };
  }, [menu]);
  function showMenu(book: Book, x: number, y: number) {
    setMenu({
      book,
      x: Math.min(x, innerWidth - 235),
      y: Math.min(y, innerHeight - 325),
    });
  }
  const results = books.filter(
    (b) =>
      (!shelf || shelf.filter || b.shelfIds?.includes(page)) &&
      (page !== "Recent" || b.opened) &&
      (page !== "Favorites" || b.favorite) &&
      matches(b, query),
  );
  results.sort(
    (a, b) => order(sort, a, b) || collator.compare(a.title, b.title),
  );
  const selectedIds = new Set(selection);
  const chosen = selection ? results.filter((b) => selectedIds.has(b.id)) : [];
  const manual = shelves.filter((s) => !s.filter);
  function batch(fn: (book: Book) => Book) {
    change(chosen.map(fn));
    setSelection(null);
  }
  function switchView(asList: boolean) {
    setList(asList);
    localStorage.bookView = asList ? "list" : "grid";
  }
  const groups = new Map<string, Book[]>();
  for (const b of results.slice(0, limit)) {
    const key =
      sort === "Author"
        ? b.author
        : sort === "Series"
          ? b.series || "No series"
          : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(b);
  }
  return (
    <>
      {!home && (
        <header className="library-heading">
          <h1>
            {shelf?.name ?? (page === "Recent" ? "Recently opened" : page)}
          </h1>
          {shelf && (
            <button
              onClick={() =>
                editShelf({
                  ...shelf,
                  filter: shelf.filter ? query : undefined,
                })
              }
            >
              Manage {shelf.filter ? "collection" : "shelf"}
            </button>
          )}
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="Search books"
              placeholder="Search books and tags"
              value={query.query}
              onChange={(e) => setQuery({ ...query, query: e.target.value })}
            />
          </label>
        </header>
      )}
      {!home && (
        <div className="tools browse">
          <button aria-pressed={refine} onClick={() => toggle(!refine)}>
            <SlidersHorizontal />
            Filters
          </button>
          {refine && page === "Library" && (
            <button onClick={() => editShelf({ filter: query })}>
              Save smart collection
            </button>
          )}
          <button onClick={() => setSelection(selection ? null : [])}>
            {selection ? "Done" : "Select"}
          </button>
          {!list && (
            <label>
              Cover size{" "}
              <input
                type="range"
                min="110"
                max="230"
                step="2"
                value={size}
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  localStorage.coverSize = e.target.value;
                }}
              />
            </label>
          )}
        </div>
      )}
      {refine && <Filters books={books} filter={query} set={setQuery} />}
      {selection && (
        <div className="tools bulk">
          <strong>{chosen.length} selected</strong>
          <button
            onClick={() =>
              setSelection(
                chosen.length === results.length
                  ? []
                  : results.map((b) => b.id),
              )
            }
          >
            {chosen.length === results.length
              ? "Clear selection"
              : "Select all"}
          </button>
          <select
            aria-label="Set status"
            value=""
            disabled={!chosen.length || busy}
            onChange={(e) => batch((b) => ({ ...b, status: e.target.value }))}
          >
            <option value="" disabled>
              Set status
            </option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Shelf action"
            value=""
            disabled={!chosen.length || busy}
            onChange={(e) => {
              const [action, id] = e.target.value.split(":");
              batch((b) => ({
                ...b,
                shelfIds:
                  action === "add"
                    ? [...new Set([...(b.shelfIds ?? []), id])]
                    : b.shelfIds?.filter((s) => s !== id),
              }));
            }}
          >
            <option value="" disabled>
              Shelf action
            </option>
            {manual.map((s) => (
              <option key={s.id} value={`add:${s.id}`}>
                Add to {s.name}
              </option>
            ))}
            {manual.map((s) => (
              <option key={s.id} value={`remove:${s.id}`}>
                Remove from {s.name}
              </option>
            ))}
          </select>
          <button
            disabled={!chosen.length || busy}
            onClick={() => batch((b) => ({ ...b, favorite: true }))}
          >
            Favorite
          </button>
          <button
            className="danger"
            disabled={!chosen.length || busy}
            onClick={() => setDeleting(chosen)}
          >
            Remove
          </button>
        </div>
      )}
      <div className="bar">
        {home ? (
          <>
            <h2>Recently added</h2>
            <button onClick={() => navigate("Library")}>
              View library <ArrowRight />
            </button>
          </>
        ) : (
          <>
            <span>
              {results.length} {results.length === 1 ? "book" : "books"}
            </span>
            <select
              aria-label="Sort books"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              {sorts.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button
              title="Grid view"
              aria-pressed={!list}
              onClick={() => switchView(false)}
            >
              <LayoutGrid />
            </button>
            <button
              title="List view"
              aria-pressed={list}
              onClick={() => switchView(true)}
            >
              <List />
            </button>
          </>
        )}
      </div>
      {!results.length && (
        <p>
          {!books.length
            ? "Use Add books or drop EPUBs here to build your library."
            : shelf && !shelf.filter
              ? "Add books from Library using Select → Shelf action."
              : page === "Recent"
                ? "Books you open will appear here."
                : "No matching books. Try changing your filters."}
        </p>
      )}
      {Array.from(groups, ([name, items]) => (
        <section key={name}>
          {name && <h2 className="group-title">{name}</h2>}
          <div
            className={list ? "list" : "grid"}
            style={
              !list
                ? {
                    gridTemplateColumns: `repeat(auto-fill,minmax(${size}px,1fr))`,
                  }
                : undefined
            }
          >
            {items.map((book) => {
              const selected = selection ? selectedIds.has(book.id) : undefined;
              return (
                <div
                  key={book.id}
                  className="item"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!busy) showMenu(book, e.clientX, e.clientY);
                  }}
                >
                  <button
                    className="book"
                    disabled={busy}
                    title={`${book.title} · ${book.author}\n${book.series || book.genre || book.language} · ${statusOf(book)} · ${progressOf(book)}%`}
                    aria-pressed={selected}
                    onClick={() =>
                      selection
                        ? setSelection(
                            selected
                              ? selection.filter((id) => id !== book.id)
                              : [...selection, book.id],
                          )
                        : open(book)
                    }
                  >
                    <Cover book={book} />
                    <span>
                      {book.title}
                      <em>{book.author}</em>
                      <progress max="100" value={progressOf(book)} />
                      <em>
                        {statusOf(book)} · {progressOf(book)}%{" "}
                        {book.rating ? `· ${book.rating} ★` : ""}
                      </em>
                    </span>
                  </button>
                  {selection ? (
                    <span className="tick">{selected ? "✓" : "○"}</span>
                  ) : (
                    <>
                      <button
                        className="heart"
                        aria-label={`Favorite ${book.title}`}
                        aria-pressed={!!book.favorite}
                        disabled={busy}
                        onClick={() =>
                          change([{ ...book, favorite: !book.favorite }])
                        }
                      >
                        <Heart />
                      </button>
                      <button
                        className="more"
                        title={`Options for ${book.title}`}
                        disabled={busy}
                        onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          showMenu(book, r.left, r.bottom);
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {limit < results.length && (
        <button className="primary" onClick={() => setLimit(limit + 100)}>
          Show more books
        </button>
      )}
      {menu && (
        <div
          className="book-menu"
          ref={menuRef}
          style={{ left: menu.x, top: menu.y }}
          onClick={() => setMenu(undefined)}
        >
          <button autoFocus onClick={() => open(menu.book)}>
            Read
          </button>
          <button onClick={() => setDetail(menu.book)}>Book details</button>
          <button onClick={() => setSelection([menu.book.id])}>
            Select book
          </button>
          <button
            onClick={() =>
              exportBook(menu.book)
                .then((ok) => ok && notify("EPUB exported."))
                .catch((e) => notify(String(e)))
            }
          >
            Export EPUB
          </button>
          <button className="danger" onClick={() => setDeleting([menu.book])}>
            Remove from library
          </button>
        </div>
      )}
      {detail && (
        <BookDetails
          book={detail}
          shelves={shelves}
          close={() => setDetail(undefined)}
          save={(book) => {
            change([book]);
            setDetail(undefined);
          }}
        />
      )}
      {!!deleting.length && (
        <Modal title="Remove from library?" close={() => setDeleting([])}>
          <p>
            Remove{" "}
            {deleting.length === 1
              ? `“${deleting[0].title}”`
              : `${deleting.length} books`}{" "}
            and permanently delete their Quire copies, notes, highlights,
            reviews, reading sessions and progress? Original files stay on disk.
          </p>
          <div className="tools">
            <button onClick={() => setDeleting([])}>Cancel</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => {
                void remove(deleting);
                setDeleting([]);
                setSelection(null);
              }}
            >
              Confirm removal
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
