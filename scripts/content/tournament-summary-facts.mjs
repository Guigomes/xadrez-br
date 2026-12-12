/**
 * Levanta os fatos dos torneios encerrados mais recentes para escrever os resumos
 * (notícias "resumo-<slug>"). Só lê o banco; não grava nada.
 *
 * Uso: node --env-file=.env.local scripts/content/tournament-summary-facts.mjs <saida.json> [limite=35]
 */
import { createRequire } from 'module';
import { writeFileSync } from 'fs';

const pg = createRequire(process.cwd() + '/package.json')('pg');
const out = process.argv[2];
const limit = Number(process.argv[3] ?? 35);
if (!out) throw new Error('informe o arquivo de saída');

const c = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL });
await c.connect();

const q = async (sql, params = []) => (await c.query(sql, params)).rows;

function expected(ra, rb) {
  return 1 / (1 + 10 ** ((rb - ra) / 400));
}

try {
  const tournaments = await q(
    `select t.id, t.slug, t.name, t.city, t.state, t.start_date, t.end_date, t.time_control,
            t.time_control_kind, t.rounds_count, t.mode, t.tournament_type, t.is_international,
            t.description,
            (select count(*) from rounds r where r.tournament_id = t.id and r.status in ('ongoing','finished'))::int as published_rounds,
            (select count(*) from tournament_players tp where tp.tournament_id = t.id)::int as players,
            (select count(*) from standings s where s.tournament_id = t.id)::int as standings_rows
       from tournaments t
      where t.is_public and t.status = 'finished'
        and exists (select 1 from rounds r where r.tournament_id = t.id and r.status in ('ongoing','finished'))
      order by coalesce(t.end_date, t.start_date) desc
      limit $1`,
    [limit],
  );

  const result = [];
  for (const t of tournaments) {
    // Rating da participação: nacional (EloN) ou FIDE (EloI) guardados no torneio; no nativo,
    // o rating global do ritmo do torneio.
    const ratingCol =
      t.time_control_kind === 'rapid' ? 'rating_rpd' : t.time_control_kind === 'blitz' ? 'rating_blz' : 'rating_std';
    const players = await q(
      `select tp.id, p.full_name, p.city, p.state, p.federation, p.title,
              coalesce(nullif(tp.national_rating, 0), nullif(tp.fide_rating, 0),
                       case when $2 = 'native' then nullif(p.${ratingCol}, 0) end) as rating,
              tp.pairing_group_id, pg.name as group_name, pg.sort_order,
              s.points, s.rank, s.wins, s.draws, s.losses, s.games_played, s.performance_rating
         from tournament_players tp
         join players p on p.id = tp.player_id
         left join pairing_groups pg on pg.id = tp.pairing_group_id
         left join standings s on s.tournament_player_id = tp.id
        where tp.tournament_id = $1`,
      [t.id, t.mode],
    );
    const byId = new Map(players.map((p) => [p.id, p]));

    const pairings = await q(
      `select pr.white_tp_id, pr.black_tp_id, pr.result, pr.is_bye, r.round_number
         from pairings pr join rounds r on r.id = pr.round_id
        where pr.tournament_id = $1 and r.status in ('ongoing','finished')`,
      [t.id],
    );

    let whiteWins = 0, blackWins = 0, draws = 0, forfeits = 0, unfinished = 0;
    const zebras = [];
    const scoreVsExpected = new Map(); // tp -> { actual, expected, games }
    for (const pr of pairings) {
      if (pr.is_bye || !pr.white_tp_id || !pr.black_tp_id) continue;
      if (['forfeit_white', 'forfeit_black', 'double_forfeit'].includes(pr.result)) { forfeits++; continue; }
      if (!['1-0', '0-1', '1/2-1/2'].includes(pr.result)) { unfinished++; continue; }
      if (pr.result === '1-0') whiteWins++;
      else if (pr.result === '0-1') blackWins++;
      else draws++;
      const w = byId.get(pr.white_tp_id);
      const b = byId.get(pr.black_tp_id);
      if (!w || !b || !w.rating || !b.rating) continue;
      const ws = pr.result === '1-0' ? 1 : pr.result === '0-1' ? 0 : 0.5;
      const winner = ws === 1 ? w : ws === 0 ? b : null;
      const loser = ws === 1 ? b : ws === 0 ? w : null;
      if (winner && winner.rating < loser.rating) {
        zebras.push({
          round: pr.round_number, group: winner.group_name, diff: loser.rating - winner.rating,
          winner: winner.full_name, winner_rating: winner.rating, loser: loser.full_name, loser_rating: loser.rating,
        });
      }
      for (const [me, opp, sc] of [[w, b, ws], [b, w, 1 - ws]]) {
        const acc = scoreVsExpected.get(me.id) ?? { actual: 0, expected: 0, games: 0 };
        acc.actual += sc;
        acc.expected += expected(me.rating, opp.rating);
        acc.games += 1;
        scoreVsExpected.set(me.id, acc);
      }
    }
    zebras.sort((a, b) => b.diff - a.diff);

    // Pódio por grupo de emparceiramento (o rank da classificação é por grupo).
    const groups = new Map();
    for (const p of players) {
      const key = p.pairing_group_id ?? 'sem-grupo';
      if (!groups.has(key)) groups.set(key, { name: p.group_name ?? 'Absoluto', sort_order: p.sort_order ?? 0, players: [] });
      groups.get(key).players.push(p);
    }
    const groupFacts = [...groups.values()]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((g) => {
        const ranked = g.players.filter((p) => p.rank != null).sort((a, b) => a.rank - b.rank);
        const rated = g.players.filter((p) => p.rating);
        const champ = ranked[0];
        const second = ranked[1];
        return {
          name: g.name,
          players: g.players.length,
          rated_players: rated.length,
          avg_rating: rated.length ? Math.round(rated.reduce((s, p) => s + p.rating, 0) / rated.length) : null,
          top_seeds: [...rated].sort((a, b) => b.rating - a.rating).slice(0, 3)
            .map((p) => ({ name: p.full_name, rating: p.rating, final_rank: p.rank })),
          podium: ranked.slice(0, 3).map((p) => ({
            rank: p.rank, name: p.full_name, title: p.title, rating: p.rating, points: Number(p.points),
            wins: p.wins, draws: p.draws, losses: p.losses, games: p.games_played,
            performance: p.performance_rating, city: p.city, state: p.state, federation: p.federation,
          })),
          champion_unbeaten: champ ? champ.losses === 0 : null,
          champion_margin: champ && second ? Number(champ.points) - Number(second.points) : null,
        };
      });

    const minGames = Math.max(3, Math.ceil((t.published_rounds / Math.max(1, groups.size)) * 0.6));
    const over = [...scoreVsExpected.entries()]
      .map(([id, a]) => ({ id, ...a, delta: a.actual - a.expected }))
      .filter((a) => a.games >= minGames)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 3)
      .map((a) => {
        const p = byId.get(a.id);
        return {
          name: p.full_name, rating: p.rating, group: p.group_name, points: Number(p.points), rank: p.rank,
          games_rated: a.games, actual: a.actual, expected: Math.round(a.expected * 10) / 10,
          delta: Math.round(a.delta * 10) / 10,
        };
      });

    // Campanha do campeão do maior grupo, rodada a rodada (cor, resultado e quem era o adversário).
    const mainGroup = [...groups.values()].sort((a, b) => b.players.length - a.players.length)[0];
    const champion = mainGroup?.players.find((p) => p.rank === 1);
    const championPath = champion
      ? pairings
          .filter((pr) => pr.white_tp_id === champion.id || pr.black_tp_id === champion.id)
          .sort((a, b) => a.round_number - b.round_number)
          .map((pr) => {
            if (pr.is_bye || !pr.white_tp_id || !pr.black_tp_id) return { round: pr.round_number, result: pr.result, bye: true };
            const white = pr.white_tp_id === champion.id;
            const opp = byId.get(white ? pr.black_tp_id : pr.white_tp_id);
            const r = pr.result;
            const outcome =
              r === '1/2-1/2' ? 'empate'
              : (r === '1-0' && white) || (r === '0-1' && !white) ? 'vitória'
              : (r === '0-1' && white) || (r === '1-0' && !white) ? 'derrota'
              : r;
            return { round: pr.round_number, color: white ? 'brancas' : 'pretas', outcome, opp_rating: opp?.rating ?? null, opp_final_rank: opp?.rank ?? null };
          })
      : [];

    // Líder (ou líderes) depois de cada rodada no maior grupo, pelos pontos acumulados.
    const mainIds = new Set((mainGroup?.players ?? []).map((p) => p.id));
    const acc = new Map();
    const rounds = [...new Set(pairings.map((p) => p.round_number))].sort((a, b) => a - b);
    const leaders = [];
    for (const rn of rounds) {
      for (const pr of pairings.filter((p) => p.round_number === rn)) {
        const add = (id, pts) => { if (id && mainIds.has(id)) acc.set(id, (acc.get(id) ?? 0) + pts); };
        const r = pr.result;
        if (r === '1-0') { add(pr.white_tp_id, 1); add(pr.black_tp_id, 0); }
        else if (r === '0-1') { add(pr.white_tp_id, 0); add(pr.black_tp_id, 1); }
        else if (r === '1/2-1/2') { add(pr.white_tp_id, 0.5); add(pr.black_tp_id, 0.5); }
        else if (r === 'forfeit_black' || (pr.is_bye && r === 'bye')) add(pr.white_tp_id, 1);
        else if (r === 'forfeit_white') add(pr.black_tp_id, 1);
      }
      const max = Math.max(0, ...acc.values());
      const lead = [...acc.entries()].filter(([, v]) => v === max).map(([id]) => byId.get(id)?.full_name);
      leaders.push({ round: rn, points: max, leaders: lead.length > 4 ? `${lead.length} jogadores` : lead });
    }

    const cities = new Set(players.filter((p) => p.city).map((p) => `${p.city}/${p.state ?? ''}`));
    const states = new Set(players.filter((p) => p.state).map((p) => p.state));
    const feds = new Set(players.filter((p) => p.federation).map((p) => p.federation));
    const played = whiteWins + blackWins + draws;
    const pct = (n) => (played ? Math.round((n / played) * 100) : null);

    result.push({
      slug: t.slug, name: t.name, mode: t.mode, city: t.city, state: t.state,
      start_date: t.start_date, end_date: t.end_date, time_control: t.time_control,
      time_control_kind: t.time_control_kind, tournament_type: t.tournament_type,
      is_international: t.is_international, rounds_count: t.rounds_count,
      published_rounds: t.published_rounds, players: t.players, standings_rows: t.standings_rows,
      groups_count: groups.size, cities: cities.size, states: [...states], federations: [...feds],
      games: {
        played, white_wins: whiteWins, black_wins: blackWins, draws, forfeits, unfinished,
        pct_white: pct(whiteWins), pct_black: pct(blackWins), pct_draws: pct(draws),
      },
      biggest_upsets: zebras.slice(0, 3),
      overperformers: over,
      main_group: mainGroup?.name ?? null,
      champion_path: championPath,
      leaders_by_round: leaders,
      groups: groupFacts,
      description: t.description,
    });
  }
  writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(`${result.length} torneios em ${out}`);
  for (const r of result) {
    console.log(r.slug, '| jogadores', r.players, '| grupos', r.groups_count, '| standings', r.standings_rows, '| partidas', r.games.played);
  }
} finally {
  await c.end();
}
