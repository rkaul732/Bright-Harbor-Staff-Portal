import { unzipSync, strFromU8 } from "fflate";

function csv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell); if (row.some(Boolean)) rows.push(row);
  if (quoted) throw new Error("The CSV file has an unclosed quoted cell.");
  return rows;
}
function xlsx(bytes: Uint8Array): string[][] {
  const zip = unzipSync(bytes);
  const read = (path: string) => zip[path] ? new DOMParser().parseFromString(strFromU8(zip[path]), "application/xml") : null;
  const book = read("xl/workbook.xml");
  const sheet = read("xl/worksheets/sheet1.xml");
  if (!book || !sheet || sheet.querySelector("parsererror")) throw new Error("Could not read the first worksheet.");
  const shared = Array.from(read("xl/sharedStrings.xml")?.getElementsByTagName("si") ?? []).map(si => Array.from(si.getElementsByTagName("t")).map(t => t.textContent ?? "").join(""));
  return Array.from(sheet.getElementsByTagName("row")).map(row => {
    const values: string[] = [];
    for (const cell of Array.from(row.getElementsByTagName("c"))) {
      const letters = cell.getAttribute("r")?.match(/^[A-Z]+/)?.[0] ?? "A";
      const index = [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      const raw = cell.getElementsByTagName("v")[0]?.textContent ?? cell.getElementsByTagName("t")[0]?.textContent ?? "";
      values[index] = cell.getAttribute("t") === "s" ? shared[Number(raw)] ?? "" : raw;
    }
    return Array.from({ length: values.length }, (_, i) => values[i] ?? "");
  }).filter(row => row.some(Boolean));
}
export async function readSpreadsheet(file: File) {
  if (file.size > 2_000_000) throw new Error("Choose a spreadsheet under 2 MB.");
  const rows = /\.xlsx$/i.test(file.name) ? xlsx(new Uint8Array(await file.arrayBuffer())) : csv(await file.text());
  if (rows.length < 2) throw new Error("The spreadsheet needs a header row and at least one staff row.");
  if (rows.length > 501) throw new Error("Import up to 500 staff rows at a time.");
  return { headers: rows[0].map(x => x.trim().replace(/^\uFEFF/, "")), rows: rows.slice(1) };
}
