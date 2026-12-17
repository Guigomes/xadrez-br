'use client';

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';

type Message = { title: string; description?: string };
type Decision = Message & { action: string; tone?: 'danger' | 'primary'; cancelLabel?: string };
type TextDecision = Decision & { label: string; initialValue?: string; required?: boolean };
type Options =
  | ({ kind: 'confirmation' } & Decision)
  | ({ kind: 'text' } & TextDecision)
  | ({ kind: 'notice' } & Message);
type Request = Options & { resolve: (value: string | null) => void };

const DialogContext = createContext<{
  confirmAction: (options: Decision) => Promise<boolean>;
  askText: (options: TextDecision) => Promise<string | null>;
  showNotice: (options: Message) => Promise<void>;
} | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pending = useRef<Request | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const settle = useCallback((value: string | null) => {
    const current = pending.current;
    pending.current = null;
    setRequest(null);
    current?.resolve(value);
  }, []);
  useEffect(() => { settle(null); }, [pathname, settle]);
  useEffect(() => () => pending.current?.resolve(null), []);
  const open = useCallback((options: Options) =>
    new Promise<string | null>((resolve) => {
      if (pending.current) { resolve(null); return; }
      const current: Request = { ...options, resolve };
      pending.current = current;
      setRequest(current);
    }), []);
  const actions = useMemo(() => ({
    confirmAction: async (options: Decision) => (await open({ ...options, kind: 'confirmation' })) !== null,
    askText: (options: TextDecision) => open({ ...options, kind: 'text' }),
    showNotice: async (options: Message) => { await open({ ...options, kind: 'notice' }); },
  }), [open]);

  return (
    <DialogContext.Provider value={actions}>
      {children}
      {request && <ActionDialog request={request} settle={settle} />}
    </DialogContext.Provider>
  );
}

function ActionDialog({ request, settle }: { request: Request; settle: (value: string | null) => void }) {
  const inputId = useId();
  const descriptionId = useId();
  const [value, setValue] = useState(request.kind === 'text' ? request.initialValue ?? '' : '');
  return (
    <Modal title={request.title} onClose={() => settle(null)} describedBy={request.description ? descriptionId : undefined}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); settle(value); }}>
        {request.description && <p id={descriptionId} className="break-words text-sm leading-relaxed text-gray-700 dark:text-gray-300">{request.description}</p>}
        {request.kind === 'text' && (
          <div>
            <label htmlFor={inputId} className="mb-1 block text-sm font-medium">{request.label}</label>
            <Input id={inputId} data-dialog-focus value={value} onChange={(event) => setValue(event.target.value)} required={request.required} />
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {request.kind !== 'notice' && (
            <Button variant="secondary" type="button" className="min-h-11" data-dialog-focus={request.kind === 'confirmation' ? true : undefined} onClick={() => settle(null)}>
              {request.cancelLabel ?? 'Voltar'}
            </Button>
          )}
          <Button type={request.kind === 'notice' ? 'button' : 'submit'} variant={request.kind === 'notice' ? 'primary' : request.tone}
            className="min-h-11" data-dialog-focus={request.kind === 'notice' ? true : undefined}
            disabled={request.kind === 'text' && request.required && !value.trim()} onClick={request.kind === 'notice' ? () => settle('') : undefined}>
            {request.kind === 'notice' ? 'Entendi' : request.action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function useDialogs() {
  const actions = useContext(DialogContext);
  if (!actions) throw new Error('useDialogs precisa de DialogProvider');
  return actions;
}
