import { useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Modal } from "./BookDetails";
import { entries, texts } from "./notices.json";

const fonts: Record<string, string> = {
  inter: "Inter",
  "jetbrains-mono": "JetBrains Mono",
  literata: "Literata",
  newsreader: "Newsreader",
  "source-serif-4": "Source Serif 4",
};
const packages = entries
  .map((entry) => ({
    ...entry,
    title: fonts[entry.name.replace("@fontsource-variable/", "")] ?? entry.name,
  }))
  .sort((a, b) => a.title.localeCompare(b.title));

export default function ThirdParty() {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [notice, setNotice] = useState<{ title: string; text: string }>();
  const results = packages.filter(
    (p) =>
      (!group || group === p.group) &&
      `${p.title} ${p.name} ${p.license} ${p.version}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <section>
        <h2>Third-party licenses</h2>
        <p>
          Browse notices for the interface, fonts and Windows desktop
          components.
        </p>
        <div className="notice-filters">
          <div className="search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search licenses"
              placeholder="Package, font or license"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            aria-label="License group"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="">All groups</option>
            <option>Interface</option>
            <option>Fonts</option>
            <option>Desktop</option>
          </select>
        </div>
        <p role="status">
          {results.length
            ? `${results.length} ${results.length === 1 ? "component" : "components"}`
            : "No matching components."}
        </p>
        <ul className="notice-list">
          {results.map((p) => (
            <li key={`${p.group}:${p.name}:${p.version}`}>
              <button
                onClick={() =>
                  setNotice({
                    title: p.title,
                    text: [
                      `${p.name} ${p.version} · ${p.license}`,
                      ...p.ids.map((i) => texts[i]),
                    ].join("\n\n"),
                  })
                }
              >
                <span>
                  {p.title}
                  <em>
                    {p.group} {p.version && `· ${p.version}`}
                  </em>
                </span>
                <span>{p.license}</span>
                <ChevronRight />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {notice && (
        <Modal title={notice.title} close={() => setNotice(undefined)}>
          <pre className="notice-text" tabIndex={0}>
            {notice.text}
          </pre>
        </Modal>
      )}
    </>
  );
}
