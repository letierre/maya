/**
 * Constantes canônicas usadas pela Maya (persona, sinais, nudge).
 * Fonte única — evita deriva de thresholds entre os módulos.
 */

// Humores considerados "negativos" (a pessoa marcou algum destes).
// Mantém em sincronia com MOOD_CHIPS (valence: "negative") de checkin-moods.ts.
export const NEGATIVE_MOODS = new Set([
  "ansiosa", "triste", "cansada", "sobrecarregada", "irritada", "frustrada",
  "estressada", "raiva", "culpada", "solitaria", "exausta", "entediada", "desanimada",
  "medo", "doente",
]);

// Sono: qualidade < 3 OU duração < 360min (6h) = dormiu mal.
export const SLEEP_QUALITY_MIN = 3;
export const SLEEP_MIN_MINUTES = 360;

// Hidratação: meta de 4 copos = 1L.
export const WATER_GOAL_CUPS = 4;

// Alimentação: classificações consideradas "ruins" por refeição.
export const BAD_MEAL_CLASSIFICATIONS = new Set(["alta_acucar", "alta_gordura", "alta_sal"]);

// Meta ativa considerada "parada" após N dias sem atividade.
export const GOAL_STALE_DAYS = 7;

// Gastos do mês acima deste valor (R$) disparam alerta.
export const SPENDING_THRESHOLD = 80;

// Modelo de TODA superfície em que a Maya FALA (chat, voz, home, nudge, push).
// Uma única Maya = um único modelo. O guarda de continuidade e a memória usam
// modelos próprios (classificador barato / raciocínio), não a "voz" da Maya.
export const MAYA_MODEL = "claude-sonnet-5";
