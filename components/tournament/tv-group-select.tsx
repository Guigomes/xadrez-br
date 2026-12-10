'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** Troca o grupo exibido na TV pela URL (?grupo=), para o refresh ao vivo manter a escolha. */
export function TvGroupSelect({ groups, selectedId }: { groups: { id: string; name: string }[]; selectedId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="tv-group" className="text-sm font-semibold text-brand-100">Grupo</label>
      <select id="tv-group" value={selectedId} disabled={pending}
        onChange={(event) => {
          const url = new URL(window.location.href);
          url.searchParams.set('grupo', event.target.value);
          url.searchParams.delete('exibir');
          startTransition(() => router.replace(`${url.pathname}${url.search}`, { scroll: false }));
        }}
        className="min-h-11 max-w-[14rem] rounded-lg border border-white/30 bg-brand-900 px-3 py-2 text-base font-semibold text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </div>
  );
}
