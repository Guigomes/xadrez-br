import { describe, expect, it } from 'vitest';
import { fillComputedStage, nameMatchScore, parseCsv, parseOfficialRankingConfig, sectionKey, tableFromCsv } from '../series/official-ranking';

const SHEET = 'https://docs.google.com/spreadsheets/d/e/2PACX-abc_123/pub';

describe('classificação oficial de série (planilha publicada)', () => {
  it('aceita só planilha publicada do Google', () => {
    const ok = parseOfficialRankingConfig({ source: 'FESMAX', sheet_url: SHEET, tabs: [{ label: 'Sub-07 Masc', gid: '506175313' }] });
    expect(ok?.tabs).toEqual([{ label: 'Sub-07 Masc', gid: '506175313' }]);
    for (const sheet_url of ['https://evil.example/pub', 'http://docs.google.com/spreadsheets/d/e/x/pub', `${SHEET}?gid=1`, 'https://docs.google.com.evil.io/spreadsheets/d/e/x/pub']) {
      expect(parseOfficialRankingConfig({ sheet_url, tabs: [{ label: 'a', gid: '1' }] })).toBeNull();
    }
    expect(parseOfficialRankingConfig({ sheet_url: SHEET, tabs: [{ label: 'a', gid: '1&x=2' }] })).toBeNull();
    expect(parseOfficialRankingConfig(null)).toBeNull();
  });

  it('lê CSV com aspas e vírgula no nome', () => {
    expect(parseCsv('a,"Kaori Shikasho, Kariny",3\r\n"x ""y""",,\n')).toEqual([
      ['a', 'Kaori Shikasho, Kariny', '3'],
      ['x "y"', '', ''],
    ]);
  });

  it('mantém cabeçalho e só as linhas com atleta', () => {
    const csv = 'Pos,Atleta,Escola/Projeto,Município,ETP1,ETP2,Final,Descarte,Total,\n1,Miguel Oliveira Silva,Montessori,Campo Grande,20,20,,0,40,\n,,,,,,,,,\n';
    const t = tableFromCsv('Sub-07 Masc', csv);
    expect(t.headers).toEqual(['Pos', 'Atleta', 'Escola/Projeto', 'Município', 'ETP1', 'ETP2', 'Final', 'Descarte', 'Total']);
    expect(t.rows).toEqual([['1', 'Miguel Oliveira Silva', 'Montessori', 'Campo Grande', '20', '20', '', '0', '40']]);
    expect(tableFromCsv('x', 'foo,bar\n1,2').error).toBeTruthy();
  });
});

describe('etapa calculada pelo Gambito (planilha ainda sem a Final)', () => {
  const headers = ['Pos', 'Atleta', 'Escola/Projeto', 'Município', 'ETP1', 'ETP2', 'Final', 'Descarte', 'Total'];
  const table = {
    label: 'Sub-09 Masc',
    headers,
    rows: [
      ['1', 'Davi Jose Dias Batha', 'E', 'Sidrolândia', '14', '20', '', '0', '34'],
      ['2', 'Miguel Marciano Cangussu de Az Carvalho', 'I', 'Campo Grande', '10', '16', '', '0', '26'],
      ['3', 'Pedro Antigo', 'X', 'Dourados', '20', '0', '', '0', '20'],
    ],
  };

  it('casa nomes cortados e recusa quem só divide duas palavras', () => {
    expect(nameMatchScore('Miguel Marciano Cangussu De Azevedo', 'Miguel Marciano Cangussu de Az Carvalho')).toBe(3);
    expect(nameMatchScore('Rafael Insaurralde', 'Rafael Insaurralde')).toBe(2);
    expect(nameMatchScore('Heitor dos Santos Dias', 'Heitor dos Santos Gomes Alves')).toBe(0);
    expect(sectionKey('Sub-07 Masc')).toBe(sectionKey('U07 Masc'));
    expect(sectionKey('U15 Fem')).toBe('15f');
  });

  it('preenche a etapa, descarta a pior e desempata pela última etapa', () => {
    const out = fillComputedStage(table, 'Final', 'Grande Final', [
      { name: 'Miguel Marciano Cangussu De Azevedo', place: 1 },
      { name: 'Davi Jose Dias Batha', place: 2 },
      { name: 'Novo Atleta Silva', place: 3, city: 'Maracaju' },
      { name: 'Fora Do Top Dez', place: 11 },
    ]);
    expect(out.computed).toEqual({ header: 'Final', stageLabel: 'Grande Final', added: 1 });
    // Miguel: 10+16+20 − 10 = 36; Davi: 14+20+16 − 14 = 36 → empate, Miguel melhor na Final.
    expect(out.rows.map((r) => [r[0], r[1].split(' ')[0], r[6], r[7], r[8]])).toEqual([
      ['1', 'Miguel', '20', '10', '36'],
      ['2', 'Davi', '16', '14', '36'],
      ['3', 'Pedro', '0', '0', '20'],
      ['4', 'Novo', '14', '0', '14'],
    ]);
    expect(out.rows[3][3]).toBe('Maracaju');
  });

  it('não mexe quando a planilha já trouxe a etapa', () => {
    const filled = { ...table, rows: table.rows.map((r, i) => (i === 0 ? [...r.slice(0, 6), '20', ...r.slice(7)] : r)) };
    expect(fillComputedStage(filled, 'Final', 'Grande Final', [{ name: 'Davi Jose Dias Batha', place: 1 }])).toBe(filled);
  });
});
