import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Definition } from "./Definition";
import { LookupHistory } from "./LookupHistoryPanel";

export function Dictionary({
  initial,
  book,
  close,
}: {
  initial: string;
  book: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState(initial.trim().slice(0, 80));
  const [submitted, setSubmitted] = useState(query);
  const [preview, setPreview] = useState(false);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="editor dictionary"
      onClose={close}
      aria-label="Dictionary"
    >
      <button title="Close dictionary" onClick={close}>
        <X />
      </button>
      <h2>Dictionary</h2>
      <form
        className="lookup-search"
        onSubmit={(e) => {
          e.preventDefault();
          setPreview(false);
          setRequest((n) => n + 1);
          setSubmitted(query);
        }}
      >
        <input
          autoFocus
          type="search"
          aria-label="English word"
          placeholder="Enter an English word"
          required
          maxLength={80}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPreview(true);
            setSubmitted(
              localStorage.onlineDictionary === "on" ? "" : e.target.value,
            );
          }}
        />
        <button className="primary" type="submit">
          Look up
        </button>
      </form>
      <Definition
        key={request}
        query={submitted}
        book={book}
        preview={preview}
      />
      <LookupHistory />
    </dialog>
  );
}

export function Speech({
  source,
  close,
}: {
  source: { text: string; selection: boolean };
  close: () => void;
}) {
  const synth = window.speechSynthesis;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [uri, setUri] = useState(localStorage.speechVoice ?? "");
  const [rate, setRate] = useState(Number(localStorage.speechRate) || 1);
  const [status, setStatus] = useState<
    "Ready" | "Playing" | "Paused" | "Finished" | "Speech failed"
  >("Ready");
  const active = useRef<SpeechSynthesisUtterance | null>(null);
  const voice = voices.find((v) => v.voiceURI === uri) ?? voices[0];
  const busy = status === "Playing" || status === "Paused";
  useEffect(() => {
    if (!synth) return;
    const refresh = () =>
      setVoices(synth.getVoices().filter((v) => v.localService));
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => synth.removeEventListener("voiceschanged", refresh);
  }, [synth]);
  useEffect(() => {
    setStatus("Ready");
    return () => {
      if (active.current) {
        active.current = null;
        synth.cancel();
      }
    };
  }, [source, synth]);

  function play() {
    if (!voice?.localService) return;
    localStorage.speechVoice = voice.voiceURI;
    localStorage.speechRate = String(rate);
    let remaining = source.text.trim();
    function next() {
      if (!remaining) {
        active.current = null;
        setStatus("Finished");
        return;
      }
      // Short utterances avoid engine length limits on long chapters.
      const end =
        remaining.length <= 220
          ? remaining.length
          : remaining.slice(0, 220).match(/^.{1,219}(?=\s)/su)?.[0].length ||
            220;
      const utterance = new SpeechSynthesisUtterance(remaining.slice(0, end));
      remaining = remaining.slice(end).trimStart();
      active.current = utterance;
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = rate;
      utterance.onend = () => {
        if (active.current === utterance) next();
      };
      utterance.onerror = () => {
        if (active.current !== utterance) return;
        active.current = null;
        setStatus("Speech failed");
      };
      synth.speak(utterance);
    }
    setStatus("Playing");
    synth.resume();
    next();
  }
  return (
    <section className="editor speech" aria-label="Read aloud">
      <button title="Close read aloud" onClick={close}>
        <X />
      </button>
      <h2>Read {source.selection ? "selection" : "chapter"} aloud</h2>
      {!source.text.trim() ? (
        <p>No text available.</p>
      ) : !voice && !busy ? (
        <p>
          No local voices available. Check installed speech languages on this
          device.
        </p>
      ) : (
        <>
          <select
            aria-label="Local voice"
            disabled={busy}
            value={voice?.voiceURI}
            onChange={(e) => setUri(e.target.value)}
          >
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} · {v.lang}
              </option>
            ))}
          </select>
          <div className="tools">
            <select
              aria-label="Speech speed"
              disabled={busy}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
            {!busy ? (
              <button className="primary" onClick={play}>
                Play
              </button>
            ) : (
              <>
                <button
                  onClick={() => {
                    if (status === "Playing") {
                      synth.pause();
                      setStatus("Paused");
                    } else {
                      synth.resume();
                      setStatus("Playing");
                    }
                  }}
                >
                  {status === "Playing" ? "Pause" : "Resume"}
                </button>
                <button
                  onClick={() => {
                    active.current = null;
                    synth.cancel();
                    setStatus("Ready");
                  }}
                >
                  Stop
                </button>
              </>
            )}
            <small aria-live="polite">{status}</small>
          </div>
        </>
      )}
    </section>
  );
}
