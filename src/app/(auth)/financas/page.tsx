"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Target, ChevronLeft, ChevronRight, ChevronDown, TrendingUp, TrendingDown, Wallet, Settings, Repeat, SlidersHorizontal, LayoutGrid, ArrowLeftRight, BarChart3, Sparkles, Download } from "lucide-react";
import type { FinancialTransaction, FinancialBudget, FinancialRecurringBudget, Goal, AreaVision } from "@/types";
import { useTranslation } from "@/lib/useTranslation";
import { t as tFn, type Lang } from "@/lib/i18n";
import { getLocalDate } from "@/lib/utils";
import { mergeCats, resolveCat, type FinCat, type CustomCat, type UserCategory, type SubcatOverrides } from "@/lib/financas-categories";
import { addMonths } from "@/lib/financas-budget";
import { GoalCreateSheet } from "@/components/GoalCreateSheet";
import { TransactionModal } from "@/components/financas/TransactionModal";
import { BudgetModal } from "@/components/financas/BudgetModal";
import { AddTypeSheet } from "@/components/financas/AddTypeSheet";
import { CategoryManager } from "@/components/financas/CategoryManager";
import { FinanceSettingsSheet } from "@/components/financas/FinanceSettingsSheet";
import { FinancasReports } from "@/components/financas/FinancasReports";
import { FinanceChat } from "@/components/FinanceChat";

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

function fmt(amount: number, currency = "BRL"): string {
  const conf = CURRENCY_CONFIG[currency] ?? CURRENCY_CONFIG.BRL;
  try {
    return new Intl.NumberFormat(conf.locale, { style: "currency", currency: conf.code }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

// ── Month helpers ─────────────────────────────────────────────────────────────

function monthKey(offset = 0): string {
  const d = new Date();
  d.setMonth(d.getMonth() + offset);
  return d.toISOString().slice(0, 7);
}

function monthLabel(key: string, lang: Lang): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString(lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR", { month: "long", year: "numeric" });
}

function groupByDate(txs: FinancialTransaction[]): { date: string; txs: FinancialTransaction[] }[] {
  const map = new Map<string, FinancialTransaction[]>();
  for (const tx of txs) {
    const g = map.get(tx.date) ?? [];
    g.push(tx);
    map.set(tx.date, g);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, txs]) => ({ date, txs }));
}

function fmtDateShort(dateStr: string, lang: Lang): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString(lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR", { day: "numeric", month: "short" });
}

function monthShort(ym: string, lang: Lang): string {
  const [y, m] = ym.split("-").map(Number);
  const loc = lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR";
  return new Date(y, m - 1, 1).toLocaleDateString(loc, { month: "short" }).replace(/\.$/, "");
}

// Dias decorridos do mês (para a média diária): mês corrente usa o dia de hoje,
// meses passados usam o total de dias do mês.
function daysElapsed(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  const now = new Date();
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (ym === cur) return now.getDate();
  return new Date(y, m, 0).getDate();
}

// ── Category label helper ─────────────────────────────────────────────────────

function catLabel(c: FinCat, lang: Lang, customCat: CustomCat | null, userCategories: UserCategory[]): string {
  if (c.custom) {
    if (c.id.startsWith("user_")) {
      return userCategories.find((u) => `user_${u.id}` === c.id)?.name ?? tFn(lang, "fin_cat_outros");
    }
    return customCat?.name ?? tFn(lang, "fin_cat_personalizada");
  }
  return tFn(lang, `fin_cat_${c.id}`);
}

function catEmoji(c: FinCat, customCat: CustomCat | null): string {
  if (c.custom && !c.id.startsWith("user_")) return customCat?.emoji ?? c.emoji;
  return c.emoji;
}

// ── Export CSV ─────────────────────────────────────────────────────────────────

function csvEscape(v: string): string {
  if (/[";\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

function buildCsv(headers: string[], rows: (string | number)[][]): string {
  const lines = [headers.map((h) => csvEscape(String(h))).join(";")];
  for (const r of rows) lines.push(r.map((c) => csvEscape(String(c))).join(";"));
  // BOM no início para o Excel abrir com acentos corretos (UTF-8).
  return "﻿" + lines.join("\r\n");
}

function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

type BudgetRow = {
  key: string;
  emoji: string;
  label: string;
  spent: number;
  limit: number | null; // null → linha "Outros" derivada (gasto residual, sem orçamento)
  pct: number;
  over: boolean;
  recurring?: boolean;
};

// Monta as linhas de orçamento para exibição, incluindo uma linha derivada "Outros"
// para categorias que usam orçamento por subcategoria (gasto que não bate com nenhuma
// subcategoria orçada). Categoria-level e subcategoria são mutuamente exclusivos no save.
function buildBudgetRows(
  budgets: FinancialBudget[],
  transactions: FinancialTransaction[],
  userCategories: UserCategory[],
  customCat: CustomCat | null,
  lang: Lang,
): BudgetRow[] {
  const rows: BudgetRow[] = [];
  const outrosLabel = tFn(lang, "fin_cat_outros");

  // Categorias orçadas por subcategoria (subcategoria !== "")
  const subBudgetedCats = new Set(budgets.filter((b) => b.subcategory).map((b) => b.category));

  // Gasto residual por categoria: não bate com nenhuma subcategoria específica orçada.
  // É o que alimenta a linha "Outros" (explícita ou derivada).
  const residualByCat = new Map<string, number>();
  for (const catId of subBudgetedCats) {
    const budgetedLabels = new Set(
      budgets
        .filter((b) => b.category === catId && b.subcategory && b.subcategory !== "__outros__")
        .map((b) => b.subcategory as string),
    );
    const residual = transactions
      .filter((t) => t.type === "despesa" && t.category === catId && !budgetedLabels.has(t.subcategory ?? ""))
      .reduce((s, t) => s + t.amount, 0);
    residualByCat.set(catId, residual);
  }

  for (const b of budgets) {
    const conf = resolveCat(b.category, "despesa", userCategories);
    const emoji = catEmoji(conf, customCat);
    const baseLabel = catLabel(conf, lang, customCat, userCategories);

    if (b.subcategory === "__outros__") {
      const spent = residualByCat.get(b.category) ?? 0;
      const pct = Math.min((spent / b.monthly_limit) * 100, 100);
      rows.push({ key: b.id, emoji, label: `${baseLabel} › ${outrosLabel}`, spent, limit: b.monthly_limit, pct, over: spent > b.monthly_limit, recurring: !!b.recurring });
    } else if (b.subcategory) {
      const spent = transactions
        .filter((t) => t.type === "despesa" && t.category === b.category && t.subcategory === b.subcategory)
        .reduce((s, t) => s + t.amount, 0);
      const pct = Math.min((spent / b.monthly_limit) * 100, 100);
      rows.push({ key: b.id, emoji, label: `${baseLabel} › ${b.subcategory}`, spent, limit: b.monthly_limit, pct, over: spent > b.monthly_limit, recurring: !!b.recurring });
    } else {
      const spent = transactions
        .filter((t) => t.type === "despesa" && t.category === b.category)
        .reduce((s, t) => s + t.amount, 0);
      const pct = Math.min((spent / b.monthly_limit) * 100, 100);
      rows.push({ key: b.id, emoji, label: baseLabel, spent, limit: b.monthly_limit, pct, over: spent > b.monthly_limit, recurring: !!b.recurring });
    }
  }

  // "Outros" derivado (sem orçamento) só quando há gasto residual e a categoria
  // NÃO tem um orçamento "Outros" explícito.
  for (const catId of subBudgetedCats) {
    const hasOutrosBudget = budgets.some((b) => b.category === catId && b.subcategory === "__outros__");
    if (hasOutrosBudget) continue;
    const residual = residualByCat.get(catId) ?? 0;
    if (residual <= 0) continue;
    const conf = resolveCat(catId, "despesa", userCategories);
    const emoji = catEmoji(conf, customCat);
    const baseLabel = catLabel(conf, lang, customCat, userCategories);
    rows.push({ key: `${catId}::__outros__`, emoji, label: `${baseLabel} › ${outrosLabel}`, spent: residual, limit: null, pct: 0, over: true });
  }

  return rows;
}

// ── Design tokens ─────────────────────────────────────────────────────────────

const BG = "oklch(.12 .012 270)";
const SURFACE = "#151520";
const CARD = "#1a1530";
const BORDER = "rgba(167,139,250,0.15)";
const BORDER_ACTIVE = "rgba(167,139,250,0.3)";
const TEXT = "#e0d6ff";
const TEXT_SEC = "#9e96b5";
const ACCENT = "#7C5CFF";
const ACCENT_SOFT = "rgba(124,92,255,0.08)";
const RED = "#FF5C5C";
const GREEN = "#22c55e";
const CYAN = "#38BDF8";
const AMBER = "#f59e0b";
// Fundo de página padrão da Maya: dois brilhos violeta sutis sobre o fundo
// (o mesmo usado em histórico/diário/nutrição), em vez do preto puro.
const PAGE_BG = `
  radial-gradient(ellipse 80% 50% at 20% 0%, oklch(.47 .18 270 / .20) 0%, transparent 50%),
  radial-gradient(ellipse 100% 60% at 100% 100%, oklch(.5 .14 270 / .15) 0%, transparent 60%),
  ${BG}
`;
// Gradiente de acento padrão da Maya (violeta → lavanda).
const GRAD = "linear-gradient(135deg, #7C5CFF, #A78BFA)";

// ── Tab type ──────────────────────────────────────────────────────────────────

type Tab = "overview" | "transactions" | "budget" | "reports" | "assistant";

const tabItems: { id: Tab; key: string; icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
  { id: "overview", key: "fin_tab_overview", icon: LayoutGrid },
  { id: "transactions", key: "fin_transacoes", icon: ArrowLeftRight },
  { id: "budget", key: "fin_orcamento", icon: Target },
  { id: "reports", key: "fin_tab_relatorios", icon: BarChart3 },
  { id: "assistant", key: "fin_tab_assistente", icon: Sparkles },
];

type MonthStat = { month: string; receitas: number; despesas: number; saldo: number; disponivel: number };

// ── Styles ────────────────────────────────────────────────────────────────────

const cardStyle: React.CSSProperties = {
  background: SURFACE, borderRadius: 18,
  border: `1px solid ${BORDER}`,
  overflow: "hidden",
};

const dateInputS: React.CSSProperties = {
  flex: 1, padding: "8px 10px", borderRadius: 10,
  border: `1px solid ${BORDER}`, background: BG,
  fontFamily: "inherit", fontSize: 12, color: TEXT, outline: "none",
  colorScheme: "dark",
};

const sectionTitle: React.CSSProperties = {
  margin: 0, fontSize: 11, fontWeight: 700, letterSpacing: ".08em",
  textTransform: "uppercase", color: TEXT_SEC,
};

// ── Delete confirm ────────────────────────────────────────────────────────────

function DeleteConfirm({ onConfirm, onCancel, lang }: { onConfirm: () => void; onCancel: () => void; lang: Lang }) {
  return (
    <>
      <div onClick={onCancel} style={{ position: "fixed", inset: 0, zIndex: 110, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)" }} />
      <div style={{
        position: "fixed", inset: 0, zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
      }}>
        <div style={{
          width: "100%", maxWidth: 320, background: SURFACE, borderRadius: 20, padding: 24,
          border: `1px solid ${BORDER}`,
        }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700, color: TEXT }}>{tFn(lang, "fin_excluir_tx_titulo")}</h3>
          <p style={{ margin: "0 0 20px", fontSize: 13, color: TEXT_SEC }}>{tFn(lang, "fin_acao_irreversivel")}</p>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" onClick={onCancel} style={{
              flex: 1, padding: 12, borderRadius: 12, border: `1px solid ${BORDER}`,
              background: "transparent", color: TEXT_SEC, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
            }}>
              {tFn(lang, "cancelar")}
            </button>
            <button type="button" onClick={onConfirm} style={{
              flex: 1, padding: 12, borderRadius: 12, border: 0,
              background: RED, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            }}>
              {tFn(lang, "fin_excluir")}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ── Trend chart (SVG, sem dependência) ────────────────────────────────────────

function TrendChart({ months, lang, currency, projected }: { months: MonthStat[]; lang: Lang; currency: string; projected?: boolean }) {
  const W = 320, H = 150, PT = 12, PB = 20, PL = 10, PR = 10;
  const n = months.length;
  const plotH = H - PT - PB;
  const [sel, setSel] = useState<number | null>(null);

  // Fecha o tooltip quando a janela de meses muda (navegar ou lançar).
  useEffect(() => setSel(null), [months]);

  // Escala cobre do menor valor (o saldo pode ficar negativo) ao maior.
  const min = Math.min(0, ...months.flatMap((m) => [m.despesas, m.receitas, m.saldo, m.disponivel]));
  const max = Math.max(1, ...months.flatMap((m) => [m.despesas, m.receitas, m.saldo, m.disponivel]));
  const px = (i: number) => (n === 1 ? W / 2 : PL + (i / (n - 1)) * (W - PL - PR));
  const py = (v: number) => PT + (1 - (v - min) / (max - min)) * plotH;
  const base = PT + plotH;
  const zeroY = py(0);
  const dash = projected ? "5 4" : undefined;

  const expPts = months.map((m, i) => `${px(i)},${py(m.despesas)}`);
  const incPts = months.map((m, i) => `${px(i)},${py(m.receitas)}`);
  const saldoPts = months.map((m, i) => `${px(i)},${py(m.saldo)}`);
  const liqPts = months.map((m, i) => `${px(i)},${py(m.disponivel)}`);
  const area = `M ${px(0)},${base} L ${expPts.join(" L ")} L ${px(n - 1)},${base} Z`;

  const selIdx = sel != null && sel >= 0 && sel < n ? sel : null;
  const selM = selIdx != null ? months[selIdx] : null;
  const hitW = n === 1 ? W : Math.min(44, (W - PL - PR) / (n - 1));

  return (
    <div style={{ width: "100%", aspectRatio: "320 / 150" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%", display: "block" }}>
        {!projected && (
          <defs>
            <linearGradient id="trendArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,92,92,0.28)" />
              <stop offset="100%" stopColor="rgba(255,92,92,0)" />
            </linearGradient>
          </defs>
        )}
        {[0.25, 0.5, 0.75].map((f) => {
          const gy = PT + f * plotH;
          return <line key={f} x1="0" x2={W} y1={gy} y2={gy} stroke="rgba(167,139,250,0.08)" strokeWidth="1" />;
        })}
        <line x1="0" x2={W} y1={zeroY} y2={zeroY} stroke="rgba(255,255,255,0.14)" strokeWidth="1" strokeDasharray="3 3" />
        {!projected && <path d={area} fill="url(#trendArea)" />}
        <polyline points={expPts.join(" ")} fill="none" stroke={RED} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />
        <polyline points={incPts.join(" ")} fill="none" stroke={GREEN} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />
        <polyline points={saldoPts.join(" ")} fill="none" stroke={ACCENT} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />
        <polyline points={liqPts.join(" ")} fill="none" stroke={CYAN} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash} />

        {selIdx != null && (
          <line x1={px(selIdx)} x2={px(selIdx)} y1={PT} y2={base} stroke="rgba(224,214,255,0.35)" strokeWidth="1" strokeDasharray="2 2" />
        )}

        {months.map((m, i) => (
          <circle key={m.month} cx={px(i)} cy={py(m.despesas)} r={selIdx === i ? 4 : 2.5} fill={RED} />
        ))}
        {months.map((m, i) => (
          <circle key={`inc-${m.month}`} cx={px(i)} cy={py(m.receitas)} r={selIdx === i ? 3.5 : 2} fill={GREEN} opacity="0.9" />
        ))}
        {months.map((m, i) => (
          <circle key={`saldo-${m.month}`} cx={px(i)} cy={py(m.saldo)} r={selIdx === i ? 4 : 2.5} fill={ACCENT} />
        ))}
        {months.map((m, i) => (
          <circle key={`liq-${m.month}`} cx={px(i)} cy={py(m.disponivel)} r={selIdx === i ? 3.5 : 2} fill={CYAN} opacity="0.9" />
        ))}

        {/* Áreas clicáveis: uma "fatia" por mês */}
        {months.map((m, i) => (
          <rect
            key={`hit-${m.month}`}
            x={n === 1 ? 0 : px(i) - hitW / 2}
            y={PT}
            width={hitW}
            height={plotH}
            fill="transparent"
            style={{ cursor: "pointer" }}
            onClick={() => setSel((s) => (s === i ? null : i))}
          />
        ))}

        {months.map((m, i) => (
          <text key={m.month} x={px(i)} y={H - 6} textAnchor="middle" fontSize="9" fill={TEXT_SEC}>
            {monthShort(m.month, lang)}
          </text>
        ))}

        {/* Tooltip com os valores do mês selecionado */}
        {selM && (() => {
          const bw = 148, bh = 72, lx = 10;
          const bx = Math.min(Math.max(px(selIdx!) - bw / 2, 4), W - bw - 4);
          const by = 2;
          return (
            <g pointerEvents="none">
              <rect x={bx} y={by} width={bw} height={bh} rx={8} fill="rgba(21,21,32,0.96)" stroke="rgba(167,139,250,0.35)" strokeWidth="1" />
              <text x={bx + lx} y={by + 14} fontSize="8.5" fontWeight="700" fill={TEXT}>
                {monthShort(selM.month, lang)} {selM.month.slice(0, 4)}
              </text>
              <text x={bx + lx} y={by + 26} fontSize="8" fill={TEXT}>
                {tFn(lang, "fin_entradas")}:{" "}
                <tspan fill={GREEN} fontWeight="700">{fmt(selM.receitas, currency)}</tspan>
              </text>
              <text x={bx + lx} y={by + 37} fontSize="8" fill={TEXT}>
                {tFn(lang, "fin_despesas")}:{" "}
                <tspan fill={RED} fontWeight="700">{fmt(selM.despesas, currency)}</tspan>
              </text>
              <text x={bx + lx} y={by + 48} fontSize="8" fill={TEXT}>
                {tFn(lang, "fin_saldo")}:{" "}
                <tspan fill={ACCENT} fontWeight="700">{fmt(selM.saldo, currency)}</tspan>
              </text>
              <text x={bx + lx} y={by + 59} fontSize="8" fill={TEXT}>
                {tFn(lang, "fin_total_liquido")}:{" "}
                <tspan fill={CYAN} fontWeight="700">{fmt(selM.disponivel, currency)}</tspan>
              </text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
}

function ChartLegend({ lang }: { lang: Lang }) {
  return (
    <div style={{ display: "flex", gap: 12, marginBottom: 10, fontSize: 11 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 5, color: TEXT_SEC }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: RED }} />
        {tFn(lang, "fin_despesas")}
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: 5, color: TEXT_SEC }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: GREEN }} />
        {tFn(lang, "fin_entradas")}
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: 5, color: TEXT_SEC }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: ACCENT }} />
        {tFn(lang, "fin_saldo")}
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: 5, color: TEXT_SEC }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: CYAN }} />
        {tFn(lang, "fin_total_liquido")}
      </span>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function FinancasPage() {
  const router = useRouter();
  const { lang } = useTranslation();
  const [currency, setCurrency] = useState("BRL");
  const [customCat, setCustomCat] = useState<CustomCat | null>(null);
  const [userCategories, setUserCategories] = useState<UserCategory[]>([]);
  const [hiddenCatIds, setHiddenCatIds] = useState<string[]>([]);
  const [subcatOverrides, setSubcatOverrides] = useState<SubcatOverrides>({ hidden: {}, custom: {} });
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportYears, setExportYears] = useState<string[] | null>(null);
  const [monthOffset, setMonthOffset] = useState(0);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [budgets, setBudgets] = useState<FinancialBudget[]>([]);
  const [recurringBudgets, setRecurringBudgets] = useState<FinancialRecurringBudget[]>([]);
  const [stats, setStats] = useState<MonthStat[]>([]);
  const [projection, setProjection] = useState<MonthStat[]>([]);
  const [saldoAcumulado, setSaldoAcumulado] = useState<number | null>(null);
  const swipeRef = useRef<HTMLDivElement>(null);
  const [swipePage, setSwipePage] = useState(0);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [visions, setVisions] = useState<AreaVision[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("overview");
  const [showAddType, setShowAddType] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showBudget, setShowBudget] = useState(false);
  const [showGoalCreate, setShowGoalCreate] = useState(false);
  const [editTx, setEditTx] = useState<FinancialTransaction | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({});
  const [budgetExpanded, setBudgetExpanded] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [filterDateFrom, setFilterDateFrom] = useState("");
  const [filterDateTo, setFilterDateTo] = useState("");
  const [filterCats, setFilterCats] = useState<string[]>([]);
  const [filterSubcats, setFilterSubcats] = useState<string[]>([]);
  const [filterCatsOpen, setFilterCatsOpen] = useState(true);
  const [filterSubcatsOpen, setFilterSubcatsOpen] = useState(true);

  const currentMonth = monthKey(monthOffset);

  const load = useCallback(async () => {
    setLoading(true);
    setSaldoAcumulado(null); // evita mostrar saldo acumulado do mês anterior enquanto recarrega
    setProjection([]);
    try {
      const [prefsRes, txRes, budgetRes, goalsRes, catsRes, recurRes, statsRes, visionsRes] = await Promise.all([
        fetch("/api/preferences").then((r) => r.json()),
        fetch(`/api/financas/transactions?month=${currentMonth}`).then((r) => r.json()),
        fetch(`/api/financas/budgets?month=${currentMonth}`).then((r) => r.json()),
        fetch("/api/goals").then((r) => r.json()),
        fetch("/api/financas/categories").then((r) => r.json()).catch(() => ({ categories: [], hiddenFinCats: [], hiddenFinSubcats: {}, customFinSubcats: {} })),
        fetch("/api/financas/budgets/recurring").then((r) => r.json()).catch(() => []),
        fetch(`/api/financas/stats?month=${currentMonth}`).then((r) => r.json()).catch(() => ({ months: [] })),
        fetch("/api/area-visions").then((r) => r.json()).catch(() => []),
      ]);
      if (prefsRes.context?.currency) setCurrency(prefsRes.context.currency);
      if (prefsRes.context?.custom_fin_cat) setCustomCat(prefsRes.context.custom_fin_cat);
      if (Array.isArray(txRes)) setTransactions(txRes);
      if (Array.isArray(budgetRes)) setBudgets(budgetRes);
      if (Array.isArray(recurRes)) setRecurringBudgets(recurRes);
      if (Array.isArray(statsRes?.months)) setStats(statsRes.months);
      if (Array.isArray(statsRes?.projection)) setProjection(statsRes.projection);
      if (typeof statsRes?.saldo_acumulado === "number") setSaldoAcumulado(statsRes.saldo_acumulado);
      if (Array.isArray(goalsRes)) {
        setGoals(goalsRes.filter((g: Goal) => g.area === "financas" && (!g.source || g.source === "financas") && g.status === "ativa"));
      }
      if (Array.isArray(visionsRes)) setVisions(visionsRes);
      if (catsRes?.categories) setUserCategories(catsRes.categories);
      if (catsRes?.hiddenFinCats) setHiddenCatIds(catsRes.hiddenFinCats);
      setSubcatOverrides({
        hidden: catsRes?.hiddenFinSubcats ?? {},
        custom: catsRes?.customFinSubcats ?? {},
      });
    } catch {
      toast.error(tFn(lang, "fin_erro_carregar_dados"));
    } finally {
      setLoading(false);
    }
  }, [currentMonth]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setCollapsedDays({}); }, [currentMonth]);

  const deleteTx = async (id: string) => {
    try {
      const res = await fetch(`/api/financas/transactions/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      // Atualiza saldo acumulado + gráfico sem recarregar a tela inteira
      const statsRes = await fetch(`/api/financas/stats?month=${currentMonth}`).then((r) => r.json()).catch(() => ({}));
      if (typeof statsRes?.saldo_acumulado === "number") setSaldoAcumulado(statsRes.saldo_acumulado);
      if (Array.isArray(statsRes?.months)) setStats(statsRes.months);
      if (Array.isArray(statsRes?.projection)) setProjection(statsRes.projection);
      toast.success(tFn(lang, "fin_tx_excluida"));
    } catch {
      toast.error(tFn(lang, "fin_erro_excluir_tx"));
    }
    setDeleteId(null);
  };

  const selectCurrency = async (code: string) => {
    setCurrency(code);
    try {
      const prefsRes = await fetch("/api/preferences").then((r) => r.json());
      const ctx = prefsRes.context ?? {};
      await fetch("/api/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: { ...ctx, currency: code } }),
      });
      toast.success(tFn(lang, "fin_moeda_atualizada"));
    } catch {
      toast.error(tFn(lang, "fin_erro_salvar_moeda"));
    }
  };

  // ── Computed ──────────────────────────────────────────────────────────────
  const totalReceitas = transactions.filter((t) => t.type === "receita").reduce((s, t) => s + t.amount, 0);
  const totalDespesas = transactions.filter((t) => t.type === "despesa").reduce((s, t) => s + t.amount, 0);
  // Saldo acumulado (soma desde o 1º lançamento até este mês) — a sobra de um
  // mês entra no seguinte. Fallback para o saldo mensal se o stats não respondeu.
  const saldo = saldoAcumulado ?? (totalReceitas - totalDespesas);
  // Quanto veio de meses anteriores (sobra acumulada até o fim do mês passado).
  const carryover = saldoAcumulado != null ? saldoAcumulado - (totalReceitas - totalDespesas) : null;

  const spendByCategory = mergeCats("despesa", hiddenCatIds, userCategories, customCat, subcatOverrides)
    .map((c) => ({
      ...c,
      total: transactions.filter((t) => t.type === "despesa" && t.category === c.id).reduce((s, t) => s + t.amount, 0),
    }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);

  // Orçamentos visíveis (respeita categorias ocultas)
  const visibleBudgets = budgets.filter((b) => !hiddenCatIds.includes(b.category));

  const grouped = groupByDate(transactions);

  // Filtros do hub de transações
  const filteredTxs = transactions.filter((tx) => {
    if (filterDateFrom && tx.date < filterDateFrom) return false;
    if (filterDateTo && tx.date > filterDateTo) return false;
    if (filterCats.length > 0 && !filterCats.includes(tx.category)) return false;
    if (filterSubcats.length > 0 && !filterSubcats.includes(tx.subcategory ?? "")) return false;
    return true;
  });
  const filteredGrouped = groupByDate(filteredTxs);

  const allCats = [
    ...mergeCats("despesa", hiddenCatIds, userCategories, customCat, subcatOverrides).map((c) => ({ ...c, type: "despesa" as const })),
    ...mergeCats("receita", hiddenCatIds, userCategories, customCat, subcatOverrides).map((c) => ({ ...c, type: "receita" as const })),
  ];
  const selectedCats = allCats.filter((c) => filterCats.length === 0 || filterCats.includes(c.id));
  const uniqueSubcats = Array.from(new Set(selectedCats.flatMap((c) => c.subcats.map((s) => s.label)))).sort();

  const hasActiveFilters = !!(filterDateFrom || filterDateTo || filterCats.length || filterSubcats.length);
  const clearFilters = () => {
    setFilterDateFrom(""); setFilterDateTo("");
    setFilterCats([]); setFilterSubcats([]);
  };

  // ── Exportar planilha ───────────────────────────────────────────────────
  const exportNow = new Date();
  const exportYear = exportNow.getFullYear();
  const exportMonthStart = `${exportYear}-${String(exportNow.getMonth() + 1).padStart(2, "0")}-01`;
  const exportMonthEnd = `${exportYear}-${String(exportNow.getMonth() + 1).padStart(2, "0")}-${String(new Date(exportYear, exportNow.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;

  const txToRow = (tx: FinancialTransaction): (string | number)[] => {
    const conf = resolveCat(tx.category, tx.type, userCategories);
    const catName = catLabel(conf, lang, customCat, userCategories);
    const tipo = tx.type === "receita" ? tFn(lang, "fin_receita_label") : tFn(lang, "fin_despesa_label");
    const value = tx.type === "receita" ? tx.amount : -tx.amount;
    return [tx.date, tipo, catName, tx.subcategory ?? "", tx.description ?? "", value.toFixed(2).replace(".", ",")];
  };

  const buildExportCsv = (txs: FinancialTransaction[]) => {
    const headers = [
      tFn(lang, "fin_csv_data"),
      tFn(lang, "fin_csv_tipo"),
      tFn(lang, "fin_csv_categoria"),
      tFn(lang, "fin_csv_subcategoria"),
      tFn(lang, "fin_csv_descricao"),
      tFn(lang, "fin_csv_valor"),
    ];
    return buildCsv(headers, txs.map(txToRow));
  };

  const exportFiltered = () => {
    if (filteredTxs.length === 0) { toast.error(tFn(lang, "fin_report_sem_dados")); return; }
    downloadCsv(`financas-filtro-${getLocalDate()}.csv`, buildExportCsv(filteredTxs));
    toast.success(tFn(lang, "fin_exportar_feito"));
  };

  const exportXlsx = async (query: string, filename: string) => {
    try {
      const res = await fetch(`/api/financas/export/xlsx?${query}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error === "sem_dados" ? tFn(lang, "fin_report_sem_dados") : tFn(lang, "fin_report_erro"));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(tFn(lang, "fin_exportar_feito"));
    } catch {
      toast.error(tFn(lang, "fin_report_erro"));
    }
  };

  const openExport = () => {
    setExportOpen(true);
    if (exportYears === null) {
      fetch("/api/financas/export?years=1")
        .then((r) => r.json())
        .then((d) => setExportYears(Array.isArray(d?.years) ? (d.years as string[]) : []))
        .catch(() => setExportYears([]));
    }
  };

  // Análises da Visão Geral
  const biggestExpense = transactions
    .filter((t) => t.type === "despesa")
    .reduce<FinancialTransaction | null>((max, t) => (!max || t.amount > max.amount ? t : max), null);
  const prevMonthStat = stats.find((m) => m.month === addMonths(currentMonth, -1));
  const vsPrevPct = prevMonthStat && prevMonthStat.despesas > 0
    ? ((totalDespesas - prevMonthStat.despesas) / prevMonthStat.despesas) * 100
    : null;
  const mediaDiaria = totalDespesas / Math.max(1, daysElapsed(currentMonth));

  if (loading) {
    return (
      <div style={{ minHeight: "100dvh", background: BG, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 36, height: 36, borderRadius: "50%", border: `3px solid ${ACCENT}`, borderTopColor: "transparent", animation: "spin .8s linear infinite" }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100dvh", background: PAGE_BG, paddingBottom: 110 }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg) } }
        .fin-swipe::-webkit-scrollbar { display: none; }
        .fin-swipe { scrollbar-width: none; }
      `}</style>

      {/* ── Header ── */}
      <div style={{
        background: `
          radial-gradient(ellipse 80% 60% at 50% 0%, oklch(.58 .18 270 / .18) 0%, transparent 60%),
          linear-gradient(170deg, oklch(.22 .045 270) 0%, oklch(.15 .022 270) 45%, transparent 100%)
        `,
        padding: "44px 20px 28px", position: "relative", overflow: "hidden",
      }}>
        {/* Decorative elements */}
        <div style={{ position: "absolute", top: -60, right: -30, width: 200, height: 200, borderRadius: "50%", background: "radial-gradient(circle, rgba(167,139,250,0.2) 0%, transparent 70%)" }} />
        <div style={{ position: "absolute", bottom: -40, left: -40, width: 150, height: 150, borderRadius: "50%", background: "radial-gradient(circle, rgba(124,92,255,0.15) 0%, transparent 70%)" }} />
        <div style={{ position: "absolute", top: "30%", right: "10%", width: 8, height: 8, borderRadius: "50%", background: "rgba(255,255,255,0.15)" }} />
        <div style={{ position: "absolute", top: "60%", left: "15%", width: 4, height: 4, borderRadius: "50%", background: "rgba(255,255,255,0.1)" }} />

        <div style={{ position: "relative", zIndex: 1 }}>
          {/* Month navigator */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
            <button type="button" onClick={() => setMonthOffset((p) => p - 1)} style={{
              width: 36, height: 36, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.2)", cursor: "pointer",
              background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center",
              backdropFilter: "blur(10px)",
            }}>
              <ChevronLeft size={17} color="#fff" />
            </button>
            <span style={{ flex: 1, textAlign: "center", fontSize: 15, fontWeight: 700, color: "#fff", textTransform: "capitalize", letterSpacing: "-0.01em" }}>
              {monthLabel(currentMonth, lang)}
            </span>
            <button type="button" onClick={() => setMonthOffset((p) => p + 1)} style={{
              width: 36, height: 36, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.2)", cursor: "pointer",
              background: "rgba(255,255,255,0.08)",
              display: "flex", alignItems: "center", justifyContent: "center",
              backdropFilter: "blur(10px)",
            }}>
              <ChevronRight size={17} color="#fff" />
            </button>
            <button type="button" onClick={openExport} style={{
              width: 36, height: 36, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.2)", cursor: "pointer",
              background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center",
              backdropFilter: "blur(10px)",
            }} title={tFn(lang, "fin_exportar")}>
              <Download size={16} color="#fff" />
            </button>
            <button type="button" onClick={() => setShowSettings(true)} style={{
              width: 36, height: 36, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.2)", cursor: "pointer",
              background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center",
              backdropFilter: "blur(10px)",
            }} title={tFn(lang, "fin_configuracoes")}>
              <Settings size={16} color="#fff" />
            </button>
          </div>

          {/* Balance */}
          <div style={{ textAlign: "center", marginBottom: 20 }}>
            <p style={{ margin: "0 0 4px", fontSize: 11, color: "rgba(255,255,255,0.55)", fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase" }}>
              {tFn(lang, "fin_saldo")}
            </p>
            <p style={{
              margin: 0, fontSize: 38, fontWeight: 800, color: "#fff", letterSpacing: "-1.5px",
              textShadow: "0 2px 20px rgba(124,92,255,0.3)",
            }}>
              {fmt(saldo, currency)}
            </p>
            {carryover != null && carryover !== 0 && (
              <p style={{ margin: "6px 0 0", fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.5)" }}>
                {tFn(lang, "fin_sobra_anterior")}{" "}
                <span style={{ color: carryover >= 0 ? GREEN : RED }}>{carryover >= 0 ? "+" : ""}{fmt(carryover, currency)}</span>
              </p>
            )}
          </div>

          {/* Receitas / Despesas pills */}
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{
              flex: 1, background: "rgba(255,255,255,0.06)", borderRadius: 16,
              padding: "12px 14px", border: "1px solid rgba(255,255,255,0.1)",
              backdropFilter: "blur(12px)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{
                  width: 28, height: 28, borderRadius: 10,
                  background: "rgba(34,197,94,0.2)", display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <TrendingUp size={14} color="#4ade80" />
                </div>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", fontWeight: 600 }}>{tFn(lang, "fin_receitas")}</span>
              </div>
              <p style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#fff" }}>{fmt(totalReceitas, currency)}</p>
            </div>
            <div style={{
              flex: 1, background: "rgba(255,255,255,0.06)", borderRadius: 16,
              padding: "12px 14px", border: "1px solid rgba(255,255,255,0.1)",
              backdropFilter: "blur(12px)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <div style={{
                  width: 28, height: 28, borderRadius: 10,
                  background: "rgba(255,92,92,0.2)", display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <TrendingDown size={14} color="#f87171" />
                </div>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", fontWeight: 600 }}>{tFn(lang, "fin_despesas")}</span>
              </div>
              <p style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#fff" }}>{fmt(totalDespesas, currency)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: "flex", padding: "6px 6px 4px", background: SURFACE, borderBottom: `1px solid ${BORDER}` }}>
        {tabItems.map(({ id, key, icon: Icon }) => {
          const active = tab === id;
          return (
            <button key={id} type="button" onClick={() => setTab(id)}
              style={{
                flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
                padding: "6px 2px", border: 0, cursor: "pointer", borderRadius: 10,
                background: active ? ACCENT_SOFT : "transparent", fontFamily: "inherit",
              }}>
              <Icon size={18} color={active ? ACCENT : TEXT_SEC} />
              <span style={{ fontSize: 10, fontWeight: active ? 700 : 600, color: active ? ACCENT : TEXT_SEC, whiteSpace: "nowrap" }}>
                {tFn(lang, key)}
              </span>
            </button>
          );
        })}
      </div>

      <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: 14 }}>

        {/* ═══ TAB: VISÃO GERAL ═══ */}
        {tab === "overview" && (
          <>
            {/* Tendência + Projeção (deslize horizontal) */}
            {stats.length > 0 && (
              <>
                <div
                  ref={swipeRef}
                  className="fin-swipe"
                  onScroll={(e) => setSwipePage(e.currentTarget.scrollLeft > e.currentTarget.clientWidth * 0.5 ? 1 : 0)}
                  style={{ display: "flex", gap: 12, overflowX: "auto", scrollSnapType: "x mandatory" }}
                >
                  <div style={{ ...cardStyle, flex: "0 0 100%", scrollSnapAlign: "start" }}>
                    <div style={{ height: 3, background: `${GRAD}` }} />
                    <div style={{ padding: "14px 16px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                        <p style={sectionTitle}>{tFn(lang, "fin_tendencia")}</p>
                        <span style={{ fontSize: 10, color: TEXT_SEC, fontWeight: 600 }}>{tFn(lang, "fin_ultimos_meses")}</span>
                      </div>
                      <ChartLegend lang={lang} />
                      <TrendChart months={stats} lang={lang} currency={currency} />
                    </div>
                  </div>
                  {projection.length > 0 && (
                    <div style={{ ...cardStyle, flex: "0 0 100%", scrollSnapAlign: "start" }}>
                      <div style={{ height: 3, background: `${GRAD}` }} />
                      <div style={{ padding: "14px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                          <p style={sectionTitle}>{tFn(lang, "fin_projecao")}</p>
                          <span style={{ fontSize: 10, color: TEXT_SEC, fontWeight: 600 }}>{tFn(lang, "fin_proximos_meses")}</span>
                        </div>
                        <ChartLegend lang={lang} />
                        <TrendChart months={projection} lang={lang} currency={currency} projected />
                      </div>
                    </div>
                  )}
                </div>
                {projection.length > 0 && (
                  <div style={{ display: "flex", justifyContent: "center", gap: 6 }}>
                    {[0, 1].map((i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={i === 0 ? tFn(lang, "fin_tendencia") : tFn(lang, "fin_projecao")}
                        onClick={() => swipeRef.current?.scrollTo({ left: i * ((swipeRef.current?.clientWidth ?? 0) + 12), behavior: "smooth" })}
                        style={{ width: 6, height: 6, borderRadius: "50%", border: 0, padding: 0, cursor: "pointer", background: swipePage === i ? ACCENT : "rgba(167,139,250,0.25)" }}
                      />
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Análises rápidas */}
            {(totalReceitas > 0 || totalDespesas > 0) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                <div style={{ ...cardStyle, borderRadius: 14, padding: "12px 10px" }}>
                  <p style={{ margin: "0 0 6px", fontSize: 9, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: TEXT_SEC }}>
                    {tFn(lang, "fin_media_diaria")}
                  </p>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: TEXT }}>{fmt(mediaDiaria, currency)}</p>
                </div>
                <div style={{ ...cardStyle, borderRadius: 14, padding: "12px 10px" }}>
                  <p style={{ margin: "0 0 6px", fontSize: 9, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: TEXT_SEC }}>
                    {tFn(lang, "fin_maior_gasto")}
                  </p>
                  {biggestExpense ? (
                    <>
                      <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: RED }}>{fmt(biggestExpense.amount, currency)}</p>
                      <p style={{ margin: "2px 0 0", fontSize: 9, color: TEXT_SEC, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {catLabel(resolveCat(biggestExpense.category, "despesa", userCategories), lang, customCat, userCategories)}
                      </p>
                    </>
                  ) : (
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: TEXT_SEC }}>—</p>
                  )}
                </div>
                <div style={{ ...cardStyle, borderRadius: 14, padding: "12px 10px" }}>
                  <p style={{ margin: "0 0 6px", fontSize: 9, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: TEXT_SEC }}>
                    {tFn(lang, "fin_vs_mes_anterior")}
                  </p>
                  {vsPrevPct === null ? (
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: TEXT_SEC }}>—</p>
                  ) : (
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 800, color: vsPrevPct <= 0 ? GREEN : RED }}>
                      {vsPrevPct > 0 ? "↑" : "↓"} {Math.abs(vsPrevPct).toFixed(0)}%
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Spending by category */}
            {spendByCategory.length > 0 && (
              <div style={cardStyle}>
                <div style={{ height: 3, background: `${GRAD}` }} />
                <div style={{ padding: "14px 16px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <p style={sectionTitle}>{tFn(lang, "fin_categorias_despesas")}</p>
                    <button type="button" onClick={() => setShowCategoryManager(true)} style={{
                      border: 0, background: "transparent", cursor: "pointer", padding: 4,
                      color: ACCENT, display: "flex", alignItems: "center", gap: 4,
                      fontFamily: "inherit", fontSize: 11, fontWeight: 600,
                    }}>
                      <Settings size={12} /> {tFn(lang, "fin_gerenciar")}
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                    {spendByCategory.slice(0, 5).map((c) => {
                      const pct = totalDespesas > 0 ? (c.total / totalDespesas) * 100 : 0;
                      const label = catLabel(c, lang, customCat, userCategories);
                      const emoji = catEmoji(c, customCat);
                      return (
                        <div key={c.id}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <span style={{ fontSize: 15 }}>{emoji}</span>
                            <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: TEXT }}>{label}</span>
                            <span style={{ fontSize: 12, fontWeight: 700, color: RED }}>{fmt(c.total, currency)}</span>
                          </div>
                          <div style={{ height: 4, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                            <div style={{
                              height: "100%", borderRadius: 9999,
                              background: ACCENT,
                              width: `${Math.max(pct, 2)}%`, transition: "width .5s ease",
                            }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Budget summary */}
            {visibleBudgets.length > 0 && (() => {
              const allItems = buildBudgetRows(visibleBudgets, transactions, userCategories, customCat, lang);

              const visibleItems = budgetExpanded ? allItems : allItems.slice(0, 3);
              const hasMore = allItems.length > 3;

              const totalLimit = allItems.reduce((s, i) => s + (i.limit ?? 0), 0);
              const totalSpent = allItems.reduce((s, i) => s + i.spent, 0);
              const totalPct = totalLimit > 0 ? Math.min((totalSpent / totalLimit) * 100, 100) : 0;
              const totalOver = totalSpent > totalLimit;

              return (
              <div style={cardStyle}>
                <div style={{ height: 3, background: `${GRAD}` }} />
                <div style={{ padding: "14px 16px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <p style={sectionTitle}>{tFn(lang, "fin_orcamento")}</p>
                    <button type="button" onClick={() => { setTab("budget"); }} style={{
                      border: 0, background: "transparent", cursor: "pointer",
                      fontSize: 11, fontWeight: 600, color: ACCENT, fontFamily: "inherit",
                    }}>
                      {tFn(lang, "fin_editar_arrow")}
                    </button>
                  </div>

                  {visibleItems.map(({ key, spent, pct, over, label, emoji, limit, recurring }) => (
                    <div key={key} style={{ marginBottom: 8 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <span style={{ fontSize: 15 }}>{emoji}</span>
                        <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: TEXT }}>{label}{recurring && <Repeat size={11} style={{ color: ACCENT, verticalAlign: -1, marginLeft: 5 }} />}</span>
                        <span style={{ fontSize: 11, fontWeight: 700, color: over ? RED : TEXT_SEC }}>
                          {fmt(spent, currency)}
                          {limit !== null && <span style={{ fontWeight: 500, color: TEXT_SEC }}> / {fmt(limit, currency)}</span>}
                        </span>
                      </div>
                      <div style={{ height: 5, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                        <div style={{
                          height: "100%", borderRadius: 9999,
                          background: over ? RED : pct > 80 ? AMBER : GREEN,
                          width: `${limit !== null ? pct : 100}%`, transition: "width .5s ease",
                        }} />
                      </div>
                    </div>
                  ))}

                  {/* Expand/collapse toggle */}
                  {hasMore && (
                    <button type="button" onClick={() => setBudgetExpanded(!budgetExpanded)} style={{
                      border: 0, background: "transparent", cursor: "pointer",
                      padding: "4px 0 10px", width: "100%",
                      fontFamily: "inherit", fontSize: 11, fontWeight: 600,
                      color: ACCENT, textAlign: "center",
                    }}>
                      {budgetExpanded ? tFn(lang, "fin_mostrar_menos") : tFn(lang, "fin_mostrar_todos", { n: String(allItems.length) })}
                    </button>
                  )}

                  {/* Total row */}
                  <div style={{
                    paddingTop: 10,
                    borderTop: `1px solid ${BORDER}`,
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: TEXT }}>{tFn(lang, "fin_total")}</span>
                      <span style={{ flex: 1 }} />
                      <span style={{ fontSize: 12, fontWeight: 800, color: totalOver ? RED : TEXT }}>
                        {fmt(totalSpent, currency)}
                        <span style={{ fontWeight: 500, color: TEXT_SEC }}> / {fmt(totalLimit, currency)}</span>
                      </span>
                    </div>
                    <div style={{ height: 6, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                      <div style={{
                        height: "100%", borderRadius: 9999,
                        background: totalOver ? RED : totalPct > 80 ? AMBER : GREEN,
                        width: `${totalPct}%`, transition: "width .5s ease",
                      }} />
                    </div>
                    <p style={{ margin: "4px 0 0", fontSize: 10, color: totalOver ? RED : TEXT_SEC, textAlign: "right" }}>
                      {tFn(lang, "fin_pct_orcamento", { pct: String(Math.round(totalPct)) })}
                    </p>
                  </div>

                  {/* Projeção: receitas do mês − orçamento planejado */}
                  <div style={{
                    marginTop: 12, padding: "12px 14px", borderRadius: 12,
                    background: "rgba(124,92,255,0.06)", border: `1px solid ${BORDER}`,
                  }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TEXT_SEC }}>
                        {tFn(lang, "fin_sobra_projetada")}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 800, color: (totalReceitas - totalLimit) >= 0 ? GREEN : RED }}>
                        {fmt(totalReceitas - totalLimit, currency)}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: TEXT_SEC }}>
                      <span>{tFn(lang, "fin_receitas")} {fmt(totalReceitas, currency)}</span>
                      <span>− {tFn(lang, "fin_orcamento")} {fmt(totalLimit, currency)}</span>
                    </div>
                  </div>
                </div>
              </div>
              );
            })()}

            {/* Financial goals */}
            <div style={cardStyle}>
              <div style={{ height: 3, background: `${GRAD}` }} />
              <div style={{ padding: "14px 16px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: goals.length > 0 ? 12 : 0 }}>
                  <p style={sectionTitle}>{tFn(lang, "fin_metas_fin")}</p>
                  <button type="button" onClick={() => setShowGoalCreate(true)} style={{
                    border: 0, background: ACCENT_SOFT, borderRadius: 8, padding: "5px 10px", cursor: "pointer",
                    fontSize: 11, fontWeight: 700, color: ACCENT, fontFamily: "inherit",
                    display: "flex", alignItems: "center", gap: 4,
                  }}>
                    <Plus size={11} /> {tFn(lang, "fin_criar_meta_fin")}
                  </button>
                </div>

                {goals.length === 0 ? (
                  <div style={{ textAlign: "center", padding: "20px 0 8px" }}>
                    <Target size={28} style={{ color: TEXT_SEC, marginBottom: 8, opacity: 0.5 }} />
                    <p style={{ margin: 0, fontSize: 13, color: TEXT_SEC, fontStyle: "italic" }}>
                      {tFn(lang, "fin_sem_metas_fin")}
                    </p>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {goals.map((g) => {
                      const stages = (g as Goal & { goal_stages?: { status: string }[] }).goal_stages ?? [];
                      const done = stages.filter((s) => s.status === "concluida").length;
                      const pct = stages.length > 0 ? Math.round((done / stages.length) * 100) : 0;
                      return (
                        <button key={g.id} type="button" onClick={() => router.push("/agenda")} style={{
                          display: "flex", alignItems: "center", gap: 10, padding: "11px 12px",
                          borderRadius: 13, border: `1px solid ${BORDER}`,
                          background: CARD, cursor: "pointer", textAlign: "left",
                          width: "100%", fontFamily: "inherit",
                        }}>
                          <div style={{
                            width: 36, height: 36, borderRadius: 12, flexShrink: 0,
                            background: ACCENT_SOFT, display: "flex", alignItems: "center", justifyContent: "center",
                          }}>
                            <Target size={16} style={{ color: ACCENT }} />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 700, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {g.title}
                            </p>
                            <div style={{ height: 3, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                              <div style={{ height: "100%", borderRadius: 9999, background: ACCENT, width: `${pct}%`, transition: "width .5s ease" }} />
                            </div>
                          </div>
                          <span style={{ fontSize: 12, fontWeight: 700, color: ACCENT, flexShrink: 0 }}>{pct}%</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Empty state — no transactions & no budgets */}
            {transactions.length === 0 && budgets.length === 0 && (
              <div style={{ textAlign: "center", padding: "20px 0" }}>
                <Wallet size={40} style={{ color: TEXT_SEC, marginBottom: 10, opacity: 0.4 }} />
                <p style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: TEXT }}>
                  {tFn(lang, "fin_sem_transacoes")}
                </p>
                <p style={{ margin: 0, fontSize: 13, color: TEXT_SEC }}>
                  {tFn(lang, "fin_toque_comecar")}
                </p>
              </div>
            )}
          </>
        )}

        {/* ═══ TAB: TRANSAÇÕES ═══ */}
        {tab === "transactions" && (
          <div style={cardStyle}>
            <div style={{ height: 3, background: `${GRAD}` }} />
            <div style={{ padding: "14px 16px" }}>
              {grouped.length === 0 ? (
                <div style={{ textAlign: "center", padding: "28px 0" }}>
                  <Wallet size={36} style={{ color: TEXT_SEC, marginBottom: 10, opacity: 0.4 }} />
                  <p style={{ margin: 0, fontSize: 13, color: TEXT_SEC, fontStyle: "italic" }}>
                    {tFn(lang, "fin_sem_transacoes")}
                  </p>
                </div>
              ) : (
                <>
                  {/* Barra de filtro */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                    <p style={{ margin: 0, fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: TEXT_SEC }}>
                      {filteredGrouped.length} {tFn(lang, filteredGrouped.length === 1 ? "fin_dia" : "fin_dias")}
                    </p>
                    <button type="button" onClick={() => setShowFilters(!showFilters)} style={{
                      border: `1px solid ${hasActiveFilters ? ACCENT : BORDER}`, borderRadius: 10, padding: "6px 12px",
                      background: hasActiveFilters ? "rgba(124,92,255,0.08)" : "transparent", cursor: "pointer",
                      fontFamily: "inherit", fontSize: 11, fontWeight: 700, color: hasActiveFilters ? ACCENT : TEXT_SEC,
                      display: "flex", alignItems: "center", gap: 5,
                    }}>
                      <SlidersHorizontal size={12} /> {tFn(lang, "fin_filtrar")}
                    </button>
                  </div>

                  {/* Painel de filtros */}
                  {showFilters && (
                    <div style={{ marginBottom: 14, padding: "12px 14px", borderRadius: 14, background: CARD, border: `1px solid ${BORDER}`, display: "flex", flexDirection: "column", gap: 12 }}>
                      <div>
                        <p style={{ margin: "0 0 6px", fontSize: 10, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TEXT_SEC }}>{tFn(lang, "fin_data_filtro")}</p>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} style={dateInputS} />
                          <span style={{ fontSize: 11, color: TEXT_SEC }}>{tFn(lang, "fin_ate")}</span>
                          <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} style={dateInputS} />
                        </div>
                      </div>

                      <div>
                        <button type="button" onClick={() => setFilterCatsOpen(!filterCatsOpen)} style={{
                          width: "100%", display: "flex", alignItems: "center", gap: 6, padding: 0, margin: "0 0 8px",
                          border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                        }}>
                          <ChevronDown size={12} color={TEXT_SEC} style={{ transform: filterCatsOpen ? "none" : "rotate(-90deg)", transition: "transform .15s ease" }} />
                          <span style={{ flex: 1, fontSize: 10, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TEXT_SEC }}>{tFn(lang, "fin_categorias")}</span>
                          {filterCats.length > 0 && <span style={{ fontSize: 10, fontWeight: 700, color: ACCENT }}>{filterCats.length}</span>}
                        </button>
                        {filterCatsOpen && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {allCats.map((c) => {
                              const active = filterCats.includes(c.id);
                              return (
                                <button key={c.id} type="button" onClick={() => {
                                  if (active) {
                                    const next = filterCats.filter((x) => x !== c.id);
                                    setFilterCats(next);
                                    if (next.length === 0) setFilterSubcats([]);
                                  } else {
                                    setFilterCats([...filterCats, c.id]);
                                  }
                                }} style={{
                                  flexShrink: 0, padding: "5px 11px", borderRadius: 20, border: active ? "1.5px solid #7C5CFF" : `1.5px solid ${BORDER}`,
                                  background: active ? "rgba(124,92,255,0.08)" : BG, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
                                  fontSize: 11, fontWeight: 600, color: active ? "#A78BFA" : TEXT_SEC,
                                }}>
                                  {catEmoji(c, customCat)} {catLabel(c, lang, customCat, userCategories)}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {filterCats.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 11, color: TEXT_SEC, fontStyle: "italic" }}>{tFn(lang, "fin_selecione_categoria")}</p>
                      ) : (
                        <div>
                          <button type="button" onClick={() => setFilterSubcatsOpen(!filterSubcatsOpen)} style={{
                            width: "100%", display: "flex", alignItems: "center", gap: 6, padding: 0, margin: "0 0 8px",
                            border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                          }}>
                            <ChevronDown size={12} color={TEXT_SEC} style={{ transform: filterSubcatsOpen ? "none" : "rotate(-90deg)", transition: "transform .15s ease" }} />
                            <span style={{ flex: 1, fontSize: 10, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TEXT_SEC }}>{tFn(lang, "fin_subcategorias")}</span>
                            {filterSubcats.length > 0 && <span style={{ fontSize: 10, fontWeight: 700, color: ACCENT }}>{filterSubcats.length}</span>}
                          </button>
                          {filterSubcatsOpen && (uniqueSubcats.length === 0 ? (
                            <p style={{ margin: 0, fontSize: 11, color: TEXT_SEC, fontStyle: "italic" }}>{tFn(lang, "fin_nenhuma_subcategoria")}</p>
                          ) : (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                              {uniqueSubcats.map((label) => {
                                const active = filterSubcats.includes(label);
                                return (
                                  <button key={label} type="button" onClick={() => setFilterSubcats((p) => active ? p.filter((x) => x !== label) : [...p, label])} style={{
                                    flexShrink: 0, padding: "5px 11px", borderRadius: 20, border: active ? "1.5px solid #7C5CFF" : `1.5px solid ${BORDER}`,
                                    background: active ? "rgba(124,92,255,0.08)" : BG, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
                                    fontSize: 11, fontWeight: 600, color: active ? "#A78BFA" : TEXT_SEC,
                                  }}>
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      )}

                      {hasActiveFilters && (
                        <button type="button" onClick={clearFilters} style={{
                          border: 0, background: "transparent", cursor: "pointer", padding: "4px 0",
                          fontFamily: "inherit", fontSize: 11, fontWeight: 700, color: RED, textAlign: "left",
                        }}>
                          {tFn(lang, "fin_limpar_filtros")}
                        </button>
                      )}
                    </div>
                  )}

                  {filteredGrouped.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "24px 0" }}>
                      <p style={{ margin: 0, fontSize: 13, color: TEXT_SEC, fontStyle: "italic" }}>{tFn(lang, "fin_nenhuma_tx_filtros")}</p>
                    </div>
                  ) : (
                    filteredGrouped.map(({ date, txs }) => {
                      const dayExpense = txs.filter((t) => t.type === "despesa").reduce((s, t) => s + t.amount, 0);
                      const dayIncome = txs.filter((t) => t.type === "receita").reduce((s, t) => s + t.amount, 0);
                      const collapsed = collapsedDays[date] ?? date !== filteredGrouped[0]?.date;
                      return (
                        <div key={date} style={{ marginBottom: 12 }}>
                          <button type="button" onClick={() => setCollapsedDays((p) => ({ ...p, [date]: !collapsed }))} style={{
                            width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "6px 2px",
                            border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                          }}>
                            <ChevronDown size={14} color={TEXT_SEC} style={{ transform: collapsed ? "rotate(-90deg)" : "none", transition: "transform .15s ease", flexShrink: 0 }} />
                            <span style={{ flex: 1, fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: TEXT }}>
                              {fmtDateShort(date, lang)}
                            </span>
                            <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 1 }}>
                              {dayExpense > 0 && <span style={{ fontSize: 11, fontWeight: 800, color: RED }}>−{fmt(dayExpense, currency)}</span>}
                              {dayIncome > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: GREEN }}>+{fmt(dayIncome, currency)}</span>}
                            </span>
                          </button>
                          {!collapsed && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 2 }}>
                              {txs.map((tx) => {
                                const conf = resolveCat(tx.category, tx.type, userCategories);
                                const isIncome = tx.type === "receita";
                                const catName = catLabel(conf, lang, customCat, userCategories);
                                const emoji = catEmoji(conf, customCat);
                                return (
                                  <div key={tx.id} style={{
                                    display: "flex", alignItems: "center", gap: 10, padding: "10px 12px",
                                    borderRadius: 13, background: CARD,
                                    border: `1px solid ${BORDER}`,
                                  }}>
                                    <div style={{
                                      width: 36, height: 36, borderRadius: 12, flexShrink: 0,
                                      background: isIncome ? "rgba(34,197,94,0.08)" : ACCENT_SOFT,
                                      display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17,
                                    }}>
                                      {emoji}
                                    </div>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        {tx.description || tx.subcategory || catName}
                                      </p>
                                      <p style={{ margin: 0, fontSize: 11, color: TEXT_SEC }}>
                                        {catName}{tx.subcategory ? ` › ${tx.subcategory}` : ""}
                                      </p>
                                    </div>
                                    <span style={{ fontSize: 13, fontWeight: 800, color: isIncome ? GREEN : RED, flexShrink: 0 }}>
                                      {isIncome ? "+" : "-"}{fmt(tx.amount, currency)}
                                    </span>
                                    <div style={{ display: "flex", gap: 2, flexShrink: 0 }}>
                                      <button type="button" onClick={() => setEditTx(tx)} style={{ border: 0, background: "none", cursor: "pointer", padding: 6, color: TEXT_SEC }}>
                                        <Pencil size={13} />
                                      </button>
                                      <button type="button" onClick={() => setDeleteId(tx.id)} style={{ border: 0, background: "none", cursor: "pointer", padding: 6, color: RED }}>
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          <div style={{ height: 1, background: BORDER, marginTop: 10 }} />
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* ═══ TAB: ORÇAMENTO ═══ */}
        {tab === "budget" && (
          <div style={cardStyle}>
            <div style={{ height: 3, background: `${GRAD}` }} />
            <div style={{ padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                <p style={sectionTitle}>{tFn(lang, "fin_orcamento_mensal")}</p>
                <button type="button" onClick={() => setShowBudget(true)} style={{
                  border: 0, background: ACCENT_SOFT, borderRadius: 8, padding: "5px 10px", cursor: "pointer",
                  fontSize: 11, fontWeight: 700, color: ACCENT, fontFamily: "inherit",
                  display: "flex", alignItems: "center", gap: 4,
                }}>
                  <Pencil size={11} /> {tFn(lang, "fin_editar_orcamento")}
                </button>
              </div>

              {visibleBudgets.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px 0" }}>
                  <Wallet size={32} style={{ color: TEXT_SEC, marginBottom: 8, opacity: 0.4 }} />
                  <p style={{ margin: "0 0 12px", fontSize: 13, color: TEXT_SEC }}>
                    {tFn(lang, "fin_nenhum_orcamento")}
                  </p>
                  <button type="button" onClick={() => setShowBudget(true)} style={{
                    padding: "10px 20px", borderRadius: 12, border: 0, cursor: "pointer",
                    background: ACCENT, color: "#fff", fontSize: 13, fontWeight: 700, fontFamily: "inherit",
                  }}>
                    {tFn(lang, "fin_definir_orcamentos")}
                  </button>
                </div>
              ) : (
                (() => {
                  const items = buildBudgetRows(visibleBudgets, transactions, userCategories, customCat, lang);
                  const totalLimit = items.reduce((s, i) => s + (i.limit ?? 0), 0);
                  const totalSpent = items.reduce((s, i) => s + i.spent, 0);
                  const totalPct = totalLimit > 0 ? Math.min((totalSpent / totalLimit) * 100, 100) : 0;
                  const totalOver = totalSpent > totalLimit;
                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {items.map(({ key, label, emoji, spent, pct, over, limit, recurring }) => (
                          <div key={key}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                              <span style={{ fontSize: 15 }}>{emoji}</span>
                              <span style={{ flex: 1, fontSize: 12, fontWeight: 600, color: TEXT }}>{label}{recurring && <Repeat size={11} style={{ color: ACCENT, verticalAlign: -1, marginLeft: 5 }} />}</span>
                              <span style={{ fontSize: 11, fontWeight: 700, color: over ? RED : TEXT_SEC }}>
                                {fmt(spent, currency)}
                                {limit !== null && <span style={{ fontWeight: 500, color: TEXT_SEC }}> / {fmt(limit, currency)}</span>}
                              </span>
                            </div>
                            <div style={{ height: 6, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                              <div style={{
                                height: "100%", borderRadius: 9999,
                                background: over ? RED : pct > 80 ? AMBER : GREEN,
                                width: `${limit !== null ? pct : 100}%`, transition: "width .5s ease",
                              }} />
                            </div>
                          </div>
                      ))}

                      {/* Total row */}
                      <div style={{ paddingTop: 12, borderTop: `1px solid ${BORDER}`, marginTop: 4 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                          <span style={{ fontSize: 13, fontWeight: 800, color: TEXT }}>{tFn(lang, "fin_total")}</span>
                          <span style={{ flex: 1 }} />
                          <span style={{ fontSize: 12, fontWeight: 800, color: totalOver ? RED : TEXT }}>
                            {fmt(totalSpent, currency)}
                            <span style={{ fontWeight: 500, color: TEXT_SEC }}> / {fmt(totalLimit, currency)}</span>
                          </span>
                        </div>
                        <div style={{ height: 6, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden" }}>
                          <div style={{
                            height: "100%", borderRadius: 9999,
                            background: totalOver ? RED : totalPct > 80 ? AMBER : GREEN,
                            width: `${totalPct}%`, transition: "width .5s ease",
                          }} />
                        </div>
                        <p style={{ margin: "4px 0 0", fontSize: 10, color: totalOver ? RED : TEXT_SEC, textAlign: "right" }}>
                          {tFn(lang, "fin_pct_orcamento", { pct: String(Math.round(totalPct)) })}
                        </p>
                      </div>

                      {/* Projeção: receitas do mês − orçamento planejado */}
                      <div style={{
                        marginTop: 12, padding: "12px 14px", borderRadius: 12,
                        background: "rgba(124,92,255,0.06)", border: `1px solid ${BORDER}`,
                      }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: TEXT_SEC }}>
                            {tFn(lang, "fin_sobra_projetada")}
                          </span>
                          <span style={{ fontSize: 15, fontWeight: 800, color: (totalReceitas - totalLimit) >= 0 ? GREEN : RED }}>
                            {fmt(totalReceitas - totalLimit, currency)}
                          </span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: TEXT_SEC }}>
                          <span>{tFn(lang, "fin_receitas")} {fmt(totalReceitas, currency)}</span>
                          <span>− {tFn(lang, "fin_orcamento")} {fmt(totalLimit, currency)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        )}

        {/* ═══ TAB: RELATÓRIOS ═══ */}
        {tab === "reports" && (
          <FinancasReports
            currency={currency}
            userCategories={userCategories}
            customCat={customCat}
            lang={lang}
          />
        )}

        {/* ═══ TAB: ASSISTENTE ═══ */}
        {tab === "assistant" && <FinanceChat />}

      </div>

      {/* ── Exportar planilha ── */}
      {exportOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
          onClick={() => setExportOpen(false)}>
          <div style={{ width: "100%", maxWidth: 340, background: SURFACE, borderRadius: 20, padding: 24, border: `1px solid ${BORDER}` }}
            onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 14px", fontSize: 18, fontWeight: 700, color: TEXT }}>{tFn(lang, "fin_exportar_titulo")}</h3>
            {hasActiveFilters && (
              <button type="button" onClick={() => { setExportOpen(false); exportFiltered(); }}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "13px 16px", borderRadius: 12, border: `1px solid ${BORDER}`, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: TEXT, marginBottom: 8 }}>
                <span>{tFn(lang, "fin_exportar_filtro")}</span>
                <span style={{ color: TEXT_SEC, fontWeight: 500 }}>{filteredTxs.length}</span>
              </button>
            )}
            <button type="button" onClick={() => { setExportOpen(false); exportXlsx(`month=${exportMonthStart.slice(0, 7)}`, `financas-${exportMonthStart.slice(0, 7)}.xlsx`); }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "13px 16px", borderRadius: 12, border: `1px solid ${BORDER}`, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: TEXT, marginBottom: 8 }}>
              <span>{tFn(lang, "fin_exportar_mes")}</span>
            </button>
            <button type="button" onClick={() => { setExportOpen(false); exportXlsx(`year=${exportYear}`, `financas-${exportYear}.xlsx`); }}
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "13px 16px", borderRadius: 12, border: `1px solid ${BORDER}`, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: TEXT, marginBottom: 8 }}>
              <span>{tFn(lang, "fin_exportar_ano")}</span>
              <span style={{ color: TEXT_SEC, fontWeight: 500 }}>{exportYear}</span>
            </button>
            {(exportYears ?? []).filter((y) => Number(y) !== exportYear).map((y) => (
              <button key={y} type="button" onClick={() => { setExportOpen(false); exportXlsx(`year=${y}`, `financas-${y}.xlsx`); }}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", padding: "13px 16px", borderRadius: 12, border: `1px solid ${BORDER}`, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: TEXT, marginBottom: 8 }}>
                <span>{y}</span>
              </button>
            ))}
            <button type="button" onClick={() => setExportOpen(false)}
              style={{ width: "100%", padding: "12px", borderRadius: 12, border: `1px solid ${BORDER}`, background: "transparent", color: TEXT_SEC, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              {tFn(lang, "cancelar")}
            </button>
          </div>
        </div>
      )}

      {/* ── FAB ── */}
      {tab !== "assistant" && (
        <button
          type="button"
          onClick={() => setShowAddType(true)}
          style={{
            position: "fixed", bottom: 100, right: 20, zIndex: 40,
            width: 56, height: 56, borderRadius: "50%", border: 0, cursor: "pointer",
            background: ACCENT,
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 4px 20px rgba(124,92,255,0.4)",
            transition: "transform .15s ease",
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = "scale(1.08)"; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.transform = "scale(1)"; }}
        >
          <Plus size={26} color="#fff" />
        </button>
      )}

      {/* ── Sheets & Modals ── */}
      {showAddType && (
        <AddTypeSheet
          lang={lang}
          onManual={() => setShowAdd(true)}
          onPhoto={() => router.push("/financas/registrar")}
          onBudget={() => setShowBudget(true)}
          onClose={() => setShowAddType(false)}
        />
      )}

      {(showAdd || editTx) && (
        <TransactionModal
          initial={editTx}
          onClose={() => { setShowAdd(false); setEditTx(null); }}
          onSaved={load}
          lang={lang}
          currency={currency}
          customCat={customCat}
          onCustomCatUpdated={setCustomCat}
          userCategories={userCategories}
          hiddenCatIds={hiddenCatIds}
          subcatOverrides={subcatOverrides}
          onManageCategories={() => {
            setShowAdd(false);
            setEditTx(null);
            setShowCategoryManager(true);
          }}
        />
      )}

      {showSettings && (
        <FinanceSettingsSheet
          currency={currency}
          lang={lang}
          onSelectCurrency={selectCurrency}
          onOpenCategories={() => { setShowSettings(false); setShowCategoryManager(true); }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showCategoryManager && (
        <CategoryManager
          type="despesa"
          hiddenIds={hiddenCatIds}
          userCategories={userCategories}
          customCat={customCat}
          lang={lang}
          subcatOverrides={subcatOverrides}
          onHiddenChange={setHiddenCatIds}
          onSubcatOverridesChange={setSubcatOverrides}
          onCategoriesChange={load}
          onClose={() => setShowCategoryManager(false)}
        />
      )}

      {showBudget && (
        <BudgetModal
          budgets={budgets}
          month={currentMonth}
          onClose={() => setShowBudget(false)}
          onSaved={load}
          lang={lang}
          currency={currency}
          customCat={customCat}
          userCategories={userCategories}
          hiddenCatIds={hiddenCatIds}
          subcatOverrides={subcatOverrides}
          recurringBudgets={recurringBudgets}
        />
      )}

      {showGoalCreate && (
        <GoalCreateSheet
          initialArea="financas"
          source="financas"
          onClose={() => setShowGoalCreate(false)}
          onCreated={load}
          visions={visions}
        />
      )}

      {deleteId && (
        <DeleteConfirm
          onConfirm={() => deleteTx(deleteId)}
          onCancel={() => setDeleteId(null)}
          lang={lang}
        />
      )}
    </div>
  );
}
