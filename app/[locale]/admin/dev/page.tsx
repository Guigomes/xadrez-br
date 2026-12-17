'use client';

import { useState } from 'react';
import { useDialogs } from '@/components/ui/dialog-provider';
import { Link } from '@/i18n/navigation';
import { useProfile } from '@/lib/hooks/use-auth';
import { useAllTournaments, useTestPlayersCount, useGenerateTestPlayers, useCleanupTestPlayers } from '@/lib/hooks/use-dev-panel';
import { useGroups, useCreateDefaultGroup } from '@/lib/hooks/use-native-rounds';
import { PageSpinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';

export default function DevPanelPage() {
  const { data: profile, isLoading: loadingProfile } = useProfile();

  if (loadingProfile) return <PageSpinner />;
  if (profile?.role !== 'admin') {
    return (
      <EmptyState icon="🔒" title="Acesso restrito"
        description="Este painel é exclusivo para administradores do sistema." />
    );
  }
  return <DevPanel />;
}

function DevPanel() {
  const { confirmAction } = useDialogs();
  const { data: tournaments, isLoading } = useAllTournaments();
  const { data: testCount } = useTestPlayersCount();
  const generate = useGenerateTestPlayers();
  const cleanup = useCleanupTestPlayers();

  const [tournamentId, setTournamentId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [count, setCount] = useState(8);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const { data: groups } = useGroups(tournamentId);
  const createGroup = useCreateDefaultGroup(tournamentId);
  const selectedTournament = tournaments?.find((t) => t.id === tournamentId);

  async function handleGenerate() {
    setError(''); setMessage('');
    if (!tournamentId || !groupId) { setError('Selecione o torneio e o grupo.'); return; }
    try {
      const n = await generate.mutateAsync({ tournamentId, groupId, count });
      setMessage(`✅ ${n} enxadristas de teste criados.`);
    } catch (e: any) {
      setError(e.message ?? 'Erro ao gerar enxadristas.');
    }
  }

  async function handleCleanup() {
    if (!await confirmAction({ title: 'Remover enxadristas de teste?', description: 'Isso remove todos os enxadristas de teste de todos os torneios e apaga as mesas e rodadas em que jogaram.', action: 'Remover todos', tone: 'danger' })) return;
    setError(''); setMessage('');
    try {
      const n = await cleanup.mutateAsync();
      setMessage(`🧹 ${n} enxadristas de teste removidos.`);
    } catch (e: any) {
      setError(e.message ?? 'Erro ao limpar.');
    }
  }

  return (
    <div className="max-w-xl">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">🛠 Painel de desenvolvedor</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Gere participantes fictícios para testar torneios rapidamente. Visível só para admin.
        </p>
        <Link href="/admin/estatisticas" className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400">
          Estatísticas do site <span aria-hidden="true">→</span>
        </Link>
      </div>

      {error && (
        <p className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {message && (
        <p className="mb-4 rounded-lg bg-green-50 dark:bg-green-950/30 px-4 py-3 text-sm text-green-700 dark:text-green-400">
          {message}
        </p>
      )}

      <div className="card p-5 space-y-4 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Gerar participantes de teste</h2>

        {isLoading ? <PageSpinner /> : (
          <Select label="Torneio" value={tournamentId} onChange={(e) => { setTournamentId(e.target.value); setGroupId(''); }}>
            <option value="">Selecione…</option>
            {(tournaments ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.mode === 'native' ? 'nativo' : t.mode === 'app' ? 'app' : 'importado'})</option>
            ))}
          </Select>
        )}

        {tournamentId && (
          !groups?.length ? (
            <Button variant="secondary" size="sm" loading={createGroup.isPending}
              onClick={() => createGroup.mutate('Absoluto')}>
              Criar grupo &quot;Absoluto&quot; primeiro
            </Button>
          ) : (
            <Select label="Grupo" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Selecione…</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
          )
        )}

        <Input
          label="Quantidade de enxadristas"
          type="number" min={1} max={300}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />

        <Button loading={generate.isPending} onClick={handleGenerate} disabled={!tournamentId || !groupId}>
          Gerar {count} enxadristas de teste
        </Button>

        {selectedTournament && (
          <a
            href={`/admin/torneios/${selectedTournament.slug}/rodadas`}
            className="block text-xs text-brand-600 dark:text-brand-400 hover:underline"
          >
            → Ir para as rodadas deste torneio
          </a>
        )}
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Fotos dos enxadristas</h2>
        <Link href="/admin/dev/fotos-jogadores" className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline">
          → Consultar se um enxadrista tem foto (o envio é feito pelo próprio enxadrista)
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Planos</h2>
        <Link
          href="/admin/dev/planos"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Trocar o plano de assinatura de um usuário
        </Link>
        <Link
          href="/admin/dev/testes-gratuitos"
          className="block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Testes gratuitos: interruptor, parâmetros por plano e extensão de prazo
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Receitas</h2>
        <Link
          href="/admin/relatorios"
          className="block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Pedidos de relatório de desempenho
        </Link>
        <Link
          href="/admin/repasses"
          className="block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Repasses das inscrições pagas aos organizadores
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Tutoriais</h2>
        <Link
          href="/admin/dev/tutoriais"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Vídeos de tutorial do organizador (em revisão, só admin)
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Notícias</h2>
        <Link
          href="/admin/dev/noticias"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Escrever e publicar notícias do site
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Chatbot de suporte</h2>
        <Link
          href="/admin/dev/chat"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Ver histórico de conversas com o Gambito
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Acessos do site</h2>
        <Link
          href="/admin/dev/acessos"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Ver acessos separados por aparelho
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Log de erros</h2>
        <Link
          href="/admin/dev/erros"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Ver erros não esperados capturados no site
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Perguntas sem resposta</h2>
        <Link
          href="/admin/dev/sem-resposta"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Ver o que o Gambito não conseguiu responder
        </Link>
      </div>

      <div className="card p-5 space-y-2 mb-4">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Torneio importado (chess-results)</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Torneios comuns são sempre nativos. O modo &quot;importado&quot; é exclusivo daqui.
        </p>
        <Link
          href="/admin/torneios/novo/do-chess-results"
          className="inline-block text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
        >
          → Criar torneio importado do chess-results
        </Link>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="font-semibold text-gray-900 dark:text-gray-100">Limpeza</h2>
        <Link href="/admin/dev/contas" className="block text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
          → Buscar e excluir uma conta pelo e-mail
        </Link>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {testCount ?? 0} enxadrista(s) de teste no banco (em todos os torneios).
        </p>
        <Button variant="danger" loading={cleanup.isPending} onClick={handleCleanup} disabled={!testCount}>
          🧹 Limpar todos os enxadristas de teste
        </Button>
      </div>
    </div>
  );
}
