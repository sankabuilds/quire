import { createContext, useContext, useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Modal } from "./BookDetails";
import type { Palette } from "./Annotations";

const defaults = {
  fullscreen: "F11",
  previous: "ArrowLeft",
  previousAlt: "PageUp",
  next: "ArrowRight",
  nextAlt: "PageDown",
  bookmark: "Ctrl+B",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  redoAlt: "Ctrl+Shift+Z",
  highlight1: "Alt+1",
  highlight2: "Alt+2",
  highlight3: "Alt+3",
  highlight4: "Alt+4",
  highlight5: "Alt+5",
  highlight6: "Alt+6",
};
type Bindings = typeof defaults;
export type Action = keyof Bindings;
const actions = Object.keys(defaults) as Action[];
const labels: Partial<Record<Action, string>> = {
  fullscreen: "Toggle fullscreen",
  previous: "Previous page",
  previousAlt: "Previous page (alternate)",
  next: "Next page",
  nextAlt: "Next page (alternate)",
  bookmark: "Bookmark",
  undo: "Undo annotation",
  redo: "Redo annotation",
  redoAlt: "Redo annotation (alternate)",
};
export const highlights = actions.filter((a) => a.startsWith("highlight"));
const reserved = new Set([
  "Alt+F4",
  "Alt+ArrowLeft",
  "Alt+ArrowRight",
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+A",
  "Ctrl+W",
  "Ctrl+R",
  "Ctrl+T",
  "Ctrl+N",
  "Ctrl+Shift+R",
  "Ctrl+Shift+T",
  "Ctrl+Shift+I",
  "F5",
  "F12",
]);
function valid(key: string) {
  return (
    /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F[1-9]|F1[0-2]|Arrow(?:Left|Right|Up|Down)|PageUp|PageDown|Home|End)$/.test(
      key,
    ) && !reserved.has(key)
  );
}

function chord(e: KeyboardEvent) {
  if (e.metaKey || e.isComposing || e.getModifierState("AltGraph")) return "";
  const key = /^Digit\d$/.test(e.code)
    ? e.code.slice(-1)
    : e.key.length === 1
      ? e.key.toUpperCase()
      : e.key;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", key]
    .filter(Boolean)
    .join("+");
}

export function shortcutFor(e: KeyboardEvent, bindings: Bindings) {
  if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
  // Chapter elements belong to a different window, so avoid instanceof here.
  const target = e.target as HTMLElement | null;
  if (target?.isContentEditable || target?.closest?.("input, textarea, select"))
    return;
  const key = chord(e);
  return key ? actions.find((a) => bindings[a] === key) : undefined;
}

export function hint(label: string, ...keys: string[]) {
  const text = keys.filter(Boolean).join(" / ");
  return text ? `${label} (${text})` : label;
}

function load(): Bindings {
  try {
    const saved = JSON.parse(localStorage.shortcuts ?? "{}");
    const result = { ...defaults };
    const used = new Set<string>();
    for (const action of actions) {
      const key = saved[action] ?? defaults[action];
      if (typeof key !== "string" || (key && (!valid(key) || used.has(key))))
        return defaults;
      result[action] = key;
      used.add(key);
    }
    return result;
  } catch {
    return defaults;
  }
}

const Context = createContext<{
  bindings: Bindings;
  save: (b: Bindings) => void;
}>({
  bindings: defaults,
  save: () => {},
});
export const useShortcuts = () => useContext(Context);

export function ShortcutProvider({ children }: { children: ReactNode }) {
  const [bindings, setBindings] = useState(load);
  function save(next: Bindings) {
    localStorage.shortcuts = JSON.stringify(next);
    setBindings(next);
  }
  return (
    <Context.Provider value={{ bindings, save }}>{children}</Context.Provider>
  );
}

export function ShortcutSettings({ palette }: { palette: Palette }) {
  const { bindings, save } = useShortcuts();
  const [editing, setEditing] = useState<Action>();
  const [candidate, setCandidate] = useState("");
  const [error, setError] = useState("");
  const name = (a: Action) =>
    labels[a] ??
    `Highlight ${highlights.indexOf(a) + 1} · ${palette[highlights.indexOf(a)].name}`;
  function record(e: React.KeyboardEvent) {
    if (
      [
        "Tab",
        "Escape",
        "Enter",
        " ",
        "Control",
        "Shift",
        "Alt",
        "Meta",
      ].includes(e.key)
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    const key = chord(e.nativeEvent);
    const other = actions.find((a) => a !== editing && bindings[a] === key);
    setCandidate(key);
    setError(
      !valid(key)
        ? "This key is unavailable. Try another shortcut."
        : other
          ? `Already assigned to ${name(other)}.`
          : "",
    );
  }
  return (
    <section className="shortcuts">
      <h2>Keyboard shortcuts</h2>
      <p>
        Choose a shortcut to change or clear it. Fullscreen works throughout
        Quire. Other shortcuts apply while reading.
      </p>
      {actions.map((action) => (
        <div className="shortcut-row" key={action}>
          <span>{name(action)}</span>
          <button
            aria-label={`Change shortcut: ${name(action)}`}
            onClick={() => {
              setCandidate("");
              setError("");
              setEditing(action);
            }}
          >
            <kbd>{bindings[action] || "Unassigned"}</kbd>
          </button>
        </div>
      ))}
      <button
        disabled={actions.every((a) => bindings[a] === defaults[a])}
        onClick={() => save(defaults)}
      >
        <RotateCcw /> Reset all shortcuts
      </button>
      {editing && (
        <Modal
          title={name(editing)}
          close={() => setEditing(undefined)}
          onKeyDown={record}
        >
          <p>
            Press a letter, number, function key or navigation key. You can
            include Ctrl, Alt or Shift. Esc cancels.
          </p>
          <output aria-live="polite">
            <kbd>{candidate || "Press a shortcut…"}</kbd>
          </output>
          {error && <p role="alert">{error}</p>}
          <div className="tools">
            <button
              disabled={!bindings[editing]}
              onClick={() => {
                save({ ...bindings, [editing]: "" });
                setEditing(undefined);
              }}
            >
              Clear shortcut
            </button>
            <button autoFocus onClick={() => setEditing(undefined)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!candidate || !!error}
              onClick={() => {
                save({ ...bindings, [editing]: candidate });
                setEditing(undefined);
              }}
            >
              Save shortcut
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
