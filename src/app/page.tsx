import Feed from "@/components/feed";
import FeedEvents from "@/components/feed-events";
import PublicFeed from "@/components/public-feed";
import GuestGuess from "@/components/guest-guess";
import SignUpButton from "@/components/common/signup-button";
import LandingRedirectCapture from "@/components/common/landing-redirect-capture";
import { getCurrentUser } from "@/lib/session";
import { isOnboardingCompleted } from "@/lib/onboarding";
import { buildLandingPath, getLandingAttribution, type LandingAttributionSearchParams } from '@/lib/landing-attribution';
import { isIOSUserAgent } from "@/lib/device";
import { getGuestDemoPosts } from "@/lib/guestDemo";
import { playStoreUrl } from "@/lib/play-store";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "next/link";

type Props = {
  searchParams: Promise<LandingAttributionSearchParams>;
};

export default async function Page({ searchParams }: Props) {
  const [user, resolvedSearchParams, requestHeaders] = await Promise.all([getCurrentUser(), searchParams, headers()]);

  // A new account lands here after signing in; it has the welcome flow to get through first.
  if (user && !(await isOnboardingCompleted(user.userId))) redirect("/welcome");

  const showAppPromo = !user && !isIOSUserAgent(requestHeaders.get("user-agent"));

  const landing = user ? null : getLandingAttribution(resolvedSearchParams);
  const landingPath = landing ? buildLandingPath(resolvedSearchParams) : null;
  const demoPosts = user ? [] : await getGuestDemoPosts();

  return (
    <main className="min-h-screen">
      <div className="max-w-5xl mx-auto py-4 px-2">
        {!user && landing && landingPath && (
          <LandingRedirectCapture source={landing.source} landingPath={landingPath} utmCampaign={landing.utmCampaign} />
        )}
        {!user && (
          <div className="px-2 pt-2 pb-8 text-zinc-900 dark:text-zinc-100">
            <h1 className="mb-3 text-2xl font-extrabold sm:text-3xl">სადაა გადაღებული?</h1>
            {/* The header drops its sign-in button on phones; this is the one they have. */}
            <Link href="/auth/signin" className="mb-3 inline-block text-sm font-medium text-teal-500 hover:text-teal-600 sm:hidden">
              ავტორიზაცია
            </Link>
            {demoPosts.length > 0 ? <GuestGuess posts={demoPosts} /> : <SignUpButton />}
            {showAppPromo && (
              // Official badge: keep ≥28px tall, unmodified, with ¼-height clear space around it.
              <a
                href={playStoreUrl("home_hero")}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 inline-block"
              >
                <Image
                  src="/google-play-badge-ka.svg"
                  alt="მიიღეთ Google Play-ზე"
                  width={162}
                  height={48}
                />
              </a>
            )}
            <p className="mt-10 text-sm font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
              გაეცანი პოპულარულ პოსტებს
            </p>
          </div>
        )}
        {/* <GameEmbed iframeClassName="h-[92dvh]"/> */}
        {user && <FeedEvents />}
        {user ? <Feed type="global" userId={user.userId} /> : <PublicFeed />}
      </div>
    </main>
  );
}
