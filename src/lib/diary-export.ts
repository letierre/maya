import { getLocale } from "@/lib/language";
import type { DiaryEntry } from "@/types";

const DIARY_MOOD_EMOJIS: Record<number, string> = {
  1: "😔", 2: "😕", 3: "😐", 4: "🙂", 5: "😊",
};

export function htmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8203;/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function dateLabel(e: DiaryEntry): string {
  const d = new Date(e.date + "T12:00:00");
  return d.toLocaleDateString(getLocale(), { day: "2-digit", month: "long", year: "numeric" });
}

function moodEmoji(e: DiaryEntry): string {
  return e.mood ? DIARY_MOOD_EMOJIS[e.mood] : "";
}

export function buildDiaryMarkdown(entries: DiaryEntry[]): string {
  const sorted = [...entries].sort((a, b) =>
    `${a.date} ${a.created_at || ""}`.localeCompare(`${b.date} ${b.created_at || ""}`)
  );
  const exportDate = new Date().toLocaleDateString(getLocale(), { day: "2-digit", month: "long", year: "numeric" });
  const parts: string[] = [
    "# Meu Diário",
    "",
    `Exportado em ${exportDate} · ${sorted.length} ${sorted.length === 1 ? "registro" : "registros"}`,
    "",
  ];
  for (const e of sorted) {
    const title = (e.title || "").trim();
    const mood = moodEmoji(e);
    const body = htmlToText(e.content || "");
    parts.push("---", "");
    parts.push(`## ${dateLabel(e)}${title ? ` · ${title}` : ""}${mood ? ` ${mood}` : ""}`);
    parts.push("");
    if (body) parts.push(body, "");
  }
  return parts.join("\n");
}

export function buildSingleEntryMarkdown(entry: DiaryEntry): string {
  const title = (entry.title || "").trim();
  const mood = moodEmoji(entry);
  const body = htmlToText(entry.content || "");
  const parts: string[] = [
    title ? `# ${title}` : "# Registro",
    "",
    `${dateLabel(entry)}${mood ? ` ${mood}` : ""}`,
    "",
  ];
  if (body) parts.push(body, "");
  return parts.join("\n");
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
