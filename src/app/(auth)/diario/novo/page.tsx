"use client";
import { getLocale } from "@/lib/language";


import { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTranslation } from "@/lib/useTranslation";
import { compressImage, uploadToCloud, photoUrl } from "@/lib/photo-storage";
import { ChevronLeft, ChevronDown, Plus, X, ArrowRight, Camera, Download } from "lucide-react";

const MOODS = [1, 2, 3, 4, 5] as const;
const MOOD_EMOJI: Record<number, string> = { 1: "😔", 2: "😕", 3: "😐", 4: "🙂", 5: "😊" };

/** Get today's date in the user's actual browser timezone (not hardcoded offset) */
function getBrowserDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatLongDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  const s = d.toLocaleDateString(getLocale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Captura o retângulo do cursor (posição na tela) usando um marcador temporário.
 *
 * `Range.getBoundingClientRect()` é não-confiável para range colapsado (caret)
 * no Safari iOS — retorna zeros. Medir um ELEMENTO `<span>` inserido no cursor é
 * confiável em todos os navegadores. Retorna o `DOMRect` do cursor, ou `null`
 * quando não é possível medir.
 */
function getCaretRect(): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);

  // Principal: mede um marcador (elemento) — Range.getBoundingClientRect()
  // é não-confiável em range colapsado no iOS (retorna zeros).
  try {
    const marker = document.createElement("span");
    marker.setAttribute("aria-hidden", "true");
    marker.style.display = "inline-block";
    marker.style.width = "1px";
    marker.style.height = "16px";
    marker.style.visibility = "hidden";
    marker.textContent = "​";

    const clone = range.cloneRange();
    clone.collapse(false);
    clone.insertNode(marker);

    // Força o reflow antes de medir (algumas versões do iOS precisam disso).
    void marker.offsetHeight;
    const rect = marker.getBoundingClientRect();

    // Remove o marcador e junta de volta nós de texto que tenham sido divididos.
    const parent = marker.parentNode;
    marker.remove();
    if (parent) parent.normalize();

    if (rect && (rect.top || rect.bottom)) {
      return rect;
    }
  } catch {
    /* segue para o fallback */
  }

  // Último recurso: rect nativo do range (desktop/Chrome/Android).
  const native = range.getBoundingClientRect();
  if (native && (native.top || native.bottom || native.height)) return native;
  return null;
}

/**
 * Calcula a posição (top/left) de um menu ancorado ao cursor, relativa ao
 * wrapper. Usa coordenadas de ELEMENTO (diferença de rects) — imune a scroll —
 * e abre para cima quando o teclado do iOS não deixa espaço abaixo da linha.
 */
function computeMenuPos(wrapper: HTMLElement | null, menuH: number, menuW: number): { x: number; y: number } {
  const caret = getCaretRect();
  let x = 8;
  let y = 8;
  if (caret && wrapper) {
    const wrapperRect = wrapper.getBoundingClientRect();
    const caretLeft = caret.left - wrapperRect.left;
    const belowTop = caret.bottom - wrapperRect.top + 6; // logo abaixo da linha
    const viewH = window.visualViewport?.height ?? window.innerHeight;
    const spaceBelow = viewH - caret.bottom;
    // Vira para cima quando não há espaço abaixo (teclado aberto, fim da tela).
    y = spaceBelow >= menuH + 12 ? belowTop : caret.top - wrapperRect.top - menuH - 6;
    y = Math.max(8, y);
    x = Math.max(8, Math.min(caretLeft, wrapperRect.width - menuW - 8));
  }
  return { x, y };
}

/**
 * Mantém o cursor visível acima do teclado (comportamento de chat: mostra sempre
 * a última linha). Só rola quando o cursor realmente cai atrás da barra inferior
 * fixa — nunca no simples toque/foco, e nunca com o teclado fechado.
 */
let keepCaretRaf = 0;
let userTyped = false;
function keepCaretAboveKeyboard() {
  keepCaretRaf = 0;
  const vv = window.visualViewport;
  if (!vv) return;
  const caret = getCaretRect();
  if (!caret) return;
  const viewH = vv.height;
  // Teclado fechado (ou quase): deixa a página parada, sem rolar nada.
  if (window.innerHeight - viewH < 60) return;
  // 80px cobre a barra inferior fixa (~65px) + folga, para a linha não ficar
  // escondida atrás dela (que fica logo acima do teclado).
  const MARGIN = 80;
  if (caret.bottom > viewH - MARGIN) {
    window.scrollBy(0, caret.bottom - (viewH - MARGIN));
  }
}
function scheduleKeepCaretAboveKeyboard() {
  userTyped = true;
  if (keepCaretRaf) return; // já agendado para este frame
  keepCaretRaf = requestAnimationFrame(keepCaretAboveKeyboard);
}

// O app usa `interactive-widget: resizes-content` (src/app/layout.tsx): quando o
// teclado abre, o viewport de layout encolhe e o conteúdo já fica acima do teclado
// — o iOS não precisa rolar a página para revelar o cursor ao focar. O antigo
// "pin" que restaurava scrollTop durante o foco brigava com esse resize e causava
// o "vai e vem" vertical ao tocar no corpo depois do título. Por isso, ao focar,
// deixamos o browser cuidar da rolagem sozinho.
function handleContentFocus() {
  userTyped = false;
}

// Posiciona o caret no ponto (x,y) do editor — usado ao focar manualmente (sem
// scroll). Suporta caretPositionFromPoint (padrão) e caretRangeFromPoint (Safari).
function placeCaretAtPoint(el: HTMLElement, x: number, y: number) {
  const sel = window.getSelection();
  if (!sel) return;
  const fromPoint = (document as any).caretPositionFromPoint || (document as any).caretRangeFromPoint;
  const pos = fromPoint ? fromPoint.call(document, x, y) : null;
  let range: Range;
  if (pos && (pos.offsetNode || pos.startContainer)) {
    range = document.createRange();
    if (pos.offsetNode) range.setStart(pos.offsetNode, pos.offset);
    else range.setStart(pos.startContainer, pos.startOffset);
    range.collapse(true);
    if (!el.contains(range.startContainer)) {
      // O ponto caiu fora do editor (ex.: padding do wrapper) — vai para o fim.
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
  } else {
    range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

export default function NovoDiarioPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [entryDate, setEntryDate] = useState(() => getBrowserDate());
  // Hora atual (atualiza a cada 30s) — mostra a hora em que o registro está sendo escrito.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  // HTML completo do editor (inclui fotos inline) — o `content` acima guarda só o
  // texto (innerText) para contagem de palavras, que ignora <img>.
  const [contentHtml, setContentHtml] = useState("");
  const [mood, setMood] = useState<number | null>(null);
  const [moodOpen, setMoodOpen] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const stripPhotoInputRef = useRef<HTMLInputElement>(null);
  const slashPhotoInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const contentWrapperRef = useRef<HTMLDivElement>(null);

  // ── Slash commands ──────────────────────────────────────────
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [slashPos, setSlashPos] = useState({ x: 0, y: 0 });
  const [emojiPos, setEmojiPos] = useState({ x: 0, y: 0 });
  const [linkPos, setLinkPos] = useState({ x: 0, y: 0 });
  const linkInputRef = useRef<HTMLInputElement>(null);
  const slashSavedSel = useRef<{ node: Node | null; offset: number }>({ node: null, offset: 0 });
  const linkInsertPos = useRef<{ node: Node; offset: number } | null>(null);
  const photoInsertPos = useRef<{ node: Node; offset: number } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [linkSearchOpen, setLinkSearchOpen] = useState(false);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkResults, setLinkResults] = useState<any[]>([]);

  const [allEntries, setAllEntries] = useState<any[]>([]);
  const searchLinks = async (q: string) => {
    try {
      if (allEntries.length === 0) {
        const res = await fetch(`/api/diary?limit=50`);
        const data = await res.json();
        if (Array.isArray(data)) setAllEntries(data);
      }
      const source = allEntries.length > 0 ? allEntries : [];
      if (!q) { setLinkResults(source.slice(0, 20)); return; }
      const ql = q.toLowerCase();
      setLinkResults(source.filter((e: any) =>
        (e.title || "").toLowerCase().includes(ql) ||
        (e.content || "").toLowerCase().includes(ql) ||
        (e.date || "").includes(ql)
      ).slice(0, 20));
    } catch { setLinkResults([]); }
  };

  const SLASH_COMMANDS = [
    { id: "foto", label: t("dj_inserir_foto"), emoji: "📷", action: () => {
      // Salva o ponto do cursor (após remover "/foto") para inserir aqui depois
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const r = sel.getRangeAt(0);
        photoInsertPos.current = { node: r.startContainer, offset: r.startOffset };
      }
      slashPhotoInputRef.current?.click();
    } },
    { id: "hora", label: t("dj_inserir_horario"), emoji: "🕐", action: () => insertHtmlAtCursor(`<span contenteditable="false" style="color:#A78BFA;font-weight:700;font-size:13px;background:rgba(167,139,250,0.12);padding:1px 6px;border-radius:6px;white-space:nowrap;user-select:none">🕐 ${new Date().toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" })}</span>&#8203;`) },
    { id: "emoji", label: t("dj_inserir_emoji"), emoji: "😊", action: () => { setEmojiPos(computeMenuPos(contentWrapperRef.current, 190, 320)); setEmojiPickerOpen(true); } },
    { id: "link", label: t("dj_vincular_registro"), emoji: "🔗", action: () => {
      setSlashOpen(false);
      // Save cursor position before opening search popup
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const r = sel.getRangeAt(0);
        linkInsertPos.current = { node: r.startContainer, offset: r.startOffset };
      }
      setLinkPos(computeMenuPos(contentWrapperRef.current, 340, 380));
      setLinkSearchOpen(true); setLinkQuery(""); searchLinks("");
    } },
  ];

  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const EMOJI_LIST = ["😊","😂","❤️","🙏","😢","😡","😴","🥰","😰","🤔","💪","🔥","✨","🌟","🎉","💀","👍","👎","🤝","📝"];

  // Restaura a seleção para um ponto salvo (usado por inserções assíncronas)
  const restoreSelection = (pos: { node: Node; offset: number } | null) => {
    const el = contentRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    let range: Range;
    if (pos && pos.node && el.contains(pos.node)) {
      range = document.createRange();
      range.setStart(pos.node, pos.offset);
      range.collapse(true);
    } else {
      // O nó salvo não está mais conectado ao editor (normalize do getCaretRect
      // ou perda de seleção no iOS após o file picker) — cai para o fim do texto.
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const insertHtmlAtCursor = (html: string) => {
    const el = contentRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      // Sem seleção — insere no fim em vez de perder a foto
      el.insertAdjacentHTML("beforeend", html);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const range = sel.getRangeAt(0);
    // Seleção fora do editor (ex.: perdida no iOS após o file picker) — insere no fim
    if (!el.contains(range.startContainer)) {
      el.insertAdjacentHTML("beforeend", html);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    range.deleteContents();
    const frag = range.createContextualFragment(html);
    range.insertNode(frag);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const handleContentInput = (e: React.FormEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    setContent(el.innerText);
    setContentHtml(el.innerHTML);
    scheduleKeepCaretAboveKeyboard();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) { setSlashOpen(false); return; }
    const range = sel.getRangeAt(0);
    let node = range.startContainer;
    let offset = range.startOffset;

    // If cursor is in an element (e.g., after draft restore), find the nearest text node
    if (node.nodeType !== 3 && node.childNodes[offset - 1]) {
      const prev = node.childNodes[offset - 1];
      if (prev.nodeType === 3) { node = prev; offset = (prev.textContent || "").length; }
      else if (prev.textContent) { node = prev; offset = (prev.textContent || "").length; }
    }

    const text = node.textContent || "";
    // Find if we're right after a "/"
    const before = text.slice(0, offset);
    const slashIdx = before.lastIndexOf("/");
    const prevChar = before[slashIdx - 1];
    const isSeparator = slashIdx === 0 || prevChar === " " || prevChar === "\n" || prevChar === " ";
    if (slashIdx >= 0 && isSeparator) {
      const query = before.slice(slashIdx + 1);
      if (!query.includes(" ") && !query.includes("\n")) {
        setSlashQuery(query);
        slashSavedSel.current = { node, offset: slashIdx };
        // Fecha outros menus flutuantes antes de abrir o de recursos (nunca dois ao mesmo tempo)
        setEmojiPickerOpen(false);
        setLinkSearchOpen(false);
        // Posiciona o menu junto à linha que está sendo editada.
        const { x: left, y: top } = computeMenuPos(contentWrapperRef.current, 260, 220);
        setSlashPos({ x: left, y: top });
        setSlashOpen(true);
        return;
      }
    }
    setSlashOpen(false);
  };

  // Handle inline photo insertion (via slash /foto)
  const handlePhotoForSlash = useCallback(async (file: File) => {
    try {
      const compressed = await compressImage(file);
      const path = await uploadToCloud(compressed, "diary");
      const url = photoUrl(path);
      if (url) {
        // Volta ao ponto onde o "/foto" estava (o file picker desfoca o editor)
        restoreSelection(photoInsertPos.current);
        // Foto pequena, inline (mesma linha do texto), alinhada pelo topo — como um anexo discreto
        insertHtmlAtCursor(`<span contenteditable="false" style="display:inline-block;vertical-align:text-top;margin:0 2px"><img src="${url}" data-photo-url="${url}" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:8px;display:block;cursor:pointer" /></span>&#8203;`);
      }
    } catch { toast.error(t("dj_erro_inserir_foto")); }
  }, []);

  const selectedMoodEmoji = mood ? MOOD_EMOJI[mood] : "😶";

  const wordCount = useMemo(() => {
    const text = content.trim();
    return text ? text.split(/\s+/).length : 0;
  }, [content]);

  const openDatePicker = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if ("showPicker" in el && typeof el.showPicker === "function") {
      el.showPicker();
    } else {
      el.click();
    }
  };

  // ── Auto-draft ────────────────────────────────────────────
  const DRAFT_KEY = "diary_draft";
  // Impede que o auto-save (intervalo) regrave o rascunho depois de concluir.
  const savedRef = useRef(false);
  const saveDraft = () => {
    if (savedRef.current) return;
    const htmlContent = contentRef.current?.innerHTML || "";
    const d = latestRef.current;
    // Always save if there's any content, title, mood, or photos
    const hasContent = htmlContent.trim() || d.title.trim() || d.mood || d.photos.length > 0;
    if (!hasContent) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        date: d.entryDate, title: d.title, content: htmlContent, mood: d.mood, photos: d.photos,
        savedAt: Date.now(),
      }));
    } catch {}
  };

  const saveDraftAndGoBack = () => {
    saveDraft();
    router.back();
  };
  const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch {} };
  const loadDraft = (): any => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  };

  // Auto-save draft every 10 seconds (stable interval, reads fresh values via refs)
  const latestRef = useRef({ title, mood, photos, entryDate });
  latestRef.current = { title, mood, photos, entryDate };
  useEffect(() => {
    const interval = setInterval(() => {
      if (savedRef.current) return;
      const htmlContent = contentRef.current?.innerHTML || "";
      const { title, mood, photos, entryDate } = latestRef.current;
      if (!htmlContent.trim() && !title.trim() && !mood) return;
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ date: entryDate, title, content: htmlContent, mood, photos, savedAt: Date.now() }));
      } catch {}
    }, 10000);
    return () => clearInterval(interval);
  }, []); // Run once — uses refs for latest values

  // Load draft on mount
  useEffect(() => {
    const draft = loadDraft();
    if (draft && (draft.content || draft.title)) {
      setEntryDate(draft.date || entryDate);
      setTitle(draft.title || "");
      setMood(draft.mood ?? null);
      setPhotos(draft.photos || []);
      // Restore title and content into contentEditable divs
      setTimeout(() => {
        if (titleRef.current) titleRef.current.innerText = draft.title || "";
        if (contentRef.current) contentRef.current.innerHTML = draft.content || "";
        setContentHtml(draft.content || "");
        setContent((draft.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
      }, 100);
      toast(t("dj_rascunho_restaurado"), { duration: 2000 });
    }
  }, []);

  // Foca a busca do "vincular" sem rolar a página (evita salto pro topo no iOS)
  useEffect(() => {
    if (linkSearchOpen) linkInputRef.current?.focus({ preventScroll: true });
  }, [linkSearchOpen]);

  const handleSave = async () => {
    const htmlContent = contentRef.current?.innerHTML || "";
    if (!htmlContent.trim() && !content.trim()) { toast.error(t("escreva_algo")); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/diary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: entryDate, title: title.trim(), content: htmlContent.trim() || content.trim(), mood, photos }),
      });
      if (!res.ok) {
        const err = await res.text();
        console.error("Save error:", err);
        toast.error(t("dj_erro_salvar_tente"));
        setSaving(false);
        return;
      }
      savedRef.current = true;
      clearDraft();
      toast.success(t("entrada_salva"), { duration: 3000, dismissible: true });
      router.push("/diario");
      router.refresh();
    } catch (e) {
      console.error("Save exception:", e);
      toast.error(t("dj_erro_salvar_conexao"));
      setSaving(false);
    }
  };

  const handlePhotoAdd = useCallback(async (file: File) => {
    try {
      const compressed = await compressImage(file);
      const path = await uploadToCloud(compressed, "diary");
      setPhotos((prev) => [...prev, path]);
    } catch { toast.error(t("dj_erro_processar_imagem")); }
  }, []);

  const removePhoto = useCallback((path: string) => {
    setPhotos((prev) => prev.filter((p) => p !== path));
  }, []);

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    // Trigger React state update
    (e.target as HTMLElement).dispatchEvent(new Event("input", { bubbles: true }));
  };

  // Amplia fotos inline ao clicar (delegação de evento no editor)
  const handleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const img = (e.target as HTMLElement).closest?.("[data-photo-url]");
    if (img) {
      const url = img.getAttribute("data-photo-url");
      if (url) setLightboxUrl(url);
    }
  };

  // Impede o scroll automático do iOS ao tocar no corpo (ele "puxa" o editor pra
  // cima e esconde o cabeçalho/título). Na primeira interação, cancelamos o foco
  // nativo do toque e focamos manualmente com preventScroll, posicionando o caret
  // no ponto tocado. Depois que já está focado, o comportamento nativo segue
  // (inclusive cliques em foto/link).
  const handleContentPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = contentRef.current;
    if (!el || document.activeElement === el) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("[data-photo-url], a")) return;
    const x = e.clientX;
    const y = e.clientY;
    e.preventDefault();
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      placeCaretAtPoint(el, x, y);
    });
  };

  const handleDownloadPhoto = async (url: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `foto-diario-${entryDate}.jpg`;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch { toast.error(t("dj_erro_baixar")); }
  };

  return (
    <div style={{ minHeight: "100dvh", background: "#0F0F14", paddingBottom: 100 }}>
      {/* Top bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "28px 24px 20px", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <button type="button" onClick={saveDraftAndGoBack}
            style={{
              width: 36, height: 36, borderRadius: "50%", flexShrink: 0,
              background: "#1a1530", border: "1px solid rgba(167,139,250,0.2)",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer", color: "#A78BFA",
            }}>
            <ChevronLeft size={18} />
          </button>
          <div style={{ position: "relative", minWidth: 0 }}>
            <button type="button" onClick={openDatePicker}
              style={{
                background: "none", border: 0, cursor: "pointer",
                display: "inline-flex", alignItems: "center", gap: 6,
                fontFamily: "inherit", padding: 0,
              }}>
              <span style={{
                fontSize: 11, fontFamily: "monospace", color: "#9e96b5",
                letterSpacing: ".06em", textTransform: "uppercase",
                whiteSpace: "nowrap",
              }}>
                {formatLongDate(entryDate)}
              </span>
              <ChevronDown size={12} style={{ color: "#9e96b5" }} />
            </button>
            <p style={{
              margin: "3px 0 0", fontSize: 10, fontFamily: "monospace",
              color: "#9e96b5", letterSpacing: ".04em",
            }}>
              {now.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" })}
            </p>
            <input type="date" ref={dateInputRef} value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              style={{
                position: "absolute", top: 0, left: 0, opacity: 0,
                width: 180, height: 24, cursor: "pointer",
              }} />
          </div>
        </div>
      </div>

      {/* Title + mood (na linha do título) */}
      <div style={{ padding: "0 24px 12px", display: "flex", alignItems: "center", gap: 12 }}>
        <div
          ref={titleRef}
          contentEditable suppressContentEditableWarning role="textbox" aria-label={t("titulo")}
          data-placeholder={t("titulo_opcional")}
          onInput={(e) => setTitle((e.target as HTMLElement).innerText)}
          onPaste={handlePaste}
          style={{
            flex: 1, outline: "none", fontSize: 28, fontWeight: 800, letterSpacing: "-0.02em",
            lineHeight: 1.15, minHeight: "1.15em", color: "#e0d6ff",
          }}
        />
        {/* Mood picker */}
        <div style={{ position: "relative", flexShrink: 0 }}>
          <button type="button" onClick={() => setMoodOpen(!moodOpen)}
            style={{
              height: 36, paddingInline: 14, borderRadius: 9999,
              background: "#1a1530", border: "1px solid rgba(167,139,250,0.2)",
              cursor: "pointer", display: "flex", alignItems: "center", gap: 4,
              color: "#e0d6ff",
            }}>
            <span style={{ fontSize: 18 }}>{selectedMoodEmoji}</span>
            <ChevronDown size={12} style={{ color: "#9e96b5", transform: moodOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
          </button>
          {moodOpen && (
            <div style={{
              position: "absolute", top: 44, right: 0, zIndex: 50, borderRadius: 16, padding: "6px 4px",
              display: "flex", gap: 2, background: "#1a1530",
              border: "1px solid rgba(167,139,250,0.25)", boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
            }}>
              {MOODS.map((m) => (
                <button key={m} type="button" onClick={() => { setMood(m); setMoodOpen(false); }}
                  style={{
                    width: 40, height: 40, borderRadius: "50%", border: 0, cursor: "pointer",
                    fontSize: 20, background: mood === m ? "rgba(124,92,255,0.2)" : "transparent",
                  }}>
                  {MOOD_EMOJI[m]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div ref={contentWrapperRef} style={{ padding: "0 24px", position: "relative" }}>
        <div
          ref={contentRef}
          contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
          aria-label={t("dj_aria_conteudo")} data-placeholder={t("dj_placeholder_novo")}
          onInput={handleContentInput}
          onPaste={handlePaste}
          onClick={handleContentClick}
          onPointerDown={handleContentPointerDown}
          onFocus={handleContentFocus}
          style={{
            outline: "none", fontSize: 15, lineHeight: 1.7, letterSpacing: "-0.005em",
            minHeight: "40vh", color: "#e0d6ff", position: "relative",
          }}
        />
        {/* Slash command menu */}
        {slashOpen && (
          <div style={{
            position: "absolute", left: slashPos.x, top: slashPos.y, zIndex: 50,
            background: "#1a1530", border: "1px solid rgba(167,139,250,0.25)", borderRadius: 14,
            padding: 4, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", minWidth: 200, maxHeight: 260, overflowY: "auto",
          }}>
            {SLASH_COMMANDS.filter(c => c.id.includes(slashQuery.toLowerCase()) || c.label.toLowerCase().includes(slashQuery.toLowerCase())).map((cmd, i) => (
              <button key={cmd.id} type="button"
                onClick={() => {
                  setSlashOpen(false);
                  const el = contentRef.current; if (!el) return;
                  el.focus();
                  const sel = window.getSelection(); if (!sel) return;
                  const { node, offset } = slashSavedSel.current;
                  if (node && node.textContent) {
                    const before = node.textContent.slice(0, offset);
                    const after = node.textContent.slice(offset + 1 + slashQuery.length);
                    node.textContent = before + after;
                    const range = document.createRange();
                    range.setStart(node, before.length);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                  }
                  cmd.action();
                  el.dispatchEvent(new Event("input", { bubbles: true }));
                }}
                style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10,
                  border: 0, background: i === 0 ? "rgba(124,92,255,0.1)" : "transparent",
                  cursor: "pointer", fontFamily: "inherit", fontSize: 13, color: "#e0d6ff",
                  fontWeight: 600, textAlign: "left", width: "100%",
                }}>
                <span style={{ fontSize: 18 }}>{cmd.emoji}</span>
                <span>{cmd.label}</span>
              </button>
            ))}
          </div>
        )}
        {/* Emoji picker */}
        {emojiPickerOpen && (
          <div style={{
            position: "absolute", left: emojiPos.x, top: emojiPos.y, zIndex: 50,
            background: "#1a1530", border: "1px solid rgba(167,139,250,0.25)", borderRadius: 14,
            padding: 8, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", display: "flex", flexWrap: "wrap", gap: 4,
            maxWidth: 320,
          }}>
            {EMOJI_LIST.map(emoji => (
              <button key={emoji} type="button" onClick={() => {
                insertHtmlAtCursor(emoji);
                setEmojiPickerOpen(false);
              }}
                style={{ width: 40, height: 40, borderRadius: 8, border: 0, background: "transparent", cursor: "pointer", fontSize: 22 }}>
                {emoji}
              </button>
            ))}
            <button type="button" onClick={() => setEmojiPickerOpen(false)}
              style={{ width: "100%", padding: "6px 0", borderRadius: 8, border: 0, background: "transparent", cursor: "pointer", color: "#9e96b5", fontSize: 11, fontFamily: "inherit" }}>
              {t("dj_fechar")}
            </button>
          </div>
        )}
        {/* Link search popup — ancorado ao cursor, sem overlay fixo (evita salto de scroll no iOS) */}
        {linkSearchOpen && (
          <div style={{ position: "absolute", left: 8, right: 8, top: linkPos.y, zIndex: 70, background: "#1a1530", borderRadius: 20, padding: 16, border: "1px solid rgba(167,139,250,0.2)", boxShadow: "0 12px 40px rgba(0,0,0,0.5)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#e0d6ff" }}>🔗 {t("dj_vincular_registro")}</h3>
              <button type="button" onClick={() => setLinkSearchOpen(false)} style={{ background: "none", border: 0, color: "#9e96b5", fontSize: 18, cursor: "pointer" }}>✕</button>
            </div>
            <input ref={linkInputRef} value={linkQuery} onChange={e => { setLinkQuery(e.target.value); searchLinks(e.target.value); }}
              placeholder={t("dj_buscar_titulo")}
              style={{ width: "100%", boxSizing: "border-box" as any, padding: "10px 14px", borderRadius: 10, border: "1px solid rgba(167,139,250,0.2)", background: "#0B0B10", color: "#e0d6ff", fontSize: 13, fontFamily: "inherit", outline: "none", marginBottom: 10 }} />
            <div style={{ maxHeight: 240, overflowY: "auto" }}>
              {linkResults.map((entry: any) => {
                const d = new Date(entry.date + "T12:00:00");
                const dateStr = d.toLocaleDateString(getLocale(), { day: "numeric", month: "short" });
                return (
                  <button key={entry.id} type="button"
                    onClick={() => {
                      setLinkSearchOpen(false);
                      const title = entry.title || dateStr;
                      // Restore cursor to where /link was typed
                      restoreSelection(linkInsertPos.current);
                      insertHtmlAtCursor(`<a href="/diario/${entry.id}" contenteditable="false" style="color:#A78BFA;font-weight:600;text-decoration:underline;cursor:pointer" onclick="event.preventDefault();window.location.href='/diario/${entry.id}'">📔 ${title}</a>&nbsp;`);
                    }}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 10, border: 0, background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left", width: "100%", color: "#e0d6ff" }}>
                    <span style={{ fontSize: 14, flexShrink: 0 }}>📔</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {entry.title || t("dj_sem_titulo")}
                      </span>
                      <span style={{ fontSize: 10, color: "#9e96b5" }}>{dateStr}{entry.mood ? ` · ${["😔","😕","😐","🙂","😊"][entry.mood - 1] || ""}` : ""}</span>
                    </div>
                  </button>
                );
              })}
              {linkResults.length === 0 && (
                <p style={{ textAlign: "center", color: "#9e96b5", fontSize: 12, padding: 16 }}>
                  {linkQuery ? t("dj_nenhum_registro_encontrado") : allEntries.length === 0 ? t("carregando") : t("dj_nenhum_registro")}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Photo strip */}
      <div style={{ padding: "20px 24px 0" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {photos.map((p) => (
            <div key={p} style={{
              width: 72, height: 72, borderRadius: 14, overflow: "hidden",
              border: "2px solid rgba(167,139,250,0.3)", flexShrink: 0, position: "relative",
            }}>
              <img src={photoUrl(p)!} alt="" onClick={() => setLightboxUrl(photoUrl(p)!)} style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "pointer" }} />
              <button type="button" onClick={() => removePhoto(p)}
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
          <button type="button" onClick={() => stripPhotoInputRef.current?.click()}
            style={{
              width: 72, height: 72, borderRadius: 14,
              border: "1.5px dashed rgba(167,139,250,0.3)",
              background: "rgba(124,92,255,0.06)",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer", color: "#A78BFA",
            }}>
            <Plus size={22} />
          </button>
          <input ref={stripPhotoInputRef} type="file" accept="image/*" style={{ display: "none" }}
            onChange={(e) => { if (e.target.files?.[0]) handlePhotoAdd(e.target.files[0]); e.target.value = ""; }} />
          <input ref={slashPhotoInputRef} type="file" accept="image/*" style={{ display: "none" }}
            onChange={(e) => { if (e.target.files?.[0]) handlePhotoForSlash(e.target.files[0]); e.target.value = ""; }} />
        </div>
      </div>

      {/* Bottom bar */}
      <div style={{
        position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 60,
        padding: "12px 20px", display: "flex", alignItems: "center", justifyContent: "space-between",
        background: "#0F0F14", borderTop: "1px solid rgba(167,139,250,0.1)",
      }}>
        <span style={{ fontSize: 11, color: "#9e96b5", fontFamily: "monospace" }}>
          {wordCount > 0 ? `${wordCount} ${wordCount === 1 ? t("dj_palavra") : t("dj_palavras")}` : t("dj_comece_escrever")}
        </span>
        <Button onClick={handleSave} disabled={saving || (!content.trim() && !contentHtml.trim())}
          style={{
            height: 40, paddingInline: 20, borderRadius: 12,
            background: "#7C5CFF", border: 0, color: "#fff",
            fontSize: 13, fontWeight: 700, cursor: "pointer",
            opacity: (saving || (!content.trim() && !contentHtml.trim())) ? 0.5 : 1,
          }}>
          {saving ? t("dj_salvando") : t("dj_concluir")}
        </Button>
      </div>

      {/* Lightbox de foto */}
      {lightboxUrl && (
        <div onClick={() => setLightboxUrl(null)}
          style={{
            position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.88)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: 24, cursor: "zoom-out",
          }}>
          <img src={lightboxUrl} alt="" style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 12, objectFit: "contain" }} />
          <div style={{ position: "fixed", top: 16, right: 16, display: "flex", gap: 8 }}>
            <button type="button" onClick={(e) => { e.stopPropagation(); handleDownloadPhoto(lightboxUrl); }}
              style={{
                width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.12)", border: 0,
                color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
              }}>
              <Download size={18} />
            </button>
            <button type="button" onClick={(e) => { e.stopPropagation(); setLightboxUrl(null); }}
              style={{
                width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.12)", border: 0,
                color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
              }}>
              <X size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
