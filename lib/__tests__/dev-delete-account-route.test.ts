import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/admin/dev/contas/exclusao/route';

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/api/guards', () => ({ requireAdmin: mocks.requireAdmin }));

const targetId = '00000000-0000-4000-a000-000000000001';
const email = 'conta@example.com';
const preview = {
  status: 'ready', id: targetId, email, name: 'Conta de teste', blockers: [],
  counts: { players: 2, groups: 1, conversations: 0, notifications: 1 },
};

function send(body: unknown, contentType = 'application/json') {
  return POST(new Request('https://example.com/api/admin/dev/contas/exclusao', {
    method: 'POST', headers: { 'content-type': contentType }, body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdmin.mockResolvedValue({ ok: true, supabase: { rpc: mocks.rpc } });
});

describe('exclusão permanente no Dev', () => {
  it('nega a busca e a exclusão sem permissão, antes de chegar ao banco', async () => {
    for (const status of [401, 403]) {
      mocks.requireAdmin.mockResolvedValue({ ok: false, response: NextResponse.json({}, { status }) });
      expect((await send({ action: 'preview', email })).status).toBe(status);
      expect((await send({ action: 'delete', email, targetId, confirmation: email })).status).toBe(status);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('recusa conteúdo simples e confirmação divergente sem executar a RPC', async () => {
    expect((await send({ action: 'preview', email }, 'text/plain')).status).toBe(415);
    expect((await send({ action: 'delete', email, targetId, confirmation: 'outra@example.com' })).status).toBe(400);
    expect((await send({ action: 'preview', email: '' })).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('consulta o e-mail exato normalizado e devolve a prévia sem cache', async () => {
    mocks.rpc.mockResolvedValue({ data: preview, error: null });
    const response = await send({ action: 'preview', email: ' CONTA@example.com ' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ preview });
    expect(mocks.rpc).toHaveBeenCalledWith('dev_delete_account', { p_email: email });
  });

  it('envia o ID da prévia com a confirmação e só reporta sucesso quando o banco confirma', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null });
    const response = await send({ action: 'delete', email, targetId, confirmation: 'CONTA@example.com' });
    expect(await response.json()).toEqual({ deleted: true });
    expect(mocks.rpc).toHaveBeenCalledWith('dev_delete_account', { p_email: email, p_target_id: targetId, p_confirmation: email });
  });

  it('repassa o bloqueio revalidado pelo banco e não trata vínculos protegidos como sucesso', async () => {
    const blocked = { ...preview, status: 'blocked', blockers: ['financial'] };
    mocks.rpc.mockResolvedValue({ data: blocked, error: null });
    expect((await send({ action: 'preview', email })).status).toBe(200);
    const response = await send({ action: 'delete', email, targetId, confirmation: email });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ preview: blocked });
  });

  it('não expõe mensagens internas nem permite excluir a nova conta com um ID antigo', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { status: 'stale' }, error: null });
    expect((await send({ action: 'delete', email, targetId, confirmation: email })).status).toBe(409);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'private backend detail' } });
    const failed = await send({ action: 'preview', email });
    expect(failed.status).toBe(503);
    expect(await failed.text()).not.toContain('private backend detail');
  });
});
