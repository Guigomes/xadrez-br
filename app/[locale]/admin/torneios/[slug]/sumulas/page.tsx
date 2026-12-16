import type { Metadata } from 'next';
import { ScoresheetsAdmin } from '@/components/admin/scoresheets-admin';

export const metadata: Metadata = { title: 'Súmulas eletrônicas' };

export default async function ScoresheetsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ScoresheetsAdmin slug={slug} />;
}
