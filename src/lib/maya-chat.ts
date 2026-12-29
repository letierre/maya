import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { toImageBlock, isThinkingModel } from "@/lib/llm";
import { logAiUsage } from "@/lib/ai-usage";
import { logError } from "@/lib/error-log";
import { MAYA_MODEL } from "@/lib/maya-constants";

/**
 * LLM de conversa da Maya (multi-mensagem + multimodal).
 * Compartilhado entre o chat de texto (`/api/maya`) e o chat por voz
 * (`/api/maya/voice`) para que a Maya seja UMA SÓ — mesma persona, mesmo
 * histórico, mesma memória.
 */

/** Fetch an image from Supabase Storage and return as a base64 data URL */
export async function fetchImageAsBase64(path: string): Promise<string> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.storage.from("user-content").download(path);
  if (error || !data) throw new Error(`Failed to fetch image: ${path}`);
  const buffer = Buffer.from(await data.arrayBuffer());
  const mimeType = path.endsWith(".png")
    ? "image/png"
    : path.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

// Chat-style call with message history — Claude (Anthropic) with multimodal support
export async function chatLLM(
  system: string,
  messages: { role: string; content: string; image_urls?: string[] }[],
  maxTokens = 400,
  meta?: { userId: string; feature: string }
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY || "";

  // Convert messages to Anthropic format.
  // User messages with image_urls get ContentBlock[] (text + images).
  const anthropicMessages = await Promise.all(
    messages.map(async (m) => {
      // Only user messages carry images; assistant messages are plain text
      if (m.role === "user" && m.image_urls?.length) {
        const blocks: Array<Record<string, unknown>> = [
          { type: "text", text: m.content },
        ];
        for (const path of m.image_urls) {
          const base64 = await fetchImageAsBase64(path);
          blocks.push(toImageBlock(base64));
        }
        return { role: "user", content: blocks };
      }
      return { role: m.role, content: m.content };
    })
  );

  let response: Response;
  const controller = new AbortController();
  const LLM_TIMEOUT_MS = 30000; // evita pendurar chat/voz se a API demorar demais
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MAYA_MODEL,
        max_tokens: maxTokens,
        // Claude 5 "pensa" por padrão e os tokens de thinking saem do MESMO
        // `max_tokens` — truncava a resposta do chat no meio (stop_reason
        // "max_tokens"). Desativamos o thinking para a conversa ser rápida e
        // completa (Sonnet 5 rejeita temperature != 1 de qualquer forma).
        ...(isThinkingModel(MAYA_MODEL) ? { thinking: { type: "disabled" } } : { temperature: 0.7 }),
        system,
        messages: anthropicMessages,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    logError({
      path: "maya-chat chatLLM",
      message: controller.signal.aborted ? `Claude API timeout após ${LLM_TIMEOUT_MS}ms` : String(err),
      userId: meta?.userId,
      meta: { feature: meta?.feature },
      notifyAdmins: true,
    });
    throw controller.signal.aborted ? new Error(`Claude API timeout (${LLM_TIMEOUT_MS}ms)`) : err;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const err = await response.text();
    logError({ path: "maya-chat chatLLM", message: `Claude API error (${response.status}): ${err.slice(0, 200)}`, status: response.status, userId: meta?.userId, meta: { feature: meta?.feature }, notifyAdmins: true });
    throw new Error(`Claude API error (${response.status}): ${err.slice(0, 200)}`);
  }

  const data = await response.json();

  // Log do custo real — tokens exatos da resposta.
  if (meta?.userId) {
    logAiUsage({
      userId: meta.userId,
      feature: meta.feature,
      model: MAYA_MODEL,
      inputTokens: data.usage?.input_tokens ?? 0,
      outputTokens: data.usage?.output_tokens ?? 0,
    });
  }

  // Modelos com thinking (Sonnet/Opus 5) devolvem blocos de thinking antes do
  // texto; extrai o primeiro bloco de texto real, não `content[0]`.
  const textBlock = (data.content || []).find((b: any) => b.type === "text");
  return textBlock?.text || "";
}
