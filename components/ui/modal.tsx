'use client';

import { useEffect } from 'react';
import { IconButton } from '@/components/ui/action-icon';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** Modal genérico — overlay + painel, fecha com Esc ou clique fora. */
export function Modal({ title, onClose, children }: ModalProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-gray-900 shadow-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 id="modal-title" className="font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
          <IconButton icon="close" size="sm" label="Fechar" onClick={onClose} className="-mr-2" />
        </div>
        {children}
      </div>
    </div>
  );
}
