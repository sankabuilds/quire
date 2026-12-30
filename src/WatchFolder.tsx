import { useEffect, useEffectEvent, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderSync } from "lucide-react";
import { add, catalog, type Book } from "./books";

export function WatchFolder({
  onAdd,
  notify,
}: {
  onAdd: (books: Book[]) => void;
  notify: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const scanning = useRef(false);
  async function configure(action: string) {
    setBusy(true);
    try {
      setFolder(await invoke("watch_folder", { action }));
      setStatus("");
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function scan() {
    if (!folder || busy || scanning.current) return;
    scanning.current = true;
    let count = 0;
    const errors: string[] = [];
    try {
      const files = await invoke<[string, string][]>("scan_folder");
      if (files.length) setBusy(true);
      for (const [name, stamp] of files) {
        try {
          const data = await invoke<ArrayBuffer>("folder_book", {
            name,
            stamp,
          });
          if (await add(new File([data], name))) count++;
          await invoke("mark_seen", { name, stamp });
        } catch (e) {
          errors.push(`${name}: ${e}`);
        }
      }
      if (count) {
        onAdd(await catalog());
        notify(`Added ${count} from watched folder.`);
      }
      setStatus(
        [
          `Checked ${new Date().toLocaleTimeString()} · ${count} added`,
          ...errors,
        ].join("\n"),
      );
    } catch (e) {
      setStatus(`Folder check failed: ${e}`);
    } finally {
      setBusy(false);
      scanning.current = false;
    }
  }
  const withLock = () =>
    navigator.locks.request("quire-library", { ifAvailable: true }, (lock) =>
      lock ? scan() : undefined,
    );
  const check = useEffectEvent(withLock);
  useEffect(() => {
    void configure("current");
  }, []);
  useEffect(() => {
    if (!folder) return;
    void check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [folder]);
  return (
    <>
      <button onClick={() => dialog.current?.showModal()}>
        <FolderSync />
        {folder ? "Watched folder" : "Watch folder"}
      </button>
      <dialog className="editor" ref={dialog}>
        <h2>Watch a folder</h2>
        <p>
          Import new or changed EPUBs directly inside one folder every 30
          seconds while browsing the library. Subfolders are skipped. Source
          files are never changed or deleted.
        </p>
        {folder && (
          <>
            <strong>{folder}</strong>
            <p style={{ whiteSpace: "pre-wrap" }} role="status">
              {busy ? "Checking…" : status}
            </p>
          </>
        )}
        <div className="tools">
          <button disabled={busy} onClick={() => configure("choose")}>
            {folder ? "Change folder" : "Choose folder"}
          </button>
          {folder && (
            <>
              <button disabled={busy} onClick={withLock}>
                Scan now
              </button>
              <button disabled={busy} onClick={() => configure("stop")}>
                Stop watching
              </button>
            </>
          )}
          <button className="primary" onClick={() => dialog.current?.close()}>
            Done
          </button>
        </div>
      </dialog>
    </>
  );
}
