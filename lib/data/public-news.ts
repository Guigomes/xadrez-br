import type { SupabaseClient } from '@supabase/supabase-js';
import type { NewsCardData } from '@/components/news/news-card';
import type { Database, NewsScope } from '@/types/database';

export interface NewsFilter {
  scope: NewsScope | 'all';
  state: string | null;
}

/** Mesma lista no HTML inicial e nas consultas feitas ao trocar de filtro. */
export async function fetchPublicNewsList(supabase: SupabaseClient<Database>, filter: NewsFilter): Promise<NewsCardData[]> {
  let query = supabase.from('news')
    .select('id, slug, cover_path, cover_alt, scope, state, published_at, title, summary')
    .eq('status', 'published')
    .lte('published_at', new Date().toISOString())
    .order('published_at', { ascending: false })
    .limit(20);

  if (filter.scope !== 'all') query = query.eq('scope', filter.scope);
  if (filter.scope === 'state' && filter.state) query = query.eq('state', filter.state);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as NewsCardData[];
}
