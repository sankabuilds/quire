// Run from the repository root with a local copy of Gutenberg #29765.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const raw = readFileSync(process.argv[2], "utf8").replaceAll("\r", "");
const start = raw.indexOf("\nA\nA (named");
const end = raw.lastIndexOf("*** END OF");
if (start < 0 || end < start) throw Error("Unexpected dictionary edition");
const sections = raw.slice(start, end).split(/\n([A-Z][A-Z ';-]*)\n/);
const letters = new Map();
for (let i = 1; i < sections.length; i += 2) {
  const text = sections[i + 1].trim();
  const first = text.search(/^(?:Defn: |1\. )/m);
  const definition = text
    .slice(Math.max(0, first))
    .replace(/^Defn: /gm, "")
    .replace(/([^\n])\n(?=[^\n])/g, "$1 ");
  for (const name of sections[i].toLowerCase().split(";")) {
    const key = name.trim();
    if (!/^[a-z]/.test(key) || !definition) continue;
    if (!letters.has(key[0])) letters.set(key[0], Object.create(null));
    const entries = letters.get(key[0]);
    entries[key] = entries[key]
      ? `${entries[key]}\n\n${definition}`
      : definition;
  }
}
if (letters.size !== 26) throw Error("Incomplete dictionary");
mkdirSync("public/dictionary", { recursive: true });
for (const [letter, entries] of letters)
  writeFileSync(`public/dictionary/${letter}.json`, JSON.stringify(entries));
