import { invoke, isTauri } from "@tauri-apps/api/core";

export async function exportText(
  kind: "annotations" | "dictionary history",
  format: "md" | "json" | "csv",
  content: string,
) {
  if (isTauri())
    return invoke<boolean>("export_text", { kind, format, content });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  link.download = `Quire ${kind}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return true;
}
