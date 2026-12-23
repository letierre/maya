"use client";
import { getLocale } from "@/lib/language";


import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTranslation } from "@/lib/useTranslation";
import { ArrowLeft, Plus, X, Camera, MoreHorizontal } from "lucide-react";
import type { DiaryEntry } from "@/types";
import { photoUrl, compressImage, uploadToCloud } from "@/lib/photo-storage";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { buildSingleEntryMarkdown, downloadTextFile } from "@/lib/diary-export";

const MOODS = [
  { value: 1, emoji: "😔", key: "muito_mal" },
  { value: 2, emoji: "😕", key: "mal" },
  { value: 3, emoji: "😐", key: "normal" },
  { value: 4, emoji: "🙂", key: "bem" },
  { value: 5, emoji: "😊", key: "muito_bem" },
];

function formatDisplayDate(dateStr: string): string {
  return new Date(dateStr + "T12:00:00").toLocaleDateString(getLocale(), {
    weekday: "long", day: "numeric", month: "long",
  });
}

function formatDisplayDateFull(dateStr: string): string {
  return new Date(dateStr + "T12:00:00").toLocaleDateString(getLocale(), {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
}

function formatTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" });
}

export default function DiarioEntryPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const { t } = useTranslation();

  const [entry, setEntry] = useState<DiaryEntry | null>(null);
  const [entryDate, setEntryDate] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mood, setMood] = useState<number | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [pinVerified, setPinVerified] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const contentEditRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/diary?id=${id}`)
      .then((r) => r.json())
      .then((data) => {
        if (data && data.id) {
          setEntry(data);
          setEntryDate(data.date || "");
          setTitle(data.title || "");
          setContent(data.content || "");
          setMood(data.mood ?? null);
          setPhotos(data.photos || []);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  // Populate contentEditable with HTML when entering edit mode
  useEffect(() => {
    if (editing && contentEditRef.current) {
      contentEditRef.current.innerHTML = content || "";
    }
  }, [editing]);

  const handleSave = async () => {
    if (!content.trim()) { toast.error(t("escreva_algo")); return; }
    setSaving(true);
    const res = await fetch("/api/diary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, date: entryDate, title: title.trim(), content: content.trim(), mood, photos }),
    });
    if (!res.ok) { toast.error(t("erro_salvar_entrada")); setSaving(false); return; }
    toast.success(t("entrada_atualizada"));
    setEditing(false); setSaving(false);
    setEntry((prev) => prev ? { ...prev, date: entryDate, title: title.trim(), content: content.trim(), mood } : prev);
  };

  const handleDelete = async () => {
    setDeleting(true);
    const res = await fetch(`/api/diary/${id}`, { method: "DELETE" });
    if (!res.ok) { toast.error(t("erro_deletar")); setDeleting(false); return; }
    toast.success(t("entrada_deletada"));
    router.push("/diario"); router.refresh();
  };

  const handleCopy = async () => {
    const text = [
      entry ? formatDisplayDateFull(entry.date) : "",
      entry?.title,
      entry?.content?.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&#8203;/g, ""),
    ].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("dj_copiada"));
    } catch {
      toast.error(t("dj_erro_salvar_tente"));
    }
    setMenuOpen(false);
  };

  const handleExport = () => {
    if (!entry) return;
    const markdown = buildSingleEntryMarkdown(entry);
    const slug = (entry.title || entry.date).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "registro";
    downloadTextFile(`${entry.date}-${slug}.md`, markdown);
    toast.success(t("dj_registro_exportado"));
    setMenuOpen(false);
  };

  const openDatePicker = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if ("showPicker" in el && typeof el.showPicker === "function") {
      el.showPicker();
    } else {
      el.click();
    }
  };

  const handlePhotoAdd = useCallback(async (file: File) => {
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      const path = await uploadToCloud(compressed, "diary");
      setPhotos((prev) => [...prev, path]);
    } catch { toast.error(t("dj_erro_processar_imagem")); }
    setUploading(false);
  }, []);

  const removePhoto = (idx: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  };

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100dvh", background: "#0F0F14" }}>
        <p style={{ color: "#9e96b5" }}>{t("carregando")}</p>
      </div>
    );
  }

  if (!entry) {
    return (
      <div style={{ minHeight: "100dvh", background: "#0F0F14", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 20 }}>
        <div style={{ fontSize: 40 }}>📔</div>
        <p style={{ color: "#9e96b5" }}>{t("entrada_nao_encontrada")}</p>
        <Button onClick={() => router.push("/diario")} style={{ borderRadius: 12, background: "#7C5CFF" }}>{t("voltar_diario")}</Button>
      </div>
    );
  }

  const diaryPin = () => { try { return localStorage.getItem("diary_pin") || ""; } catch { return ""; } };
  const needsPin = entry.locked && !pinVerified;
  if (needsPin) {
    return (
      <div style={{ minHeight: "100dvh", background: "#0F0F14", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 20 }}>
        <span style={{ fontSize: 48 }}>🔒</span>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#e0d6ff" }}>{t("dj_registro_privado")}</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#9e96b5" }}>{t("dj_digite_pin_acessar")}</p>
        <input type="password" maxLength={4} inputMode="numeric" pattern="[0-9]*" autoFocus
          value={pinInput} onChange={e => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
          onKeyDown={e => {
            if (e.key === "Enter" && pinInput.length === 4) {
              if (pinInput === diaryPin()) setPinVerified(true);
              else { setPinInput(""); toast.error(t("dj_pin_incorreto")); }
            }
          }}
          style={{ width: 120, padding: "12px 16px", borderRadius: 12, border: "1px solid rgba(167,139,250,0.3)", background: "#1a1530", color: "#e0d6ff", fontSize: 24, textAlign: "center", fontFamily: "monospace", letterSpacing: 8, outline: "none" }} />
        <div style={{ display: "flex", gap: 10 }}>
          <Button onClick={() => router.push("/diario")}
            style={{ borderRadius: 12, background: "transparent", border: "1px solid rgba(167,139,250,0.2)", color: "#9e96b5" }}>{t("voltar_diario")}</Button>
          <Button onClick={() => {
            if (pinInput === diaryPin()) setPinVerified(true);
            else { setPinInput(""); toast.error(t("dj_pin_incorreto")); }
          }} disabled={pinInput.length !== 4}
            style={{ borderRadius: 12, background: pinInput.length === 4 ? "#7C5CFF" : "#1e1840", color: "#fff" }}>
            {t("dj_entrar")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100dvh", background: "#0F0F14", paddingBottom: 100 }}>
      <div style={{ maxWidth: 480, margin: "0 auto", padding: "0 20px" }}>

        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "28px 0 20px", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <button type="button" onClick={() => router.push("/diario")}
              style={{
                width: 36, height: 36, borderRadius: "50%", flexShrink: 0,
                background: "#1a1530", border: "1px solid rgba(167,139,250,0.2)",
                display: "flex", alignItems: "center", justifyContent: "center",
                cursor: "pointer", color: "#A78BFA",
              }}>
              <ArrowLeft size={18} />
            </button>
            {editing ? (
              <div style={{ position: "relative", minWidth: 0 }}>
                <button type="button" onClick={openDatePicker}
                  style={{ background: "none", border: 0, cursor: "pointer", padding: 0, fontFamily: "inherit", display: "block", maxWidth: "100%" }}>
                  <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#e0d6ff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{formatDisplayDate(entryDate)}</h1>
                  {formatTime(entry.created_at || entry.updated_at) && (
                    <span style={{ display: "block", marginTop: 1, fontSize: 11, color: "#9e96b5" }}>
                      {t("dj_escrito_as")} {formatTime(entry.created_at || entry.updated_at)}
                    </span>
                  )}
                </button>
                <input type="date" ref={dateInputRef} value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
              </div>
            ) : (
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "#e0d6ff" }}>{formatDisplayDateFull(entry.date)}</p>
                {formatTime(entry.created_at || entry.updated_at) && (
                  <p style={{ margin: "1px 0 0", fontSize: 11, color: "#9e96b5" }}>{formatTime(entry.created_at || entry.updated_at)}</p>
                )}
              </div>
            )}
          </div>

          {editing ? (
            <Button onClick={handleSave} disabled={saving}
              style={{ height: 38, paddingInline: 18, borderRadius: 12, background: "#7C5CFF", border: 0, color: "#fff", fontSize: 13, fontWeight: 600, flexShrink: 0 }}>
              {saving ? t("salvando") : t("salvar")}
            </Button>
          ) : (
            <div style={{ position: "relative", flexShrink: 0 }}>
              <button type="button" onClick={() => setMenuOpen((o) => !o)}
                style={{
                  width: 36, height: 36, borderRadius: "50%",
                  background: "#1a1530", border: "1px solid rgba(167,139,250,0.2)",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", color: "#A78BFA",
                }}>
                <MoreHorizontal size={18} />
              </button>
              {menuOpen && (
                <>
                  <div style={{ position: "fixed", inset: 0, zIndex: 90 }} onClick={() => setMenuOpen(false)} />
                  <div style={{
                    position: "absolute", top: 44, right: 0, zIndex: 100,
                    background: "#1a1530", border: "1px solid rgba(167,139,250,0.25)",
                    borderRadius: 14, padding: 6, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", minWidth: 176,
                  }}>
                    <button type="button" onClick={() => { setMenuOpen(false); setEditing(true); }}
                      style={{ display: "flex", alignItems: "center", width: "100%", padding: "10px 12px", borderRadius: 10, border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, color: "#e0d6ff", textAlign: "left" }}>
                      {t("editar")}
                    </button>
                    <button type="button" onClick={handleCopy}
                      style={{ display: "flex", alignItems: "center", width: "100%", padding: "10px 12px", borderRadius: 10, border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, color: "#e0d6ff", textAlign: "left" }}>
                      {t("dj_copiar_registro")}
                    </button>
                    <button type="button" onClick={handleExport}
                      style={{ display: "flex", alignItems: "center", width: "100%", padding: "10px 12px", borderRadius: 10, border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, color: "#e0d6ff", textAlign: "left" }}>
                      {t("dj_exportar_registro")}
                    </button>
                    <button type="button" onClick={() => { setMenuOpen(false); setDeleteConfirmOpen(true); }}
                      style={{ display: "flex", alignItems: "center", width: "100%", padding: "10px 12px", borderRadius: 10, border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, color: "#FF5C5C", textAlign: "left" }}>
                      {t("deletar")}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {editing ? (
          <>
            {/* Mood selector */}
            <div style={{
              background: "#1a1530", border: "1px solid rgba(167,139,250,0.2)",
              borderRadius: 16, padding: 14, marginBottom: 16,
            }}>
              <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: "#e0d6ff" }}>{t("humor_dia")}</p>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                {MOODS.map((m) => (
                  <button key={m.value} type="button" onClick={() => setMood(m.value)}
                    style={{
                      flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                      padding: "8px 4px", borderRadius: 12, border: 0, cursor: "pointer",
                      background: mood === m.value ? "rgba(124,92,255,0.25)" : "transparent",
                      transition: "all .15s",
                    }}>
                    <span style={{ fontSize: 24 }}>{m.emoji}</span>
                    <span style={{ fontSize: 9, color: mood === m.value ? "#A78BFA" : "#9e96b5", fontWeight: 600 }}>
                      {t(m.key)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Title — grande, bold */}
            <input
              placeholder={t("titulo")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{
                width: "100%", boxSizing: "border-box", padding: "16px 0",
                border: 0, borderBottom: "1px solid rgba(167,139,250,0.2)",
                background: "transparent", color: "#e0d6ff",
                fontSize: 22, fontWeight: 700, fontFamily: "inherit",
                marginBottom: 16, outline: "none", letterSpacing: "-0.02em",
              }}
              onFocus={(e) => e.target.style.borderBottomColor = "#7C5CFF"}
              onBlur={(e) => e.target.style.borderBottomColor = "rgba(167,139,250,0.2)"}
            />

            {/* Content — editor rico */}
            <div
              ref={contentEditRef}
              contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
              aria-label={t("dj_aria_conteudo")}
              data-placeholder={t("dj_placeholder_edit")}
              onInput={(e) => setContent((e.target as HTMLElement).innerHTML)}
              style={{
                outline: "none", fontSize: 15, fontFamily: "inherit", lineHeight: 1.75,
                minHeight: 200, color: "#e0d6ff", marginBottom: 16, padding: 0,
                border: 0, background: "transparent",
              }}
            />

            {/* Photo strip in edit mode */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              {photos.map((p, i) => (
                <div key={p} style={{
                  width: 72, height: 72, borderRadius: 14, overflow: "hidden",
                  border: "2px solid rgba(167,139,250,0.3)", position: "relative", flexShrink: 0,
                }}>
                  <img src={photoUrl(p)!} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  <button type="button" onClick={() => removePhoto(i)}
                    style={{
                      position: "absolute", top: 4, right: 4, width: 22, height: 22,
                      borderRadius: "50%", background: "rgba(0,0,0,0.6)", border: 0,
                      color: "#fff", display: "flex", alignItems: "center", justifyContent: "center",
                      cursor: "pointer",
                    }}>
                    <X size={12} />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => photoInputRef.current?.click()} disabled={uploading}
                style={{
                  width: 72, height: 72, borderRadius: 14,
                  border: "1.5px dashed rgba(167,139,250,0.3)",
                  background: "rgba(124,92,255,0.06)", display: "flex",
                  alignItems: "center", justifyContent: "center",
                  cursor: "pointer", color: "#A78BFA", flexDirection: "column", gap: 2,
                }}>
                <Camera size={18} />
                <span style={{ fontSize: 9, color: "#9e96b5" }}>{uploading ? "..." : t("dj_foto")}</span>
              </button>
              <input ref={photoInputRef} type="file" accept="image/*"
                style={{ display: "none" }}
                onChange={(e) => { if (e.target.files?.[0]) handlePhotoAdd(e.target.files[0]); e.target.value = ""; }} />
            </div>

            {/* Cancel */}
            <button type="button" onClick={() => {
              setEditing(false);
              setTitle(entry.title || "");
              setContent(entry.content || "");
              setMood(entry.mood ?? null);
              setEntryDate(entry.date || "");
              setPhotos(entry.photos || []);
            }}
              style={{
                width: "100%", padding: "14px 0", borderRadius: 14,
                border: "1px solid rgba(167,139,250,0.2)", background: "transparent",
                cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600,
                color: "#9e96b5",
              }}>
              {t("cancelar")}
            </button>
          </>
        ) : (
          <>
            {/* Título + humor (emoji discreto à direita) */}
            {(entry.title || entry.mood) && (
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
                <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, lineHeight: 1.25, letterSpacing: "-0.02em", color: "#e0d6ff", flex: 1, minWidth: 0, overflowWrap: "break-word" }}>
                  {entry.title || ""}
                </h1>
                {entry.mood && (
                  <span
                    title={t(MOODS.find((m) => m.value === entry.mood)?.key || "")}
                    style={{ fontSize: 26, lineHeight: 1.2, flexShrink: 0, marginTop: 2 }}>
                    {MOODS.find((m) => m.value === entry.mood)?.emoji}
                  </span>
                )}
              </div>
            )}

            {entry.content ? (
              entry.content.includes("<") ? (
                <div style={{ marginBottom: 16, fontSize: 14, color: "#e0d6ff", lineHeight: 1.7 }}
                  onClick={(e) => {
                    const img = (e.target as HTMLElement).closest("img");
                    if (img) setLightboxSrc((img as HTMLImageElement).src);
                  }}
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(entry.content) }} />
              ) : (
                <div style={{ marginBottom: 16 }}>
                  {entry.content.split("\n").map((line, i) => (
                    <p key={i} style={{ margin: "0 0 8px", fontSize: 14, color: "#e0d6ff", lineHeight: 1.7 }}>
                      {line || " "}
                    </p>
                  ))}
                </div>
              )
            ) : (
              <p style={{ color: "#9e96b5", fontStyle: "italic", textAlign: "center", padding: 32 }}>
                {t("sem_conteudo")}
              </p>
            )}

            {/* Photos display */}
            {entry.photos && entry.photos.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
                {entry.photos.map((p) => {
                  const src = photoUrl(p);
                  return src ? (
                    <img key={p} src={src} alt="" style={{
                      width: "100%", aspectRatio: "1", objectFit: "cover",
                      borderRadius: 14, border: "1px solid rgba(167,139,250,0.2)",
                    }} />
                  ) : null;
                })}
              </div>
            )}
          </>
        )}
      {/* Lightbox */}
      {lightboxSrc && (
        <div onClick={() => setLightboxSrc(null)}
          style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.9)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "pointer" }}>
          <img src={lightboxSrc} alt="" style={{ maxWidth: "100%", maxHeight: "90dvh", borderRadius: 14, objectFit: "contain" }} />
          <button type="button" onClick={() => setLightboxSrc(null)}
            style={{ position: "absolute", top: 16, right: 16, width: 36, height: 36, borderRadius: "50%", background: "rgba(255,255,255,0.15)", border: 0, color: "#fff", fontSize: 18, cursor: "pointer" }}>
            ✕
          </button>
        </div>
      )}

      {/* Confirmação de exclusão */}
      {deleteConfirmOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ width: "100%", maxWidth: 300, background: "#1a1530", borderRadius: 24, padding: 28, border: "1px solid rgba(255,92,92,0.25)", textAlign: "center" }}>
            <span style={{ fontSize: 40 }}>🗑️</span>
            <h3 style={{ margin: "12px 0 4px", fontSize: 18, fontWeight: 700, color: "#e0d6ff" }}>{t("dj_excluir_registro")}</h3>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "#9e96b5", lineHeight: 1.5 }}>
              {t("dj_sera_apagado", { title: entry.title || formatDisplayDate(entry.date) })}
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" onClick={() => setDeleteConfirmOpen(false)} disabled={deleting}
                style={{ flex: 1, padding: 12, borderRadius: 12, border: "1px solid rgba(167,139,250,0.2)", background: "transparent", color: "#9e96b5", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                {t("cancelar")}
              </button>
              <button type="button" onClick={handleDelete} disabled={deleting}
                style={{ flex: 1, padding: 12, borderRadius: 12, border: 0, background: "#FF5C5C", color: "#fff", fontSize: 14, fontWeight: 700, cursor: deleting ? "default" : "pointer", fontFamily: "inherit", opacity: deleting ? 0.6 : 1 }}>
                {deleting ? t("dj_excluindo") : t("dj_excluir")}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
