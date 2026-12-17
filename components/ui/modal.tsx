'use client';

import { useEffect, useId, useRef } from 'react';
import { IconButton } from '@/components/ui/action-icon';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  brandHeader?: { label: string; icon: React.ReactNode };
  dismissible?: boolean;
  describedBy?: string;
  wide?: boolean;
}

/** Caixa de diálogo do Gambito; o navegador cuida da navegação por foco e da camada modal. */
export function Modal({ title, onClose, children, brandHeader, dismissible = true, describedBy, wide = false }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => { event.preventDefault(); if (dismissible) onClose(); }}
      onClick={(event) => { if (dismissible && event.target === event.currentTarget) onClose(); }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-brand-200 bg-white p-0 text-gray-900 shadow-xl shadow-brand-950/25 backdrop:bg-black/50 dark:border-brand-800 dark:bg-gray-900 dark:text-gray-100 ${wide ? 'max-w-lg' : 'max-w-md'}`}
    >
      <div>
        <div className="area-banner flex items-center gap-3 rounded-none border-x-0 border-t-0 px-4 py-4 sm:px-5">
          {brandHeader && (
            <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-700 text-xl text-white dark:bg-brand-900 dark:text-brand-100">
              {brandHeader.icon}
            </span>
          )}
          <div className="min-w-0 flex-1">
            {brandHeader && <p className="mb-0.5 text-xs font-semibold uppercase tracking-wide text-brand-800 dark:text-brand-300">{brandHeader.label}</p>}
            <h2 id={titleId} className="break-words text-lg font-semibold leading-tight">{title}</h2>
          </div>
          {dismissible && <IconButton icon="close" size="sm" label="Fechar" onClick={onClose} className="-mr-1 size-11" />}
        </div>
        <div className="p-4 sm:p-5">{children}</div>
      </div>
    </dialog>
  );
}
