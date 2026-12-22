import { describe, expect, it } from 'vitest';
import {
  TV_DEFAULTS, estimateGroupSeconds, estimateScreenSeconds, formatDuration, isDefaultTvSettings,
  nextRotationGroup, parseTvSettings,
} from '../tv-settings';

describe('configuração do Painel para TV', () => {
  it('usa os padrões sem configuração ou com JSON inválido', () => {
    expect(parseTvSettings(null)).toEqual(TV_DEFAULTS);
    expect(parseTvSettings('x')).toEqual(TV_DEFAULTS);
    expect(parseTvSettings([1])).toEqual(TV_DEFAULTS);
    expect(parseTvSettings({ display: 'podium', groups: '', screenSeconds: 'abc' })).toEqual(TV_DEFAULTS);
    expect(isDefaultTvSettings(parseTvSettings({}))).toBe(true);
  });

  it('aceita números do formulário e limita aos intervalos', () => {
    const s = parseTvSettings({ display: 'standings', groups: 'g1', screenSeconds: '30', rowsPerMinute: 500, edgePauseSeconds: 0 });
    expect(s).toEqual({ display: 'standings', groups: 'g1', screenSeconds: 30, rowsPerMinute: 120, edgePauseSeconds: 1 });
    expect(isDefaultTvSettings(s)).toBe(false);
    expect(parseTvSettings({ screenSeconds: 7.6 }).screenSeconds).toBe(8);
  });

  it('estima o tempo de cada tela e da volta de um grupo', () => {
    // Cabe na tela: o tempo de cada tela.
    expect(estimateScreenSeconds(8, TV_DEFAULTS)).toBe(15);
    // 30 linhas, 12 visíveis: 5 s + 18 linhas a 30/min (36 s) + 5 s.
    expect(estimateScreenSeconds(30, TV_DEFAULTS)).toBe(46);
    // Alternar: mesas (10 mesas, cabem) + classificação (30 linhas).
    expect(estimateGroupSeconds(10, 30, TV_DEFAULTS)).toBe(15 + 46);
    expect(estimateGroupSeconds(10, 30, { ...TV_DEFAULTS, display: 'round' })).toBe(15);
    expect(estimateGroupSeconds(10, 30, { ...TV_DEFAULTS, display: 'standings' })).toBe(46);
    // Lado a lado: as duas colunas ao mesmo tempo, a volta é a da mais longa.
    expect(estimateGroupSeconds(10, 30, { ...TV_DEFAULTS, display: 'split' })).toBe(46);
    expect(parseTvSettings({ display: 'split' }).display).toBe('split');
    expect(formatDuration(46)).toBe('46 s');
    expect(formatDuration(125)).toBe('2 min 5 s');
    expect(formatDuration(120)).toBe('2 min');
  });

  it('roda os grupos em ordem e volta ao primeiro', () => {
    expect(nextRotationGroup(['a', 'b', 'c'], 'a')).toBe('b');
    expect(nextRotationGroup(['a', 'b', 'c'], 'c')).toBe('a');
    expect(nextRotationGroup(['a', 'b'], 'fora')).toBe('a');
    expect(nextRotationGroup([], 'a')).toBeNull();
  });
});
