import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import TradeLists from '@/components/trade/trade-lists';
import { getCurrentUser } from '@/lib/session';
import { getTradeLists } from '@/lib/trades';

export const metadata: Metadata = {
  title: 'გაცვლები',
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ tab?: string }>;
};

export default async function TradesPage({ searchParams }: Props) {
  const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
  if (!user) redirect('/auth/signin');

  const lists = await getTradeLists(user.userId);

  return (
    <div className="max-w-2xl mx-auto py-4 px-3">
      <h1 className="pb-3 text-2xl font-semibold text-zinc-900 dark:text-zinc-50">გაცვლები</h1>
      <TradeLists initial={lists} initialTab={params.tab === 'approvals' ? 'approvals' : 'mine'} />
    </div>
  );
}
