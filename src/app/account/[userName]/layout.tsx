import React from 'react';
import { notFound } from 'next/navigation';
import AccountTabs from '@/components/account/account-tabs';
import FollowButton from '@/components/account/follow-button';
import XPBar from '@/components/xp-bar';
import StreakBadge from '@/components/streak-badge';
import { getAccountByAlias } from '@/lib/account';
import { formatAge } from '@/lib/dates';
import { getCurrentUser } from '@/lib/session';
import { getUserStreakInfo } from '@/lib/streaks';
import { getLevelFromXp } from '@/lib/xp';
import ProfileAvatar from '@/components/common/profileAvatar';
import ImageUpload from '@/components/image-upload';
import ReportUserButton from '@/components/report-user-button';
import ShareProfileButton from '@/components/account/share-profile-button';
import { getAccountPostsCount } from '@/lib/posts';

type Props = {
  children: React.ReactNode;
  params: Promise<{ userName: string }>;
};

export default async function UserLayout({ children, params }: Props) {
  const [{ userName }, currentUser] = await Promise.all([params, getCurrentUser()]);
  const account = await getAccountByAlias(userName, currentUser?.userId ?? null);
  
  if (!account) notFound();
  
  const [xpInfo, streak, postsCount] = await Promise.all([
    getLevelFromXp(account.level?.xp ?? 0),
    getUserStreakInfo(account.user.id),
    getAccountPostsCount(account.user.id),
  ]);

  const { user, profilePhoto, connection, isOwnProfile } = account;
  const tabs = [
    { id: 'overview', label: 'პოსტები', href: `/account/${userName}` },
    { id: 'guesses', label: 'გამოცნობები', href: `/account/${userName}/guesses` },
    { id: 'achievements', label: 'მიღწევები', href: `/account/${userName}/achievements` },
    { id: 'connections', label: 'კავშირები', href: `/account/${userName}/connections` },
  ];

  if (isOwnProfile) {
    tabs.push({ id: 'heatmap', label: 'რუკა', href: `/account/${userName}/heatmap` });
  }

  return (
    <div className="max-w-5xl mx-auto py-4 px-2">
      <div className="overflow-hidden">
        <div className="p-4">
          <div className="flex flex-row gap-4 items-center">
            <div className="relative flex items-center">
              <div className="relative">
                <ProfileAvatar
                  name={user.alias}
                  photoUrl={profilePhoto?.url ?? null}
                  className="h-20 w-20 rounded-md text-2xl"
                  initialsClassName="text-2xl font-semibold"
                  width={80}
                  height={80}
                />
                {isOwnProfile && (
                  <div className="absolute bottom-1 right-1 sm:bottom-1 sm:right-1">
                    <ImageUpload />
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-50 truncate">&apos;{user.alias}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <div className="flex-1 space-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                  <p>ასაკი: {formatAge(user.age)}</p>
                  <p>{postsCount} პოსტი</p>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  {currentUser && !isOwnProfile && (
                    <>
                      <FollowButton alias={user.alias} initialConnected={Boolean(connection?.id)} />
                      <ReportUserButton userId={user.id} />
                    </>
                  )}
                  <ShareProfileButton alias={user.alias} />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <XPBar xp={xpInfo} />
            </div>
            {streak && <StreakBadge streak={streak} showFreezes={isOwnProfile} />}
          </div>
        </div>

        <div className="px-4">
          <AccountTabs tabs={tabs} />
        </div>

        <main className="p-2">
          {children}
        </main>
      </div>
    </div>
  );
}
