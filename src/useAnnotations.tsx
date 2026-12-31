import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Definition, singleWord } from "./Definition";
import { useWebSearch } from "./WebSearch";
import {
  Bookmark,
  BookA,
  Volume2,
  Copy,
  Globe,
  Highlighter,
  PenLine,
  Redo2,
  StickyNote,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import type { View } from "foliate-js/view.js";
import { Overlayer } from "foliate-js/overlayer.js";
import { Editor, Swatches, type Palette } from "./Annotations";
import { keyOf, type Book, type Mark, type Kind } from "./books";
import {
  highlights,
  hint as keyHint,
  useShortcuts,
  type Action,
} from "./shortcuts";

export function useAnnotations(
  viewer: RefObject<View | null>,
  book: Book,
  chapter: string,
  palette: Palette,
  ready: boolean,
  save: (marks: Mark[]) => void,
  hint: (s: string) => void,
  openTool: (tool: "dictionary" | "speech", text: string) => void,
) {
  const marks = book.marks ?? [];
  const { bindings } = useShortcuts();
  const web = useWebSearch(hint);
  const [active, setActive] = useState(0);
  const [quick, setQuick] = useState(false);
  const [popup, setPopup] = useState<{
    mark: Mark;
    left: number;
    top: number;
    below: boolean;
    define: boolean;
  }>();
  useEffect(() => {
    function outside(e: Event) {
      if (
        !(e.target instanceof Element) ||
        !e.target.closest(".selection-stack")
      )
        setPopup(undefined);
    }
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", outside);
    };
  }, []);
  const [edit, setEdit] = useState<Mark>();
  const past = useRef<Mark[][]>([]);
  const future = useRef<Mark[][]>([]);
  const find = (item: Mark) => marks.find((m) => keyOf(m) === keyOf(item));
  function dismiss() {
    setEdit(undefined);
    setPopup(undefined);
    viewer.current?.renderer
      .getContents()[0]
      ?.doc.getSelection()
      ?.removeAllRanges();
  }
  function apply(next: Mark[]) {
    const view = viewer.current;
    if (!view) return;
    const visible = view.renderer.getContents()[0]?.index;
    const drawn = (m: Mark) => m.kind !== "bookmark" && m.index === visible;
    const remaining = new Set(next),
      previous = new Set(marks);
    const fail = () =>
      hint("Could not update the overlay. Reopen the book to retry.");
    for (const m of marks)
      if (drawn(m) && !remaining.has(m))
        void view.deleteAnnotation(m).catch(fail);
    for (const m of next)
      if (drawn(m) && !previous.has(m)) void view.addAnnotation(m).catch(fail);
    save(next);
    dismiss();
    hint("");
  }
  function commit(item: Mark, remove = false) {
    const next = marks.filter((m) => keyOf(m) !== keyOf(item));
    if (!remove) next.push(item);
    past.current.push(marks);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    apply(next);
  }
  function undo() {
    if (!past.current.length && !marks.length) return;
    future.current.push(marks);
    apply(past.current.pop() ?? marks.slice(0, -1));
  }
  function redo() {
    const next = future.current.pop();
    if (next) {
      past.current.push(marks);
      apply(next);
    }
  }
  function selection() {
    const view = viewer.current;
    const entry = view?.renderer.getContents()[0];
    const sel = entry?.doc.getSelection();
    if (!view || !entry || !sel?.toString().trim()) return;
    const range = sel.getRangeAt(0);
    const mark: Mark = {
      index: entry.index,
      value: view.getCFI(entry.index, range),
      quote: sel.toString(),
      kind: "highlight",
      color: active,
      chapter,
      created: Date.now(),
    };
    return { mark: find(mark) ?? mark, range };
  }
  function markAs(kind: Kind = "highlight", color = active) {
    const item = popup?.mark ?? selection()?.mark;
    if (!item) {
      hint("Select text in the book first.");
      return;
    }
    setActive(color);
    commit({ ...item, kind, color });
  }
  function bookmark() {
    const entry = viewer.current?.renderer.getContents()[0];
    if (!entry || !book.location) return;
    const item: Mark = {
      index: entry.index,
      kind: "bookmark",
      chapter,
      quote: chapter || `Section ${entry.index + 1}`,
      value: book.location,
      created: Date.now(),
      color: active,
    };
    const existing = find(item);
    if (existing) setEdit(existing);
    else {
      commit(item);
      hint("Bookmark saved in Annotations.");
    }
  }
  const onSelection = useEffectEvent((released: boolean, define = false) => {
    if (edit) return;
    const result = selection();
    if (!result) {
      setPopup(undefined);
      return;
    }
    const { mark, range } = result;
    if (quick && released) {
      if (!find(mark)) commit(mark);
      else dismiss();
      return;
    }
    const frame =
      range.startContainer.ownerDocument?.defaultView?.frameElement?.getBoundingClientRect();
    const pages = viewer.current?.getBoundingClientRect();
    if (!frame || !pages) return;
    // A selection can span lines, inline elements and offscreen page columns.
    let top = pages.bottom;
    let bottom = pages.top;
    let left = pages.right;
    let right = pages.left;
    for (const rect of range.getClientRects()) {
      const x1 = Math.max(pages.left, frame.left + rect.left);
      const x2 = Math.min(pages.right, frame.left + rect.right);
      const y1 = Math.max(pages.top, frame.top + rect.top);
      const y2 = Math.min(pages.bottom, frame.top + rect.bottom);
      if (x1 >= x2 || y1 >= y2) continue;
      top = Math.min(top, y1);
      bottom = Math.max(bottom, y2);
      left = Math.min(left, x1);
      right = Math.max(right, x2);
    }
    if (bottom <= top) {
      setPopup(undefined);
      return;
    }
    const below = innerHeight - bottom >= top;
    setPopup((previous) => ({
      mark,
      below,
      define:
        !!singleWord(mark.quote) &&
        (define || (previous?.mark.value === mark.value && previous.define)),
      left: Math.max(265, Math.min(innerWidth - 265, (left + right) / 2)),
      top: below
        ? Math.min(innerHeight - 52, bottom + 8)
        : Math.max(52, top - 8),
    }));
  });
  const onClick = useEffectEvent((value: string) => {
    const item = marks.find((m) => m.kind !== "bookmark" && m.value === value);
    if (item && !selection()) setEdit(item);
  });
  const draw = useEffectEvent(
    ({
      annotation,
      draw,
    }: {
      annotation: Mark;
      draw: (method: unknown, options: { color: string }) => void;
    }) => {
      if (annotation.kind !== "bookmark")
        draw(Overlayer[annotation.kind ?? "highlight"], {
          color: palette[annotation.color ?? 0].hex,
        });
    },
  );
  const keys = useEffectEvent((e: KeyboardEvent, action?: Action) => {
    if (e.key === "Escape" && popup && !edit) {
      dismiss();
      return true;
    }
    if (
      edit ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLInputElement
    )
      return true;
    if (!ready || !action) return false;
    const color = highlights.indexOf(action);
    if (color >= 0) markAs("highlight", color);
    else if (action === "undo") undo();
    else if (action === "redo" || action === "redoAlt") redo();
    else if (action === "bookmark") {
      if (!e.repeat) bookmark();
    } else return false;
    e.preventDefault();
    return true;
  });
  function bind(doc: Document, options: AddEventListenerOptions) {
    doc.addEventListener("selectionchange", () => onSelection(false), options);
    let secondClick = false;
    doc.addEventListener(
      "mousedown",
      (e) => {
        secondClick = e.detail === 2;
      },
      options,
    );
    doc.addEventListener(
      "pointerup",
      () => {
        onSelection(!secondClick);
        secondClick = false;
      },
      options,
    );
    doc.addEventListener("dblclick", () => onSelection(false, true), options);
  }
  const tools = (
    <>
      <button
        title="Highlight"
        aria-label="Highlight"
        disabled={!ready}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => markAs()}
      >
        <Highlighter style={{ color: palette[active].hex }} />
      </button>
      <button
        title="Highlight on selection"
        aria-pressed={quick}
        onClick={() => setQuick(!quick)}
      >
        <PenLine />
      </button>
      <button
        title={keyHint("Bookmark", bindings.bookmark)}
        disabled={!ready}
        onClick={bookmark}
      >
        <Bookmark />
      </button>
      <button
        title={keyHint("Undo last highlight", bindings.undo)}
        disabled={!ready || (!marks.length && !past.current.length)}
        onClick={undo}
      >
        <Undo2 />
      </button>
      <button
        title={keyHint("Redo", bindings.redo, bindings.redoAlt)}
        disabled={!ready || !future.current.length}
        onClick={redo}
      >
        <Redo2 />
      </button>
    </>
  );
  const overlay = (
    <>
      {web.dialog}
      {popup && !edit && (
        <div
          className="selection-stack"
          data-below={popup.below}
          style={{ left: popup.left, top: popup.top }}
        >
          {popup.define && (
            <section
              className="word-card"
              aria-label="Word definition"
              tabIndex={0}
              style={{
                maxHeight: Math.min(
                  300,
                  (popup.below ? innerHeight - popup.top : popup.top) - 72,
                ),
              }}
              onMouseDown={(e) => e.preventDefault()}
            >
              <Definition
                key={popup.mark.value}
                query={popup.mark.quote}
                book={book.title}
              />
            </section>
          )}
          <div
            className="selection tools"
            role="toolbar"
            aria-label="Selected text"
            onMouseDown={(e) => e.preventDefault()}
          >
            <Swatches
              palette={palette}
              choose={(i) => markAs("highlight", i)}
            />
            <button title="Underline" onClick={() => markAs("underline")}>
              <Underline />
            </button>
            <button
              title="Strikethrough"
              onClick={() => markAs("strikethrough")}
            >
              <Strikethrough />
            </button>
            <button title="Note" onClick={() => setEdit(popup.mark)}>
              <StickyNote />
            </button>
            <button
              title="Define"
              aria-expanded={popup.define}
              onClick={() => {
                if (singleWord(popup.mark.quote)) {
                  setPopup({ ...popup, define: !popup.define });
                  return;
                }
                openTool("dictionary", popup.mark.quote);
                dismiss();
              }}
            >
              <BookA />
            </button>
            <button
              title="Read selection aloud"
              onClick={() => {
                openTool("speech", popup.mark.quote);
                dismiss();
              }}
            >
              <Volume2 />
            </button>
            <button
              title="Search web"
              aria-label="Search web"
              aria-description="Search the selected text in your browser"
              onClick={() => web.search(popup.mark.quote)}
            >
              <Globe />
            </button>
            <button
              title="Copy"
              onClick={() =>
                navigator.clipboard.writeText(popup.mark.quote).then(
                  () => {
                    dismiss();
                    hint("Copied.");
                  },
                  () => hint("Copy failed. Try Ctrl+C."),
                )
              }
            >
              <Copy />
            </button>
          </div>
        </div>
      )}
      {edit && (
        <Editor
          mark={edit}
          palette={palette}
          save={commit}
          remove={find(edit) ? () => commit(edit, true) : undefined}
          close={dismiss}
        />
      )}
    </>
  );
  return {
    searchPreference: web.preference,
    tools,
    overlay,
    keys,
    bind,
    draw,
    onClick,
    resetPreferences() {
      setActive(0);
      setQuick(false);
      dismiss();
    },
    hide: () => setPopup(undefined),
  };
}
