/**
 * Barramento de eventos (client-only) para avisar componentes que os dados
 * que alimentam os "sinais de cuidado" mudaram — ex.: check-in salvo, corrida,
 * sono ou refeição registrados. O CareList escuta e re-busca em tempo real.
 */

export const CARE_DATA_CHANGED = "maya:care-data-changed";

/** Dispara o evento. Seguro em SSR (no-op fora do browser). */
export function emitCareDataChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CARE_DATA_CHANGED));
}

/** Registra um listener e devolve a função de limpeza. */
export function onCareDataChanged(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CARE_DATA_CHANGED, cb);
  return () => window.removeEventListener(CARE_DATA_CHANGED, cb);
}

export const RUN_LOCK_CHANGED = "maya:run-lock-changed";

/** Avisa a BottomNav global que a tela de corrida está travada (rodando em 1º plano). */
export function emitRunLockChanged(locked: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ locked: boolean }>(RUN_LOCK_CHANGED, { detail: { locked } }));
}

/** Registra um listener que recebe o estado do lock; devolve a função de limpeza. */
export function onRunLockChanged(cb: (locked: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => cb((e as CustomEvent<{ locked: boolean }>).detail?.locked === true);
  window.addEventListener(RUN_LOCK_CHANGED, handler);
  return () => window.removeEventListener(RUN_LOCK_CHANGED, handler);
}

export const PLANNING_MODE_CHANGED = "maya:planning-mode-changed";

/** Avisa a BottomNav global que o modo Planejar está ativo (esconde a navegação
 *  para reduzir distrações) ou inativo (volta a exibir). */
export function emitPlanningModeChanged(active: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ active: boolean }>(PLANNING_MODE_CHANGED, { detail: { active } }));
}

/** Registra um listener que recebe o estado do modo Planejar; devolve a limpeza. */
export function onPlanningModeChanged(cb: (active: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => cb((e as CustomEvent<{ active: boolean }>).detail?.active === true);
  window.addEventListener(PLANNING_MODE_CHANGED, handler);
  return () => window.removeEventListener(PLANNING_MODE_CHANGED, handler);
}

// ── Fala da Maya (home) obsoleta ─────────────────────────────────────────

// Quando um check-in é salvo/editado, o cache da fala da home é invalidado no
// servidor. Esta flag marca isso para a home, na PRÓXIMA montagem, mostrar
// "carregando" em vez de piscar a fala antiga do snapshot. Vive no módulo (não
// usa evento) justamente para sobreviver à navegação — o evento seria perdido
// por disparar antes de a home montar.
let mayaHomeStale = false;

export function markMayaHomeStale() {
  mayaHomeStale = true;
}

// Peek idempotente — seguro em initializer de useState, que no React 19 pode
// rodar mais de uma vez num render descartado (transição/Suspense). NÃO reseta:
// se o initializer rodar 2×, deve devolver o MESMO valor nas duas. O reset fica
// por conta de resetMayaHomeStale(), chamado 1× após o commit.
export function peekMayaHomeStale(): boolean {
  if (typeof window === "undefined") return false;
  return mayaHomeStale;
}

export function resetMayaHomeStale() {
  mayaHomeStale = false;
}
