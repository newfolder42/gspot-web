import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import CharacterMap from '@/components/map/character-map';
import { getMapCharacters } from '@/lib/characterMap';
import { isMobileUserAgent } from '@/lib/device';
import { getCurrentUser } from '@/lib/session';
import { APP_NAME } from '@/types/constants';

// general on purpose: the map will show more than characters
const PAGE_TITLE = `${APP_NAME} რუკა`;

export const metadata: Metadata = {
  title: PAGE_TITLE,
  robots: { index: false, follow: false },
};

/** The map: who can be met where, right now. The post heatmap lives at /heatmap. */
export default async function MapPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/auth/signin');

  const characters = await getMapCharacters(user.userId, { includeAway: true });
  const phone = isMobileUserAgent((await headers()).get('user-agent'));

  return (
    <div className="max-w-5xl mx-auto py-4 px-2">
      <div className="px-2 pb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{PAGE_TITLE}</h1>
        <Link href="/trades" className="text-sm font-medium text-teal-600 dark:text-teal-400 hover:underline">
          გაცვლები
        </Link>
      </div>

      <CharacterMap initial={characters ?? []} phone={phone} />
    </div>
  );
}
