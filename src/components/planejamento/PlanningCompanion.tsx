"use client";

import { useState, useMemo, useCallback, type CSSProperties } from "react";
import {
  Send, Plus, Check, Loader2, Compass,
} from "lucide-react";
import { MayaAvatar } from "@/components/MayaAvatar";
import { AREA_CONFIG, LIFE_AREAS } from "@/lib/planejamento-constants";
import { useTranslation } from "@/lib/useTranslation";
import type {
  PlanningCompanionResponse,
  SuggestedTask,
  PlanningStoneSuggestion,
  AreaSuggestion,
} from "@/types";

const STONE_COLORS = ["#7C5CFF", "#5EEAD4", "#F59E0B"];
const STONE_EMOJIS = ["💎", "🪨", "🔮"];
const STONE_LABELS = ["I", "II", "III"];

const primaryBtn: CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
  padding: "14px 24px", borderRadius: 14, border: 0,
  background: "linear-gradient(135deg, #7C5CFF, #A78BFA)",
  color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
  boxShadow: "0 4px 20px rgba(124,92,255,0.35)",
};

const sectionLabel: CSSProperties = {
  margin: "0 0 8px", fontSize: 10, fontWeight: 700,
  letterSpacing: ".08em", textTransform: "uppercase", color: "#A78BFA",
};

// ── Props ────────────────────────────────────────────────────────────

interface PlanningCompanionProps {
  companionData: PlanningCompanionResponse | null;
  loading: boolean;
  firstName: string;
  stones: (string | null | undefined)[];
  areasWithTasks: string[];
  tasksByArea: (area: string) => any[];
  onRequestCompanion: () => void;
  onSuggestArea: (area: string) => Promise<AreaSuggestion | null>;
  onSendMessage: (text: string, history: { role: "user" | "assistant"; content: string }[]) => Promise<string>;
  onAddTask: (title: string, area: string, dayOfWeek?: number) => Promise<boolean>;
  onSetStone: (rank: number, text: string) => Promise<void>;
  onEditTask: (task: any) => void;
  onOpenAddTask: (area?: string) => void;
  onApplyAll: () => Promise<boolean>;
  planMetrics: { strongest: string; weakest: string; balance: number | null; variation: number | null };
  activeCycle?: import("@/types").QuarterlyCycle | null;
}

// ── Component ────────────────────────────────────────────────────────

export function PlanningCompanion({
  companionData,
  loading,
  firstName,
  stones,
  areasWithTasks,
  onRequestCompanion,
  onSendMessage,
  onAddTask,
  onSetStone,
  onApplyAll,
}: PlanningCompanionProps) {
  const { t } = useTranslation();
  const [addedTasks, setAddedTasks] = useState<Set<string>>(new Set());
  const [addingTask, setAddingTask] = useState<string | null>(null);
  const [settingStone, setSettingStone] = useState<number | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const [chatMessages, setChatMessages] = useState<{ role: "user" | "maya"; text: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);

  // Áreas ainda sem nenhuma tarefa nesta semana
  const emptyAreas = useMemo(
    () => LIFE_AREAS.filter((a) => !areasWithTasks.includes(a)),
    [areasWithTasks],
  );

  const hasData = companionData !== null;

  const handleAddTask = useCallback(
    async (title: string, area: string) => {
      const key = `${area}:${title}`;
      if (addedTasks.has(key)) return;
      setAddingTask(key);
      const ok = await onAddTask(title, area);
      if (ok) setAddedTasks((prev) => new Set(prev).add(key));
      setAddingTask(null);
    },
    [onAddTask, addedTasks],
  );

  const handleSetStone = useCallback(
    async (rank: number, text: string) => {
      setSettingStone(rank);
      await onSetStone(rank, text);
      setSettingStone(null);
    },
    [onSetStone],
  );

  const handleApplyAll = useCallback(async () => {
    if (applyingAll) return;
    setApplyingAll(true);
    const ok = await onApplyAll();
    if (ok) {
      const all = companionData?.areaSuggestions?.flatMap((a) =>
        (a.suggestedTasks || []).map((st) => `${a.area}:${st.title}`)
      ) || [];
      setAddedTasks((prev) => new Set([...prev, ...all]));
    }
    setApplyingAll(false);
  }, [applyingAll, onApplyAll, companionData]);

  const handleSendChat = useCallback(async () => {
    const text = chatInput.trim();
    if (!text || chatSending) return;
    const history = chatMessages.map((m) => ({
      role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
      content: m.text,
    }));
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", text }]);
    setChatSending(true);
    const reply = await onSendMessage(text, history);
    setChatMessages((prev) => [...prev, { role: "maya", text: reply || t("plc_erro_resposta") }]);
    setChatSending(false);
  }, [chatInput, chatSending, chatMessages, onSendMessage, t]);

  // ── Render: analisando (auto-disparada ao entrar no modo Planejar) ──
  if (loading) {
    return (
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 20 }}>
          <MayaAvatar state="processing" size={160} />
          <p style={{ margin: "16px 0 0", fontSize: 14, fontWeight: 600, color: "#A78BFA", textAlign: "center" }}>
            {firstName ? t("plc_analisando_nome", { name: firstName }) : t("plc_analisando")}
          </p>
          <p style={{ margin: "6px 0 0", fontSize: 12, color: "#6a657a", textAlign: "center", maxWidth: 280 }}>
            {t("plc_cruzando")}
          </p>
        </div>
        <SkeletonCards />
      </div>
    );
  }

  // ── Render: fallback (erro) ────────────────────────────────────────
  if (!hasData) {
    return (
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 20 }}>
          <MayaAvatar state="hero" size={160} />
          <p style={{ margin: "12px 0 6px", fontSize: 16, fontWeight: 700, color: "#e0d6ff", textAlign: "center" }}>
            {firstName ? t("plc_vamos_planejar_nome", { name: firstName }) : t("plc_vamos_planejar")}
          </p>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "#9e96b5", textAlign: "center", maxWidth: 320, lineHeight: 1.5 }}>
            {t("plc_erro_tentar_novamente")}
          </p>
          <button type="button" onClick={onRequestCompanion} style={primaryBtn}>
            <Compass size={18} />
            {t("plc_analise_plano")}
          </button>
        </div>
      </div>
    );
  }

  const suggestedTaskCount = companionData.areaSuggestions?.reduce(
    (sum, a) => sum + (a.suggestedTasks?.length || 0), 0,
  ) || 0;
  const hasSuggestions = (companionData.suggestedStones?.length || 0) > 0 || suggestedTaskCount > 0;
  const allTaskKeys = companionData.areaSuggestions?.flatMap((a) =>
    (a.suggestedTasks || []).map((st) => `${a.area}:${st.title}`)
  ) || [];
  const allTasksAdded = allTaskKeys.length > 0 && allTaskKeys.every((k) => addedTasks.has(k));

  // ── Render: sessão guiada (fluxo linear) ───────────────────────────
  return (
    <div style={{ marginBottom: 20 }}>
      {/* Maya header + saudação */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 8 }}>
        <div style={{ position: "relative" }}>
          <MayaAvatar state="hero" size={120} />
          <div
            style={{
              position: "absolute", top: "50%", left: "50%",
              transform: "translate(-50%, -50%)", width: 160, height: 160,
              borderRadius: "50%", pointerEvents: "none",
              background: "radial-gradient(circle, rgba(124,92,255,0.12) 0%, transparent 65%)",
            }}
          />
        </div>
        {companionData.greeting && (
          <p style={{ margin: "12px 0 0", fontSize: 16, fontWeight: 700, color: "#e0d6ff", textAlign: "center", maxWidth: 360, lineHeight: 1.4 }}>
            {companionData.greeting}
          </p>
        )}
      </div>

      {/* Análise estratégica */}
      {companionData.strategicFeedback && (
        <div style={{
          background: "linear-gradient(135deg, rgba(124,92,255,0.06) 0%, rgba(94,234,212,0.04) 100%)",
          borderRadius: 16, border: "1px solid rgba(124,92,255,0.1)", padding: "14px 16px", marginBottom: 16,
        }}>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <span style={{ fontSize: 16, flexShrink: 0, marginTop: 1 }}>🧠</span>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: "#d0c8e8", lineHeight: 1.55 }}>
              {companionData.strategicFeedback}
            </p>
          </div>
        </div>
      )}

      {/* Padrões identificados */}
      {companionData.patterns && companionData.patterns.length > 0 && (
        <div style={{
          background: "rgba(94,234,212,0.05)", borderRadius: 16,
          border: "1px solid rgba(94,234,212,0.12)", padding: "14px 16px", marginBottom: 16,
        }}>
          <p style={{ ...sectionLabel, color: "#5EEAD4" }}>📊 {t("plc_padroes")}</p>
          <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
            {companionData.patterns.map((p, i) => (
              <li key={i} style={{ fontSize: 12.5, color: "#d0c8e8", lineHeight: 1.5 }}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Áreas ainda vazias */}
      {emptyAreas.length > 0 && (
        <div style={{
          background: "rgba(255,159,67,0.06)", borderRadius: 14,
          border: "1px solid rgba(255,159,67,0.15)", padding: "12px 14px", marginBottom: 16,
        }}>
          <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, color: "#FF9F43" }}>
            {emptyAreas.length === 1
              ? `⚠️ ${t("plc_uma_area_sem")}`
              : `⚠️ ${t("plc_areas_sem", { count: String(emptyAreas.length) })}`}
          </p>
          <p style={{ margin: 0, fontSize: 12, color: "#9e96b5", lineHeight: 1.45 }}>
            {emptyAreas.map((a) => `${AREA_CONFIG[a as keyof typeof AREA_CONFIG]?.emoji || "•"} ${t(AREA_CONFIG[a as keyof typeof AREA_CONFIG]?.labelKey) || a}`).join(", ")}
          </p>
        </div>
      )}

      {/* Ação principal: montar o plano inteiro de uma vez */}
      {hasSuggestions && !allTasksAdded && (
        <button type="button" onClick={handleApplyAll} disabled={applyingAll}
          style={{ ...primaryBtn, width: "100%", marginBottom: 16 }}>
          {applyingAll ? (
            <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
          ) : (
            <Compass size={16} />
          )}
          {applyingAll ? t("plc_montando") : t("plc_montar_plano")}
        </button>
      )}

      {/* Pedras da semana */}
      <div style={{ marginBottom: 16 }}>
        <p style={sectionLabel}>💎 {t("plc_pedras")}</p>
        <StonesTab companionData={companionData} stones={stones} settingStone={settingStone} onSetStone={handleSetStone} />
      </div>

      {/* Tarefas sugeridas (agrupadas por área, adição com um toque) */}
      {suggestedTaskCount > 0 && (
        <div style={{ marginBottom: 16 }}>
          <p style={sectionLabel}>📋 {t("plc_sugestoes_maya")}</p>
          <SuggestedTasksFlat
            areaSuggestions={companionData.areaSuggestions || []}
            addedTasks={addedTasks}
            addingTask={addingTask}
            onAddTask={handleAddTask}
          />
        </div>
      )}

      {/* Responder à Maya */}
      <div style={{ marginBottom: 16 }}>
        {chatMessages.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
            {chatMessages.map((m, i) => (
              <div key={i} style={{
                alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "85%",
                background: m.role === "user" ? "rgba(124,92,255,0.16)" : "#151520",
                border: m.role === "user" ? "1px solid rgba(124,92,255,0.25)" : "1px solid rgba(167,139,250,0.1)",
                borderRadius: 14, padding: "10px 12px",
              }}>
                <p style={{ margin: 0, fontSize: 12.5, color: m.role === "user" ? "#e0d6ff" : "#d0c8e8", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                  {m.text}
                </p>
              </div>
            ))}
            {chatSending && (
              <div style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6, color: "#6a657a", fontSize: 12 }}>
                <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
                {t("plc_escrevendo")}
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSendChat(); } }}
            placeholder={t("plc_responda")}
            style={{
              flex: 1, minWidth: 0, padding: "11px 14px", borderRadius: 12,
              border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10",
              color: "#e0d6ff", fontSize: 13, fontFamily: "inherit", outline: "none",
            }}
          />
          <button type="button" onClick={handleSendChat} disabled={chatSending || !chatInput.trim()}
            style={{
              padding: "10px 14px", borderRadius: 12, border: 0, background: "#7C5CFF",
              color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              whiteSpace: "nowrap", opacity: chatSending || !chatInput.trim() ? 0.5 : 1,
            }}>
            <Send size={15} />
          </button>
        </div>
      </div>

      {/* Reanalisar */}
      <div style={{ textAlign: "center", marginTop: 20, marginBottom: 8 }}>
        <button type="button" onClick={onRequestCompanion} disabled={loading}
          style={{
            display: "inline-flex", alignItems: "center", gap: 6, padding: "10px 22px",
            borderRadius: 12, border: "1px solid rgba(124,92,255,0.2)",
            background: "rgba(124,92,255,0.04)", color: "#A78BFA", fontSize: 12, fontWeight: 600,
            cursor: loading ? "not-allowed" : "pointer", fontFamily: "inherit",
            opacity: loading ? 0.5 : 1, transition: "all .15s ease",
          }}>
          <Send size={14} />
          {t("plc_revise_plano")}
        </button>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────

// ── Loading skeleton ────────────────────────────────────────────────────

function SkeletonCards() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ background: "#151520", borderRadius: 16, border: "1px solid rgba(167,139,250,0.06)", padding: "14px 16px" }}>
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ width: 18, height: 18, borderRadius: "50%", background: "rgba(124,92,255,0.1)", flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ height: 8, width: "100%", borderRadius: 4, background: "rgba(167,139,250,0.06)", marginBottom: 6 }} />
            <div style={{ height: 8, width: "80%", borderRadius: 4, background: "rgba(167,139,250,0.06)", marginBottom: 6 }} />
            <div style={{ height: 8, width: "60%", borderRadius: 4, background: "rgba(167,139,250,0.06)" }} />
          </div>
        </div>
      </div>
      {[1, 2, 3].map((i) => (
        <div key={i} style={{ background: "#151520", borderRadius: 16, border: "1px solid rgba(167,139,250,0.06)", padding: "14px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <div style={{ width: 24, height: 24, borderRadius: 8, background: "rgba(167,139,250,0.08)" }} />
            <div style={{ height: 10, width: 80, borderRadius: 5, background: "rgba(167,139,250,0.08)" }} />
          </div>
          <div style={{ height: 8, width: "90%", borderRadius: 4, background: "rgba(167,139,250,0.05)", marginBottom: 6 }} />
          <div style={{ height: 8, width: "65%", borderRadius: 4, background: "rgba(167,139,250,0.05)" }} />
        </div>
      ))}
    </div>
  );
}

// ── Pedras ───────────────────────────────────────────────────────────────

function StonesTab({
  companionData,
  stones,
  settingStone,
  onSetStone,
}: {
  companionData: PlanningCompanionResponse | null;
  stones: (string | null | undefined)[];
  settingStone: number | null;
  onSetStone: (rank: number, text: string) => void;
}) {
  const { t } = useTranslation();
  const suggestions = companionData?.suggestedStones || [];

  const suggestionMap = useMemo(() => {
    const map: Record<number, PlanningStoneSuggestion> = {};
    suggestions.forEach((s: PlanningStoneSuggestion) => {
      map[s.rank] = s;
    });
    return map;
  }, [suggestions]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {[0, 1, 2].map((i) => {
        const rank = i + 1;
        const currentText = stones[i] || null;
        const suggestion = suggestionMap[rank];
        const isSetting = settingStone === rank;

        return (
          <div key={rank} style={{
            background: "linear-gradient(135deg, #1a1530 0%, rgba(124,92,255,0.06) 100%)",
            borderRadius: 18, border: `1px solid ${STONE_COLORS[i]}22`,
            padding: "16px", position: "relative", overflow: "hidden",
          }}>
            <div style={{
              position: "absolute", top: 10, right: 14, fontSize: 32, fontWeight: 800,
              color: STONE_COLORS[i], opacity: 0.2, fontFamily: "monospace", lineHeight: 1,
            }}>
              {STONE_LABELS[i]}
            </div>

            <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
              <span style={{ fontSize: 26, flexShrink: 0 }}>{STONE_EMOJIS[i]}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: "0 0 2px", fontSize: 10, fontWeight: 700, color: "#6a657a", letterSpacing: ".06em", textTransform: "uppercase" }}>
                  {t("plan_pedra", { rank: STONE_LABELS[i] })}
                </p>
                {currentText ? (
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "#e0d6ff", lineHeight: 1.3 }}>
                    {currentText}
                  </p>
                ) : (
                  <p style={{ margin: 0, fontSize: 13, color: "#5a5470", fontStyle: "italic" }}>
                    {t("plc_nao_definida")}
                  </p>
                )}
              </div>
            </div>

            {suggestion && (
              <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 12, background: "rgba(124,92,255,0.08)", border: "1px solid rgba(124,92,255,0.1)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                  <span style={{ fontSize: 12 }}>🧠</span>
                  <span style={{ fontSize: 10, fontWeight: 600, color: "#A78BFA" }}>
                    {t("plc_maya_sugere")}
                  </span>
                </div>
                <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 600, color: "#e0d6ff", lineHeight: 1.4 }}>
                  {suggestion.text}
                </p>
                <p style={{ margin: "0 0 8px", fontSize: 11, color: "#6a657a", lineHeight: 1.4 }}>
                  {suggestion.rationale}
                </p>
                <button type="button" onClick={() => onSetStone(rank, suggestion.text)} disabled={isSetting}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 4, padding: "6px 14px",
                    borderRadius: 10, border: 0, background: isSetting ? "rgba(124,92,255,0.3)" : "rgba(124,92,255,0.15)",
                    color: "#A78BFA", fontSize: 11, fontWeight: 700, cursor: isSetting ? "not-allowed" : "pointer",
                    fontFamily: "inherit", transition: "all .15s ease",
                  }}>
                  {isSetting ? (
                    <>
                      <Loader2 size={11} style={{ animation: "spin 1s linear infinite" }} />
                      {t("plc_definindo")}
                    </>
                  ) : currentText ? (
                    <>
                      <Send size={11} />
                      {t("plc_substituir_pedra")}
                    </>
                  ) : (
                    <>
                      <Plus size={11} />
                      {t("plc_usar_pedra")}
                    </>
                  )}
                </button>
              </div>
            )}

            {!suggestion && !currentText && (
              <p style={{ margin: "12px 0 0", fontSize: 11, color: "#5a5470" }}>
                {t("plc_defina_foco")}
              </p>
            )}

            {!suggestion && currentText && (
              <p style={{ margin: "10px 0 0", fontSize: 10, color: "#5a5470" }}>
                {t("plc_pedra_definida_ok")}
              </p>
            )}
          </div>
        );
      })}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ── Tarefas sugeridas (agrupadas por área) ───────────────────────────────

function SuggestedTasksFlat({
  areaSuggestions,
  addedTasks,
  addingTask,
  onAddTask,
}: {
  areaSuggestions: AreaSuggestion[];
  addedTasks: Set<string>;
  addingTask: string | null;
  onAddTask: (title: string, area: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {areaSuggestions.filter((a) => a.suggestedTasks?.length).map((a) => {
        const emoji = AREA_CONFIG[a.area as keyof typeof AREA_CONFIG]?.emoji || "•";
        return (
          <div key={a.area} style={{
            background: "#151520", borderRadius: 16,
            border: "1px solid rgba(167,139,250,0.08)", padding: "12px 14px",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: a.message ? 6 : 4 }}>
              <span style={{ fontSize: 16 }}>{emoji}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: "#e0d6ff" }}>
                {a.areaLabel || t(AREA_CONFIG[a.area as keyof typeof AREA_CONFIG]?.labelKey) || a.area}
              </span>
            </div>
            {a.message && (
              <p style={{ margin: "0 0 8px", fontSize: 11, color: "#9e96b5", lineHeight: 1.45 }}>{a.message}</p>
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              {a.suggestedTasks.map((st: SuggestedTask, i: number) => {
                const key = `${a.area}:${st.title}`;
                const alreadyAdded = addedTasks.has(key);
                const isAdding = addingTask === key;
                return (
                  <div key={i} style={{
                    display: "flex", alignItems: "center", gap: 8, padding: "8px 0",
                    borderTop: i > 0 ? "1px solid rgba(167,139,250,0.04)" : "none",
                  }}>
                    <span style={{
                      width: 6, height: 6, borderRadius: "50%",
                      background: st.taskType === "crescimento" ? "#5EEAD4" : "#A78BFA",
                      flexShrink: 0,
                    }} />
                    <span style={{ flex: 1, fontSize: 12, fontWeight: 500, color: "#e0d6ff" }}>
                      {st.title}
                    </span>
                    <span style={{
                      fontSize: 8, fontWeight: 700, padding: "2px 6px", borderRadius: 9999, flexShrink: 0,
                      color: st.taskType === "crescimento" ? "#5EEAD4" : "#A78BFA",
                      background: st.taskType === "crescimento" ? "rgba(94,234,212,0.1)" : "rgba(124,92,255,0.1)",
                    }}>
                      {st.taskType === "crescimento" ? t("plan_crescer") : t("plan_habito")}
                    </span>
                    <button type="button" onClick={() => onAddTask(st.title, a.area)}
                      disabled={alreadyAdded || isAdding}
                      style={{
                        width: 28, height: 28, borderRadius: "50%", border: 0,
                        background: alreadyAdded ? "rgba(94,234,212,0.15)" : "rgba(124,92,255,0.12)",
                        color: alreadyAdded ? "#5EEAD4" : "#A78BFA",
                        cursor: alreadyAdded ? "default" : "pointer",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0, transition: "all .15s ease",
                      }}>
                      {alreadyAdded ? <Check size={12} /> : isAdding ? (
                        <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                      ) : (
                        <Plus size={12} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
