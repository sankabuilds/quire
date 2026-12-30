// Regenerate on dependency updates. The checked-in snapshot keeps the browser
// preview and packaged app independent of Cargo and network access at runtime.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const read = (path) =>
  readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();
const json = (path) => JSON.parse(read(path));
const entries = [];
const texts = [];
function add(group, name, version, license, notices) {
  if (!license || !notices.length || notices.some((text) => !text))
    throw Error(`Review missing license for ${name} ${version}`);
  const ids = notices.map((text) => {
    const index = texts.indexOf(text);
    return index < 0 ? texts.push(text) - 1 : index;
  });
  entries.push({ group, name, version, license, ids });
}
function notices(dir) {
  return readdirSync(dir)
    .filter((name) =>
      /^(?:unlicen[sc]e|licen[sc]e|copying|notice)(?:[.-].+)?$/i.test(name),
    )
    .sort()
    .map((name) => read(join(dir, name)));
}

for (const [dir, pkg] of Object.entries(json("package-lock.json").packages)) {
  if (
    !dir ||
    pkg.dev ||
    pkg.optional ||
    dir.includes("/@types/") ||
    dir.endsWith("/csstype")
  )
    continue;
  const { name, version } = json(join(dir, "package.json"));
  if (version !== pkg.version)
    throw Error(`Run npm ci before collecting ${name}`);
  const files = notices(dir);
  if (name === "idb-keyval" && !files.length)
    files.push(read("node_modules/@tauri-apps/api/LICENSE-APACHE-2.0"));
  const font = name.startsWith("@fontsource-variable/");
  add(font ? "Fonts" : "Interface", name, version, pkg.license, files);
}

// Upstream notices missing from the packaged sources:
// github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE
// github.com/101arrowz/fflate/blob/v0.8.2/LICENSE
function mit(copyright) {
  const license = read("node_modules/foliate-js/LICENSE");
  if (!license.includes("2022 John Factotum"))
    throw Error("Review MIT notice template");
  return license.replace("2022 John Factotum", copyright);
}
add("Interface", "fflate (Foliate)", "", "MIT", [mit("2023 Arjun Barrett")]);
add("Interface", "zip.js (Foliate)", "", "BSD-3-Clause", [
  read("node_modules/@zip.js/zip.js/LICENSE"),
]);

const target = "x86_64-pc-windows-msvc";
function cargo(...args) {
  return execFileSync("cargo", [...args, "--locked"], {
    cwd: "src-tauri",
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}
const { packages } = JSON.parse(
  cargo("metadata", "--format-version", "1", "--filter-platform", target),
);
const runtime = new Set(
  cargo("tree", "--target", target, "--edges", "normal", "--prefix", "none")
    .split(/\r?\n/)
    .map((line) => line.split(" (")[0])
    .filter(Boolean),
);
const native = packages.filter(
  (p) => p.source && runtime.has(`${p.name} v${p.version}`),
);
if (native.length !== runtime.size - 1)
  throw Error("Review unmatched Cargo packages");
function sharedLicense(name) {
  const pkg = native.find((p) => p.name === name);
  return read(join(dirname(pkg.manifest_path), "LICENSE"));
}
for (const pkg of native) {
  const files = notices(dirname(pkg.manifest_path));
  if (!files.length) {
    if (pkg.name.startsWith("webview2-com")) files.push(mit("2021 Bill Avery"));
    if (pkg.name === "alloc-stdlib")
      files.push(sharedLicense("alloc-no-stdlib"));
    if (pkg.name === "selectors") files.push(sharedLicense("cssparser"));
  }
  add("Desktop", pkg.name, pkg.version, pkg.license, files);
  if (pkg.name === "libsqlite3-sys") {
    const source = read(
      join(dirname(pkg.manifest_path), "sqlite3", "sqlite3.c"),
    ).slice(0, 4000);
    const version = source.match(/version ([\d.]+)\. /)?.[1];
    const disclaimer = source.match(
      /The author disclaims copyright[^]*?than you give\./,
    )?.[0];
    if (!version || !disclaimer) throw Error("Review SQLite source notice");
    add("Desktop", "SQLite", version, "Public domain", [
      disclaimer.replaceAll("\n**", "\n"),
    ]);
  }
}
const output = "src/notices.json";
const content = JSON.stringify({ entries, texts });
if (process.argv.includes("--check")) {
  if (read(output) !== content)
    throw Error("Refresh notices with npm run licenses");
} else {
  writeFileSync(output, content + "\n");
}
console.log(`${entries.length} packages, ${texts.length} distinct notices`);
