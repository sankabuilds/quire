import { invoke, isTauri } from "@tauri-apps/api/core";
import { entries, createStore, get, set, setMany, delMany } from "idb-keyval";
import type { describe } from "./epub";

type Metadata = Awaited<ReturnType<typeof describe>>;
export type Kind = "highlight" | "underline" | "strikethrough" | "bookmark";
// The first three fields are the original v0.1 record.
export type Mark = {
  value: string;
  index: number;
  quote: string;
  kind?: Kind;
  color?: number;
  note?: string;
  chapter?: string;
  created?: number;
};
export const keyOf = (mark: Mark) =>
  (mark.kind === "bookmark" ? "bookmark:" : "text:") + mark.value;
export type Reading = {
  sessions?: { start: number; ms: number; from: number; to: number }[];
  status?: string;
  rating?: number;
  review?: string;
  tags?: string;
  customCover?: string;
  shelfIds?: string[];
  favorite?: boolean;
  location?: string;
  progress?: number;
  opened?: number;
  marks?: Mark[];
};
export type Book = Omit<Metadata, "genre" | "series"> &
  Reading & { genre?: string; series?: string };
export const statuses = [
  "Want to read",
  "Reading",
  "Finished",
  "Paused",
  "Abandoned",
];
export const statusOf = (b: Book) =>
  b.status ?? (b.opened ? "Reading" : "Want to read");
export const progressOf = (b: Book) =>
  statusOf(b) === "Finished" ? 100 : Math.round(100 * (b.progress ?? 0));
export const emptyFilter = {
  query: "",
  status: "",
  rating: "",
  tag: "",
  genre: "",
  author: "",
  series: "",
  favorite: false,
};
export type Filter = typeof emptyFilter;
export type Shelf = { id: string; name: string; filter?: Filter };
export const parts = (text?: string) =>
  text
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean) ?? [];
export function matches(book: Book, filter: Filter) {
  if (
    (filter.favorite && !book.favorite) ||
    (filter.status && statusOf(book) !== filter.status) ||
    (filter.author && filter.author !== book.author) ||
    (filter.series && filter.series !== book.series) ||
    (filter.genre && !parts(book.genre).includes(filter.genre)) ||
    (filter.tag && !parts(book.tags).includes(filter.tag)) ||
    (book.rating ?? 0) < Number(filter.rating)
  )
    return false;
  if (!filter.query.trim()) return true;
  const text = [
    book.title,
    book.author,
    book.series,
    book.tags,
    book.genre,
    book.publisher,
    book.language,
    book.review,
  ]
    .join(" ")
    .toLowerCase();
  return filter.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
const desktop = isTauri();
const preview = desktop ? undefined : createStore("quire-preview", "catalog");
export async function catalog(): Promise<Book[]> {
  if (desktop) {
    const rows = await invoke<[string, string][]>("catalog");
    return rows.map(([metadata, state]) => ({
      ...JSON.parse(metadata),
      ...JSON.parse(state),
    }));
  }
  return (await entries<string, Book>(preview))
    .map(([, book]) => book)
    .sort((a, b) => b.added - a.added);
}
export async function add(file: File) {
  const { describe } = await import("./epub");
  const metadata = await describe(file);
  if (desktop) {
    const packet = new Blob([JSON.stringify(metadata), "\n", file]);
    return invoke<boolean>("import_book", await packet.arrayBuffer());
  }
  if (await get(metadata.id, preview)) return false;
  await set("file:" + metadata.id, file);
  await set(metadata.id, metadata, preview);
  return true;
}
export async function read(id: string): Promise<Blob> {
  if (desktop)
    return new Blob([await invoke<ArrayBuffer>("read_book", { id })]);
  return get("file:" + id) as Promise<Blob>;
}
let pending = Promise.resolve();
export type StorageUsage = {
  files: [string, number][];
  total?: number;
  reusable?: number;
  available?: number | null;
};
export async function libraryStorage(books: Book[]): Promise<StorageUsage> {
  await pending;
  if (desktop) return invoke<StorageUsage>("library_storage");
  const files: StorageUsage["files"] = [];
  for (const book of books) files.push([book.id, (await read(book.id)).size]);
  return { files };
}
export function compactLibrary() {
  return navigator.locks.request("quire-library", async () => {
    await pending;
    return invoke<number>("compact_library");
  });
}
export async function transferLibrary(restore: boolean, palette: string) {
  return navigator.locks.request("quire-library", async () => {
    await pending;
    if (restore) return invoke<string | null>("restore_library");
    return invoke<boolean>("backup_library", {
      palette,
      date: new Date().toISOString().slice(0, 10),
    });
  });
}
export function save(books: Book[]) {
  const rows = books.map(({ id, cover, added, ...state }) => [
    id,
    JSON.stringify(state),
  ]);
  pending = pending
    .catch(() => {})
    .then(() =>
      desktop
        ? invoke<void>("save_states", { rows })
        : setMany(
            books.map((book) => [book.id, book]),
            preview,
          ),
    );
  return pending;
}
export async function removeBooks(ids: string[]) {
  await pending.catch(() => {});
  if (desktop) return invoke<void>("remove_books", { ids });
  await delMany(ids, preview);
  await delMany(ids.map((id) => "file:" + id));
}
export async function shelves(next?: Shelf[]): Promise<Shelf[]> {
  if (desktop)
    return JSON.parse(
      await invoke<string>("shelves", {
        value: next ? JSON.stringify(next) : null,
      }),
    );
  if (next) localStorage.shelves = JSON.stringify(next);
  return JSON.parse(localStorage.shelves ?? "[]");
}
export async function exportBook(book: Book) {
  if (desktop)
    return invoke<boolean>("export_book", { id: book.id, title: book.title });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await read(book.id));
  link.download = book.title + ".epub";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return true;
}
