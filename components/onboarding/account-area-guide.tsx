'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Gambito } from '@/components/mascot/gambito';
import { useDismissAccountAreaGuide } from '@/lib/hooks/use-auth';
import type { AccountAreaGuideContent } from '@/lib/account-interests';

export function AccountAreaGuide({ area, userId }: { area: AccountAreaGuideContent; userId: string }) {
  const [closed, setClosed] = useState(false);
  const [neverAgain, setNeverAgain] = useState(false);
  const dismiss = useDismissAccountAreaGuide();
  if (closed) return null;

  function close() {
    if (dismiss.isPending) return;
    if (neverAgain) dismiss.mutate({ area: area.id, userId });
    else setClosed(true);
  }

  return (
    <Modal title={area.title} onClose={close}>
      <div className="flex items-center gap-3">
        <Gambito pose="acenando" alt="" className="w-14 shrink-0" />
        <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-400">{area.guide}</p>
      </div>
      {dismiss.isError && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">Não foi possível salvar sua escolha. Tente de novo.</p>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            checked={neverAgain}
            disabled={dismiss.isPending}
            onChange={(event) => setNeverAgain(event.target.checked)}
            className="size-4 accent-brand-600"
          />
          Não mostrar novamente
        </label>
        <Button className="min-h-11" data-dialog-focus onClick={close} loading={dismiss.isPending}>Entendi</Button>
      </div>
    </Modal>
  );
}
