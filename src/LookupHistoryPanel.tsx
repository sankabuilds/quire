import { useEffect, useState } from "react";
import { Download, History } from "lucide-react";
import { exportText } from "./exportText";
import {
  clearLookups,
  historyChanged,
  lookupCsv,
  readLookups,
  type Lookup,
} from "./lookupHistory";

export function LookupHistory() {
  const [enabled, setEnabled] = useState(!!localStorage.lookupRecording);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Lookup[]>();
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(25);

  useEffect(() => {
    if (!open) return;
    let current = 0;
    function refresh() {
      const request = ++current;
      readLookups().then(
        (items) => {
          if (current === request) setRows(items);
        },
        () => {
          if (current === request)
            setStatus("Could not load dictionary history.");
        },
      );
    }
    refresh();
    window.addEventListener(historyChanged, refresh);
    return () => {
      current++;
      window.removeEventListener(historyChanged, refresh);
    };
  }, [open]);

  async function run(action: "csv" | "json" | "clear") {
    if (!rows?.length || busy) return;
    setBusy(true);
    setStatus("");
    try {
      if (action === "clear") {
        // Invalidate lookups that were still in flight when clearing began.
        if (localStorage.lookupRecording)
          localStorage.lookupRecording = crypto.randomUUID();
        await clearLookups();
        setConfirm(false);
        setLimit(25);
        setStatus("Dictionary history cleared.");
      } else {
        const data =
          action === "csv" ? lookupCsv(rows) : JSON.stringify(rows, null, 2);
        if (await exportText("dictionary history", action, data))
          setStatus(
            `Exported ${rows.length} ${rows.length === 1 ? "lookup" : "lookups"}.`,
          );
      }
    } catch {
      setStatus(
        `Could not ${action === "clear" ? "clear" : "export"} dictionary history.`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lookup-history">
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            const on = event.target.checked;
            if (on) localStorage.lookupRecording = crypto.randomUUID();
            else localStorage.removeItem("lookupRecording");
            setEnabled(on);
          }}
        />
        Save dictionary lookups on this device
      </label>
      <p>
        Saves words, book titles and lookup times separately from library
        backups. For typed words, press Enter or choose Look up to save.
      </p>
      <button
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setConfirm(false);
          setStatus("");
          setRows(undefined);
          setLimit(25);
        }}
      >
        <History /> {open ? "Hide lookup history" : "View lookup history"}
      </button>
      {open && (
        <>
          {rows &&
            (rows.length ? (
              <>
                <div className="tools">
                  <strong>
                    {rows.length} {rows.length === 1 ? "lookup" : "lookups"}
                  </strong>
                  <button disabled={busy} onClick={() => run("csv")}>
                    <Download /> Export CSV
                  </button>
                  <button disabled={busy} onClick={() => run("json")}>
                    <Download /> Export JSON
                  </button>
                  <button disabled={busy} onClick={() => setConfirm(true)}>
                    Clear history
                  </button>
                </div>
                {confirm && (
                  <div className="tools">
                    Delete all saved lookups across books?
                    <button disabled={busy} onClick={() => setConfirm(false)}>
                      Cancel
                    </button>
                    <button disabled={busy} onClick={() => run("clear")}>
                      Delete all lookups
                    </button>
                  </div>
                )}
                <ol aria-label="Saved lookups">
                  {rows.slice(0, limit).map((row, i) => (
                    <li key={i}>
                      <strong>{row.word}</strong>
                      <small>
                        {row.book} · {new Date(row.lookedUpAt).toLocaleString()}
                      </small>
                    </li>
                  ))}
                </ol>
                {limit < rows.length && (
                  <button onClick={() => setLimit(limit + 25)}>
                    Show more lookups
                  </button>
                )}
              </>
            ) : (
              <p>No saved lookups yet.</p>
            ))}
          <div role="status">{status}</div>
        </>
      )}
    </div>
  );
}
