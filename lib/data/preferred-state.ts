import { cookies } from 'next/headers';
import {
  PREFERRED_STATE_COOKIE, PREFERRED_STATUS_COOKIE, parsePreferredState, parsePreferredStatus,
} from '@/lib/utils/preferred-state';

/** Estado escolhido no filtro de torneios (cookie pref_uf), no servidor. */
export async function getPreferredState(): Promise<string | null> {
  return parsePreferredState((await cookies()).get(PREFERRED_STATE_COOKIE)?.value);
}

/** Situação escolhida no filtro de torneios (cookie pref_status), no servidor. */
export async function getPreferredStatus() {
  return parsePreferredStatus((await cookies()).get(PREFERRED_STATUS_COOKIE)?.value);
}
