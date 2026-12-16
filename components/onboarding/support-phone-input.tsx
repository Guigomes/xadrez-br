import { useId } from 'react';
import { Input } from '@/components/ui/input';

export function SupportPhoneInput({ value, onChange, disabled, invalid }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Input
        id={id}
        type="tel"
        autoComplete="tel"
        label="Telefone (opcional)"
        placeholder="(67) 90000-0000"
        maxLength={32}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
      />
      <p id={`${id}-hint`} className="text-xs text-gray-600 dark:text-gray-400">
        Se quiser, deixe seu número pra gente poder ajudar você quando precisar.
      </p>
      {invalid && <p id={`${id}-error`} role="alert" className="text-sm text-red-600 dark:text-red-400">Confira o número e inclua o DDD. Você também pode deixar em branco.</p>}
    </div>
  );
}
