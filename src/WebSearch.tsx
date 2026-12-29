import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ChevronRight } from "lucide-react";

const engines = [
  ["Bing", "https://www.bing.com/search?q={query}"],
  ["Brave Search", "https://search.brave.com/search?q={query}"],
  ["DuckDuckGo", "https://duckduckgo.com/?q={query}"],
  ["Google", "https://www.google.com/search?q={query}"],
];

function validTemplate(template: string) {
  if (
    template.length > 2048 ||
    template.split("{query}").length !== 2 ||
    !/^https:\/\//i.test(template) ||
    /[\s\\#]/.test(template)
  )
    return false;
  try {
    const url = new URL(template);
    return (
      !url.username &&
      !url.password &&
      url.search
        .slice(1)
        .split("&")
        .some((part) => /^[^=]+=\{query\}$/.test(part))
    );
  } catch {
    return false;
  }
}

export function useWebSearch(hint: (message: string) => void) {
  const [saved, setSaved] = useState(() => {
    const template = localStorage.getItem("searchTemplate") ?? "";
    return validTemplate(template) ? template : "";
  });
  const [pending, setPending] = useState<string>();
  const name =
    engines.find(([, value]) => value === saved)?.[0] ??
    (saved ? "Custom" : "");

  async function launch(template: string, query: string) {
    try {
      if (isTauri()) await invoke("search_web", { template, query });
      else {
        const encoded = new URLSearchParams({ q: query }).toString().slice(2);
        window.open(
          template.replace("{query}", encoded),
          "_blank",
          "noopener,noreferrer",
        );
      }
    } catch {
      hint("Could not open the browser. Check your search engine settings.");
    }
  }

  function search(text: string) {
    const query = text.trim().replace(/\s+/g, " ");
    if (!query || [...query].length > 500) {
      hint("Select up to 500 characters to search the web.");
    } else if (saved) void launch(saved, query);
    else setPending(query);
  }

  return {
    search,
    preference: (
      <div className="engine-setting">
        Search engine
        <button
          aria-haspopup="dialog"
          aria-label={`Search engine: ${name || "Choose…"}`}
          onClick={() => setPending("")}
        >
          {name || "Choose…"} <ChevronRight />
        </button>
      </div>
    ),
    dialog: pending !== undefined && (
      <EngineDialog
        name={name}
        saved={saved}
        query={pending}
        close={() => setPending(undefined)}
        save={(template) => {
          localStorage.setItem("searchTemplate", template);
          setSaved(template);
          setPending(undefined);
          if (pending) void launch(template, pending);
        }}
      />
    ),
  };
}

function EngineDialog({
  name,
  saved,
  query,
  close,
  save,
}: {
  name: string;
  saved: string;
  query: string;
  close: () => void;
  save: (template: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState(name);
  const [custom, setCustom] = useState(name === "Custom" ? saved : "");
  const template =
    engines.find(([label]) => label === choice)?.[1] ?? custom.trim();
  const valid = validTemplate(template);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="editor engine-dialog"
      onClose={close}
      aria-labelledby="engine-title"
    >
      <h2 id="engine-title">Choose a search engine</h2>
      <p>
        Web searches open in your browser. Quire remembers this choice across
        books on this device.
      </p>
      {query && <blockquote>{query}</blockquote>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save(template);
        }}
      >
        <label>
          Search engine
          <select
            autoFocus
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
          >
            <option value="" disabled>
              Choose an engine…
            </option>
            {engines.map(([label]) => (
              <option key={label}>{label}</option>
            ))}
            <option>Custom</option>
          </select>
        </label>
        {choice === "Custom" && (
          <>
            <label>
              Custom search URL
              <input
                type="url"
                maxLength={2048}
                spellCheck={false}
                placeholder="https://example.org/search?q={query}"
                aria-describedby="engine-help"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
            <p id="engine-help">
              Use a trusted HTTPS URL with {"{query}"} as a parameter value, for
              example https://example.org/search?q={"{query}"}
            </p>
          </>
        )}
        <div className="tools">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!valid}>
            {query ? "Save and search" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
