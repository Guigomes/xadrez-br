import { describe, expect, it } from 'vitest';
import { planBatchGenerate, planBatchPublish, type BatchGroupInput } from '../pairing/batch-rounds';

const g = (id: string, rounds: Array<[number, string]>, extra: Partial<BatchGroupInput> = {}): BatchGroupInput => ({
  id, name: id.toUpperCase(), totalRounds: 5, playerCount: 10,
  rounds: rounds.map(([n, status]) => ({ id: `${id}-r${n}`, round_number: n, status })), ...extra,
});

describe('planBatchGenerate', () => {
  it('gera a rodada 1 em todos os grupos sem rodada', () => {
    const plan = planBatchGenerate([g('a', []), g('b', [])], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.roundNumber).toBe(1);
    expect(plan.targets.map((t) => t.groupId)).toEqual(['a', 'b']);
  });
  it('gera a próxima quando todas as anteriores estão encerradas', () => {
    const plan = planBatchGenerate([g('a', [[1, 'finished'], [2, 'finished']]), g('b', [[1, 'finished'], [2, 'finished']])], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.roundNumber).toBe(3);
  });
  it('bloqueia quando um grupo ainda tem rodada em andamento', () => {
    const plan = planBatchGenerate([g('a', [[1, 'finished']]), g('b', [[1, 'ongoing']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.blockers).toEqual([{ name: 'B', text: 'a rodada 1 ainda não foi encerrada.' }]);
  });
  it('bloqueia grupos em rodadas diferentes', () => {
    const plan = planBatchGenerate([g('a', [[1, 'finished']]), g('b', [[1, 'finished'], [2, 'finished']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.blockers[0].name).toBeNull();
    expect(plan.blockers[0].text).toContain('rodada 2: A');
  });
  it('pula grupo vazio, grupo completo e rascunho já gerado', () => {
    const plan = planBatchGenerate([
      g('a', [[1, 'finished']]), g('b', [], { playerCount: 0 }),
      g('c', [[1, 'finished'], [2, 'finished']], { totalRounds: 2 }), g('d', [[1, 'finished'], [2, 'draft']]),
    ], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.targets.map((t) => t.groupId)).toEqual(['a']);
    expect(plan.skipped.map((s) => s.name)).toEqual(['B', 'C', 'D']);
  });
  it('avisa quando não há o que gerar', () => {
    const plan = planBatchGenerate([g('a', [[1, 'finished']], { totalRounds: 1 })], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.empty).toContain('Nenhum grupo');
  });
  it('bloqueia torneio não iniciado ou encerrado', () => {
    expect(planBatchGenerate([g('a', [])], 'registration_closed').blockers[0].text).toContain('Inicie o torneio');
    expect(planBatchGenerate([g('a', [])], 'finished').blockers[0].text).toContain('encerrado');
  });
});

describe('planBatchPublish', () => {
  it('publica o rascunho de todos', () => {
    const plan = planBatchPublish([g('a', [[1, 'draft']]), g('b', [[1, 'draft']])], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.roundNumber).toBe(1);
    expect(plan.targets.map((t) => t.roundId)).toEqual(['a-r1', 'b-r1']);
  });
  it('bloqueia quando um grupo ainda não tem rascunho', () => {
    const plan = planBatchPublish([g('a', [[1, 'finished'], [2, 'draft']]), g('b', [[1, 'finished']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.blockers).toEqual([{ name: 'B', text: 'não tem rascunho da rodada 2. Gere antes.' }]);
  });
  it('bloqueia quando a rodada anterior de um grupo não foi encerrada', () => {
    const plan = planBatchPublish([g('a', [[1, 'finished'], [2, 'draft']]), g('b', [[1, 'ongoing']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.blockers[0]).toEqual({ name: 'B', text: 'a rodada 1 ainda não foi encerrada.' });
  });
  it('pula quem já publicou a mesma rodada', () => {
    const plan = planBatchPublish([g('a', [[1, 'draft']]), g('b', [[1, 'ongoing']])], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.skipped).toEqual([{ name: 'B', text: 'a rodada 1 já foi publicada.' }]);
  });
  it('avisa quando não há rascunho nenhum', () => {
    const plan = planBatchPublish([g('a', [[1, 'finished']]), g('b', [[1, 'finished']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.empty).toContain('Gere as rodadas');
  });
  it('bloqueia rascunhos de rodadas diferentes', () => {
    const plan = planBatchPublish([g('a', [[1, 'draft']]), g('b', [[1, 'finished'], [2, 'draft']])], 'ongoing');
    expect(plan.ok).toBe(false);
    expect(plan.blockers[0].text).toContain('rascunhos de rodadas diferentes');
  });
});
