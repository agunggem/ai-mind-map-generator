import mammoth from "mammoth";
import JSZip from "jszip";
import type { GoogleGenAI } from "@google/genai";
import {
  getErrorStatus,
  getOrderedModels,
  markModelRateLimited,
} from "./geminiClient.js";

const MAX_ZIP_ENTRIES = 500;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB zip-bomb guard
const MAX_OUTPUT_CHARS = 450_000;

export interface ConversionResult {
  markdown: string;
  fileName: string;
  detectedFormat: string;
  wordCount: number;
  method: "direct" | "parser" | "ai-ocr";
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const PLAIN_TEXT_EXTS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".yaml",
  ".yml",
  ".log",
  ".ini",
  ".toml",
  ".tex",
]);

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

function stripHtmlToMarkdown(html: string): string {
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, "\n#### $1\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<(?:p|div|section|article|tr|br)\b[^>]*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|section|article|tr|table|ul|ol)>/gi, "\n")
    .replace(/<td[^>]*>/gi, " | ")
    .replace(/<th[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, "");

  text = decodeXmlEntities(text);
  return normalizeWhitespace(text);
}

function stripRtfToText(rtf: string): string {
  let text = rtf
    .replace(/\{\\[^{}]*\}/g, "")
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\tab/g, "\t")
    .replace(/\\line/g, "\n")
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, "")
    .replace(/[{}]/g, "");

  return normalizeWhitespace(text);
}

function formatCsvToMarkdown(csvText: string, delimiter = ","): string {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  if (rows.length === 0) return "";
  const headers = rows[0];
  const lines: string[] = [];
  lines.push(`| ${headers.join(" | ")} |`);
  lines.push(`| ${headers.map(() => "---").join(" | ")} |`);
  for (let r = 1; r < rows.length; r++) {
    const padded = headers.map((_, idx) =>
      (rows[r][idx] ?? "").replace(/\|/g, "\\|")
    );
    lines.push(`| ${padded.join(" | ")} |`);
  }
  return lines.join("\n");
}

function formatJsonToMarkdown(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson);
    const lines: string[] = [];

    const walk = (value: unknown, depth: number) => {
      const indent = "  ".repeat(Math.min(depth, 6));
      if (Array.isArray(value)) {
        value.forEach((item, idx) => {
          if (typeof item === "object" && item !== null) {
            lines.push(`${indent}- Item ${idx + 1}`);
            walk(item, depth + 1);
          } else {
            lines.push(`${indent}- ${String(item)}`);
          }
        });
      } else if (typeof value === "object" && value !== null) {
        for (const [k, v] of Object.entries(value)) {
          if (typeof v === "object" && v !== null) {
            if (depth === 0) {
              lines.push(`\n## ${k}`);
              walk(v, 1);
            } else {
              lines.push(`${indent}- **${k}**:`);
              walk(v, depth + 1);
            }
          } else {
            lines.push(`${indent}- **${k}**: ${String(v ?? "")}`);
          }
        }
      } else {
        lines.push(`${indent}${String(value ?? "")}`);
      }
    };

    walk(parsed, 0);
    return normalizeWhitespace(lines.join("\n"));
  } catch {
    return normalizeWhitespace(rawJson);
  }
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function safeLoadZip(buffer: Buffer): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer);
  const entryNames = Object.keys(zip.files);
  if (entryNames.length > MAX_ZIP_ENTRIES) {
    throw new Error("Arsip dokumen terlalu kompleks untuk diproses.");
  }

  let totalBytes = 0;
  for (const name of entryNames) {
    const file = zip.files[name];
    // Guard against zip bombs using internal uncompressed size metadata when present
    const uncompressedSize = (
      file as unknown as { _data?: { uncompressedSize?: number } }
    )._data?.uncompressedSize;
    if (typeof uncompressedSize === "number" && uncompressedSize > 0) {
      totalBytes += uncompressedSize;
      if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
        throw new Error("Ukuran konten dokumen melebihi batas aman (50 MB).");
      }
    }
  }
  return zip;
}

async function extractDocxToMarkdown(buffer: Buffer): Promise<string> {
  const htmlResult = await mammoth.convertToHtml({ buffer });
  const mdFromHtml = stripHtmlToMarkdown(htmlResult.value);
  if (mdFromHtml) {
    return mdFromHtml;
  }
  const rawResult = await mammoth.extractRawText({ buffer });
  return normalizeWhitespace(rawResult.value);
}

async function extractPptxToMarkdown(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? "0", 10);
      return numA - numB;
    });

  if (slideFiles.length === 0) {
    throw new Error("Tidak ditemukan slide di dalam berkas PowerPoint ini.");
  }

  const sections: string[] = [];
  for (let idx = 0; idx < slideFiles.length; idx++) {
    const xml = await zip.files[slideFiles[idx]].async("string");
    // Extract paragraphs (<a:p>) containing text runs (<a:t>)
    const paragraphs: string[] = [];
    const pMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) ?? [];
    for (const pXml of pMatches) {
      const tMatches = pXml.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) ?? [];
      const line = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
        .join("")
        .trim();
      if (line) {
        paragraphs.push(line);
      }
    }

    if (paragraphs.length > 0) {
      const [title, ...rest] = paragraphs;
      const body = rest.map((p) => `- ${p}`).join("\n");
      sections.push(
        `## Slide ${idx + 1}: ${title}${body ? `\n${body}` : ""}`
      );
    }
  }

  return normalizeWhitespace(sections.join("\n\n"));
}

async function extractXlsxToMarkdown(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer);

  // Load shared strings if present
  const sharedStrings: string[] = [];
  const sharedFile = zip.files["xl/sharedStrings.xml"];
  if (sharedFile) {
    const ssXml = await sharedFile.async("string");
    const siMatches = ssXml.match(/<si\b[\s\S]*?<\/si>/g) ?? [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? [];
      const val = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
        .join("");
      sharedStrings.push(val);
    }
  }

  // Load sheet names from workbook.xml if available
  const sheetNames: string[] = [];
  const workbookFile = zip.files["xl/workbook.xml"];
  if (workbookFile) {
    const wbXml = await workbookFile.async("string");
    const sheetTags = wbXml.match(/<sheet\b[^>]*>/g) ?? [];
    for (const tag of sheetTags) {
      const nameMatch = tag.match(/name="([^"]+)"/);
      if (nameMatch) {
        sheetNames.push(decodeXmlEntities(nameMatch[1]));
      }
    }
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/sheet(\d+)\.xml/i)?.[1] ?? "0", 10);
      const numB = parseInt(b.match(/sheet(\d+)\.xml/i)?.[1] ?? "0", 10);
      return numA - numB;
    });

  if (sheetFiles.length === 0) {
    throw new Error("Tidak ditemukan lembar kerja di dalam berkas Excel ini.");
  }

  const sheetBlocks: string[] = [];
  for (let sIdx = 0; sIdx < sheetFiles.length; sIdx++) {
    const xml = await zip.files[sheetFiles[sIdx]].async("string");
    const rowMatches = xml.match(/<row\b[\s\S]*?<\/row>/g) ?? [];
    const parsedRows: string[][] = [];

    for (const rowXml of rowMatches) {
      const cellMatches = rowXml.match(/<c\b[\s\S]*?<\/c>/g) ?? [];
      const cells: string[] = [];
      for (const cellXml of cellMatches) {
        const typeMatch = cellXml.match(/\bt="([^"]+)"/);
        const cellType = typeMatch?.[1] ?? "";

        let cellText = "";
        if (cellType === "inlineStr") {
          const tMatches = cellXml.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? [];
          cellText = tMatches
            .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, "")))
            .join("");
        } else {
          const vMatch = cellXml.match(/<v[^>]*>([\s\S]*?)<\/v>/);
          const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : "";
          if (cellType === "s") {
            const idx = parseInt(rawVal, 10);
            cellText = sharedStrings[idx] ?? rawVal;
          } else {
            cellText = rawVal;
          }
        }
        cells.push(cellText.trim().replace(/\s+/g, " "));
      }
      if (cells.some((c) => c.length > 0)) {
        parsedRows.push(cells);
      }
    }

    if (parsedRows.length > 0) {
      const sheetTitle = sheetNames[sIdx] || `Sheet ${sIdx + 1}`;
      const colCount = Math.max(...parsedRows.map((r) => r.length));
      const header = Array.from(
        { length: colCount },
        (_, i) => (parsedRows[0][i] || `Kolom ${i + 1}`).replace(/\|/g, "\\|")
      );
      const tableLines: string[] = [
        `## ${sheetTitle}`,
        `| ${header.join(" | ")} |`,
        `| ${header.map(() => "---").join(" | ")} |`,
      ];
      for (let r = 1; r < parsedRows.length; r++) {
        const rowCells = Array.from({ length: colCount }, (_, i) =>
          (parsedRows[r][i] || "").replace(/\|/g, "\\|")
        );
        tableLines.push(`| ${rowCells.join(" | ")} |`);
      }
      sheetBlocks.push(tableLines.join("\n"));
    }
  }

  return normalizeWhitespace(sheetBlocks.join("\n\n"));
}

async function extractOpenDocumentToMarkdown(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer);
  const contentFile = zip.files["content.xml"];
  if (!contentFile) {
    throw new Error("Berkas OpenDocument tidak memiliki konten yang valid.");
  }
  const xml = await contentFile.async("string");
  const text = xml
    .replace(/<text:h[^>]*>([\s\S]*?)<\/text:h>/gi, "\n## $1\n")
    .replace(/<text:p[^>]*>([\s\S]*?)<\/text:p>/gi, "\n$1\n")
    .replace(/<table:table-cell[^>]*>/gi, " | ")
    .replace(/<table:table-row[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  return normalizeWhitespace(decodeXmlEntities(text));
}

async function extractEpubToMarkdown(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer);
  const htmlFiles = Object.keys(zip.files)
    .filter((name) => /\.(xhtml|html|htm)$/i.test(name))
    .sort();

  const parts: string[] = [];
  for (const name of htmlFiles) {
    const html = await zip.files[name].async("string");
    const md = stripHtmlToMarkdown(html);
    if (md) parts.push(md);
  }
  return normalizeWhitespace(parts.join("\n\n"));
}

async function convertViaGeminiMultimodal(
  ai: GoogleGenAI,
  buffer: Buffer,
  mimeType: string,
  kind: "document" | "image",
  fileName: string
): Promise<string> {
  const base64Data = buffer.toString("base64");

  const prompt =
    kind === "image"
      ? `Ekstrak seluruh teks, diagram, poin, dan tabel yang terlihat pada gambar "${fileName}" ke dalam format Markdown yang bersih, terstruktur, dan akurat sesuai bahasa asli dokumen. Gunakan heading (#, ##, ###) dan bullet list secara rapi agar siap dipetakan menjadi mind map. Keluarkan HANYA isi Markdown tanpa komentar pembuka atau penutup.`
      : `Konversikan seluruh isi dokumen "${fileName}" ke dalam format Markdown yang bersih, terstruktur, dan lengkap sesuai bahasa asli dokumen. Pertahankan judul, bab, sub-bab (gunakan #, ##, ###), daftar poin, dan ringkasan tabel penting agar siap dipetakan menjadi mind map. Keluarkan HANYA isi Markdown tanpa komentar pembuka atau penutup.`;

  const contentBlock =
    kind === "image"
      ? { type: "image" as const, mime_type: mimeType, data: base64Data }
      : { type: "document" as const, mime_type: mimeType, data: base64Data };

  const modelsToTry = getOrderedModels();
  let lastError: unknown;
  let output = "";

  for (const model of modelsToTry) {
    try {
      const stream = await ai.interactions.create({
        model,
        input: [contentBlock, { type: "text", text: prompt }],
        ...(model === "gemini-3.5-flash-lite"
          ? {}
          : { generation_config: { thinking_level: "low" as const } }),
        stream: true,
        store: false,
      });

      output = "";
      for await (const event of stream) {
        if (
          event.event_type === "step.delta" &&
          event.delta.type === "text" &&
          event.delta.text
        ) {
          output += event.delta.text;
        }
      }
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      if (getErrorStatus(err) === 429) {
        markModelRateLimited(model);
        continue;
      }
      throw err;
    }
  }

  if (lastError) {
    throw lastError;
  }

  output = output.trim();
  // Strip outer markdown fence if wrapped
  const fenceMatch = output.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    output = fenceMatch[1].trim();
  }
  return normalizeWhitespace(output);
}

function finalizeResult(
  rawMarkdown: string,
  fileName: string,
  detectedFormat: string,
  method: ConversionResult["method"]
): ConversionResult {
  const trimmed =
    rawMarkdown.length > MAX_OUTPUT_CHARS
      ? rawMarkdown.slice(0, MAX_OUTPUT_CHARS) +
        "\n\n...(Sebagian teks dipotong karena melebihi batas panjang maksimum)"
      : rawMarkdown;

  if (!trimmed.trim()) {
    throw new Error(
      "Dokumen tidak mengandung teks yang dapat diekstrak. Pastikan berkas tidak kosong atau terproteksi kata sandi."
    );
  }

  const wordCount = trimmed.trim().split(/\s+/).filter(Boolean).length;
  return {
    markdown: trimmed,
    fileName,
    detectedFormat,
    wordCount,
    method,
  };
}

export async function convertDocumentBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  getAiClient: () => GoogleGenAI
): Promise<ConversionResult> {
  const ext = getExtension(fileName);
  const normalizedMime = (mimeType || "").toLowerCase();

  // 1. PDF -> Gemini native PDF document understanding & OCR
  if (ext === ".pdf" || normalizedMime === "application/pdf") {
    const ai = getAiClient();
    const md = await convertViaGeminiMultimodal(
      ai,
      buffer,
      "application/pdf",
      "document",
      fileName
    );
    return finalizeResult(md, fileName, "PDF", "ai-ocr");
  }

  // 2. Images -> Gemini Vision OCR to Markdown
  if (ext in IMAGE_MIME_BY_EXT || normalizedMime.startsWith("image/")) {
    const resolvedMime =
      IMAGE_MIME_BY_EXT[ext] ||
      (normalizedMime.startsWith("image/") ? normalizedMime : "image/png");
    const ai = getAiClient();
    const md = await convertViaGeminiMultimodal(
      ai,
      buffer,
      resolvedMime,
      "image",
      fileName
    );
    return finalizeResult(
      md,
      fileName,
      `Gambar (${ext.replace(".", "").toUpperCase() || "IMAGE"})`,
      "ai-ocr"
    );
  }

  // 3. Word (.docx)
  if (
    ext === ".docx" ||
    normalizedMime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const md = await extractDocxToMarkdown(buffer);
    return finalizeResult(md, fileName, "Word (DOCX)", "parser");
  }

  // 4. PowerPoint (.pptx)
  if (
    ext === ".pptx" ||
    normalizedMime ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    const md = await extractPptxToMarkdown(buffer);
    return finalizeResult(md, fileName, "PowerPoint (PPTX)", "parser");
  }

  // 5. Excel (.xlsx)
  if (
    ext === ".xlsx" ||
    normalizedMime ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    const md = await extractXlsxToMarkdown(buffer);
    return finalizeResult(md, fileName, "Excel (XLSX)", "parser");
  }

  // 6. OpenDocument (.odt, .odp, .ods)
  if (ext === ".odt" || ext === ".odp" || ext === ".ods") {
    const md = await extractOpenDocumentToMarkdown(buffer);
    return finalizeResult(
      md,
      fileName,
      `OpenDocument (${ext.slice(1).toUpperCase()})`,
      "parser"
    );
  }

  // 7. EPUB
  if (ext === ".epub" || normalizedMime === "application/epub+zip") {
    const md = await extractEpubToMarkdown(buffer);
    return finalizeResult(md, fileName, "EPUB", "parser");
  }

  // 8. HTML
  if (ext === ".html" || ext === ".htm" || normalizedMime === "text/html") {
    const md = stripHtmlToMarkdown(buffer.toString("utf-8"));
    return finalizeResult(md, fileName, "HTML", "parser");
  }

  // 9. RTF
  if (
    ext === ".rtf" ||
    normalizedMime === "application/rtf" ||
    normalizedMime === "text/rtf"
  ) {
    const md = stripRtfToText(buffer.toString("utf-8"));
    return finalizeResult(md, fileName, "RTF", "parser");
  }

  // 10. CSV / TSV
  if (ext === ".csv" || ext === ".tsv" || normalizedMime === "text/csv") {
    const delimiter = ext === ".tsv" ? "\t" : ",";
    const md = formatCsvToMarkdown(buffer.toString("utf-8"), delimiter);
    return finalizeResult(
      md,
      fileName,
      ext === ".tsv" ? "TSV" : "CSV",
      "parser"
    );
  }

  // 11. JSON
  if (ext === ".json" || normalizedMime === "application/json") {
    const md = formatJsonToMarkdown(buffer.toString("utf-8"));
    return finalizeResult(md, fileName, "JSON", "parser");
  }

  // 12. XML
  if (
    ext === ".xml" ||
    normalizedMime === "application/xml" ||
    normalizedMime === "text/xml"
  ) {
    const md = stripHtmlToMarkdown(buffer.toString("utf-8"));
    return finalizeResult(md, fileName, "XML", "parser");
  }

  // 13. Plain text / Markdown / code / fallback UTF-8 text files
  if (PLAIN_TEXT_EXTS.has(ext) || normalizedMime.startsWith("text/")) {
    const md = normalizeWhitespace(buffer.toString("utf-8"));
    return finalizeResult(
      md,
      fileName,
      ext === ".md" || ext === ".markdown" ? "Markdown" : "Teks",
      "direct"
    );
  }

  // 14. Legacy binary Office (.doc, .xls, .ppt) helpful guidance
  if (ext === ".doc" || ext === ".xls" || ext === ".ppt") {
    throw new Error(
      `Format lama (${ext.toUpperCase()}) belum didukung langsung. Simpan ulang berkas sebagai ${ext.toUpperCase()}X atau PDF, lalu unggah kembali.`
    );
  }

  // 15. Best-effort UTF-8 check for other text-based files (e.g., .sql, .py, .ts, .bib)
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  const hasNullByte = sample.includes(0);
  if (!hasNullByte) {
    const text = normalizeWhitespace(buffer.toString("utf-8"));
    if (text.length > 0) {
      return finalizeResult(
        text,
        fileName,
        ext ? ext.slice(1).toUpperCase() : "Teks",
        "direct"
      );
    }
  }

  throw new Error(
    `Format berkas "${ext || normalizedMime || "tidak dikenal"}" tidak didukung. Gunakan PDF, DOCX, PPTX, XLSX, ODT/ODS/ODP, EPUB, HTML, RTF, CSV, JSON, TXT, MD, atau Gambar (PNG/JPG/WEBP).`
  );
}
