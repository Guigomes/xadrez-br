import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

/** Só a ausência confirmada vira 404. Em falha de consulta, deixe a rota decidir. */
export async function hasPublishedNewsSlug(slug: string): Promise<boolean | null> {
  try {
    const supabase = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    // Cliente anônimo: a RLS restringe às notícias publicadas com data já efetiva.
    const { data, error } = await supabase.from('news').select('id')
      .eq('slug', decodeURIComponent(slug))
      .eq('status', 'published')
      .limit(1)
      .abortSignal(AbortSignal.timeout(2_500));
    if (error || !data) return null;
    return data.length > 0;
  } catch {
    return null;
  }
}
