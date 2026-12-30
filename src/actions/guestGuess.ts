'use server';

import { getGuestDemoAnswer } from '@/lib/guestDemo';
import { isInGeorgia } from '@/lib/geo';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';

// Coarse on purpose: an exact figure would give the spot away in three tries.
// This slows that down, it does not prevent it.
function roundDistance(meters: number): number {
  if (meters < 100) return 0;
  if (meters < 1000) return Math.round(meters / 100) * 100;
  if (meters < 10000) return Math.round(meters / 500) * 500;
  return Math.round(meters / 1000) * 1000;
}

/**
 * A logged-out visitor's try at one of the home page photos. Nothing is saved, and only the
 * rounded distance goes back — never the photo's location. A distance of 0 means under 100 m.
 */
export async function guessAsGuest(
  postId: number,
  guess: { latitude: number; longitude: number }
): Promise<{ distance: number } | { outside: true } | null> {
  if (!isInGeorgia(guess?.latitude, guess?.longitude)) return { outside: true };
  if (!Number.isInteger(postId)) return null;

  const answer = await getGuestDemoAnswer(postId);
  if (!answer) return null;

  return { distance: roundDistance(haversineMeters(answer, guess)) };
}
