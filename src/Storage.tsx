import { useEffect, useRef, useState } from "react";
import { HardDrive, RefreshCw, Trash2 } from "lucide-react";
import {
  compactLibrary,
  libraryStorage,
  type Book,
  type StorageUsage,
} from "./books";
import { RemoveDialog } from "./BookDetails";

function size(bytes: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return `${bytes.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`;
}

export function Storage({
  books,
  busy,
  remove,
}: {
  books: Book[];
  busy: boolean;
  remove: (items: Book[]) => Promise<void>;
}) {
  const [usage, setUsage] = useState<StorageUsage>();
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState<Book>();
  const confirm = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    setUsage(undefined);
    setError("");
    if (!busy)
      libraryStorage(books).then(
        (next) => {
          if (active) setUsage(next);
        },
        () => {
          if (active) setError("Could not measure library storage.");
        },
      );
    return () => {
      active = false;
    };
  }, [books, busy, revision]);

  async function compact() {
    setWorking(true);
    setStatus("");
    try {
      const saved = await compactLibrary();
      setStatus(
        saved
          ? `Reclaimed ${size(saved)}.`
          : "No additional space was reclaimed.",
      );
      refresh((n) => n + 1);
    } catch (e) {
      setStatus(`Could not compact the library: ${e}`);
    } finally {
      setWorking(false);
      confirm.current?.close();
    }
  }

  const sizes = new Map(usage?.files);
  const sorted = books
    .filter((b) => sizes.has(b.id))
    .sort((a, b) => sizes.get(b.id)! - sizes.get(a.id)!);
  const originals =
    usage?.files.reduce((sum, [, bytes]) => sum + bytes, 0) ?? 0;
  const total = usage?.total;
  const reusable = usage?.reusable ?? 0;
  const other = Math.max(0, (total ?? 0) - originals - reusable);
  const required = (total ?? 0) * 2;
  const low = usage?.available != null && usage.available < required;
  return (
    <section className="storage">
      <header>
        <h2>Storage</h2>
        <button
          disabled={busy || working}
          onClick={() => {
            setStatus("");
            refresh((n) => n + 1);
          }}
        >
          <RefreshCw /> Refresh
        </button>
      </header>
      {!usage && <p role="status">{error || "Measuring library…"}</p>}
      {usage && (
        <>
          <div className="library-count">
            <HardDrive size={17} /> {size(total ?? originals)}{" "}
            {total == null
              ? "of EPUB files in this browser"
              : "in the library database"}
          </div>
          {total != null && (
            <>
              <div className="storage-bar" aria-hidden="true">
                <span style={{ width: `${(100 * originals) / total}%` }} />
                <span style={{ width: `${(100 * other) / total}%` }} />
              </div>
              <dl>
                <div>
                  <dt>Original EPUBs</dt>
                  <dd>{size(originals)}</dd>
                </div>
                <div>
                  <dt>Reading data, covers & database overhead</dt>
                  <dd>{size(other)}</dd>
                </div>
                <div>
                  <dt>Reusable space</dt>
                  <dd>{size(reusable)}</dd>
                </div>
              </dl>
              {usage.available != null && (
                <p>{size(usage.available)} free on the library drive.</p>
              )}
              <p>
                Quire reuses space left by removed books. Compact the library to
                return unused space to your drive.
              </p>
              <button
                className="primary"
                disabled={busy || !reusable || low}
                onClick={() => confirm.current?.showModal()}
              >
                Compact library
              </button>
              {low && !!reusable && (
                <p>
                  Compacting requires {size(required)} of temporary space. Only{" "}
                  {size(usage.available!)} is available.
                </p>
              )}
            </>
          )}
          {!!sorted.length && (
            <details
              open={expanded}
              onToggle={(e) => setExpanded(e.currentTarget.open)}
            >
              <summary>EPUBs by size ({sorted.length})</summary>
              <ul>
                {expanded &&
                  sorted.map((book) => (
                    <li key={book.id}>
                      <div>
                        <strong>{book.title}</strong>
                        <span>
                          {book.author} · {book.marks?.length ?? 0}{" "}
                          {book.marks?.length === 1
                            ? "annotation"
                            : "annotations"}
                        </span>
                      </div>
                      <span>{size(sizes.get(book.id)!)}</span>
                      <button
                        disabled={busy}
                        aria-label={`Remove ${book.title} from library`}
                        title="Remove from library"
                        onClick={() => setDeleting(book)}
                      >
                        <Trash2 />
                      </button>
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </>
      )}
      {status && <p role="status">{status}</p>}
      {deleting && (
        <RemoveDialog
          books={[deleting]}
          busy={busy}
          close={() => setDeleting(undefined)}
          confirm={() => {
            setStatus("");
            void remove([deleting]);
          }}
        />
      )}
      <dialog
        className="editor"
        ref={confirm}
        aria-label="Compact library"
        onCancel={(e) => {
          if (working) e.preventDefault();
        }}
      >
        <h2>{working ? "Compacting library…" : "Compact library?"}</h2>
        <p>
          Your books and reading data will stay intact. Keep Quire open until
          this finishes.
        </p>
        <p>
          Allow {size(required)} of temporary disk space. The amount reclaimed
          may differ from the reusable space shown.
        </p>
        <div className="tools">
          <button disabled={working} onClick={() => confirm.current?.close()}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={working || !reusable || low || busy}
            onClick={compact}
          >
            Confirm compaction
          </button>
        </div>
      </dialog>
    </section>
  );
}
