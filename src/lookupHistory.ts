import { clear, createStore, set, values } from "idb-keyval";

export type Lookup = {
  word: string;
  book: string;
  lookedUpAt: string;
};

const store = createStore("quire-dictionary", "lookups");
export const historyChanged = "quire-lookup-history";

export async function saveLookup(lookup: Lookup) {
  await set(crypto.randomUUID(), lookup, store);
  window.dispatchEvent(new Event(historyChanged));
}

export async function readLookups() {
  const rows = await values<Lookup>(store);
  return rows.sort((a, b) => b.lookedUpAt.localeCompare(a.lookedUpAt));
}

export async function clearLookups() {
  await clear(store);
  window.dispatchEvent(new Event(historyChanged));
}

function csvCell(value: string) {
  // EPUB titles are untrusted spreadsheet input.
  const safe = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function lookupCsv(rows: Lookup[]) {
  const fields: (keyof Lookup)[] = ["word", "book", "lookedUpAt"];
  return (
    "\uFEFF" +
    [
      fields.join(","),
      ...rows.map((row) => fields.map((key) => csvCell(row[key])).join(",")),
    ].join("\r\n")
  );
}
