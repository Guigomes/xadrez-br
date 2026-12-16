import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { localizedTitle } from '@/lib/utils/player-title';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser, redirectToLogin } from '@/lib/data/session';
import { PlayerAreaTabs } from '@/components/player-hub/player-area-tabs';
import { AddMember, DeleteGroup, GroupDialogButton, RemoveMember } from '@/components/groups/group-actions';
import { GroupPerformance } from '@/components/groups/group-performance';
import {
  GROUP_KIND_LABEL, SORT_LABEL, groupSummary, memberAge, memberPct, sortMembers,
  type GroupKind, type GroupMemberRow, type SortKey,
} from '@/lib/groups/overview';
import { numberLabel } from '@/lib/player-history/types';
import { ACCOUNT_PLAYER_COLUMNS, type AccountPlayer } from '@/lib/account-players';

export const metadata: Metadata = { title: 'Painel do grupo' };

const PERIODS = [30, 90, 365];
const VIEWS = [['alunos', 'Alunos'], ['ranking', 'Ranking'], ['desempenho', 'Desempenho']] as const;
type View = (typeof VIEWS)[number][0];
const fmt = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

export default async function GroupPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ordem?: string; dias?: string; ver?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const locale = await getLocale();
  const user = await getSessionUser();
  if (!user) return redirectToLogin(`/grupos/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const sort: SortKey = (Object.keys(SORT_LABEL) as SortKey[]).includes(sp.ordem as SortKey) ? (sp.ordem as SortKey) : 'std';
  const days = PERIODS.includes(Number(sp.dias)) ? Number(sp.dias) : 90;
  const requestedView = sp.ver === 'partidas' ? 'desempenho' : sp.ver;
  const view: View = VIEWS.find(([v]) => v === requestedView)?.[0] ?? 'alunos';

  const supabase = await createClient();
  const { data: group } = await supabase.from('player_groups').select('id, name, kind, parent_id, city, state').eq('id', id).maybeSingle();
  if (!group) notFound();
  const kind = group.kind as GroupKind;
  const isSchool = kind === 'school';

  const [{ data: overview }, { data: performance, error: performanceError }, { data: studentRows }, { data: schoolRows }, { data: classRows }] = await Promise.all([
    view !== 'desempenho'
      ? supabase.rpc('get_group_overview', { p_group_id: id, p_days: days })
      : Promise.resolve({ data: null }),
    view === 'desempenho'
      ? supabase.rpc('get_group_performance', { p_group_id: id, p_days: days })
      : Promise.resolve({ data: null, error: null }),
    view === 'alunos' && !isSchool
      ? supabase.from('account_players').select(ACCOUNT_PLAYER_COLUMNS).eq('user_id', user.id).in('relation', ['student', 'other']).order('full_name')
      : Promise.resolve({ data: [] }),
    supabase.from('player_groups').select('id, name').eq('kind', 'school').order('name'),
    isSchool
      ? supabase.from('player_groups').select('id, name, player_group_members(count)').eq('parent_id', id).order('name')
      : Promise.resolve({ data: [] }),
  ]);
  const schools = (schoolRows ?? []) as { id: string; name: string }[];
  const parent = group.parent_id ? schools.find((s) => s.id === group.parent_id) ?? null : null;
  const classes = ((classRows ?? []) as { id: string; name: string; player_group_members: { count: number }[] }[])
    .map((c) => ({ id: c.id, name: c.name, members: c.player_group_members?.[0]?.count ?? 0 }));
  const students = (studentRows ?? []) as AccountPlayer[];
  const members = sortMembers((overview ?? []) as GroupMemberRow[], sort);
  const summary = groupSummary(members);
  const hasMembers = !isSchool && (members.length > 0 || !!performance?.length || !!performanceError);

  const link = (over: Partial<{ ordem: SortKey; dias: number; ver: View }>) => {
    const q = new URLSearchParams({ ver: view, ordem: sort, dias: String(days) });
    for (const [k, v] of Object.entries(over)) {
      if (v !== undefined) q.set(k, String(v));
    }
    return `/grupos/${id}?${q.toString()}`;
  };
  const pill = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-medium ${active ? 'bg-brand-600 text-white dark:bg-brand-500' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300'}`;

  return (
    <div className="container-app max-w-5xl py-8 space-y-6">
      <PlayerAreaTabs />
      <header>
        <Link href={parent ? `/grupos/${parent.id}` : '/grupos'} className="text-sm text-brand-600 dark:text-brand-400 hover:underline">
          ← {parent ? parent.name : 'Área do professor'}
        </Link>
        <div className="mt-1 flex items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{group.name}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {[parent ? `${GROUP_KIND_LABEL[kind]} da ${parent.name}` : GROUP_KIND_LABEL[kind], isSchool ? [group.city, group.state].filter(Boolean).join('/') : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          <GroupDialogButton iconOnly label={isSchool ? 'Editar escola' : 'Editar grupo'} schools={schools.filter((s) => s.id !== id)}
            group={{ id, name: group.name, kind, parent_id: group.parent_id, city: group.city, state: group.state }}
            hasMembers={hasMembers} hasClasses={classes.length > 0} />
        </div>
      </header>

      <nav aria-label="Seções do grupo" className="flex overflow-x-auto border-b border-gray-200 dark:border-gray-800">
        {VIEWS.map(([v, label]) => (
          <Link key={v} href={link({ ver: v })} aria-current={v === view ? 'page' : undefined}
            className={`flex min-h-11 shrink-0 items-center border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 ${v === view
              ? 'border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400'
              : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}>
            {label}
          </Link>
        ))}
      </nav>

      {view === 'alunos' && (
        <>
        {isSchool && (
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Turmas</h2>
              <GroupDialogButton label="Nova turma" variant="secondary" schools={schools} lockKind
                group={{ name: '', kind: 'club', parent_id: id, city: null, state: null }} />
            </div>
            {classes.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Crie as turmas da escola e inclua os alunos em cada uma. Esta página soma os alunos de todas as turmas.</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
                {classes.map((c) => (
                  <li key={c.id}>
                    <Link href={`/grupos/${c.id}`} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-900">
                      <span className="font-medium text-gray-900 dark:text-gray-100">{c.name}</span>
                      <span className="text-sm text-gray-500 dark:text-gray-400">{c.members} aluno{c.members === 1 ? '' : 's'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {isSchool ? 'Alunos das turmas' : 'Alunos'} ({members.length})
            </h2>
            {!isSchool && <AddMember groupId={id} students={students}
              memberIds={members.flatMap((m) => (m.player_id ? [m.player_id] : []))}
              memberAccountIds={members.flatMap((m) => (m.account_player_id ? [m.account_player_id] : []))} />}
          </div>
          {members.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{isSchool ? 'As turmas ainda não têm alunos.' : 'Ainda não há alunos neste grupo.'}</p>
          ) : (
            <ul aria-label="Alunos do grupo" className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-800 dark:border-gray-800">
              {[...members].sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR')).map((m) => {
                const age = memberAge(m.birth_year);
                const student = (
                  <>
                    <span className="break-words font-medium text-gray-900 dark:text-gray-100"
                      title={m.player_id ? undefined : 'As partidas aparecem depois da primeira inscrição aprovada ou com o ID CBX/FIDE na ficha'}>
                      {m.title ? `${localizedTitle(m.title, locale)} ` : ''}{m.full_name}
                      {!m.player_id && <span className="text-xs font-normal text-gray-500 dark:text-gray-400"> (sem histórico ainda)</span>}
                    </span>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{[age ? `${age} anos` : null, m.state, m.cbx_id ? `CBX ${m.cbx_id}` : null].filter(Boolean).join(' · ')}</p>
                    {m.cbx_id && (
                      <dl aria-label="Ratings CBX" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
                        {([
                          ['Clássico', m.rating_std],
                          ['Rápido', m.rating_rpd],
                          ['Blitz', m.rating_blz],
                        ] as const).map(([label, rating]) => (
                          <div key={label} className="flex items-baseline gap-1.5">
                            <dt>{label}</dt>
                            <dd className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">{rating != null && rating > 0 ? rating : '—'}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </>
                );
                return (
                  <li key={m.member_id} className="px-2 py-1.5">
                    <div className="flex items-start justify-between gap-2">
                      {m.player_id ? (
                        <Link href={`/jogadores/${m.player_id}`} aria-label={`Ver perfil de ${m.full_name}`}
                          className="group min-h-11 min-w-0 flex-1 rounded-lg p-2 transition-colors hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:bg-brand-950/50 dark:focus-visible:outline-brand-400">
                          {student}
                          <span className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 group-hover:underline dark:text-brand-300">
                            Ver perfil <span aria-hidden="true">→</span>
                          </span>
                        </Link>
                      ) : <div className="min-w-0 flex-1 p-2">{student}</div>}
                      {!isSchool && <RemoveMember groupId={id} memberId={m.member_id} name={m.full_name} hasNote={!!m.note} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {isSchool && members.length > 0 && (
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Para retirar um aluno, abra a turma dele.</p>
          )}
        </section>

        </>
      )}

      {view === 'ranking' && (
        <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500 dark:text-gray-400">Período:</span>
          {PERIODS.map((d) => <Link key={d} href={link({ dias: d })} className={pill(d === days)}>{d === 365 ? '1 ano' : `${d} dias`}</Link>)}
        </div>
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Alunos" value={String(summary.members)} />
          <Metric label={`Jogaram (${days} dias)`} value={String(summary.active)} />
          <Metric label="Partidas no período" value={`${summary.games}${summary.pgnGames ? ` · ${summary.pgnGames} c/ lances` : ''}`} />
          <Metric label="Rating clássico médio" value={summary.avgStd ? String(summary.avgStd) : '—'} />
        </section>


        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Ranking interno</h2>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <Link key={k} href={link({ ordem: k })} className={pill(k === sort)}>{SORT_LABEL[k]}</Link>)}
            </div>
          </div>
          {members.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{isSchool ? 'As turmas ainda não têm alunos.' : 'Inclua alunos na aba Alunos para montar o ranking.'}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-900 text-left text-xs text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Aluno</th>
                    <th className="px-3 py-2 font-medium text-right">Clássico</th>
                    <th className="hidden px-3 py-2 font-medium text-right sm:table-cell">Rápido</th>
                    <th className="hidden px-3 py-2 font-medium text-right sm:table-cell">Blitz</th>
                    <th className="px-3 py-2 font-medium text-right">Partidas</th>
                    <th className="px-3 py-2 font-medium text-right">Aprov.</th>
                    <th className="hidden px-3 py-2 font-medium md:table-cell">Último torneio</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m, i) => {
                    const pct = memberPct(m);
                    const age = memberAge(m.birth_year);
                    return (
                      <tr key={m.member_id} className="border-t border-gray-100 dark:border-gray-800 align-top">
                        <td className="px-3 py-2 tabular-nums text-gray-500">{i + 1}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-start justify-between gap-2">
                            {m.player_id ? (
                              <Link href={`/jogadores/${m.player_id}`} className="font-medium text-gray-900 dark:text-gray-100 hover:underline">
                                {m.title ? `${localizedTitle(m.title, locale)} ` : ''}{m.full_name}
                              </Link>
                            ) : (
                              <span className="font-medium text-gray-900 dark:text-gray-100" title="As partidas aparecem depois da primeira inscrição aprovada ou com o ID CBX/FIDE na ficha">
                                {m.full_name} <span className="text-xs font-normal text-gray-400">(sem histórico ainda)</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{[age ? `${age} anos` : null, m.state, m.cbx_id ? `CBX ${m.cbx_id}` : null].filter(Boolean).join(' · ')}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{m.rating_std ?? '—'}</td>
                        <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{m.rating_rpd ?? '—'}</td>
                        <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{m.rating_blz ?? '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{m.games}{m.pgn_games ? <span className="text-xs text-gray-400"> ({m.pgn_games} c/ lances)</span> : null}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{pct === null ? '—' : `${numberLabel(pct)}%`}</td>
                        <td className="hidden px-3 py-2 text-xs text-gray-600 dark:text-gray-400 md:table-cell">{m.last_tournament_name ? `${m.last_tournament_name} (${fmt(m.last_tournament_date)})` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-xs text-gray-400">
            Ratings atuais do cadastro. Partidas e aproveitamento contam só partidas jogadas no período (sem W.O.);
            o aproveitamento só ordena quem jogou ao menos 3.
          </p>
        </section>

        </>
      )}

      {view === 'desempenho' && (
        <section aria-labelledby="group-performance-title" className="space-y-3">
          <h2 id="group-performance-title" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Desempenho dos alunos</h2>
          <nav aria-label="Período do desempenho" className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Período:</span>
            {PERIODS.map((d) => (
              <Link key={d} href={link({ dias: d })} aria-current={d === days ? 'true' : undefined}
                className={`inline-flex min-h-11 items-center ${pill(d === days)}`}>
                {d === 365 ? '1 ano' : `${d} dias`}
              </Link>
            ))}
          </nav>
          {performanceError ? (
            <p role="alert" className="text-sm text-gray-600 dark:text-gray-300">Não conseguimos carregar o desempenho agora. Tente novamente em instantes.</p>
          ) : performance?.length ? (
            <GroupPerformance rows={performance} />
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">Quando houver alunos no grupo, você poderá acompanhar o desempenho deles aqui.</p>
          )}
        </section>
      )}

      <div className="border-t border-gray-200 pt-4 dark:border-gray-800">
        <DeleteGroup groupId={id} name={group.name} kind={kind} classes={classes.length} />
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
      <p className="text-lg font-bold text-gray-900 dark:text-gray-100">{value}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
    </div>
  );
}
