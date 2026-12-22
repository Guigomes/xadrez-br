/**
 * Configuração do Painel para TV, escolhida pelo organizador (tournaments.tv_settings).
 * Nulo ou campo inválido cai no padrão: a TV sempre abre com valores bons sem configurar nada.
 */
export type TvDisplayMode = 'alternate' | 'round' | 'standings' | 'split';
/** 'rotate' = todos os grupos, um de cada vez; senão, o id do grupo fixo. */
export type TvGroupChoice = 'rotate' | string;

export interface TvSettings {
  display: TvDisplayMode;
  groups: TvGroupChoice;
  /** Tempo de cada tela quando a lista cabe inteira (e da tela vazia). */
  screenSeconds: number;
  /** Velocidade da rolagem quando a lista não cabe, em linhas por minuto. */
  rowsPerMinute: number;
  /** Parada no começo e no fim da lista antes de rolar e antes de trocar de tela. */
  edgePauseSeconds: number;
}

export const TV_DEFAULTS: TvSettings = {
  display: 'alternate',
  groups: 'rotate',
  screenSeconds: 15,
  rowsPerMinute: 30,
  edgePauseSeconds: 5,
};

export const TV_LIMITS = {
  screenSeconds: { min: 5, max: 120 },
  rowsPerMinute: { min: 10, max: 120 },
  edgePauseSeconds: { min: 1, max: 30 },
} as const;

export const TV_DISPLAY_LABELS: Record<TvDisplayMode, string> = {
  alternate: 'Alternar rodada e classificação',
  round: 'Só rodada (mesas)',
  standings: 'Só classificação',
  split: 'Rodada e classificação lado a lado',
};

/** Atalhos de velocidade; o organizador também pode digitar o número. */
export const TV_SPEED_PRESETS = [
  { label: 'Devagar', rowsPerMinute: 20 },
  { label: 'Normal', rowsPerMinute: 30 },
  { label: 'Rápida', rowsPerMinute: 45 },
] as const;

const clamp = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** Lê o JSON gravado (ou o que veio do formulário) e devolve sempre uma configuração completa. */
export function parseTvSettings(raw: unknown): TvSettings {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const display = source.display === 'round' || source.display === 'standings' || source.display === 'alternate' || source.display === 'split'
    ? source.display : TV_DEFAULTS.display;
  const groups = typeof source.groups === 'string' && source.groups.trim() ? source.groups : TV_DEFAULTS.groups;
  return {
    display,
    groups,
    screenSeconds: clamp(source.screenSeconds, TV_LIMITS.screenSeconds, TV_DEFAULTS.screenSeconds),
    rowsPerMinute: clamp(source.rowsPerMinute, TV_LIMITS.rowsPerMinute, TV_DEFAULTS.rowsPerMinute),
    edgePauseSeconds: clamp(source.edgePauseSeconds, TV_LIMITS.edgePauseSeconds, TV_DEFAULTS.edgePauseSeconds),
  };
}

export function isDefaultTvSettings(settings: TvSettings): boolean {
  return (Object.keys(TV_DEFAULTS) as (keyof TvSettings)[]).every((key) => settings[key] === TV_DEFAULTS[key]);
}

/** Linhas que uma TV comum mostra de uma vez (1080p, mesas e classificação), para as estimativas. */
export const TV_VISIBLE_ROWS_ESTIMATE = 12;

/**
 * Segundos que uma tela fica no ar: cabe inteira = screenSeconds; senão, parada no topo, rolagem
 * das linhas que sobram e parada no fim. Estimativa para a tela de configuração.
 */
export function estimateScreenSeconds(rows: number, settings: TvSettings, visibleRows = TV_VISIBLE_ROWS_ESTIMATE): number {
  const hidden = Math.max(0, rows - visibleRows);
  if (hidden === 0) return settings.screenSeconds;
  return Math.round(settings.edgePauseSeconds * 2 + (hidden * 60) / settings.rowsPerMinute);
}

/** Uma volta de um grupo: mesas, classificação ou as duas, conforme o modo (lado a lado: a coluna mais longa). */
export function estimateGroupSeconds(boards: number, standingsRows: number, settings: TvSettings): number {
  const round = estimateScreenSeconds(boards, settings);
  const standings = estimateScreenSeconds(standingsRows, settings);
  if (settings.display === 'split') return Math.max(round, standings);
  return settings.display === 'round' ? round : settings.display === 'standings' ? standings : round + standings;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** Próximo grupo no rodízio, pulando para o primeiro ao chegar no fim. */
export function nextRotationGroup(groupIds: readonly string[], current: string | null): string | null {
  if (groupIds.length === 0) return null;
  const index = current ? groupIds.indexOf(current) : -1;
  return groupIds[(index + 1) % groupIds.length];
}
