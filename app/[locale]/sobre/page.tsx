import type { Metadata } from 'next';
import { Link } from '@/i18n/navigation';
import { LegalPage } from '@/components/legal/legal-page';

export const metadata: Metadata = {
  title: 'Sobre o Gambito Torneios',
  description:
    'O que é o Gambito Torneios, para quem foi feito e de onde vêm os dados: torneios de xadrez com rodadas, ' +
    'classificação e avisos para enxadristas, pais, professores e organizadores.',
  alternates: { canonical: '/sobre' },
};

export default function AboutPage() {
  return (
    <LegalPage title="Sobre o Gambito Torneios">
      <p>
        O Gambito Torneios reúne num só lugar os torneios de xadrez do Brasil: agenda, inscrições, emparceiramentos
        de cada rodada, resultados e classificação, no celular e atualizados durante o evento. É mantido por uma
        pessoa, com a ajuda de organizadores, árbitros e enxadristas que enviam torneios e sugestões.
      </p>

      <h2>Para quem é</h2>
      <ul>
        <li>
          <b>Enxadristas e pais</b>: encontrar torneios perto, se inscrever, ver a mesa da próxima rodada e receber
          aviso quando sai o resultado de quem você acompanha, sem ficar atualizando a página.
        </li>
        <li>
          <b>Professores e escolas</b>: ver os alunos de vários torneios e categorias numa tela só e fazer a
          inscrição da turma de uma vez.
        </li>
        <li>
          <b>Organizadores e árbitros</b>: montar o torneio, receber inscrições, gerar as rodadas no sistema suíço,
          lançar resultados e mostrar rodada e classificação numa TV no salão de jogos.
        </li>
      </ul>

      <h2>Como os torneios chegam ao site</h2>
      <p>Há três caminhos, e a página de cada torneio deixa claro qual é o caso:</p>
      <ul>
        <li>
          <b>Organizados no Gambito</b>: o organizador cria o torneio aqui e conduz as rodadas pelo site. O
          emparceiramento suíço usa o bbpPairings, implementação do sistema holandês da FIDE.
        </li>
        <li>
          <b>Pelo aplicativo Gambito Lite</b>: o árbitro conduz o torneio no celular Android, mesmo sem internet no
          local, e publica rodadas e classificação no site.
        </li>
        <li>
          <b>Acompanhados de outros sites</b>: torneios divulgados no chess-results.com ou no info64.org são
          sincronizados durante o evento. Nesses, o resultado oficial é o do site de origem, que fica sempre
          linkado na descrição do torneio. Pode haver alguns minutos de atraso em relação à fonte.
        </li>
      </ul>

      <h2>Como produzimos o conteúdo</h2>
      <p>
        Os artigos do <Link href="/guia">Guia</Link> explicam regras e termos do xadrez de torneio e citam, no fim de
        cada um, as fontes oficiais (como as Leis do Xadrez e os regulamentos da FIDE e da CBX). Os resumos das{' '}
        <Link href="/noticias">notícias</Link> são escritos a partir dos dados publicados de cada torneio:
        classificação, rodadas e resultados. Se você achar um erro em um artigo ou em um resumo, avise pelo{' '}
        <Link href="/contato">contato</Link> que a correção entra no texto.
      </p>

      <h2>Dados de crianças e adolescentes</h2>
      <p>
        Grande parte dos enxadristas é menor de idade. O site mostra só o necessário para acompanhar o torneio
        (nome, categoria, clube ou cidade, rating e resultados). Foto só aparece quando a conta do próprio
        enxadrista ou do responsável envia e autoriza. Pedidos de correção ou remoção são atendidos pelo{' '}
        <Link href="/contato">contato</Link>. Detalhes na <Link href="/privacidade">Política de Privacidade</Link>.
      </p>

      <h2>Anúncios</h2>
      <p>
        O site é gratuito para quem acompanha torneios e pode exibir anúncios do Google em páginas de conteúdo.
        Anúncios não aparecem nas telas de inscrição, da conta, da arbitragem ou da TV do salão.
      </p>

      <h2>Fale com a gente</h2>
      <p>
        Quer ver um torneio aqui, achou um erro num resultado ou tem uma ideia? Use a página de{' '}
        <Link href="/contato">contato</Link>.
      </p>
    </LegalPage>
  );
}
