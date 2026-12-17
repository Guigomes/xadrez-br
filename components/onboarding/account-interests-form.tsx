'use client';

import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ACCOUNT_INTERESTS, type AccountInterest } from '@/lib/account-interests';

interface AccountInterestsFormProps {
  initialInterests: readonly AccountInterest[];
  onSave: (interests: AccountInterest[]) => void;
  onSkip?: () => void;
  pending: boolean;
  failed: boolean;
  saved?: boolean;
  children?: ReactNode;
}

export function AccountInterestsForm({ initialInterests, onSave, onSkip, pending, failed, saved, children }: AccountInterestsFormProps) {
  const hintId = useId();
  const [draft, setDraft] = useState<readonly AccountInterest[] | null>(null);
  const interests = draft ?? initialInterests;
  const matchesSaved = interests.length === initialInterests.length && interests.every((id) => initialInterests.includes(id));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        onSave([...interests]);
      }}
      className="space-y-3"
    >
      <fieldset disabled={pending} aria-describedby={hintId}>
        <legend className="font-semibold text-gray-900 dark:text-gray-100">O que você quer fazer por aqui?</legend>
        <p id={hintId} className="mb-3 mt-1 text-sm text-gray-600 dark:text-gray-400">
          Pode marcar mais de uma opção. Se mudar de ideia, é só ajustar suas escolhas em Preferências.
        </p>
        <div className="space-y-2">
          {ACCOUNT_INTERESTS.map(({ id, label }) => (
            <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 dark:border-gray-700 dark:text-gray-100 dark:has-[:checked]:bg-brand-950">
              <input
                type="checkbox"
                data-dialog-focus={onSkip && id === ACCOUNT_INTERESTS[0].id ? true : undefined}
                checked={interests.includes(id)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setDraft(checked ? [...interests, id] : interests.filter((interest) => interest !== id));
                }}
                className="size-4 shrink-0 accent-brand-600"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {children}
      {failed && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível salvar suas escolhas. Tente de novo.
        </p>
      )}
      <div className={onSkip ? 'flex flex-wrap justify-end gap-2' : 'flex flex-wrap items-center gap-3'}>
        {onSkip && <Button type="button" variant="ghost" disabled={pending} onClick={onSkip} className="min-h-11">Agora não</Button>}
        <Button type="submit" loading={pending} className="min-h-11">{onSkip ? 'Continuar' : 'Salvar interesses'}</Button>
        {!onSkip && <span role="status" className="text-sm text-green-700 dark:text-green-400">{saved && matchesSaved ? 'Interesses salvos.' : ''}</span>}
      </div>
    </form>
  );
}
