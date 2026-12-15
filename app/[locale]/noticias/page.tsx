import { NewsList } from '@/components/news/news-list';
import { fetchPublicNewsList } from '@/lib/data/public-news';
import { createClient } from '@/lib/supabase/server';

export default async function NewsListPage() {
  const supabase = await createClient();
  // Os links já vêm no HTML; o cliente mantém os filtros e pode retentar se a leitura falhar.
  const initialNews = await fetchPublicNewsList(supabase, { scope: 'all', state: null }).catch(() => undefined);
  return <NewsList initialNews={initialNews} />;
}
