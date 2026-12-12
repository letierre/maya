"use client";

import { useEffect, useState } from "react";
import { getLocalDate } from "@/lib/utils";
import { t as tFn, type Lang } from "@/lib/i18n";
import { resolveCat, type UserCategory, type CustomCat } from "@/lib/financas-categories";
import { ChevronLeft, TrendingUp, TrendingDown, Minus } from "lucide-react";

// ── Currency ──────────────────────────────────────────────────────────────────

const CURRENCY_CONFIG: Record<string, { locale: string; code: string }> = {
  BRL: { locale: "pt-BR", code: "BRL" },
  USD: { locale: "en-US", code: "USD" },
  EUR: { locale: "de-DE", code: "EUR" },
  GBP: { locale: "en-GB", code: "GBP" },
  ARS: { locale: "es-AR", code: "ARS" },
  CLP: { locale: "es-CL", code: "CLP" },
  MXN: { locale: "es-MX", code: "MXN" },
};

function fmt(amount: number, currency: string): string {
  const conf = CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.BRL;
  try {
    return new Intl.NumberFormat(conf.locale, { style: "currency", currency: conf.code }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function pad2(n: number): string { return String(n).padStart(2, "0"); }
function shiftDays(ymd: string, days: number): string {
  const d = new Date(ymd + "T12:00:00");
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function toYMD(d: Date): string { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
// Janela de comparação: por padrão, igual duração encostada em `from`. Para
// "este mês" (período parcial), compara contra o mês calendário anterior
// completo — senão categorias de começo de mês ficam com base minúscula e o
// % de variação explode (ex.: +2629% em algo que na verdade caiu).
function prevWindow(f: string, t: string, preset: Preset): { prevFrom: string; prevTo: string } {
  const prevTo = shiftDays(f, -1);
  const lenDays = Math.round((new Date(t + "T12:00:00").getTime() - new Date(f + "T12:00:00").getTime()) / 86400000) + 1;
  if (preset === "mes") {
    const [y, m] = f.split("-").map(Number);
    return { prevFrom: toYMD(new Date(y, m - 2, 1)), prevTo: toYMD(new Date(y, m - 1, 0)) };
  }
  return { prevFrom: shiftDays(f, -lenDays), prevTo };
}
function monthShort(ym: string, lang: Lang): string {
  const [y, m] = ym.split("-").map(Number);
  const loc = lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR";
  return new Date(y, m - 1, 1).toLocaleDateString(loc, { month: "short" }).replace(/\.$/, "");
}

// ── Types ─────────────────────────────────────────────────────────────────────

interface ReportMonth { month: string; total: number }
interface ReportCategory { category: string; total: number; months: ReportMonth[] }
interface ReportData {
  from: string; to: string; prevFrom: string; prevTo: string;
  monthsSpan: number; monthKeys: string[];
  receitas: number; despesas: number; saldo: number;
  prevReceitas: number; prevDespesas: number; prevSaldo: number;
  sobraAnterior: number;
  categories: ReportCategory[];
  prevByCategory: Record<string, number>;
}

type Preset = "mes" | "3m" | "6m" | "ano" | "custom";

// ── Design tokens (mesmos da tela de finanças) ───────────────────────────────

const CARD = "#1a1530";
const BORDER = "rgba(167,139,250,0.15)";
const TEXT = "#e0d6ff";
const TEXT_SEC = "#9e96b5";
const ACCENT = "#7C5CFF";
const RED = "#FF5C5C";
const GREEN = "#22c55e";
const AMBER = "#f59e0b";

const chip = (active: boolean): React.CSSProperties => ({
  padding: "7px 13px", borderRadius: 9999, border: `1px solid ${active ? ACCENT : BORDER}`,
  background: active ? ACCENT : CARD, color: active ? "#fff" : TEXT_SEC,
  fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
});

// ── Component ─────────────────────────────────────────────────────────────────

export function FinancasReports({ currency, userCategories, customCat, lang }: {
  currency: string; userCategories: UserCategory[]; customCat: CustomCat | null; lang: Lang;
}) {
  const today = getLocalDate();
  const [preset, setPreset] = useState<Preset>("mes");
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);

  const labelOf = (id: string): string => {
    const c = resolveCat(id, "despesa", userCategories);
    if (c.custom) {
      if (c.id.startsWith("user_")) return userCategories.find((u) => `user_${u.id}` === c.id)?.name ?? tFn(lang, "fin_cat_outros");
      return customCat?.name ?? tFn(lang, "fin_cat_personalizada");
    }
    return tFn(lang, `fin_cat_${c.id}`);
  };
  const emojiOf = (id: string): string => {
    const c = resolveCat(id, "despesa", userCategories);
    if (c.custom && !c.id.startsWith("user_")) return customCat?.emoji ?? c.emoji;
    return c.emoji;
  };

  const load = async (f: string, t: string, p: Preset) => {
    setLoading(true); setError(false); setSelectedCat(null);
    const { prevFrom, prevTo } = prevWindow(f, t, p);
    const res = await fetch(`/api/financas/report?from=${f}&to=${t}&prevFrom=${prevFrom}&prevTo=${prevTo}`);
    if (res.ok) setData(await res.json());
    else setError(true);
    setLoading(false);
  };

  // Primeira carga: este mês.
  useEffect(() => { load(from, to, "mes"); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p === "custom") return;
    const f = p === "mes" ? `${today.slice(0, 7)}-01`
      : p === "3m" ? shiftDays(today, -89)
      : p === "6m" ? shiftDays(today, -179)
      : shiftDays(today, -364);
    setFrom(f); setTo(today);
    load(f, today, p);
  };

  const applyCustom = () => {
    if (!customFrom || !customTo || customFrom > customTo) return;
    setFrom(customFrom); setTo(customTo);
    load(customFrom, customTo, "custom");
  };

  // ── Derivados ────────────────────────────────────────────────────────────────
  const despesas = data?.despesas ?? 0;
  const receitas = data?.receitas ?? 0;
  const saldo = data?.saldo ?? 0;
  const sobraAnterior = data?.sobraAnterior ?? 0;
  const saldoAcumulado = saldo + sobraAnterior;
  const media = data ? data.despesas / Math.max(data.monthsSpan, 1) : 0;

  const cats = (data?.categories ?? []).map((c) => {
    const prev = data?.prevByCategory[c.category] ?? 0;
    const delta = c.total - prev;
    const pct = prev > 0 ? Math.round((delta / prev) * 100) : (c.total > 0 ? 100 : 0);
    return { ...c, prev, delta, pct };
  });
  const maxTotal = Math.max(...cats.map((c) => c.total), 1);

  const insights: string[] = [];
  if (data && despesas > 0) {
    const top = cats[0];
    if (top) insights.push(tFn(lang, "fin_insight_top_cat", { cat: labelOf(top.category), value: fmt(top.total, currency), pct: String(Math.round((top.total / despesas) * 100)) }));
    insights.push(tFn(lang, "fin_insight_media", { value: fmt(media, currency) }));
    if (saldo >= 0) insights.push(tFn(lang, "fin_insight_sobra_pos", { value: fmt(saldo, currency), pct: String(receitas > 0 ? Math.round((saldo / receitas) * 100) : 0) }));
    else insights.push(tFn(lang, "fin_insight_sobra_neg", { value: fmt(-saldo, currency) }));
    const up = cats.filter((c) => c.prev > 0 && c.delta > 0).sort((a, b) => b.pct - a.pct)[0];
    const down = cats.filter((c) => c.prev > 0 && c.delta < 0).sort((a, b) => a.pct - b.pct)[0];
    if (up && up.pct >= 5) insights.push(tFn(lang, "fin_insight_up", { cat: labelOf(up.category), pct: String(up.pct) }));
    if (down && down.pct <= -5) insights.push(tFn(lang, "fin_insight_down", { cat: labelOf(down.category), pct: String(Math.abs(down.pct)) }));
  }

  const selCat = selectedCat ? cats.find((c) => c.category === selectedCat) : null;
  const selMax = selCat ? Math.max(...selCat.months.map((m) => m.total), 1) : 1;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Seletor de período */}
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
        <button type="button" onClick={() => applyPreset("mes")} style={chip(preset === "mes")}>{tFn(lang, "fin_report_este_mes")}</button>
        <button type="button" onClick={() => applyPreset("3m")} style={chip(preset === "3m")}>{tFn(lang, "fin_report_3m")}</button>
        <button type="button" onClick={() => applyPreset("6m")} style={chip(preset === "6m")}>{tFn(lang, "fin_report_6m")}</button>
        <button type="button" onClick={() => applyPreset("ano")} style={chip(preset === "ano")}>{tFn(lang, "fin_report_ano")}</button>
        <button type="button" onClick={() => applyPreset("custom")} style={chip(preset === "custom")}>{tFn(lang, "fin_report_personalizado")}</button>
      </div>

      {preset === "custom" && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
          <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)}
            style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: `1px solid ${BORDER}`, background: "#0B0B10", fontFamily: "inherit", fontSize: 12, color: TEXT, outline: "none", colorScheme: "dark" }} />
          <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)}
            style={{ flex: 1, padding: "8px 10px", borderRadius: 10, border: `1px solid ${BORDER}`, background: "#0B0B10", fontFamily: "inherit", fontSize: 12, color: TEXT, outline: "none", colorScheme: "dark" }} />
          <button type="button" onClick={applyCustom}
            style={{ padding: "8px 14px", borderRadius: 10, border: 0, background: ACCENT, color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
            OK
          </button>
        </div>
      )}

      {loading && <p style={{ fontSize: 12, color: TEXT_SEC, padding: "20px 0" }}>…</p>}
      {error && <p style={{ fontSize: 12, color: RED, padding: "20px 0" }}>{tFn(lang, "fin_report_erro")}</p>}

      {!loading && !error && data && (
        <>
          {/* KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <Kpi label={tFn(lang, "fin_despesas")} value={fmt(despesas, currency)} color={RED} />
            <Kpi label={tFn(lang, "fin_receitas")} value={fmt(receitas, currency)} color={GREEN} />
            <Kpi
              label={tFn(lang, "fin_report_sobra")}
              value={fmt(saldoAcumulado, currency)}
              color={saldoAcumulado >= 0 ? GREEN : RED}
              hint={sobraAnterior !== 0 ? `${tFn(lang, "fin_sobra_anterior")} ${sobraAnterior >= 0 ? "+" : ""}${fmt(sobraAnterior, currency)}` : undefined}
            />
            <Kpi label={tFn(lang, "fin_report_media_mes")} value={fmt(media, currency)} color={ACCENT} />
          </div>

          {/* Insights mastigados */}
          {insights.length > 0 && (
            <div style={{ background: CARD, borderRadius: 14, border: `1px solid ${BORDER}`, padding: 14 }}>
              <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: ACCENT }}>{tFn(lang, "fin_report_insights")}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {insights.map((s, i) => (
                  <div key={i} style={{ display: "flex", gap: 8, fontSize: 13, color: TEXT, lineHeight: 1.45 }}>
                    <span style={{ color: ACCENT, flexShrink: 0 }}>▸</span>
                    <span>{s}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pra onde foi o dinheiro */}
          <div style={{ background: CARD, borderRadius: 14, border: `1px solid ${BORDER}`, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px 10px", display: "flex", alignItems: "center", gap: 8 }}>
              {selCat ? (
                <button type="button" onClick={() => setSelectedCat(null)}
                  style={{ display: "flex", alignItems: "center", gap: 2, background: "transparent", border: 0, color: TEXT, fontFamily: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: 0 }}>
                  <ChevronLeft size={16} style={{ color: ACCENT }} /> {emojiOf(selCat.category)} {labelOf(selCat.category)}
                </button>
              ) : (
                <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: TEXT }}>{tFn(lang, "fin_report_para_onde")}</p>
              )}
            </div>

            {despesas === 0 ? (
              <p style={{ fontSize: 12, color: TEXT_SEC, padding: "8px 16px 18px" }}>{tFn(lang, "fin_report_sem_dados")}</p>
            ) : selCat ? (
              /* Tendência mensal da categoria selecionada */
              <div style={{ padding: "4px 16px 16px" }}>
                {selCat.months.map((m) => {
                  const w = Math.max((m.total / selMax) * 100, m.total > 0 ? 3 : 0);
                  return (
                    <div key={m.month} style={{ marginBottom: 8 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                        <span style={{ fontSize: 12, color: TEXT_SEC }}>{monthShort(m.month, lang)}</span>
                        <span style={{ fontSize: 12, color: TEXT, fontWeight: 700 }}>{fmt(m.total, currency)}</span>
                      </div>
                      <div style={{ height: 10, borderRadius: 6, background: "#151220", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${w}%`, background: ACCENT, borderRadius: 6 }} />
                      </div>
                    </div>
                  );
                })}
                <p style={{ fontSize: 10, color: TEXT_SEC, marginTop: 6 }}>
                  {tFn(lang, "fin_report_media_mes")}: {fmt(selCat.total / Math.max(data.monthsSpan, 1), currency)}
                </p>
              </div>
            ) : (
              <div style={{ padding: "4px 16px 16px" }}>
                {cats.map((c) => {
                  const w = Math.max((c.total / maxTotal) * 100, c.total > 0 ? 3 : 0);
                  return (
                    <button key={c.category} type="button" onClick={() => setSelectedCat(c.category)}
                      style={{ display: "block", width: "100%", background: "transparent", border: 0, padding: "8px 0", cursor: "pointer", textAlign: "left", fontFamily: "inherit", borderTop: "1px solid rgba(167,139,250,0.06)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 15 }}>{emojiOf(c.category)}</span>
                        <span style={{ flex: 1, fontSize: 13, color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{labelOf(c.category)}</span>
                        <span style={{ fontSize: 13, color: TEXT, fontWeight: 800 }}>{fmt(c.total, currency)}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 5 }}>
                        <div style={{ flex: 1, height: 7, borderRadius: 4, background: "#151220", overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${w}%`, background: ACCENT, borderRadius: 4 }} />
                        </div>
                        <span style={{ fontSize: 10, color: TEXT_SEC, minWidth: 34, textAlign: "right" }}>{Math.round((c.total / despesas) * 100)}%</span>
                        <DeltaBadge delta={c.delta} pct={c.pct} prev={c.prev} />
                      </div>
                    </button>
                  );
                })}
                <p style={{ fontSize: 10, color: TEXT_SEC, marginTop: 8 }}>
                  {tFn(lang, "fin_report_tap_cat")} · {tFn(lang, "fin_report_vs_anterior")}
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

function Kpi({ label, value, color, hint }: { label: string; value: string; color: string; hint?: string }) {
  return (
    <div style={{ background: CARD, borderRadius: 14, border: `1px solid ${BORDER}`, padding: 12 }}>
      <div style={{ fontSize: 11, color: "#9e96b5", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 800, color }}>{value}</div>
      {hint && <div style={{ fontSize: 10, color: "#9e96b5", marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

function DeltaBadge({ delta, pct, prev }: { delta: number; pct: number; prev: number }) {
  if (prev <= 0) return <Minus size={13} style={{ color: "#6a657a", minWidth: 34 }} />;
  if (Math.abs(delta) < 0.005) return <Minus size={13} style={{ color: "#6a657a", minWidth: 34 }} />;
  const up = delta > 0;
  const color = up ? "#FF5C5C" : "#22c55e"; // gastou mais = vermelho
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 2, fontSize: 10, fontWeight: 700, color, minWidth: 44, justifyContent: "flex-end" }}>
      <Icon size={12} /> {pct}%
    </span>
  );
}
