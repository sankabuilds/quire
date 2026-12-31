import { chromium } from "playwright-core";
import {
  ZipWriter,
  Uint8ArrayWriter,
  TextReader,
  Uint8ArrayReader,
} from "@zip.js/zip.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import manifest from "../package.json" with { type: "json" };

async function fixture(version) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  const write = (path, text) => zip.add(path, new TextReader(text));
  await write("mimetype", "application/epub+zip");
  await write(
    "META-INF/container.xml",
    `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  const modern = version === 3;
  const items = ["First", "Second"];
  const xhtml = (body) =>
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Test</title></head><body>${body}</body></html>`;
  await write(
    "OPS/book.opf",
    `<package xmlns="http://www.idpf.org/2007/opf" version="${version}.0" unique-identifier="id">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test-${version}</dc:identifier><dc:title>Test ${version}</dc:title><dc:creator>Test Author</dc:creator><dc:language>en</dc:language><meta name="cover" content="cover"/></metadata>
    <manifest><item id="cover" href="cover.png" media-type="image/png" ${modern ? 'properties="cover-image"' : ""}/>
    ${modern ? '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>' : '<item id="nav" href="nav.ncx" media-type="application/x-dtbncx+xml"/>'}
    ${items.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join("")}</manifest>
    <spine ${modern ? "" : 'toc="nav"'}><itemref idref="First"/><itemref idref="Second"/></spine></package>`,
  );
  await zip.add(
    "OPS/cover.png",
    new Uint8ArrayReader(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    ),
  );
  if (modern)
    await write(
      "OPS/nav.xhtml",
      xhtml(
        `<nav epub:type="toc"><ol>
          <li><span>Part One</span><ol>
            <li><a href="First.xhtml">First</a><ol>
              ${Array.from({ length: 24 }, (_, i) => `<li><a href="First.xhtml#topic${i}">Topic ${i + 1}</a></li>`).join("")}
            </ol></li>
            <li><a href="Second.xhtml">Second</a></li>
          </ol></li>
        </ol></nav>`,
      ),
    );
  else
    await write(
      "OPS/nav.ncx",
      `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${items.map((id) => `<navPoint id="${id}"><navLabel><text>${id}</text></navLabel><content src="${id}.xhtml"/></navPoint>`).join("")}</navMap></ncx>`,
    );
  for (const id of items)
    await write(
      `OPS/${id}.xhtml`,
      xhtml(
        `<h1>${id}</h1><script>parent.bookScript=true</script><img src="https://example.invalid/test.png"/><img src="cover.png"/>` +
          `<p>Some words to select and highlight in a book.</p><p>Perpetuating a habit.</p>` +
          Array.from(
            { length: 138 },
            (_, i) =>
              `<p id="topic${i}">Some words to select and highlight in a book.</p>`,
          ).join("") +
          `<p class="spacing" style="text-align:justify;width:14em;word-break:break-all;hyphens:auto">Short words exploration/discovery and more text.</p>` +
          `<p class="oversize" style="width:14em">${"W".repeat(35)}</p>`,
      ),
    );
  return {
    name: `test${version}.epub`,
    mimeType: "application/epub+zip",
    buffer: Buffer.from(await zip.close()),
  };
}

const native = process.env.QUIRE_TEST_CDP;
const browser = native
  ? await chromium.connectOverCDP(native)
  : await chromium.launch({ channel: "msedge" });
try {
  const page = native
    ? browser.contexts()[0].pages()[0]
    : await browser.newPage();
  const remote = [];
  const failures = [];
  page.on("pageerror", (e) => {
    failures.push(e.message);
    console.error(e);
  });
  page.on("console", (msg) => {
    if (["warning", "error"].includes(msg.type()))
      console.log(msg.text().slice(0, 300));
  });
  await page.route("https://example.invalid/**", (route) => {
    remote.push(route.request().url());
    return route.abort();
  });
  page.setDefaultTimeout(20000);
  if (!native) {
    // Hold the entry module so the initial HTML can be checked before React.
    let resume;
    const gate = new Promise((resolve) => {
      resume = resolve;
    });
    await page.route(
      "**/src/main.tsx*",
      async (route) => {
        await gate;
        await route.continue();
      },
      { times: 1 },
    );
    await page.goto(process.env.QUIRE_TEST_URL ?? "http://localhost:1420", {
      waitUntil: "commit",
    });
    if (!process.env.QUIRE_TEST_URL) {
      await page.locator("#splash").waitFor();
      assert.equal(
        await page.locator("#root").evaluate((el) => el.inert),
        true,
      );
    }
    resume();
    await page.waitForLoadState("load");
  }
  await page.locator("#splash").waitFor({ state: "detached" });
  assert.equal(await page.locator("#root").evaluate((el) => el.inert), false);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const chapter = (title) =>
    page.waitForFunction(
      (t) =>
        document
          .querySelector("foliate-view")
          ?.renderer?.getContents()?.[0]
          ?.doc?.querySelector("h1")?.textContent === t,
      title,
    );
  try {
    if (native) {
      const identifier = await page.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke("plugin:app|identifier"),
      );
      assert.equal(
        identifier,
        "app.quire.library-test",
        "Native tests require the isolated library-test build",
      );
    }
    const files = [await fixture(2), await fixture(3)];
    await page.locator("input[type=file]").setInputFiles([files[0]]);
    await page.locator(".book").first().waitFor();
    const dataTransfer = await page.evaluateHandle(
      (items) => {
        const drag = new DataTransfer();
        for (const item of items)
          drag.items.add(new File([new Uint8Array(item.data)], item.name));
        drag.items.add(new File(["broken"], "broken.epub"));
        return drag;
      },
      files.map((file) => ({ name: file.name, data: [...file.buffer] })),
    );
    await page.locator(".shell").dispatchEvent("drop", { dataTransfer });
    await page.getByText(/already in your library.*broken.epub/).waitFor();
    await page.locator(".book").nth(1).waitFor();
    assert.equal(await page.locator(".cover img").count(), 2);
    await click("Settings");
    if (!native) {
      const recording = page.getByLabel(
        "Save dictionary lookups on this device",
      );
      assert.equal(await recording.isChecked(), false);
      await recording.check();
    }
    await page.getByText("EPUBs by size (2)").click();
    await page.locator(".storage li").nth(1).waitFor();
    if (files[0].buffer.length !== files[1].buffer.length) {
      const largest = files[0].buffer.length > files[1].buffer.length ? 2 : 3;
      assert.equal(
        await page.locator(".storage li strong").first().innerText(),
        `Test ${largest}`,
      );
    }
    await click("Remove Test 2 from library");
    await click("Cancel");
    await click("Refresh");
    await page.getByText("EPUBs by size (2)").waitFor();
    await click("Library");
    for (const v of [2, 3]) {
      await page
        .locator(".book")
        .filter({ hasText: `Test ${v}` })
        .click();
      await chapter("First");
      await page.waitForFunction(() => {
        const doc = document
          .querySelector("foliate-view")
          .renderer.getContents()[0].doc;
        const style = doc.defaultView.getComputedStyle(doc.querySelector("p"));
        return (
          style.fontFamily.includes(
            `${localStorage.font || "Literata"} Variable`,
          ) && style.fontSize === `${localStorage.size || 20}px`
        );
      });
      const spacing = await page.evaluate(() => {
        const view = document.querySelector("foliate-view");
        const { doc } = view.renderer.getContents()[0];
        const paragraph = doc.querySelector(".spacing");
        const style = doc.defaultView.getComputedStyle(paragraph);
        const oversize = doc.querySelector(".oversize");
        const range = doc.createRange();
        range.setStart(paragraph.firstChild, "Short words ".length);
        range.setEnd(
          paragraph.firstChild,
          "Short words exploration/discovery".length,
        );
        return {
          lines: range.getClientRects().length,
          align: style.textAlign,
          hyphens: style.hyphens,
          overflow: oversize.scrollWidth > oversize.clientWidth,
        };
      });
      assert.deepEqual(spacing, {
        lines: 1,
        align: "justify",
        hyphens: "none",
        overflow: false,
      });
      if (v === 2) {
        const preferences = page.getByTitle("Reading preferences");
        const slider = page.getByRole("slider", { name: /Paragraph width/ });
        const paragraphWidth = () =>
          document
            .querySelector("foliate-view")
            .renderer.getContents()[0]
            .doc.querySelector("p")
            .getBoundingClientRect().width;
        await preferences.click();
        for (const mode of ["One page", "Two pages", "Continuous scroll"]) {
          await click(mode);
          await page.waitForFunction(
            () =>
              document
                .querySelector("foliate-view")
                .renderer.getContents()[0]
                .doc.querySelector("p")
                .getBoundingClientRect().width > 420,
          );
          const original = await page.evaluate(paragraphWidth);
          await slider.fill("400");
          await page.waitForFunction(
            () =>
              document
                .querySelector("foliate-view")
                .renderer.getContents()[0]
                .doc.querySelector("p")
                .getBoundingClientRect().width <= 401,
          );
          assert.ok((await page.evaluate(paragraphWidth)) < original);
          if (mode === "Two pages") await slider.fill("480");
          else await click("Reset width");
        }
        await preferences.click();
      }
      assert.equal(
        await page.evaluate(() =>
          document
            .querySelector("foliate-view")
            .renderer.getContents()[0]
            .doc.defaultView.frameElement.getAttribute("sandbox"),
        ),
        "allow-same-origin",
      );
      await click("Two pages");
      await page.waitForFunction(() => {
        const renderer = document.querySelector("foliate-view").renderer;
        return (
          renderer.columnCount === 2 &&
          renderer.getAttribute("max-inline-size") === "480px"
        );
      });
      await page.getByTitle("Contents").click();
      const contents = page.getByRole("region", { name: "Contents" });
      const current = contents.locator('[aria-current="location"]');
      await current.waitFor();
      if (v === 3) {
        await contents.getByText("Part One", { exact: true }).waitFor();
        assert.equal(await contents.locator("ol ol ol button").count(), 24);
      }
      await click("Second");
      await chapter("Second");
      await page.getByTitle("Contents").click();
      await current.filter({ hasText: "Second" }).waitFor();
      assert.equal(await current.count(), 1);
      assert.ok(
        await current.evaluate((item) => {
          const list = item.closest(".toc").querySelector("ol");
          const bounds = list.getBoundingClientRect();
          const box = item.getBoundingClientRect();
          return box.top >= bounds.top && box.bottom <= bounds.bottom;
        }),
      );
      if (v === 3) await page.keyboard.press("Escape");
      else await page.getByTitle("Close contents").click();
      await contents.waitFor({ state: "detached" });
      assert.ok(
        await page
          .getByTitle("Contents")
          .evaluate((el) => el === document.activeElement),
      );
      await page.evaluate(() => {
        const doc = document
          .querySelector("foliate-view")
          .renderer.getContents()[0].doc;
        const p = doc.querySelector("p").firstChild;
        doc.getSelection().setBaseAndExtent(p, 0, p, 10);
      });
      await click("Highlight");
      await page.getByText(/1 highlight/).waitFor();
      await click("Typography");
      await page.getByTitle("Larger text").click();
      await click("Continuous scroll");
      assert.equal(await page.locator("#type-panel").count(), 0);
      await click("Back");
      await page.reload();
      await page.locator(".hero button").click();
      await chapter("Second");
      await page.getByText(/1 highlight/).waitFor();
      await page.waitForFunction(() =>
        document
          .querySelector("foliate-view")
          .renderer.getContents()[0]
          .overlayer.element.querySelector("rect"),
      );
      assert.equal(await page.evaluate(() => window.bookScript), undefined);
      await page.getByTitle("Undo last highlight").click();
      await page.getByText(/0 highlights/).waitFor();
      await click("Back");
      await click("Library");
    }
    await page.locator(".book").filter({ hasText: "Test 3" }).click();
    await chapter("Second");
    if (!native) {
      const requests = [];
      await page.route("https://freedictionaryapi.com/**", (route) => {
        const word = route.request().url().split("/").pop();
        requests.push(word);
        if (requests.length > 2)
          return route.fulfill({ status: 429, body: "" });
        const sense =
          word === "perpetuating"
            ? {
                definition: "present participle and gerund of perpetuate",
                tags: ["form of"],
              }
            : {
                definition: "To make something continue indefinitely.",
                examples: ["They perpetuate the tradition."],
              };
        return route.fulfill({
          json: {
            entries: [
              {
                partOfSpeech: "verb",
                senses: [sense],
                pronunciations: [{ type: "ipa", text: "/test/" }],
              },
            ],
          },
        });
      });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      const point = await page.evaluate(() => {
        const doc = document
          .querySelector("foliate-view")
          .renderer.getContents()[0].doc;
        const frame = doc.defaultView.frameElement.getBoundingClientRect();
        const range = doc.createRange();
        range.selectNodeContents(doc.querySelectorAll("p")[1]);
        const rect = range.getClientRects()[0];
        return [
          frame.left + rect.left + 25,
          frame.top + rect.top + rect.height / 2,
        ];
      });
      await page.mouse.dblclick(...point);
      const card = page.locator(".word-card");
      await card.getByText("perpetuate", { exact: true }).waitFor();
      assert.deepEqual(requests, []);
      await card.getByRole("checkbox").check();
      await card.getByText("They perpetuate the tradition.").waitFor();
      assert.deepEqual(requests, ["perpetuating", "perpetuate"]);
      await page.getByRole("toolbar").waitFor();
      const box = await card.boundingBox();
      assert.ok(
        box.y >= 0 && (box.y + box.height < point[1] || box.y > point[1]),
      );
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "hidden" });
      await page.mouse.dblclick(...point);
      await card.getByText(/Online lookup unavailable/).waitFor();
      await card.getByText("perpetuate", { exact: true }).waitFor();
      await card.getByRole("checkbox").uncheck();
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "hidden" });
      for (const edge of ["top", "bottom"]) {
        const bounds = await page.evaluate((edge) => {
          const view = document.querySelector("foliate-view");
          const { doc } = view.renderer.getContents()[0];
          const frame = doc.defaultView.frameElement.getBoundingClientRect();
          const pages = view.getBoundingClientRect();
          const visible = [...doc.querySelectorAll("p")].filter((p) => {
            const box = p.getBoundingClientRect();
            return (
              box.top + frame.top >= pages.top &&
              box.bottom + frame.top <= pages.bottom &&
              box.left + frame.left >= pages.left &&
              box.left + frame.left < pages.right
            );
          });
          const group =
            edge === "top" ? visible.slice(0, 3) : visible.slice(-3);
          const first = group[0].firstChild;
          const last = group[2].firstChild;
          const selection = doc.getSelection();
          if (edge === "top") selection.setBaseAndExtent(first, 0, last, 10);
          else selection.setBaseAndExtent(last, 10, first, 0);
          const box = selection.getRangeAt(0).getBoundingClientRect();
          return { top: frame.top + box.top, bottom: frame.top + box.bottom };
        }, edge);
        const toolbar = page.getByRole("toolbar");
        await toolbar.waitFor();
        const rect = await toolbar.boundingBox();
        if (edge === "top") assert.ok(rect.y >= bounds.bottom);
        else assert.ok(rect.y + rect.height <= bounds.top);
        await page.keyboard.press("Escape");
        await toolbar.waitFor({ state: "hidden" });
      }
    }
    const select = async (index = 0) => {
      await page.evaluate((i) => {
        const doc = document
          .querySelector("foliate-view")
          .renderer.getContents()[0].doc;
        const node = doc.querySelectorAll("p")[i].firstChild;
        doc.getSelection().setBaseAndExtent(node, 0, node, 10);
      }, index);
      await page.getByRole("toolbar").waitFor();
    };
    await select();
    if (!native) {
      await page.evaluate(() => {
        window.open = (...args) => {
          window.searchArgs = args;
        };
      });
      await click("Search web");
      const engine = page.getByRole("combobox", { name: "Search engine" });
      assert.equal(await engine.inputValue(), "");
      assert.equal(await page.evaluate(() => window.searchArgs), undefined);
      await click("Cancel");
      await page.evaluate(() =>
        document
          .querySelector("foliate-view")
          .renderer.getContents()[0]
          .doc.getSelection()
          .removeAllRanges(),
      );
      await select();
      await click("Search web");
      await engine.selectOption("Brave Search");
      await click("Save and search");
      assert.deepEqual(await page.evaluate(() => window.searchArgs), [
        "https://search.brave.com/search?q=Some+words",
        "_blank",
        "noopener,noreferrer",
      ]);
      await page.getByTitle("Reading preferences").click();
      await click("Search engine: Brave Search");
      await engine.selectOption("Custom");
      const custom = page.getByLabel("Custom search URL");
      await custom.fill("http://example.org/?term={query}");
      assert.ok(
        await page
          .getByRole("button", { name: "Save", exact: true })
          .isDisabled(),
      );
      await custom.fill("https://example.org/?lang=en&term={query}");
      await click("Save");
      await page.getByTitle("Reading preferences").click();
      await page.evaluate(() =>
        document
          .querySelector("foliate-view")
          .renderer.getContents()[0]
          .doc.getSelection()
          .removeAllRanges(),
      );
      await select();
      await click("Search web");
      assert.equal(
        await page.evaluate(() => window.searchArgs[0]),
        "https://example.org/?lang=en&term=Some+words",
      );
      await page.evaluate(() => {
        delete window.searchArgs;
        delete window.open;
      });
    }
    await page.getByTitle("Define").click();
    assert.equal(
      await page.getByLabel("English word").inputValue(),
      "Some words",
    );
    if (!native) {
      const dialog = page.locator(".dictionary");
      const field = dialog.getByLabel("English word");
      await dialog.getByText("Enter one English word.").waitFor();
      await field.clear();
      assert.equal(
        await field.getAttribute("placeholder"),
        "Enter an English word",
      );
      assert.equal(await dialog.locator("[aria-live]").innerText(), "");
      const theme = await page.locator("html").getAttribute("data-theme");
      const viewport = page.viewportSize();
      for (const size of [
        { width: 800, height: 560 },
        { width: 1240, height: 820 },
      ]) {
        await page.setViewportSize(size);
        await page.evaluate((width) => {
          document.documentElement.dataset.theme =
            width === 800 ? "light" : "dark";
        }, size.width);
        assert.ok(
          await dialog.evaluate((el) => {
            const input = el.querySelector('input[type="search"]');
            const submit = el.querySelector('button[type="submit"]');
            const labels = el.querySelectorAll("label");
            return (
              input.offsetHeight === submit.offsetHeight &&
              getComputedStyle(labels[0]).fontSize ===
                getComputedStyle(labels[1]).fontSize &&
              el.scrollHeight <= el.clientHeight &&
              el.scrollWidth <= el.clientWidth
            );
          }),
        );
        const boxes = await page
          .locator('.dictionary input[type="checkbox"]')
          .evaluateAll((inputs) =>
            inputs.map((input) => {
              const { x, width } = input.getBoundingClientRect();
              const label = input.closest("label");
              return { x, width, singleLine: label.clientHeight <= 24 };
            }),
          );
        assert.equal(boxes.length, 2);
        assert.equal(boxes[1].width, 16);
        assert.equal(boxes[0].x, boxes[1].x);
        assert.ok(boxes[1].singleLine);
      }
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await page.setViewportSize(viewport);
    }
    await page.getByLabel("English word").fill("Book!");
    await page
      .locator(".dictionary p")
      .filter({ hasText: "collection of sheets" })
      .waitFor();
    if (!native) {
      // Simulate legacy UUID entries in reverse chronological order.
      await page.evaluate(async () => {
        await new Promise((resolve, reject) => {
          const request = indexedDB.open("quire-dictionary");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction("lookups", "readwrite");
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
            const store = tx.objectStore("lookups");
            const older = {
              book: "Older title",
              lookedUpAt: "2025-01-01T00:00:00.000Z",
            };
            store.put(
              {
                word: "Book",
                book: "Newer title",
                lookedUpAt: "2025-02-01T00:00:00.000Z",
              },
              "a",
            );
            store.put({ word: "book", ...older }, "b");
            store.put({ word: "perpetuating", ...older }, "c");
            db.close();
          };
        });
      });
      await click("View lookup history");
      const history = page.getByRole("list", { name: "Saved lookups" });
      await history
        .getByText("perpetuating", { exact: true })
        .first()
        .waitFor();
      assert.equal(await history.locator("li").count(), 2);
      await history.getByText(/Newer title/).waitFor();
      assert.doesNotMatch(await history.innerText(), /Older title/);
      await page.getByLabel("English word").press("Enter");
      await history
        .locator("li")
        .first()
        .filter({ hasText: /bookTest 3/ })
        .waitFor();
      assert.equal(await history.locator("li").count(), 2);
      await page.getByLabel("Save dictionary lookups on this device").uncheck();
      await click("Look up");
    }
    await page.getByLabel("English word").fill("zzzzmissing");
    await page.getByText(/No entry found/).waitFor();
    await page.getByTitle("Close dictionary").click();
    if (!native) {
      await page.evaluate(() => {
        const synth = new EventTarget();
        Object.defineProperty(window, "speechSynthesis", { value: synth });
        synth.getVoices = () => [
          { name: "Cloud", localService: false },
          { name: "Device", localService: true, voiceURI: "test", lang: "en" },
        ];
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        synth.speak = (u) => {
          window.spoken = [u.text, u.voice.name, u.rate];
        };
        synth.pause = synth.resume = () => {};
        synth.cancel = () => {
          window.spoken = null;
        };
      });
      await select();
      await page.getByTitle("Read selection aloud").click();
      await page.getByLabel("Speech speed").selectOption("1.25");
      assert.equal(
        await page
          .locator(".speech select:first-of-type > option")
          .first()
          .innerText(),
        "Device · en",
      );
      await click("Play");
      assert.deepEqual(await page.evaluate(() => window.spoken), [
        "Some words",
        "Device",
        1.25,
      ]);
      await click("Pause");
      await click("Resume");
      await click("Stop");
      assert.equal(await page.evaluate(() => window.spoken), null);
      await page.getByTitle("Close read aloud").click();
      await page.getByTitle("Read chapter aloud").click();
      await click("Play");
      assert.ok((await page.evaluate(() => window.spoken[0])).length > 10);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.spoken === null);
    }
    await select();
    await page.getByTitle("Note", { exact: true }).click();
    await page
      .getByLabel("Note", { exact: true })
      .fill("A **strong** argument");
    await click("Preview");
    await page.locator("dialog strong").waitFor();
    await click("Insight");
    await click("Save");
    await page.getByText(/1 highlight/).waitFor();
    await select(1);
    await page.getByTitle("Underline", { exact: true }).click();
    await page.getByText(/2 highlights/).waitFor();
    await page.keyboard.press("Control+z");
    await page.getByText(/1 highlight/).waitFor();
    await page.keyboard.press("Control+y");
    await page.getByText(/2 highlights/).waitFor();
    await page.getByTitle("Highlight on selection").click();
    await select(3);
    await page.evaluate(() => {
      const doc = document
        .querySelector("foliate-view")
        .renderer.getContents()[0].doc;
      doc.dispatchEvent(new PointerEvent("pointerup"));
    });
    await page.getByText(/3 highlights/).waitFor();
    await page.getByTitle("Highlight on selection").click();
    await page.keyboard.press("Control+z");
    await page.getByText(/2 highlights/).waitFor();
    await select(4);
    await page.keyboard.press("Alt+3");
    await page.getByText(/3 highlights/).waitFor();
    await page.keyboard.press("Control+z");
    await page.getByText(/2 highlights/).waitFor();
    await page.getByTitle("Bookmark (Ctrl+B)").click();
    await page.getByTitle("Hide toolbar").click();
    await page.getByTitle("Show toolbar").click();
    const full = page.getByTitle("Toggle fullscreen");
    await full.click();
    await page
      .locator('[aria-label="Toggle fullscreen"][aria-pressed=true]')
      .waitFor();
    await full.click();
    await page
      .locator('[aria-label="Toggle fullscreen"][aria-pressed=false]')
      .waitFor();
    await page.getByTitle("Reading preferences").click();
    await page.getByLabel("Category 2").fill("Evidence");
    if (!native) {
      const viewport = page.viewportSize();
      const root = page.locator("html");
      const originalTheme = await root.getAttribute("data-theme");
      const colors = () =>
        page.evaluate(() =>
          [
            ".preferences",
            '[aria-label="Category 2"]',
            ".engine-setting button",
          ].map((selector) => {
            const style = getComputedStyle(document.querySelector(selector));
            return [style.backgroundColor, style.color];
          }),
        );
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const theme of ["light", "dark"]) {
        await root.evaluate((el, value) => (el.dataset.theme = value), theme);
        await page.setViewportSize(
          theme === "light"
            ? { width: 800, height: 560 }
            : { width: 1240, height: 820 },
        );
        await page.getByLabel("Paper").selectOption("System");
        const footer = page.locator("footer");
        await footer.locator(".reading-position strong").waitFor();
        assert.ok(
          await footer.evaluate((el) => {
            const status = el.querySelector(".reading-position");
            const title = status.querySelector("strong");
            const original = title.textContent;
            title.textContent = original.repeat(100);
            const box = status.getBoundingClientRect();
            const fits =
              title.scrollWidth > title.clientWidth &&
              status.scrollHeight === status.clientHeight &&
              Math.abs(box.x + box.width / 2 - innerWidth / 2) < 1 &&
              el.scrollWidth === el.clientWidth &&
              !el.querySelector("progress") &&
              /Book \d+%/.test(status.textContent);
            title.textContent = original;
            return fits;
          }),
        );
        const baseline = await colors();
        for (const [paper, background] of [
          ["Night", "rgb(17, 21, 22)"],
          ["White", "rgb(255, 255, 255)"],
          ["Sepia", "rgb(243, 229, 201)"],
        ]) {
          await page.getByLabel("Paper").selectOption(paper);
          assert.deepEqual(await colors(), baseline);
          await page.waitForFunction((expected) => {
            const { doc } = document
              .querySelector("foliate-view")
              .renderer.getContents()[0];
            return (
              doc.defaultView.getComputedStyle(doc.body).backgroundColor ===
              expected
            );
          }, background);
        }
        const panel = page.locator(".preferences");
        const controls = await panel
          .locator(".engine-setting button, .paper-setting select")
          .evaluateAll((items) =>
            items.map((item) => {
              const style = getComputedStyle(item);
              const icon = item.parentElement.querySelector("svg");
              const { x, width, height } = item.getBoundingClientRect();
              const box = icon.getBoundingClientRect();
              return {
                x,
                width,
                height,
                color: style.color,
                weight: style.fontWeight,
                padding: style.paddingLeft,
                icon: [box.x, box.width, box.height],
              };
            }),
          );
        assert.equal(controls.length, 2);
        assert.deepEqual(controls[0], controls[1]);
        const tracks = await panel
          .getByRole("slider")
          .evaluateAll((inputs) =>
            inputs.map((input) => [input.offsetLeft, input.offsetWidth]),
          );
        assert.equal(tracks.length, 3);
        assert.deepEqual(tracks, Array(3).fill(tracks[0]));
        await page.getByLabel("Margins").focus();
        await page.keyboard.press("Tab");
        assert.ok(
          await page
            .getByLabel("Line spacing")
            .evaluate((input) => input.matches(":focus-visible")),
        );
        assert.ok(
          await panel.evaluate(
            (el) =>
              el.scrollWidth === el.clientWidth &&
              [
                ...el.querySelectorAll(
                  ".range-setting label, .width-setting div span",
                ),
              ].every((item) => item.clientHeight <= 24),
          ),
        );
      }
      await root.evaluate(
        (el, value) => (el.dataset.theme = value),
        originalTheme,
      );
      await page.emulateMedia({ reducedMotion: null });
      await page.setViewportSize(viewport);
    }
    await page.getByLabel("Paper").selectOption("Sepia");
    await page.getByTitle("Reading preferences").click();
    await click("Back");
    await page.reload();
    await click("Annotations");
    await page.getByText("3 annotations", { exact: true }).waitFor();
    await page
      .getByLabel("Filter by color")
      .selectOption({ label: "Evidence" });
    await page.getByRole("searchbox").fill("strong");
    await page.getByText("1 annotation", { exact: true }).waitFor();
    if (!native) {
      let exported;
      for (const format of ["JSON", "Markdown"]) {
        const download = page.waitForEvent("download");
        await click(format);
        const text = await readFile(await (await download).path(), "utf8");
        assert.ok(text.includes("A **strong** argument"));
        if (format === "JSON") {
          const rows = JSON.parse(text);
          assert.equal(rows.length, 1);
          exported = rows[0];
        }
      }
      const upload = (text) =>
        page.getByLabel("Annotation file").setInputFiles({
          name: "notes.json",
          mimeType: "application/json",
          buffer: Buffer.from(text),
        });
      const confirm = page.getByRole("button", { name: "Import annotations" });
      await upload("broken");
      await page.getByRole("alert").waitFor();
      assert.ok(await confirm.isDisabled());
      await click("Cancel");
      await upload(JSON.stringify([{ ...exported, note: "Do not replace" }]));
      await page.getByText("0 new annotations").waitFor();
      assert.ok(await confirm.isDisabled());
      await click("Cancel");
      await click("Edit");
      assert.ok(
        (await page.getByLabel("Note", { exact: true }).inputValue()).includes(
          "strong",
        ),
      );
      await click("Delete");
      await click("Confirm deletion");
      const mixed = JSON.stringify([
        exported,
        exported,
        { ...exported, bookId: "0".repeat(64) },
        { ...exported, color: 99 },
        { ...exported, value: "https://example.invalid" },
      ]);
      await upload(mixed);
      await page.getByText("1 new annotation", { exact: true }).waitFor();
      await page
        .getByText(/1 duplicate, 1 without a matching book, 2 invalid/)
        .waitFor();
      await click("Cancel");
      await page.getByText("0 annotations", { exact: true }).waitFor();
      await upload(mixed);
      await confirm.click();
      await page.getByText("Imported 1 annotation.").waitFor();
      await page.reload();
      await click("Annotations");
      await page.getByText("3 annotations", { exact: true }).waitFor();
      await page
        .getByLabel("Filter by color")
        .selectOption({ label: "Evidence" });
      await page.getByRole("searchbox").fill("strong");
      await page.getByText("1 annotation", { exact: true }).waitFor();
    }
    await click("Edit");
    await page.getByLabel("Mark style").selectOption("strikethrough");
    await click("Save");
    await click("Go to passage");
    await chapter("Second");
    await page.waitForFunction(
      () =>
        document
          .querySelector("foliate-view")
          .renderer.getContents()[0]
          .overlayer.element.querySelectorAll("rect").length >= 2,
    );
    await page.getByTitle("Highlight on selection").click();
    await click("Typography");
    await click("Inter");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#type-panel").count(), 0);
    await page.getByTitle("Reading preferences").click();
    await page.getByLabel("Auto-hide toolbar").check();
    await page.getByTitle("Reading preferences").click();
    await page.mouse.move(400, 300);
    await page.waitForFunction(
      () => document.querySelector("nav").getBoundingClientRect().bottom <= 0,
    );
    const height = await page
      .locator(".pages")
      .evaluate((el) => el.clientHeight);
    await page.mouse.move(400, 2);
    await page.waitForFunction(
      () => document.querySelector("nav").getBoundingClientRect().top === 0,
    );
    assert.equal(
      await page.locator(".pages").evaluate((el) => el.clientHeight),
      height,
    );
    await page.getByTitle("Reading preferences").click();
    await page.getByLabel("Margins").fill("60");
    await page.getByLabel("Line spacing").fill("2");
    await page.getByLabel("Color 2").fill("#ff0000");
    await click("Reset all reading preferences");
    await click("Cancel");
    assert.equal(await page.getByLabel("Category 2").inputValue(), "Evidence");
    assert.equal(await page.getByLabel("Margins").inputValue(), "60");
    await click("Reset all reading preferences");
    await click("Restore defaults");
    assert.equal(await page.getByLabel("Category 2").inputValue(), "Insight");
    assert.equal(await page.getByLabel("Color 2").inputValue(), "#54bb80");
    assert.equal(
      await page
        .getByTitle("Highlight on selection")
        .getAttribute("aria-pressed"),
      "false",
    );
    await page.waitForFunction(
      () =>
        localStorage.layout === "Single" &&
        localStorage.size === "20" &&
        localStorage.font === "Literata",
    );
    await page.reload();
    await page.locator(".hero button").click();
    await chapter("Second");
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.readingStyle)),
      {
        margin: 44,
        line: 1.7,
        theme: "System",
        width: 800,
        spreadWidth: 620,
        autoHide: false,
      },
    );
    await page.getByText(/2 highlights/).waitFor();
    await click("Back");
    await click("Annotations");
    await page.getByText("3 annotations", { exact: true }).waitFor();
    await page.getByLabel("Filter by type").selectOption("bookmark");
    await click("Edit");
    await click("Delete");
    await click("Confirm deletion");
    await page.getByText("0 annotations", { exact: true }).waitFor();
    if (!native) {
      // Convert a synthetic record back to the v0.1 shape in this disposable browser context.
      await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const request = indexedDB.open("quire-preview");
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const tx = db.transaction("catalog", "readwrite");
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onabort = () => reject(tx.error);
              const store = tx.objectStore("catalog");
              const all = store.getAll();
              all.onsuccess = () => {
                const book = all.result.find((b) => b.title === "Test 3");
                const { value, index, quote } = book.marks[0];
                store.put(
                  { ...book, marks: [{ value, index, quote }] },
                  book.id,
                );
              };
            };
          }),
      );
      await page.reload();
      await click("Annotations");
      await page.getByText(/Undated/).waitFor();
      await click("Edit");
      await page
        .getByLabel("Note", { exact: true })
        .fill("Updated legacy passage");
      await click("Save");
      await click("Go to passage");
      await chapter("Second");
      await page.waitForFunction(() =>
        document
          .querySelector("foliate-view")
          .renderer.getContents()[0]
          .overlayer.element.querySelector("rect"),
      );
      await click("Back");
      await page.getByText("Updated legacy passage").waitFor();
    }
    await click("New shelf");
    await page.getByLabel("Name", { exact: true }).fill("Weekend");
    await click("Save");
    await click("Library");
    await click("Select");
    await click("Select all");
    await page
      .getByLabel("Shelf action")
      .selectOption({ label: "Add to Weekend" });
    await click("Weekend");
    await page.getByText("2 books", { exact: true }).waitFor();
    await click("Select");
    await click("Select all");
    await page.getByLabel("Set status").selectOption("Paused");
    await page
      .locator(".book")
      .filter({ hasText: "Test 3" })
      .click({ button: "right" });
    await click("Book details");
    const form = page.getByRole("dialog");
    await form.getByLabel("Title").fill("Edited title");
    await form.getByLabel("Author").fill("Editor");
    await form.getByLabel("Series").fill("Stories");
    await form.getByLabel("Tags").fill("fiction, mountains");
    await form.getByLabel("Genre").fill("Adventure");
    await form.getByLabel("Review").fill("My review");
    await form.getByLabel("Rating").selectOption("5");
    await form.getByLabel("Custom cover").setInputFiles({
      name: "new.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await click("Save changes");
    await page.reload();
    await click("Weekend");
    await page.locator(".book").filter({ hasText: "Edited title" }).waitFor();
    assert.equal(
      await page.locator(".book").filter({ hasText: "Paused" }).count(),
      2,
    );
    await page.getByTitle("Options for Edited title").click();
    await click("Book details");
    assert.equal(await form.getByLabel("Review").inputValue(), "My review");
    await form.getByText("Use original cover").waitFor();
    if (!native) {
      const download = page.waitForEvent("download");
      await click("Export EPUB");
      assert.deepEqual(
        await readFile(await (await download).path()),
        files[1].buffer,
      );
    }
    await click("Cancel");
    await click("Library");
    await click("Filters");
    await page.getByLabel("Filter by tag").selectOption("mountains");
    await page.getByLabel("Filter by rating").selectOption("4");
    await click("Save smart collection");
    await page.getByLabel("Name", { exact: true }).fill("Peaks");
    await click("Save");
    await page.getByText("1 book", { exact: true }).waitFor();
    await page.getByTitle("List view").click();
    await page
      .locator(".list .book")
      .filter({ hasText: "Edited title" })
      .waitFor();
    await page.getByTitle("Grid view").click();
    await page.getByLabel("Cover size").fill("180");
    await page.getByLabel("Sort books").selectOption("Series");
    await page.getByRole("heading", { name: "Stories" }).waitFor();
    await page.getByTitle("Options for Edited title").click();
    await click("Remove from library");
    await click("Cancel");
    await page.getByTitle("Options for Edited title").click();
    await click("Remove from library");
    await click("Confirm removal");
    await page.getByText("0 books", { exact: true }).waitFor();
    await page.reload();
    await click("Weekend");
    await page.getByText("1 book", { exact: true }).waitFor();
    await click("Annotations");
    await page.getByText("0 annotations", { exact: true }).waitFor();
    if (!native) {
      await page.setViewportSize({ width: 800, height: 560 });
      await click("Statistics");
      await click("Clear session history");
      await click("Delete all sessions");
      await page
        .getByRole("combobox", { name: "Daily goal" })
        .selectOption("5");
      const start = new Date(2026, 5, 10, 23, 59);
      await page.clock.setFixedTime(start);
      const openRemaining = async () => {
        await click("Library");
        await page.locator(".book").click();
        await page.locator("foliate-view").waitFor();
        await page.waitForFunction(
          () =>
            document.querySelector("foliate-view")?.renderer?.getContents()
              .length,
        );
        await page.getByText(/Chapter \d+%/).waitFor();
      };
      await openRemaining();
      await page.clock.setFixedTime(new Date(+start + 600000));
      await click("Back");
      await page.reload();
      await click("Statistics");
      await page.getByText("4 min left").waitFor();
      assert.equal(await page.locator(".statistics time").count(), 2);
      assert.equal(
        await page.locator(".stat-grid strong").last().innerText(),
        "2m",
      );
      assert.equal(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
        true,
      );
      await click("Dark mode");
      await page.getByLabel("Record reading sessions").uncheck();
      await openRemaining();
      await page.clock.setFixedTime(new Date(+start + 660000));
      await click("Back");
      await click("Statistics");
      assert.equal(await page.locator(".statistics time").count(), 2);
      await click("Clear session history");
      await click("Delete all sessions");
      await page.reload();
      await click("Statistics");
      await page.getByText("No reading sessions yet.").waitFor();
      assert.equal(
        await page.getByLabel("Record reading sessions").isChecked(),
        false,
      );
      await click("Settings");
      await page.getByRole("heading", { name: "Library backup" }).waitFor();
      await click("View lookup history");
      await page.getByText("2 words", { exact: true }).waitFor();
      for (const format of ["CSV", "JSON"]) {
        const pending = page.waitForEvent("download");
        await click(`Export ${format}`);
        const file = await pending;
        const data = await readFile(await file.path(), "utf8");
        assert.doesNotMatch(
          data,
          /collection of sheets|They perpetuate the tradition/,
        );
        if (format === "JSON") {
          const rows = JSON.parse(data);
          assert.deepEqual(
            rows.map((row) => row.word),
            ["book", "perpetuating"],
          );
          assert.equal(rows[0].book, "Test 3");
          for (const row of rows) {
            assert.deepEqual(Object.keys(row), ["word", "book", "lookedUpAt"]);
            assert.ok(Number.isFinite(Date.parse(row.lookedUpAt)));
          }
        } else {
          assert.equal(
            data.trimStart().split("\r\n")[0],
            "word,book,lookedUpAt",
          );
          assert.match(data, /"book","Test 3"/);
          assert.equal(data.trim().split("\r\n").length, 3);
        }
      }
      await click("Clear history");
      await click("Cancel");
      await click("Clear history");
      await click("Delete all lookups");
      await page.getByText("No saved lookups yet.").waitFor();
      await click("About Quire");
      await page
        .getByText(`Version ${manifest.version} · Browser preview`)
        .waitFor();
      await click("Read the GPL");
      const notice = page.locator(".notice-text");
      await notice.waitFor();
      assert.match(await notice.textContent(), /END OF TERMS AND CONDITIONS/);
      await page.keyboard.press("Escape");
      const group = page.getByLabel("License group");
      const search = page.getByLabel("Search licenses");
      await group.selectOption("Fonts");
      assert.equal(await page.locator(".notice-list li").count(), 5);
      await search.fill("literata");
      await page.locator(".notice-list button").click();
      assert.match(await notice.textContent(), /Literata Project Authors/);
      await page.getByTitle("Close", { exact: true }).click();
      await group.selectOption("Desktop");
      await page.getByText("No matching components.").waitFor();
      await search.fill("webview2-com");
      await page.locator(".notice-list button").first().click();
      assert.match(await notice.textContent(), /Bill Avery/);
      await page.keyboard.press("Escape");
      await search.fill("");
      assert.ok(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      await click("Back to Settings");
      assert.equal(
        await page.getByLabel("Record reading sessions").isChecked(),
        false,
      );
      await page.getByLabel("App theme").selectOption("Light");
      await page.getByLabel("Page layout").selectOption("Scroll");
      await page.getByLabel("Typeface").selectOption("Inter");
      await page.getByLabel("Text size").selectOption("24");
      await click("Change shortcut: Bookmark");
      await page.keyboard.press("Control+z");
      await page.getByText("Already assigned to Undo annotation.").waitFor();
      assert.ok(
        await page.getByRole("button", { name: "Save shortcut" }).isDisabled(),
      );
      await page.keyboard.press("Control+c");
      await page.getByText(/This key is unavailable/).waitFor();
      await page.keyboard.press("Alt+k");
      await click("Save shortcut");
      await click("Change shortcut: Next page");
      await page.keyboard.press("j");
      await page.keyboard.press("Escape");
      await click("Change shortcut: Previous page (alternate)");
      await click("Clear shortcut");
      await page.reload();
      await click("Settings");
      const binding = (name) =>
        page
          .getByRole("button", {
            name: `Change shortcut: ${name}`,
            exact: true,
          })
          .innerText();
      assert.equal(await binding("Bookmark"), "Alt+K");
      assert.equal(await binding("Next page"), "ArrowRight");
      assert.equal(await binding("Previous page (alternate)"), "Unassigned");
      assert.equal(await page.getByLabel("App theme").inputValue(), "Light");
      assert.equal(await page.getByLabel("Page layout").inputValue(), "Scroll");
      assert.equal(await page.getByLabel("Typeface").inputValue(), "Inter");
      assert.equal(await page.getByLabel("Text size").inputValue(), "24");
      assert.ok(
        await page
          .locator("main")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      await openRemaining();
      await page.getByTitle("Bookmark (Alt+K)").waitFor();
      assert.deepEqual(
        await page.evaluate(() => {
          const doc = document
            .querySelector("foliate-view")
            .renderer.getContents()[0].doc;
          const send = (options) =>
            doc.dispatchEvent(
              new KeyboardEvent("keydown", { cancelable: true, ...options }),
            );
          return [
            send({ key: "b", ctrlKey: true }),
            send({ key: "PageUp" }),
            send({ key: "k", altKey: true }),
          ];
        }),
        [true, true, false],
      );
      await click("Back");
      await click("Annotations");
      await page.getByText("1 annotation", { exact: true }).waitFor();
      await click("Settings");
      await click("Reset all shortcuts");
      assert.equal(await binding("Bookmark"), "Ctrl+B");
      assert.equal(await binding("Previous page (alternate)"), "PageUp");
      assert.equal(await page.getByLabel("Text size").inputValue(), "24");
      await page.getByText("EPUBs by size (1)").click();
      await page.locator(".storage li button").click();
      await click("Confirm removal");
      await page.getByText("0 B of EPUB files in this browser").waitFor();
      await page.reload();
      await page.getByText("Bring your books to Quire").waitFor();
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(remote, []);
    console.log("Both EPUB versions passed");
  } catch (e) {
    console.error(await page.locator("body").innerText());
    throw e;
  }
} finally {
  await browser.close();
}
