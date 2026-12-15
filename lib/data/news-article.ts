import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

/** Reaproveita a leitura pública entre os metadados e o corpo da notícia. */
export const getPublicNewsArticle = cache(async (slug: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.from('news')
    .select('slug, title, summary, body_md, cover_path, cover_alt, scope, state, published_at, source_name, source_url')
    .eq('slug', slug)
    .eq('status', 'published')
    .lte('published_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error('Não foi possível carregar a notícia.');
  return data;
});
