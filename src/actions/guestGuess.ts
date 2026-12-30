'use server';

import { scoreGuestGuess } from '@/lib/guestDemo';
import type { GuestGuessResult } from '@/types/post';

/** One try at a demo photo from the browser; see scoreGuestGuess. */
export async function guessAsGuest(
  postId: number,
  guess: { latitude: number; longitude: number }
): Promise<GuestGuessResult | null> {
  return scoreGuestGuess(postId, guess);
}
