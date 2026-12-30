import { keyOf, type Book, type Mark } from "./books";
import type { Palette } from "./Annotations";

// Quire emits numeric CFI steps with optional escaped ID assertions.
function validLocation(value: string) {
  if (value.length > 8192 || !/^epubcfi\(\/.+\)$/.test(value)) return false;
  const path = value.slice(8, -1).replace(/\[(?:\^.|[^\]^])*\]/g, "");
  const [spine, passage, extra] = path.split("!");
  const steps = /^(?:\/\d+)+(?::\d+)?$/;
  if (!steps.test(spine) || extra !== undefined || passage === undefined)
    return false;
  const parts = passage.split(",");
  return parts.length === 1
    ? steps.test(passage)
    : parts.length === 3 &&
        (!parts[0] || steps.test(parts[0])) &&
        steps.test(parts[1]) &&
        steps.test(parts[2]);
}

function parseRow(row: unknown, palette: Palette) {
  if (!row || typeof row !== "object") return;
  const {
    bookId,
    value,
    index,
    quote,
    kind = "highlight",
    color = 0,
    note,
    chapter,
    created,
    category,
  } = row as Record<string, unknown>;
  if (
    typeof bookId !== "string" ||
    !/^[a-f0-9]{64}$/.test(bookId) ||
    typeof value !== "string" ||
    !validLocation(value) ||
    typeof index !== "number" ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    typeof quote !== "string" ||
    (kind !== "highlight" &&
      kind !== "underline" &&
      kind !== "strikethrough" &&
      kind !== "bookmark") ||
    typeof color !== "number" ||
    !Number.isInteger(color) ||
    !palette[color] ||
    (note !== undefined && typeof note !== "string") ||
    (chapter !== undefined && typeof chapter !== "string") ||
    (created !== undefined &&
      (typeof created !== "number" ||
        !Number.isSafeInteger(created) ||
        created < 0 ||
        created > 253402300799999))
  )
    return;
  const match =
    category &&
    typeof category === "object" &&
    "name" in category &&
    "hex" in category
      ? palette.findIndex(
          (c) => c.name === category.name && c.hex === category.hex,
        )
      : -1;
  // Only copy mark fields. Book metadata and the local palette are never imported.
  const mark: Mark = {
    value,
    index,
    quote,
    kind,
    color: match < 0 ? color : match,
    note,
    chapter,
    created,
  };
  return { bookId, mark };
}

export async function planImport(file: File, books: Book[], palette: Palette) {
  if (file.size > 32 * 1024 * 1024)
    throw Error(
      "Choose a JSON file up to 32 MiB. Use the export filters for smaller files.",
    );
  let rows: unknown;
  try {
    rows = JSON.parse(await file.text());
  } catch {
    throw Error("Could not read this file. Choose a Quire JSON export.");
  }
  if (!Array.isArray(rows))
    throw Error("Expected a list of Quire annotations.");
  const library = new Map(books.map((b) => [b.id, b]));
  const groups = new Map<
    string,
    { book: Book; keys: Set<string>; additions: Mark[] }
  >();
  let invalid = 0,
    missing = 0,
    duplicates = 0,
    count = 0;
  for (const row of rows) {
    const parsed = parseRow(row, palette);
    if (!parsed) {
      invalid++;
      continue;
    }
    const { bookId, mark } = parsed;
    const book = library.get(bookId);
    if (!book) {
      missing++;
      continue;
    }
    let group = groups.get(bookId);
    if (!group) {
      group = { book, keys: new Set(book.marks?.map(keyOf)), additions: [] };
      groups.set(bookId, group);
    }
    const key = keyOf(mark);
    if (group.keys.has(key)) {
      duplicates++;
      continue;
    }
    group.keys.add(key);
    group.additions.push(mark);
    count++;
  }
  const changes = [...groups.values()]
    .filter((g) => g.additions.length)
    .map(({ book, additions }) => ({
      ...book,
      marks: [...(book.marks ?? []), ...additions.reverse()],
    }));
  return { changes, count, invalid, missing, duplicates };
}
