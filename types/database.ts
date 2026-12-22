// ============================================================
// Auto-generated types matching the Supabase schema
// ============================================================

export type UserRole = 'admin' | 'organizer' | 'arbiter' | 'public_user';
export type TournamentStatus = 'draft' | 'published' | 'registration' | 'registration_closed' | 'ongoing' | 'finished' | 'cancelled';
export type TournamentType = 'swiss' | 'round_robin' | 'knockout' | 'other';
export type RoundStatus = 'draft' | 'pending' | 'ongoing' | 'finished';
export type ByeKind = 'pairing' | 'requested_half' | 'requested_zero' | 'late_entry';
export type StaffRole = 'organizer' | 'arbiter';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*' | 'bye' | 'not_paired' | 'forfeit_white' | 'forfeit_black' | 'double_forfeit';
export type PlayerTournamentStatus = 'active' | 'withdrawn' | 'absent';
export type RegistrationStatus = 'pending' | 'approved' | 'rejected';
/** migration 078. 'not_required' = torneio não cobra online (comprovante manual ou gratuito). */
export type RegistrationPaymentStatus = 'not_required' | 'pending' | 'paid' | 'overdue' | 'refunded';
export type TournamentMode = 'native' | 'imported' | 'app';
export type InitialColor = 'white1' | 'black1';
export type RatingKind = 'std' | 'rpd' | 'blz';
export type TimeControlKind = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'other';
export type TiebreakKey = 'buchholz' | 'buchholz_cut1' | 'sonneborn_berger' | 'wins' | 'progressive';
export type PlayerSex = 'm' | 'w';
export type SeriesStatus = 'draft' | 'published' | 'finished';
/** Desempate da SÉRIE — domínio diferente de TiebreakKey (que é desempate de xadrez). */
export type SeriesTiebreakKey = 'events' | 'best_place' | 'chess_points';

// ============================================================
// Row types (raw DB rows)
// ============================================================

export interface UserProfile {
  id: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  is_organizer: boolean;
  is_arbiter: boolean;
  is_participant: boolean;
  birth_year: number | null;
  city: string | null;
  state: string | null;
  club_or_school: string | null;
  federation: string;
  fide_id: string | null;
  cbx_id: string | null;
  phone: string | null;
  /** Contato de suporte; indefinido em ambientes sem a migration. */
  support_phone?: string | null;
  avatar_url: string | null;
  /** Perfil de professor (migration 20261201230000): área do professor em /grupos. */
  is_teacher: boolean;
  teacher_since: string | null;
  created_at: string;
  updated_at: string;
  /** Popup de boas-vindas: nulo = ainda não visto (migration 20261212120000). */
  welcome_seen_at?: string | null;
  account_interests?: string[] | null;
  dismissed_area_guides?: string[];
}

export interface Player {
  id: string;
  full_name: string;
  fide_id: string | null;
  fide_name?: string | null;
  cbx_id: string | null;
  federation: string | null;
  state: string | null;
  city: string | null;
  /** migration 080: sincronizado de tournament_registrations.club_or_school na aprovação (enriquecimento, nunca sobrescreve valor já existente). */
  club_or_school: string | null;
  /** Título enxadrístico importado (GM, WIM, FM etc.) — migration 077. */
  title: string | null;
  birth_year: number | null;
  sex: PlayerSex | null;
  rating_std: number | null;
  rating_rpd: number | null;
  rating_blz: number | null;
  /** Última consulta dos ratings direto na CBX. */
  cbx_rating_checked_at?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Tournament {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** Cidade, UF e organizador são opcionais (migration 20261211190000): não informado = não aparece. */
  city: string | null;
  state: string | null;
  venue: string | null;
  organizer_name: string | null;
  chief_arbiter: string | null;
  time_control: string;
  /** Categoria do ritmo pra busca/estatística — migration 061. Texto exibido continua em time_control. */
  time_control_kind: TimeControlKind;
  tournament_type: TournamentType;
  start_date: string;
  /**
   * Data de início "a definir" (migration 20261211190000): start_date guarda a data de criação só
   * como provisória e não é exibida; "Iniciar torneio" grava a data do dia e zera a marca.
   */
  start_date_pending: boolean;
  /** "HH:MM" (coluna `time`), opcional — entra na transição automática pra 'ongoing' (migration 047, next_status_by_date). */
  start_time: string | null;
  end_date: string | null;
  registration_start_date: string | null;
  registration_end_date: string | null;
  /** false depois de "Reabrir Inscrições" manual — só "Encerrar Inscrições" volta a fechar, o prazo por data para de vigiar (migration 045). */
  registration_closes_by_date: boolean;
  rounds_count: number;
  /** Numeração das mesas entre grupos (migration 20261216210000). */
  board_numbering: 'per_group' | 'continuous';
  /** individual (padrão) ou team (duplas). Migration 20261221120000. */
  format: 'individual' | 'team';
  team_size: number;
  /** Critério principal da classificação de duplas. */
  team_primary_score: 'match' | 'board';
  /** Configuração do Painel para TV (migration 20261218120000); leia com parseTvSettings. */
  tv_settings?: unknown;
  status: TournamentStatus;
  is_public: boolean;
  is_international: boolean;
  /** Aba "Por cidade" (migration 20261126030000). */
  show_city_ranking: boolean;
  banner_url: string | null;
  /** Transmissão ao vivo oferecida pela organização (ex.: broadcast do Lichess) — aba "Acompanhe ao Vivo". */
  live_broadcast_url: string | null;
  /** Súmula eletrônica: transmissão dos tablets (null = desligada). */
  live_scoresheets?: 'logged_in' | 'public' | null;
  live_delay_minutes?: number;
  /** Observação da transmissão (ex.: quais mesas são transmitidas), mostrada no aviso da aba. */
  live_broadcast_note: string | null;
  mode: TournamentMode;
  requested_bye_score: number;
  initial_color: InitialColor;
  rating_kind: RatingKind;
  tiebreak_order: TiebreakKey[];
  require_payment_receipt: boolean;
  registration_fee_text: string | null;
  is_free: boolean;
  /** migration 078: inscrito paga a taxa na hora via Asaas, em vez do comprovante manual acima. */
  accept_online_payment: boolean;
  registration_fee_cents: number | null;
  max_participants: number | null;
  waitlist_enabled: boolean;
  checkin_enabled: boolean;
  checkin_opens_at: string | null;
  checkin_closes_at: string | null;
  require_cbx_id: boolean;
  pairing_mode: PairingMode;
  /** Respostas das 3 perguntas de classificação (idade/rating/feminina) — migration 035. */
  classification_dimensions: ClassificationDimension[];
  /**
   * 4ª pergunta da classificação (migration 065): se o torneio premia o
   * absoluto — o ranking transversal a todas as faixas. `false` esconde a aba
   * "Absoluto" da classificação pública e do /print, deixando só as faixas. A
   * UI ignora o `false` quando o torneio não tem faixa nenhuma, senão não
   * sobraria ranking pra mostrar.
   */
  has_absolute_classification: boolean;
  /**
   * Classificação feminina transversal (migration 20261011140000): todas as jogadoras, de
   * qualquer categoria, reordenadas entre si — como o Absoluto. Pensada para torneio
   * importado, cuja categoria vem do chess-results e não tem recorte por sexo.
   */
  has_female_classification: boolean;
  /** Dimensão que divide os grupos de emparceiramento quando pairing_mode='per_category'. */
  pairing_split: ClassificationDimension | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PairingGroup {
  id: string;
  tournament_id: string;
  name: string;
  sort_order: number;
  rounds_count: number | null;
  /** Sistema do grupo; null segue o torneio (migration 20261210120000). */
  pairing_system: 'swiss' | 'round_robin' | null;
  /** Ordem de desempate do grupo; null segue o torneio. */
  tiebreak_order: TiebreakKey[] | null;
  /** Deslocamento da numeração das mesas do grupo (migration 20261216210000). */
  board_offset: number;
  created_at: string;
  updated_at: string;
}

export interface TournamentCategory {
  id: string;
  tournament_id: string;
  name: string;
  max_age: number | null;
  min_age: number | null;
  max_rating: number | null;
  min_rating: number | null;
  sex: 'm' | 'w' | null;
  pairing_group_id: string | null;
  /** Ordem de exibição e desempate quando duas células têm a mesma especificidade. */
  sort_order: number;
  created_at: string;
}

export type PairingMode = 'absolute' | 'per_category' | 'custom';
export type ClassificationDimension = 'age' | 'rating' | 'sex';

export interface TournamentPlayer {
  id: string;
  tournament_id: string;
  player_id: string;
  /** Nome exato recebido da fonte externa; null em torneios nativos. */
  source_name: string | null;
  category_id: string | null;
  initial_ranking: number | null;
  current_score: number;
  current_rank: number | null;
  buchholz: number | null;
  buchholz_cut1: number | null;
  sonneborn_berger: number | null;
  direct_encounter: number | null;
  performance_rating: number | null;
  status: PlayerTournamentStatus;
  joined_at_round: number;
  created_at: string;
  updated_at: string;
}

export interface TournamentStaff {
  id: string;
  tournament_id: string;
  user_id: string;
  role: StaffRole;
  invited_by: string | null;
  created_at: string;
}

export interface BoardArbiter {
  id: string;
  tournament_id: string;
  pairing_group_id: string;
  board_number: number;
  user_id: string;
  assigned_by: string | null;
  created_at: string;
}

export interface RequestedBye {
  id: string;
  tournament_id: string;
  tp_id: string;
  round_number: number;
  created_by: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: number;
  tournament_id: string;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
}

export interface Round {
  id: string;
  tournament_id: string;
  round_number: number;
  status: RoundStatus;
  /** Grupo de emparceiramento dono da rodada (006/007) — null = torneio de grupo único. */
  pairing_group_id: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Pairing {
  id: string;
  tournament_id: string;
  round_id: string;
  board_number: number | null;
  white_tp_id: string | null;
  black_tp_id: string | null;
  result: GameResult;
  white_points: number | null;
  black_points: number | null;
  is_bye: boolean;
  bye_kind: ByeKind | null;
  manual_override: boolean;
  created_at: string;
  updated_at: string;
}

export interface Standing {
  id: string;
  tournament_id: string;
  tournament_player_id: string;
  points: number;
  rank: number | null;
  buchholz: number | null;
  buchholz_cut1: number | null;
  sonneborn_berger: number | null;
  direct_encounter: number | null;
  performance_rating: number | null;
  games_played: number;
  wins: number;
  draws: number;
  losses: number;
  updated_at: string;
}

export interface PlayerFollow {
  id: string;
  user_id: string;
  player_id: string;
  tournament_id: string | null;
  created_at: string;
}

export interface TournamentImport {
  id: string;
  tournament_id: string;
  base_url: string;
  pairing_group_name: string | null;
  enabled: boolean;
  last_run_at: string | null;
  last_status: 'success' | 'error' | null;
  last_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface TournamentRegistration {
  id: string;
  tournament_id: string;
  pairing_group_id: string | null;
  /** Classificação declarada pelo inscrito (034) — comparada com a derivada no admin. */
  category_id: string | null;
  full_name: string;
  birth_year: number | null;
  sex: 'm' | 'w' | null;
  city: string | null;
  state: string | null;
  club_or_school: string | null;
  federation: string;
  fide_id: string | null;
  cbx_id: string | null;
  rating_std: number | null;
  email: string | null;
  phone: string | null;
  payment_receipt_path: string | null;
  /** migration 078: CPF/CNPJ pra pagamento online — só preenchido quando o torneio aceita pagar na hora. */
  cpf_cnpj: string | null;
  payment_status: RegistrationPaymentStatus;
  asaas_customer_id: string | null;
  asaas_payment_id: string | null;
  asaas_invoice_url: string | null;
  status: RegistrationStatus;
  user_id: string | null;
  is_waitlisted: boolean;
  waitlisted_at: string | null;
  promoted_at: string | null;
  player_id: string | null;
  tournament_player_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_reason: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================================
// RPC / Join return types
// ============================================================

export interface TournamentListItem {
  id: string;
  slug: string;
  name: string;
  city: string;
  state: string;
  start_date: string;
  end_date: string | null;
  registration_end_date: string | null;
  registration_closes_by_date: boolean;
  status: TournamentStatus;
  tournament_type: TournamentType;
  rounds_count: number;
  organizer_name: string;
  time_control: string;
  time_control_kind: TimeControlKind;
  player_count: number;
}

export interface StandingRow {
  rank: number | null;
  player_id: string;
  full_name: string;
  federation: string | null;
  state: string | null;
  rating_std: number | null;
  initial_ranking: number | null;
  points: number;
  games_played: number;
  wins: number;
  draws: number;
  losses: number;
  buchholz: number | null;
  buchholz_cut1: number | null;
  sonneborn_berger: number | null;
  progressive: number | null;
  performance_rating: number | null;
  /** Classificação derivada (célula da partição) — migration 035. */
  category_name: string | null;
  category_id: string | null;
  pairing_group_id: string | null;
  pairing_group_name: string | null;
  tp_id: string;
  player_status: PlayerTournamentStatus;
  title: string | null;
  /** 'w' = feminino (players.sex). Usado no recorte "Feminino" da classificação. */
  sex: 'm' | 'w' | null;
  /** Nome no formato FIDE ("Sobrenome, Nome"), quando a fonte trouxe — ver playerDisplayName. */
  fide_name: string | null;
  /** Rating do ritmo do torneio (std/rpd/blz conforme rating_kind) — migration 20261028180000. */
  rating_tempo: number | null;
  /** Rating FIDE publicado pela fonte do importado (tournament_players.fide_rating), migration 20261125170000. */
  fide_rating?: number | null;
}

export interface PlayerHistoryRow {
  round_number: number;
  round_status: RoundStatus;
  board_number: number | null;
  color: 'white' | 'black';
  opponent_name: string;
  opponent_rating: number | null;
  opponent_rank: number | null;
  /** Pontuação ATUAL do adversário (standings.points) — pra conferir Buchholz/SB na mão. */
  opponent_points: number | null;
  result: GameResult;
  points_earned: number | null;
  is_bye: boolean;
  cumulative_pts: number | null;
  opponent_title: string | null;
  opponent_fide_name?: string | null;
  opponent_federation?: string | null;
  /** tournament_players.id do adversário (null em bye / sem emparceiramento). */
  opponent_tp_id: string | null;
}

export interface RoundPairingRow {
  pairing_id: string;
  board_number: number | null;
  white_tp_id: string | null;
  white_name: string;
  white_rating: number | null;
  white_rank: number | null;
  white_score: number | null;
  black_tp_id: string | null;
  black_name: string;
  black_rating: number | null;
  black_rank: number | null;
  black_score: number | null;
  white_fide_name?: string | null;
  black_fide_name?: string | null;
  white_federation?: string | null;
  black_federation?: string | null;
  /** Rating FIDE publicado pela fonte do importado (tournament_players.fide_rating). */
  white_fide_rating?: number | null;
  black_fide_rating?: number | null;
  result: GameResult;
  white_points: number | null;
  black_points: number | null;
  is_bye: boolean;
  manual_override: boolean;
  white_title: string | null;
  black_title: string | null;
}

// ============================================================
// Form / Input types
// ============================================================

export interface TournamentFormValues {
  /** Premium: definido na criação ou por upgrade; nunca volta ao padrão. */
  is_premium?: boolean;
  is_international: boolean;
  show_city_ranking: boolean;
  name: string;
  description?: string;
  live_broadcast_url?: string | null;
  live_broadcast_note?: string | null;
  city?: string | null;
  state?: string | null;
  venue?: string;
  organizer_name?: string | null;
  chief_arbiter?: string;
  time_control: string;
  time_control_kind: TimeControlKind;
  tournament_type: TournamentType;
  /** Vazio = data a definir (ver Tournament.start_date_pending). */
  start_date?: string;
  start_time?: string;
  end_date?: string;
  registration_start_date?: string;
  registration_end_date?: string;
  rounds_count: number;
  is_public: boolean;
  mode: TournamentMode;
  initial_color: InitialColor;
  rating_kind: RatingKind;
  requested_bye_score: number;
  tiebreak_order: TiebreakKey[];
  require_payment_receipt: boolean;
  registration_fee_text?: string;
  is_free: boolean;
  accept_online_payment: boolean;
  registration_fee_cents?: number;
  max_participants?: number;
  waitlist_enabled: boolean;
  checkin_enabled: boolean;
  checkin_opens_at?: string;
  checkin_closes_at?: string;
  require_cbx_id: boolean;
}

export interface PlayerFormValues {
  full_name: string;
  fide_id?: string;
  cbx_id?: string;
  federation?: string;
  state?: string;
  city?: string;
  birth_year?: number;
  sex?: PlayerSex;
  rating_std?: number;
  rating_rpd?: number;
}

export interface PairingResultUpdate {
  pairing_id: string;
  result: GameResult;
}

// Chatbot de suporte (docs/plano-chatbot-suporte.md) — Fase 2 (bot) + Fase 3
// (escalonamento humano), só logado.
export type ChatSessionStatus = 'bot' | 'aguardando_humano' | 'humano' | 'encerrada';
export type ChatMessageRole = 'user' | 'assistant' | 'system';

export interface ChatSession {
  id: string;
  /** null = sessão anônima (visitante sem login) — migration 067, flag CHAT_ALLOW_ANONYMOUS. */
  user_id: string | null;
  tournament_id: string | null;
  status: ChatSessionStatus;
  escalated_at: string | null;
  contact_phone: string | null;
  last_message_at: string;
  created_at: string;
  /** Até quando o dono já leu (caixa de mensagens). */
  user_last_read_at?: string | null;
  /** Admin que abriu a conversa; null = o próprio usuário abriu pelo widget. */
  started_by?: string | null;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: ChatMessageRole;
  content: string;
  sources: { doc_slug: string; doc_title: string }[] | null;
  // true quando o admin digitou a mensagem em /admin/dev/chat (Fase 3) — só
  // pra você revisar o histórico depois; o widget do usuário nunca lê isso,
  // a mensagem sempre aparece como se fosse o Gambito (role='assistant' nos
  // dois casos).
  is_human: boolean;
  created_at: string;
}

// Log centralizado de erros não esperados (migration 053_error_logs.sql).
export type ErrorLogSource = 'client' | 'server' | 'api';

export interface ErrorLog {
  id: string;
  source: ErrorLogSource;
  message: string;
  stack: string | null;
  route: string | null;
  method: string | null;
  status_code: number | null;
  user_id: string | null;
  context: Record<string, unknown> | null;
  created_at: string;
}

// Pergunta que o Gambito não conseguiu responder (migration
// 055_unanswered_questions.sql) — registrada pela ferramenta
// registrar_pergunta_sem_resposta (lib/chat/tools.ts).
export interface UnansweredQuestion {
  id: string;
  session_id: string | null;
  user_id: string | null;
  question: string;
  created_at: string;
}

// Notícias (migration 059_news.sql) — conteúdo editorial publicado pelo
// painel dev (/admin/dev/noticias) e lido publicamente em /noticias.
export type NewsStatus = 'draft' | 'published';
/** Abrangência: estadual (com UF), nacional (Brasil) ou internacional. */
export type NewsScope = 'state' | 'national' | 'international';

export interface News {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  /** Markdown cru — renderizado sanitizado em components/news/markdown.tsx. */
  body_md: string;
  /** Path dentro do bucket news-covers, não a URL (ver lib/utils/news.ts). */
  cover_path: string | null;
  cover_alt: string | null;
  source_name: string | null;
  source_url: string | null;
  scope: NewsScope;
  /** UF — preenchida só quando scope='state' (check no banco garante). */
  state: string | null;
  status: NewsStatus;
  published_at: string | null;
  author_id: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================================
// Séries de torneios (festivais / circuitos) — migrations 069/070
// ============================================================

export interface TournamentSeries {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  city: string | null;
  state: string | null;
  organizer_name: string | null;
  banner_url: string | null;
  status: SeriesStatus;
  /** Contrato da série: toda etapa precisa ter o mesmo valor. */
  classification_dimensions: ClassificationDimension[];
  has_absolute_classification: boolean;
  points_outside_table: number;
  tiebreak_order: SeriesTiebreakKey[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SeriesPointsRule {
  id: string;
  series_id: string;
  place: number;
  points: number;
}

export interface SeriesTournament {
  id: string;
  series_id: string;
  tournament_id: string;
  label: string | null;
  sort_order: number;
  created_at: string;
}

export interface SeriesPointsAwarded {
  id: string;
  series_id: string;
  tournament_id: string;
  pairing_group_id: string | null;
  scope_key: string;
  scope_name: string;
  identity_key: string;
  player_id: string;
  place: number;
  points: number;
  chess_points: number;
}

/** Retorno de get_series_scopes. */
export interface SeriesScopeRow {
  scope_key: string;
  scope_name: string;
  events: number;
  players: number;
}

/** Retorno de get_series_standings. */
export interface SeriesStandingRow {
  rank: number;
  identity_key: string;
  player_id: string;
  full_name: string;
  federation: string | null;
  state: string | null;
  rating_std: number | null;
  points: number;
  events: number;
  best_place: number;
  chess_points: number;
}

/** Retorno de get_series_player_breakdown. */
export interface SeriesBreakdownRow {
  tournament_id: string;
  tournament_slug: string;
  tournament_name: string;
  label: string | null;
  start_date: string | null;
  pairing_group_name: string | null;
  place: number;
  points: number;
  chess_points: number;
}

/** scope_key do ranking transversal (não é uma tournament_categories). */
export const SERIES_ABSOLUTE_SCOPE = '__absoluto__';

// ============================================================
// Supabase Database type (used with createClient generic)
// ============================================================

// `Database` era mantido à mão aqui (~50 linhas, cobrindo só as tabelas/RPCs
// que alguém lembrou de registrar) e toda consulta resolvia pra `never`: o
// supabase-js exige que `Row` satisfaça `Record<string, unknown>`, e uma
// `interface` (Tournament, Player, …) não satisfaz isso por não ter index
// signature — só um `type` de objeto literal satisfaz. As `interface`s deste
// arquivo continuam existindo pra tipar retorno de RPC manualmente noutros
// lugares; só o generic passado ao client trocou de fonte.
//
// Agora vem de `supabase gen types typescript --project-id qpgaoydgzyybakoaagzb`
// (docs/pendencia-tipos-supabase.md) — schema completo, Row como type inline.
// Pra regenerar depois de uma migration nova:
//   npx supabase gen types typescript --project-id qpgaoydgzyybakoaagzb > types/database.generated.ts
export type { Database } from './database.generated';
import type { Database as Db } from './database.generated';

/** Atalhos no padrão que a própria doc do Supabase recomenda pros tipos
 *  gerados — evita `Database['public']['Tables']['x']['Row']` repetido em
 *  cada arquivo que faz `.insert()`/`.update()` com um payload dinâmico. */
export type Tables<T extends keyof Db['public']['Tables']> = Db['public']['Tables'][T]['Row'];
export type TablesInsert<T extends keyof Db['public']['Tables']> = Db['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof Db['public']['Tables']> = Db['public']['Tables'][T]['Update'];
