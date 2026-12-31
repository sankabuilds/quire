import { useEffect, useRef, useState } from "react";
import { saveLookup } from "./lookupHistory";

type Sense = { definition: string; tags?: string[]; examples?: string[] };
type Entry = {
  head?: string;
  partOfSpeech: string;
  pronunciations?: { type: string; text: string }[];
  senses: Sense[];
};
type Result = {
  head: string;
  entries?: Entry[];
  form?: string;
  offline?: string;
};

export function singleWord(text: string) {
  const word = text
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return word.length <= 80 && /^[a-z]+(?:['-][a-z]+)*$/.test(word) ? word : "";
}

async function entriesFor(word: string, signal: AbortSignal): Promise<Entry[]> {
  const response = await fetch(
    `https://freedictionaryapi.com/api/v1/entries/en/${encodeURIComponent(word)}`,
    {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    },
  );
  if (!response.ok) throw Error();
  const { entries } = await response.json();
  if (!Array.isArray(entries)) throw Error();
  // Only render plain strings from the dictionary, never HTML or remote media.
  return entries.flatMap((entry) => {
    if (typeof entry?.partOfSpeech !== "string" || !Array.isArray(entry.senses))
      return [];
    const senses = entry.senses.filter(
      (s: Sense) => typeof s?.definition === "string",
    );
    const pronunciations = entry.pronunciations?.filter(
      (p: { text: string }) => typeof p?.text === "string",
    );
    return senses.length
      ? [{ partOfSpeech: entry.partOfSpeech, pronunciations, senses }]
      : [];
  });
}

async function onlineLookup(
  word: string,
  signal: AbortSignal,
): Promise<Result> {
  const entries = await entriesFor(word, signal);
  if (!entries.length) throw Error();
  // Wiktionary often stores only "plural of …" or "past participle of …".
  // Follow at most one reference, retaining independent meanings of the word.
  for (const entry of entries) {
    for (const sense of entry.senses) {
      if (!sense.tags?.includes("form of")) continue;
      const match = sense.definition.match(/^(.+?) of ([a-z'-]+)\.?$/i);
      const head = singleWord(match?.[2] ?? "");
      if (!head || head === word) continue;
      const base = await entriesFor(head, signal);
      if (!base.length) throw Error();
      const direct = entries
        .map((e) => ({
          ...e,
          head: word,
          senses: e.senses.filter((s) => s !== sense),
        }))
        .filter((e) => e.senses.length);
      const samePart = base.filter(
        (e) => e.partOfSpeech === entry.partOfSpeech,
      );
      return {
        head,
        form: match?.[1],
        entries: [...(samePart.length ? samePart : base), ...direct],
      };
    }
  }
  return { head: word, entries };
}

async function offlineLookup(
  word: string,
  signal: AbortSignal,
): Promise<Result> {
  const response = await fetch(`/dictionary/${word[0]}.json`, { signal });
  if (!response.ok) throw Error();
  const entries = await response.json();
  const stem = word.replace(/(?:ing|ed)$/, "");
  const candidates = [word];
  if (stem !== word)
    candidates.push(stem, stem + "e", stem.replace(/(.)\1$/, "$1"));
  if (/i(es|ed)$/.test(word)) candidates.push(word.slice(0, -3) + "y");
  if (word.endsWith("s")) candidates.push(word.slice(0, -1));
  if (word.endsWith("es")) candidates.push(word.slice(0, -2));
  const head = candidates.find((key) => typeof entries[key] === "string");
  return {
    head: head ?? word,
    offline: head ? entries[head] : undefined,
  };
}

export function Definition({
  query,
  book,
  preview = false,
}: {
  query: string;
  book: string;
  preview?: boolean;
}) {
  const [online, setOnline] = useState(localStorage.onlineDictionary === "on");
  const [result, setResult] = useState<Result>();
  const recorded = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const word = singleWord(query);
  useEffect(() => {
    setResult(undefined);
    setSaveFailed(false);
    if (!word) return;
    const controller = new AbortController();
    const { signal } = controller;
    const recording = localStorage.lookupRecording;
    function show(answer: Result) {
      if (signal.aborted) return;
      setResult(answer);
      if (
        (!answer.entries && !answer.offline) ||
        preview ||
        recorded.current ||
        !recording ||
        recording !== localStorage.lookupRecording
      )
        return;
      // Switching sources in the same popup is still one lookup.
      recorded.current = true;
      void saveLookup({
        word,
        book,
        lookedUpAt: new Date().toISOString(),
      }).catch(() => {
        recorded.current = false;
        if (!signal.aborted) setSaveFailed(true);
      });
    }
    const timer = setTimeout(async () => {
      if (online) {
        try {
          const answer = await onlineLookup(
            word,
            AbortSignal.any([signal, AbortSignal.timeout(5000)]),
          );
          show(answer);
          return;
        } catch {
          if (signal.aborted) return;
        }
      }
      try {
        const answer = await offlineLookup(word, signal);
        show(answer);
      } catch {
        if (!signal.aborted)
          setResult({ head: word, offline: "Dictionary unavailable." });
      }
    }, 100);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [word, online, book, preview]);
  const ipa = result?.entries?.[0].pronunciations?.find(
    (p) => p.type === "ipa",
  )?.text;
  return (
    <div className="definition">
      <label className="lookup-mode">
        <input
          type="checkbox"
          checked={online}
          onChange={(event) => {
            const enabled = event.target.checked;
            localStorage.onlineDictionary = enabled ? "on" : "off";
            setOnline(enabled);
          }}
        />
        {online
          ? "Online dictionary · FreeDictionaryAPI.com"
          : "Send words to FreeDictionaryAPI.com"}
      </label>
      {saveFailed && <small role="alert">Could not save this lookup.</small>}
      <div aria-live="polite">
        {!word ? (
          query.trim() && <p>Enter one English word.</p>
        ) : !result ? (
          <p>Looking up {word}…</p>
        ) : (
          <>
            <strong className="headword">{result.head}</strong>{" "}
            {ipa && <span>{ipa}</span>}
            {word !== result.head && (
              <div className="word-form">
                {word} {result.form && `(${result.form})`}
              </div>
            )}
            {result.entries ? (
              <>
                {result.entries.map((entry, i) => (
                  <div key={i}>
                    <b>
                      {entry.head && `${entry.head} · `}
                      {entry.partOfSpeech}
                    </b>
                    <ol>
                      {entry.senses.map((sense, j) => (
                        <li key={j}>
                          {sense.definition}
                          {typeof sense.examples?.[0] === "string" && (
                            <em>{sense.examples[0]}</em>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
                <div className="lookup-source">
                  <a
                    href={`https://en.wiktionary.org/wiki/${result.head}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Wiktionary
                  </a>
                  {word !== result.head && (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        href={`https://en.wiktionary.org/wiki/${word}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {word}
                      </a>
                    </>
                  )}
                  {" · "}CC BY-SA 4.0
                </div>
              </>
            ) : (
              <>
                <div className="lookup-source">
                  {online && "Online lookup unavailable · "}Webster’s · Offline
                </div>
                <p>
                  {result.offline ?? "No entry found. Try another spelling."}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
