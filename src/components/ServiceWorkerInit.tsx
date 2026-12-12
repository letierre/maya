"use client";

import { useEffect } from "react";
import { registerSW, hasPushPermission, syncPushSubscription } from "@/lib/push-utils";

export function ServiceWorkerInit() {
  useEffect(() => {
    registerSW();
    // Auto-recuperação: se o navegador já concedeu permissão mas a assinatura
    // sumiu do servidor (SW atualizado / PWA reinstalado / POST anterior que
    // falhou), re-persiste em silêncio em qualquer página. Não pede permissão
    // (só roda quando já é "granted") e ignora respostas de erro (ex.: 401 de
    // usuário deslogado na landing).
    if (hasPushPermission()) {
      syncPushSubscription().catch(() => {});
    }
  }, []);
  return null;
}
