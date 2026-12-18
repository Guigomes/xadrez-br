import { describe, expect, it } from 'vitest';
import { batchPlanSummary, planBatchFinish, withPendingResults, type BatchGroupInput } from '../batch-rounds';

const group = (id: string, rounds: { status: string; round_number: number }[], playerCount = 6): BatchGroupInput => ({
  id, name: id.toUpperCase(), totalRounds: 5, playerCount,
  rounds: rounds.map((r) => ({ id: `${id}-r${r.round_number}`, ...r })),
});

describe('encerrar rodada de todos os grupos', () => {
  it('encerra os grupos em andamento e explica os que ficam de fora', () => {
    const plan = planBatchFinish([
      group('a', [{ status: 'ongoing', round_number: 1 }]),
      group('b', [{ status: 'ongoing', round_number: 1 }]),
      group('c', [{ status: 'finished', round_number: 1 }]),
      group('d', [{ status: 'draft', round_number: 1 }]),
      group('e', []),
    ], 'ongoing');
    expect(plan.ok).toBe(true);
    expect(plan.roundNumber).toBe(1);
    expect(plan.targets.map((t) => t.roundId)).toEqual(['a-r1', 'b-r1']);
    expect(plan.skipped.map((s) => s.name)).toEqual(['C', 'D', 'E']);
    expect(batchPlanSummary(plan, 'encerrar')).toBe('Vou encerrar a rodada 1 em 2 grupos.');
  });

  it('aceita grupos em rodadas diferentes e não roda fora de torneio em andamento', () => {
    const mixed = planBatchFinish([group('a', [{ status: 'ongoing', round_number: 2 }]), group('b', [{ status: 'ongoing', round_number: 1 }])], 'ongoing');
    expect(mixed.ok).toBe(true);
    expect(mixed.roundNumber).toBeNull();
    expect(batchPlanSummary(mixed, 'encerrar')).toBe('Vou encerrar a rodada em andamento em 2 grupos.');
    expect(planBatchFinish([group('a', [{ status: 'ongoing', round_number: 1 }])], 'finished').ok).toBe(false);
    expect(planBatchFinish([group('a', [{ status: 'finished', round_number: 1 }])], 'ongoing').empty).toBe('Nenhum grupo tem rodada em andamento.');
  });

  it('separa os grupos com mesa sem resultado', () => {
    const plan = planBatchFinish([group('a', [{ status: 'ongoing', round_number: 1 }]), group('b', [{ status: 'ongoing', round_number: 1 }])], 'ongoing');
    const partial = withPendingResults(plan, new Map([['a', 0], ['b', 3]]));
    expect(partial.plan.targets.map((t) => t.groupId)).toEqual(['a']);
    expect(partial.plan.ok).toBe(true);
    expect(partial.pending).toEqual([{ name: 'B', text: '3 mesas sem resultado na rodada 1.' }]);
    const none = withPendingResults(plan, new Map([['a', 1], ['b', 2]]));
    expect(none.plan.ok).toBe(false);
    expect(none.pending[0].text).toBe('1 mesa sem resultado na rodada 1.');
    expect(withPendingResults(plan, new Map()).pending).toEqual([]);
  });
});
