import { Workbook } from "exceljs";
import type { Cell } from "exceljs";
import type { FinancialTransaction, FinancialBudget } from "@/types";
import {
  mergeCats,
  resolveCat,
  type CustomCat,
  type UserCategory,
  type FinCat,
} from "@/lib/financas-categories";
import { t, type Lang } from "@/lib/i18n";

// Matriz no estilo da planilha "Finanzas Familia" do usuário.
// - Ano: linhas = categoria → subcategoria; colunas = 12 meses, com os blocos
//   "Planejado" (orçamento) e "Realizado" (transações) lado a lado.
// - Mês: mesma ideia, mas com uma única coluna "Planejado" × "Realizado".

const MONTHS = 12;

const MONTH_LABELS: Record<Lang, string[]> = {
  pt: ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"],
  es: ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"],
  en: ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"],
};

// Colunas (1-based) do layout anual.
const C_CAT = 1;
const C_SUB = 2;
const C_PLAN_START = 3; // 3..14
const C_PLAN_TOTAL = 15;
const C_REAL_START = 16; // 16..27
const C_REAL_TOTAL = 28;
const C_MAX = 28;

// Cores (ARGB).
const C_HEADER_BG = "FF2A2140";
const C_HEADER_FG = "FFFFFFFF";
const C_PLAN_BG = "FFE9E2F7";
const C_REAL_BG = "FFE2F0E5";
const C_SECTION_BG = "FF1E1B2E";
const C_SECTION_FG = "FFFFFFFF";
const C_CAT_BG = "FFF4F1FA";
const C_TOTAL_BG = "FFEDE7F7";
const C_TEXT = "FF1A1A2E";
const C_NEG = "FFC0392B";

interface RowData {
  cat: FinCat;
  catLabel: string;
  subLabel: string; // "" = nível da categoria
  planned: number[];
  realized: number[];
}

function zero12(): number[] {
  return new Array<number>(MONTHS).fill(0);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sumArr(a: number[]): number {
  return a.reduce((x, y) => x + y, 0);
}

function monthOfDate(date: string): number {
  return Number(date.slice(5, 7)) - 1;
}

function monthOfYm(ym: string): number {
  return Number(ym.slice(5, 7)) - 1;
}

function catLabelOf(
  cat: FinCat,
  lang: Lang,
  customCat: CustomCat | null,
  userCategories: UserCategory[],
): string {
  if (cat.custom) {
    if (cat.id.startsWith("user_")) {
      return userCategories.find((u) => `user_${u.id}` === cat.id)?.name ?? t(lang, "fin_cat_outros");
    }
    return customCat?.name ?? t(lang, "fin_cat_personalizada");
  }
  return t(lang, `fin_cat_${cat.id}`);
}

function styleCell(
  cell: Cell,
  s: { bold?: boolean; fill?: string; color?: string; size?: number; align?: "left" | "center" | "right" },
): void {
  cell.font = {
    name: "Segoe UI",
    size: s.size ?? 10,
    bold: !!s.bold,
    color: { argb: s.color ?? C_TEXT },
  };
  if (s.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: s.fill } };
  cell.alignment = { vertical: "middle", horizontal: s.align ?? "left", wrapText: false };
}

function writeValue(cell: Cell, v: number, opts?: { bold?: boolean; redNeg?: boolean }): void {
  if (v === 0) {
    cell.value = null;
    return;
  }
  cell.value = round2(v);
  cell.numFmt = "#,##0.00";
  cell.font = {
    name: "Segoe UI",
    size: 10,
    bold: !!opts?.bold,
    color: { argb: opts?.redNeg && v < 0 ? C_NEG : C_TEXT },
  };
  cell.alignment = { vertical: "middle", horizontal: "right" };
}

interface AggregateInput {
  transactions: FinancialTransaction[];
  budgets: FinancialBudget[]; // já materializados (explícitos + recorrentes) p/ o período
  userCategories: UserCategory[];
  customCat: CustomCat | null;
  lang: Lang;
}

interface Aggregated {
  expRows: RowData[];
  incRows: RowData[];
  totalExpPlanned: number[];
  totalExpReal: number[];
  totalIncReal: number[];
  saldo: number[];
}

// Agrega transações (realizado) e orçamentos (planejado) em linhas
// categoria → subcategoria, com um array de 12 posições por mês.
function aggregate(input: AggregateInput): Aggregated {
  const { transactions, budgets, userCategories, customCat, lang } = input;

  const realized = new Map<string, number[]>();
  const planned = new Map<string, number[]>();
  const txCatIds = new Set<string>();
  const txIncomeIds = new Set<string>();
  const budgetCatIds = new Set<string>();

  const realizedKey = (type: string, catId: string, sub: string) => `${type}|${catId}|${sub}`;
  const plannedKey = (catId: string, sub: string) => `despesa|${catId}|${sub}`;

  const addArr = (map: Map<string, number[]>, key: string): number[] => {
    let arr = map.get(key);
    if (!arr) {
      arr = zero12();
      map.set(key, arr);
    }
    return arr;
  };

  for (const tx of transactions) {
    const cat = resolveCat(tx.category, tx.type, userCategories);
    const sub = (tx.subcategory ?? "").trim();
    const mi = monthOfDate(tx.date);
    if (mi < 0 || mi >= MONTHS) continue;
    addArr(realized, realizedKey(tx.type, cat.id, sub))[mi] += Number(tx.amount) || 0;
    if (tx.type === "receita") txIncomeIds.add(cat.id);
    else txCatIds.add(cat.id);
  }

  for (const b of budgets) {
    const cat = resolveCat(b.category, "despesa", userCategories);
    const sub = (b.subcategory ?? "").trim();
    const mi = monthOfYm(b.month);
    if (mi < 0 || mi >= MONTHS) continue;
    addArr(planned, plannedKey(cat.id, sub))[mi] += Number(b.monthly_limit) || 0;
    budgetCatIds.add(cat.id);
  }

  function orderedCats(type: "despesa" | "receita", dataIds: Set<string>): FinCat[] {
    const base = mergeCats(type, [], userCategories, customCat);
    const present = new Set(base.map((c) => c.id));
    const extra: FinCat[] = [];
    for (const id of dataIds) {
      if (!present.has(id)) {
        extra.push(resolveCat(id, type, userCategories));
        present.add(id);
      }
    }
    return [...base, ...extra];
  }

  const expCats = orderedCats("despesa", new Set([...txCatIds, ...budgetCatIds]));
  const incCats = orderedCats("receita", txIncomeIds);

  function orderSubs(cat: FinCat, subs: Set<string>): string[] {
    const labels = Array.from(subs);
    const catalog = cat.subcats.map((s) => s.label);
    if (catalog.length > 0) {
      const ordered = catalog.filter((l) => labels.includes(l));
      const extras = labels.filter((l) => !catalog.includes(l) && l !== "").sort();
      if (labels.includes("")) ordered.push("");
      return [...ordered, ...extras];
    }
    const ordered = labels.filter((l) => l !== "").sort();
    if (labels.includes("")) ordered.push("");
    return ordered;
  }

  function sectionRows(type: "despesa" | "receita", cats: FinCat[]): RowData[] {
    const rows: RowData[] = [];
    for (const cat of cats) {
      const subs = new Set<string>();
      for (const [k, arr] of realized) {
        if (k.startsWith(`${type}|${cat.id}|`) && arr.some((v) => v !== 0)) {
          subs.add(k.slice(`${type}|${cat.id}|`.length));
        }
      }
      if (type === "despesa") {
        for (const [k, arr] of planned) {
          if (k.startsWith(`despesa|${cat.id}|`) && arr.some((v) => v !== 0)) {
            subs.add(k.slice(`despesa|${cat.id}|`.length));
          }
        }
      }
      if (subs.size === 0) continue;

      for (const sub of orderSubs(cat, subs)) {
        const real = realized.get(realizedKey(type, cat.id, sub)) ?? zero12();
        const plan =
          type === "despesa" ? planned.get(plannedKey(cat.id, sub)) ?? zero12() : zero12();
        rows.push({
          cat,
          catLabel: catLabelOf(cat, lang, customCat, userCategories),
          subLabel: sub,
          planned: plan,
          realized: real,
        });
      }
    }
    return rows;
  }

  const expRows = sectionRows("despesa", expCats);
  const incRows = sectionRows("receita", incCats);

  const sum12 = (arrs: number[][]): number[] => {
    const s = zero12();
    for (const a of arrs) for (let i = 0; i < MONTHS; i++) s[i] += a[i];
    return s;
  };
  const totalExpPlanned = sum12(expRows.map((r) => r.planned));
  const totalExpReal = sum12(expRows.map((r) => r.realized));
  const totalIncReal = sum12(incRows.map((r) => r.realized));
  const saldo = zero12();
  for (let i = 0; i < MONTHS; i++) saldo[i] = totalIncReal[i] - totalExpReal[i];

  return { expRows, incRows, totalExpPlanned, totalExpReal, totalIncReal, saldo };
}

async function finish(wb: Workbook): Promise<ArrayBuffer> {
  const nodeBuffer = await wb.xlsx.writeBuffer();
  const u8 = new Uint8Array(nodeBuffer);
  return u8.buffer;
}

export interface FinanceXlsxInput extends AggregateInput {
  year: number;
}

export async function buildFinanceXlsx(input: FinanceXlsxInput): Promise<ArrayBuffer> {
  const { year, lang } = input;
  const agg = aggregate(input);

  const wb = new Workbook();
  wb.creator = "Maya";
  wb.created = new Date();
  const ws = wb.addWorksheet(String(year), {
    views: [{ state: "frozen", xSplit: 2, ySplit: 2 }],
  });

  const labels = MONTH_LABELS[lang] ?? MONTH_LABELS.pt;
  const totalLabel = t(lang, "fin_xlsx_total");

  // Linha 1: cabeçalhos de grupo.
  ws.mergeCells(1, C_CAT, 2, C_CAT);
  ws.mergeCells(1, C_SUB, 2, C_SUB);
  ws.mergeCells(1, C_PLAN_START, 1, C_PLAN_TOTAL);
  ws.mergeCells(1, C_REAL_START, 1, C_REAL_TOTAL);

  const h1cat = ws.getCell(C_CAT, 1);
  h1cat.value = t(lang, "fin_xlsx_categoria");
  const h1sub = ws.getCell(C_SUB, 1);
  h1sub.value = t(lang, "fin_xlsx_subcategoria");
  const h1plan = ws.getCell(C_PLAN_START, 1);
  h1plan.value = t(lang, "fin_xlsx_planejado");
  const h1real = ws.getCell(C_REAL_START, 1);
  h1real.value = t(lang, "fin_xlsx_realizado");
  styleCell(h1cat, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });
  styleCell(h1sub, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });
  styleCell(h1plan, { bold: true, fill: C_PLAN_BG, align: "center", size: 11 });
  styleCell(h1real, { bold: true, fill: C_REAL_BG, align: "center", size: 11 });

  // Linha 2: meses + total.
  for (let m = 0; m < MONTHS; m++) {
    const pc = ws.getCell(C_PLAN_START + m, 2);
    pc.value = labels[m];
    const rc = ws.getCell(C_REAL_START + m, 2);
    rc.value = labels[m];
    styleCell(pc, { bold: true, fill: C_PLAN_BG, align: "center" });
    styleCell(rc, { bold: true, fill: C_REAL_BG, align: "center" });
  }
  const tp = ws.getCell(C_PLAN_TOTAL, 2);
  tp.value = totalLabel;
  const tr = ws.getCell(C_REAL_TOTAL, 2);
  tr.value = totalLabel;
  styleCell(tp, { bold: true, fill: C_PLAN_BG, align: "center" });
  styleCell(tr, { bold: true, fill: C_REAL_BG, align: "center" });
  styleCell(ws.getCell(C_CAT, 2), { fill: C_HEADER_BG });
  styleCell(ws.getCell(C_SUB, 2), { fill: C_HEADER_BG });

  let row = 3;

  function writeSection(title: string, rows: RowData[], plannedSide: boolean): void {
    ws.mergeCells(row, C_CAT, row, C_MAX);
    const tc = ws.getCell(C_CAT, row);
    tc.value = title;
    styleCell(tc, { bold: true, fill: C_SECTION_BG, color: C_SECTION_FG, size: 11 });
    for (let c = C_CAT; c <= C_MAX; c++) {
      ws.getCell(c, row).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_SECTION_BG } };
    }
    row++;

    let i = 0;
    while (i < rows.length) {
      const catId = rows[i].cat.id;
      const group: RowData[] = [];
      while (i < rows.length && rows[i].cat.id === catId) {
        group.push(rows[i]);
        i++;
      }

      const start = row;
      for (const r of group) {
        const subCell = ws.getCell(C_SUB, row);
        subCell.value =
          r.subLabel === "" && r.cat.subcats.length === 0
            ? ""
            : r.subLabel === ""
              ? t(lang, "fin_xlsx_geral")
              : r.subLabel;
        styleCell(subCell, {});
        for (let m = 0; m < MONTHS; m++) {
          if (plannedSide) writeValue(ws.getCell(C_PLAN_START + m, row), r.planned[m]);
          writeValue(ws.getCell(C_REAL_START + m, row), r.realized[m]);
        }
        if (plannedSide) writeValue(ws.getCell(C_PLAN_TOTAL, row), sumArr(r.planned));
        writeValue(ws.getCell(C_REAL_TOTAL, row), sumArr(r.realized));
        row++;
      }

      if (group.length > 1) ws.mergeCells(start, C_CAT, row - 1, C_CAT);
      for (let r = start; r < row; r++) {
        const cell = ws.getCell(C_CAT, r);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_CAT_BG } };
        cell.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: C_TEXT } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }
      const catCell = ws.getCell(C_CAT, start);
      catCell.value = group[0].catLabel;
    }
  }

  if (agg.expRows.length > 0) writeSection(t(lang, "fin_xlsx_despesas"), agg.expRows, true);
  if (agg.incRows.length > 0) writeSection(t(lang, "fin_xlsx_receitas"), agg.incRows, false);

  function writeSummary(label: string, plan: number[] | null, real: number[], redNeg: boolean): void {
    ws.mergeCells(row, C_CAT, row, C_SUB);
    const lc = ws.getCell(C_CAT, row);
    lc.value = label;
    styleCell(lc, { bold: true, fill: C_TOTAL_BG });
    ws.getCell(C_SUB, row).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_TOTAL_BG } };
    for (let m = 0; m < MONTHS; m++) {
      if (plan) writeValue(ws.getCell(C_PLAN_START + m, row), plan[m], { bold: true, redNeg });
      writeValue(ws.getCell(C_REAL_START + m, row), real[m], { bold: true, redNeg });
    }
    if (plan) writeValue(ws.getCell(C_PLAN_TOTAL, row), sumArr(plan), { bold: true, redNeg });
    writeValue(ws.getCell(C_REAL_TOTAL, row), sumArr(real), { bold: true, redNeg });
    row++;
  }

  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_despesas")}`, agg.totalExpPlanned, agg.totalExpReal, false);
  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_receitas")}`, null, agg.totalIncReal, false);
  writeSummary(t(lang, "fin_xlsx_saldo"), null, agg.saldo, true);

  ws.getColumn(C_CAT).width = 26;
  ws.getColumn(C_SUB).width = 24;
  for (let c = C_PLAN_START; c <= C_REAL_TOTAL; c++) ws.getColumn(c).width = 12;

  return finish(wb);
}

export interface FinanceXlsxMonthInput extends AggregateInput {
  monthLabel: string; // ex.: "Março 2025" (nome da aba)
}

export async function buildFinanceXlsxMonth(input: FinanceXlsxMonthInput): Promise<ArrayBuffer> {
  const { monthLabel, lang } = input;
  const agg = aggregate(input);

  const MC_CAT = 1;
  const MC_SUB = 2;
  const MC_PLAN = 3;
  const MC_REAL = 4;

  const wb = new Workbook();
  wb.creator = "Maya";
  wb.created = new Date();
  const ws = wb.addWorksheet(monthLabel, {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const hCat = ws.getCell(MC_CAT, 1);
  hCat.value = t(lang, "fin_xlsx_categoria");
  const hSub = ws.getCell(MC_SUB, 1);
  hSub.value = t(lang, "fin_xlsx_subcategoria");
  const hPlan = ws.getCell(MC_PLAN, 1);
  hPlan.value = t(lang, "fin_xlsx_planejado");
  const hReal = ws.getCell(MC_REAL, 1);
  hReal.value = t(lang, "fin_xlsx_realizado");
  styleCell(hCat, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });
  styleCell(hSub, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });
  styleCell(hPlan, { bold: true, fill: C_PLAN_BG, align: "center", size: 11 });
  styleCell(hReal, { bold: true, fill: C_REAL_BG, align: "center", size: 11 });

  let row = 2;

  function writeSection(title: string, rows: RowData[], plannedSide: boolean): void {
    ws.mergeCells(row, MC_CAT, row, MC_REAL);
    const tc = ws.getCell(MC_CAT, row);
    tc.value = title;
    styleCell(tc, { bold: true, fill: C_SECTION_BG, color: C_SECTION_FG, size: 11 });
    for (let c = MC_CAT; c <= MC_REAL; c++) {
      ws.getCell(c, row).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_SECTION_BG } };
    }
    row++;

    let i = 0;
    while (i < rows.length) {
      const catId = rows[i].cat.id;
      const group: RowData[] = [];
      while (i < rows.length && rows[i].cat.id === catId) {
        group.push(rows[i]);
        i++;
      }

      const start = row;
      for (const r of group) {
        const subCell = ws.getCell(MC_SUB, row);
        subCell.value =
          r.subLabel === "" && r.cat.subcats.length === 0
            ? ""
            : r.subLabel === ""
              ? t(lang, "fin_xlsx_geral")
              : r.subLabel;
        styleCell(subCell, {});
        if (plannedSide) writeValue(ws.getCell(MC_PLAN, row), sumArr(r.planned));
        writeValue(ws.getCell(MC_REAL, row), sumArr(r.realized));
        row++;
      }

      if (group.length > 1) ws.mergeCells(start, MC_CAT, row - 1, MC_CAT);
      for (let r = start; r < row; r++) {
        const cell = ws.getCell(MC_CAT, r);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_CAT_BG } };
        cell.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: C_TEXT } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }
      const catCell = ws.getCell(MC_CAT, start);
      catCell.value = group[0].catLabel;
    }
  }

  if (agg.expRows.length > 0) writeSection(t(lang, "fin_xlsx_despesas"), agg.expRows, true);
  if (agg.incRows.length > 0) writeSection(t(lang, "fin_xlsx_receitas"), agg.incRows, false);

  function writeSummary(label: string, plan: number | null, real: number, redNeg: boolean): void {
    ws.mergeCells(row, MC_CAT, row, MC_SUB);
    const lc = ws.getCell(MC_CAT, row);
    lc.value = label;
    styleCell(lc, { bold: true, fill: C_TOTAL_BG });
    ws.getCell(MC_SUB, row).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_TOTAL_BG } };
    if (plan !== null) writeValue(ws.getCell(MC_PLAN, row), plan, { bold: true, redNeg });
    writeValue(ws.getCell(MC_REAL, row), real, { bold: true, redNeg });
    row++;
  }

  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_despesas")}`, sumArr(agg.totalExpPlanned), sumArr(agg.totalExpReal), false);
  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_receitas")}`, null, sumArr(agg.totalIncReal), false);
  writeSummary(t(lang, "fin_xlsx_saldo"), null, sumArr(agg.saldo), true);

  ws.getColumn(MC_CAT).width = 26;
  ws.getColumn(MC_SUB).width = 24;
  ws.getColumn(MC_PLAN).width = 14;
  ws.getColumn(MC_REAL).width = 14;

  return finish(wb);
}
