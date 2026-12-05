"use client";

import { useEffect } from "react";

// Detecta em qual plataforma o app está rodando (para registro no app_events).
function platform(): string {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  return (navigator as unknown as { standalone?: boolean }).standalone === true;
}

// Grava, uma única vez por dispositivo (dedupe via localStorage), que o usuário
// está rodando o app instalado (pwa_standalone, qualquer plataforma) ou que
// acabou de instalar (pwa_installed — Android/Chrome desktop; o iOS não dispara
// esse evento). Fire-and-forget via /api/track; só usuários logados geram registro.
export function PwaInstallTracker() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const KEY = "maya:pwa:reported:v1";

    const reportOnce = (event: string) => {
      if (localStorage.getItem(KEY)) return;
      // Só marca como reportado após sucesso — se falhar (offline), tenta de novo
      // na próxima abertura (o modo standalone é reavaliado a cada mount).
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({ event, module: "PWA", path: platform() }),
      })
        .then(() => localStorage.setItem(KEY, event))
        .catch(() => {});
    };

    // Já aberto em modo app → registra na primeira passagem.
    if (isStandalone()) {
      reportOnce("pwa_standalone");
      return;
    }

    const onInstalled = () => reportOnce("pwa_installed");
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);

  return null;
}
