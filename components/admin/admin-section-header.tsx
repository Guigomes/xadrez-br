import type { ReactNode } from 'react';

/**
 * Cabeçalho de uma aba do painel do torneio no padrão das áreas da conta (Meus enxadristas,
 * Área do professor): mesmo degradê, frase falando com a pessoa e a ação principal ao lado.
 * Sem o mascote, porque o painel do torneio já tem o próprio cabeçalho.
 */
export function AdminSectionHeader({ title, description, children }: {
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="area-banner flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="min-w-0">
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">{title}</h2>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-gray-700 dark:text-gray-300">{description}</p>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
