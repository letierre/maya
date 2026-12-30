"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, ChevronDown, ChevronRight, Check, Trophy, AlertOctagon, Pencil, Trash2 } from "lucide-react";
import { GoalCreateSheet } from "@/components/GoalCreateSheet";
import { GoalDetailSheet } from "@/components/GoalDetailSheet";
import { QuarterlyOKRPanel } from "@/components/QuarterlyOKRPanel";
import {
  AREA_CONFIG, LIFE_AREAS,
} from "@/lib/planejamento-constants";
import { getLocalDate, getWeekMondayDate, getWeekSundayDate } from "@/lib/utils";
import { useTranslation } from "@/lib/useTranslation";
import type { QuarterlyCycle, AreaVision } from "@/types";

const CADENCE_KEY: Record<string, string> = {
  daily: "cadence_daily", weekly: "cadence_weekly", weekdays: "cadence_weekdays", monthly: "cadence_monthly", yearly: "cadence_yearly",
};

const fabItemStyle: React.CSSProperties = {
  width: "100%", display: "flex", alignItems: "center", gap: 12,
  padding: "14px 16px", border: 0, background: "transparent",
  cursor: "pointer", fontFamily: "inherit",
  borderBottom: "1px solid rgba(167,139,250,0.06)",
};

function InfoIcon() {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: 15, height: 15, borderRadius: "50%",
      border: "1px solid rgba(167,139,250,0.4)", color: "#A78BFA",
      fontSize: 10, fontWeight: 700, lineHeight: 1, flexShrink: 0, userSelect: "none",
    }}>i</span>
  );
}

export function MetasPanel() {
  const router = useRouter();
  const { t } = useTranslation();
  const [goals, setGoals] = useState<any[]>([]);
  const [visions, setVisions] = useState<AreaVision[]>([]);
  const [cycles, setCycles] = useState<QuarterlyCycle[]>([]);
  const [statuses, setStatuses] = useState<any[]>([]);
  const [motors, setMotors] = useState<any[]>([]);
  const [weekTasks, setWeekTasks] = useState<any[]>([]);
  const [weekFocus, setWeekFocus] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showCreate, setShowCreate] = useState(false);
  const [detailGoalId, setDetailGoalId] = useState<string | null>(null);
  const [showMayaPick, setShowMayaPick] = useState(false);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [cycleCreateTrigger, setCycleCreateTrigger] = useState(0);
  const [showVisionModal, setShowVisionModal] = useState(false);
  const [visionArea, setVisionArea] = useState("");
  const [visionDraft, setVisionDraft] = useState("");
  const [savingVision, setSavingVision] = useState(false);
  const [editingVision, setEditingVision] = useState<AreaVision | null>(null);
  const [infoOpen, setInfoOpen] = useState<Set<string>>(new Set());
  const [showAllCompleted, setShowAllCompleted] = useState(false);

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  // Scroll: efeitos atualizados via ref (sem re-render) para rolagem suave
  const cascadeRef = useRef<HTMLDivElement>(null);
  const visaoRef = useRef<HTMLDivElement>(null);
  const parallaxRef = useRef<HTMLDivElement>(null);
  const fioFillRef = useRef<HTMLDivElement>(null);
  const fioDotRef = useRef<HTMLSpanElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const refresh = async () => {
    const today = getLocalDate();
    const monday = getWeekMondayDate();
    const sunday = getWeekSundayDate();
    try {
      const [g, v, c, s, m, w] = await Promise.all([
        fetch("/api/goals").then((r) => r.json()).catch(() => []),
        fetch("/api/area-visions").then((r) => r.json()).catch(() => []),
        fetch("/api/quarterly-cycles").then((r) => r.json()).catch(() => []),
        fetch(`/api/goal-daily-status?date=${today}`).then((r) => r.json()).catch(() => ({ statuses: [] })),
        fetch("/api/goal-motor").then((r) => r.json()).catch(() => ({ motors: [] })),
        fetch(`/api/weekly-plans?from=${monday}&to=${sunday}`).then((r) => r.json()).catch(() => ({ plans: [] })),
      ]);
      setGoals(Array.isArray(g) ? g : []);
      setVisions(Array.isArray(v) ? v : []);
      setCycles(Array.isArray(c) ? c : []);
      setStatuses(Array.isArray(s?.statuses) ? s.statuses : []);
      setMotors(Array.isArray(m?.motors) ? m.motors : []);

      const plans = Array.isArray(w?.plans) ? w.plans : [];
      const tasks: any[] = [];
      const focus: Record<string, string[]> = {};
      for (const p of plans) {
        for (const t of p.weekly_tasks ?? []) tasks.push(t);
        for (const f of p.weekly_focus_goals ?? []) {
          if (f.goal_id) {
            if (!focus[f.goal_id]) focus[f.goal_id] = [];
            if (p.main_focus) focus[f.goal_id].push(p.main_focus);
          }
        }
      }
      setWeekTasks(tasks);
      setWeekFocus(focus);
    } catch {}
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []);

  // Scroll effects: atualiza o DOM direto (sem re-render) para rolagem suave.
  useEffect(() => {
    const onScroll = (ev?: Event) => {
      const el = cascadeRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight;
        const total = rect.height - vh;
        const p = total <= 0 ? 1 : Math.max(0, Math.min(1, -rect.top / total));
        if (fioFillRef.current) fioFillRef.current.style.height = `${p * 100}%`;
        if (fioDotRef.current) fioDotRef.current.style.top = `${p * 100}%`;
      }
      const visao = visaoRef.current;
      if (visao && parallaxRef.current) {
        const rect = visao.getBoundingClientRect();
        const offset = Math.max(0, Math.min(40, -rect.top * 0.14));
        parallaxRef.current.style.transform = `translateY(${offset}px)`;
      }
      // Progresso da rolagem da tela inteira. O scroller é o <main> (body é
      // overflow-hidden), não o window — então medimos via ev.target/main.
      const target = ev && ev.target instanceof HTMLElement ? ev.target : null;
      const scroller = target || (document.querySelector("main") as HTMLElement | null) || document.documentElement;
      const totalDoc = scroller.scrollHeight - scroller.clientHeight;
      const prog = totalDoc > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / totalDoc)) : 0;
      if (progressBarRef.current) progressBarRef.current.style.width = `${prog * 100}%`;
    };
    onScroll();
    // capture:true — o evento de scroll não propaga por bubbling, então capturamos
    // no document para pegar o scroll do <main>.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onScroll);
    };
  }, [loading]);

  // Default-expand o "foco" (metas ligadas ao ciclo ativo), senão a 1ª meta ativa
  useEffect(() => {
    if (cycles.length === 0 || goals.length === 0) return;
    const active = cycles.find((c) => c.status === "active");
    const focusIds = new Set<string>();
    if (active) {
      for (const kr of active.key_results ?? []) if (kr.linked_goal_id) focusIds.add(kr.linked_goal_id);
    }
    if (focusIds.size === 0) {
      const first = goals.filter((g) => g.status === "ativa")[0];
      if (first) focusIds.add(first.id);
    }
    setExpanded(focusIds);
  }, [cycles, goals]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleInfo = (key: string) => {
    setInfoOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const talkToMaya = () => {
    const active = goals.filter((g) => g.status === "ativa");
    if (active.length === 1) router.push(`/insights?draft=Quero falar sobre minha meta: ${active[0].title}`);
    else if (active.length > 1) setShowMayaPick(true);
  };

  const openCreateVision = (area?: string) => {
    setEditingVision(null);
    setVisionArea(area ?? "");
    setVisionDraft("");
    setShowVisionModal(true);
  };

  const openEditVision = (v: AreaVision) => {
    setEditingVision(v);
    setVisionArea(v.area);
    setVisionDraft(v.statement);
    setShowVisionModal(true);
  };

  const closeVisionModal = () => {
    setShowVisionModal(false);
    setEditingVision(null);
    setVisionArea("");
    setVisionDraft("");
  };

  const saveVision = async () => {
    if (!visionArea || !visionDraft.trim()) return;
    setSavingVision(true);
    try {
      await fetch("/api/area-visions", {
        method: editingVision ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingVision
          ? { id: editingVision.id, area: visionArea, statement: visionDraft }
          : { area: visionArea, statement: visionDraft }),
      });
      closeVisionModal();
      refresh();
    } catch {}
    setSavingVision(false);
  };

  const deleteVision = async (id: string) => {
    if (!window.confirm(t("meta_excluir_visao_confirm"))) return;
    try {
      await fetch(`/api/area-visions?id=${id}`, { method: "DELETE" });
      refresh();
    } catch {}
  };

  const connectVision = async (goalId: string, visionId: string) => {
    try {
      await fetch(`/api/goals/${goalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linked_vision_id: visionId }),
      });
      refresh();
    } catch {}
  };

  const toggleStage = async (goalId: string, stageId: string, current: string) => {
    const next = current === "concluida" ? "pendente" : "concluida";
    setGoals((prev) => prev.map((g) => g.id === goalId ? {
      ...g,
      goal_stages: g.goal_stages?.map((s: any) => s.id === stageId ? { ...s, status: next } : s),
    } : g));
    await fetch(`/api/goals/${goalId}/stages/${stageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
  };

  const toggleAction = async (goalId: string, actionId: string, current: string) => {
    const next = current === "concluida" ? "pendente" : "concluida";
    setGoals((prev) => prev.map((g) => g.id === goalId ? {
      ...g,
      goal_stages: g.goal_stages?.map((s: any) => ({
        ...s,
        goal_actions: s.goal_actions?.map((a: any) => a.id === actionId ? { ...a, status: next } : a),
      })),
    } : g));
    await fetch(`/api/goals/actions/${actionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
  };

  const readOnly = selectedYear < currentYear;

  const visionById = new Map<string, AreaVision>();
  for (const v of visions) visionById.set(v.id, v);

  const years = new Set<number>([currentYear]);
  for (const g of goals) if (typeof g.year === "number") years.add(g.year);
  for (const c of cycles) if (typeof c.year === "number") years.add(c.year);
  const yearOptions = Array.from(years).sort((a, b) => b - a);

  const goalsInYear = goals.filter((g) => (g.year ?? currentYear) === selectedYear);
  const activeGoals = goalsInYear.filter((g) => g.status === "ativa" || g.status === "pausada");
  const completedGoals = goalsInYear.filter((g) => g.status === "concluida");
  const orphanGoals = activeGoals.filter((g) => !g.linked_vision_id);

  const statusByGoal = new Map<string, any>();
  for (const s of statuses) statusByGoal.set(s.goal_id, s);

  const motorByGoal = new Map<string, any[]>();
  for (const m of motors) {
    if (!motorByGoal.has(m.goal_id)) motorByGoal.set(m.goal_id, []);
    motorByGoal.get(m.goal_id)!.push(m);
  }

  // OKRs ligados a cada meta (dos ciclos do ano selecionado)
  const yearCycles = cycles.filter((c) => (c.year ?? currentYear) === selectedYear);
  const krByGoal = new Map<string, any[]>();
  for (const c of yearCycles) {
    for (const kr of c.key_results ?? []) {
      if (!kr.linked_goal_id) continue;
      if (!krByGoal.has(kr.linked_goal_id)) krByGoal.set(kr.linked_goal_id, []);
      krByGoal.get(kr.linked_goal_id)!.push(kr);
    }
  }

  const areasWithGoals = LIFE_AREAS.filter((a) => activeGoals.some((g) => g.area === a));

  if (loading) return <p style={{ color: "#9e96b5", fontSize: 13, textAlign: "center", padding: 20 }}>{t("carregando")}</p>;

  return (
    <div style={{ marginBottom: 20 }}>
      {/* Barra de progresso da rolagem (tela inteira) */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: 3, zIndex: 200, pointerEvents: "none" }}>
        <div ref={progressBarRef} style={{
          width: "0%", height: "100%",
          background: "linear-gradient(90deg, #7C5CFF, #A78BFA, #5EEAD4)",
          boxShadow: "0 0 12px rgba(124,92,255,0.7)",
          borderRadius: "0 9999px 9999px 0",
        }} />
      </div>

      {/* ── Visão (norte) ─────────────────────────────────────── */}
      <div ref={visaoRef} style={{
        position: "relative", overflow: "hidden",
        borderRadius: 18, marginBottom: 14,
        background: "linear-gradient(160deg, rgba(124,92,255,0.14), rgba(167,139,250,0.05))",
        border: "1px solid rgba(124,92,255,0.16)",
      }}>
        {/* Camada de parallax (desliza suavemente com o scroll) */}
        <div ref={parallaxRef} style={{
          position: "absolute", left: "-20%", top: "-60%", width: "140%", height: "220%",
          background: "radial-gradient(circle at 30% 25%, rgba(124,92,255,0.20), transparent 55%)",
          pointerEvents: "none",
        }} />
        <div style={{ position: "relative", padding: "16px 16px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 20 }}>🌳</span>
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#e0d6ff" }}>{t("meta_visao_5anos")}</p>
            <p style={{ margin: "1px 0 0", fontSize: 11, color: "#6a657a" }}>{t("meta_norte")}</p>
          </div>
          <button type="button" onClick={() => openCreateVision()}
            style={{
              padding: "6px 12px", borderRadius: 9999, border: "1px solid rgba(167,139,250,0.25)",
              background: "rgba(124,92,255,0.08)", color: "#A78BFA", fontSize: 11, fontWeight: 600,
              cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
            }}>
            {t("meta_add")}
          </button>
        </div>

        {visions.length === 0 ? (
          <button type="button" onClick={() => openCreateVision()}
            style={{
              marginTop: 4, width: "100%", padding: "10px 14px", borderRadius: 10,
              border: "1px dashed rgba(167,139,250,0.3)", background: "transparent",
              color: "#A78BFA", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
            }}>
            {t("meta_escrever_visao")}
          </button>
        ) : (
          <div style={{ display: "flex", gap: 10, overflowX: "auto", scrollSnapType: "x mandatory", marginTop: 6, paddingBottom: 4, WebkitOverflowScrolling: "touch" }}>
            {visions.map((v) => (
              <div key={v.id} role="button" tabIndex={0} onClick={() => openEditVision(v)}
                style={{
                  flex: "0 0 80%", scrollSnapAlign: "start",
                  display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", borderRadius: 12,
                  border: "1px solid rgba(167,139,250,0.12)", background: "#0f0e1a", cursor: "pointer",
                }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 14, flexShrink: 0, lineHeight: 1 }}>{AREA_CONFIG[v.area as keyof typeof AREA_CONFIG]?.emoji}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: "#A78BFA", letterSpacing: ".06em", textTransform: "uppercase" }}>
                    {t(AREA_CONFIG[v.area as keyof typeof AREA_CONFIG]?.labelKey)}
                  </span>
                  <div style={{ flex: 1 }} />
                  <button type="button" aria-label={t("meta_editar_visao")} title={t("meta_editar_visao")}
                    onClick={(e) => { e.stopPropagation(); openEditVision(v); }}
                    style={{ flexShrink: 0, background: "none", border: 0, color: "#A78BFA", cursor: "pointer", padding: 2, lineHeight: 1, fontFamily: "inherit", display: "flex" }}>
                    <Pencil size={14} />
                  </button>
                  <button type="button" aria-label={t("ag_excluir")} title={t("ag_excluir")}
                    onClick={(e) => { e.stopPropagation(); deleteVision(v.id); }}
                    style={{ flexShrink: 0, background: "none", border: 0, color: "#6a657a", cursor: "pointer", padding: 2, lineHeight: 1, fontFamily: "inherit", display: "flex" }}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <span style={{ display: "block", fontSize: 12, color: "#c9c2e0", lineHeight: 1.45 }}>{v.statement}</span>
              </div>
            ))}
          </div>
        )}
        </div>
      </div>

      {/* ── Seletor de ano ── */}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "2px 2px 10px", marginBottom: 4, WebkitOverflowScrolling: "touch" }}>
        {yearOptions.map((y) => {
          const sel = y === selectedYear;
          return (
            <button key={y} type="button" onClick={() => setSelectedYear(y)}
              style={{
                flex: "0 0 auto", padding: "8px 14px", borderRadius: 9999, fontFamily: "inherit",
                border: sel ? "1px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)",
                background: sel ? "rgba(124,92,255,0.15)" : "transparent",
                color: sel ? "#A78BFA" : "#9e96b5", fontSize: 12.5, fontWeight: 700, cursor: "pointer",
              }}>
              {y}{y < currentYear ? " 🔒" : ""}
            </button>
          );
        })}
      </div>

      {/* ── Aviso de somente leitura (anos anteriores) ── */}
      {readOnly && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "rgba(167,139,250,0.06)", color: "#A78BFA", fontSize: 11.5, fontWeight: 600 }}>
          🔒 {t("meta_ano_anterior_readonly")}
        </div>
      )}

      {/* ── Cascata conectada ────────────────────────────────── */}
      {activeGoals.length === 0 && completedGoals.length === 0 ? (
        <div style={{ textAlign: "center", padding: 32, background: "#1a1530", borderRadius: 18, border: "1px dashed rgba(167,139,250,0.15)" }}>
          <p style={{ color: "#9e96b5", fontSize: 13, margin: "0 0 12px" }}>{t("meta_nenhuma")}</p>
          {!readOnly && (
            <button type="button" onClick={() => setShowCreate(true)}
              style={{ padding: "8px 16px", borderRadius: 10, border: 0, cursor: "pointer", background: "#7C5CFF", color: "#fff", fontSize: 12, fontWeight: 600, fontFamily: "inherit" }}>
              {t("meta_criar_primeira")}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Banner: metas sem visão — conecte para completar o ciclo */}
          {!readOnly && orphanGoals.length > 0 && (
            <div style={{ marginBottom: 12, padding: "12px 14px", borderRadius: 14, border: "1px dashed rgba(255,92,92,0.3)", background: "rgba(255,92,92,0.04)" }}>
              <p style={{ margin: "0 0 8px", fontSize: 12, fontWeight: 700, color: "#FF5C5C" }}>
                {t("meta_banner_sem_visao", { count: String(orphanGoals.length) })}
              </p>
              {orphanGoals.map((goal) => {
                const areaVisions = visions.filter((v) => v.area === goal.area);
                return (
                  <div key={goal.id} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                    <span style={{ flex: 1, fontSize: 11, color: "#c9c2e0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{goal.title}</span>
                    {areaVisions.length === 0 ? (
                      <button type="button" onClick={() => openCreateVision(goal.area)}
                        style={{ flexShrink: 0, padding: "6px 10px", borderRadius: 10, border: 0, background: "#7C5CFF", color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
                        🌳 {t("meta_escrever_visao_primeiro")}
                      </button>
                    ) : (
                      <select value="" onChange={(e) => { if (e.target.value) connectVision(goal.id, e.target.value); }}
                        style={{ flexShrink: 0, maxWidth: "55%", padding: "6px 8px", borderRadius: 10, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#A78BFA", fontSize: 11, fontWeight: 600, fontFamily: "inherit", outline: "none" }}>
                        <option value="" disabled>{t("meta_conectar_visao")}</option>
                        {areaVisions.map((v) => (
                          <option key={v.id} value={v.id}>{v.statement.slice(0, 42)}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          )}

        <div ref={cascadeRef} style={{ position: "relative", paddingLeft: 18 }}>
          {/* Fio conector (desenha conforme rola) */}
          <div style={{
            position: "absolute", left: 5, top: 6, bottom: 6, width: 2.5,
            background: "var(--surface-border)", borderRadius: 9999,
          }}>
            <div ref={fioFillRef} style={{
              position: "absolute", top: 0, left: 0, right: 0,
              height: "0%",
              background: "linear-gradient(180deg, #7C5CFF, #A78BFA)",
              borderRadius: 9999,
              boxShadow: "0 0 12px rgba(124,92,255,0.55)",
            }} />
            <span ref={fioDotRef} style={{
              position: "absolute", top: "0%", left: "50%",
              width: 11, height: 11, borderRadius: "50%",
              transform: "translate(-50%, -50%)",
              background: "#A78BFA",
              boxShadow: "0 0 14px 3px rgba(167,139,250,0.7)",
            }} />
          </div>

          {areasWithGoals.map((area) => {
            const areaGoals = activeGoals.filter((g) => g.area === area);
            const conf = AREA_CONFIG[area as keyof typeof AREA_CONFIG] || { emoji: "🎯", hue: 270 };
            return (
              <div key={area} style={{ marginBottom: 12 }}>
                <p style={{ margin: "0 0 6px", fontSize: 10, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#5a5470" }}>
                  {conf.emoji} {t(AREA_CONFIG[area as keyof typeof AREA_CONFIG]?.labelKey)}
                </p>

                {areaGoals.map((goal) => {
                  const isOpen = expanded.has(goal.id);
                  const st = statusByGoal.get(goal.id);
                  const streak = st?.streak ?? 0;
                  const motorList = motorByGoal.get(goal.id) ?? [];
                  const krList = krByGoal.get(goal.id) ?? [];
                  const wkTasks = weekTasks.filter((t) => t.linked_goal_id === goal.id);
                  const wkFocus = weekFocus[goal.id] ?? [];
                  const effective = st?.effective ?? null;
                  const vision = visionById.get(goal.linked_vision_id) ?? null;

                  const krPct = krList.length
                    ? Math.round(krList.reduce((s, kr) => s + (kr.target > 0 ? Math.min(100, (kr.current / kr.target) * 100) : 0), 0) / krList.length)
                    : null;

                  return (
                    <div key={goal.id} style={{
                        borderRadius: 14, marginBottom: 8, overflow: "hidden",
                        border: isOpen ? "1px solid rgba(124,92,255,0.22)" : "1px solid rgba(167,139,250,0.12)",
                        background: isOpen ? "#171329" : "#14121f",
                      }}>
                        {/* Header */}
                        <button type="button" onClick={() => toggleExpand(goal.id)}
                          style={{
                            width: "100%", display: "flex", alignItems: "center", gap: 10,
                            padding: "13px 14px", border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit",
                          }}>
                          <span style={{ fontSize: 22, flexShrink: 0 }}>{conf.emoji}</span>
                          <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#e0d6ff", ...(isOpen ? {} : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }) }}>
                              {goal.title}
                            </p>
                            <p style={{ margin: "2px 0 0", fontSize: 10, color: "#9e96b5" }}>
                              {effective === "avançou" ? t("meta_avancou_hoje") : effective === "parcial" ? t("meta_parcial_hoje") : effective === "nao" ? t("meta_nao_avancou") : t("meta_sem_registro")}
                              {streak >= 1 ? ` · 🔥 ${streak} ${streak === 1 ? t("an_dia") : t("an_dias")}` : ""}
                            </p>
                            <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", marginTop: 4 }}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9999, background: "rgba(94,234,212,0.08)", border: "1px solid rgba(94,234,212,0.18)", fontSize: 9.5, fontWeight: 700, color: "#5EEAD4", lineHeight: 1.5 }}>
                                📅 {goal.year ?? currentYear}
                              </span>
                              {vision ? (
                                <span title={vision.statement} style={{ display: "inline-flex", alignItems: "center", gap: 3, maxWidth: "100%", padding: "2px 7px", borderRadius: 9999, background: "rgba(124,92,255,0.08)", border: "1px solid rgba(124,92,255,0.18)", fontSize: 9.5, fontWeight: 600, color: "#A78BFA", lineHeight: 1.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  🌳 {vision.statement.length > 40 ? vision.statement.slice(0, 40) + "…" : vision.statement}
                                </span>
                              ) : (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 9999, background: "rgba(255,92,92,0.06)", border: "1px dashed rgba(255,92,92,0.25)", fontSize: 9.5, fontWeight: 600, color: "#FF5C5C", lineHeight: 1.5 }}>
                                  {t("meta_sem_visao")}
                                </span>
                              )}
                            </div>
                          </div>
                          {isOpen ? <ChevronDown size={16} color="#9e96b5" /> : <ChevronRight size={16} color="#9e96b5" />}
                        </button>

                        {/* Corpo (cascata) */}
                        {isOpen && (
                          <div style={{ padding: "2px 14px 14px", borderTop: "1px solid rgba(167,139,250,0.06)" }}>
                            {/* Porquê */}
                            {goal.why_it_matters ? (
                              <div style={{ padding: "8px 0 6px", borderBottom: "1px solid rgba(167,139,250,0.05)" }}>
                                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#A78BFA" }}>{t("meta_porque")}</p>
                                <p style={{ margin: "3px 0 0", fontSize: 12, color: "#9e96b5", fontStyle: "italic", lineHeight: 1.45 }}>
                                  “{goal.why_it_matters}”
                                </p>
                              </div>
                            ) : null}

                            {/* Recompensa / Punição */}
                            {(goal.reward || goal.punishment) && (
                              <div style={{ padding: "8px 0 6px", borderBottom: "1px solid rgba(167,139,250,0.05)" }}>
                                {goal.reward && (
                                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                                    <Trophy size={13} color="#22c55e" style={{ marginTop: 2, flexShrink: 0 }} />
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <span style={{ display: "block", fontSize: 10, fontWeight: 700, color: "#22c55e", textTransform: "uppercase", letterSpacing: ".06em" }}>
                                        {t("goal_recompensa")}
                                      </span>
                                      <span style={{ display: "block", fontSize: 12, color: "#c9c2e0", lineHeight: 1.45, marginTop: 1 }}>{goal.reward}</span>
                                    </div>
                                  </div>
                                )}
                                {goal.punishment && (
                                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: goal.reward ? 8 : 0 }}>
                                    <AlertOctagon size={13} color="#FF5C5C" style={{ marginTop: 2, flexShrink: 0 }} />
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <span style={{ display: "block", fontSize: 10, fontWeight: 700, color: "#FF5C5C", textTransform: "uppercase", letterSpacing: ".06em" }}>
                                        {t("goal_punicao")}
                                      </span>
                                      <span style={{ display: "block", fontSize: 12, color: "#c9c2e0", lineHeight: 1.45, marginTop: 1 }}>{goal.punishment}</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Etapas */}
                            {goal.goal_stages?.length > 0 && (
                              <div style={{ padding: "8px 0 6px", borderBottom: "1px solid rgba(167,139,250,0.05)" }}>
                                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#A78BFA" }}>🧩 {t("goal_etapas")}</p>
                                {goal.goal_stages.map((stage: any) => {
                                  const done = stage.status === "concluida";
                                  return (
                                    <div key={stage.id} style={{ marginTop: 6 }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        <button type="button" onClick={() => !readOnly && toggleStage(goal.id, stage.id, stage.status)}
                                          style={{
                                            width: 18, height: 18, borderRadius: "50%", flexShrink: 0, padding: 0,
                                            border: done ? "none" : "2px solid rgba(167,139,250,0.3)",
                                            background: done ? "#7C5CFF" : "transparent",
                                            cursor: readOnly ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                                          }}>
                                          {done && <Check size={11} color="#fff" />}
                                        </button>
                                        <span style={{ flex: 1, fontSize: 12.5, color: done ? "#5a5470" : "#c9c2e0", textDecoration: done ? "line-through" : "none", lineHeight: 1.4 }}>
                                          {stage.title}
                                        </span>
                                      </div>
                                      {stage.goal_actions?.length > 0 && (
                                        <div style={{ marginLeft: 26, marginTop: 3 }}>
                                          {stage.goal_actions.map((a: any) => (
                                            <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
                                              <button type="button" onClick={() => !readOnly && toggleAction(goal.id, a.id, a.status)}
                                                style={{
                                                  width: 13, height: 13, borderRadius: "50%", flexShrink: 0, padding: 0,
                                                  border: a.status === "concluida" ? "none" : "1.5px solid rgba(167,139,250,0.2)",
                                                  background: a.status === "concluida" ? "#7C5CFF" : "transparent",
                                                  cursor: readOnly ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                                                }}>
                                                {a.status === "concluida" && <Check size={8} color="#fff" />}
                                              </button>
                                              <span style={{ flex: 1, fontSize: 11, color: a.status === "concluida" ? "#5a5470" : "#9e96b5", textDecoration: a.status === "concluida" ? "line-through" : "none", lineHeight: 1.4 }}>
                                                {a.title}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* OKR do trimestre */}
                            <div style={{ padding: "8px 0 6px", borderBottom: "1px solid rgba(167,139,250,0.05)" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#A78BFA" }}>
                                  📊 {t("okr_resultados_trimestre")} {krPct != null ? `· ${krPct}%` : ""}
                                </p>
                                {krList.length > 0 && (
                                  <button type="button" aria-label={t("meta_o_que_e")} onClick={() => toggleInfo(`${goal.id}:kr`)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", display: "inline-flex" }}>
                                    <InfoIcon />
                                  </button>
                                )}
                              </div>
                              {krList.length === 0 ? (
                                <p style={{ margin: "3px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_resultados")}</p>
                              ) : (
                                <>
                                  {infoOpen.has(`${goal.id}:kr`) && (
                                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_resultados")}</p>
                                  )}
                                  {krList.map((kr) => {
                                  const pct = kr.target > 0 ? Math.min(100, Math.round((kr.current / kr.target) * 100)) : 0;
                                  return (
                                    <div key={kr.id} style={{ marginTop: 4 }}>
                                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                        <span style={{ flex: 1, fontSize: 11.5, color: "#c9c2e0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{kr.title}</span>
                                        <span style={{ fontSize: 10, fontWeight: 700, color: "#A78BFA", flexShrink: 0 }}>{pct}%</span>
                                      </div>
                                      <div style={{ height: 3, borderRadius: 9999, background: "rgba(167,139,250,0.1)", overflow: "hidden", marginTop: 3 }}>
                                        <div style={{ height: "100%", width: `${pct}%`, background: "#7C5CFF", borderRadius: 9999 }} />
                                      </div>
                                    </div>
                                  );
                                  })}
                                </>
                              )}
                            </div>

                            {/* Motor (hábitos recorrentes) */}
                            <div style={{ padding: "8px 0 6px", borderBottom: "1px solid rgba(167,139,250,0.05)" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#A78BFA" }}>{t("meta_motor")}</p>
                                {motorList.length > 0 && (
                                  <button type="button" aria-label={t("meta_o_que_e")} onClick={() => toggleInfo(`${goal.id}:motor`)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", display: "inline-flex" }}>
                                    <InfoIcon />
                                  </button>
                                )}
                              </div>
                              {motorList.length === 0 ? (
                                <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_motor")}</p>
                              ) : (
                                <>
                                  {infoOpen.has(`${goal.id}:motor`) && (
                                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_motor")}</p>
                                  )}
                                  {motorList.slice(0, 4).map((m, i) => (
                                    <p key={i} style={{ margin: "3px 0 0", fontSize: 11.5, color: "#c9c2e0" }}>
                                      🔁 {m.title} <span style={{ color: "#6a657a" }}>· {CADENCE_KEY[m.repeat_type] ? t(CADENCE_KEY[m.repeat_type]) : m.repeat_type}</span>
                                    </p>
                                  ))}
                                </>
                              )}
                            </div>

                            {/* Semana atual */}
                            <div style={{ padding: "8px 0 6px" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#A78BFA" }}>{t("meta_semana")}</p>
                                {(wkTasks.length > 0 || wkFocus.length > 0) && (
                                  <button type="button" aria-label={t("meta_o_que_e")} onClick={() => toggleInfo(`${goal.id}:semana`)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", display: "inline-flex" }}>
                                    <InfoIcon />
                                  </button>
                                )}
                              </div>
                              {wkTasks.length === 0 && wkFocus.length === 0 ? (
                                <p style={{ margin: "3px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_semana")}</p>
                              ) : (
                                <>
                                  {infoOpen.has(`${goal.id}:semana`) && (
                                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.55 }}>{t("meta_hint_semana")}</p>
                                  )}
                                  {wkFocus.slice(0, 2).map((f, i) => (
                                    <p key={i} style={{ margin: "3px 0 0", fontSize: 11.5, color: "#e0d6ff", fontWeight: 600 }}>🎯 {f}</p>
                                  ))}
                                  {wkTasks.slice(0, 4).map((t) => (
                                    <p key={t.id} style={{ margin: "3px 0 0", fontSize: 11.5, color: t.status === "concluida" ? "#5EEAD4" : "#9e96b5" }}>
                                      {t.status === "concluida" ? "✓" : "○"} {t.title}
                                    </p>
                                  ))}
                                </>
                              )}
                            </div>

                            {/* Ações */}
                            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                              {!readOnly && (
                                <button type="button" onClick={() => setDetailGoalId(goal.id)}
                                  style={{
                                    flex: 1, padding: "8px 0", borderRadius: 10, border: "1px solid rgba(167,139,250,0.2)",
                                    background: "rgba(124,92,255,0.06)", color: "#A78BFA", fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                                  }}>
                                  {t("meta_editar_meta")}
                                </button>
                              )}
                              <button type="button" onClick={() => router.push("/agenda")}
                                style={{
                                  flex: 1, padding: "8px 0", borderRadius: 10, border: "1px solid rgba(167,139,250,0.2)",
                                  background: "transparent", color: "#9e96b5", fontSize: 11.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                                }}>
                                {t("meta_ver_agenda")}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        </>
      )}

      {/* ── Resultados do trimestre (ciclo do ano selecionado) ── */}
      <QuarterlyOKRPanel autoOpenCreate={cycleCreateTrigger} initialCycles={cycles} initialGoals={activeGoals} year={selectedYear} readOnly={readOnly} />

      {/* Concluídas */}
      {completedGoals.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <p style={{ margin: "0 0 8px", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".1em", color: "#5a5470" }}>
            {t("meta_concluidas")} ({completedGoals.length})
          </p>
          {(showAllCompleted ? completedGoals : completedGoals.slice(0, 3)).map((goal) => (
            <div key={goal.id} style={{
              display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 12,
              background: "rgba(34,197,94,0.05)", border: "1px solid rgba(34,197,94,0.1)", opacity: 0.6, marginBottom: 6,
            }}>
              <span style={{ flex: 1, fontSize: 12, color: "#9e96b5", textDecoration: "line-through" }}>{goal.title}</span>
              {!readOnly && (
                <button type="button" onClick={async () => {
                  if (!window.confirm(t("meta_arquivar_confirm"))) return;
                  await fetch(`/api/goals/${goal.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "arquivada" }) });
                  refresh();
                }} style={{ background: "none", border: 0, color: "#5a5470", cursor: "pointer", fontSize: 10, fontWeight: 600, fontFamily: "inherit" }}>
                  {t("meta_arquivar")}
                </button>
              )}
            </div>
          ))}
          {completedGoals.length > 3 && (
            <button type="button" onClick={() => setShowAllCompleted((v) => !v)}
              style={{ width: "100%", padding: "8px 0", borderRadius: 10, border: "1px solid rgba(167,139,250,0.12)", background: "transparent", cursor: "pointer", color: "#9e96b5", fontSize: 11, fontWeight: 600, fontFamily: "inherit" }}>
              {showAllCompleted ? t("meta_ver_menos") : t("meta_ver_todas", { count: String(completedGoals.length) })}
            </button>
          )}
        </div>
      )}

      {/* Maya */}
      {goals.filter((g) => g.status === "ativa").length > 0 && (
        <button type="button" onClick={talkToMaya}
          style={{ width: "100%", marginTop: 12, padding: "12px 0", borderRadius: 14, border: "1px solid rgba(167,139,250,0.15)", background: "rgba(124,92,255,0.06)", cursor: "pointer", color: "#A78BFA", fontSize: 12, fontWeight: 600, fontFamily: "inherit" }}>
          {t("meta_conversar_maya")}
        </button>
      )}

      {/* Maya goal picker */}
      {showMayaPick && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ width: "100%", maxWidth: 380, maxHeight: "70dvh", overflowY: "auto", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>{t("meta_qual_meta")}</h3>
            {goals.filter((g) => g.status === "ativa").map((g) => (
              <button key={g.id} type="button" onClick={() => { setShowMayaPick(false); router.push(`/insights?draft=Quero falar sobre minha meta: ${g.title}`); }}
                style={{ width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(167,139,250,0.15)", background: "#0B0B10", cursor: "pointer", color: "#e0d6ff", fontSize: 13, fontWeight: 600, fontFamily: "inherit", marginBottom: 8 }}>
                {g.title}
              </button>
            ))}
            <button type="button" onClick={() => setShowMayaPick(false)}
              style={{ width: "100%", marginTop: 8, padding: 12, borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t("cancelar")}</button>
          </div>
        </div>
      )}

      {/* Adicionar visão modal */}
      {showVisionModal && (
        <div onTouchMove={(e) => e.stopPropagation()} style={{
          position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }}>
          <div style={{ width: "100%", maxWidth: 420, maxHeight: "85dvh", overflowY: "auto", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>{editingVision ? t("meta_editar_visao") : t("meta_nova_visao")}</h3>
            <p style={{ margin: "0 0 16px", fontSize: 12, color: "#6a657a" }}>{t("meta_onde_5anos")}</p>

            <label style={{ display: "block", fontSize: 10, fontWeight: 700, color: "#6a657a", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 6 }}>
              {t("plan_area_vida")}
            </label>
            <select value={visionArea} onChange={(e) => setVisionArea(e.target.value)}
              style={{ width: "100%", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#e0d6ff", fontSize: 13, fontFamily: "inherit", outline: "none", boxSizing: "border-box", marginBottom: 14 }}>
              <option value="" disabled>{t("meta_escolha_area")}</option>
              {LIFE_AREAS.map((a) => (
                <option key={a} value={a}>{AREA_CONFIG[a as keyof typeof AREA_CONFIG]?.emoji} {t(AREA_CONFIG[a as keyof typeof AREA_CONFIG]?.labelKey)}</option>
              ))}
            </select>

            <textarea value={visionDraft} onChange={(e) => setVisionDraft(e.target.value)} rows={6} autoFocus
              placeholder={t("meta_descreva_visao")}
              style={{ width: "100%", padding: "14px", borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#e0d6ff", fontSize: 13, fontFamily: "inherit", outline: "none", resize: "vertical", boxSizing: "border-box", lineHeight: 1.6 }} />

            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button type="button" onClick={closeVisionModal}
                style={{ flex: 1, padding: "14px 0", borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                {t("cancelar")}
              </button>
              <button type="button" onClick={saveVision} disabled={savingVision || !visionArea || !visionDraft.trim()}
                style={{ flex: 2, padding: "14px 0", borderRadius: 14, border: 0, background: (!visionArea || !visionDraft.trim()) ? "#1e1840" : "#7C5CFF", color: (!visionArea || !visionDraft.trim()) ? "#9e96b5" : "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: savingVision ? 0.7 : 1 }}>
                {t("meta_salvar_visao")}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreate && <GoalCreateSheet onClose={() => setShowCreate(false)} onCreated={refresh} visions={visions} />}
      {detailGoalId && <GoalDetailSheet goalId={detailGoalId} onClose={() => setDetailGoalId(null)} onUpdated={refresh} visions={visions} readOnly={readOnly} />}

      {/* FAB — menu de criação */}
      {!readOnly && fabMenuOpen && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(2px)",
          display: "flex", flexDirection: "column", justifyContent: "flex-end",
        }} onClick={() => setFabMenuOpen(false)}>
          <div style={{ padding: "0 16px 152px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ background: "#151520", borderRadius: 22, border: "1px solid rgba(167,139,250,0.15)", overflow: "hidden" }}>
              <button type="button" onClick={() => { setFabMenuOpen(false); setShowCreate(true); }} style={fabItemStyle}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>🎯</span>
                <span style={{ flex: 1, textAlign: "left" }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: "#e0d6ff" }}>{t("meta_anual")}</span>
                  <span style={{ display: "block", fontSize: 11, color: "#6a657a" }}>{t("meta_anual_desc")}</span>
                </span>
              </button>
              <button type="button" onClick={() => { setFabMenuOpen(false); openCreateVision(); }} style={fabItemStyle}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>🌳</span>
                <span style={{ flex: 1, textAlign: "left" }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: "#e0d6ff" }}>{t("meta_visao_5anos")}</span>
                  <span style={{ display: "block", fontSize: 11, color: "#6a657a" }}>{t("meta_visao_desc")}</span>
                </span>
              </button>
              <button type="button" onClick={() => { setFabMenuOpen(false); setCycleCreateTrigger((n) => n + 1); }} style={fabItemStyle}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>📊</span>
                <span style={{ flex: 1, textAlign: "left" }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: "#e0d6ff" }}>{t("okr_resultados_trimestre")}</span>
                  <span style={{ display: "block", fontSize: 11, color: "#6a657a" }}>{t("meta_ciclo_desc")}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!readOnly && (
        <button type="button" onClick={() => setFabMenuOpen((v) => !v)}
          style={{
            position: "fixed", bottom: 84, right: 20, zIndex: 60,
            width: 56, height: 56, borderRadius: "50%",
            background: fabMenuOpen ? "#1a1a26" : "#7C5CFF",
            border: fabMenuOpen ? "1px solid rgba(167,139,250,0.3)" : 0, cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 4px 20px rgba(124,92,255,0.4)",
            transition: "transform .15s ease, background .15s ease",
            transform: fabMenuOpen ? "rotate(45deg)" : "rotate(0deg)",
          }}>
          <Plus size={24} color={fabMenuOpen ? "#A78BFA" : "#fff"} />
        </button>
      )}
    </div>
  );
}
