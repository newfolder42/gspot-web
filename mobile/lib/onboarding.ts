import { apiClient } from '@/lib/api';

/** Mirrors web src/types/onboarding.ts. */
export type OnboardingZone = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  profilePhotoUrl: string | null;
  bannerUrl: string | null;
};

/** A photo the welcome step offers a try at. Mirrors web `GuestDemoPost`. */
export type DemoPost = {
  id: number;
  author: string;
  image: string;
  guessCount: number;
};

/** How far off the try was (metres, rounded; 0 means under 100), or a pin outside Georgia. */
export type DemoGuessResult = { distance: number } | { outside: true };

export type OnboardingState = {
  completed: boolean;
  /** Public, open zones the user has not joined. Empty once `completed`. */
  zones: OnboardingZone[];
  /** Random order; absent from a server that predates the welcome step's photo. */
  demoPosts?: DemoPost[];
};

export const onboardingApi = {
  get: (): Promise<OnboardingState> =>
    apiClient.get<OnboardingState>('/onboarding').then((r) => r.data),

  demoGuess: (postId: number, coords: { latitude: number; longitude: number }): Promise<DemoGuessResult> =>
    apiClient.post<DemoGuessResult>('/onboarding/demo-guess', { postId, ...coords }).then((r) => r.data),

  complete: (): Promise<{ completed: boolean }> =>
    apiClient.post<{ completed: boolean }>('/onboarding/complete').then((r) => r.data),
};
