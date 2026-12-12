"use client";
import { getLocale } from "@/lib/language";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { useTranslation } from "@/lib/useTranslation";
import { Send, ArrowLeft, Plus, Camera, X, Image as ImageIcon, ArrowDown, Mic, Square, Phone, PhoneOff } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useConversation } from "@11labs/react";
import { MayaAvatar } from "@/components/MayaAvatar";
import { VoiceNote } from "@/components/VoiceNote";
import { MessageTicks } from "@/components/MessageTicks";
import { RecordingWaveform } from "@/components/RecordingWaveform";
import { useViewportHeight } from "@/hooks/useViewportHeight";
import { useChatScroll } from "@/hooks/useChatScroll";
import { compressImage, uploadToCloud, photoUrl } from "@/lib/photo-storage";
import { markMayaHomeStale } from "@/lib/care-events";

interface Message {
  role: "user" | "assistant";
  content: string;
  imageUrls?: string[];
  audioUrl?: string | null;
  voiceNote?: boolean; // veio de um áudio do usuário → mostra nota de voz (não texto)
  audioDuration?: number; // duração cronometrada na gravação (webm não traz no header)
  time: string;
  date: string;
  status?: "sent" | "delivered" | "read";
  pending?: boolean; // card ainda "enviando" (efeito de onda enquanto processa)
  createdAt?: number; // epoch ms — usado para o "Visto por último" (Maya)
  synced?: boolean;
  clientId?: string; // id local (sessão) p/ rastrear reenvio/erro de UMA mensagem
  failed?: boolean; // envio falhou → aviso vermelho + botão "Reenviar"
  sending?: boolean; // (re)enviando agora
  action?: { label: string; href: string } | null;
}

// ── Helpers ──────────────────────────────────────────────────────────

async function persistWithRetry(
  messages: Array<{ role: string; content: string; image_urls?: string[]; client_id?: string }>,
  homeContext?: { content: string; client_id: string } | null,
  retries = 3,
): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch("/api/maya/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages,
          ...(homeContext ? { home_context: homeContext } : {}),
        }),
      });
      if (res.ok) return true;
    } catch {
      /* retry */
    }
    if (i < retries - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return false;
}

const CHAT_CACHE_KEY = "maya_chat";
// Identifica a mensagem efêmera da home injetada no chat — o X do quote
// ("Respondendo à Maya") precisa removê-la do corpo da conversa, não só da seção.
const HOME_CONTEXT_ID = "home-context";

// Feature flag: ligação em tempo real (voz full-duplex). Escondida por enquanto;
// para liberar, setar NEXT_PUBLIC_ENABLE_MAYA_CALL=true no build/redeploy.
const ENABLE_MAYA_CALL = process.env.NEXT_PUBLIC_ENABLE_MAYA_CALL === "true";

// Depois de quantos ms sem atividade a Maya passa de "online" para
// "Visto por último ..." (presença estilo WhatsApp).
const IDLE_MS = 5 * 60 * 1000; // 5 minutos

function formatTime(): string {
  return new Date().toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" });
}

function formatDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Converts a server timestamp (UTC) to the user's LOCAL date "YYYY-MM-DD",
// matching the format produced by formatDate() so date separators stay consistent.
function localDateFromTimestamp(ts: string): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getDateLabel(dateStr: string, t: (key: string) => string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr + "T00:00:00");
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
  if (diff === 0) return t("ins_hoje");
  if (diff === 1) return t("ins_ontem");
  if (diff < 7) return d.toLocaleDateString(getLocale(), { weekday: "long" });
  return d.toLocaleDateString(getLocale(), { day: "2-digit", month: "2-digit", year: "numeric" });
}

// "Visto por último {dia} às {hora}" a partir de um timestamp (ms), somando a
// tolerância de ociosidade para dar a impressão de que a Maya ficou conectada
// um pouco depois que o usuário saiu.
function formatLastSeen(ts: number, t: (key: string, vars?: Record<string, string>) => string): string {
  const d = new Date(ts);
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const time = d.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" });
  return t("maya_visto_ultimo", { day: getDateLabel(dateStr, t), time });
}

// Mapeia uma mensagem crua do servidor (/api/maya/messages) para o tipo Message.
// Usado no carregamento inicial E na atualização pós-ligação (voz em tempo real).
function mapServerMessage(m: {
  role: string;
  content: string;
  image_urls?: string[];
  audio_url?: string | null;
  audio_duration?: number | null;
  created_at: string;
}): Message {
  return {
    role: m.role as "user" | "assistant",
    content: m.content,
    imageUrls: m.image_urls || [],
    audioUrl: m.audio_url || null,
    audioDuration: typeof m.audio_duration === "number" ? m.audio_duration : undefined,
    time: new Date(m.created_at).toLocaleTimeString(getLocale(), {
      hour: "2-digit",
      minute: "2-digit",
    }),
    date: localDateFromTimestamp(m.created_at),
    createdAt: m.created_at ? new Date(m.created_at).getTime() : undefined,
  };
}

// ── Sub-components ────────────────────────────────────────────────────

function DateSeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center my-4">
      <span
        className="px-3 py-1 rounded-full text-[12px] font-medium select-none"
        style={{
          background: "var(--muted)",
          color: "var(--muted-foreground)",
          boxShadow: "0 1px 2px rgba(0,0,0,.12)",
        }}
      >
        {label}
      </span>
    </div>
  );
}

function AttachMenuItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 px-4 py-3 text-left w-full border-0 cursor-pointer"
      style={{ background: "transparent", color: "#D8D2E7", fontSize: 14 }}
    >
      <span style={{ color: "#A78BFA", display: "inline-flex" }}>{icon}</span>
      {label}
    </button>
  );
}

function splitIntoParts(text: string): string[] {
  const parts = text
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (parts.length > 1) return parts;

  const sentences = text.split(/(?<=[.!?])\s+/);
  if (sentences.length <= 2) return [text];

  const groups: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const group = sentences.slice(i, i + 2).join(" ").trim();
    if (group) groups.push(group);
  }
  return groups.length > 0 ? groups : [text];
}

function typingDelayFor(text: string): number {
  const ms = Math.round(text.length * 55);
  return Math.max(1200, Math.min(4500, ms));
}

function loadProfileCache() {
  try {
    const raw = localStorage.getItem("user_profile");
    if (raw) return JSON.parse(raw);
  } catch {
    /* noop */
  }
  return null;
}

function TypingIndicator({ kind = "text" }: { kind?: "text" | "audio" }) {
  return (
    <div className="flex justify-start mb-2 maya-chat-msg">
      <div
        className="rounded-[10px] px-4 py-3"
        style={{
          background: "rgba(167,139,250,0.12)",
          border: "1px solid rgba(167,139,250,0.28)",
          display: "inline-flex",
          alignItems: "center",
        }}
      >
        {kind === "audio" ? (
          <Mic
            className="size-5"
            style={{ color: "var(--maya-secondary)", animation: "mayaMicPulse 1.1s ease-in-out infinite" }}
          />
        ) : (
          <span className="flex items-center gap-1.5" style={{ height: 16 }}>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-2 rounded-full"
                style={{
                  background: "var(--maya-secondary)",
                  animation: "mayaTypingDot 1.2s ease-in-out infinite",
                  animationDelay: `${i * 0.15}s`,
                }}
              />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────

export default function MayaChatPage() {
  const { t, lang } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();

  // ── Hooks ──
  const { viewportH, keyboardOpen } = useViewportHeight();
  const messagesRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // ── State ──
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(() => searchParams.get("draft") ?? "");
  // Mensagem da Maya vinda da home que o usuário está respondendo — "quote"
  // estilo WhatsApp acima do input. NÃO entra no texto que ele envia; o X a remove.
  const [replyTo, setReplyTo] = useState<string | null>(() => searchParams.get("context"));
  // Espelha `replyTo` num ref p/ o fluxo de voz ler o valor no instante do envio
  // (a closure do effect que dispara o envio não enxerga o state mais novo).
  const replyToRef = useRef<string | null>(null);
  useEffect(() => {
    replyToRef.current = replyTo;
  }, [replyTo]);
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [showLoadMore, setShowLoadMore] = useState(false);
  const [userName, setUserName] = useState("");
  const [selectedImages, setSelectedImages] = useState<string[]>([]); // base64 previews
  const [uploadingImages, setUploadingImages] = useState(false);
  const [viewerImage, setViewerImage] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingStream, setRecordingStream] = useState<MediaStream | null>(null);
  const [voiceBlob, setVoiceBlob] = useState<{ blob: Blob; mime: string; duration: number } | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [mayaRecording, setMayaRecording] = useState(false);
  // Ligação em tempo real (voz full-duplex) — terceira opção do composer.
  const [callState, setCallState] = useState<"idle" | "starting" | "active" | "ending">("idle");
  const [callError, setCallError] = useState<string | null>(null);

  // ── Refs ──
  const sentinelRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const nudgeActionRef = useRef<{ label: string; href: string } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceProcessingRef = useRef(false);
  const recordingStartRef = useRef(0); // epoch ms — p/ cronometrar a duração do áudio
  // Payload de voz retido p/ reenvio (blob/mime/duração por clientId — não persiste).
  const voicePayloadsRef = useRef<Map<string, { blob: Blob; mime: string; duration: number }>>(new Map());
  // Marca que a recuperação de resposta órfã já rodou nesta montagem (evita
  // disparar de novo a cada mudança de mensagens).
  const didRecoverRef = useRef(false);

  // ── Presença (online / digitando / visto por último) ──
  const [presence, setPresence] = useState<"online" | "lastSeen">("online");
  // Instante da última atividade (mensagem enviada/recebida). Semeado do
  // histórico no load; atualizado para "agora" a cada nova troca.
  const lastActivityAtRef = useRef(Date.now());

  // ── Ligação em tempo real (voz full-duplex, terceira opção do composer) ──
  const { status: callStatus, isSpeaking, startSession, endSession } = useConversation();

  // Re-busca o histórico do servidor (após a ligação, o webhook já persistiu os
  // turnos no chat_messages — a conversa aparece aqui sem recarregar a página).
  const refreshMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/maya/messages", { cache: "no-store" });
      const data = await res.json();
      const serverMsgs: Message[] = Array.isArray(data)
        ? (data as Array<{
            role: string; content: string; image_urls?: string[]; audio_url?: string | null;
            audio_duration?: number | null; created_at: string;
          }>)
            .map(mapServerMessage)
            .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
        : [];
      setMessages(serverMsgs);
      if (serverMsgs.length > 0) {
        localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(serverMsgs.slice(-50)));
      }
      const latest = serverMsgs[serverMsgs.length - 1];
      if (latest?.createdAt) lastActivityAtRef.current = latest.createdAt;
    } catch {
      /* mantém o histórico atual */
    }
  }, []);

  const finishCall = useCallback(() => {
    setCallState("idle");
    markMayaHomeStale();
    refreshMessages();
    // O webhook pós-chamada da ElevenLabs persiste os turnos alguns segundos
    // depois do fim da ligação — re-busca de novo para capturar a conversa.
    setTimeout(() => refreshMessages(), 3500);
  }, [refreshMessages]);

  const startCall = useCallback(async () => {
    if (callState !== "idle") return;
    setCallError(null);
    setCallState("starting");

    // Microfone primeiro (melhor UX + trata permissão bloqueada pelo navegador).
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setCallState("idle");
      setCallError(t("maya_call_mic_denied"));
      return;
    }

    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await fetch("/api/maya/realtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timezone: tz,
          localHour: new Date().getHours(),
          localDate: formatDate(),
        }),
      });
      if (!res.ok) throw new Error("realtime api error");
      const data = await res.json();
      if (!data.signedUrl) throw new Error("sem signedUrl");

      await startSession({ signedUrl: data.signedUrl, connectionType: "websocket" });
      setCallState("active");
    } catch (err) {
      console.error("[call] start error:", err);
      setCallState("idle");
      setCallError(t("maya_call_error"));
    }
  }, [callState, startSession, t]);

  const endCall = useCallback(async () => {
    setCallState("ending");
    try {
      await endSession();
    } catch {
      /* o status cai para "disconnected" e o effect abaixo limpa */
    }
  }, [endSession]);

  // Quando a ligação termina (encerrada pelo usuário ou pela Maya/remoto), limpa.
  useEffect(() => {
    if ((callState === "active" || callState === "ending") && callStatus === "disconnected") {
      finishCall();
    }
  }, [callState, callStatus, finishCall]);

  // Instante (raw) da última mensagem da Maya, para o "Visto por último ...".
  const lastMayaSeenAt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant" && m.createdAt) return m.createdAt;
    }
    return null;
  }, [messages]);

  // Vira "Visto por último" após IDLE_MS sem atividade.
  useEffect(() => {
    const check = () => {
      if (Date.now() - lastActivityAtRef.current > IDLE_MS) setPresence("lastSeen");
    };
    const id = setInterval(check, 15000);
    return () => clearInterval(id);
  }, []);

  // ── Chat scroll management ──
  const { handleScroll, isAtBottomRef, unread, jumpToLatest, scrollToBottom } = useChatScroll({
    containerRef: messagesRef,
    bottomRef,
    messageCount: messages.length,
    typing,
    hydrated,
  });

  // ── Keep messages visible when typing or keyboard changes viewport ──
  // Direct scrollTop — no ResizeObserver, no rAF timing issues.
  // Fires on every keystroke AND viewport change (keyboard open/close).
  useEffect(() => {
    // Respeita quem está lendo mensagens antigas — não arrasta de volta pro fim
    if (!isAtBottomRef.current) return;
    const mc = messagesRef.current;
    if (!mc) return;
    mc.scrollTop = mc.scrollHeight;
  }, [input, viewportH]);

  // ── Populate + focus contentEditable if draft param ──
  useEffect(() => {
    const draft = searchParams.get("draft");
    if (draft && textareaRef.current) {
      textareaRef.current.textContent = draft;
      setTimeout(() => textareaRef.current?.focus(), 300);
    }
  }, [searchParams]);

  // ── Load messages + profile (unified) ──
  useEffect(() => {
    // Profile from localStorage (instant, for greeting)
    const cache = loadProfileCache();
    if (cache?.name) setUserName(cache.name);

    // Load messages from server
    fetch("/api/maya/messages", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        const serverMsgs: Message[] = Array.isArray(data)
          ? data
              .sort((a: Message, b: Message) =>
                (a as unknown as { created_at: string }).created_at?.localeCompare?.(
                  (b as unknown as { created_at: string }).created_at,
                ) ?? 0,
              )
              .map((m: unknown) => {
                const msg = m as { role: string; content: string; image_urls?: string[]; audio_url?: string; audio_duration?: number; created_at: string };
                // Semeia a última atividade com a mensagem mais recente (o sort
                // acima é ascendente, então a última iteração é a mais nova).
                if (msg.created_at) lastActivityAtRef.current = new Date(msg.created_at).getTime();
                return {
                  role: msg.role as "user" | "assistant",
                  content: msg.content,
                  imageUrls: msg.image_urls || [],
                  audioUrl: msg.audio_url || null,
                  audioDuration: typeof msg.audio_duration === "number" ? msg.audio_duration : undefined,
                  time: new Date(msg.created_at).toLocaleTimeString(getLocale(), {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                  date: localDateFromTimestamp(msg.created_at),
                  createdAt: msg.created_at ? new Date(msg.created_at).getTime() : undefined,
                };
              })
          : [];

        // If arriving from Maya home nudge, inject context message
        const contextMsg = searchParams.get("context");
        let initialMessages = serverMsgs;
        if (contextMsg) {
          const contextAlreadyPresent = serverMsgs.some(
            (m: Message) => m.role === "assistant" && m.content === contextMsg
          );
          if (!contextAlreadyPresent) {
            const contextEntry: Message = {
              role: "assistant",
              content: contextMsg,
              time: formatTime(),
              date: formatDate(),
              createdAt: Date.now(),
              synced: false, // efêmero: não vai para o banco (assistant é server-side)
              clientId: HOME_CONTEXT_ID,
            };
            initialMessages = [...serverMsgs, contextEntry];
            // Não persiste aqui: mensagens "assistant" são gravadas só server-side.
            // A saudação vinda da home é contexto efêmero (já existe na home).
          }
        }

        setMessages(initialMessages);
        if (initialMessages.length > 0) {
          localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(serverMsgs.slice(-50)));
        }
        setHydrated(true);
        // Se chegou de um nudge (contexto novo agora), a Maya acabou de "falar" → online.
        if (contextMsg) lastActivityAtRef.current = Date.now();
        setPresence(Date.now() - lastActivityAtRef.current > IDLE_MS ? "lastSeen" : "online");
      })
      .catch(() => {
        // Server unreachable — use localStorage as fallback
        try {
          const cached = localStorage.getItem(CHAT_CACHE_KEY);
          if (cached) setMessages(JSON.parse(cached));
        } catch {
          /* noop */
        }
        setHydrated(true);
      });

    // Also fetch fresh profile from API
    fetch("/api/profile")
      .then((r) => r.json())
      .then((data) => {
        if (data.name) setUserName(data.name);
      })
      .catch(() => {});
  }, []);

  // ── Load proactive nudge ──
  useEffect(() => {
    fetch("/api/maya/nudge")
      .then((r) => r.json())
      .then((data) => {
        if (data.nudges?.length > 0) {
          const nudge = data.nudges[0];
          if (nudge.action) nudgeActionRef.current = nudge.action;
          fetch("/api/maya/nudge", { method: "POST" })
            .then(() => {
              const now = formatTime();
              const today = formatDate();
              setMessages((prev) => {
                if (prev.some((m) => m.content === nudge.message)) return prev;
                return [
                  ...prev,
                  {
                    role: "assistant",
                    content: nudge.message,
                    time: now,
                    date: today,
                    action: nudge.action,
                  },
                ];
              });
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  // ── Save to localStorage on changes + page hide ──
  useEffect(() => {
    if (!hydrated || messages.length === 0) return;
    const save = () =>
      localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(messages.slice(-50)));
    save();
    window.addEventListener("beforeunload", save);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) save();
    });
    return () => {
      window.removeEventListener("beforeunload", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [messages, hydrated]);

  // ── Deliver AI response in parts (simulated streaming) ──
  const deliverParts = useCallback(
    async (parts: string[], baseMessages: Message[]) => {
      sendingRef.current = true;
      let current = [...baseMessages];
      lastActivityAtRef.current = Date.now();
      setPresence("online");

      // Maya leu a mensagem e vai começar a digitar → 2 vistos coloridos.
      setMessages((prev) => {
        const read = [...prev];
        for (let i = read.length - 1; i >= 0; i--) {
          if (read[i].role === "user") {
            read[i] = { ...read[i], status: "read" };
            break;
          }
        }
        return read;
      });

      for (let i = 0; i < parts.length; i++) {
        setTyping(true);
        await new Promise((r) => setTimeout(r, typingDelayFor(parts[i])));
        setTyping(false);
        current = [
          ...current,
          {
            role: "assistant" as const,
            content: parts[i],
            time: formatTime(),
            date: formatDate(),
            createdAt: Date.now(),
          },
        ];
        setMessages(current);
        // A resposta já é persistida server-side em /api/maya — aqui só anima.
        if (i < parts.length - 1) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      sendingRef.current = false;
    },
    [],
  );

  // ── Recuperação de resposta órfã ──
  // Se o histórico carrega com a última mensagem sendo do usuário (enviada mas a
  // Maya não respondeu — ex.: o app fechou no meio do envio), regenera a fala.
  // A mensagem do usuário já está persistida; aqui NÃO re-persistimos (evita
  // duplicar), apenas chamamos /api/maya de novo.
  const recoverOrphanedReply = useCallback(
    async (list: Message[]) => {
      const last = list[list.length - 1];
      if (!last || last.role !== "user" || last.audioUrl || last.clientId) return;

      setSending(true);
      sendingRef.current = true;
      lastActivityAtRef.current = Date.now();
      setPresence("online");

      try {
        const contextMsgs = list.slice(-40).map(({ role, content, imageUrls, date, time }) => ({
          role,
          content,
          image_urls: imageUrls,
          date,
          time,
        }));
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const res = await fetch("/api/maya", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: contextMsgs,
            timezone: tz,
            localHour: new Date().getHours(),
            localDate: formatDate(),
          }),
        });
        if (!res.ok) throw new Error("API error");
        const data = await res.json();
        const parts = splitIntoParts(data.reply);
        setSending(false);
        sendingRef.current = false;
        deliverParts(parts, list);
      } catch {
        setSending(false);
        sendingRef.current = false;
        // Marca a última mensagem como falha → mostra o botão "Reenviar".
        setMessages((prev) =>
          prev.map((m, i) =>
            i === prev.length - 1 && m.role === "user"
              ? { ...m, failed: true, status: "sent" }
              : m,
          ),
        );
        setPresence("lastSeen");
      }
    },
    [deliverParts],
  );

  // Dispara a recuperação uma única vez, assim que o histórico é hidratado.
  useEffect(() => {
    if (!hydrated || didRecoverRef.current) return;
    didRecoverRef.current = true;
    recoverOrphanedReply(messages);
  }, [hydrated, messages, recoverOrphanedReply]);

  // ── Load older messages ──
  const loadOlder = async () => {
    if (messages.length === 0) return;
    const oldest = messages[0];
    if (!oldest?.date) return;
    const res = await fetch(
      `/api/maya/messages?before=${oldest.date}T${oldest.time}:00`,
    );
    if (res.ok) {
      const older: Message[] = (await res.json())
        .sort((a: { created_at: string }, b: { created_at: string }) =>
          a.created_at.localeCompare(b.created_at),
        )
        .map((m: { role: string; content: string; image_urls?: string[]; audio_url?: string; created_at: string }) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
          imageUrls: m.image_urls || [],
          audioUrl: m.audio_url || null,
          time: new Date(m.created_at).toLocaleTimeString(getLocale(), {
            hour: "2-digit",
            minute: "2-digit",
          }),
          date: localDateFromTimestamp(m.created_at),
        }));
      if (older.length > 0) {
        setMessages((prev) => [...older, ...prev]);
      }
      setShowLoadMore(older.length >= 200);
    }
  };

  // ── IntersectionObserver for "load older" sentinel ──
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && hydrated && messages.length >= 200) {
        setShowLoadMore(true);
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hydrated, messages.length]);

  // ── Image picker handlers ──
  const handleFileSelect = async (inputEl: HTMLInputElement) => {
    const files = inputEl.files;
    if (!files) return;

    const remaining = 3 - selectedImages.length;
    const toProcess = Array.from(files).slice(0, remaining);

    for (const file of toProcess) {
      try {
        // Fotos no chat costumam ser prints de conversa/recibos — precisam de
        // mais resolução que os 512px padrão para o texto continuar legível.
        const base64 = await compressImage(file, { maxDim: 1568, quality: 0.85 });
        setSelectedImages((prev) => [...prev, base64]);
      } catch {
        // skip corrupted files
      }
    }
    // Reset input so the same file can be selected again
    inputEl.value = "";
  };

  // Create the file picker on demand (NOT a persistent hidden <input>) so the
  // iOS keyboard accessory bar (prev/next form navigation) never appears.
  const openFilePicker = (opts: { capture?: boolean; multiple?: boolean }) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (opts.capture) input.setAttribute("capture", "environment");
    if (opts.multiple) input.multiple = true;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.top = "0";
    input.onchange = () => {
      handleFileSelect(input);
      input.remove();
    };
    document.body.appendChild(input);
    input.click();
  };

  const removeSelectedImage = (index: number) => {
    setSelectedImages((prev) => prev.filter((_, i) => i !== index));
  };

  // ── Envio de texto (reutilizado pelo "Reenviar") ──
  // Persiste (só na 1ª tentativa), chama a Maya e, em caso de erro, marca a
  // mensagem como "não enviada" — sem resposta genérica da Maya.
  const performTextSend = useCallback(
    async (msg: Message, list: Message[], homeContext?: { content: string; client_id: string } | null) => {
      const clientId = msg.clientId!;
      const patch = (p: Partial<Message>) =>
        setMessages((prev) =>
          prev.map((m) => (m.clientId === clientId ? { ...m, ...p } : m)),
        );

      patch({ sending: true, failed: false, status: "sent" });
      setSending(true);
      sendingRef.current = true;
      lastActivityAtRef.current = Date.now();
      setPresence("online");
      // A conversa pode mudar a fala da home → marca como obsoleta para a home
      // mostrar "carregando" (em vez da fala antiga) na próxima visita.
      markMayaHomeStale();

      // Persiste a mensagem do usuário (só na 1ª tentativa — evita duplicar no reenvio).
      // client_id + upsert server-side tornam o persist idempotente: um retry de
      // rede não cria a mensagem duas vezes.
      if (!msg.synced) {
        const ok = await persistWithRetry(
          [{ role: "user", content: msg.content, image_urls: msg.imageUrls, client_id: clientId }],
          homeContext,
        );
        if (ok) patch({ synced: true, status: "delivered" });
      }

      try {
        const contextMsgs = list.slice(-40).map(({ role, content, imageUrls, date, time }) => ({
          role,
          content,
          image_urls: imageUrls,
          date,
          time,
        }));
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const res = await fetch("/api/maya", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: contextMsgs,
            timezone: tz,
            localHour: new Date().getHours(),
            localDate: formatDate(),
          }),
        });
        if (!res.ok) throw new Error("API error");
        const data = await res.json();
        const parts = splitIntoParts(data.reply);
        setSending(false);
        sendingRef.current = false;
        // Base limpa: tira o estado de erro da mensagem antes de "entregar" a resposta.
        const clean = list.map((m): Message =>
          m.clientId === clientId
            ? { ...m, failed: false, sending: false, status: "read" }
            : m,
        );
        deliverParts(parts, clean);
      } catch {
        patch({ sending: false, failed: true, status: "sent" });
        setSending(false);
        sendingRef.current = false;
        // API falhou / sem conexão → a Maya não está de fato "online" agora.
        setPresence("lastSeen");
      }
    },
    [deliverParts],
  );

  const sendMessage = useCallback(async () => {
    const trimmed = input.trim();
    const hasImages = selectedImages.length > 0;
    if ((!trimmed && !hasImages) || sending || sendingRef.current) return;

    // 1. Upload images to Supabase Storage (before creating the message)
    let uploadedPaths: string[] = [];
    if (hasImages) {
      setUploadingImages(true);
      try {
        uploadedPaths = await Promise.all(
          selectedImages.map((img) => uploadToCloud(img, "chat")),
        );
      } catch {
        setUploadingImages(false);
        // TODO: show toast/error to user
        return;
      }
    }

    const now = formatTime();
    const nowDate = formatDate();
    const clientId = `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const userMsg: Message = {
      role: "user",
      content: trimmed || "📷",
      imageUrls: uploadedPaths,
      time: now,
      date: nowDate,
      status: "sent",
      clientId,
    };
    // Respondendo à mensagem da home? Persiste essa fala como mensagem real da
    // Maya (para não sumir ao recarregar) junto com a resposta do usuário.
    const homeContext = replyToRef.current
      ? { content: replyToRef.current, client_id: `home-context-${nowDate}` }
      : null;

    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput("");
    setReplyTo(null);
    replyToRef.current = null;
    if (textareaRef.current) textareaRef.current.textContent = "";
    setSelectedImages([]);
    setUploadingImages(false);

    // Safety net: keep keyboard open after send
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });

    performTextSend(userMsg, updated, homeContext);
  }, [input, sending, messages, selectedImages, performTextSend]);

  // ── Voz (gravação turno-a-turno → /api/maya/voice) ──
  const pickVoiceMime = () => {
    if (typeof MediaRecorder === "undefined") return "";
    for (const m of ["audio/webm", "audio/mp4", "audio/ogg"]) {
      try {
        if (MediaRecorder.isTypeSupported(m)) return m;
      } catch {
        /* noop */
      }
    }
    return "";
  };

  const startRecording = useCallback(async () => {
    if (recording || sending || typing) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      setRecordingStream(stream);
      const mime = pickVoiceMime();
      // Bitrate fixo baixo (48kbps) p/ voz: um áudio longo (ex.: 3min) fica ~1.2MB,
      // longe do limite de body da Vercel (4.5MB) e mais rápido de subir/transcrever.
      const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48000 });
      mediaRecorderRef.current = rec;
      audioChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        setRecordingStream(null);
        const chunks = audioChunksRef.current;
        if (!chunks.length) {
          setRecording(false);
          return;
        }
        const type = rec.mimeType || mime || "audio/webm";
        const duration = Math.max(0, (Date.now() - recordingStartRef.current) / 1000);
        setVoiceBlob({ blob: new Blob(chunks, { type }), mime: type, duration });
        setRecording(false);
      };
      recordingStartRef.current = Date.now();
      rec.start();
      setRecording(true);
      setVoiceNotice(null);
    } catch {
      setRecording(false);
      setVoiceNotice(t("maya_voice_error"));
    }
  }, [recording, sending, typing, t]);

  const stopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        /* noop */
      }
    }
  }, []);

  // ── Envio de voz (reutilizado pelo "Reenviar") ──
  // STT → responde → toca a voz da Maya. Fluxo visual humanizado (estilo
  // WhatsApp): card "enviando" → 1 check → 2 checks → 2 checks azuis → "Maya
  // gravando áudio" → resposta em voz. Em erro, marca a nota como "não enviada"
  // — sem resposta genérica da Maya.
  const performVoiceSend = useCallback(
    async (payload: {
      blob: Blob;
      mime: string;
      duration: number;
      clientId: string;
      isResend: boolean;
      existingTranscript?: string; // já transcrito (reenvio pós-STT) → pula a etapa 1
      homeContext?: { content: string; client_id: string } | null;
    }) => {
      const { blob, mime, duration: recDuration, clientId, isResend, existingTranscript, homeContext } = payload;
      const patch = (p: Partial<Message>) =>
        setMessages((prev) =>
          prev.map((m) => (m.clientId === clientId ? { ...m, ...p } : m)),
        );
      markMayaHomeStale();

      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      // Força o scroll pro fim (só no fluxo de voz), aguardando um frame p/ o
      // novo conteúdo (transcrição/resposta) entrar no DOM antes de rolar.
      const scrollNow = () =>
        requestAnimationFrame(() => requestAnimationFrame(() => scrollToBottom("instant")));

      setSending(true);
      sendingRef.current = true;
      lastActivityAtRef.current = Date.now();
      setPresence("online");

      if (!isResend) {
        // Nota de voz do usuário aparece de imediato (esqueleto pulsante),
        // enquanto a transcrição ainda está processando.
        setMessages((prev) => [
          ...prev,
          {
            role: "user",
            content: "",
            voiceNote: true,
            clientId,
            time: formatTime(),
            date: formatDate(),
            status: "sent",
            pending: true,
            audioDuration: recDuration,
          },
        ]);
      } else {
        patch({ sending: true, failed: false, pending: true });
      }

      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const localDate = formatDate();
        const localHour = new Date().getHours();

        // ── Etapa 1/3: transcrição (STT). No reenvio, se a fala já foi transcrita
        // e persistida (falhou a resposta, não a transcrição), pula esta etapa. ──
        let transcript = (existingTranscript || "").trim();
        let userAudioUrl: string | null = null;
        let audioDuration: number = recDuration;

        if (!transcript) {
          const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
          const fd = new FormData();
          fd.append("audio", blob, `audio.${ext}`);
          fd.append("clientId", clientId);
          fd.append("timezone", tz);
          fd.append("localHour", String(localHour));
          fd.append("localDate", localDate);
          if (homeContext) {
            fd.append("homeContext", homeContext.content);
            fd.append("homeContextClientId", homeContext.client_id);
          }

          const res = await fetch("/api/maya/voice", { method: "POST", body: fd });
          if (!res.ok) {
            console.error("[voice] transcribe status", res.status, await res.text().catch(() => ""));
            throw new Error("transcribe error");
          }
          const data = await res.json();
          transcript = (data.transcript || "").trim();
          userAudioUrl = data.userAudioUrl || null;
          audioDuration = data.audioDuration ?? recDuration;
        }

        // Transcrição preenche a nota de voz (sai do esqueleto) → 1 check.
        const transcriptPatch: Partial<Message> = {
          content: transcript,
          status: "sent",
          pending: false,
          sending: false,
          failed: false,
        };
        if (!existingTranscript) {
          // recém-transcrito → atualiza o áudio da nota de voz
          transcriptPatch.audioUrl = userAudioUrl;
          transcriptPatch.audioDuration = audioDuration;
        }
        patch(transcriptPatch);
        scrollNow(); // mostra a transcrição inteira (de baixo p/ cima)

        // 2 checks (entregue)…
        await sleep(1200);
        patch({ status: "delivered" });

        // …2 checks azuis (lido).
        await sleep(1200);
        patch({ status: "read" });

        // Maya "lê" a mensagem antes de responder — tempo proporcional ao tamanho.
        const readingSeconds = Math.min(6, Math.max(2, transcript.length / 30));
        await sleep(Math.round(readingSeconds * 1000));

        // ── Etapa 2/3: resposta (LLM, mesmo pipeline do chat) ──
        const replyRes = await fetch("/api/maya/voice/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript, timezone: tz, localHour, localDate }),
        });
        if (!replyRes.ok) {
          console.error("[voice] reply status", replyRes.status, await replyRes.text().catch(() => ""));
          throw new Error("reply error");
        }
        const replyData = await replyRes.json();
        const reply = (replyData.reply || "").trim();
        const assistantMessageId = (replyData.assistantMessageId as string | null) ?? null;

        // ── Etapa 3/3: voz (TTS). "Maya gravando áudio" enquanto sintetiza. Se
        // falhar, a resposta vira texto — degrada, não derruba a conversa. ──
        setMayaRecording(true);
        scrollNow();

        let assistantAudioUrl: string | null = null;
        let ttsError: string | null = null;
        try {
          const ttsRes = await fetch("/api/maya/voice/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reply, assistantMessageId, language: lang }),
          });
          if (ttsRes.ok) {
            const ttsData = await ttsRes.json();
            assistantAudioUrl = ttsData.audioUrl || null;
            ttsError = ttsData.ttsError || null;
          } else {
            ttsError = `tts http ${ttsRes.status}`;
          }
        } catch (ttsErr) {
          ttsError = String(ttsErr);
          console.warn("[voice] TTS falhou:", ttsErr);
        }

        setMayaRecording(false);

        // Resposta da Maya (voz ou texto).
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: reply,
            time: formatTime(),
            date: formatDate(),
            createdAt: Date.now(),
            audioUrl: assistantAudioUrl,
          },
        ]);
        scrollNow();

        // Toca a voz da Maya (desktop). No iOS o autoplay é bloqueado — o usuário
        // usa o play da bolha de áudio, que é gesto e sempre funciona.
        if (assistantAudioUrl) {
          const url = photoUrl(assistantAudioUrl);
          if (url) new Audio(url).play().catch((e) => console.warn("[voice] autoplay bloqueado:", e));
        } else if (ttsError) {
          console.warn("[voice] TTS falhou no servidor:", ttsError);
        }

        voicePayloadsRef.current.delete(clientId); // enviou — não precisa mais reenviar
      } catch (e) {
        console.error("[voice] erro:", e);
        setPresence("lastSeen");
        setMayaRecording(false);
        patch({ pending: false, sending: false, failed: true, status: "sent" });
      } finally {
        setMayaRecording(false);
        setSending(false);
        sendingRef.current = false;
      }
    },
    [scrollToBottom, lang],
  );

  // Dispara o envio de voz quando uma gravação é concluída (voiceBlob).
  useEffect(() => {
    if (!voiceBlob || voiceProcessingRef.current) return;
    voiceProcessingRef.current = true;
    const { blob, mime, duration } = voiceBlob;
    const clientId = `v-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Respondendo à mensagem da home? Persiste essa fala como mensagem real e
    // fecha o quote — mesmo comportamento do envio por texto.
    const homeContext = replyToRef.current
      ? { content: replyToRef.current, client_id: `home-context-${formatDate()}` }
      : null;
    setReplyTo(null);
    replyToRef.current = null;
    voicePayloadsRef.current.set(clientId, { blob, mime, duration });
    performVoiceSend({ blob, mime, duration, clientId, isResend: false, homeContext }).finally(() => {
      voiceProcessingRef.current = false;
      setVoiceBlob(null);
    });
  }, [voiceBlob, performVoiceSend]);

  // Reenviar (texto ou voz) — o botão some quando o envio tem sucesso.
  const resendMessage = useCallback(
    (msg: Message) => {
      if (!msg.clientId || msg.sending || sending || sendingRef.current) return;
      if (msg.voiceNote) {
        const payload = voicePayloadsRef.current.get(msg.clientId);
        if (!payload) return;
        performVoiceSend({
          blob: payload.blob,
          mime: payload.mime,
          duration: payload.duration,
          clientId: msg.clientId,
          isResend: true,
          existingTranscript: msg.content?.trim() || undefined,
        });
      } else {
        performTextSend(msg, messages);
      }
    },
    [performVoiceSend, performTextSend, sending, messages],
  );

  // Auto-limpa o aviso de microfone após alguns segundos.
  useEffect(() => {
    if (!voiceNotice) return;
    const id = setTimeout(() => setVoiceNotice(null), 4000);
    return () => clearTimeout(id);
  }, [voiceNotice]);

  // ── Composer input + keyboard handler ──
  const handleComposerInput = (e: React.FormEvent<HTMLDivElement>) => {
    setInput((e.target as HTMLElement).innerText);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  };

  // ── Derived ──
  const welcomeMessage = t("maya_welcome");
  const busy = sending || typing || uploadingImages;
  const showMic = !input.trim() && selectedImages.length === 0;
  const containerHeight =
    viewportH > 200 ? `${viewportH}px` : "100dvh";

  // ── Render ──
  return (
    <div
      className="flex flex-col"
      style={{
        height: containerHeight,
        background: "#090A10",
      }}
    >
      {/* ── Header ── */}
      <div
        className="shrink-0 flex items-center gap-3 px-4"
        style={{
          minHeight: 70,
          paddingTop: 12,
          background: "rgba(13,14,20,0.6)",
          borderBottom: "1px solid rgba(255,255,255,0.05)",
        }}
      >
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="size-9 flex items-center justify-center rounded-full transition-colors -ml-1"
          style={{ color: "#D8D2E7" }}
          aria-label={t("config_voltar")}
        >
          <ArrowLeft className="size-5" />
        </button>

        <MayaAvatar state="mini" size={38} />

        <div className="min-w-0">
          <p
            className="leading-tight"
            style={{ fontSize: 16, fontWeight: 600, color: "#FFFFFF" }}
          >
            Maya
          </p>
          <p
            className="leading-tight flex items-center gap-1.5"
            style={{ fontSize: 11.5, color: "#8A8794" }}
          >
            {hydrated ? (
              typing ? (
                <>{t("maya_digitando")}</>
              ) : mayaRecording ? (
                <>{t("maya_voice_recording_reply")}</>
              ) : presence === "lastSeen" && lastMayaSeenAt != null ? (
                <span>{formatLastSeen(lastMayaSeenAt + IDLE_MS, t)}</span>
              ) : (
                <>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      background: "#22C55E",
                      display: "inline-block",
                    }}
                  />
                  {t("maya_online")}
                </>
              )
            ) : (
              "carregando..."
            )}
          </p>
        </div>
      </div>

      {/* ── Messages ── */}
      {/* Absolutely positioned to the bottom of the flex area.
           This is the key: when the textarea grows, the flex area shrinks,
           but the messages stay anchored to the BOTTOM via CSS positioning.
           No JavaScript scroll manipulation needed. */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        <div
          ref={messagesRef}
          onScroll={handleScroll}
          className="absolute bottom-0 left-0 right-0 overflow-y-auto px-3 pt-3 pb-1"
          style={{
            maxHeight: "100%",
            display: "flex",
            flexDirection: "column",
            overflowAnchor: "none",
          }}
        >
        {/* Sentinel for loading older messages */}
        <div ref={sentinelRef} style={{ height: 1, flexShrink: 0 }} />

        {/* "Load older" button */}
        {showLoadMore && (
          <div style={{ textAlign: "center", padding: "8px 0" }}>
            <button
              type="button"
              onClick={loadOlder}
              style={{
                padding: "6px 14px",
                borderRadius: 9999,
                border: "1px solid rgba(167,139,250,0.2)",
                background: "transparent",
                color: "var(--maya-secondary)",
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              ↑ Mensagens anteriores
            </button>
          </div>
        )}

        {/* Welcome message (empty state) */}
        {hydrated && messages.length === 0 && welcomeMessage && (
          <div className="flex justify-start pt-12 maya-chat-msg">
            <div
              className="px-4 py-3 text-center"
              style={{
                background: "#0D0E14",
                color: "#D8D2E7",
                borderRadius: "10px",
                fontSize: 15,
                lineHeight: 1.4,
                maxWidth: "88%",
              }}
            >
              <div className="whitespace-pre-line">{welcomeMessage}</div>
            </div>
          </div>
        )}

        {/* Message bubbles */}
        {messages.map((msg, i) => {
          const isAssistant = msg.role === "assistant";
          const status: "sent" | "delivered" | "read" = msg.status ?? "read";
          const isVoice = !!(msg.audioUrl || msg.voiceNote);
          const prevMsg = i > 0 ? messages[i - 1] : null;

          let separatorLabel: string | null = null;
          if (!msg.date) {
            if (!prevMsg || prevMsg.date != null) {
              separatorLabel = t("ins_mensagens_anteriores");
            }
          } else {
            const prevDate = prevMsg?.date ?? null;
            if (msg.date !== prevDate)
              separatorLabel = getDateLabel(msg.date, t);
          }

          // Spacing: tighter within the same author's sequence, looser on
          // context change (author switch or date break).
          const sameAuthor = prevMsg && prevMsg.role === msg.role && !separatorLabel;
          const gap = separatorLabel ? 16 : sameAuthor ? 12 : 22;

          return (
            <div key={i} className="maya-chat-msg">
              {separatorLabel && <DateSeparator label={separatorLabel} />}
              <div
                className={`flex ${isAssistant ? "justify-start" : "justify-end"}`}
                style={{ marginBottom: msg.failed ? 4 : gap }}
              >
                <div
                  className="whitespace-pre-line"
                  style={{
                    maxWidth: isVoice ? undefined : isAssistant ? "88%" : "78%",
                    background: isAssistant ? "#0D0E14" : "var(--maya-primary)",
                    color: isAssistant ? "#D8D2E7" : "#FFFFFF",
                    borderRadius: isAssistant
                      ? "10px"
                      : "16px 16px 5px 16px",
                    padding: "10px 13px",
                    fontSize: 15,
                    fontWeight: 400,
                    lineHeight: 1.4,
                    position: msg.pending && !msg.voiceNote ? "relative" : undefined,
                    overflow: msg.pending && !msg.voiceNote ? "hidden" : undefined,
                  }}
                >
                  {msg.pending && !msg.voiceNote && (
                    <span
                      aria-hidden
                      style={{
                        position: "absolute",
                        inset: 0,
                        background:
                          "linear-gradient(100deg, transparent 25%, rgba(255,255,255,0.14) 50%, transparent 75%)",
                        animation: "shimmer 1.7s ease-in-out infinite",
                      }}
                    />
                  )}
                  {isVoice ? (
                    <VoiceNote
                      path={msg.audioUrl ?? null}
                      transcript={msg.content}
                      variant={isAssistant ? "assistant" : "user"}
                      loading={!!(msg.pending && msg.voiceNote)}
                      duration={msg.audioDuration ?? null}
                      time={msg.time}
                      status={!isAssistant ? status : undefined}
                    />
                  ) : (
                    msg.content
                  )}
                  {isVoice && msg.pending && msg.voiceNote && (msg.audioDuration ?? 0) >= 30 && (
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: 11.5,
                        lineHeight: 1.4,
                        color: "rgba(255,255,255,0.6)",
                      }}
                    >
                      {t("maya_voice_long")}
                    </div>
                  )}
                  {/* Images attached to the message */}
                  {msg.imageUrls && msg.imageUrls.length > 0 && (
                    <div
                      className={`grid gap-1 mt-1.5 ${
                        msg.imageUrls.length === 1 ? "grid-cols-1" : "grid-cols-2"
                      }`}
                    >
                      {msg.imageUrls.map((path, idx) => (
                        <img
                          key={idx}
                          src={photoUrl(path)!}
                          alt={`Foto ${idx + 1}`}
                          className="w-full object-cover rounded-md cursor-pointer"
                          style={{
                            maxHeight: msg.imageUrls!.length === 1 ? 200 : 120,
                          }}
                          onClick={() => setViewerImage(photoUrl(path)!)}
                        />
                      ))}
                    </div>
                  )}
                  {msg.action && (
                    <a
                      href={msg.action.href}
                      onClick={(e) => {
                        e.preventDefault();
                        router.push(msg.action!.href);
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        marginTop: 8,
                        padding: "6px 12px",
                        borderRadius: 8,
                        background: "var(--maya-primary)",
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: "none",
                      }}
                    >
                      {msg.action.label} →
                    </a>
                  )}
                  {/* Hora — só p/ mensagem de texto; a nota de voz renderiza a
                      hora dentro do próprio VoiceNote (na linha da transcrição). */}
                  {!isVoice && (
                    <span
                      className="whitespace-nowrap"
                      style={{
                        float: "right",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        margin: "8px -4px -6px 8px",
                        fontSize: 10.5,
                        fontWeight: 400,
                        lineHeight: 1,
                        color: isAssistant ? "rgba(216,210,231,0.45)" : "rgba(255,255,255,0.72)",
                      }}
                    >
                      {msg.time}
                      {!isAssistant && <MessageTicks status={status} />}
                    </span>
                  )}
                </div>
              </div>
              {!isAssistant && msg.failed && (
                <div
                  className="flex items-center justify-end gap-2"
                  style={{ marginBottom: gap }}
                >
                  <span style={{ color: "#F87171", fontSize: 11.5, fontWeight: 500 }}>
                    {t("maya_not_sent")}
                  </span>
                  <button
                    type="button"
                    onClick={() => resendMessage(msg)}
                    disabled={!!msg.sending || sending}
                    style={{
                      padding: "4px 12px",
                      borderRadius: 9999,
                      border: "1px solid rgba(248,113,113,0.5)",
                      background: "transparent",
                      color: "#F87171",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: msg.sending || sending ? "default" : "pointer",
                      opacity: msg.sending || sending ? 0.6 : 1,
                      fontFamily: "inherit",
                    }}
                  >
                    {msg.sending ? "…" : t("maya_resend")}
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {/* Indicador no corpo do chat — balão da Maya (3 pontos / microfone) */}
        {typing && <TypingIndicator kind="text" />}
        {mayaRecording && <TypingIndicator kind="audio" />}

        {/* Bottom sentinel — ResizeObserver uses this to scroll to bottom */}
        <div ref={bottomRef} style={{ flexShrink: 0 }} />
      </div>

      {/* Novas mensagens — aparece quando chega mensagem abaixo da posição de leitura */}
      {unread > 0 && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute left-1/2 -translate-x-1/2 bottom-3 z-10 inline-flex items-center rounded-full border-0 cursor-pointer"
          style={{
            background: "var(--maya-primary)",
            color: "#fff",
            padding: "8px 14px",
            fontSize: 13,
            fontWeight: 600,
            boxShadow: "0 4px 14px rgba(124,92,255,0.45)",
          }}
          aria-label={t("ver_novas_mensagens")}
        >
          <ArrowDown className="size-4" />
          <span style={{ marginLeft: 5 }}>{unread} nova{unread > 1 ? "s" : ""}</span>
        </button>
      )}
      </div>

      {/* ── Composer ── */}
      <div
        className="shrink-0 px-3 pt-2"
        style={{
          background: "rgba(13,14,20,0.7)",
          borderTop: "1px solid rgba(255,255,255,0.05)",
          paddingBottom: keyboardOpen
            ? "calc(8px + env(safe-area-inset-bottom, 0px))"
            : "calc(28px + env(safe-area-inset-bottom, 16px))",
        }}
      >
        {/* Sugestões — só antes da 1ª mensagem; somem de vez depois de enviar algo */}
        {hydrated &&
          !input.trim() &&
          !typing &&
          !sending &&
          selectedImages.length === 0 &&
          messages.length === 0 && (
            <div className="flex gap-2 overflow-x-auto pb-2 maya-chat-msg">
              {[
                t("maya_sugg_financas"),
                t("maya_sugg_rotina"),
                t("maya_sugg_dia_dificil"),
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setInput(chip);
                    const el = textareaRef.current;
                    if (el) {
                      el.textContent = chip;
                      const range = document.createRange();
                      const sel = window.getSelection();
                      range.selectNodeContents(el);
                      range.collapse(false);
                      sel?.removeAllRanges();
                      sel?.addRange(range);
                    }
                    textareaRef.current?.focus();
                  }}
                  className="shrink-0 px-3.5 py-1.5 rounded-full whitespace-nowrap border-0 cursor-pointer"
                  style={{
                    background: "rgba(124,92,255,0.12)",
                    border: "1px solid rgba(167,139,250,0.25)",
                    color: "#D8D2E7",
                    fontSize: 13,
                    fontWeight: 400,
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

        {/* Image previews */}
        {selectedImages.length > 0 && (
          <div className="flex gap-2 mb-2 overflow-x-auto">
            {selectedImages.map((img, i) => (
              <div key={i} className="relative shrink-0">
                <img
                  src={img}
                  alt={`Foto ${i + 1}`}
                  className="w-16 h-16 object-cover rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => removeSelectedImage(i)}
                  className="absolute -top-1.5 -right-1.5 size-5 rounded-full flex items-center justify-center text-white border-0 cursor-pointer"
                  style={{ background: "rgba(0,0,0,0.6)" }}
                  aria-label={t("remover_foto")}
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Attach menu */}
        {attachOpen && (
          <div
            className="mb-2 flex flex-col rounded-xl overflow-hidden"
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
            }}
          >
            <AttachMenuItem
              icon={<Camera className="size-4" />}
              label={t("maya_attach_photo")}
              onClick={() => {
                setAttachOpen(false);
                openFilePicker({ capture: true });
              }}
            />
            <AttachMenuItem
              icon={<ImageIcon className="size-4" />}
              label={t("maya_attach_gallery")}
              onClick={() => {
                setAttachOpen(false);
                openFilePicker({ multiple: true });
              }}
            />
          </div>
        )}

        {voiceNotice && (
          <div className="mb-2 text-center text-xs font-medium" style={{ color: "#FBBF24" }}>
            {voiceNotice}
          </div>
        )}

        {callError && (
          <div className="mb-2 text-center text-xs font-medium" style={{ color: "#F87171" }}>
            {callError}
          </div>
        )}

        {/* Reply/quote da home — "respondendo à Maya", com X para descartar */}
        {replyTo && (
          <div
            className="mb-2 flex items-center gap-2 rounded-xl px-3 py-2"
            style={{
              background: "rgba(124,92,255,0.10)",
              border: "1px solid rgba(167,139,250,0.25)",
            }}
          >
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-semibold" style={{ color: "#A78BFA" }}>
                {t("maya_replying_to")}
              </div>
              <div className="text-[13px] truncate" style={{ color: "#D8D2E7" }}>
                {replyTo}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setReplyTo(null);
                // Remove também a bolha efêmera da home do corpo do chat.
                setMessages((prev) => prev.filter((m) => m.clientId !== HOME_CONTEXT_ID));
              }}
              className="size-6 shrink-0 inline-flex items-center justify-center rounded-full border-0 cursor-pointer"
              style={{ background: "rgba(0,0,0,0.35)", color: "#fff" }}
              aria-label={t("remover_item")}
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          {/* Attach button */}
          <button
            type="button"
            onClick={() => setAttachOpen((v) => !v)}
            disabled={busy || recording}
            className="size-10 shrink-0 inline-flex items-center justify-center rounded-full border-0 cursor-pointer transition-transform active:scale-90 disabled:opacity-40"
            style={{ background: "rgba(124,92,255,0.14)", color: "#A78BFA" }}
            aria-label={t("anexar")}
          >
            <Plus className="size-5" />
          </button>

          {/* Ligar (voz em tempo real) — terceira opção, escondida até liberar a flag */}
          {ENABLE_MAYA_CALL && (
            <button
              type="button"
              onClick={startCall}
              disabled={busy || recording || callState !== "idle"}
              className="size-10 shrink-0 inline-flex items-center justify-center rounded-full border-0 cursor-pointer transition-transform active:scale-90 disabled:opacity-40"
              style={{ background: "rgba(124,92,255,0.14)", color: "#A78BFA" }}
              aria-label={t("maya_call_start")}
            >
              <Phone className="size-5" />
            </button>
          )}

          {recording ? (
            <div
              className="flex-1 rounded-[20px] border px-3 flex items-center justify-center"
              style={{
                background: "rgba(124,92,255,0.06)",
                borderColor: "rgba(167,139,250,0.28)",
                minHeight: 44,
                height: 44,
              }}
            >
              {recordingStream ? <RecordingWaveform stream={recordingStream} /> : null}
            </div>
          ) : (
            <div
              ref={textareaRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label={t("maya_placeholder")}
              data-placeholder={t("maya_placeholder")}
              enterKeyHint="send"
              onInput={handleComposerInput}
              onKeyDown={handleKeyDown}
              className="maya-chat-input flex-1 rounded-[20px] border px-4 py-2.5 focus:outline-none"
              style={{
                background: "rgba(255,255,255,0.04)",
                borderColor: "rgba(255,255,255,0.08)",
                color: "#D8D2E7",
                fontSize: 14,
                fontWeight: 400,
                lineHeight: 1.4,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                minHeight: 40,
                maxHeight: 120,
                overflowY: "auto",
              }}
            />
          )}

          {/* Mic / Send — alterna conforme há texto (padrão WhatsApp) */}
          {showMic ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={recording ? stopRecording : startRecording}
              disabled={busy && !recording}
              className="size-[42px] shrink-0 inline-flex items-center justify-center rounded-full border-0 cursor-pointer disabled:opacity-50 disabled:cursor-default transition-transform active:scale-90"
              style={{
                background: recording ? "#EF4444" : "var(--maya-primary)",
                boxShadow: recording
                  ? "0 4px 14px rgba(239,68,68,0.5)"
                  : "0 4px 14px rgba(124,92,255,0.35)",
              }}
              aria-label={recording ? t("maya_voice_stop") : t("maya_voice_button")}
            >
              {recording ? (
                <Square className="size-[16px]" color="#fff" />
              ) : (
                <Mic className="size-[18px]" color="#fff" />
              )}
            </button>
          ) : (
            <button
              type="button"
              tabIndex={-1}
              className="size-[42px] shrink-0 inline-flex items-center justify-center rounded-full border-0 cursor-pointer disabled:opacity-50 disabled:cursor-default"
              style={{
                background: "var(--maya-primary)",
                boxShadow: "0 4px 14px rgba(124,92,255,0.35)",
              }}
              onClick={() => {
                // Refocus synchronously inside the tap/click gesture — this is the
                // only timing iOS Safari accepts to (re)open the keyboard. No
                // preventDefault: on Safari 17+ canceling pointer/mouse down can
                // itself dismiss the keyboard.
                textareaRef.current?.focus();
                sendMessage();
              }}
              disabled={busy}
              aria-label={t("enviar")}
            >
              <Send className="size-[18px]" color="#fff" />
            </button>
          )}
        </div>
      </div>

      {/* Ligação em tempo real — overlay full-screen */}
      {callState !== "idle" && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "oklch(0.12 0.012 270)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 18,
            padding: "0 28px",
            textAlign: "center",
          }}
        >
          <MayaAvatar
            state={isSpeaking ? "speaking" : callState === "starting" ? "processing" : "idle"}
            size={132}
          />
          <p style={{ color: "#e0d6ff", fontSize: 19, fontWeight: 600, margin: 0, letterSpacing: "-0.01em" }}>
            {callState === "starting"
              ? t("maya_call_connecting")
              : callState === "ending"
                ? t("maya_call_ending")
                : t("maya_call_active")}
          </p>
          <p style={{ color: "#9d8cc7", fontSize: 13, margin: 0 }}>
            {isSpeaking ? t("maya_call_speaking") : t("maya_call_listening")}
          </p>

          <button
            type="button"
            onClick={endCall}
            disabled={callState === "ending"}
            className="inline-flex items-center gap-2 rounded-full border-0 cursor-pointer disabled:opacity-60"
            style={{
              marginTop: 14,
              height: 52,
              padding: "0 26px",
              background: "#EF4444",
              color: "#fff",
              fontSize: 15,
              fontWeight: 600,
              boxShadow: "0 4px 16px rgba(239,68,68,0.4)",
            }}
          >
            <PhoneOff className="size-5" />
            {t("maya_call_end")}
          </button>
        </div>
      )}

      {/* Lightbox — visualização em tela cheia das fotos enviadas no chat */}
      {viewerImage && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(0,0,0,0.92)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          onClick={() => setViewerImage(null)}
        >
          <button
            type="button"
            onClick={() => setViewerImage(null)}
            aria-label={t("fechar")}
            style={{
              position: "fixed",
              top: "calc(env(safe-area-inset-top) + 12px)",
              right: 16,
              width: 40,
              height: 40,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.12)",
              border: 0,
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              zIndex: 101,
            }}
          >
            <X className="size-5" />
          </button>
          <img
            src={viewerImage}
            alt={t("ins_foto_ampliada")}
            style={{ maxWidth: "92vw", maxHeight: "88vh", objectFit: "contain", borderRadius: 8 }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
