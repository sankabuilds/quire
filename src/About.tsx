import { lazy, Suspense, useState } from "react";
import { ArrowLeft, FileText } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { version } from "../package.json";
import gpl from "../LICENSE?raw";
import { Modal } from "./BookDetails";

const ThirdParty = lazy(() => import("./ThirdParty"));

export default function About({ back }: { back: () => void }) {
  const [showLicense, setShowLicense] = useState(false);
  return (
    <div className="app-settings about">
      <button className="about-back" onClick={back} autoFocus>
        <ArrowLeft /> Back to Settings
      </button>
      <header>
        <img src="/quire.svg" width="72" height="72" alt="" />
        <div>
          <h1>About Quire</h1>
          <p>
            Version {version} · {isTauri() ? "Desktop" : "Browser preview"}
          </p>
        </div>
      </header>
      <section>
        <h2>Quire license</h2>
        <p>
          Quire is a free, open-source EPUB reader distributed under the GNU
          General Public License, version 3 only. It comes without warranty.
        </p>
        <button className="primary" onClick={() => setShowLicense(true)}>
          <FileText /> Read the GPL
        </button>
      </section>
      <section>
        <h2>Dictionary credits</h2>
        <p>
          Offline definitions are adapted from Webster’s Unabridged Dictionary,
          Project Gutenberg eBook 29765, in the public domain in the United
          States.
        </p>
        <p>
          Optional online definitions come from Wiktionary contributors via
          FreeDictionaryAPI.com under CC BY-SA 4.0. Each online result links to
          its source.
        </p>
      </section>
      <Suspense fallback={<p role="status">Loading third-party licenses…</p>}>
        <ThirdParty />
      </Suspense>
      {showLicense && (
        <Modal title="GNU GPL version 3" close={() => setShowLicense(false)}>
          <pre className="notice-text" tabIndex={0}>
            {gpl}
          </pre>
        </Modal>
      )}
    </div>
  );
}
