import GuestGuess from "@/components/guest-guess";
import type { GuestDemoPost } from "@/types/post";

/** The first thing a new account does is the game itself: one real photo to place. */
export default function WelcomeStep({ posts }: { posts: GuestDemoPost[] }) {
  // No photo to offer (an empty site, or the query failed): just greet.
  if (posts.length === 0) {
    return (
      <div>
        <h1 className="text-3xl font-extrabold text-zinc-900 dark:text-zinc-50">
          კეთილი იყოს შენი მობრძანება
        </h1>
        <p className="mt-3 leading-relaxed text-zinc-600 dark:text-zinc-300">
          შემოუერთდი ქართულ ლოკაციის გამომცნობ თამაშს
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-4 text-2xl font-extrabold text-zinc-900 dark:text-zinc-50">
        სადაა გადაღებული?
      </h1>
      <GuestGuess posts={posts} compact />
    </div>
  );
}
