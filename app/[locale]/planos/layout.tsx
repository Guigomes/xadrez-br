import { redirect } from '@/i18n/navigation';
import { BILLING_UI_VISIBLE } from '@/lib/billing/visibility';

/** Planos fica fora do ar enquanto as telas de assinatura estão desligadas (lib/billing/visibility.ts). */
export default async function PlanosLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  if (!BILLING_UI_VISIBLE) {
    const { locale } = await params;
    redirect({ href: '/', locale });
  }
  return children;
}
