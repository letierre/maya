import type { TaskArea } from "@/types";
import { getLocale } from "@/lib/language";

// ── Áreas da vida ──────────────────────────────────────────────────────────

export const AREA_CONFIG: Record<TaskArea, { emoji: string; hue: number; labelKey: string; shortLabelKey: string }> = {
  saude:           { emoji: "💚", hue: 160, labelKey: "area_saude", shortLabelKey: "area_short_saude" },
  carreira:        { emoji: "💼", hue: 220, labelKey: "area_carreira", shortLabelKey: "area_short_carreira" },
  financas:        { emoji: "💰", hue: 85,  labelKey: "area_financas", shortLabelKey: "area_short_financas" },
  relacionamentos: { emoji: "❤️", hue: 15,  labelKey: "area_relacionamentos", shortLabelKey: "area_short_relacionamentos" },
  desenvolvimento: { emoji: "🧠", hue: 270, labelKey: "area_desenvolvimento", shortLabelKey: "area_short_desenvolvimento" },
  familia:         { emoji: "🏡", hue: 40,  labelKey: "area_familia", shortLabelKey: "area_short_familia" },
  lazer:           { emoji: "🌊", hue: 185, labelKey: "area_lazer", shortLabelKey: "area_short_lazer" },
  espiritualidade: { emoji: "✨", hue: 300, labelKey: "area_espiritualidade", shortLabelKey: "area_short_espiritualidade" },
  outros:          { emoji: "⚪", hue: 200, labelKey: "area_outros", shortLabelKey: "area_short_outros" },
};

export const ALL_AREAS = Object.keys(AREA_CONFIG) as TaskArea[];

// As 8 áreas da vida (exclui "outros", removida da Roda da Vida)
export const LIFE_AREAS = ALL_AREAS.filter((a) => a !== "outros");

// Imagens da Roda da Vida para cada área — usadas no lugar dos emojis
// genéricos no seletor de área da agenda (módulo hub dia).
export const AREA_ICON_IMAGES: Record<TaskArea, string | null> = {
  saude: "/emojis/Saude-emoji-roda-da-vida.png",
  carreira: "/emojis/Carreira-emoji-roda-da-vida.png",
  financas: "/emojis/Financas-emoji-roda-da-vida.png",
  relacionamentos: "/emojis/Relacionamentos-emoji-roda-da-vida.png",
  desenvolvimento: "/emojis/Mente-emoji-roda-da-vida.png",
  familia: "/emojis/Familia-emoji-roda-da-vida.png",
  lazer: "/emojis/Lazer-emoji-roda-da-vida.png",
  espiritualidade: "/emojis/Espiritualidade-emoji-roda-da-vida.png",
  outros: null,
};

export const AREA_LABELS: Record<TaskArea, string> = {
  saude: "Saúde", carreira: "Carreira", financas: "Finanças",
  relacionamentos: "Relac.", desenvolvimento: "Mente", familia: "Família",
  lazer: "Lazer", espiritualidade: "Espirit.", outros: "Outros",
};

// ── Dias da semana ─────────────────────────────────────────────────────────

export const DAY_KEYS = ["dia_seg", "dia_ter", "dia_qua", "dia_qui", "dia_sex", "dia_sab", "dia_dom"];
export const DAY_NAMES = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const DAY_FULL = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

// Segunda-feira de referência (2024-01-01 é segunda) para derivar nomes de dia no idioma atual.
const REF_MONDAY = new Date("2024-01-01T12:00:00");

/** Nome curto do dia no idioma atual (0=Segunda..6=Domingo). */
export function dayShortName(i: number): string {
  const d = new Date(REF_MONDAY);
  d.setDate(d.getDate() + ((i + 7) % 7));
  return d.toLocaleDateString(getLocale(), { weekday: "short" }).replace(".", "");
}

/** Nome completo do dia no idioma atual (0=Segunda..6=Domingo). */
export function dayFullName(i: number): string {
  const d = new Date(REF_MONDAY);
  d.setDate(d.getDate() + ((i + 7) % 7));
  return d.toLocaleDateString(getLocale(), { weekday: "long" });
}

/** Nome curto do mês no idioma atual (0=Janeiro..11=Dezembro). */
export function monthShortName(m: number): string {
  return new Date(2024, m, 1).toLocaleDateString(getLocale(), { month: "short" }).replace(".", "").toUpperCase();
}

// ── Meses ──────────────────────────────────────────────────────────────────

export const MONTHS_SHORT = ["JAN","FEV","MAR","ABR","MAI","JUN","JUL","AGO","SET","OUT","NOV","DEZ"];
export const MONTHS_LOWER = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];

// ── Helpers de cor ─────────────────────────────────────────────────────────

export function ac(hue: number, l = 0.5, c = 0.12) { return `oklch(${l} ${c} ${hue})`; }
export function al(hue: number) { return `oklch(.95 .05 ${hue})`; }

// ── Input style padrão para modais ─────────────────────────────────────────

export const inputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "12px 14px",
  borderRadius: 12, border: "1.5px solid oklch(.82 .03 160)",
  background: "oklch(.98 .005 160)", fontFamily: "inherit",
  fontSize: 14, color: "oklch(.2 .02 160)", outline: "none",
};

// ── Helpers de data ────────────────────────────────────────────────────────

/** Retorna o label ex: "14 AGO – 20 AGO" para uma semana. */
export function weekRangeFromDate(baseDate?: string): string {
  const now = baseDate ? new Date(baseDate + "T12:00:00") : new Date();
  const mon = new Date(now);
  mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (d: Date) => `${d.getDate()} ${monthShortName(d.getMonth())}`;
  return `${fmt(mon)} – ${fmt(sun)}`;
}

/** Retorna segunda-feira de uma semana com offset (0=atual, 1=próxima, -1=anterior). */
export function getMondayForOffset(offset: number): string {
  const today = new Date();
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = d.getDay();
  const daysToMonday = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + daysToMonday + offset * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Label compacto da semana (ex: "14 AGO – 20 AGO"). */
export function weekLabelForOffset(offset: number): string {
  const mon = getMondayForOffset(offset);
  return weekRangeFromDate(mon);
}

/** Dia da semana atual (0=Seg..6=Dom). */
export function todayDow(): number {
  const d = new Date().getDay();
  return d === 0 ? 6 : d - 1;
}

/** Dia em formato ISO (YYYY-MM-DD) a partir de offset de semana + dia. */
export function dateForWeekDay(offset: number, dow: number): string {
  const mon = getMondayForOffset(offset);
  const d = new Date(mon + "T12:00:00");
  d.setDate(d.getDate() + dow);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
