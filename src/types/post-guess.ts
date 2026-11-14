import type { FoundItemType } from './item';

export type PostGuessType = {
    id: number;
    postId: number;
    userId: number;
    author: string;
    type: string;
    createdAt: string;
    score: number | null;
    distance: number | null;
};

/**
 * An on-site ("ადგილზე") guess as the guesser gets it back: the guess plus whatever its
 * photo's location handed out. Always present, empty when nothing was found — and empty on a
 * repeat call that returns the guess made earlier, which never rolls again.
 */
export type PhotoGuessType = PostGuessType & { foundItems: FoundItemType[] };

export type PostGuessMapPointType = {
    author: string;
    score: number | null;
    distance: number | null;
    coordinates: { latitude: number; longitude: number };
};

export type PostGuessMapDataType = {
    guessPoints: PostGuessMapPointType[];
    photoCoordinates: { latitude: number; longitude: number } | null;
};