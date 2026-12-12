/**
 * Sanitização de HTML gerado pelo usuário (conteúdo do diário).
 *
 * Best-effort e sem dependências: remove as tags e atributos que carregam os
 * vetores de XSS mais comuns. É adequada aqui porque o conteúdo do diário é
 * privado (só o próprio autor renderiza). Para conteúdo PÚBLICO ou de terceiros,
 * troque por DOMPurify (ou equivalente) — regex não é um sanitizer completo.
 */
export function sanitizeHtml(input: string): string {
  if (!input) return "";

  let html = input;

  // 1) Remove por completo tags perigosas (com ou sem fechamento).
  const DANGEROUS_TAGS =
    "script|iframe|object|embed|form|svg|math|style|link|meta|base|template";
  html = html.replace(
    new RegExp(`<\\s*(${DANGEROUS_TAGS})\\b[^>]*>[\\s\\S]*?<\\s*/\\s*\\1\\s*>`, "gi"),
    ""
  );
  html = html.replace(
    new RegExp(`<\\s*(?:${DANGEROUS_TAGS})\\b[^>]*/?\\s*>`, "gi"),
    ""
  );

  // 2) Remove atributos de evento (onclick, onerror, ...) e srcdoc.
  html = html.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(/\ssrcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // 3) Neutraliza URLs javascript:/vbscript: em href/src/xlink:href.
  html = html.replace(
    /(\s(?:href|src|xlink:href)\s*=\s*)(["']?)\s*(?:javascript|vbscript)\s*:[^"'\s>]*/gi,
    "$1$2#"
  );

  return html;
}
