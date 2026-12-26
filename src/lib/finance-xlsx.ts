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

// Matriz no estilo da planilha "Finanzas Familia" do usuário:
// - A1:A2 = "Categoria", B1:B2 = "Subcategoria"
// - Cada mês ocupa 2 colunas: linha 1 = título do mês (mesclado), linha 2 = Planejado | Realizado
// - Linhas 3+: categoria → subcategoria, com os valores (Planejado × Realizado) por mês.
// - Cada categoria ganha um rodapé (% da receita + total) e um separador por borda.
// Serve tanto para um mês (1 par de colunas) quanto para um ano (12 pares).

const MONTHS = 12;

const MONTH_LABELS: Record<Lang, string[]> = {
  pt: ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"],
  es: ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"],
  en: ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"],
};

const COL_CAT = 1;
const COL_SUB = 2;

// Cores (ARGB).
const C_HEADER_BG = "FF2A2140";
const C_HEADER_FG = "FFFFFFFF";
const C_MONTH_BG = "FFE3DBF3";
const C_PLAN_BG = "FFE9E2F7";
const C_REAL_BG = "FFE2F0E5";
const C_SECTION_BG = "FF1E1B2E";
const C_SECTION_FG = "FFFFFFFF";
const C_CAT_BG = "FFF4F1FA";
const C_TOTAL_BG = "FFEDE7F7";
const C_TEXT = "FF1A1A2E";
const C_NEG = "FFC0392B";
const C_BORDER = "FFA78BFA";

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

// Percentual (fração 0..1 exibida como "12,5%").
function writePct(cell: Cell, v: number): void {
  if (v === 0) {
    cell.value = null;
    return;
  }
  cell.value = v;
  cell.numFmt = "0.0%";
  cell.font = { name: "Segoe UI", size: 10, bold: false, color: { argb: C_TEXT } };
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

export interface FinanceXlsxMonthSpec {
  index: number; // 0..11 (mês do ano)
  label: string; // ex.: "JAN" ou "dezembro de 2026"
}

export interface FinanceXlsxInput extends AggregateInput {
  sheetName: string;
  months: FinanceXlsxMonthSpec[];
}

export function yearMonthSpecs(lang: Lang): FinanceXlsxMonthSpec[] {
  const labels = MONTH_LABELS[lang] ?? MONTH_LABELS.pt;
  return labels.map((label, index) => ({ index, label }));
}

export async function buildFinanceXlsx(input: FinanceXlsxInput): Promise<ArrayBuffer> {
  const { sheetName, months, lang } = input;
  const agg = aggregate(input);

  const n = months.length;
  const planCol = (i: number) => COL_SUB + 1 + 2 * i; // 3, 5, 7…
  const realCol = (i: number) => COL_SUB + 2 + 2 * i; // 4, 6, 8…
  const lastCol = realCol(n - 1);

  const wb = new Workbook();
  wb.creator = "Maya";
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 2 }],
  });

  // Linha 1: cabeçalhos fixos + título de cada mês (mesclado em 2 colunas).
  ws.mergeCells(1, COL_CAT, 2, COL_CAT); // A1:A2
  ws.mergeCells(1, COL_SUB, 2, COL_SUB); // B1:B2
  const hCat = ws.getCell(1, COL_CAT);
  hCat.value = t(lang, "fin_xlsx_categoria");
  const hSub = ws.getCell(1, COL_SUB);
  hSub.value = t(lang, "fin_xlsx_subcategoria");
  styleCell(hCat, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });
  styleCell(hSub, { bold: true, fill: C_HEADER_BG, color: C_HEADER_FG, size: 11 });

  for (let i = 0; i < n; i++) {
    ws.mergeCells(1, planCol(i), 1, realCol(i)); // ex.: C1:D1
    const c = ws.getCell(1, planCol(i));
    c.value = months[i].label;
    styleCell(c, { bold: true, fill: C_MONTH_BG, align: "center", size: 11 });
  }

  // Linha 2: Planejado | Realizado para cada mês.
  for (let i = 0; i < n; i++) {
    const pc = ws.getCell(2, planCol(i));
    pc.value = t(lang, "fin_xlsx_planejado");
    const rc = ws.getCell(2, realCol(i));
    rc.value = t(lang, "fin_xlsx_realizado");
    styleCell(pc, { bold: true, fill: C_PLAN_BG, align: "center" });
    styleCell(rc, { bold: true, fill: C_REAL_BG, align: "center" });
  }

  let row = 3;

  function writeSection(title: string, rows: RowData[], plannedSide: boolean): void {
    ws.mergeCells(row, COL_CAT, row, lastCol);
    const tc = ws.getCell(row, COL_CAT);
    tc.value = title;
    styleCell(tc, { bold: true, fill: C_SECTION_BG, color: C_SECTION_FG, size: 11 });
    for (let c = COL_CAT; c <= lastCol; c++) {
      ws.getCell(row, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_SECTION_BG } };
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
        const subCell = ws.getCell(row, COL_SUB);
        subCell.value =
          r.subLabel === "" && r.cat.subcats.length === 0
            ? ""
            : r.subLabel === ""
              ? t(lang, "fin_xlsx_geral")
              : r.subLabel;
        styleCell(subCell, {});
        for (let m = 0; m < n; m++) {
          const idx = months[m].index;
          if (plannedSide) writeValue(ws.getCell(row, planCol(m)), r.planned[idx]);
          writeValue(ws.getCell(row, realCol(m)), r.realized[idx]);
        }
        row++;
      }

      if (group.length > 1) ws.mergeCells(start, COL_CAT, row - 1, COL_CAT);
      for (let r = start; r < row; r++) {
        const cell = ws.getCell(r, COL_CAT);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_CAT_BG } };
        cell.font = { name: "Segoe UI", size: 10, bold: true, color: { argb: C_TEXT } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }
      const catCell = ws.getCell(start, COL_CAT);
      catCell.value = group[0].catLabel;

      // Soma do realizado da categoria por mês.
      const catReal = zero12();
      for (const r of group) {
        for (let k = 0; k < MONTHS; k++) catReal[k] += r.realized[k];
      }

      // Rodapé da categoria: % da receita (só despesas) + total em dinheiro.
      if (plannedSide) {
        ws.mergeCells(row, COL_CAT, row, COL_SUB);
        const pctCell = ws.getCell(row, COL_CAT);
        pctCell.value = t(lang, "fin_xlsx_pct_receita");
        styleCell(pctCell, { fill: C_CAT_BG });
        ws.getCell(row, COL_SUB).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_CAT_BG } };
        for (let m = 0; m < n; m++) {
          const idx = months[m].index;
          const inc = agg.totalIncReal[idx];
          writePct(ws.getCell(row, realCol(m)), inc > 0 ? catReal[idx] / inc : 0);
        }
        row++;
      }

      ws.mergeCells(row, COL_CAT, row, COL_SUB);
      const totalCell = ws.getCell(row, COL_CAT);
      totalCell.value = t(lang, "fin_xlsx_total");
      styleCell(totalCell, { bold: true, fill: C_CAT_BG });
      ws.getCell(row, COL_SUB).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_CAT_BG } };
      for (let m = 0; m < n; m++) {
        writeValue(ws.getCell(row, realCol(m)), catReal[months[m].index], { bold: true });
      }

      // Separador visual entre grupos (borda inferior).
      for (let c = COL_CAT; c <= lastCol; c++) {
        ws.getCell(row, c).border = { bottom: { style: "thin", color: { argb: C_BORDER } } };
      }
      row++;
    }
  }

  if (agg.expRows.length > 0) writeSection(t(lang, "fin_xlsx_despesas"), agg.expRows, true);
  if (agg.incRows.length > 0) writeSection(t(lang, "fin_xlsx_receitas"), agg.incRows, false);

  function writeSummary(label: string, plan: number[] | null, real: number[], redNeg: boolean): void {
    ws.mergeCells(row, COL_CAT, row, COL_SUB);
    const lc = ws.getCell(row, COL_CAT);
    lc.value = label;
    styleCell(lc, { bold: true, fill: C_TOTAL_BG });
    ws.getCell(row, COL_SUB).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_TOTAL_BG } };
    for (let m = 0; m < n; m++) {
      const idx = months[m].index;
      if (plan) writeValue(ws.getCell(row, planCol(m)), plan[idx], { bold: true, redNeg });
      writeValue(ws.getCell(row, realCol(m)), real[idx], { bold: true, redNeg });
    }
    row++;
  }

  function writePctSummary(label: string, real: number[]): void {
    ws.mergeCells(row, COL_CAT, row, COL_SUB);
    const lc = ws.getCell(row, COL_CAT);
    lc.value = label;
    styleCell(lc, { bold: true, fill: C_TOTAL_BG });
    ws.getCell(row, COL_SUB).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C_TOTAL_BG } };
    for (let m = 0; m < n; m++) {
      const idx = months[m].index;
      const inc = agg.totalIncReal[idx];
      writePct(ws.getCell(row, realCol(m)), inc > 0 ? real[idx] / inc : 0);
    }
    row++;
  }

  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_despesas")}`, agg.totalExpPlanned, agg.totalExpReal, false);
  writePctSummary(t(lang, "fin_xlsx_pct_receita"), agg.totalExpReal);
  writeSummary(`${t(lang, "fin_xlsx_total")} ${t(lang, "fin_xlsx_receitas")}`, null, agg.totalIncReal, false);
  writeSummary(t(lang, "fin_xlsx_saldo"), null, agg.saldo, true);

  ws.getColumn(COL_CAT).width = 26;
  ws.getColumn(COL_SUB).width = 24;
  for (let m = 0; m < n; m++) {
    ws.getColumn(planCol(m)).width = 12;
    ws.getColumn(realCol(m)).width = 12;
  }

  return finish(wb);
}
