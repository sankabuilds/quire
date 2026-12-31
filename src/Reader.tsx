import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { trackReading } from "./readingTime";
import { Dictionary, Speech } from "./ReadingTools";
import { hint as keyHint, shortcutFor, useShortcuts } from "./shortcuts";
import {
  ArrowLeft,
  BookA,
  Volume2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  SlidersHorizontal,
  PanelTop,
  RotateCcw,
  List,
  Minus,
  Plus,
  BookOpen,
  FileText,
  ChevronsUpDown,
  Check,
  X,
} from "lucide-react";
import { View } from "foliate-js/view.js";
import { useAnnotations } from "./useAnnotations";
import { defaults, type Palette } from "./Annotations";
import type { Toc, EPUB } from "foliate-js/epub.js";
import { parseBook } from "./epub";
import { read, type Book, type Reading } from "./books";

function hasLinks(items: Toc[]): boolean {
  return items.some((item) => item.href || hasLinks(item.subitems ?? []));
}

function Contents({
  title,
  items,
  current,
  ready,
  navigate,
  close,
}: {
  title: string;
  items: Toc[];
  current?: Toc;
  ready: boolean;
  navigate: (href: string) => void;
  close: () => void;
}) {
  const active = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    (active.current ?? dismiss.current)?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: "center" });
  }, [current, items]);

  function entries(nodes: Toc[]) {
    return (
      <ol>
        {nodes.map((item, index) => {
          const { href, label, subitems } = item;
          return (
            <li
              key={index}
              className={subitems?.length ? "toc-group" : undefined}
            >
              {href ? (
                <button
                  ref={item === current ? active : undefined}
                  aria-current={item === current ? "location" : undefined}
                  disabled={!ready}
                  onClick={() => navigate(href)}
                >
                  {label || href}
                </button>
              ) : label ? (
                <span>{label}</span>
              ) : null}
              {subitems?.length ? entries(subitems) : null}
            </li>
          );
        })}
      </ol>
    );
  }
  return (
    <section className="contents toc" aria-labelledby="toc-title">
      <div className="toc-heading">
        <h2 id="toc-title">Contents</h2>
        <button ref={dismiss} title="Close contents" onClick={close}>
          <X />
        </button>
        <p title={title}>{title}</p>
      </div>
      {entries(items)}
    </section>
  );
}
const defaultReader = { font: "Literata", size: 20, mode: "Single" };
const layouts = [
  { value: "Single", label: "One page", Icon: FileText },
  { value: "Spread", label: "Two pages", Icon: BookOpen },
  { value: "Scroll", label: "Continuous scroll", Icon: ChevronsUpDown },
];
const initial = {
  margin: 44,
  line: 1.7,
  theme: "System",
  width: 800,
  spreadWidth: 620,
  autoHide: false,
};
function columnKey(mode: string) {
  return mode === "Spread" ? "spreadWidth" : "width";
}
function style(
  view: View,
  font: string,
  size: number,
  mode: string,
  settings: typeof initial,
) {
  const renderer = view.renderer;
  const theme = getComputedStyle(view);
  const faces = Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter(
      (rule) =>
        rule instanceof CSSFontFaceRule &&
        rule.cssText.includes(`${font} Variable`),
    )
    .map((rule) =>
      rule.cssText.replace(
        /url\("([^"]+)"\)/g,
        (_, path) => `url("${new URL(path, location.href)}")`,
      ),
    )
    .join("\n");
  // Each paginator attribute change triggers a reflow.
  const layout = {
    "max-column-count": mode === "Spread" ? "2" : "1",
    margin: `${settings.margin}px`,
    gap: `${settings.margin / 6}%`,
    "max-inline-size": `${settings[columnKey(mode)]}px`,
    flow: mode === "Scroll" ? "scrolled" : "paginated",
  };
  for (const [name, value] of Object.entries(layout))
    if (renderer.getAttribute(name) !== value)
      renderer.setAttribute(name, value);
  renderer.setStyles(`${faces}
    html,body { background:${theme.getPropertyValue("--paper")} !important; font-size:${size}px !important }
    body,body * {color:${theme.getPropertyValue("--ink")} !important; font-family:"${font} Variable",serif !important}
    body,p,li {line-height:${settings.line} !important}
    p,li,blockquote {
      text-wrap-style:pretty;
      hyphens:none !important;
      word-break:normal !important;
      overflow-wrap:break-word !important;
    }
    p + p {margin-block-start:1em !important}
    p,li {font-size:1rem !important}
    a {text-decoration:underline}
    pre,code {font-family:monospace !important}
  `);
}

export default function Reader({
  full,
  toggleFullscreen,
  book,
  close,
  update,
  palette,
  customize,
}: {
  full: boolean;
  toggleFullscreen: () => Promise<void>;
  book: Book;
  close: () => void;
  update: (book: Book) => void;
  palette: Palette;
  customize: (next: Palette) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<View | null>(null);
  const latest = useRef(book);
  const [state, setState] = useState(book);
  const [toc, setToc] = useState<Toc[]>([]);
  const [currentChapter, setCurrentChapter] = useState<Toc>();
  const chapter = currentChapter?.label ?? "";
  const contentsButton = useRef<HTMLButtonElement>(null);
  const [show, setShow] = useState(false);
  function closeContents() {
    setShow(false);
    contentsButton.current?.focus();
  }
  const [hint, setHint] = useState("Opening…");
  const [ready, setReady] = useState(false);
  const [word, setWord] = useState<string>();
  const [speech, setSpeech] = useState<{ text: string; selection: boolean }>();
  useEffect(() => {
    if (!ready || !hint) return;
    const timer = setTimeout(() => setHint(""), 3000);
    return () => clearTimeout(timer);
  }, [ready, hint]);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const [font, setFont] = useState(localStorage.font ?? defaultReader.font);
  const [size, setSize] = useState(
    Number(localStorage.size ?? defaultReader.size),
  );
  const [mode, setMode] = useState(localStorage.layout ?? defaultReader.mode);
  const [settings, setSettings] = useState<typeof initial>(() => ({
    ...initial,
    ...JSON.parse(localStorage.readingStyle ?? "{}"),
  }));
  const widthKey = columnKey(mode);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const typeButton = useRef<HTMLButtonElement>(null);
  const [hovering, setHovering] = useState(false);
  const [idle, setIdle] = useState(false);
  const [wake, setWake] = useState(0);
  function reveal() {
    setIdle(false);
    setWake((n) => n + 1);
  }
  const pinned = hovering || typeOpen || show || optionsOpen || !ready;
  useEffect(() => {
    setIdle(false);
    if (!settings.autoHide || pinned || collapsed) return;
    const timer = setTimeout(() => setIdle(true), 2200);
    return () => clearTimeout(timer);
  }, [settings.autoHide, pinned, collapsed, wake]);
  useEffect(() => {
    if (!typeOpen) return;
    function outside(e: Event) {
      if (!(e.target instanceof Element) || !e.target.closest(".typography"))
        setTypeOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [typeOpen]);
  const escape = useEffectEvent(() => {
    if (speech) setSpeech(undefined);
    else if (typeOpen) {
      setTypeOpen(false);
      typeButton.current?.focus();
    } else if (optionsOpen) setOptionsOpen(false);
    else if (show) closeContents();
    else if (full) void toggleFullscreen();
    else close();
  });
  const { bindings } = useShortcuts();
  const [percent, setPercent] = useState(0);
  const annotations = useAnnotations(
    viewer,
    state,
    chapter,
    palette,
    ready,
    (marks) => change({ marks }),
    setHint,
    (tool, text) => {
      if (tool === "dictionary") setWord(text);
      else setSpeech({ text, selection: true });
    },
  );
  function resetPreferences() {
    setFont(defaultReader.font);
    setSize(defaultReader.size);
    setMode(defaultReader.mode);
    setSettings(initial);
    customize(defaults);
    annotations.resetPreferences();
    resetDialog.current?.close();
    setHint("Reading preferences restored.");
  }
  useEffect(() => {
    const view = viewer.current;
    if (!view) return;
    for (const mark of latest.current.marks ?? [])
      if (mark.kind !== "bookmark")
        void view
          .addAnnotation(mark)
          .catch(() => setHint("Could not refresh color."));
  }, [palette]);
  function change(patch: Reading) {
    latest.current = { ...latest.current, ...patch };
    setState(latest.current);
    update(latest.current);
  }
  useEffect(() => {
    localStorage.size = String(size);
    localStorage.font = font;
    localStorage.layout = mode;
    localStorage.readingStyle = JSON.stringify(settings);
    if (ready && viewer.current)
      style(viewer.current, font, size, mode, settings);
  }, [font, size, mode, ready, settings]);

  useEffect(() => {
    let disposed = false;
    let epub: EPUB | undefined;
    const view = new View();
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const tracking =
      localStorage.readingHistory === "off"
        ? undefined
        : trackReading(() => latest.current, change, controller.signal);
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      const action = shortcutFor(e, bindings);
      if (action === "fullscreen") {
        e.preventDefault();
        if (!e.repeat) void toggleFullscreen();
        return;
      }
      if (annotations.keys(e, action)) return;
      if (e.key === "Escape") {
        escape();
        return;
      }
      if (!view.renderer) return;
      if (
        action === "next" ||
        action === "nextAlt" ||
        action === "previous" ||
        action === "previousAlt"
      ) {
        e.preventDefault();
        if (action === "next" || action === "nextAlt") void view.next();
        else void view.prev();
      }
    }
    async function start() {
      const file = await read(book.id);
      if (disposed) return;
      epub = await parseBook(file);
      if (disposed) {
        epub.destroy();
        return;
      }
      // Foliate reports the original TOC item on relocation, even for
      // repeated labels. Give it the same fallback entries as the panel.
      if (!epub.toc || !hasLinks(epub.toc))
        epub.toc = epub.sections.map((s, i) => ({
          href: s.id,
          label: `Section ${i + 1}`,
        }));
      setToc(epub.toc);
      host.current!.append(view);
      view.addEventListener("external-link", (e) => e.preventDefault());
      view.addEventListener("draw-annotation", (e) =>
        annotations.draw((e as CustomEvent).detail),
      );
      view.addEventListener("show-annotation", (e) =>
        annotations.onClick((e as CustomEvent).detail.value),
      );
      view.addEventListener("create-overlay", (e) => {
        const { index } = (e as CustomEvent).detail;
        for (const mark of latest.current.marks ?? [])
          if (mark.index === index && mark.kind !== "bookmark")
            void view
              .addAnnotation(mark)
              .catch(() => setHint("A highlight could not be restored."));
      });
      view.addEventListener("relocate", (e) => {
        if (disposed) return;
        annotations.hide();
        const { cfi, fraction, tocItem } = (e as CustomEvent).detail;
        setCurrentChapter(tocItem);
        // Layout changes can briefly leave Foliate without a valid fraction.
        const progress = Number.isFinite(fraction)
          ? Math.min(1, Math.max(0, fraction))
          : latest.current.progress;
        if (
          cfi &&
          (cfi !== latest.current.location ||
            progress !== latest.current.progress)
        )
          change({ location: cfi, progress });
      });
      view.addEventListener("load", (e) => {
        setSpeech(undefined);
        annotations.hide();
        setHint("");
        const doc: Document = (e as CustomEvent).detail.doc;
        annotations.bind(doc, options);
        tracking?.bind(doc);
        doc.addEventListener("pointerdown", () => setTypeOpen(false), options);
        doc.addEventListener("keydown", keys, options);
        doc.addEventListener("wheel", wheel, { ...options, passive: false });
      });
      await view.open(epub);
      if (disposed) return;
      viewer.current = view;
      view.renderer.addEventListener("relocate", (e) => {
        const { fraction, size } = (e as CustomEvent).detail;
        const r = view.renderer;
        const value =
          r.getAttribute("flow") === "scrolled"
            ? r.end / r.viewSize
            : fraction + size;
        setPercent(Math.max(0, Math.min(100, Math.round(100 * value) || 0)));
      });
      style(view, font, size, mode, settings);
      await view.init({ lastLocation: book.location });
      if (disposed) return;
      if (!view.renderer.getContents().length)
        throw Error("This chapter could not be displayed.");
      setReady(true);
      tracking?.start();
      setHint("");
    }
    let lastTurn = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || !view.renderer?.getContents().length || !e.deltaY)
        return;
      const r = view.renderer;
      if (
        r.getAttribute("flow") === "scrolled" &&
        (e.deltaY > 0 ? r.end < r.viewSize - 2 : r.start > 1)
      )
        return;
      e.preventDefault();
      if (Date.now() - lastTurn < 350) return;
      lastTurn = Date.now();
      if (e.deltaY > 0) void view.next();
      else void view.prev();
    }
    window.addEventListener("keydown", keys, options);
    host.current!.addEventListener("wheel", wheel, {
      ...options,
      passive: false,
    });
    void start().catch((e) => {
      if (!disposed) setHint(String(e));
    });
    return () => {
      disposed = true;
      controller.abort();
      viewer.current = null;
      if (view.renderer?.getContents().length) view.close();
      view.remove();
      epub?.destroy();
    };
  }, [book.id]);

  const marks = (state.marks ?? []).filter((m) => m.kind !== "bookmark");
  const bookPercent = Math.round((state.progress || 0) * 100);
  return (
    <div className="reader" data-auto-hide={settings.autoHide}>
      <nav
        hidden={collapsed}
        aria-label="Reading toolbar"
        data-idle={idle && !pinned}
        onPointerEnter={() => setHovering(true)}
        onPointerLeave={() => setHovering(false)}
      >
        <div className="reader-group">
          <button onClick={close}>
            <ArrowLeft />
            Back
          </button>
          <button
            title="Contents"
            ref={contentsButton}
            aria-pressed={show}
            onClick={() => {
              setShow(!show);
              setOptionsOpen(false);
            }}
          >
            <List />
          </button>
          <span className="reading-title" title={book.title}>
            {book.title}
          </span>
        </div>
        <div className="reader-group">
          <div role="group" aria-label="Layout" className="layout-switch">
            {layouts.map(({ value, label, Icon }) => (
              <button
                key={value}
                title={label}
                aria-label={label}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div className="typography">
            <button
              ref={typeButton}
              className="type-toggle"
              title="Typography"
              aria-label="Typography"
              aria-expanded={typeOpen}
              aria-controls={typeOpen ? "type-panel" : undefined}
              onClick={() => {
                setShow(false);
                setOptionsOpen(false);
                setTypeOpen(!typeOpen);
              }}
            >
              Aa
            </button>
            {typeOpen && (
              <section id="type-panel" aria-label="Typography settings">
                <small>Typeface</small>
                {["Literata", "Source Serif 4", "Inter"].map((name) => (
                  <button
                    className="font-choice"
                    key={name}
                    aria-pressed={name === font}
                    onClick={() => setFont(name)}
                    style={{ fontFamily: `"${name} Variable", serif` }}
                  >
                    {name}
                    {name === font && <Check />}
                  </button>
                ))}
                <div className="size-controls">
                  <small>Size</small>
                  <button
                    title="Smaller text"
                    disabled={size <= 14}
                    onClick={() => setSize(size - 2)}
                  >
                    <Minus />
                  </button>
                  <output aria-label="Text size">{size} px</output>
                  <button
                    title="Larger text"
                    disabled={size >= 32}
                    onClick={() => setSize(size + 2)}
                  >
                    <Plus />
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
        <div className="reader-group reader-actions">
          {annotations.tools}
          <span className="toolbar-divider" aria-hidden="true" />
          <button
            title="Reading preferences"
            aria-pressed={optionsOpen}
            onClick={() => {
              setOptionsOpen(!optionsOpen);
              setShow(false);
            }}
          >
            <SlidersHorizontal />
          </button>
          <button
            title={keyHint("Toggle fullscreen", bindings.fullscreen)}
            aria-label="Toggle fullscreen"
            aria-pressed={full}
            onClick={toggleFullscreen}
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </nav>
      {settings.autoHide && !collapsed && idle && !pinned && (
        <div
          className="reveal-edge"
          onPointerEnter={reveal}
          onPointerDown={reveal}
        />
      )}
      <div className="pages" data-paper={settings.theme} ref={host} />
      {annotations.overlay}
      {word !== undefined && (
        <Dictionary
          initial={word}
          book={book.title}
          close={() => setWord(undefined)}
        />
      )}
      {speech && <Speech source={speech} close={() => setSpeech(undefined)} />}
      <dialog
        ref={resetDialog}
        className="editor"
        aria-labelledby="reset-title"
      >
        <h2 id="reset-title">Reset reading preferences?</h2>
        <p>
          This restores the default font, layout, paper, spacing, widths and
          highlight settings, including category names and colors, across all
          books.
        </p>
        <p>Your books, reading progress and annotations will be kept.</p>
        <div className="tools">
          <button autoFocus onClick={() => resetDialog.current?.close()}>
            Cancel
          </button>
          <button className="primary" onClick={resetPreferences}>
            Restore defaults
          </button>
        </div>
      </dialog>
      {optionsOpen && (
        <section className="contents preferences">
          <h2>Reading preferences</h2>
          {annotations.searchPreference}
          <label className="auto-hide">
            Auto-hide toolbar
            <input
              type="checkbox"
              checked={settings.autoHide}
              onChange={(e) =>
                setSettings({ ...settings, autoHide: e.target.checked })
              }
            />
          </label>
          {settings.autoHide && (
            <p className="reveal-tip">
              Move to the top edge or use the footer button to show the toolbar.
            </p>
          )}
          <label className="paper-setting">
            Paper
            <select
              value={settings.theme}
              onChange={(e) =>
                setSettings({ ...settings, theme: e.target.value })
              }
            >
              {["System", "Sepia", "Night", "White"].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
          <div className="range-setting width-setting">
            <label htmlFor="paragraph-width">
              Paragraph width <span>{settings[widthKey]} px</span>
            </label>
            <input
              id="paragraph-width"
              type="range"
              min="320"
              max={mode === "Spread" ? 680 : 1280}
              step="20"
              value={settings[widthKey]}
              onChange={(e) =>
                setSettings({ ...settings, [widthKey]: Number(e.target.value) })
              }
            />
            <div>
              <span>
                {mode === "Spread" ? "Per page" : "One page & scroll"}
              </span>
              <button
                disabled={settings[widthKey] === initial[widthKey]}
                onClick={() =>
                  setSettings({ ...settings, [widthKey]: initial[widthKey] })
                }
              >
                Reset width
              </button>
            </div>
          </div>
          <div className="range-setting">
            <label htmlFor="page-margins">
              Margins <span>{settings.margin} px</span>
            </label>
            <input
              id="page-margins"
              type="range"
              min="18"
              max="78"
              step="2"
              value={settings.margin}
              onChange={(e) =>
                setSettings({ ...settings, margin: Number(e.target.value) })
              }
            />
          </div>
          <div className="range-setting">
            <label htmlFor="line-spacing">
              Line spacing <span>{settings.line.toFixed(1)}</span>
            </label>
            <input
              id="line-spacing"
              type="range"
              min="1.2"
              max="2.4"
              step=".1"
              value={settings.line}
              onChange={(e) =>
                setSettings({ ...settings, line: Number(e.target.value) })
              }
            />
          </div>
          <h2>Categories</h2>
          {palette.map((c, i) => (
            <div className="tools" key={i}>
              <input
                type="color"
                aria-label={`Color ${i + 1}`}
                value={c.hex}
                onChange={(e) =>
                  customize(
                    palette.map((item, n) =>
                      n === i ? { ...item, hex: e.target.value } : item,
                    ),
                  )
                }
              />
              <input
                aria-label={`Category ${i + 1}`}
                maxLength={32}
                value={c.name}
                onChange={(e) =>
                  customize(
                    palette.map((item, n) =>
                      n === i ? { ...item, name: e.target.value } : item,
                    ),
                  )
                }
              />
            </div>
          ))}
          <button onClick={() => customize(defaults)}>Reset categories</button>
          <p>Change keyboard shortcuts in Settings from the library sidebar.</p>
          <div className="preference-reset">
            <button
              className="reset-all"
              onClick={() => resetDialog.current?.showModal()}
            >
              <RotateCcw /> Reset all reading preferences
            </button>
          </div>
        </section>
      )}
      {show && (
        <Contents
          title={book.title}
          items={toc}
          current={currentChapter}
          ready={ready}
          close={closeContents}
          navigate={(href) => {
            void viewer.current?.goTo(href);
            closeContents();
          }}
        />
      )}
      <footer>
        <button
          title={collapsed || idle ? "Show toolbar" : "Hide toolbar"}
          onClick={() => {
            setShow(false);
            setOptionsOpen(false);
            setTypeOpen(false);
            setHovering(false);
            if (idle && !collapsed) {
              reveal();
            } else setCollapsed(!collapsed);
          }}
        >
          <PanelTop />
        </button>
        <button
          title={keyHint(
            "Previous page",
            bindings.previous,
            bindings.previousAlt,
          )}
          disabled={!ready}
          onClick={() => viewer.current?.prev()}
        >
          <ChevronLeft />
        </button>
        <div role="status" className="reading-position">
          {hint || (
            <>
              <strong title={chapter || book.title}>
                {chapter || book.title}
              </strong>
              <span>
                Chapter {percent}% · Book {bookPercent}% · {marks.length}{" "}
                {marks.length === 1 ? "highlight" : "highlights"}
              </span>
            </>
          )}
        </div>
        <button
          title={keyHint("Next page", bindings.next, bindings.nextAlt)}
          disabled={!ready}
          onClick={() => viewer.current?.next()}
        >
          <ChevronRight />
        </button>
        <div className="reader-group reader-actions">
          <button title="Dictionary" onClick={() => setWord("")}>
            <BookA />
          </button>
          <button
            title="Read chapter aloud"
            disabled={!ready}
            aria-expanded={!!speech}
            onClick={() => {
              const doc = viewer.current?.renderer.getContents()[0]?.doc;
              setSpeech(
                speech
                  ? undefined
                  : {
                      text: doc?.body.innerText ?? "",
                      selection: false,
                    },
              );
            }}
          >
            <Volume2 />
          </button>
        </div>
      </footer>
    </div>
  );
}
