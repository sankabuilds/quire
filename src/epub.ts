import { BlobReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { EPUB } from "foliate-js/epub.js";
import DOMPurify from "dompurify";

const MB = 1024 * 1024;
const htmlTypes = ["application/xhtml+xml", "text/html"];
const clean = DOMPurify(window);
clean.addHook("uponSanitizeAttribute", (_, attr) => {
  if (
    ["src", "href", "xlink:href"].includes(attr.attrName) &&
    attr.attrValue.startsWith("blob:")
  )
    attr.forceKeepAttr = true;
});

function chapter(data: string) {
  const doc = clean.sanitize(data, {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    FORBID_TAGS: [
      "meta",
      "base",
      "form",
      "input",
      "button",
      "audio",
      "video",
      "embed",
      "object",
      "iframe",
      "foreignObject",
    ],
    ADD_TAGS: ["link"],
    FORBID_ATTR: ["srcset", "target", "ping", "download", "autofocus"],
  });
  if (!doc) throw Error("Invalid chapter.");
  for (const anchor of doc.querySelectorAll("a")) {
    anchor.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (
      /^(?:[a-z][\w+.-]*:|\/\/)/i.test(
        anchor.getAttribute("href")?.trim() ?? "",
      )
    )
      anchor.removeAttribute("href");
  }
  for (const link of doc.querySelectorAll("link")) {
    if (link.rel !== "stylesheet" || !link.href.startsWith("blob:"))
      link.remove();
  }
  const policy =
    "default-src 'none'; img-src blob: data:; style-src blob: 'unsafe-inline'; font-src 'self' blob: data:; base-uri 'none'; form-action 'none'";
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}">${doc.querySelector("head")?.innerHTML ?? ""}</head>${doc.querySelector("body")!.outerHTML}</html>`;
}

export async function parseBook(file: Blob) {
  if (file.size > 100 * MB) throw Error("EPUB exceeds 100 MiB.");
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const files = new Map<string, FileEntry>();
  let total = 0;
  for await (const entry of zip.getEntriesGenerator()) {
    if (entry.directory) continue;
    const name = entry.filename;
    total += entry.uncompressedSize;
    if (
      files.size >= 15000 ||
      entry.uncompressedSize > 32 * MB ||
      total > 400 * MB
    )
      throw Error("EPUB exceeds expanded size limits.");
    if (
      entry.encrypted ||
      files.has(name) ||
      /(^\/|\\|(^|\/)\.\.(\/|$))/.test(name)
    )
      throw Error("Encrypted or invalid archive.");
    files.set(name, entry);
  }
  if (!files.has("META-INF/container.xml"))
    throw Error("Missing EPUB container.");
  async function loadBlob(name: string) {
    const entry = files.get(name);
    if (!entry) return null;
    let size = 0;
    const parts: BlobPart[] = [];
    await entry.getData(
      new WritableStream<Uint8Array>({
        write(chunk) {
          size += chunk.length;
          if (size > entry.uncompressedSize) throw Error("Invalid entry size.");
          parts.push(chunk.slice());
        },
      }),
      { checkSignature: true },
    );
    return new Blob(parts);
  }
  const book = await new EPUB({
    loadBlob,
    loadText: async (name) => (await loadBlob(name))?.text() ?? null,
    getSize: (name) => files.get(name)?.uncompressedSize ?? 0,
  }).init();
  if (book.rendition.layout === "pre-paginated")
    throw Error("Fixed-layout EPUBs aren't supported yet.");
  const types = new Map(
    book.resources.manifest.map((item) => [item.href, item.mediaType]),
  );
  if (
    !book.sections.length ||
    book.sections.some(
      (s) => !s.size || !htmlTypes.includes(types.get(s.id) ?? ""),
    )
  )
    throw Error("Missing or unsupported EPUB chapters.");
  for (const section of book.sections) section.mediaOverlay = null;
  book.transformTarget.addEventListener("data", (e) => {
    const detail = (e as CustomEvent).detail;
    if (htmlTypes.includes(detail.type)) {
      detail.type = "text/html";
      detail.data = Promise.resolve(detail.data).then(async (data) =>
        chapter(typeof data === "string" ? data : await data.text()),
      );
    }
  });
  return book;
}

function label(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(label).filter(Boolean).join(", ");
  if (value && typeof value === "object")
    return label("name" in value ? value.name : Object.values(value)[0]);
  return "";
}
async function thumbnail(book: EPUB) {
  const cover = await book.getCover();
  if (!cover) return;
  return resizeCover(cover);
}
export async function resizeCover(cover: Blob) {
  const image = await createImageBitmap(cover, { resizeWidth: 320 });
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = Math.min(600, image.height);
  canvas.getContext("2d")!.drawImage(image, 0, 0, 320, canvas.height);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.83);
}
export async function describe(file: File) {
  if (!/\.epub$/i.test(file.name)) throw Error("Choose an EPUB file.");
  const book = await parseBook(file);
  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await file.arrayBuffer(),
    );
    return {
      id: Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
      title: label(book.metadata.title) || file.name.slice(0, -5),
      author: label(book.metadata.author) || "Unknown author",
      language: label(book.metadata.language),
      publisher: label(book.metadata.publisher),
      genre: label(book.metadata.subject),
      series: label((book.metadata.belongsTo as { series?: unknown })?.series),
      cover: await thumbnail(book).catch(() => undefined),
      added: Date.now(),
    };
  } finally {
    book.destroy();
  }
}
