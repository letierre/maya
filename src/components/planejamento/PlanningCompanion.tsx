"use client";

import { useState, useMemo, useCallback, useEffect, useRef, type CSSProperties } from "react";
import {
  Send, Plus, Check, Loader2, Compass, Pencil, Camera, ChevronDown,
  MessageCircle, X,
} from "lucide-react";
import { MayaAvatar } from "@/components/MayaAvatar";
import { AREA_CONFIG, AREA_ICON_IMAGES, LIFE_AREAS } from "@/lib/planejamento-constants";
import { photoUrl } from "@/lib/photo-storage";
import { useTranslation } from "@/lib/useTranslation";
import { useViewportHeight } from "@/hooks/useViewportHeight";
import type {
  PlanningCompanionResponse,
  SuggestedTask,
  PlanningStoneSuggestion,
  AreaSuggestion,
} from "@/types";

const STONE_COLORS = ["#F5B301", "#BCC6D0", "#CD7F32"];
const STONE_EMOJIS = ["🥇", "🥈", "🥉"];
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

interface ExistingTask {
  id: string;
  title: string;
  status: string;
  kind: "plan" | "agenda";
}

interface PlanningCompanionProps {
  companionData: PlanningCompanionResponse | null;
  loading: boolean;
  firstName: string;
  stones: (string | null | undefined)[];
  areasWithTasks: string[];
  existingTasksByArea: (area: string) => ExistingTask[];
  areaPhotos: Record<string, string>;
  weekLabel?: string;
  weekRelative?: string;
  onRequestCompanion: () => void;
  onSuggestArea: (area: string) => Promise<AreaSuggestion | null>;
  onSendMessage: (text: string, history: { role: "user" | "assistant"; content: string }[]) => Promise<string>;
  onAddTask: (title: string, area: string, dayOfWeek?: number) => Promise<boolean>;
  onSetStone: (rank: number, text: string, area?: string) => Promise<void>;
  onEditStone: (rank: number, prefill?: string) => void;
  onEditTask: (task: any) => void;
  onOpenAddTask: (area?: string) => void;
  onApplyAll: () => Promise<boolean>;
  onUploadAreaPhoto: (area: string, file: File) => Promise<void>;
  onRemoveAreaPhoto: (area: string) => Promise<void>;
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
  existingTasksByArea,
  areaPhotos,
  weekLabel,
  weekRelative,
  onRequestCompanion,
  onSendMessage,
  onAddTask,
  onSetStone,
  onEditStone,
  onApplyAll,
  onUploadAreaPhoto,
  onRemoveAreaPhoto,
}: PlanningCompanionProps) {
  const { t } = useTranslation();
  const [addedTasks, setAddedTasks] = useState<Set<string>>(new Set());
  const [addingTask, setAddingTask] = useState<string | null>(null);
  const [settingStone, setSettingStone] = useState<number | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const [chatMessages, setChatMessages] = useState<{ role: "user" | "maya"; text: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [collapsedFeedback, setCollapsedFeedback] = useState(false);
  const [collapsedPatterns, setCollapsedPatterns] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Altura visível do viewport (encolhe quando o teclado abre). Como o painel é
  // um `position: fixed` ancorado embaixo, ele não acompanha o teclado sozinho —
  // por isso, quando o teclado abre, o painel sobe `keyboardHeight` e passa a
  // encostar em cima do teclado (gap de 8px) em vez de ficar atrás dele.
  const { viewportH, keyboardOpen, keyboardHeight } = useViewportHeight();
  const measured = viewportH > 200;
  const chatBottom = keyboardOpen && measured ? keyboardHeight + 8 : 148;
  const chatMaxHeight = measured ? viewportH - (keyboardOpen ? 24 : 164) : undefined;

  // Mantém o scroll no fim da conversa (nova mensagem / abrir painel)
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatMessages, chatSending, chatOpen]);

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
    async (rank: number, text: string, area?: string) => {
      setSettingStone(rank);
      await onSetStone(rank, text, area);
      setSettingStone(null);
    },
    [onSetStone],
  );

  const handleApplyAll = useCallback(async () => {
    if (applyingAll) return;
    setApplyingAll(true);
    await onApplyAll();
    setApplyingAll(false);
  }, [applyingAll, onApplyAll]);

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
            {t("plc_analise_falhou")}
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

  // ── Render: sessão guiada (fluxo linear) ───────────────────────────
  return (
    <div style={{ marginBottom: 20 }}>
      {/* Indicador da semana que está sendo planejada */}
      {weekLabel && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#9e96b5", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#7C5CFF", animation: "pulseDot 1.6s ease-out infinite" }} />
            {t("plc_planejando")}
          </span>
          <span style={{ padding: "3px 10px", borderRadius: 9999, background: "rgba(124,92,255,0.12)", border: "1px solid rgba(124,92,255,0.25)", color: "#d0c8e8", fontSize: 11, fontWeight: 600 }}>
            {weekLabel}
          </span>
          {weekRelative && (
            <span style={{ padding: "2px 9px", borderRadius: 9999, background: "rgba(94,234,212,0.1)", color: "#5EEAD4", fontSize: 10, fontWeight: 700 }}>
              {weekRelative}
            </span>
          )}
        </div>
      )}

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

      {/* Análise estratégica (recolhível) */}
      {companionData.strategicFeedback && (
        <div style={{
          background: "linear-gradient(135deg, rgba(124,92,255,0.06) 0%, rgba(94,234,212,0.04) 100%)",
          borderRadius: 16, border: "1px solid rgba(124,92,255,0.1)", padding: "14px 16px", marginBottom: 16,
        }}>
          <div onClick={() => setCollapsedFeedback(v => !v)} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <p style={{ ...sectionLabel, margin: 0, flex: 1 }}>🧠 {t("plc_feedback_semanas")}</p>
            <ChevronDown size={16} style={{ color: "#6a657a", flexShrink: 0, transform: collapsedFeedback ? "rotate(-90deg)" : "none", transition: "transform .15s ease" }} />
          </div>
          {!collapsedFeedback && (
            <p style={{ margin: "10px 0 0", fontSize: 13, fontWeight: 500, color: "#d0c8e8", lineHeight: 1.55 }}>
              {companionData.strategicFeedback}
            </p>
          )}
        </div>
      )}

      {/* Padrões identificados (recolhível) */}
      {companionData.patterns && companionData.patterns.length > 0 && (
        <div style={{
          background: "rgba(94,234,212,0.05)", borderRadius: 16,
          border: "1px solid rgba(94,234,212,0.12)", padding: "14px 16px", marginBottom: 16,
        }}>
          <div onClick={() => setCollapsedPatterns(v => !v)} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <p style={{ ...sectionLabel, color: "#5EEAD4", margin: 0, flex: 1 }}>📊 {t("plc_padroes")}</p>
            <ChevronDown size={16} style={{ color: "#6a657a", flexShrink: 0, transform: collapsedPatterns ? "rotate(-90deg)" : "none", transition: "transform .15s ease" }} />
          </div>
          {!collapsedPatterns && (
            <ul style={{ margin: "10px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
              {companionData.patterns.map((p, i) => (
                <li key={i} style={{ fontSize: 12.5, color: "#d0c8e8", lineHeight: 1.5 }}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Áreas ainda vazias — só faz sentido depois que a semana já tem um plano */}
      {emptyAreas.length > 0 && areasWithTasks.length > 0 && (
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

      {/* Pedras da semana */}
      <div style={{ marginBottom: 16 }}>
        <p style={sectionLabel}>💎 {t("plc_pedras")} <span style={{ fontWeight: 500, opacity: 0.7 }}>({t("plc_sugestoes")})</span></p>
        <StonesTab companionData={companionData} stones={stones} settingStone={settingStone} onSetStone={handleSetStone} onEditStone={onEditStone} />
      </div>

      {/* Áreas — o que já está na semana (plano + agenda) + sugestões da Maya */}
      {(suggestedTaskCount > 0 || LIFE_AREAS.some((a) => existingTasksByArea(a).length > 0)) && (
        <div style={{ marginBottom: 16 }}>
          <p style={sectionLabel}>📋 {t("plc_areas")}</p>
          <AreasSection
            areaSuggestions={companionData.areaSuggestions || []}
            existingTasksByArea={existingTasksByArea}
            areaPhotos={areaPhotos}
            addedTasks={addedTasks}
            addingTask={addingTask}
            onAddTask={handleAddTask}
            onUploadAreaPhoto={onUploadAreaPhoto}
            onRemoveAreaPhoto={onRemoveAreaPhoto}
          />
        </div>
      )}

      {/* Ação principal: finalizar e ver o plano montado */}
      <button type="button" onClick={handleApplyAll} disabled={applyingAll}
        style={{ ...primaryBtn, width: "100%", marginBottom: 20 }}>
        {applyingAll ? (
          <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
        ) : (
          <Compass size={16} />
        )}
        {applyingAll ? t("plc_montando") : t("plc_montar_plano")}
      </button>

      {/* Backdrop do chat (some ao abrir; toque fecha) */}
      <div onClick={() => setChatOpen(false)} style={{
        position: "fixed", inset: 0, zIndex: 105,
        background: "rgba(0,0,0,0.5)",
        opacity: chatOpen ? 1 : 0,
        pointerEvents: chatOpen ? "auto" : "none",
        transition: "opacity .3s ease",
      }} />

      {/* Painel do chat da Maya estrategista — nasce do botão (direita) e sobe pra cima */}
      <div style={{
        position: "fixed", right: 20, bottom: chatBottom,
        width: "min(88vw, 400px)", zIndex: 110,
        maxHeight: chatMaxHeight ?? "70vh", minHeight: 200,
        background: "#151520", border: "1px solid rgba(167,139,250,0.15)", borderRadius: 18,
        boxShadow: chatOpen ? "0 12px 40px rgba(0,0,0,0.55)" : "none",
        transformOrigin: "bottom right",
        transform: chatOpen ? "translateX(0) scale(1)" : "translateX(56px) scale(0.92)",
        opacity: chatOpen ? 1 : 0,
        transition: "transform .32s cubic-bezier(.22,.9,.24,1), opacity .25s ease, bottom .18s ease",
        display: "flex", flexDirection: "column",
        overflow: "hidden",
        pointerEvents: chatOpen ? "auto" : "none",
      }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid rgba(167,139,250,0.1)" }}>
          <MayaAvatar state="hero" size={36} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#e0d6ff" }}>Maya</p>
            <p style={{ margin: 0, fontSize: 10, color: "#9e96b5" }}>{t("plc_estrategista")}</p>
          </div>
          <button type="button" onClick={() => setChatOpen(false)}
            style={{ background: "none", border: 0, color: "#9e96b5", cursor: "pointer", padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {/* Mensagens */}
        <div ref={chatScrollRef} style={{
          flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch",
          padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8,
        }}>
          {chatMessages.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: "#6a657a", lineHeight: 1.5, textAlign: "center", paddingTop: 20 }}>
              {t("plc_chat_vazio")}
            </p>
          ) : (
            chatMessages.map((m, i) => (
              <div key={i} style={{
                alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "85%",
                background: m.role === "user" ? "rgba(124,92,255,0.16)" : "#1a1530",
                border: m.role === "user" ? "1px solid rgba(124,92,255,0.25)" : "1px solid rgba(167,139,250,0.1)",
                borderRadius: 14, padding: "10px 12px",
              }}>
                <p style={{ margin: 0, fontSize: 12.5, color: m.role === "user" ? "#e0d6ff" : "#d0c8e8", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                  {m.text}
                </p>
              </div>
            ))
          )}
          {chatSending && (
            <div style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 6, color: "#6a657a", fontSize: 12 }}>
              <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
              {t("plc_escrevendo")}
            </div>
          )}
        </div>

        {/* Input */}
        <div style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid rgba(167,139,250,0.1)" }}>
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

      {/* Botão flutuante que abre/fecha o chat (era o "+") */}
      <button
        type="button"
        onClick={() => setChatOpen((v) => !v)}
        title={t("plc_responda")}
        style={{
          position: "fixed", bottom: 84, right: 20, zIndex: 120,
          width: 56, height: 56, borderRadius: "50%", border: 0, cursor: "pointer",
          background: "linear-gradient(135deg, #7C5CFF, #A78BFA)",
          display: "flex", alignItems: "center", justifyContent: "center",
          boxShadow: "0 4px 20px rgba(124,92,255,0.4)",
        }}
      >
        {chatOpen ? <X size={24} color="#fff" /> : <MessageCircle size={24} color="#fff" />}
      </button>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } } @keyframes pulseDot { 0% { box-shadow: 0 0 0 0 rgba(124,92,255,0.55); } 70% { box-shadow: 0 0 0 8px rgba(124,92,255,0); } 100% { box-shadow: 0 0 0 0 rgba(124,92,255,0); } }`}</style>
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
  onEditStone,
}: {
  companionData: PlanningCompanionResponse | null;
  stones: (string | null | undefined)[];
  settingStone: number | null;
  onSetStone: (rank: number, text: string, area?: string) => void;
  onEditStone: (rank: number, prefill?: string) => void;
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
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, alignItems: "stretch" }}>
      {[0, 1, 2].map((i) => {
        const rank = i + 1;
        const currentText = stones[i] || null;
        const suggestion = suggestionMap[rank];
        const isSetting = settingStone === rank;

        return (
          <div key={rank} style={{
            background: "linear-gradient(180deg, #1a1530 0%, rgba(124,92,255,0.06) 100%)",
            borderRadius: 16, border: `1px solid ${STONE_COLORS[i]}22`,
            padding: 12, display: "flex", flexDirection: "column", minHeight: 168,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 8 }}>
              <span style={{ fontSize: 15, lineHeight: 1 }}>{STONE_EMOJIS[i]}</span>
              <span style={{ fontSize: 9, fontWeight: 800, color: STONE_COLORS[i], fontFamily: "monospace" }}>
                {STONE_LABELS[i]}
              </span>
            </div>

            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, paddingBottom: 8 }}>
              {currentText ? (
                // Pedra já salva: fica bloqueada — mostra o que está definido, sem nova sugestão.
                <p style={{ margin: 0, fontSize: 11.5, fontWeight: 600, color: "#e0d6ff", lineHeight: 1.35, wordBreak: "break-word" }}>
                  {currentText}
                </p>
              ) : (
                <>
                  <p style={{
                    margin: 0, fontSize: 11.5, fontWeight: suggestion?.text ? 600 : 400,
                    color: suggestion?.text ? "#e0d6ff" : "#5a5470", lineHeight: 1.35,
                    fontStyle: suggestion?.text ? undefined : "italic",
                    wordBreak: "break-word",
                  }}>
                    {suggestion?.text || t("plc_nao_definida")}
                  </p>

                  {suggestion?.rationale && (
                    <p style={{ margin: "6px 0 0", fontSize: 9, color: "#6a657a", lineHeight: 1.35, wordBreak: "break-word" }}>
                      {suggestion.rationale}
                    </p>
                  )}
                </>
              )}
            </div>

            {currentText ? (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ flex: 1, fontSize: 9, fontWeight: 700, color: STONE_COLORS[i], display: "inline-flex", alignItems: "center", gap: 3 }}>
                  <Check size={11} /> {t("plc_definida")}
                </span>
                <button type="button" onClick={() => onEditStone(rank, currentText)} title={t("plan_editar")}
                  style={{
                    width: 30, height: 30, flexShrink: 0, borderRadius: 10,
                    border: "1px solid rgba(167,139,250,0.2)", background: "rgba(124,92,255,0.06)",
                    color: "#A78BFA", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                    fontFamily: "inherit",
                  }}>
                  <Pencil size={12} />
                </button>
              </div>
            ) : suggestion ? (
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" onClick={() => onSetStone(rank, suggestion.text, suggestion.area)} disabled={isSetting}
                  style={{
                    flex: 1, minWidth: 0, padding: "7px 4px", borderRadius: 10, border: 0,
                    background: isSetting ? "rgba(124,92,255,0.3)" : "rgba(124,92,255,0.14)",
                    color: "#A78BFA", fontSize: 10, fontWeight: 700, cursor: isSetting ? "not-allowed" : "pointer",
                    fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                  }}>
                  {isSetting ? (
                    <Loader2 size={10} style={{ animation: "spin 1s linear infinite" }} />
                  ) : (
                    <Plus size={10} />
                  )}
                  {isSetting ? t("plc_definindo") : t("plc_usar")}
                </button>
                <button type="button" onClick={() => onEditStone(rank, suggestion.text)} title={t("plan_editar")}
                  style={{
                    width: 30, height: 30, flexShrink: 0, borderRadius: 10,
                    border: "1px solid rgba(167,139,250,0.2)", background: "rgba(124,92,255,0.06)",
                    color: "#A78BFA", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                    fontFamily: "inherit",
                  }}>
                  <Pencil size={12} />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => onEditStone(rank)}
                style={{
                  width: "100%", padding: "7px 4px", borderRadius: 10,
                  border: "1px solid rgba(167,139,250,0.2)", background: "rgba(124,92,255,0.06)",
                  color: "#A78BFA", fontSize: 10, fontWeight: 700, cursor: "pointer",
                  fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                }}>
                <Pencil size={11} /> {t("plan_editar")}
              </button>
            )}
          </div>
        );
      })}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ── Áreas da semana (já planejado + sugestões + foto + nova tarefa) ──────

function AreaIcon({ area, size = 22 }: { area: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const src = AREA_ICON_IMAGES[area as keyof typeof AREA_ICON_IMAGES];
  const emoji = AREA_CONFIG[area as keyof typeof AREA_CONFIG]?.emoji || "•";
  if (!src || failed) {
    return (
      <span style={{ fontSize: size * 0.75, width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        {emoji}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      onError={() => setFailed(true)}
      style={{ width: size, height: size, objectFit: "contain", flexShrink: 0 }}
    />
  );
}

function AreasSection({
  areaSuggestions,
  existingTasksByArea,
  areaPhotos,
  addedTasks,
  addingTask,
  onAddTask,
  onUploadAreaPhoto,
  onRemoveAreaPhoto,
}: {
  areaSuggestions: AreaSuggestion[];
  existingTasksByArea: (area: string) => ExistingTask[];
  areaPhotos: Record<string, string>;
  addedTasks: Set<string>;
  addingTask: string | null;
  onAddTask: (title: string, area: string) => void;
  onUploadAreaPhoto: (area: string, file: File) => Promise<void>;
  onRemoveAreaPhoto: (area: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [customInput, setCustomInput] = useState<Record<string, string>>({});
  const [uploadingArea, setUploadingArea] = useState<string | null>(null);
  const [collapsedAreas, setCollapsedAreas] = useState<Set<string>>(new Set());

  const suggestionMap = useMemo(() => {
    const map: Record<string, AreaSuggestion> = {};
    areaSuggestions.forEach((a) => { map[a.area] = a; });
    return map;
  }, [areaSuggestions]);

  const displayAreas = useMemo(() => {
    const set = new Set<string>(areaSuggestions.map((a) => a.area));
    LIFE_AREAS.forEach((a) => { if ((existingTasksByArea(a) || []).length > 0) set.add(a); });
    return LIFE_AREAS.filter((a) => set.has(a));
  }, [areaSuggestions, existingTasksByArea]);

  const submitCustom = useCallback(async (area: string) => {
    const title = (customInput[area] || "").trim();
    if (!title) return;
    setCustomInput((prev) => ({ ...prev, [area]: "" }));
    await onAddTask(title, area);
  }, [customInput, onAddTask]);

  const handleFile = useCallback(async (area: string, file: File | null) => {
    if (!file) return;
    setUploadingArea(area);
    try {
      await onUploadAreaPhoto(area, file);
    } finally {
      setUploadingArea(null);
    }
  }, [onUploadAreaPhoto]);

  const toggleCollapse = useCallback((area: string) => {
    setCollapsedAreas((prev) => {
      const next = new Set(prev);
      if (next.has(area)) next.delete(area); else next.add(area);
      return next;
    });
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {displayAreas.map((area) => {
        const suggestion = suggestionMap[area];
        const existing = existingTasksByArea(area) || [];
        const photo = areaPhotos[area];
        const label = t(AREA_CONFIG[area as keyof typeof AREA_CONFIG]?.labelKey) || area;
        const isUploading = uploadingArea === area;
        const isCollapsed = collapsedAreas.has(area);
        const sugCount = suggestion?.suggestedTasks?.length || 0;

        return (
          <div key={area} style={{
            background: "#151520", borderRadius: 16,
            border: "1px solid rgba(167,139,250,0.08)", padding: "12px 14px",
          }}>
            {/* Header — sempre visível; clique recolhe/expande */}
            <div onClick={() => toggleCollapse(area)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
              <AreaIcon area={area} size={20} />
              <span style={{ fontSize: 13, fontWeight: 700, color: "#e0d6ff", flex: 1, minWidth: 0 }}>
                {label}
              </span>
              {isCollapsed && (
                <span style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {existing.length > 0 && (
                    <span style={{ padding: "2px 8px", borderRadius: 9999, background: "rgba(124,92,255,0.1)", color: "#A78BFA", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {existing.length} {t("plc_tarefas")}
                    </span>
                  )}
                  {sugCount > 0 && (
                    <span style={{ padding: "2px 8px", borderRadius: 9999, background: "rgba(94,234,212,0.1)", color: "#5EEAD4", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {sugCount} {t("plc_sugestoes")}
                    </span>
                  )}
                </span>
              )}
              <ChevronDown size={16} style={{ color: "#6a657a", flexShrink: 0, transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform .15s ease" }} />
            </div>

            {!isCollapsed && (
              <div style={{ marginTop: 10 }}>
                {/* Foto da área */}
                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
                  {photo ? (
                    <div style={{ position: "relative", flexShrink: 0 }}>
                      <img
                        src={photoUrl(photo) || undefined}
                        alt={label}
                        style={{ width: 42, height: 42, borderRadius: 10, objectFit: "cover", border: "1px solid rgba(167,139,250,0.2)", display: "block" }}
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveAreaPhoto(area)}
                        title={t("plc_remover_foto")}
                        style={{
                          position: "absolute", top: -6, right: -6, width: 16, height: 16,
                          borderRadius: "50%", border: 0, background: "#FF5C5C", color: "#fff",
                          fontSize: 9, lineHeight: 1, cursor: "pointer",
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}>
                        ✕
                      </button>
                    </div>
                  ) : (
                    <label style={{
                      display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 10px",
                      borderRadius: 10, border: "1px dashed rgba(167,139,250,0.25)",
                      background: "rgba(124,92,255,0.04)", color: "#A78BFA", fontSize: 10, fontWeight: 600,
                      cursor: "pointer", flexShrink: 0,
                    }}>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          e.currentTarget.value = "";
                          handleFile(area, f);
                        }}
                      />
                      {isUploading ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Camera size={13} />}
                      {t("plc_adicionar_foto")}
                    </label>
                  )}
                </div>

                {/* O que já está na semana (plano + agenda) */}
                {existing.length > 0 && (
                  <div style={{ marginBottom: suggestion ? 10 : 0 }}>
                    <p style={{ margin: "0 0 4px", fontSize: 9, fontWeight: 700, color: "#6a657a", textTransform: "uppercase", letterSpacing: ".06em" }}>
                      {t("plc_na_semana")}
                    </p>
                    <div style={{ display: "flex", flexDirection: "column" }}>
                      {existing.map((task) => {
                        const done = task.status === "concluida";
                        return (
                          <div key={task.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0" }}>
                            <span style={{
                              width: 6, height: 6, borderRadius: "50%", flexShrink: 0,
                              background: done ? "#22D18B" : "rgba(167,139,250,0.4)",
                            }} />
                            <span style={{ flex: 1, fontSize: 12, color: done ? "#5a5470" : "#c9c2e0", textDecoration: done ? "line-through" : "none" }}>
                              {task.title}
                            </span>
                            {task.kind === "agenda" && <span style={{ fontSize: 9, color: "#6a657a", flexShrink: 0 }}>🗓</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sugestões da Maya */}
                {suggestion && (suggestion.suggestedTasks?.length > 0) && (
                  <div>
                    {suggestion.message && (
                      <p style={{ margin: "0 0 6px", fontSize: 11, color: "#9e96b5", lineHeight: 1.45 }}>{suggestion.message}</p>
                    )}
                    <div style={{ display: "flex", flexDirection: "column" }}>
                      {suggestion.suggestedTasks.map((st: SuggestedTask, i: number) => {
                        const key = `${area}:${st.title}`;
                        const alreadyAdded = addedTasks.has(key);
                        const isAdding = addingTask === key;
                        return (
                          <div key={i} style={{
                            display: "flex", alignItems: "center", gap: 8, padding: "7px 0",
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
                            <button type="button" onClick={() => onAddTask(st.title, area)}
                              disabled={alreadyAdded || isAdding}
                              style={{
                                width: 26, height: 26, borderRadius: "50%", border: 0,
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
                )}

                {/* Nova tarefa própria */}
                <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                  <input
                    value={customInput[area] || ""}
                    onChange={(e) => setCustomInput((prev) => ({ ...prev, [area]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitCustom(area); } }}
                    placeholder={t("plc_escrever_tarefa")}
                    style={{
                      flex: 1, minWidth: 0, padding: "8px 10px", borderRadius: 10,
                      border: "1px solid rgba(167,139,250,0.15)", background: "#0B0B10",
                      color: "#e0d6ff", fontSize: 12, fontFamily: "inherit", outline: "none",
                    }}
                  />
                  <button type="button" onClick={() => submitCustom(area)} disabled={!(customInput[area] || "").trim()}
                    style={{
                      width: 32, height: 32, borderRadius: 10, border: 0, background: "#7C5CFF",
                      color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                      flexShrink: 0, opacity: (customInput[area] || "").trim() ? 1 : 0.5,
                    }}>
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
