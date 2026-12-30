"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { GoalArea, AreaVision } from "@/types";
import { useTranslation } from "@/lib/useTranslation";
import { AREA_CONFIG } from "@/lib/planejamento-constants";

const AREA_IDS = ["saude", "carreira", "financas", "relacionamentos", "desenvolvimento", "familia", "lazer", "espiritualidade"] as const;

type Step = 1 | 2 | 3;

export function GoalCreateSheet({ onClose, onCreated, initialArea, source, visions = [] }: {
  onClose: () => void;
  onCreated: () => void;
  initialArea?: GoalArea;
  source?: string;
  visions?: AreaVision[];
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>(1);
  const [title, setTitle] = useState("");
  const [area, setArea] = useState(initialArea ?? "saude");
  const isPresetArea = !!initialArea;
  const [why, setWhy] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [linkedVisionId, setLinkedVisionId] = useState("");
  const [guardianName, setGuardianName] = useState("");
  const [reward, setReward] = useState("");
  const [punishment, setPunishment] = useState("");
  const [firstStage, setFirstStage] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [newVisionDraft, setNewVisionDraft] = useState("");
  const [creatingVision, setCreatingVision] = useState(false);
  const [localVisions, setLocalVisions] = useState<AreaVision[]>([]);

  const areaLabel = t(AREA_CONFIG[area as keyof typeof AREA_CONFIG]?.labelKey) || area;
  const areaEmoji = AREA_CONFIG[area as keyof typeof AREA_CONFIG]?.emoji ?? "🎯";
  const visionsOfArea = [...visions, ...localVisions].filter((v) => v.area === area);

  const createVisionInline = async () => {
    if (!newVisionDraft.trim()) return;
    setCreatingVision(true);
    try {
      const res = await fetch("/api/area-visions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area, statement: newVisionDraft.trim() }),
      });
      if (res.ok) {
        const v = await res.json();
        setLocalVisions((prev) => [...prev, v]);
        setLinkedVisionId(v.id);
        setNewVisionDraft("");
      } else {
        toast.error(t("goal_erro_criar"));
      }
    } catch {
      toast.error(t("goal_erro_criar"));
    }
    setCreatingVision(false);
  };

  const save = async () => {
    if (!title.trim() || !firstStage.trim() || !linkedVisionId) return;
    setSaving(true);
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        area,
        year,
        linked_vision_id: linkedVisionId,
        description: "",
        why_it_matters: why.trim(),
        guardian_name: guardianName.trim() || null,
        reward: reward.trim() || null,
        punishment: punishment.trim() || null,
        target_date: targetDate || null,
        first_stage: firstStage.trim(),
        source: source || "metas",
      }),
    });
    if (res.ok) {
      toast.success(t("goal_criada"));
      onCreated();
      onClose();
    } else {
      toast.error(t("goal_erro_criar"));
    }
    setSaving(false);
  };

  const goNext = () => {
    if (step < 3) setStep((step + 1) as Step);
    else save();
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "max(40px, 8dvh) 20px 20px", overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
      <div style={{ width: "100%", maxWidth: 420, maxHeight: "85dvh", overflowY: "auto", background: "#151520", borderRadius: 24, padding: 24, border: "1px solid rgba(167,139,250,0.15)" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700, color: "#e0d6ff" }}>
          {step === 1 ? t("goal_nova_meta") : step === 2 ? t("meta_escolha_visao") : t("goal_compromisso")}
        </h2>
        <p style={{ margin: "0 0 20px", fontSize: 12, color: "#9e96b5" }}>
          {step === 1
            ? t("goal_o_que_conquistar")
            : step === 2 ? t("meta_norte") : t("goal_opcional_foco")}
        </p>

        {step === 1 && (
          <>
            {/* Pre-selected area chip */}
            {isPresetArea && (
              <div style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                padding: "5px 10px", borderRadius: 9999,
                background: "rgba(124,92,255,0.1)", border: "1px solid rgba(124,92,255,0.25)",
                marginBottom: 12,
              }}>
                <span style={{ fontSize: 14 }}>{areaEmoji}</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: "#A78BFA" }}>
                  {areaLabel}
                </span>
              </div>
            )}
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder={t("goal_titulo_meta")} autoFocus style={inputS} />
            {/* Show area grid only when not preset */}
            {!isPresetArea && (
              <>
                <p style={{ fontSize: 10, color: "#A78BFA", margin: "12px 0 6px", fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em" }}>{t("plan_area_vida")}</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
                  {AREA_IDS.map(a => (
                    <button key={a} type="button" onClick={() => setArea(a)}
                      style={{ padding: "10px 4px", borderRadius: 12, border: area === a ? "2px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)", background: area === a ? "rgba(124,92,255,0.1)" : "#0B0B10", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, fontFamily: "inherit" }}>
                      <span style={{ fontSize: 18 }}>{AREA_CONFIG[a].emoji}</span>
                      <span style={{ fontSize: 9, fontWeight: 600, color: area === a ? "#A78BFA" : "#9e96b5" }}>{t(AREA_CONFIG[a].shortLabelKey)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <textarea value={why} onChange={e => setWhy(e.target.value)} placeholder={t("goal_porque_importa")} rows={2} style={{ ...inputS, marginTop: 12, resize: "none", height: 60 }} />

            {/* Ano da meta */}
            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: 10, color: "#9e96b5", marginBottom: 6, display: "block" }}>{t("okr_ano")}</label>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button type="button" onClick={() => setYear((y) => y - 1)}
                  style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#A78BFA", fontSize: 20, cursor: "pointer", fontFamily: "inherit", lineHeight: 1 }}>−</button>
                <span style={{ flex: 1, textAlign: "center", fontSize: 20, fontWeight: 800, color: "#e0d6ff", fontFamily: "monospace" }}>{year}</span>
                <button type="button" onClick={() => setYear((y) => y + 1)}
                  style={{ width: 40, height: 40, borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#A78BFA", fontSize: 20, cursor: "pointer", fontFamily: "inherit", lineHeight: 1 }}>+</button>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: 10, color: "#9e96b5", marginBottom: 6, display: "block" }}>{t("ag_data_limite")}</label>
              <input type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)}
                style={{ ...inputS, minWidth: 0, WebkitAppearance: "none", appearance: "none" }} />
            </div>
          </>
        )}

        {step === 2 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <p style={{ margin: 0, fontSize: 11, color: "#9e96b5", lineHeight: 1.5 }}>
              {areaEmoji} <span style={{ color: "#e0d6ff", fontWeight: 600 }}>{areaLabel}</span>
            </p>

            {visionsOfArea.length === 0 ? (
              <div style={{ textAlign: "center", padding: "20px 12px", borderRadius: 14, border: "1px dashed rgba(167,139,250,0.25)", background: "rgba(124,92,255,0.04)" }}>
                <p style={{ margin: "0 0 12px", fontSize: 12, color: "#9e96b5", lineHeight: 1.5 }}>
                  {t("meta_sem_visao_area", { area: areaLabel })}
                </p>
                <textarea value={newVisionDraft} onChange={(e) => setNewVisionDraft(e.target.value)}
                  placeholder={t("meta_descreva_visao")} rows={3}
                  style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#e0d6ff", fontSize: 12, fontFamily: "inherit", outline: "none", resize: "vertical", lineHeight: 1.5, marginBottom: 10 }} />
                <button type="button" onClick={createVisionInline} disabled={creatingVision || !newVisionDraft.trim()}
                  style={{ padding: "10px 16px", borderRadius: 12, border: 0, background: "#7C5CFF", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: creatingVision || !newVisionDraft.trim() ? 0.5 : 1 }}>
                  🌳 {t("meta_escrever_visao_primeiro")}
                </button>
              </div>
            ) : (
              visionsOfArea.map((v) => {
                const selected = linkedVisionId === v.id;
                return (
                  <button key={v.id} type="button" onClick={() => setLinkedVisionId(v.id)}
                    style={{
                      padding: 12, borderRadius: 14, textAlign: "left", fontFamily: "inherit",
                      border: selected ? "2px solid #7C5CFF" : "1px solid rgba(167,139,250,0.15)",
                      background: selected ? "rgba(124,92,255,0.08)" : "#0B0B10", cursor: "pointer",
                    }}>
                    <span style={{ display: "block", fontSize: 12, color: "#c9c2e0", lineHeight: 1.45 }}>
                      “{v.statement}”
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}

        {step === 3 && (
          <>
            <input value={firstStage} onChange={e => setFirstStage(e.target.value)} placeholder={t("goal_primeira_etapa")} autoFocus style={inputS} />
            <p style={{ fontSize: 10, color: "#9e96b5", margin: "14px 0 10px" }}>{t("goal_opcional_compromisso")}</p>
            <input value={guardianName} onChange={e => setGuardianName(e.target.value)} placeholder={t("goal_guardiao")} style={{ ...inputS, marginBottom: 8 }} />
            <input value={reward} onChange={e => setReward(e.target.value)} placeholder={t("goal_recompensa")} style={{ ...inputS, marginBottom: 8 }} />
            <input value={punishment} onChange={e => setPunishment(e.target.value)} placeholder={t("goal_punicao")} style={inputS} />
          </>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          <button type="button" onClick={step === 1 ? onClose : () => setStep((step - 1) as Step)}
            style={{ flex: 1, padding: 14, borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
            {step === 1 ? t("cancelar") : t("voltar")}
          </button>
          <button type="button" onClick={goNext}
            disabled={saving || (step === 2 && !linkedVisionId) || (step === 3 && !firstStage.trim())}
            style={{
              flex: 2, padding: 14, borderRadius: 14, border: 0, background: "#7C5CFF", color: "#fff",
              fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              opacity: saving || (step === 2 && !linkedVisionId) || (step === 3 && !firstStage.trim()) ? 0.5 : 1,
            }}>
            {step === 3 ? (saving ? t("goal_criando") : t("goal_criar_meta")) : t("goal_continuar")}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputS: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "12px 14px",
  borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)",
  background: "#0B0B10", color: "#e0d6ff", fontSize: 14,
  fontFamily: "inherit", outline: "none",
};
