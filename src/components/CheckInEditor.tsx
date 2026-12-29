"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getLocalDate } from "@/lib/utils";
import { compressImage, uploadToCloud, photoUrl } from "@/lib/photo-storage";
import { MOOD_CHIPS, getMoodLabel } from "@/lib/checkin-moods";
import { useTranslation } from "@/lib/useTranslation";
import { t } from "@/lib/i18n";
import { getLanguage } from "@/lib/language";
import { DEFAULT_DAILY_KCAL } from "@/lib/meal-utils";
import { SLEPT_WELL_MIN_QUALITY } from "@/lib/checkin-constants";
import { MetaCheckinCard } from "@/components/MetaCheckinCard";

// ── Constants ─────────────────────────────────────────────────────────────────

export const HABIT_ORDER = [
  "drank_water",
  "slept_well",
  "took_medication",
  "talked_to_someone",
  "meditation",
  "prayer",
  "breathing",
  "visualization",
  "creative_activity",
  "walked",
  "ran",
  "strength_training",
  "read",
  "did_something_enjoyable",
  "worked_on_goals",
  "bowel_movement",
  "felt_judged",
] as const;

type HabitKey = typeof HABIT_ORDER[number];

// Grupos renderizados como passos multi-select (chips), não como pergunta Sim/Não.
export const MEDITATION_KEYS = ["meditation", "prayer", "breathing"] as const;
export const EXERCISE_KEYS = ["walked", "ran", "strength_training"] as const;

interface HabitCopy { emoji: string; labelKey: string; aKey: string; bKey: string; }

export const HABIT_COPY: Record<string, HabitCopy> = {
  drank_water:                 { emoji: "💧", labelKey: "ck_habit_drank_water",       aKey: "sim", bKey: "ck_not_yet" }, // substituído por WaterStep — mantido para EditCheckInView
  slept_well:                  { emoji: "😴", labelKey: "ck_habit_slept_well",        aKey: "sim", bKey: "ck_no_not_much" },
  took_medication:             { emoji: "💊", labelKey: "ck_habit_took_medication",   aKey: "sim", bKey: "ck_forgot" },
  talked_to_someone:           { emoji: "🗣️", labelKey: "ck_habit_talked_to_someone", aKey: "sim", bKey: "ck_not_yet" },
  meditation:                  { emoji: "🧘", labelKey: "ck_habit_meditation",        aKey: "sim", bKey: "ck_not_yet" },
  prayer:                      { emoji: "🙏", labelKey: "ck_habit_prayer",            aKey: "sim", bKey: "ck_not_yet" },
  breathing:                   { emoji: "🌬️", labelKey: "ck_habit_breathing",         aKey: "sim", bKey: "ck_not_yet" },
  visualization:               { emoji: "🌄", labelKey: "ck_habit_visualization",     aKey: "sim", bKey: "ck_not_yet" },
  creative_activity:           { emoji: "🎨", labelKey: "ck_habit_creative",          aKey: "sim", bKey: "ck_not_yet" },
  walked:                      { emoji: "🚶", labelKey: "ck_habit_walked",            aKey: "sim", bKey: "ck_not_yet" },
  ran:                         { emoji: "🏃", labelKey: "ck_habit_ran",               aKey: "sim", bKey: "ck_not_yet" },
  strength_training:           { emoji: "🏋️", labelKey: "ck_habit_strength",          aKey: "sim", bKey: "ck_not_yet" },
  read:                        { emoji: "📖", labelKey: "ck_habit_read",              aKey: "sim", bKey: "ck_not_yet" },
  did_something_enjoyable:     { emoji: "😊", labelKey: "ck_habit_enjoyable",         aKey: "sim", bKey: "ck_not_yet" },
  worked_on_goals:             { emoji: "🎯", labelKey: "ck_habit_goals",             aKey: "sim", bKey: "nao" },
  bowel_movement:              { emoji: "🚽", labelKey: "ck_habit_bowel",             aKey: "sim", bKey: "ck_not_yet" },
  felt_judged:                 { emoji: "⚖️", labelKey: "ck_habit_judged",            aKey: "sim", bKey: "nao" },
};

// Toggle segmentado de hábito: mostra as DUAS respostas lado a lado
// (esquerda = "Sim", direita = "Ainda não"/"Não") e o usuário escolhe uma.
// A escolhida fica colorida dentro da "bolinha" (roxo = fez, vermelho = não fez).
// Largura fixa → o "Sim" fica alinhado verticalmente em todos os hábitos.
export function HabitToggle({ value, onChange, aLabel = "Sim", bLabel = "Não" }: {
  value: boolean;
  onChange: (v: boolean) => void;
  aLabel?: string;
  bLabel?: string;
}) {
  return (
    <div
      role="group"
      style={{
        display: "flex", alignItems: "center", flexShrink: 0,
        width: 140, padding: 3, gap: 2, borderRadius: 9999,
        background: "oklch(0.21 0.016 270)",
        border: "1px solid oklch(0.5 0.12 270 / .3)",
      }}
    >
      <button
        type="button"
        aria-pressed={value}
        onClick={() => onChange(true)}
        style={{
          flex: 1, padding: "9px 0", borderRadius: 9999, border: 0, cursor: "pointer",
          fontFamily: "inherit", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap", lineHeight: 1,
          textAlign: "center", minWidth: 0,
          background: value ? "#7C5CFF" : "transparent",
          color: value ? "#fff" : "var(--muted-foreground)",
          transition: "background .15s ease, color .15s ease",
        }}
      >
        {aLabel}
      </button>
      <button
        type="button"
        aria-pressed={!value}
        onClick={() => onChange(false)}
        style={{
          flex: 1, padding: "9px 0", borderRadius: 9999, border: 0, cursor: "pointer",
          fontFamily: "inherit", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap", lineHeight: 1,
          textAlign: "center", minWidth: 0,
          background: !value ? "rgba(255,77,77,0.55)" : "transparent",
          color: !value ? "#fff" : "var(--muted-foreground)",
          transition: "background .15s ease, color .15s ease",
        }}
      >
        {bLabel}
      </button>
    </div>
  );
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CheckInAnswers {
  date: string;
  feeling: string;
  mood_tags: string[];
  gratitude: string;
  gratitude_photos: string[];
  suicidal_thoughts: boolean;
  drank_water: boolean;
  water_cups: number;
  slept_well: boolean;
  sleep_quality: number | null;
  sleep_start_time: string;
  sleep_end_time: string;
  sleep_interruptions: number;
  took_medication: boolean;
  talked_to_someone: boolean;
  meditation: boolean;
  prayer: boolean;
  breathing: boolean;
  visualization: boolean;
  creative_activity: boolean;
  walked: boolean;
  ran: boolean;
  strength_training: boolean;
  read: boolean;
  did_something_enjoyable: boolean;
  worked_on_goals: boolean;
  bowel_movement: boolean;
  felt_judged: boolean;
  ate_well: boolean;
}

export function defaultAnswers(): CheckInAnswers {
  return {
    date: getLocalDate(),
    feeling: "",
    mood_tags: [],
    gratitude: "",
    gratitude_photos: [],
    suicidal_thoughts: false,
    drank_water: false,
    water_cups: 0,
    slept_well: false,
    sleep_quality: null,
    sleep_start_time: "",
    sleep_end_time: "",
    sleep_interruptions: 0,
    took_medication: false,
    talked_to_someone: false,
    meditation: false,
    prayer: false,
    breathing: false,
    visualization: false,
    creative_activity: false,
    walked: false,
    ran: false,
    strength_training: false,
    read: false,
    did_something_enjoyable: false,
    worked_on_goals: false,
    bowel_movement: false,
    felt_judged: false,
    ate_well: false,
  };
}

function arraysEqual(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

// Compara os campos que o editor altera (sono é read-only e não entra aqui).
// Reutilizada pelo editor de check-in passado (/check-in/[id]) e pelo modo
// "editar" do check-in de hoje (/check-in) para o botão "Salvar alterações"
// só habilitar quando há mudança real.
export function answersEqual(a: CheckInAnswers, b: CheckInAnswers): boolean {
  const keys: (keyof CheckInAnswers)[] = [
    "date", "feeling", "gratitude", "suicidal_thoughts", "drank_water", "water_cups",
    "took_medication", "talked_to_someone", "meditation", "prayer", "breathing",
    "creative_activity", "walked", "ran", "strength_training", "read",
    "did_something_enjoyable", "worked_on_goals", "bowel_movement", "felt_judged", "ate_well",
    "sleep_quality", "sleep_start_time", "sleep_end_time", "sleep_interruptions",
  ];
  for (const k of keys) if (a[k] !== b[k]) return false;
  if (!arraysEqual(a.mood_tags ?? [], b.mood_tags ?? [])) return false;
  if (!arraysEqual(a.gratitude_photos ?? [], b.gratitude_photos ?? [])) return false;
  return true;
}

export function getHabitLabel(key: string, context: Record<string, boolean>): string {
  const lang = getLanguage();
  if (key === "creative_activity") {
    return context.has_creative_hobby ? t(lang, "ck_habit_creative_hobby") : t(lang, "ck_habit_creative");
  }
  return t(lang, HABIT_COPY[key]?.labelKey ?? key);
}

// Salva o log de sono a partir das respostas do editor (usado no save do editor).
export function saveSleepLogFromAnswers(answers: CheckInAnswers) {
  if (answers.sleep_quality == null) return;
  const sleepStart = answers.sleep_start_time ? `${answers.date}T${answers.sleep_start_time}:00-03:00` : null;
  let sleepEnd: string | null = null;
  let durationMin: number | null = null;
  if (answers.sleep_start_time && answers.sleep_end_time) {
    const [sh, sm] = answers.sleep_start_time.split(":").map(Number);
    const [eh, em] = answers.sleep_end_time.split(":").map(Number);
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    const crossMidnight = endMin <= startMin;
    const endDate = crossMidnight
      ? new Date(new Date(answers.date + "T12:00:00").getTime() + 86400000).toISOString().split("T")[0]
      : answers.date;
    sleepEnd = `${endDate}T${answers.sleep_end_time}:00-03:00`;
    durationMin = crossMidnight ? (24 * 60 - startMin) + endMin : endMin - startMin;
  }
  return fetch("/api/sleep", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      date: answers.date,
      quality: answers.sleep_quality,
      duration_min: durationMin,
      sleep_start: sleepStart,
      sleep_end: sleepEnd,
      interruptions: answers.sleep_interruptions ?? 0,
      source: "checkin",
    }),
  }).catch(() => {});
}

// ── Indicadores visuais do dia ────────────────────────────────────────────────

const SLEEP_EMOJIS = [
  { emoji: "😩", labelKey: "sono_qualidade_1", quality: 1 },
  { emoji: "😕", labelKey: "sono_qualidade_2", quality: 2 },
  { emoji: "😐", labelKey: "sono_qualidade_3", quality: 3 },
  { emoji: "🙂", labelKey: "sono_qualidade_4", quality: 4 },
  { emoji: "😊", labelKey: "sono_qualidade_5", quality: 5 },
];

const SLEEP_GOAL_MIN = 8 * 60; // meta de 8h de sono

function DayProgressBar({ pct, color = "#7C5CFF" }: { pct: number; color?: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div style={{ height: 6, borderRadius: 9999, background: "var(--divider)", overflow: "hidden" }}>
      <div style={{
        width: `${clamped}%`, height: "100%", borderRadius: 9999,
        background: color, transition: "width .3s ease",
      }} />
    </div>
  );
}

function formatSleepDuration(min: number | null): string {
  if (min == null) return "";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h <= 0) return `${m}min`;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

// ── Water widgets ─────────────────────────────────────────────────────────────

export const WATER_GOAL   = 4;   // 4 copos × 250ml = 1L
export const WATER_MAX    = 12;  // 12 copos × 250ml = 3L
export const ML_PER_CUP   = 250;

function CupIcon({ filled, size = 28 }: { filled: boolean; size?: number }) {
  const w = size * 0.85;
  const h = size;
  const fillColor = "#7C5CFF";
  const emptyStroke = "oklch(0.5 0.06 270 / .45)";
  return (
    <svg width={w} height={h} viewBox="0 0 22 28" fill="none">
      <path d="M3 2 L5.5 22 H16.5 L19 2 H3Z"
        fill={filled ? "oklch(0.5 0.13 270 / .22)" : "var(--divider)"}
        stroke={filled ? fillColor : emptyStroke}
        strokeWidth="1.6" strokeLinejoin="round"
      />
      <path d="M5.5 22 H16.5 L15.5 26 H6.5 Z"
        fill={filled ? "oklch(0.5 0.13 270 / .3)" : "var(--divider)"}
        stroke={filled ? fillColor : emptyStroke}
        strokeWidth="1.6" strokeLinejoin="round"
      />
      {filled && (
        <path d="M6.5 17 Q11 14 15.5 17 L16.5 22 H5.5 Z"
          fill="oklch(0.5 0.15 270 / .35)"
        />
      )}
    </svg>
  );
}

export function WaterCupSelector({ cups, size, onChange }: {
  cups: number;
  size?: number;
  onChange: (n: number) => void;
}) {
  const { t } = useTranslation();
  const displayCount = Math.max(cups, WATER_GOAL);
  const cupW = size ?? 52;
  const totalMl = cups * ML_PER_CUP;
  const goalMl  = WATER_GOAL * ML_PER_CUP;
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {Array.from({ length: displayCount }).map((_, i) => {
          const filled = i < cups;
          const isLastFilled = filled && i === cups - 1;
          // click empty cup → fill up to that cup; click last filled → remove it
          const handleClick = isLastFilled
            ? () => onChange(cups - 1)
            : !filled
              ? () => onChange(i + 1)
              : undefined;
          return (
            <button key={i} type="button"
              onClick={handleClick}
              style={{
                width: cupW, height: cupW * 1.15,
                borderRadius: 14, border: 0, cursor: handleClick ? "pointer" : "default",
                background: filled ? "oklch(0.5 0.12 270 / .1)" : "oklch(0.14 0.012 270)",
                backdropFilter: "blur(8px)",
                outline: isLastFilled
                  ? "2.5px solid oklch(0.5 0.12 270 / .5)"
                  : i === WATER_GOAL - 1 && filled
                    ? "2px solid oklch(0.5 0.12 270 / .25)"
                    : "1px solid oklch(0.5 0.12 270 / .1)",
                display: "flex", alignItems: "center", justifyContent: "center",
                transition: "all .15s ease",
                position: "relative",
              }}>
              <CupIcon filled={filled} size={cupW * 0.58} />
              {isLastFilled && (
                <span style={{
                  position: "absolute", top: 4, right: 5,
                  fontSize: 9, color: "#7C5CFF", fontWeight: 700, lineHeight: 1,
                }}>−</span>
              )}
            </button>
          );
        })}
        {cups < WATER_MAX && (
          <button type="button" onClick={() => onChange(cups + 1)} style={{
            width: cupW, height: cupW * 1.15,
            borderRadius: 14, border: "1.5px dashed oklch(0.5 0.12 270 / .3)",
            cursor: "pointer",
            background: "oklch(0.14 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
            display: "flex", alignItems: "center", justifyContent: "center",
            transition: "background .15s ease",
          }}>
            <span style={{ fontSize: 24, color: "#7C5CFF", fontWeight: 300, lineHeight: 1 }}>+</span>
          </button>
        )}
      </div>
      <p style={{
        margin: "10px 0 0", fontSize: 13,
        color: cups >= WATER_GOAL ? "#e0d6ff" : "var(--muted-foreground)",
      }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}>{totalMl}ml</span>
        {" · "}{t("ck_water_per_cup")}{" · "}
        {cups >= WATER_GOAL
          ? t("ck_water_goal_reached")
          : t("ck_water_remaining", { ml: String(goalMl - totalMl) })}
      </p>
    </div>
  );
}

// ── Chips multi-select ────────────────────────────────────────────────────────

export const MEDITATION_OPTIONS = [
  { key: "meditation", emoji: "🧘", labelKey: "ck_meditated" },
  { key: "prayer", emoji: "🙏", labelKey: "ck_prayed" },
  { key: "breathing", emoji: "🌬️", labelKey: "ck_breathed" },
];

export const EXERCISE_OPTIONS = [
  { key: "walked", emoji: "🚶", labelKey: "ck_walked_past" },
  { key: "ran", emoji: "🏃", labelKey: "ck_ran_past" },
  { key: "strength_training", emoji: "🏋️", labelKey: "ck_habit_strength" },
];

export function HabitChipSelector({ options, selected, onToggle }: {
  options: { key: string; emoji: string; labelKey: string }[];
  selected: Record<string, boolean>;
  onToggle: (key: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`, gap: 8 }}>
      {options.map((o) => {
        const active = !!selected[o.key];
        return (
          <button key={o.key} type="button" onClick={() => onToggle(o.key)} style={{
            padding: "14px 6px", borderRadius: 14, border: 0, cursor: "pointer",
            fontFamily: "inherit", minWidth: 0,
            display: "flex", flexDirection: "column", alignItems: "center", gap: 7,
            transition: "all .15s ease",
            background: active ? "#7C5CFF" : "oklch(0.14 0.012 270)",
            color: active ? "#fff" : "var(--foreground)",
            outline: active ? "2px solid oklch(0.5 0.12 270 / .5)" : "1px solid oklch(0.5 0.12 270 / .1)",
            boxShadow: active ? "0 3px 10px -2px oklch(0.5 0.12 270 / .5)" : "none",
          }}>
            <span style={{ fontSize: 24, lineHeight: 1 }}>{o.emoji}</span>
            <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.25, textAlign: "center" }}>
              {t(o.labelKey)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ── EditCheckInView — editor do check-in (mesmo dia ou histórico) ─────────────

export function EditCheckInView({ answers, setAnswers, enabledKeys, context, gender, onSave, onClose, saving, todaySleep, dirty, eyebrow, title }: {
  answers: CheckInAnswers;
  setAnswers: React.Dispatch<React.SetStateAction<CheckInAnswers>>;
  enabledKeys: string[];
  context: Record<string, boolean>;
  gender: string;
  onSave: () => void;
  onClose: () => void;
  saving: boolean;
  todaySleep: { quality: number | null; duration_min: number | null } | null;
  /** false = usuário ainda não alterou nada → botão esmaecido/desabilitado. */
  dirty?: boolean;
  eyebrow?: string;
  title?: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const eyebrowText = eyebrow ?? t("editar_checkin");
  const titleText = title ?? t("ck_what_changed");
  const feelingRef = useRef<HTMLDivElement>(null);
  const gratitudeRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (feelingRef.current && answers.feeling) feelingRef.current.innerText = answers.feeling;
    if (gratitudeRef.current && answers.gratitude) gratitudeRef.current.innerText = answers.gratitude;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [meals, setMeals] = useState<{ macros: { calorias_kcal: number } | null }[]>([]);

  useEffect(() => {
    fetch(`/api/meals?date=${answers.date}`)
      .then((r) => r.json())
      .then((data) => { if (Array.isArray(data)) setMeals(data); })
      .catch(() => {});
  }, [answers.date]);

  // Auto-calc fields: not shown as manual toggles
  const autoKeys = new Set(["slept_well", "ate_well", "worked_on_goals"]);
  // Grupos multi-select renderizados como chips (não como Sim/Não)
  const groupedKeys = new Set<string>([...MEDITATION_KEYS, ...EXERCISE_KEYS]);
  const habitsToShow = HABIT_ORDER.filter((key) => !autoKeys.has(key) && !groupedKeys.has(key) && enabledKeys.includes(key));
  const hasConfirm = enabledKeys.includes("suicidal_thoughts");

  // Score: all enabled habits minus suicidal/felt_judged
  const scoreKeys = enabledKeys.filter((k) => k !== "suicidal_thoughts" && k !== "felt_judged");
  const score = scoreKeys.filter((k) => answers[k as HabitKey] === true).length;
  const scoreTotal = scoreKeys.length;

  // Indicadores visuais (comida / sono)
  const mealCount = meals.length;
  const kcal = meals.reduce((sum, m) => sum + (m.macros?.calorias_kcal ?? 0), 0);
  const kcalPct = Math.round((kcal / DEFAULT_DAILY_KCAL) * 100);
  const sleepMin = todaySleep?.duration_min ?? null;
  const sleepPct = sleepMin != null ? Math.round((sleepMin / SLEEP_GOAL_MIN) * 100) : 0;
  const hasSleepLog = todaySleep != null;

  const handlePhotoAdd = async (file: File) => {
    try {
      const compressed = await compressImage(file);
      const path = await uploadToCloud(compressed, "diary");
      setAnswers((a) => ({ ...a, gratitude_photos: [...a.gratitude_photos, path] }));
    } catch {
      toast.error(t("ck_erro_imagem"));
    }
  };

  const isDirty = dirty !== false;

  return (
    <div style={{
      width: "100%", minHeight: "100dvh", overflowY: "auto",
      fontFamily: "var(--font-sans)", color: "var(--foreground)",
      background: "oklch(0.12 0.012 270)",
      paddingBottom: 100,
    }}>
      {/* Close */}
      <button type="button" onClick={() => {
        if (isDirty && !window.confirm(t("ck_discard_confirm"))) return;
        onClose();
      }} aria-label={t("ck_fechar")} style={{
        position: "fixed", top: 14, left: 16, zIndex: 10,
        width: 36, height: 36, borderRadius: 9999, border: 0, cursor: "pointer",
        background: "oklch(0.16 0.012 270 / 0.85)", backdropFilter: "blur(12px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        boxShadow: "0 1px 3px oklch(0.28 0.02 270 / .06)",
      }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>

      {/* Ver seus dados */}
      <button type="button" onClick={() => router.push("/check-in/dados")} style={{
        position: "fixed", top: 14, right: 16, zIndex: 10,
        height: 36, padding: "0 14px", borderRadius: 9999, border: 0, cursor: "pointer",
        background: "#7C5CFF", color: "#fff", fontFamily: "inherit",
        fontSize: 12.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 5,
        boxShadow: "0 1px 3px oklch(0.28 0.02 270 / .06)",
      }}>
        <span style={{ fontSize: 14, lineHeight: 1 }}>📊</span> {t("ck_dados_ver")}
      </button>

      {/* Header */}
      <div style={{ padding: "72px 28px 24px" }}>
        <p style={{
          margin: "0 0 4px", fontSize: 11, fontWeight: 700, letterSpacing: ".16em",
          textTransform: "uppercase", color: "var(--muted-foreground)",
        }}>
          {eyebrowText}
        </p>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-0.025em", lineHeight: 1.1 }}>
          {titleText}
        </h1>
      </div>

      <div style={{ padding: "0 28px", display: "flex", flexDirection: "column", gap: 28 }}>

        {/* ── Sentimento ── */}
        <section>
          <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>
            {t("ck_how_are")}
          </p>
          <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--muted-foreground)" }}>
            {t("ck_feeling_sub")}
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 5, marginBottom: 12 }}>
            {MOOD_CHIPS.map((chip) => {
              const active = (answers.mood_tags ?? []).includes(chip.id);
              const pos = chip.valence === "positive";
              return (
                <button key={chip.id} type="button"
                  onClick={() => setAnswers((a) => {
                    const cur = a.mood_tags ?? [];
                    const next = cur.includes(chip.id) ? cur.filter((t) => t !== chip.id) : [...cur, chip.id];
                    return { ...a, mood_tags: next };
                  })}
                  style={{
                    padding: "8px 8px", borderRadius: 12, border: 0, cursor: "pointer",
                    fontFamily: "inherit", fontSize: 12, fontWeight: 600,
                    display: "flex", alignItems: "center", gap: 5, justifyContent: "flex-start",
                    minWidth: 0,
                    transition: "all .15s ease",
                    background: active
                      ? pos ? "#7C5CFF" : "#FF5C5C"
                      : "oklch(0.14 0.012 270)",
                    backdropFilter: "blur(8px)",
                    color: active ? "#fff" : "var(--foreground)",
                    outline: active ? "none" : "1px solid oklch(0.5 0.12 270 / .1)",
                    boxShadow: active ? "0 3px 10px -2px oklch(0.5 0.12 270 / .55)" : "none",
                  }}>
                  <span style={{ fontSize: 14, flexShrink: 0 }}>{chip.emoji}</span>
                  <span style={{ flex: 1, minWidth: 0, textAlign: "left", lineHeight: 1.15, overflowWrap: "break-word" }}>
                    {getMoodLabel(chip, gender)}
                  </span>
                </button>
              );
            })}
          </div>
          <div
            ref={feelingRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder={t("ck_feeling_detail_placeholder")}
            onInput={(e) => setAnswers((a) => ({ ...a, feeling: (e.target as HTMLElement).innerText }))}
            style={{
              outline: "none", fontSize: 15, lineHeight: 1.55, fontWeight: 500,
              color: "var(--foreground)", minHeight: 44,
              padding: "11px 15px", borderRadius: 14,
              background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
              border: "1px solid oklch(0.5 0.12 270 / .12)",
            }}
          />
        </section>

        {/* ── Gratidão ── */}
        <section>
          <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>
            {t("ck_gratidao")}
          </p>
          <div
            ref={gratitudeRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder={t("ck_gratidao_placeholder")}
            onInput={(e) => setAnswers((a) => ({ ...a, gratitude: (e.target as HTMLElement).innerText }))}
            style={{
              outline: "none", fontSize: 16, lineHeight: 1.55, fontStyle: "italic",
              color: "var(--foreground)", minHeight: 52,
              padding: "13px 15px", borderRadius: 14,
              background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
              border: "1px solid oklch(0.5 0.12 270 / .12)",
            }}
          />

          {/* Photo strip */}
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
            {answers.gratitude_photos.map((p) => (
              <div key={p} style={{
                position: "relative", width: 54, height: 54, borderRadius: 10, overflow: "hidden", flexShrink: 0,
              }}>
                <img src={photoUrl(p)!} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                <button type="button"
                  onClick={() => setAnswers((a) => ({ ...a, gratitude_photos: a.gratitude_photos.filter((x) => x !== p) }))}
                  style={{
                    position: "absolute", top: 2, right: 2, width: 16, height: 16,
                    borderRadius: 9999, background: "rgba(0,0,0,.55)", border: 0,
                    color: "#fff", cursor: "pointer", display: "flex",
                    alignItems: "center", justifyContent: "center", fontSize: 10,
                  }}>×</button>
              </div>
            ))}
            <button type="button" onClick={() => photoInputRef.current?.click()} style={{
              display: "inline-flex", alignItems: "center", gap: 5, padding: "7px 12px",
              borderRadius: 9999, background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
              border: "1px solid oklch(0.5 0.12 270 / .2)", cursor: "pointer",
              fontFamily: "inherit", fontSize: 12, color: "var(--foreground)",
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="9" cy="9" r="2" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              {t("ck_photo")}
            </button>
          </div>
          <input ref={photoInputRef} type="file" accept="image/*" style={{ display: "none" }}
            onChange={(e) => { if (e.target.files?.[0]) handlePhotoAdd(e.target.files[0]); e.target.value = ""; }}
          />
        </section>

        {/* ── Hábitos ── */}
        {habitsToShow.length > 0 && (
          <section>
            <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>
              {t("ck_habits_today")}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {habitsToShow.map((key) => {
                const base = HABIT_COPY[key]!;
                const label = getHabitLabel(key, context);
                const value = answers[key as HabitKey];

                if (key === "drank_water") {
                  const cups = answers.water_cups ?? 0;
                  return (
                    <div key={key} style={{
                      padding: "11px 14px", borderRadius: 14,
                      background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
                      border: "1px solid oklch(0.5 0.12 270 / .12)",
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                        <span style={{ fontSize: 21, flexShrink: 0, lineHeight: 1 }}>💧</span>
                        <span style={{ flex: 1, fontSize: 13.5, fontWeight: 500 }}>
                          {cups === 1 ? t("ck_water_label_one") : t("ck_water_label_many", { n: String(cups) })}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 700,
                          color: cups >= WATER_GOAL ? "#e0d6ff" : "var(--muted-foreground)" }}>
                          {cups * ML_PER_CUP}ml{cups >= WATER_GOAL ? " ✓" : ""}
                        </span>
                      </div>
                      <WaterCupSelector
                        cups={cups}
                        size={42}
                        onChange={(n) => setAnswers((a) => {
                          const next = Math.max(0, Math.min(n, WATER_MAX));
                          return { ...a, water_cups: next, drank_water: next >= WATER_GOAL };
                        })}
                      />
                    </div>
                  );
                }

                return (
                  <div key={key} style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: "11px 14px", borderRadius: 14,
                    background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
                    border: "1px solid oklch(0.5 0.12 270 / .12)",
                  }}>
                    <span style={{ fontSize: 21, flexShrink: 0, lineHeight: 1 }}>{base.emoji}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 500, lineHeight: 1.3 }}>{label}</span>
                    <HabitToggle value={value === true} onChange={(v) => setAnswers((a) => ({ ...a, [key]: v }))} aLabel={t(base.aKey)} bLabel={t(base.bKey)} />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Meditação & respiração (multi-select) ── */}
        {MEDITATION_KEYS.some((k) => enabledKeys.includes(k)) && (
          <section>
            <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>
              {t("ck_meditation_breath")}
            </p>
            <HabitChipSelector
              options={MEDITATION_OPTIONS.filter((o) => o.key !== "prayer" || !!context.has_faith)}
              selected={{ meditation: answers.meditation, prayer: answers.prayer, breathing: answers.breathing }}
              onToggle={(key) => setAnswers((a) => ({ ...a, [key]: !(a[key as keyof CheckInAnswers] as boolean) }))}
            />
          </section>
        )}

        {/* ── Exercício (multi-select) ── */}
        {EXERCISE_KEYS.some((k) => enabledKeys.includes(k)) && (
          <section>
            <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>
              {t("ck_exercise")}
            </p>
            <HabitChipSelector
              options={EXERCISE_OPTIONS}
              selected={{ walked: answers.walked, ran: answers.ran, strength_training: answers.strength_training }}
              onToggle={(key) => setAnswers((a) => ({ ...a, [key]: !(a[key as keyof CheckInAnswers] as boolean) }))}
            />
          </section>
        )}

        {/* ── Indicadores do dia (feedback visual) ── */}
        <section>
          <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 700, color: "#A78BFA" }}>
            {t("ck_indicators")}
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* Comida */}
            <div style={{
              padding: "12px 14px", borderRadius: 14,
              background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
              border: "1px solid oklch(0.5 0.12 270 / .12)",
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>{t("ck_food")}</span>
                <span style={{ fontSize: 12, color: "#9e96b5", textAlign: "right" }}>
                  {mealCount > 0
                    ? t(mealCount === 1 ? "ck_meal_one" : "ck_meal_many", { n: String(mealCount), kcal: String(kcal) })
                    : t("ck_nothing_logged")}
                </span>
              </div>
              <DayProgressBar pct={kcalPct} />
              {mealCount === 0 && (
                <p style={{ margin: "8px 0 0", fontSize: 11, color: "#9e96b5" }}>
                  {t("ck_register_meals", { kcal: String(DEFAULT_DAILY_KCAL) })}
                </p>
              )}
            </div>

            {/* Sono */}
            <div style={{
              padding: "12px 14px", borderRadius: 14,
              background: "oklch(0.16 0.012 270 / 0.7)", backdropFilter: "blur(8px)",
              border: "1px solid oklch(0.5 0.12 270 / .12)",
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>{t("ck_sleep_short")}</span>
                <span style={{ fontSize: 12, color: "#9e96b5", textAlign: "right" }}>
                  {hasSleepLog
                    ? [formatSleepDuration(sleepMin), todaySleep?.quality != null ? `${todaySleep.quality}/5` : ""].filter(Boolean).join(" · ") || t("ck_registered")
                    : t("ck_not_registered")}
                </span>
              </div>
              <DayProgressBar pct={sleepPct} color="#A78BFA" />

              {/* Sem registro de sono → campo para adicionar aqui mesmo */}
              {!hasSleepLog && (
                <div style={{ marginTop: 12, borderTop: "1px solid var(--divider)", paddingTop: 12 }}>
                  <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 600, color: "#e0d6ff" }}>
                    {t("ck_sleep_last_night")}
                  </p>
                  <div style={{ display: "flex", gap: 6 }}>
                    {SLEEP_EMOJIS.map(({ emoji, labelKey, quality: q }) => (
                      <button key={q} type="button"
                        onClick={() => setAnswers((a) => ({ ...a, sleep_quality: q, slept_well: q >= SLEPT_WELL_MIN_QUALITY }))}
                        style={{
                          flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                          padding: "10px 2px", borderRadius: 12, border: 0, cursor: "pointer",
                          background: answers.sleep_quality === q ? "oklch(0.5 0.12 270 / .18)" : "oklch(0.14 0.012 270)",
                          outline: answers.sleep_quality === q ? "2px solid oklch(0.5 0.12 270 / .5)" : "none",
                          transition: "all .15s ease",
                        }}>
                        <span style={{ fontSize: 22 }}>{emoji}</span>
                        <span style={{ fontSize: 9, fontWeight: 600, color: answers.sleep_quality === q ? "#e0d6ff" : "var(--muted-foreground)" }}>
                          {t(labelKey)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: "0 0 4px", fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>{t("ck_dormi")}</p>
                      <input type="time" value={answers.sleep_start_time}
                        onChange={(e) => setAnswers((a) => ({ ...a, sleep_start_time: e.target.value }))}
                        style={{
                          width: "100%", height: 40, padding: "0 10px", borderRadius: 10, boxSizing: "border-box",
                          border: "1px solid oklch(0.5 0.04 270 / .3)",
                          background: "oklch(0.14 0.012 270)", color: "var(--foreground)",
                          fontFamily: "inherit", fontSize: 13, outline: "none",
                        }} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: "0 0 4px", fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--muted-foreground)" }}>{t("ck_acordei")}</p>
                      <input type="time" value={answers.sleep_end_time}
                        onChange={(e) => setAnswers((a) => ({ ...a, sleep_end_time: e.target.value }))}
                        style={{
                          width: "100%", height: 40, padding: "0 10px", borderRadius: 10, boxSizing: "border-box",
                          border: "1px solid oklch(0.5 0.04 270 / .3)",
                          background: "oklch(0.14 0.012 270)", color: "var(--foreground)",
                          fontFamily: "inherit", fontSize: 13, outline: "none",
                        }} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Metas — reflexão diária por meta (a voz do crescimento) */}
            <MetaCheckinCard date={answers.date} />
          </div>
        </section>

        {/* ── Pensamentos (suicidal_thoughts) ── */}
        {hasConfirm && (
          <section>
            <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--text-muted)" }}>
              {t("ck_confirm_label")}
            </p>
            <p style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.4 }}>
              {t("ck_confirm_q")}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <button type="button" onClick={() => setAnswers((a) => ({ ...a, suicidal_thoughts: false }))} style={{
                height: 48, borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
                fontSize: 14, fontWeight: 500, textAlign: "left", padding: "0 18px",
                transition: "all .15s ease",
                background: answers.suicidal_thoughts === false ? "#7C5CFF" : "rgba(124,92,255,0.1)",
                border: answers.suicidal_thoughts === false ? "none" : "1px solid rgba(167,139,250,0.2)",
                color: answers.suicidal_thoughts === false ? "#fff" : "#7C5CFF",
              }}>
                {t("ck_confirm_no")}
              </button>
              <button type="button" onClick={() => setAnswers((a) => ({ ...a, suicidal_thoughts: true }))} style={{
                height: 48, borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
                fontSize: 14, fontWeight: 500, textAlign: "left", padding: "0 18px",
                transition: "all .15s ease",
                background: answers.suicidal_thoughts === true ? "rgba(255,77,77,0.25)" : "rgba(255,77,77,0.1)",
                border: "1px solid rgba(255,77,77,0.3)",
                color: answers.suicidal_thoughts === true ? "#FF6B6B" : "#FF6B6B",
              }}>
                {t("ck_confirm_yes")}
              </button>
            </div>
          </section>
        )}

        {/* ── Resumo automático (feedback, não edita) ── */}
        <section>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#A78BFA" }}>
              ✨ {t("ck_day_so_far", { score: String(score), total: String(scoreTotal) })}
            </p>
            <span style={{
              fontSize: 10, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase",
              color: "#A78BFA", padding: "2px 8px", borderRadius: 9999,
              background: "rgba(167,139,250,0.14)", border: "1px solid rgba(167,139,250,0.3)",
            }}>
              {t("ck_auto")}
            </span>
          </div>
          <div style={{
            padding: "14px 16px", borderRadius: 14,
            background: "oklch(0.18 0.02 270 / 0.5)", backdropFilter: "blur(8px)",
            border: "1px solid rgba(167,139,250,0.32)",
            boxShadow: "0 6px 22px -10px rgba(124,92,255,0.45)",
            display: "flex", flexDirection: "column", gap: 6,
          }}>
            {scoreKeys.map((key) => {
              const done = answers[key as HabitKey] === true;
              const cups = answers.water_cups ?? 0;
              const waterGoal = 4;
              let emoji = "•";
              let label = key;
              let hint = "";
              if (key === "ate_well") {
                emoji = "🍽️"; label = t("ck_ate_well");
                hint = done ? t("ck_ate_well_done") : t("ck_ate_well_todo");
              } else if (key === "worked_on_goals") {
                emoji = "🎯"; label = t("ck_goals");
                hint = done ? t("ck_goals_done") : t("ck_goals_todo");
              } else if (key === "slept_well") {
                emoji = "😴"; label = t("ck_sleep");
                if (done) hint = t("ck_sleep_done");
                else if (todaySleep?.quality != null) hint = t("ck_sleep_bad", { q: String(todaySleep.quality) });
                else hint = t("ck_sleep_todo");
              } else if (key === "drank_water") {
                emoji = "💧"; label = t("ck_water");
                const falta = waterGoal - cups;
                hint = done ? t("ck_water_done", { n: String(cups) }) : falta > 1 ? t("ck_water_many", { n: String(falta) }) : falta === 1 ? t("ck_water_one") : t("ck_water_todo");
              } else {
                const base = HABIT_COPY[key];
                emoji = base?.emoji ?? "•";
                label = getHabitLabel(key, context);
              }
              return (
                <div key={key} style={{
                  display: "flex", alignItems: "center", gap: 8,
                  fontSize: 12.5, color: done ? "#e0d6ff" : "#9e96b5",
                  opacity: done ? 1 : 0.55,
                }}>
                  <span style={{ fontSize: 14, flexShrink: 0 }}>{done ? "✅" : "⬜"}</span>
                  <span style={{ flexShrink: 0 }}>{emoji}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
                  {hint ? <span style={{ fontSize: 10, color: "#9e96b5", textAlign: "right", whiteSpace: "nowrap" }}>{hint}</span> : null}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Fixed save */}
      <div style={{
        position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 20,
        padding: "12px 24px 32px",
        background: "linear-gradient(180deg, transparent 0%, oklch(0.12 0.012 270 / .92) 30%, oklch(0.12 0.012 270) 100%)",
      }}>
        <button type="button" onClick={onSave} disabled={saving || !isDirty} style={{
          width: "100%", height: 52, borderRadius: 16, border: 0,
          cursor: saving ? "not-allowed" : isDirty ? "pointer" : "not-allowed",
          background: isDirty ? "#7C5CFF" : "oklch(0.5 0.12 270 / 0.20)",
          color: isDirty ? "#fff" : "oklch(0.72 0.04 270 / 0.5)",
          fontFamily: "inherit", fontSize: 15, fontWeight: 600, letterSpacing: "-0.01em",
          boxShadow: isDirty ? "0 4px 14px -4px oklch(0.5 0.12 270 / .45)" : "none",
          opacity: saving ? 0.7 : 1, transition: "opacity .15s ease, background .15s ease, color .15s ease",
        }}>
          {saving ? t("salvando") : t("ck_salvar_alteracoes")}
        </button>
      </div>
    </div>
  );
}
