"use client";
import { getLocale } from "@/lib/language";
import { useTranslation } from "@/lib/useTranslation";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Plus, Star, ChevronDown, Clock, X, Check } from "lucide-react";
import { toast } from "sonner";
import { celebrate } from "@/lib/celebrate";
import { emitPlanningModeChanged } from "@/lib/care-events";
import { filterActiveAgenda } from "@/lib/agenda-repeat";
import { compressImage } from "@/lib/photo-storage";
import type { TaskArea, AreaSuggestion } from "@/types";
import {
  AREA_CONFIG, ALL_AREAS, LIFE_AREAS,
  dayShortName, dayFullName,
  weekRangeFromDate as weekRange,
} from "@/lib/planejamento-constants";
import { LifeWheel } from "@/components/planejamento/LifeWheel";
import { WeekMetricsGrid } from "@/components/planejamento/WeekMetricsGrid";
import { FocusStones } from "@/components/planejamento/FocusStones";
import { PlanningModeToggle } from "@/components/planejamento/PlanningModeToggle";
import { PlanningCompanion } from "@/components/planejamento/PlanningCompanion";
import { QuickOKRWidget } from "@/components/planejamento/QuickOKRWidget";
import type { PlanningCompanionResponse, QuarterlyCycle } from "@/types";

// ── Mini Radar ──────────────────────────────────────────────────


// ── Panel ───────────────────────────────────────────────────────

export function PlanejamentoPanel({ selectedDate }: { selectedDate?: string }) {
  const { t } = useTranslation();
  const [plan, setPlan] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [agendaItems, setAgendaItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // Start at 0 (Monday) to avoid hydration crash, client useEffect corrects it
  const [selectedDay, setSelectedDay] = useState(0);
  const [dayReady, setDayReady] = useState(false);
  useEffect(() => {
    const d = new Date().getDay();
    setSelectedDay(d === 0 ? 6 : d - 1);
    setDayReady(true);
  }, []);
  const [showAddTask, setShowAddTask] = useState(false);
  const [showReview, setShowReview] = useState(false);
  // Client-only current time
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const i = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(i); }, []);
  const clientTodayDow = now ? (now.getDay() === 0 ? 6 : now.getDay() - 1) : -1;

  // Compute the Monday of the week containing selectedDate (or today)
  const currentWeekStart = useMemo(() => {
    const d = selectedDate ? new Date(selectedDate + "T12:00:00") : new Date();
    const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
  }, [selectedDate]);

  // Sunday of the same week (to fetch agenda items from Mon–Sun)
  const currentWeekEnd = useMemo(() => {
    const d = new Date(currentWeekStart + "T12:00:00");
    d.setDate(d.getDate() + 6);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, [currentWeekStart]);

  // Rótulo relativo da semana em planejamento (esta / próxima / passada)
  const planningWeekRelative = useMemo(() => {
    const today = new Date();
    const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const todayMonday = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
    const diff = Math.round((new Date(currentWeekStart + "T12:00:00").getTime() - new Date(todayMonday + "T12:00:00").getTime()) / 604800000);
    if (diff === 0) return t("ag_esta_semana");
    if (diff === 1) return t("ag_proxima_semana");
    if (diff === -1) return t("ag_semana_passada");
    return "";
  }, [currentWeekStart, t]);

  // Add task form
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskArea, setNewTaskArea] = useState("saude");
  const [newTaskDay, setNewTaskDay] = useState(selectedDay);
  const [newTaskTime, setNewTaskTime] = useState("");
  const [newTaskType, setNewTaskType] = useState<"manutencao" | "crescimento">("manutencao");
  const [newIsStone, setNewIsStone] = useState(false);
  const [newStoneRank, setNewStoneRank] = useState(1);
  const [newTaskDesc, setNewTaskDesc] = useState("");

  // Review form
  const [reviewWin, setReviewWin] = useState("");
  const [reviewBlock, setReviewBlock] = useState("");
  const [reviewLearn, setReviewLearn] = useState("");
  const [reviewScore, setReviewScore] = useState(3);
  const [editingPlanTask, setEditingPlanTask] = useState<any>(null);
  const [planEditTitle, setPlanEditTitle] = useState("");
  const [planEditDay, setPlanEditDay] = useState(0);
  const [planEditArea, setPlanEditArea] = useState("saude");
  const [planEditType, setPlanEditType] = useState<"manutencao" | "crescimento">("manutencao");
  const [planEditStone, setPlanEditStone] = useState(false);
  const [planEditStoneRank, setPlanEditStoneRank] = useState(1);
  const [planEditTime, setPlanEditTime] = useState("");
  const [planEditDesc, setPlanEditDesc] = useState("");
  const [planShowMore, setPlanShowMore] = useState(false);
  const [showStoneEditor, setShowStoneEditor] = useState(false);
  const [stone1, setStone1] = useState("");
  const [stone2, setStone2] = useState("");
  const [stone3, setStone3] = useState("");
  const [editingStoneIndex, setEditingStoneIndex] = useState(0); // 0=I, 1=II, 2=III

  // Métricas da Maya (indicadores fortes/fracos + equilíbrio)
  const [planMetrics, setPlanMetrics] = useState<{ strongest: string; weakest: string; balance: number | null; variation: number | null }>({ strongest: "—", weakest: "—", balance: null, variation: null });

  // Opinião da Maya sobre o plano (modo visualizar)
  const [planOpinion, setPlanOpinion] = useState<{ feedback: string; patterns: string[] } | null>(null);
  const [opinionLoading, setOpinionLoading] = useState(false);
  const [showOpinion, setShowOpinion] = useState(false);

  // ── Modo Planejamento ──
  const [planningMode, setPlanningMode] = useState<"view" | "plan">("view");
  const [companionLoading, setCompanionLoading] = useState(true);
  const [companionData, setCompanionData] = useState<PlanningCompanionResponse | null>(null);
  // Chave da última análise (semana + estado do plano) — permite reaproveitar a
  // análise em vez de refazer quando o usuário só alterna entre Visualizar e Planejar.
  const companionCacheKeyRef = useRef<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [activeGoals, setActiveGoals] = useState<any[]>([]);
  const [activeCycle, setActiveCycle] = useState<QuarterlyCycle | null>(null);
  const [okrLoading, setOkrLoading] = useState(true);
  const [areaPhotos, setAreaPhotos] = useState<Record<string, string>>({});

  const fetchPlan = async () => {
    try {
      const res = await fetch(`/api/weekly-plans?week=${currentWeekStart}`);
      if (res.ok) {
        const data = await res.json();
        setPlan(data);
        setTasks(data.current?.weekly_tasks || []);
      }
    } catch {}
    setLoading(false);
  };

  // Busca as métricas da Maya (indicadores fortes/fracos + equilíbrio)
  const fetchMetrics = useCallback(() => {
    fetch(`/api/maya/plan-insight?week=${currentWeekStart}`)
      .then(r => r.json())
      .then(d => {
        if (d.metrics) setPlanMetrics(d.metrics);
      })
      .catch(() => {});
  }, [currentWeekStart]);

  useEffect(() => {
    setLoading(true);
    fetchPlan();
    // Fetch agenda items (compromissos/tarefas criados direto na agenda) for the week
    fetch(`/api/agenda?from=${currentWeekStart}&to=${currentWeekEnd}`)
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) setAgendaItems(filterActiveAgenda(d)); })
      .catch(() => {});
    // Fetch user profile for planning mode
    fetch("/api/preferences")
      .then(r => r.json())
      .then(d => {
        if (d?.name) setFirstName(d.name.split(" ")[0]);
        if (d?.context?.area_photos && typeof d.context.area_photos === "object") {
          setAreaPhotos(d.context.area_photos as Record<string, string>);
        }
      })
      .catch(() => {});
    // Fetch active goals for planning mode
    fetch("/api/goals")
      .then(r => r.json())
      .then(d => {
        if (Array.isArray(d)) setActiveGoals(d);
      })
      .catch(() => {});
    // Fetch active quarterly cycle for OKR widget
    setOkrLoading(true);
    fetch("/api/quarterly-cycles")
      .then(r => r.json())
      .then(d => {
        if (Array.isArray(d)) {
          const active = d.find((c: QuarterlyCycle) => c.status === "active") || null;
          setActiveCycle(active);
        }
      })
      .catch(() => {})
      .finally(() => setOkrLoading(false));
  }, [selectedDate]);

  // Recalcula métricas sempre que o plano muda (novas tarefas, conclusões, etc.)
  useEffect(() => {
    fetchMetrics();
  }, [fetchMetrics, tasks, agendaItems]);

  // Lock body scroll when editor is open
  useEffect(() => {
    if (editingPlanTask || showStoneEditor || showAddTask) {
      document.body.style.overflow = "hidden";
      document.body.style.position = "fixed";
      document.body.style.width = "100%";
    } else {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.width = "";
    }
    return () => {
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.width = "";
    };
  }, [editingPlanTask]);

  const toggleTask = async (taskId: string, current: string, coords?: { x: number; y: number }) => {
    const next = current === "concluida" ? "pendente" : "concluida";
    if (next === "concluida") celebrate(coords?.x, coords?.y);
    setTasks((prev: any[]) => prev.map(t => t.id === taskId ? { ...t, status: next } : t));
    await fetch(`/api/weekly-plans/tasks/${taskId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
  };

  const setPlanStone = async (rank: number, text: string | null) => {
    const value = text || "";
    const stoneField = rank === 1 ? "main_focus" : rank === 2 ? "main_focus_2" : "main_focus_3";
    await fetch("/api/weekly-plans", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [stoneField]: value, week_start: currentWeekStart }),
    });
  };

  const addTask = async () => {
    const title = newTaskTitle.trim();
    if (!title) return;

    // Create task (marca stone_rank quando definida como pedra)
    const res = await fetch("/api/weekly-plans/tasks", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title, area: newTaskArea, day_of_week: newTaskDay === -1 ? null : newTaskDay,
        task_type: newTaskType, scheduled_time: newTaskTime || null,
        week_start: currentWeekStart,
        stone_rank: newIsStone ? newStoneRank : null,
        description: newTaskDesc.trim() || null,
      }),
    });
    if (res.ok) {
      const task = await res.json();
      setTasks((prev: any[]) => [...prev, task]);
    } else {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      console.error("addTask error:", err);
      toast.error(t("plan_erro_criar_tarefa"));
    }

    // Define a pedra da semana (cria o plano se ainda não existir)
    if (newIsStone) await setPlanStone(newStoneRank, title);

    setShowAddTask(false); setNewTaskTitle(""); setNewTaskDesc(""); setNewTaskTime(""); setNewIsStone(false); setNewStoneRank(1);
    fetchPlan();
  };

  const saveReview = async () => {
    if (!reviewWin.trim()) return;
    const res = await fetch("/api/weekly-plans/review", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ biggest_win: reviewWin, blocked_lesson: reviewBlock, main_learning: reviewLearn, week_score: reviewScore, week_start: currentWeekStart }),
    });
    if (res.ok) {
      toast.success(t("plan_revisao_salva"));
      setShowReview(false);
      await fetchPlan();
    } else {
      const err = await res.json().catch(() => ({}));
      toast.error(err?.error || t("plan_erro_salvar_revisao"));
    }
  };

  const currentPlan = plan?.current ?? null;
  const review = currentPlan?.weekly_reviews?.[0] ?? null;
  const focuses = [currentPlan?.main_focus, currentPlan?.main_focus_2, currentPlan?.main_focus_3].filter(Boolean);
  const doneTasks = tasks.filter((t: any) => t.status === "concluida").length;

  const taskCountsByArea = useMemo(() => {
    const acc: Record<string, number> = {};
    ALL_AREAS.forEach(a => acc[a] = tasks.filter((t: any) => t.area === a && t.status === "concluida").length);
    // Mescla itens da agenda (compromissos/tarefas criados direto na agenda) na Roda da Vida
    agendaItems.forEach((it: any) => {
      if (it.area && it.area !== "outros" && it.status === "concluida") acc[it.area] = (acc[it.area] ?? 0) + 1;
    });
    return acc;
  }, [tasks, agendaItems]);
  const taskTotalByArea = useMemo(() => {
    const acc: Record<string, number> = {};
    ALL_AREAS.forEach(a => acc[a] = tasks.filter((t: any) => t.area === a).length);
    agendaItems.forEach((it: any) => {
      if (it.area && it.area !== "outros") acc[it.area] = (acc[it.area] ?? 0) + 1;
    });
    return acc;
  }, [tasks, agendaItems]);

  // Energia total da semana (itens planejados somando as 8 áreas da vida) — é a
  // base de 100% da distribuição, em vez de dividir pelo total de tarefas do
  // plano (que virava "familia 1000%" quando a agenda tinha mais itens).
  const totalEnergy = LIFE_AREAS.reduce((s, a) => s + (taskTotalByArea[a] || 0), 0);

  const selectedDayTasks = tasks.filter((t: any) => t.day_of_week === selectedDay)
    .sort((a: any, b: any) => (a.position || 0) - (b.position || 0));
  const openTasks = tasks.filter((t: any) => t.day_of_week == null);

  // Data (YYYY-MM-DD) do dia da semana selecionado dentro da semana atual.
  const dayDateOf = (dow: number): string => {
    const mon = new Date(currentWeekStart + "T12:00:00");
    mon.setDate(mon.getDate() + dow);
    return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
  };
  // Tarefas criadas direto na agenda (hub dia) caem em agenda_items com data —
  // aparecem aqui também para não "sumirem" quando o usuário olha a semana.
  const agendaTasksForDay = (dow: number) =>
    agendaItems.filter((it: any) => it.item_type === "tarefa" && it.date === dayDateOf(dow));
  const selectedDayAgendaTasks = agendaTasksForDay(selectedDay);
  const selectedDayItems = [
    ...selectedDayTasks.map((t: any) => ({ ...t, _kind: "plan" })),
    ...selectedDayAgendaTasks.map((a: any) => ({ ...a, _kind: "agenda" })),
  ];
  const doneSelectedDayItems = selectedDayItems.filter((it: any) => it.status === "concluida").length;

  const assignToToday = async (task: any) => {
    const today = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;
    const res = await fetch(`/api/weekly-plans/tasks/${task.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day_of_week: today }),
    });
    if (res.ok) {
      const updated = await res.json();
      setTasks((prev: any[]) => prev.map(t => t.id === task.id ? updated : t));
    }
  };

  // Conclui/reabre uma tarefa da agenda (criada no hub dia) direto daqui.
  const toggleAgendaTask = async (item: any, coords?: { x: number; y: number }) => {
    const next = item.status === "concluida" ? "pendente" : "concluida";
    if (next === "concluida") celebrate(coords?.x, coords?.y);
    setAgendaItems((prev: any[]) => prev.map(a => a.id === item.id ? { ...a, status: next } : a));
    await fetch("/api/agenda", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, status: next }),
    });
  };

  // ── Planning Companion callbacks ──

  const buildPlanState = useCallback(() => {
    const areasWithTasks = LIFE_AREAS.filter(a => (taskTotalByArea[a] || 0) > 0);
    const emptyAreas = LIFE_AREAS.filter(a => (taskTotalByArea[a] || 0) === 0);
    // A Maya precisa enxergar a agenda (compromissos/tarefas criados no hub dia),
    // não só as tarefas do plano semanal — senão sugere algo que já está na semana.
    // Mesma fonte usada na Roda da Vida e nos indicadores.
    const areaTasks = LIFE_AREAS
      .map(a => {
        const planList = tasks.filter((t: any) => t.area === a);
        const agendaList = agendaItems.filter((it: any) => it.area === a);
        const all = [...planList, ...agendaList];
        return {
          area: a,
          total: all.length,
          done: all.filter((t: any) => t.status === "concluida").length,
          titles: all.map((t: any) => t.title),
        };
      })
      .filter(x => x.total > 0);
    const agendaWithArea = agendaItems.filter((it: any) => it.area && it.area !== "outros");
    return {
      stones: [currentPlan?.main_focus, currentPlan?.main_focus_2, currentPlan?.main_focus_3],
      areasWithTasks,
      emptyAreas,
      totalTasks: tasks.length + agendaWithArea.length,
      doneTasks: tasks.filter((t: any) => t.status === "concluida").length + agendaWithArea.filter((it: any) => it.status === "concluida").length,
      linkedGoalIds: activeGoals.map((g: any) => g.id),
      areaTasks,
    };
  }, [taskTotalByArea, tasks, agendaItems, currentPlan, activeGoals]);

  const requestCompanion = async () => {
    setCompanionLoading(true);
    try {
      const planState = buildPlanState();
      const res = await fetch("/api/maya/planning-companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: currentWeekStart, planState }),
      });
      const data = await res.json();
      setCompanionData(data);
      companionCacheKeyRef.current = `${currentWeekStart}|${JSON.stringify(planState)}`;
    } catch {
      setCompanionData(null);
      companionCacheKeyRef.current = null;
    } finally {
      setCompanionLoading(false);
    }
  };

  // Auto-análise: ao entrar no modo Planejar (e ao trocar de semana), a Maya
  // já assume a conversa — só depois que o plano/tarefas da semana carregaram.
  // Se nada do plano mudou desde a última análise, reaproveita em vez de refazer
  // do zero (alternar entre Visualizar e Planejar não custa uma chamada nova).
  useEffect(() => {
    if (planningMode !== "plan" || loading) return;
    const key = `${currentWeekStart}|${JSON.stringify(buildPlanState())}`;
    if (key === companionCacheKeyRef.current) {
      setCompanionLoading(false);
      return;
    }
    requestCompanion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planningMode, loading, currentWeekStart, buildPlanState]);


  // Avisa a BottomNav global para sumir enquanto o modo Planejar está ativo
  // (menos distração) e voltar ao sair/mudar de hub.
  useEffect(() => {
    emitPlanningModeChanged(planningMode === "plan");
    return () => emitPlanningModeChanged(false);
  }, [planningMode]);

  // Ao trocar de semana, descarta a opinião da Maya da semana anterior.
  useEffect(() => {
    setShowOpinion(false);
    setPlanOpinion(null);
  }, [currentWeekStart]);

  const requestAreaSuggestion = async (area: string): Promise<AreaSuggestion | null> => {
    try {
      const res = await fetch("/api/maya/planning-companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: currentWeekStart, focusArea: area, planState: buildPlanState() }),
      });
      const data = await res.json();
      return (data?.areaSuggestions?.[0] ?? null) as AreaSuggestion | null;
    } catch {
      return null;
    }
  };

  const sendPlanningMessage = async (text: string, history: { role: "user" | "assistant"; content: string }[]): Promise<string> => {
    try {
      const res = await fetch("/api/maya/planning-companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: currentWeekStart, userMessage: text, history, planState: buildPlanState() }),
      });
      const data = await res.json();
      return typeof data?.reply === "string" ? data.reply : "";
    } catch {
      return "";
    }
  };

  // Pede a opinião da Maya sobre o plano já montado (modo visualizar).
  const requestPlanOpinion = async () => {
    setShowOpinion(true);
    setOpinionLoading(true);
    try {
      const res = await fetch("/api/maya/planning-companion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: currentWeekStart, planState: buildPlanState() }),
      });
      const data = await res.json();
      setPlanOpinion({
        feedback: typeof data?.strategicFeedback === "string" ? data.strategicFeedback : "",
        patterns: Array.isArray(data?.patterns) ? data.patterns : [],
      });
    } catch {
      setPlanOpinion(null);
    } finally {
      setOpinionLoading(false);
    }
  };

  const addTaskFromSuggestion = async (title: string, area: string, dayOfWeek?: number) => {
    const res = await fetch("/api/weekly-plans/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        area,
        day_of_week: dayOfWeek ?? null,
        task_type: "crescimento",
        week_start: currentWeekStart,
      }),
    });
    if (res.ok) {
      const newTask = await res.json();
      setTasks((prev: any[]) => [...prev, newTask]);
      toast.success(t("plan_adicionada", { title }), {
        description: t("plan_area_toast", { area: t(AREA_CONFIG[area as TaskArea]?.labelKey) || area }),
      });
      return true;
    }
    toast.error(t("plan_erro_adicionar"));
    return false;
  };

  const setStoneFromSuggestion = async (rank: number, text: string, area?: string) => {
    const labels = ["I", "II", "III"];
    let ok = false;
    if (!currentPlan?.id) {
      const res = await fetch("/api/weekly-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          week_start: currentWeekStart,
          main_focus: rank === 1 ? text : "",
          main_focus_2: rank === 2 ? text : "",
          main_focus_3: rank === 3 ? text : "",
        }),
      });
      ok = res.ok;
    } else {
      const body: Record<string, string> = {};
      if (rank === 1) body.main_focus = text;
      if (rank === 2) body.main_focus_2 = text;
      if (rank === 3) body.main_focus_3 = text;
      const res = await fetch(`/api/weekly-plans/${currentPlan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      ok = res.ok;
    }

    if (!ok) {
      toast.error(t("plan_erro_definir"));
      return;
    }

    // A pedra também vira uma tarefa da semana, vinculada à sua área e marcada
    // com stone_rank (badge I/II/III) — assim aparece na lista de tarefas da área.
    if (area) {
      await fetch("/api/weekly-plans/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: text,
          area,
          day_of_week: null,
          task_type: "crescimento",
          week_start: currentWeekStart,
          stone_rank: rank,
        }),
      });
    }

    await fetchPlan();
    toast.success(t("plan_pedra_definida", { rank: labels[rank - 1] }), {
      description: `"${text.slice(0, 50)}"`,
    });
  };

  // Finaliza a sessão: pedras ("Usar") e tarefas ("+") já são salvas na hora.
  // Aqui só confirma e leva para o modo Visualizar — NÃO aplica sugestões
  // que o usuário não escolheu explicitamente.
  const finishPlanning = async (): Promise<boolean> => {
    celebrate();
    setPlanningMode("view");
    toast.success(t("plc_plano_montado"));
    return true;
  };

  const uploadAreaPhoto = async (area: string, file: File) => {
    try {
      const base64 = await compressImage(file, { maxDim: 900, quality: 0.72 });
      const res = await fetch("/api/planejamento/area-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area, base64 }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.path) {
          setAreaPhotos((prev) => ({ ...prev, [area]: data.path }));
          toast.success(t("plc_adicionar_foto"));
        }
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err?.error || t("plan_erro_adicionar"));
      }
    } catch {
      toast.error(t("plan_erro_adicionar"));
    }
  };

  const removeAreaPhoto = async (area: string) => {
    try {
      const res = await fetch("/api/planejamento/area-photo", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area }),
      });
      if (res.ok) {
        setAreaPhotos((prev) => {
          const next = { ...prev };
          delete next[area];
          return next;
        });
      }
    } catch {}
  };

  // Abre o editor de pedras a partir da sessão guiada (lápis no card de pedra).
  const openStoneEditorFromCompanion = (rank: number, prefill?: string) => {
    setEditingStoneIndex(rank - 1);
    setStone1(rank === 1 ? (prefill ?? "") : (currentPlan?.main_focus ?? ""));
    setStone2(rank === 2 ? (prefill ?? "") : (currentPlan?.main_focus_2 ?? ""));
    setStone3(rank === 3 ? (prefill ?? "") : (currentPlan?.main_focus_3 ?? ""));
    setShowStoneEditor(true);
  };

  const stones = [currentPlan?.main_focus, currentPlan?.main_focus_2, currentPlan?.main_focus_3]
    .filter(Boolean)
    .map((text, i) => ({ rank: i + 1, text: text!, area: undefined as string | undefined }));

  const openReview = () => {
    if (review) {
      setReviewWin(review.biggest_win || "");
      setReviewBlock(review.blocked_lesson || "");
      setReviewLearn(review.main_learning || "");
      setReviewScore(review.week_score || 3);
    } else {
      setReviewWin(""); setReviewBlock(""); setReviewLearn(""); setReviewScore(3);
    }
    setShowReview(true);
  };

  const openTaskEditor = (task: any) => {
    setEditingPlanTask(task);
    setPlanEditTitle(task.title || "");
    setPlanEditDay(task.day_of_week ?? -1);
    setPlanEditArea(task.area || "saude");
    setPlanEditType(task.task_type || "manutencao");
    setPlanEditTime(task.scheduled_time?.slice(0, 5) || "");
    setPlanEditStone(!!task.stone_rank);
    setPlanEditStoneRank(task.stone_rank || 1);
    setPlanShowMore(false);
  };

  const openAddTask = (area?: string) => {
    if (area) setNewTaskArea(area);
    setNewTaskDay(selectedDay);
    setShowAddTask(true);
  };

  // Ao entrar no modo planejar, mantém a análise anterior quando existe (evita
  // refazer do zero a cada alternância) e só dispara uma nova quando o plano mudou.
  const handleModeChange = (mode: "view" | "plan") => {
    setPlanningMode(mode);
    if (mode === "plan" && companionData === null) {
      setCompanionLoading(true);
    }
  };

  if (loading) return <p style={{ color: "#9e96b5", fontSize: 13, textAlign: "center", padding: 20 }}>{t("carregando")}</p>;

  return (
    <div style={{ marginBottom: 20 }}>
      {/* ── Mode Toggle ── */}
      <PlanningModeToggle mode={planningMode} onChange={handleModeChange} />

      {/* ── Modo Planejar ── */}
      {planningMode === "plan" && (
        <PlanningCompanion
          companionData={companionData}
          loading={companionLoading}
          firstName={firstName}
          weekLabel={weekRange(currentWeekStart)}
          weekRelative={planningWeekRelative}
          stones={[currentPlan?.main_focus, currentPlan?.main_focus_2, currentPlan?.main_focus_3]}
          areasWithTasks={LIFE_AREAS.filter(a => (taskTotalByArea[a] || 0) > 0)}
          existingTasksByArea={(area: string) => {
            const plan = tasks.filter((t: any) => t.area === area).map((t: any) => ({ id: t.id, title: t.title, status: t.status, kind: "plan" as const }));
            const agenda = agendaItems.filter((it: any) => it.area === area && it.item_type === "tarefa").map((it: any) => ({ id: it.id, title: it.title, status: it.status, kind: "agenda" as const }));
            return [...plan, ...agenda];
          }}
          areaPhotos={areaPhotos}
          onUploadAreaPhoto={uploadAreaPhoto}
          onRemoveAreaPhoto={removeAreaPhoto}
          onRequestCompanion={requestCompanion}
          onSuggestArea={requestAreaSuggestion}
          onSendMessage={sendPlanningMessage}
          onAddTask={addTaskFromSuggestion}
          onSetStone={setStoneFromSuggestion}
          onEditStone={openStoneEditorFromCompanion}
          onEditTask={openTaskEditor}
          onOpenAddTask={openAddTask}
          onApplyAll={finishPlanning}
          planMetrics={planMetrics}
          activeCycle={activeCycle}
        />
      )}

      {/* ── Modo Visualizar (dashboard atual) ── */}
      {planningMode === "view" && (
        <>
      {/* Life Wheel */}
      <LifeWheel
        done={taskCountsByArea}
        totals={taskTotalByArea}
        weekLabel={weekRange(currentWeekStart)}
        stones={[currentPlan?.main_focus, currentPlan?.main_focus_2, currentPlan?.main_focus_3]}
      />

      {/* Week Metrics */}
      <WeekMetricsGrid metrics={planMetrics} />

      {/* Quick OKR Widget */}
      <div style={{ marginBottom: 12 }}>
        <QuickOKRWidget activeCycle={activeCycle} loading={okrLoading} />
      </div>

      {/* Focus Stones Carousel */}
      <FocusStones
        stones={stones}
        onEdit={() => {
          setShowStoneEditor(true);
          setStone1(currentPlan?.main_focus ?? "");
          setStone2(currentPlan?.main_focus_2 ?? "");
          setStone3(currentPlan?.main_focus_3 ?? "");
        }}
      />

      {/* Opinião da Maya sobre o plano */}
      <div style={{ marginBottom: 12 }}>
        {showOpinion ? (
          <div style={{
            background: "linear-gradient(135deg, rgba(124,92,255,0.06) 0%, rgba(94,234,212,0.04) 100%)",
            borderRadius: 16, border: "1px solid rgba(124,92,255,0.1)", padding: "14px 16px",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <p style={{ margin: 0, flex: 1, fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#A78BFA" }}>
                🧠 {t("plc_feedback_semanas")}
              </p>
              <button type="button" onClick={requestPlanOpinion} disabled={opinionLoading}
                style={{ background: "none", border: 0, color: "#A78BFA", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", opacity: opinionLoading ? 0.5 : 1 }}>
                {opinionLoading ? t("plc_analisando") : t("plc_revise_plano")}
              </button>
              <button type="button" onClick={() => setShowOpinion(false)}
                style={{ background: "none", border: 0, color: "#9e96b5", fontSize: 14, cursor: "pointer", padding: 0, lineHeight: 1 }}>
                ✕
              </button>
            </div>
            {opinionLoading ? (
              <p style={{ margin: 0, fontSize: 13, color: "#9e96b5", display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#7C5CFF", animation: "pulse 1.6s ease-out infinite" }} />
                {t("plc_analisando")}…
              </p>
            ) : planOpinion?.feedback ? (
              <>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: "#d0c8e8", lineHeight: 1.55 }}>{planOpinion.feedback}</p>
                {planOpinion.patterns.length > 0 && (
                  <ul style={{ margin: "10px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
                    {planOpinion.patterns.map((p, i) => (
                      <li key={i} style={{ fontSize: 12.5, color: "#d0c8e8", lineHeight: 1.5 }}>{p}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: "#9e96b5" }}>{t("plc_erro_tentar_novamente")}</p>
            )}
          </div>
        ) : (
          <button type="button" onClick={requestPlanOpinion}
            style={{
              width: "100%", padding: "12px 0", borderRadius: 14,
              border: "1px solid rgba(124,92,255,0.2)", background: "rgba(124,92,255,0.04)",
              color: "#A78BFA", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            }}>
            <span>💡</span>
            {t("plc_analise_plano")}
          </button>
        )}
      </div>

      {/* Energy Distribution */}
      {totalEnergy > 0 && (
        <div style={{ marginBottom: 20 }}>
          <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#A78BFA" }}>
            {t("plan_distribuicao")}
          </p>
          {[...LIFE_AREAS].sort((a, b) => (taskTotalByArea[b] || 0) - (taskTotalByArea[a] || 0)).map(a => {
            const planned = taskTotalByArea[a] || 0;
            const done = taskCountsByArea[a] || 0;
            const plannedPct = totalEnergy > 0 ? Math.round((planned / totalEnergy) * 100) : 0;
            const donePct = totalEnergy > 0 ? Math.round((done / totalEnergy) * 100) : 0;
            const areaConf = AREA_CONFIG[a];
            const hue = areaConf?.hue || 200;
            return (
              <div key={a} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: 14, width: 22, textAlign: "center", flexShrink: 0 }}>{areaConf?.emoji || "⚪"}</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: "#9e96b5", width: 70, flexShrink: 0 }}>{t(AREA_CONFIG[a].shortLabelKey) || a}</span>
                <div style={{ flex: 1, height: 6, borderRadius: 9999, background: "rgba(167,139,250,0.08)", overflow: "hidden", position: "relative" }}>
                  {/* planejado (cor clara — o quanto esperava gastar) */}
                  <div style={{
                    position: "absolute", left: 0, top: 0, bottom: 0, width: `${plannedPct}%`,
                    borderRadius: 9999, background: `oklch(.5 .12 ${hue} / .25)`,
                  }} />
                  {/* realizado (cor sólida — o quanto gastou de verdade, à esquerda) */}
                  <div style={{
                    position: "absolute", left: 0, top: 0, bottom: 0, width: `${donePct}%`,
                    borderRadius: 9999, background: `oklch(.5 .12 ${hue})`,
                    transition: "width 0.6s ease",
                  }} />
                </div>
                <div style={{ width: 44, textAlign: "right", flexShrink: 0, lineHeight: 1.15 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: `oklch(.5 .12 ${hue})` }}>{donePct}%</div>
                  <div style={{ fontSize: 8, fontWeight: 600, color: "#9e96b5" }}>{plannedPct}%</div>
                </div>
              </div>
            );
          })}
          {/* Legenda: planejado vs concluído (mesma linguagem da Roda da Vida) */}
          <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 6, fontSize: 9, color: "#6a657a", fontWeight: 500 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: "rgba(167,139,250,0.25)" }} />
              {t("lw_planejado")}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: "rgba(124,92,255,0.6)" }} />
              {t("lw_concluido")}
            </span>
          </div>
        </div>
      )}

      {/* Day Focus + Tasks */}
      <div style={{ marginBottom: 20 }}>
        <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#A78BFA" }}>
          {t("plan_foco_dia")}
        </p>
        {/* Day selector */}
        <div suppressHydrationWarning style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 3, marginBottom: 12 }}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const today = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;
            const dt = [...tasks.filter((t: any) => t.day_of_week === i), ...agendaTasksForDay(i)];
            const isToday = i === today;
            const load = dt.length === 0 ? "—" : dt.length <= 2 ? t("plan_leve") : dt.length <= 4 ? t("plan_medio") : dt.length <= 6 ? t("plan_cheio") : t("plan_pesado");
            return (
              <button key={i} type="button" onClick={() => setSelectedDay(i)}
                style={{ padding: "8px 2px 6px", borderRadius: 10, border: isToday ? "1.5px solid rgba(167,139,250,0.4)" : "1.5px solid transparent", background: "transparent", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 4, fontFamily: "inherit" }}>
                <span style={{ fontSize: 10, fontWeight: isToday ? 700 : 500, color: isToday ? "#A78BFA" : "#9e96b5", textTransform: "uppercase" }}>{dayShortName(i)}</span>
                <span style={{ fontSize: 8, fontWeight: 600, color: "#6a657a" }}>{load}</span>
                <span style={{ fontSize: 9, fontWeight: 600, color: "#9e96b5" }}>{dt.length > 0 ? `${dt.filter((t: any) => t.status === "concluida").length}/${dt.length}` : ""}</span>
              </button>
            );
          })}
        </div>

        {/* Selected day tasks */}
        <div style={{ background: "#151520", borderRadius: 18, border: "1px solid rgba(167,139,250,0.08)", padding: "12px 16px" }}>
          <p suppressHydrationWarning style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 600, color: "#9e96b5" }}>
            {dayFullName(selectedDay)} · {selectedDayItems.length > 0 ? t("plan_feitas", { done: String(doneSelectedDayItems), total: String(selectedDayItems.length) }) : t("plan_sem_tarefas")}
          </p>
          {/* Current time indicator */}
          {selectedDay === clientTodayDow && now && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, padding: "5px 10px", borderRadius: 8, background: "rgba(255,80,80,0.06)", border: "1px solid rgba(255,80,80,0.15)" }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#FF5050", flexShrink: 0, boxShadow: "0 0 0 3px rgba(255,80,80,0.25)", animation: "pulse 2s ease-in-out infinite" }} />
              <span style={{ fontSize: 10, fontWeight: 600, color: "#FF7070" }}>{t("plan_agora", { time: now.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" }) })}</span>
            </div>
          )}
          {selectedDayItems.length === 0 ? (
            <p style={{ color: "#5a5470", fontSize: 12, textAlign: "center", padding: 12, margin: 0 }}>{t("plan_nenhuma_tarefa")}</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {selectedDayItems.map((item: any) => {
                const isAgenda = item._kind === "agenda";
                const area = AREA_CONFIG[item.area as TaskArea] || AREA_CONFIG.outros;
                const done = item.status === "concluida";
                return (
                  <div key={`${item._kind}-${item.id}`}
                    onClick={() => {
                      if (isAgenda) return; // edição de item da agenda fica no hub dia
                      setEditingPlanTask(item);
                      setPlanEditTitle(item.title || "");
                      setPlanEditDay(item.day_of_week ?? 0);
                      setPlanEditArea(item.area || "saude");
                      setPlanEditType(item.task_type || "manutencao");
                      setPlanEditTime(item.scheduled_time?.slice(0, 5) || "");
                      setPlanEditDesc(item.description || "");
                      setPlanEditStone(!!item.stone_rank);
                      setPlanEditStoneRank(item.stone_rank || 1);
                      setPlanShowMore(false);
                    }}
                    style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid rgba(167,139,250,0.04)", cursor: isAgenda ? "default" : "pointer" }}>
                    <button type="button" onClick={(e) => { e.stopPropagation(); if (isAgenda) toggleAgendaTask(item, { x: e.clientX, y: e.clientY }); else toggleTask(item.id, item.status, { x: e.clientX, y: e.clientY }); }}
                      style={{ width: 18, height: 18, borderRadius: "50%", flexShrink: 0, border: done ? "none" : "1.5px solid rgba(167,139,250,0.3)", background: done ? "#7C5CFF" : "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", animation: done ? "checkPop 0.3s ease" : "none" }}>
                      {done && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><path d="m5 12 5 5 9-10" /></svg>}
                    </button>
                    <span style={{ fontSize: 11 }}>{area.emoji}</span>
                    {item.stone_rank && !isAgenda && (
                      <span style={{ fontSize: 8, fontWeight: 800, color: "#A78BFA", background: "rgba(167,139,250,0.12)", padding: "1px 4px", borderRadius: 4, fontFamily: "monospace", flexShrink: 0 }}>
                        {["I","II","III"][item.stone_rank - 1]}
                      </span>
                    )}
                    <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 12, fontWeight: 500, color: done ? "#5a5470" : "#e0d6ff", textDecoration: done ? "line-through" : "none" }}>{item.title}</span>
                      {item.description && !isAgenda && <span style={{ fontSize: 10, color: "#6a657a", lineHeight: 1.3 }}>{item.description}</span>}
                    </span>
                    {item.scheduled_time && !isAgenda && <span style={{ fontSize: 9, color: "#6a657a", fontFamily: "monospace" }}>{item.scheduled_time.slice(0,5)}</span>}
                  </div>
                );
              })}
            </div>
          )}
          <button type="button" onClick={() => { setNewTaskDay(selectedDay); setShowAddTask(true); }}
            style={{ marginTop: 10, width: "100%", padding: "10px 0", borderRadius: 12, background: "rgba(124,92,255,0.04)", border: "1.5px dashed rgba(124,92,255,0.2)", cursor: "pointer", color: "#A78BFA", fontSize: 12, fontWeight: 600, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <Plus size={14} /> {t("plan_adicionar_item")}
          </button>
        </div>
      </div>

      {/* Em aberto */}
      {openTasks.length > 0 && (
        <div style={{ background: "#151520", borderRadius: 18, border: "1px solid rgba(167,139,250,0.08)", padding: "12px 16px", marginBottom: 20 }}>
          <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 600, color: "#A78BFA" }}>📋 {t("ag_em_aberto")}</p>
          {openTasks.map((task: any) => {
            const area = AREA_CONFIG[task.area as TaskArea] || AREA_CONFIG.outros;
            const done = task.status === "concluida";
            return (
              <div key={task.id}
                onClick={() => {
                  setEditingPlanTask(task);
                  setPlanEditTitle(task.title || "");
                  setPlanEditDay(task.day_of_week ?? -1);
                  setPlanEditArea(task.area || "saude");
                  setPlanEditType(task.task_type || "manutencao");
                  setPlanEditTime(task.scheduled_time?.slice(0, 5) || "");
                  setPlanEditDesc(task.description || "");
                  setPlanEditStone(!!task.stone_rank);
                  setPlanEditStoneRank(task.stone_rank || 1);
                  setPlanShowMore(false);
                }}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px solid rgba(167,139,250,0.04)", cursor: "pointer" }}>
                <button type="button" onClick={(e) => { e.stopPropagation(); toggleTask(task.id, task.status, { x: e.clientX, y: e.clientY }); }}
                  style={{ width: 18, height: 18, borderRadius: "50%", flexShrink: 0, border: done ? "none" : "1.5px solid rgba(167,139,250,0.3)", background: done ? "#7C5CFF" : "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", animation: done ? "checkPop 0.3s ease" : "none" }}>
                  {done && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><path d="m5 12 5 5 9-10" /></svg>}
                </button>
                <span style={{ fontSize: 11 }}>{area.emoji}</span>
                {task.stone_rank && (
                  <span style={{ fontSize: 8, fontWeight: 800, color: "#A78BFA", background: "rgba(167,139,250,0.12)", padding: "1px 4px", borderRadius: 4, fontFamily: "monospace", flexShrink: 0 }}>
                    {["I","II","III"][task.stone_rank - 1]}
                  </span>
                )}
                <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 12, fontWeight: 500, color: done ? "#5a5470" : "#e0d6ff", textDecoration: done ? "line-through" : "none" }}>{task.title}</span>
                  {task.description && <span style={{ fontSize: 10, color: "#6a657a", lineHeight: 1.3 }}>{task.description}</span>}
                </span>
                <button type="button" onClick={(e) => { e.stopPropagation(); assignToToday(task); }}
                  style={{ padding: "3px 8px", borderRadius: 9999, border: "1px solid rgba(167,139,250,0.25)", background: "rgba(124,92,255,0.06)", color: "#A78BFA", fontSize: 9, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
                  {t("plan_hoje")}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Weekly Commitment Card */}
      <div style={{
        background: "linear-gradient(135deg, #1a1530 0%, rgba(94,234,212,0.04) 100%)",
        borderRadius: 20, border: "1px solid rgba(94,234,212,0.12)",
        padding: "18px 20px", marginBottom: 16,
      }}>
        <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#5EEAD4" }}>
          {t("plan_compromisso_semana")}
        </p>

        {focuses.length > 0 ? (
          <div style={{ marginBottom: 16 }}>
            <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 500, color: "#9e96b5", lineHeight: 1.4 }}>
              {t("plan_valeu_pena")}
            </p>
            {focuses.map((focus: string, i: number) => (
              <div key={i} style={{
                display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 0",
                borderTop: i > 0 ? "1px solid rgba(94,234,212,0.06)" : "none",
              }}>
                <span style={{
                  width: 22, height: 22, borderRadius: "50%", flexShrink: 0,
                  background: "rgba(94,234,212,0.1)", color: "#5EEAD4",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 10, fontWeight: 700, fontFamily: "monospace",
                }}>
                  {i + 1}
                </span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "#e0d6ff", lineHeight: 1.4, paddingTop: 2 }}>
                  {focus}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ marginBottom: 16, textAlign: "center", padding: "14px 0" }}>
            <p style={{ margin: "0 0 10px", fontSize: 13, color: "#6a657a" }}>
              {t("plan_defina_pedras_desc")}
            </p>
            <button type="button" onClick={() => setShowStoneEditor(true)}
              style={{ padding: "10px 20px", borderRadius: 12, border: "1px solid rgba(94,234,212,0.2)", background: "rgba(94,234,212,0.04)", cursor: "pointer", color: "#5EEAD4", fontSize: 13, fontWeight: 600, fontFamily: "inherit" }}>
              {t("plan_definir_pedras")}
            </button>
          </div>
        )}

        {review ? (
          <div style={{ padding: "12px 14px", borderRadius: 14, background: "rgba(94,234,212,0.06)", border: "1px solid rgba(94,234,212,0.1)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <p style={{ margin: 0, fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#5EEAD4", letterSpacing: ".06em" }}>{t("plan_revisao")}</p>
              <div style={{ display: "flex", gap: 1 }}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <span key={i} style={{ fontSize: 12, color: i < review.week_score ? "#F59E0B" : "rgba(167,139,250,0.15)" }}>★</span>
                ))}
              </div>
            </div>
            {review.biggest_win && <p style={{ margin: 0, fontSize: 12, color: "#9e96b5", lineHeight: 1.45 }}>🏆 {review.biggest_win.slice(0, 120)}</p>}
            {review.blocked_lesson && <p style={{ margin: "4px 0 0", fontSize: 12, color: "#9e96b5", lineHeight: 1.45 }}>🔒 {review.blocked_lesson.slice(0, 120)}</p>}
            {review.main_learning && <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6a657a", lineHeight: 1.45 }}>💡 {review.main_learning.slice(0, 120)}</p>}
            <button type="button" onClick={openReview}
              style={{ marginTop: 8, padding: "5px 12px", borderRadius: 9999, border: "1px solid rgba(94,234,212,0.2)", background: "transparent", color: "#5EEAD4", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              {t("plan_editar")}
            </button>
          </div>
        ) : (
          <button type="button" onClick={openReview}
            style={{ width: "100%", padding: "14px 0", borderRadius: 14, border: "1px solid rgba(94,234,212,0.2)", background: "rgba(94,234,212,0.04)", cursor: "pointer", color: "#5EEAD4", fontSize: 13, fontWeight: 700, fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Star size={16} /> {t("plan_fazer_revisao")}
          </button>
        )}
      </div>
        </>
      )}

      {/* Review Sheet */}
      {showReview && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ width: "100%", maxWidth: 400, maxHeight: "85dvh", overflowY: "auto", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>{t("plan_revisao_semana")}</h3>
            <p style={{ margin: "0 0 16px", fontSize: 12, color: "#9e96b5" }}>{weekRange(selectedDate)}</p>
            <textarea value={reviewWin} onChange={e => setReviewWin(e.target.value)} placeholder={t("plan_maior_vitoria_q")} rows={2} style={{ ...inputS, resize: "none", height: 56, marginBottom: 10 }} />
            <textarea value={reviewBlock} onChange={e => setReviewBlock(e.target.value)} placeholder={t("plan_o_que_travou")} rows={2} style={{ ...inputS, resize: "none", height: 56, marginBottom: 10 }} />
            <textarea value={reviewLearn} onChange={e => setReviewLearn(e.target.value)} placeholder={t("plan_aprendizado_q")} rows={2} style={{ ...inputS, resize: "none", height: 56, marginBottom: 12 }} />
            <p style={{ margin: "0 0 8px", fontSize: 11, color: "#9e96b5" }}>{t("plan_nota_semana")}</p>
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              {[1,2,3,4,5].map(n => (
                <button key={n} type="button" onClick={() => setReviewScore(n)}
                  style={{ fontSize: 28, background: "none", border: 0, cursor: "pointer", filter: n <= reviewScore ? "none" : "grayscale(1) opacity(.3)", transition: "filter .15s" }}>⭐</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={() => setShowReview(false)}
                style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t("cancelar")}</button>
              <button type="button" onClick={saveReview} disabled={!reviewWin.trim()}
                style={{ flex: 2, padding: 14, borderRadius: 14, border: 0, background: reviewWin.trim() ? "#7C5CFF" : "#1e1840", color: reviewWin.trim() ? "#fff" : "#9e96b5", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{t("plan_salvar_revisao")}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Plan task editor ──────────────────────────── */}
      {editingPlanTask && (
        <div onTouchMove={(e) => e.stopPropagation()}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px 20px", overflow: "hidden" }}>
          <div style={{ width: "100%", maxWidth: 380, maxHeight: "70dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>
                {(editingPlanTask as any).isStone ? t("plan_pedra", { rank: ["I","II","III"][planEditStoneRank - 1] }) : t("plan_editar_tarefa")}
              </h3>
              <button type="button" onClick={() => setEditingPlanTask(null)} style={{ background: "none", border: 0, color: "#9e96b5", fontSize: 18, cursor: "pointer" }}>✕</button>
            </div>

            {/* Title — quebra em várias linhas para mostrar o texto inteiro */}
            <AutoTextarea value={planEditTitle} onChange={setPlanEditTitle}
              placeholder={t("titulo")} maxLength={TASK_TITLE_MAX} autoFocus
              style={{ marginBottom: 2 }} />
            <p style={{ margin: "0 0 10px", fontSize: 9, color: planEditTitle.length >= TASK_TITLE_MAX ? "#FF9F43" : "#6a657a", textAlign: "right" }}>
              {planEditTitle.length}/{TASK_TITLE_MAX}
            </p>

            {/* Descrição (opcional) */}
            <textarea value={planEditDesc} onChange={e => setPlanEditDesc(e.target.value)}
              placeholder={t("plan_descricao_opcional")} rows={3}
              style={{ ...inputS, marginBottom: 14, resize: "none", minHeight: 72, lineHeight: 1.4 }} />

            {/* Day */}
            <label style={{ fontSize: 10, color: "#9e96b5", marginBottom: 4, display: "block" }}>{t("plan_dia")} {planEditDay === -1 && <span style={{ color: "#A78BFA" }}>{t("plan_em_aberto_span")}</span>}</label>
            <div style={{ display: "flex", gap: 2, marginBottom: planShowMore ? 10 : 16 }}>
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <button key={i} type="button" onClick={() => setPlanEditDay(planEditDay === i ? -1 : i)}
                  style={{ flex: 1, padding: "5px 2px", borderRadius: 8, border: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 9, fontWeight: 600,
                    background: planEditDay === i ? "#7C5CFF" : "rgba(167,139,250,0.08)", color: planEditDay === i ? "#fff" : "#9e96b5" }}>{dayShortName(i)}</button>
              ))}
            </div>

            {/* More options toggle */}
            <button type="button" onClick={() => setPlanShowMore(!planShowMore)}
              style={{ width: "100%", padding: "8px 0", borderRadius: 10, border: 0, cursor: "pointer", background: planShowMore ? "rgba(124,92,255,0.08)" : "transparent", color: "#9e96b5", fontSize: 11, fontWeight: 600, fontFamily: "inherit", marginBottom: planShowMore ? 10 : 16, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
              {planShowMore ? "▲" : "▼"} {t("plan_mais_opcoes")}
            </button>

            {planShowMore && (
              <>
                {/* Area */}
                <p style={{ fontSize: 10, color: "#9e96b5", margin: "0 0 4px" }}>{t("plan_area")}</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 3, marginBottom: 10 }}>
                  {ALL_AREAS.filter(a => a !== "outros").map(a => {
                    const area = AREA_CONFIG[a];
                    return (
                    <button key={a} type="button" onClick={() => setPlanEditArea(a)}
                      style={{ padding: "6px 4px", borderRadius: 8, border: planEditArea === a ? "1.5px solid #7C5CFF" : "1px solid rgba(167,139,250,0.12)", background: planEditArea === a ? "rgba(124,92,255,0.1)" : "#0B0B10", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
                      <span style={{ fontSize: 12 }}>{area?.emoji}</span>
                      <span style={{ fontSize: 9, fontWeight: 600, color: planEditArea === a ? "#A78BFA" : "#9e96b5" }}>{t(AREA_CONFIG[a].shortLabelKey) || a}</span>
                    </button>
                    );
                  })}
                </div>

                {/* Type */}
                <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                  <button type="button" onClick={() => setPlanEditType("manutencao")}
                    style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: planEditType === "manutencao" ? "1.5px solid #7C5CFF" : "1px solid rgba(167,139,250,0.12)", background: planEditType === "manutencao" ? "rgba(124,92,255,0.1)" : "transparent", cursor: "pointer", color: planEditType === "manutencao" ? "#A78BFA" : "#9e96b5", fontSize: 10, fontWeight: 600, fontFamily: "inherit" }}>{t("plan_habito")}</button>
                  <button type="button" onClick={() => setPlanEditType("crescimento")}
                    style={{ flex: 1, padding: "7px 0", borderRadius: 8, border: planEditType === "crescimento" ? "1.5px solid #7C5CFF" : "1px solid rgba(167,139,250,0.12)", background: planEditType === "crescimento" ? "rgba(124,92,255,0.1)" : "transparent", cursor: "pointer", color: planEditType === "crescimento" ? "#A78BFA" : "#9e96b5", fontSize: 10, fontWeight: 600, fontFamily: "inherit" }}>{t("plan_crescer")}</button>
                </div>

                {/* Definir como pedra da semana */}
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginBottom: 10 }}>
                  <input type="checkbox" checked={planEditStone} onChange={e => setPlanEditStone(e.target.checked)}
                    style={{ accentColor: "#7C5CFF", width: 16, height: 16 }} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: "#e0d6ff" }}>{t("plan_definir_pedra")}</span>
                </label>
                {planEditStone && (
                  <>
                    <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                      {([1,2,3] as const).map(n => {
                        const occ = n === 1 ? (currentPlan?.main_focus ?? "") : n === 2 ? (currentPlan?.main_focus_2 ?? "") : (currentPlan?.main_focus_3 ?? "");
                        const isOcc = !!occ;
                        return (
                          <button key={n} type="button" onClick={() => setPlanEditStoneRank(n)}
                            style={{
                              flex: 1, padding: "6px 0", borderRadius: 8, border: 0, cursor: "pointer",
                              fontFamily: "inherit", fontSize: 11, fontWeight: 700,
                              background: planEditStoneRank === n ? "#7C5CFF" : "rgba(167,139,250,0.08)",
                              color: planEditStoneRank === n ? "#fff" : "#9e96b5",
                              opacity: isOcc && planEditStoneRank !== n ? 0.5 : 1,
                            }}>
                            {["I","II","III"][n-1]}
                          </button>
                        );
                      })}
                    </div>
                    {(() => {
                      const occ = planEditStoneRank === 1 ? (currentPlan?.main_focus ?? "") : planEditStoneRank === 2 ? (currentPlan?.main_focus_2 ?? "") : (currentPlan?.main_focus_3 ?? "");
                      if (!occ) return null;
                      return (
                        <p style={{ margin: "0 0 8px", fontSize: 10, color: "#FF9F43", textAlign: "center" }}>
                          {t("plan_substituira", { title: String(occ).slice(0, 40) })}
                        </p>
                      );
                    })()}
                  </>
                )}

                {/* Time */}
                {planEditTime ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 8, background: "#0B0B10", border: "1px solid rgba(167,139,250,0.2)" }}>
                      <span style={{ fontSize: 11 }}>🕐</span>
                      <input type="time" value={planEditTime} onChange={e => setPlanEditTime(e.target.value)}
                        style={{ flex: 1, background: "transparent", border: 0, color: "#A78BFA", fontSize: 12, fontWeight: 600, fontFamily: "inherit", outline: "none" }} />
                    </div>
                    <button type="button" onClick={() => setPlanEditTime("")}
                      style={{ padding: "6px", borderRadius: 9999, border: 0, background: "rgba(167,139,250,0.1)", color: "#9e96b5", fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>✕</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setPlanEditTime("09:00")}
                    style={{ width: "100%", padding: "8px 0", borderRadius: 8, border: "1px dashed rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 11, cursor: "pointer", fontFamily: "inherit", marginBottom: 10 }}>
                    {t("plan_adicionar_horario")}
                  </button>
                )}
              </>
            )}

            {/* Actions */}
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={async () => {
                if ((editingPlanTask as any).isStone) {
                  if (!confirm(t("plan_remover_pedra"))) return;
                  const rank = planEditStoneRank;
                  const stoneField = rank === 1 ? "main_focus" : rank === 2 ? "main_focus_2" : "main_focus_3";
                  if (!currentPlan) return;
                  const res = await fetch(`/api/weekly-plans/${currentPlan.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ [stoneField]: null }),
                  });
                  if (res.ok) {
                    await fetchPlan();
                    setEditingPlanTask(null);
                  }
                } else {
                  if (!confirm(t("plan_excluir_tarefa"))) return;
                  await fetch(`/api/weekly-plans/tasks/${editingPlanTask.id}`, { method: "DELETE" });
                  setTasks((prev: any[]) => prev.filter((t: any) => t.id !== editingPlanTask.id));
                  setEditingPlanTask(null);
                }
              }}
                style={{ flex: 1, padding: "12px 0", borderRadius: 14, border: 0, background: "rgba(255,92,92,0.1)", color: "#FF5C5C", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                {t("plan_excluir")}
              </button>
              <button type="button" onClick={async () => {
                if ((editingPlanTask as any).isStone) {
                  // Save as stone (plan API)
                  const rank = planEditStoneRank;
                  const stoneField = rank === 1 ? "main_focus" : rank === 2 ? "main_focus_2" : "main_focus_3";
                  if (!currentPlan) return;
                  const res = await fetch(`/api/weekly-plans/${currentPlan.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ [stoneField]: planEditTitle.trim() || null }),
                  });
                  if (res.ok) {
                    await fetchPlan();
                    setEditingPlanTask(null);
                  }
                } else {
                  // Save as task (task API) — inclui stone_rank quando pedra
                  const updates: Record<string, unknown> = {
                    title: planEditTitle.trim() || editingPlanTask.title,
                    day_of_week: planEditDay === -1 ? null : planEditDay,
                    area: planEditArea,
                    task_type: planEditType,
                    scheduled_time: planEditTime || null,
                    stone_rank: planEditStone ? planEditStoneRank : null,
                    description: planEditDesc.trim() || null,
                  };
                  const res = await fetch(`/api/weekly-plans/tasks/${editingPlanTask.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(updates),
                  });
                  if (res.ok) {
                    const updated = await res.json();
                    setTasks((prev: any[]) => prev.map((t: any) => t.id === editingPlanTask.id ? updated : t));
                  }
                  // Sincroniza a pedra: limpa a antiga e define a nova (se houver)
                  const oldRank: number | null = editingPlanTask.stone_rank || null;
                  const newRank: number | null = planEditStone ? planEditStoneRank : null;
                  if (oldRank && oldRank !== newRank) await setPlanStone(oldRank, "");
                  if (newRank) await setPlanStone(newRank, planEditTitle.trim() || editingPlanTask.title);
                  if (oldRank !== newRank || newRank) await fetchPlan();
                  setEditingPlanTask(null);
                }
              }}
                style={{ flex: 2, padding: "12px 0", borderRadius: 14, border: 0, background: "#7C5CFF", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                {t("salvar")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Stone editor modal ─────────────────────────── */}
      {/* ── Stone editor modal ─────────────────────────── */}
      {showStoneEditor && (
        <div onTouchMove={(e) => e.stopPropagation()}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px 20px", overflow: "hidden" }}>
          <div style={{ width: "100%", maxWidth: 380, maxHeight: "70dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>{t("plan_pedra", { rank: ["I","II","III"][editingStoneIndex] })}</h3>
              <button type="button" onClick={() => setShowStoneEditor(false)} style={{ background: "none", border: 0, color: "#9e96b5", fontSize: 18, cursor: "pointer" }}>✕</button>
            </div>

            {/* Editable fields for the clicked stone */}
            {(() => {
              const n = editingStoneIndex + 1;
              const val = n === 1 ? stone1 : n === 2 ? stone2 : stone3;
              const setVal = n === 1 ? setStone1 : n === 2 ? setStone2 : setStone3;
              return (
                <input value={val} onChange={e => setVal(e.target.value)}
                  placeholder={t("plan_pedra", { rank: ["I","II","III"][editingStoneIndex] })} autoFocus
                  style={{...inputS, marginBottom: 16, width: "100%", boxSizing: "border-box"}} />
              );
            })()}

            {/* Show other stones compactly */}
            <div style={{ marginBottom: 16 }}>
              {[0,1,2].filter(i => i !== editingStoneIndex).map(i => (
                <div key={i} style={{ marginBottom: 6 }}>
                  <label style={{ fontSize: 10, fontWeight: 700, color: "#5a5470", textTransform: "uppercase", letterSpacing: ".06em", display: "block", marginBottom: 2 }}>
                    {["I","II","III"][i]}
                  </label>
                  <input value={i === 0 ? stone1 : i === 1 ? stone2 : stone3}
                    onChange={e => (i === 0 ? setStone1 : i === 1 ? setStone2 : setStone3)(e.target.value)}
                    placeholder={t("plan_pedra", { rank: ["I","II","III"][i] })}
                    style={{...inputS, width: "100%", boxSizing: "border-box", fontSize: 12, padding: "8px 10px"}} />
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={() => setShowStoneEditor(false)}
                style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t("cancelar")}</button>
              <button type="button" onClick={async () => {
                if (currentPlan?.id) {
                  // Existing plan — PATCH
                  const res = await fetch(`/api/weekly-plans/${currentPlan.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      main_focus: stone1.trim() || null,
                      main_focus_2: stone2.trim() || null,
                      main_focus_3: stone3.trim() || null,
                    }),
                  });
                  if (res.ok) {
                    await fetchPlan();
                    setShowStoneEditor(false);
                  }
                } else {
                  // No plan yet (future week) — POST
                  const res = await fetch("/api/weekly-plans", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      week_start: currentWeekStart,
                      main_focus: stone1.trim() || "",
                      main_focus_2: stone2.trim() || "",
                      main_focus_3: stone3.trim() || "",
                    }),
                  });
                  if (res.ok) {
                    await fetchPlan();
                    setShowStoneEditor(false);
                    toast.success(t("plan_pedras_definidas"));
                  }
                }
              }}
                style={{ flex: 2, padding: 14, borderRadius: 14, border: 0, background: "#7C5CFF", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                {t("salvar")}
              </button>
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>

      {/* FAB — só no modo visualizar; no planejar a conversa com a Maya assume */}
      {planningMode !== "plan" && (
        <button type="button" onClick={() => { setNewTaskDay(selectedDay); setShowAddTask(true); }}
          style={{ position: "fixed", bottom: 84, right: 20, zIndex: 40, width: 56, height: 56, borderRadius: "50%", background: "#7C5CFF", border: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 20px rgba(124,92,255,0.4)" }}>
          <Plus size={24} color="#fff" />
        </button>
      )}

      {/* Add Task Sheet */}
      {showAddTask && (
        <div onTouchMove={(e) => e.stopPropagation()}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 20px 20px", overflow: "hidden" }}>
          <div style={{ width: "100%", maxWidth: 400, maxHeight: "70dvh", overflowY: "auto", WebkitOverflowScrolling: "touch", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
            <h3 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 700, color: "#e0d6ff" }}>{t("plan_nova_atividade")}</h3>
            <AutoTextarea value={newTaskTitle} onChange={setNewTaskTitle} placeholder={t("titulo")} maxLength={TASK_TITLE_MAX} autoFocus style={{ marginBottom: 2 }} />
            <p style={{ margin: "0 0 10px", fontSize: 9, color: newTaskTitle.length >= TASK_TITLE_MAX ? "#FF9F43" : "#6a657a", textAlign: "right" }}>
              {newTaskTitle.length}/{TASK_TITLE_MAX}
            </p>
            <textarea value={newTaskDesc} onChange={e => setNewTaskDesc(e.target.value)}
              placeholder={t("plan_descricao_opcional")} rows={3}
              style={{ ...inputS, marginBottom: 14, resize: "none", minHeight: 72, lineHeight: 1.4 }} />
            <p style={{ fontSize: 10, color: "#A78BFA", margin: "12px 0 6px", fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>{t("plan_area")}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 4 }}>
              {ALL_AREAS.filter(a => a !== "outros").map(a => {
                const area = AREA_CONFIG[a];
                return (
                <button key={a} type="button" onClick={() => setNewTaskArea(a)}
                  style={{ padding: "8px 4px", borderRadius: 10, border: newTaskArea === a ? "2px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)", background: newTaskArea === a ? "rgba(124,92,255,0.1)" : "#0B0B10", cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                  <span style={{ fontSize: 16 }}>{area?.emoji}</span>
                  <span style={{ fontSize: 10, fontWeight: 600, color: newTaskArea === a ? "#A78BFA" : "#9e96b5" }}>{t(AREA_CONFIG[a].shortLabelKey) || a}</span>
                </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 10, color: "#9e96b5", marginBottom: 4 }}>{t("plan_dia")} {newTaskDay === -1 && <span style={{ color: "#A78BFA" }}>{t("plan_em_aberto_span")}</span>}</p>
                <div style={{ display: "flex", gap: 2 }}>
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <button key={i} type="button" onClick={() => setNewTaskDay(newTaskDay === i ? -1 : i)}
                      style={{ flex: 1, padding: "6px 2px", borderRadius: 8, border: 0, cursor: "pointer", background: newTaskDay === i ? "#7C5CFF" : "rgba(167,139,250,0.08)", color: newTaskDay === i ? "#fff" : "#9e96b5", fontSize: 9, fontWeight: 600, fontFamily: "inherit" }}>{dayShortName(i)}</button>
                  ))}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" onClick={() => setNewTaskType("manutencao")}
                style={{ flex: 1, padding: "8px 0", borderRadius: 10, border: newTaskType === "manutencao" ? "2px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)", background: newTaskType === "manutencao" ? "rgba(124,92,255,0.1)" : "transparent", cursor: "pointer", color: newTaskType === "manutencao" ? "#A78BFA" : "#9e96b5", fontSize: 11, fontWeight: 600, fontFamily: "inherit" }}>{t("plan_habito")}</button>
              <button type="button" onClick={() => setNewTaskType("crescimento")}
                style={{ flex: 1, padding: "8px 0", borderRadius: 10, border: newTaskType === "crescimento" ? "2px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)", background: newTaskType === "crescimento" ? "rgba(124,92,255,0.1)" : "transparent", cursor: "pointer", color: newTaskType === "crescimento" ? "#A78BFA" : "#9e96b5", fontSize: 11, fontWeight: 600, fontFamily: "inherit" }}>{t("plan_crescer")}</button>
            </div>
            {/* Pedra da semana */}
            <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 14, background: "#0B0B10", border: newIsStone ? "1px solid rgba(124,92,255,0.3)" : "1px solid rgba(167,139,250,0.1)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                <input type="checkbox" checked={newIsStone} onChange={e => setNewIsStone(e.target.checked)}
                  style={{ accentColor: "#7C5CFF", width: 18, height: 18 }} />
                <span style={{ fontSize: 13, fontWeight: 600, color: "#e0d6ff" }}>{t("plan_definir_pedra")}</span>
              </label>
              {newIsStone && (
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  {([1,2,3] as const).map(n => {
                    const occupied = n === 1 ? currentPlan?.main_focus : n === 2 ? currentPlan?.main_focus_2 : currentPlan?.main_focus_3;
                    const isOccupied = !!occupied;
                    return (
                      <button key={n} type="button" onClick={() => setNewStoneRank(n)}
                        style={{
                          flex: 1, padding: "8px 0", borderRadius: 10, border: 0, cursor: "pointer",
                          fontFamily: "inherit", fontSize: 12, fontWeight: 700,
                          background: newStoneRank === n ? "#7C5CFF" : "rgba(167,139,250,0.08)",
                          color: newStoneRank === n ? "#fff" : "#9e96b5",
                          opacity: isOccupied && newStoneRank !== n ? 0.5 : 1,
                        }}>
                        {["I", "II", "III"][n-1]}
                        {isOccupied && <div style={{ fontSize: 8, opacity: .7 }}>{t("plan_em_uso")}</div>}
                      </button>
                    );
                  })}
                </div>
              )}
              {newIsStone && (() => {
                const occupied = newStoneRank === 1 ? currentPlan?.main_focus : newStoneRank === 2 ? currentPlan?.main_focus_2 : currentPlan?.main_focus_3;
                if (!occupied) return null;
                return (
                  <p style={{ margin: "8px 0 0", fontSize: 10, color: "#FF9F43", textAlign: "center" }}>
                    {t("plan_pedra_existente", { rank: ["I","II","III"][newStoneRank-1], title: String(occupied).slice(0, 40) })}
                  </p>
                );
              })()}
            </div>

            {/* Time — toggle on/off */}
            <div style={{ marginTop: 12 }}>
              {newTaskTime ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderRadius: 10, background: "#0B0B10", border: "1px solid rgba(167,139,250,0.2)" }}>
                    <span style={{ fontSize: 12, flexShrink: 0 }}>🕐</span>
                    <input type="time" value={newTaskTime} onChange={e => setNewTaskTime(e.target.value)}
                      style={{ flex: 1, background: "transparent", border: 0, color: "#A78BFA", fontSize: 13, fontWeight: 600, fontFamily: "inherit", outline: "none", minWidth: 0 }} />
                  </div>
                  <button type="button" onClick={() => setNewTaskTime("")}
                    style={{ padding: "8px", borderRadius: 9999, border: 0, background: "rgba(167,139,250,0.1)", color: "#9e96b5", fontSize: 12, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}>✕</button>
                </div>
              ) : (
                <button type="button" onClick={() => setNewTaskTime("09:00")}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 14px", borderRadius: 10, border: "1px dashed rgba(167,139,250,0.25)", background: "transparent", color: "#9e96b5", fontSize: 12, cursor: "pointer", fontFamily: "inherit", width: "100%", justifyContent: "center" }}>
                  {t("plan_adicionar_horario")}
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
              <button type="button" onClick={() => setShowAddTask(false)}
                style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t("cancelar")}</button>
              <button type="button" onClick={addTask} disabled={!newTaskTitle.trim()}
                style={{ flex: 2, padding: 14, borderRadius: 14, border: 0, background: newTaskTitle.trim() ? "#7C5CFF" : "#1e1840", color: newTaskTitle.trim() ? "#fff" : "#9e96b5", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{t("ag_adicionar")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputS: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "12px 14px",
  borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)",
  background: "#0B0B10", color: "#e0d6ff", fontSize: 14,
  fontFamily: "inherit", outline: "none",
};

const TASK_TITLE_MAX = 200;

// Textarea que cresce sozinha para mostrar o texto inteiro (sem rolagem vertical)
function AutoTextarea({ value, onChange, maxLength, placeholder, autoFocus, style }: {
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  placeholder?: string;
  autoFocus?: boolean;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={1}
      maxLength={maxLength}
      placeholder={placeholder}
      autoFocus={autoFocus}
      style={{ ...inputS, resize: "none", overflow: "hidden", lineHeight: 1.4, ...style }}
    />
  );
}
