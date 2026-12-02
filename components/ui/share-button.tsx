'use client';

import { useState } from 'react';
import { Button } from './button';

interface ShareButtonProps {
  title: string;
  text?: string;
  url?: string;
  /** Compartilha o endereço atual sem a query (ex.: ?group= que só serve à navegação). */
  withoutQuery?: boolean;
}

export function ShareButton({ title, text, url, withoutQuery }: ShareButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleShare() {
    const shareUrl = url ?? (withoutQuery ? `${window.location.origin}${window.location.pathname}` : window.location.href);
    if (navigator.share) {
      await navigator.share({ title, text, url: shareUrl });
    } else {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <Button variant="secondary" size="sm" onClick={handleShare}>
      <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
      </svg>
      <span className="hidden sm:inline">{copied ? 'Link copiado!' : 'Compartilhar'}</span>
    </Button>
  );
}
