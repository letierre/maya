export interface CheckIn {
  id: string;
  user_id: string;
  date: string;
  felt_judged: boolean;
  took_medication: boolean;
  talked_to_someone: boolean;
  meditation_prayer_breathing: boolean; // legado: agregado "fez qualquer um" (meditação/oração/respiração)
  meditation: boolean;
  prayer: boolean;
  breathing: boolean;
  visualization: boolean;
  creative_activity: boolean;
  ate_well: boolean;
  bowel_movement: boolean;
  exercise_walk: boolean; // legado: agregado "fez qualquer um" (caminhada/corrida/musculação)
  walked: boolean;
  ran: boolean;
  strength_training: boolean;
  read: boolean;
  drank_water: boolean;
  water_cups: number;
  slept_well: boolean;
  suicidal_thoughts: boolean;
  did_something_enjoyable: boolean;
  worked_on_goals: boolean;
  feeling: string;
  mood_tags: string[];
  gratitude: string;
  gratitude_photos: string[];
  created_at: string;
  updated_at: string;
}

export type CheckInFormData = Omit<CheckIn, "id" | "user_id" | "created_at" | "updated_at">;

export interface CheckInStats {
  total_checkins: number;
  current_streak: number;
  best_streak: number;
  completion_rate_7d: number;
  completion_rate_30d: number;
}

export interface UserAchievement {
  id: string;
  user_id: string;
  achievement_type: string;
  tier: number;
  unlocked_at: string;
  metadata: Record<string, unknown>;
}

export interface DiaryEntry {
  id: string;
  user_id: string;
  date: string;
  title: string;
  content: string;
  mood: number | null;
  photos: string[];
  locked: boolean;
  created_at: string;
  updated_at: string;
}

export type MealType = "cafe_da_manha" | "lanche_manha" | "almoco" | "lanche" | "jantar" | "lanche_noturno";

export type MealClassification =
  | "equilibrada"
  | "leve_proteina"
  | "alta_acucar"
  | "alta_gordura"
  | "alta_sal"
  | "vegetais_baixo"
  | "nao_identificada";

export interface Macros {
  carboidratos_g: number;
  proteinas_g: number;
  gorduras_g: number;
  calorias_kcal: number;
}

export interface MealItem {
  nome: string;
  quantidade?: string;
}

export type MealAnalysisStatus = "pendente" | "analisado" | "falha";

export interface Meal {
  id: string;
  user_id: string;
  data_hora: string;
  tipo_refeicao: MealType;
  foto_path: string | null;
  fotos: string[];
  itens: MealItem[];
  macros: Macros | null;
  classificacao: MealClassification | null;
  observacao: string;
  beneficios?: string[] | null;
  texto_livre: string;
  status_analise: MealAnalysisStatus;
  favorited?: boolean;
  criado_em: string;
}

export interface MealFormData {
  data_hora: string;
  tipo_refeicao: MealType;
  foto_path: string | null;
  fotos: string[];
  itens: MealItem[];
  macros: Macros | null;
  classificacao: MealClassification | null;
  observacao: string;
  texto_livre: string;
  status_analise: MealAnalysisStatus;
}

export interface ShoppingItem {
  id: string;
  user_id: string;
  list_id: string;
  item_name: string;
  category: string;
  quantity: string | null;
  quantity_unit: string | null;
  note: string | null;
  estimated_price: number | null;
  priority: boolean;
  checked: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ShoppingList {
  id: string;
  user_id: string;
  name: string;
  emoji: string;
  position: number;
  created_at: string;
  updated_at: string;
}

// ── Sleep ─────────────────────────────────────────────────────────────────────

export type SleepSource = "checkin" | "battery" | "visibility" | "google_fit";

export interface SleepLog {
  id: string;
  user_id: string;
  date: string;           // YYYY-MM-DD — data do despertar
  sleep_start: string | null;   // ISO timestamp
  sleep_end: string | null;     // ISO timestamp
  duration_min: number | null;
  quality: number | null;       // 1–5
  interruptions: number;
  had_dreams: boolean | null;
  notes: string | null;
  source: SleepSource;
  raw_data: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface SleepStats {
  avgDurationMin: number;
  avgQuality: number;
  totalNights: number;
  bestNight: SleepLog | null;
  worstNight: SleepLog | null;
  consistencyScore: number; // 0–100
  weeklyLogs: SleepLog[];
}

export interface DailyNutritionSummary {
  total_calorias: number;
  total_carboidratos: number;
  total_proteinas: number;
  total_gorduras: number;
  refeicoes: Meal[];
  qualidade: "bom" | "atencao" | "sem_dados";
}

// ── Goals (Metas) ─────────────────────────────────────────────────────────────

export type GoalType   = "destino" | "direcao";
export type GoalStatus = "ativa" | "pausada" | "concluida" | "arquivada";
export type GoalArea   =
  | "saude" | "carreira" | "financas" | "relacionamentos"
  | "desenvolvimento" | "familia" | "lazer" | "espiritualidade";

export type GoalStageStatus  = "pendente" | "em_progresso" | "concluida";
export type GoalActionStatus = "pendente" | "concluida";

export interface GoalAction {
  id: string;
  stage_id: string;
  title: string;
  if_then: string | null;
  status: GoalActionStatus;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalStage {
  id: string;
  goal_id: string;
  title: string;
  description: string | null;
  position: number;
  status: GoalStageStatus;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  actions?: GoalAction[];
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  why_it_matters: string;
  type: GoalType;
  area: GoalArea;
  status: GoalStatus;
  target_date: string | null;
  guardian_name: string | null;
  guardian_contact: string | null;
  reward: string | null;
  punishment: string | null;
  reward_claimed: boolean;
  punishment_applied: boolean;
  source?: string;       // "metas" | "financas" — onde a meta foi criada
  year?: number | null;              // ano ao qual a meta anual pertence
  linked_vision_id?: string | null;  // visão de 5 anos da qual a meta faz parte
  created_at: string;
  updated_at: string;
  stages?: GoalStage[];
}

export type TaskArea =
  | "saude" | "carreira" | "financas" | "relacionamentos"
  | "desenvolvimento" | "familia" | "lazer" | "espiritualidade" | "outros";

export type TaskType = "crescimento" | "manutencao";
export type TaskStatus = "pendente" | "concluida" | "pulada";

export interface WeeklyTask {
  id: string;
  weekly_plan_id: string;
  user_id: string;
  title: string;
  area: TaskArea;
  task_type: TaskType;
  linked_goal_id: string | null;
  linked_action_id: string | null;
  day_of_week: number;        // 0=Seg … 6=Dom
  scheduled_time: string | null; // "HH:MM"
  status: TaskStatus;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface WeeklyPlan {
  id: string;
  user_id: string;
  week_start: string;       // YYYY-MM-DD (segunda-feira)
  main_focus: string;
  main_focus_2: string | null;
  main_focus_3: string | null;
  linked_goal_id: string | null;
  created_at: string;
  updated_at: string;
  focus_goals?: Goal[];
  review?: WeeklyReview | null;
  tasks?: WeeklyTask[];
}

export interface WeeklyReview {
  id: string;
  weekly_plan_id: string;
  biggest_win: string;
  blocked_lesson: string;
  main_learning: string;
  week_score: number;
  created_at: string;
}

// ── Finances ──────────────────────────────────────────────────────────────────

export type FinancialType = "receita" | "despesa";

export interface FinancialTransaction {
  id: string;
  user_id: string;
  type: FinancialType;
  amount: number;
  category: string;
  subcategory: string | null;
  description: string | null;
  date: string;       // YYYY-MM-DD
  created_at: string;
  updated_at: string;
}

export interface FinancialBudget {
  id: string;
  user_id: string;
  category: string;
  subcategory: string | null; // '' ou null = orçamento da categoria toda; string = subcategoria
  monthly_limit: number;
  month: string;      // YYYY-MM
  created_at: string;
  // Campos opcionais injetados no merge de recorrentes (GET /api/financas/budgets):
  recurring?: boolean;                                  // true = linha vinda de um template recorrente
  recurrence?: { start_month: string; end_month: string | null } | null;
}

export interface FinancialRecurringBudget {
  id: string;
  user_id: string;
  category: string;
  subcategory: string;       // '' = categoria toda
  monthly_limit: number;
  start_month: string;       // YYYY-MM
  end_month: string | null;  // YYYY-MM (inclusivo); null = "sempre"
  created_at: string;
  updated_at: string;
}

// ── Agenda ─────────────────────────────────────────────────────────────────────

export type AgendaItemType = "compromisso" | "tarefa";

export type EisenhowerPriority =
  | "importante_urgente"
  | "importante_nao_urgente"
  | "nao_importante_urgente"
  | "nao_importante_nao_urgente";

export interface AgendaItem {
  id: string;
  user_id: string;
  title: string;
  item_type: AgendaItemType;
  date: string;              // YYYY-MM-DD
  start_time: string | null; // HH:MM
  end_time: string | null;   // HH:MM
  priority: EisenhowerPriority;
  emoji: string | null;
  area: TaskArea | null;
  status: "pendente" | "concluida";
  description: string | null;
  color: string | null;
  repeat_type: "none" | "daily" | "weekly" | "monthly" | "yearly" | "weekdays";
  repeat_until?: string | null; // YYYY-MM-DD — limite superior da série
  excluded?: boolean; // ocorrência isolada excluída ("apenas este")
  show_in_hub?: boolean; // aparece no resumo da semana (hub Lista)
  notify_minutes: number | null;
  due_date: string | null;
  linked_goal_id: string | null;
  linked_action_id: string | null;
  linked_weekly_task_id: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

// ── Planning Companion ───────────────────────────────────────────

export interface SuggestedTask {
  title: string;
  taskType: "manutencao" | "crescimento";
}

export interface AreaSuggestion {
  area: string;
  areaLabel: string;
  message: string;
  suggestedTasks: SuggestedTask[];
}

export interface PlanningStoneSuggestion {
  rank: 1 | 2 | 3;
  text: string;
  rationale: string;
  area?: string;
}

export interface PlanningCompanionResponse {
  greeting: string;
  strategicFeedback: string;
  patterns?: string[];
  suggestedStones?: PlanningStoneSuggestion[];
  areaSuggestions?: AreaSuggestion[];
}

// ── Quarterly OKRs ───────────────────────────────────────────

export interface KeyResult {
  id: string;
  cycle_id: string;
  user_id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  area: string | null;
  linked_goal_id: string | null;
  status: "active" | "completed";
  position: number;
  created_at: string;
  updated_at: string;
}

export interface QuarterlyReview {
  id: string;
  cycle_id: string;
  overall_score: number;
  biggest_win: string;
  main_learning: string;
  what_to_carry_forward: string;
  created_at: string;
}

export interface QuarterlyCycle {
  id: string;
  user_id: string;
  label: string;
  year: number;
  quarter: number;
  start_date: string;
  end_date: string;
  theme: string | null;
  status: "active" | "completed";
  created_at: string;
  updated_at: string;
  key_results?: KeyResult[];
  review?: QuarterlyReview | null;
}

export interface AreaVision {
  id: string;
  user_id: string;
  area: string;
  statement: string;
  created_at: string;
  updated_at: string;
}

// ── Controlador de Leitura ──────────────────────────────────────

export type ReadingStatus = "quero_ler" | "lendo" | "concluido" | "abandonado";

export interface ReadingBook {
  id: string;
  user_id: string;
  title: string;
  author: string | null;
  emoji: string | null;
  genre: string | null;
  total_pages: number | null;
  current_page: number;
  status: ReadingStatus;
  notes: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReadingSession {
  id: string;
  user_id: string;
  book_id: string | null;
  book_title: string;
  date: string;          // YYYY-MM-DD (data local do usuário)
  pages_read: number;
  minutes_read: number;
  created_at: string;
}

export type ReadingGoalType = "pages" | "minutes";

export interface ReadingSettings {
  daily_goal_type: ReadingGoalType;
  daily_goal_value: number;
}
