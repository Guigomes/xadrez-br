import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { filterStudentsByGroup, registrationErrorMessage, studentGroupNames } from '@/lib/teacher/batch-registration';

const T = '24fa4edc-64f4-4091-9672-96d7e38acc24';
const AP1 = '11111111-1111-4111-8111-111111111111';
const AP2 = '22222222-2222-4222-8222-222222222222';
const AP3 = '33333333-3333-4333-8333-333333333333';
const P4 = '44444444-4444-4444-8444-444444444444';

const student = (over: Record<string, unknown>) => ({
  account_player_id: null, player_id: null, full_name: 'Aluno', birth_year: 2014, sex: 'm', city: 'Campo Grande',
  state: 'MS', club_or_school: null, federation: 'BRA', cbx_id: null, fide_id: null, group_names: [], situation: null, ...over,
});

const mocks = vi.hoisted(() => {
  const state = {
    user: { id: 'user-1', is_anonymous: false } as { id: string; is_anonymous: boolean } | null,
    students: [] as unknown[],
    rpcError: null as { message: string } | null,
    tournament: { accept_online_payment: false, is_free: true } as Record<string, unknown> | null,
    paymentOn: false,
    insertError: (_row: Record<string, unknown>) => null as { message: string } | null,
    waitlisted: new Set<string>(),
  };
  const insert = vi.fn(async (row: Record<string, unknown>) => ({ error: state.insertError(row) }));
  const updateEq = vi.fn(async () => ({ error: null }));
  const update = vi.fn(() => ({ eq: updateEq }));
  const from = vi.fn((table: string) => {
    if (table === 'tournaments') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.tournament }) }) }) };
    if (table === 'user_profiles') return { update };
    return { insert };
  });
  const rpc = vi.fn(async () => ({ data: state.students, error: state.rpcError }));
  const adminIn = vi.fn(async (_col: string, ids: string[]) => ({ data: ids.map((id) => ({ id, is_waitlisted: state.waitlisted.has(id) })) }));
  return { state, insert, update, updateEq, from, rpc, adminIn };
});

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ from: mocks.from, rpc: mocks.rpc, auth: { getUser: async () => ({ data: { user: mocks.state.user } }) } }),
  createAdminClient: () => ({ from: () => ({ select: () => ({ in: mocks.adminIn }) }) }),
}));
vi.mock('@/lib/data/registration-payment', () => ({ isRegistrationPaymentEnabled: async () => mocks.state.paymentOn }));

import { POST } from '../../app/api/registrations/batch/route';

const request = (body: unknown) => new NextRequest('http://localhost/api/registrations/batch', {
  method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
});

describe('teacher batch registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(mocks.state, {
      user: { id: 'user-1', is_anonymous: false }, rpcError: null, paymentOn: false,
      tournament: { accept_online_payment: false, is_free: true }, insertError: () => null, waitlisted: new Set(),
      students: [
        student({ account_player_id: AP1, full_name: 'Ana Livre', cbx_id: '123' }),
        student({ account_player_id: AP2, full_name: 'Bruno Participa', situation: 'participant' }),
        student({ account_player_id: AP3, full_name: 'Carla Inscrita', situation: 'registered' }),
        student({ player_id: P4, full_name: 'Davi do Cadastro' }),
      ],
    });
  });

  it('registers each free student with server data and skips who is already in', async () => {
    const response = await POST(request({
      tournament_id: T, phone: ' 67 99999-0000 ',
      students: [
        { account_player_id: AP1, category_id: null },
        { account_player_id: AP2 },
        { account_player_id: AP3 },
        { player_id: P4 },
      ],
    }));
    expect(response.status).toBe(200);
    const { results } = await response.json();
    expect(results.map((r: { full_name: string; outcome: string }) => `${r.full_name}:${r.outcome}`)).toEqual([
      'Ana Livre:registered', 'Bruno Participa:skipped', 'Carla Inscrita:skipped', 'Davi do Cadastro:registered',
    ]);
    expect(mocks.insert).toHaveBeenCalledTimes(2);
    const [ficha, cadastro] = mocks.insert.mock.calls.map((c) => c[0]);
    expect(ficha).toMatchObject({ tournament_id: T, full_name: 'Ana Livre', cbx_id: '123', account_player_id: AP1, registrant_choice: 'student', phone: '67 99999-0000' });
    // Enxadrista do cadastro sem ficha: inscrição de outra pessoa, sem ligar a conta.
    expect(cadastro).toMatchObject({ full_name: 'Davi do Cadastro', account_player_id: null, registrant_choice: 'other' });
    expect(mocks.update).toHaveBeenCalledWith({ phone: '67 99999-0000' });
  });

  it('never uses student data sent by the client and rejects students that are not the teacher’s', async () => {
    const response = await POST(request({ tournament_id: T, students: [{ account_player_id: '55555555-5555-4555-8555-555555555555' }] }));
    const { results } = await response.json();
    expect(results[0]).toMatchObject({ outcome: 'error', message: 'Aluno não encontrado.' });
    expect(mocks.insert).not.toHaveBeenCalled();
    const extra = await POST(request({ tournament_id: T, students: [{ account_player_id: AP1, full_name: 'Outro' }] }));
    expect(extra.status).toBe(400);
  });

  it('reports the waitlist and stops each student on its own database error', async () => {
    mocks.state.insertError = (row) => (row.account_player_id === AP1 ? { message: 'TOURNAMENT_FULL' } : null);
    mocks.insert.mockImplementation(async (row: Record<string, unknown>) => {
      if (row.full_name === 'Davi do Cadastro') mocks.state.waitlisted.add(row.id as string);
      return { error: mocks.state.insertError(row) };
    });
    const { results } = await (await POST(request({ tournament_id: T, students: [{ account_player_id: AP1 }, { player_id: P4 }] }))).json();
    expect(results).toMatchObject([
      { full_name: 'Ana Livre', outcome: 'error', message: 'As vagas do torneio acabaram.' },
      { full_name: 'Davi do Cadastro', outcome: 'waitlisted' },
    ]);
  });

  it('requires login, the teacher plan, and refuses online-payment tournaments', async () => {
    mocks.state.user = null;
    expect((await POST(request({ tournament_id: T, students: [{ account_player_id: AP1 }] }))).status).toBe(401);
    mocks.state.user = { id: 'user-1', is_anonymous: false };
    mocks.state.rpcError = { message: 'PLAN_REQUIRED: inscrição em lote é do plano Professor' };
    expect((await POST(request({ tournament_id: T, students: [{ account_player_id: AP1 }] }))).status).toBe(403);
    mocks.state.rpcError = null;
    mocks.state.paymentOn = true;
    mocks.state.tournament = { accept_online_payment: true, is_free: false };
    expect((await POST(request({ tournament_id: T, students: [{ account_player_id: AP1 }] }))).status).toBe(400);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('only accepts receipts uploaded for this tournament', async () => {
    const response = await POST(request({ tournament_id: T, students: [{ account_player_id: AP1, payment_receipt_path: 'outro/arquivo.pdf' }] }));
    expect(response.status).toBe(400);
  });
});

describe('batch registration helpers', () => {
  const list = [{ group_names: ['Turma B', 'Particulares'] }, { group_names: [] }, { group_names: ['Turma B'] }];
  it('lists and filters groups', () => {
    expect(studentGroupNames(list)).toEqual(['Particulares', 'Turma B']);
    expect(filterStudentsByGroup(list, 'Turma B')).toHaveLength(2);
    expect(filterStudentsByGroup(list, '__none')).toHaveLength(1);
    expect(filterStudentsByGroup(list, '')).toHaveLength(3);
  });
  it('translates database errors', () => {
    expect(registrationErrorMessage('PAYMENT_RECEIPT_REQUIRED')).toBe('Falta o comprovante de pagamento.');
    expect(registrationErrorMessage('qualquer coisa')).toBe('Não foi possível inscrever.');
  });
});
