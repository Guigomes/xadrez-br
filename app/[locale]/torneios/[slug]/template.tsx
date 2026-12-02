/**
 * Diferente do layout, o template remonta a cada troca de aba do torneio, o que
 * reinicia a animação de entrada. O cabeçalho e as abas (layout) ficam parados.
 */
export default function TournamentTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-tab-in">{children}</div>;
}
