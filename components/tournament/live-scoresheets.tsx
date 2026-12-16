'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

type Ply = { san: string; fen: string; draw?: boolean };
type LiveGame = {
  id: string; group: string | null; round: number | null; board: number | null;
  white: { name: string; rating: number | null }; black: { name: string; rating: number | null };
  plies: Ply[]; result: string | null;
};

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const RESULT_LABEL: Record<string, string> = { '1-0': '1-0', '0-1': '0-1', '1/2-1/2': '½-½' };

function cells(fen: string): (string | null)[] {
  const out: (string | null)[] = [];
  for (const row of fen.split('/')) {
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') out.push(...Array<null>(Number(ch)).fill(null));
      else out.push(ch);
    }
  }
  return out;
}

/** Tabuleiro só de leitura (a1 embaixo à esquerda). */
function MiniBoard({ fen }: { fen: string }) {
  const squares = useMemo(() => cells(fen), [fen]);
  return (
    <div className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md border border-gray-300 dark:border-gray-700" aria-hidden="true">
      {squares.map((piece, i) => {
        const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
        const white = piece !== null && piece === piece.toUpperCase();
        return (
          <div key={i} className={`flex items-center justify-center ${dark ? 'bg-[#b58863]' : 'bg-[#f0d9b5]'}`}>
            {piece && (
              <span
                className="select-none text-[min(5.2vw,1.7rem)] leading-none"
                style={white
                  ? { color: '#fff', WebkitTextStroke: '1px #1f2937', fontFamily: 'Segoe UI Symbol, Noto Sans Symbols2, sans-serif' }
                  : { color: '#111827', fontFamily: 'Segoe UI Symbol, Noto Sans Symbols2, sans-serif' }}
              >
                {GLYPH[piece.toLowerCase()]}{'︎'}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Notação em português na tela (R, D, T, B, C); o PGN continua em inglês. */
function ptSan(san: string): string {
  const map: Record<string, string> = { K: 'R', Q: 'D', R: 'T', N: 'C' };
  return san.replace(/[KQRN]/g, (c) => map[c]);
}

function GameCard({ game }: { game: LiveGame }) {
  const last = game.plies.at(-1);
  const fen = last?.fen ?? START;
  const moves = game.plies.length;
  const tail = game.plies.slice(-6).map((p, k) => {
    const index = moves - Math.min(6, moves) + k;
    const prefix = index % 2 === 0 ? `${index / 2 + 1}. ` : k === 0 ? `${Math.floor(index / 2) + 1}… ` : '';
    return `${prefix}${p.san === '–' ? '–' : ptSan(p.san)}${p.draw ? ' (=)' : ''}`;
  }).join(' ');
  return (
    <article className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900">
      <header className="mb-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
        <span>{game.group ? `${game.group} · ` : ''}Mesa {game.board}</span>
        {game.result
          ? <span className="rounded bg-purple-100 px-1.5 py-0.5 font-semibold text-purple-900 dark:bg-purple-900/40 dark:text-purple-200">{RESULT_LABEL[game.result] ?? game.result}</span>
          : <span className="flex items-center gap-1 font-medium text-green-700 dark:text-green-400"><span className="h-1.5 w-1.5 rounded-full bg-green-500" />ao vivo</span>}
      </header>
      <p className="truncate text-sm font-medium" title={game.black.name}>♚ {game.black.name}{game.black.rating ? <span className="text-gray-500"> ({game.black.rating})</span> : null}</p>
      <div className="my-1.5"><MiniBoard fen={fen} /></div>
      <p className="truncate text-sm font-medium" title={game.white.name}>♔ {game.white.name}{game.white.rating ? <span className="text-gray-500"> ({game.white.rating})</span> : null}</p>
      <p className="mt-1.5 min-h-[1.25rem] truncate font-mono text-xs text-gray-600 dark:text-gray-400">{tail || 'Aguardando o primeiro lance'}</p>
    </article>
  );
}

/**
 * Partidas anotadas nos tablets (súmula eletrônica do app). Busca a lista e se atualiza quando o
 * servidor avisa pelo canal do torneio (aviso sem conteúdo), com uma consulta de segurança a cada
 * 30 s caso o aviso não chegue.
 */
export function LiveScoresheets({ slug, tournamentId }: { slug: string; tournamentId: string }) {
  const [games, setGames] = useState<LiveGame[] | null>(null);
  const [delay, setDelay] = useState(0);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${slug}`, { cache: 'no-store' });
      if (res.status === 401) { setNeedsLogin(true); return; }
      if (!res.ok) { setFailed(true); return; }
      const json = await res.json();
      setFailed(false);
      setGames(json.games);
      setDelay(json.delayMinutes ?? 0);
    } catch {
      setFailed(true);
    }
  }, [slug]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    const supabase = createClient();
    const channel = supabase.channel(`tournament-live:${tournamentId}`)
      .on('broadcast', { event: 'changed' }, () => {
        // Vários tablets mandando lance ao mesmo tempo viram uma consulta só.
        if (pending.current) return;
        pending.current = setTimeout(() => { pending.current = null; void load(); }, 1500);
      })
      .subscribe();
    return () => {
      clearInterval(timer);
      if (pending.current) clearTimeout(pending.current);
      void supabase.removeChannel(channel);
    };
  }, [load, tournamentId]);

  const groups = useMemo(() => [...new Set((games ?? []).map((g) => g.group).filter((g): g is string => !!g))], [games]);
  const shown = (games ?? []).filter((g) => !group || g.group === group);

  if (needsLogin) {
    return (
      <div className="rounded-xl border border-gray-200 p-6 text-center dark:border-gray-800">
        <p className="text-sm">A organização liberou a transmissão para quem entrou na conta.</p>
        <a
          href={`/entrar?next=${encodeURIComponent(`/torneios/${slug}/ao-vivo`)}`}
          className="mt-3 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Entrar para acompanhar
        </a>
      </div>
    );
  }
  if (games === null) {
    return <p className="text-sm text-gray-500">{failed ? 'Não foi possível carregar as partidas. Tentando de novo…' : 'Carregando partidas…'}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600 dark:text-gray-400">
        <span>Lances anotados nas súmulas eletrônicas das mesas{delay > 0 ? `, com ${delay} minutos de atraso` : ''}.</span>
        {groups.length > 1 && (
          <select className="rounded-lg border border-gray-300 bg-white px-2 py-1 dark:border-gray-700 dark:bg-gray-900" value={group ?? ''} onChange={(e) => setGroup(e.target.value || null)} aria-label="Grupo">
            <option value="">Todos os grupos</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">
          Nenhuma partida sendo anotada agora. Elas aparecem aqui assim que a rodada começar.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((g) => <GameCard key={g.id} game={g} />)}
        </div>
      )}
    </div>
  );
}
