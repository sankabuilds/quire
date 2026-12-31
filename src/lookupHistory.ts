import { clear, createStore, promisifyRequest, update } from "idb-keyval";

export type Lookup = {
  word: string;
  book: string;
  lookedUpAt: string;
};

const store = createStore("quire-dictionary", "lookups");
export const historyChanged = "quire-lookup-history";

export async function saveLookup(lookup: Lookup) {
  const word = lookup.word.toLowerCase();
  await update<Lookup>(
    word,
    (previous) =>
      previous && previous.lookedUpAt > lookup.lookedUpAt
        ? previous
        : { ...lookup, word },
    store,
  );
  window.dispatchEvent(new Event(historyChanged));
}

export async function readLookups() {
  // v0.6.3 used UUID keys. Merge old entries and new word keys atomically,
  // so a concurrent lookup or clear cannot be overwritten by the migration.
  const rows = await store("readwrite", (table) => {
    const keys = table.getAllKeys();
    const records = table.getAll();
    const latest = new Map<string, Lookup>();
    records.onsuccess = () => {
      const migrate = new Set<string>();
      records.result.forEach((row: Lookup, index) => {
        const word = row.word.toLowerCase();
        const previous = latest.get(word);
        if (!previous || previous.lookedUpAt < row.lookedUpAt)
          latest.set(word, { ...row, word });
        const key = keys.result[index];
        if (key !== word) {
          table.delete(key);
          migrate.add(word);
        }
      });
      for (const word of migrate) table.put(latest.get(word), word);
    };
    return promisifyRequest(table.transaction).then(() => [...latest.values()]);
  });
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
