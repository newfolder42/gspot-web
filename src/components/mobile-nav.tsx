"use client";

import Link from "next/link";
import { CompassIcon, HeatmapIcon, HomeIcon, InfoIcon, MapIcon, MapPinIcon, NewUsersIcon, SmartphoneIcon } from "@/components/icons";
import { ZoneBaseType } from "@/types/zone";
import ProfileAvatar from "@/components/common/profileAvatar";
import { isIOSUserAgent } from "@/lib/device";
import { playStoreUrl } from "@/lib/play-store";

type MobileNavProps = {
  open: boolean;
  setOpen: (open: boolean) => void;
  zones?: ZoneBaseType[] | null;
};

export default function MobileNav({ open, setOpen, zones }: MobileNavProps) {
  if (!open) return null;

  // Only ever rendered client-side (open starts false), so navigator is available.
  const showAppLink = !isIOSUserAgent(navigator.userAgent);

  return (
    <>
      <div
        className="fixed inset-0 z-layer-mobile"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />
      </div>

      <aside className="fixed left-0 top-0 z-layer-mobile w-64 h-full bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 p-4 pt-16">
        <nav className="flex flex-col h-full">
          <div className="flex-1">
          <ul className="space-y-2">
            <li>
              <Link
                href="/"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <HomeIcon className="w-5 h-5" />
                <span>მთავარი</span>
              </Link>
            </li>
            <li>
              <Link
                href="/to-guess"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <MapPinIcon className="w-5 h-5" />
                <span>გამოსაცნობები</span>
              </Link>
            </li>

            <li>
              <Link
                href="/map"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <MapIcon className="w-5 h-5" />
                <span>რუკა</span>
              </Link>
            </li>

            <li>
              <Link
                href="/new-users"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <NewUsersIcon className="w-5 h-5" />
                <span>მომხმარებლები</span>
              </Link>
            </li>

            <li>
              <Link
                href="/explore-zones"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <CompassIcon className="w-5 h-5" />
                <span>საბზონები</span>
              </Link>
            </li>

            <li>
              <Link
                href="/heatmap"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => setOpen(false)}
              >
                <HeatmapIcon className="w-5 h-5" />
                <span>პოსტების რუკა</span>
              </Link>
            </li>
          </ul>
          {zones && zones.length > 0 && (
            <>
              <div className="mt-6 mb-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-3 uppercase tracking-wider">ჩემი საბზონები</div>
              <ul className="space-y-1">
                {zones.map((zone) => (
                  <li key={zone.id}>
                    <Link
                      href={`/zone/${zone.slug}`}
                      className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      onClick={() => setOpen(false)}
                    >
                      <ProfileAvatar
                        name={zone.slug}
                        photoUrl={zone.profile_photo_url}
                        className="w-5 h-5 rounded-md flex-shrink-0"
                        initialsClassName="text-[9px] font-bold"
                        width={20}
                        height={20}
                      />
                      {zone.slug}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          </div>
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 mt-4">
            {showAppLink && (
              <a
                href={playStoreUrl("mobile_nav")}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                onClick={() => setOpen(false)}
              >
                <SmartphoneIcon className="w-5 h-5" />
                <span>Android აპლიკაცია</span>
              </a>
            )}
            <Link
              href="/about"
              className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
              onClick={() => setOpen(false)}
            >
              <InfoIcon className="w-5 h-5" />
              <span>ჩვენ შესახებ</span>
            </Link>
          </div>
        </nav>
      </aside>
    </>
  );
}
