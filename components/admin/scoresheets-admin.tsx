'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { PageSpinner } from '@/components/ui/spinner';

type Device = {
  id: string; label: string | null; pairing_group_id: string | null; board_number: number | null;
  battery_pct: number | null; charging: boolean | null; screen_state: string | null;
  app_version: string | null; last_seen_at: string | null;
};
type Game = {
  pairingId: string; status: string; proposedResult: string | null; officialResult: string | null;
  board: number | null; round: number | null; groupId: string | null; plies: number; updatedAt: string;
};
type Data = {
  mode: string; liveScoresheets: 'logged_in' | 'public' | null; liveDelayMinutes: number;
  groups: { id: string; name: string }[]; devices: Device[]; games: Game[];
};

const RESULT_LABEL: Record<string, string> = { '1-0': '1-0', '0-1': '0-1', '1/2-1/2': '½-½' };

function seenLabel(at: string | null): { text: string; stale: boolean } {
  if (!at) return { text: 'nunca', stale: true };
  const min = Math.round((Date.now() - new Date(at).getTime()) / 60_000);
  if (min < 1) return { text: 'agora', stale: false };
  return { text: `há ${min} min`, stale: min >= 3 };
}

/**
 * Súmula eletrônica: tablets do app Gambito Torneios nas mesas, transmissão ao vivo e
 * resultados propostos pelas súmulas (o árbitro confirma; nada é lançado sozinho).
 */
export function ScoresheetsAdmin({ slug }: { slug: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const api = `/api/admin/tournaments/${slug}/scoresheets`;

  const load = useCallback(async () => {
    const res = await fetch(api, { cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setError(json.error ?? 'Falha ao carregar.'); return; }
    setError(null);
    setData(json);
  }, [api]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => clearInterval(timer);
  }, [load]);

  async function send(key: string, url: string, method: string, body?: unknown) {
    setBusy(key);
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ?? 'Falha ao salvar.'); return null; }
      setError(null);
      await load();
      return json;
    } finally {
      setBusy(null);
    }
  }

  async function confirmResult(g: Game) {
    if (!g.proposedResult) return;
    setBusy(`r-${g.pairingId}`);
    const { error: rpcError } = await createClient().rpc('set_pairing_result', { p_pairing_id: g.pairingId, p_result: g.proposedResult as never });
    setBusy(null);
    if (rpcError) { setError('Não foi possível lançar o resultado. Confira a rodada e tente de novo.'); return; }
    await load();
  }

  if (!data && !error) return <PageSpinner />;
  if (!data) return <p className="mt-6 text-sm text-red-600">{error}</p>;

  const groupName = (id: string | null) => data.groups.find((g) => g.id === id)?.name ?? '—';
  const pending = data.games.filter((g) => g.status === 'finished' && g.proposedResult && (!g.officialResult || g.officialResult === '*'));

  return (
    <div className="mt-6 space-y-6">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      <section className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
        <h2 className="text-base font-semibold">Transmissão ao vivo</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Os lances anotados nos tablets aparecem na aba Ao vivo do torneio. A súmula do Gambito não é certificada pela FIDE.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-gray-600 dark:text-gray-400">Quem pode ver</span>
            <select
              className="mt-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
              value={data.liveScoresheets ?? ''}
              disabled={busy === 'vis'}
              onChange={(e) => void send('vis', api, 'PATCH', { liveScoresheets: e.target.value || null })}
            >
              <option value="">Ninguém (transmissão desligada)</option>
              <option value="logged_in">Só quem entrou na conta</option>
              <option value="public">Todos</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 dark:text-gray-400">Atraso</span>
            <select
              className="mt-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
              value={data.liveDelayMinutes}
              disabled={busy === 'delay'}
              onChange={(e) => void send('delay', api, 'PATCH', { liveDelayMinutes: Number(e.target.value) })}
            >
              {[0, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m === 0 ? 'Sem atraso' : `${m} minutos`}</option>)}
            </select>
          </label>
          {data.liveScoresheets && (
            <a href={`/torneios/${slug}/ao-vivo`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
              Abrir a transmissão
            </a>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Em torneio com premiação, um atraso de 10 a 15 minutos dificulta ajuda de fora durante a partida.
        </p>
      </section>

      {pending.length > 0 && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <h2 className="text-base font-semibold">Resultados anotados nas súmulas</h2>
          <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">Confira com os jogadores e lance. Nada é lançado sem a sua confirmação.</p>
          <ul className="mt-3 space-y-2">
            {pending.map((g) => (
              <li key={g.pairingId} className="flex flex-wrap items-center gap-3 text-sm">
                <span>{groupName(g.groupId)} · Rodada {g.round} · Mesa {g.board}</span>
                <span className="font-semibold">{RESULT_LABEL[g.proposedResult!] ?? g.proposedResult}</span>
                <Button size="sm" loading={busy === `r-${g.pairingId}`} onClick={() => void confirmResult(g)}>Lançar resultado</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
        <h2 className="text-base font-semibold">Tablets</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-gray-600 dark:text-gray-400">
          <li>Instale o app Gambito Torneios no tablet e abra Menu › Súmula eletrônica › Ligar a um torneio.</li>
          <li>Digite o código abaixo (vale 30 minutos e serve para todos os tablets).</li>
          <li>Escolha aqui o grupo e a mesa de cada tablet. A cada rodada publicada, a partida da mesa aparece sozinha.</li>
          <li>Para o jogador não sair da súmula, fixe a tela: no Android, “Fixar app”.</li>
        </ol>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="secondary" loading={busy === 'code'} onClick={async () => {
            const json = await send('code', api, 'POST');
            if (json?.code) setCode(json);
          }}>
            {code ? 'Gerar outro código' : 'Gerar código'}
          </Button>
          {code && (
            <span className="font-mono text-2xl font-bold tracking-widest" aria-label="Código do tablet">{code.code}</span>
          )}
          {code && <span className="text-xs text-gray-500">vale até {new Date(code.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
        </div>

        {data.devices.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">Nenhum tablet ligado a este torneio ainda.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="py-1 pr-3 font-medium">Tablet</th>
                  <th className="py-1 pr-3 font-medium">Grupo</th>
                  <th className="py-1 pr-3 font-medium">Mesa</th>
                  <th className="py-1 pr-3 font-medium">Bateria</th>
                  <th className="py-1 pr-3 font-medium">Último contato</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.devices.map((d) => {
                  const seen = seenLabel(d.last_seen_at);
                  const deviceUrl = `${api}/devices/${d.id}`;
                  return (
                    <tr key={d.id} className="border-t border-gray-100 dark:border-gray-800">
                      <td className="py-2 pr-3">{d.label || 'Tablet sem nome'}{d.screen_state === 'left_game_mode' && <span className="ml-2 text-xs text-amber-600">saiu da súmula</span>}</td>
                      <td className="py-2 pr-3">
                        <select
                          className="rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-700 dark:bg-gray-900"
                          value={d.pairing_group_id ?? ''}
                          onChange={(e) => void send(d.id, deviceUrl, 'PATCH', { groupId: e.target.value || null })}
                        >
                          <option value="">—</option>
                          {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number" min={1} max={999} defaultValue={d.board_number ?? ''}
                          className="w-20 rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-700 dark:bg-gray-900"
                          onBlur={(e) => {
                            const v = e.target.value ? Number(e.target.value) : null;
                            if (v !== d.board_number) void send(d.id, deviceUrl, 'PATCH', { board: v });
                          }}
                        />
                      </td>
                      <td className={`py-2 pr-3 ${d.battery_pct !== null && d.battery_pct < 30 && !d.charging ? 'text-red-600' : ''}`}>
                        {d.battery_pct === null ? '—' : `${d.battery_pct}%${d.charging ? ' (carregando)' : ''}`}
                      </td>
                      <td className={`py-2 pr-3 ${seen.stale ? 'text-amber-600' : ''}`}>{seen.text}</td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="ghost" loading={busy === `del-${d.id}`} onClick={() => {
                          if (confirm('Desligar este tablet do torneio? Ele precisará de um código novo para voltar.')) {
                            void send(`del-${d.id}`, deviceUrl, 'DELETE');
                          }
                        }}>Desligar</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
