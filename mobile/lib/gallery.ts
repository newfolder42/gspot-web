import { Platform, ToastAndroid } from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
import { File, Paths } from 'expo-file-system';
import type { PostOption } from '@/components/PostOptionsDialog';
import type { MobilePostType } from '@/types/post';

/**
 * Saving to the gallery without asking for any permission.
 *
 * On Android 13+ (API 33) a MediaStore insert of our own file needs no storage permission, and
 * expo-media-library asks for none there. On Android 12 and below it demands the legacy
 * WRITE_EXTERNAL_STORAGE grant, which the app deliberately does not declare (blocked in app.json),
 * so on those versions saving is skipped and the menu action is hidden.
 */
export const canSaveToGallery = Platform.OS === 'android' && Number(Platform.Version) >= 33;

/** Best-effort copy of a local image into the gallery. Never throws; resolves whether it saved. */
export async function saveLocalPhotoToGallery(uri: string | null | undefined): Promise<boolean> {
  if (!canSaveToGallery || !uri) return false;
  try {
    await MediaLibrary.saveToLibraryAsync(uri);
    return true;
  } catch (e) {
    if (__DEV__) console.warn('[gallery] save failed:', e);
    return false;
  }
}

/** Downloads a remote image into the cache, then copies it into the gallery. */
export async function downloadPhotoToGallery(url: string): Promise<boolean> {
  if (!canSaveToGallery) return false;
  let file: File | null = null;
  try {
    const path = url.split('?')[0];
    const ext = /\.(jpe?g|png|webp)$/i.exec(path)?.[1]?.toLowerCase() ?? 'jpg';
    file = new File(Paths.cache, `gspot-${Date.now()}.${ext}`);
    await File.downloadFileAsync(url, file);
    await MediaLibrary.saveToLibraryAsync(file.uri);
    return true;
  } catch (e) {
    if (__DEV__) console.warn('[gallery] download failed:', e);
    return false;
  } finally {
    try {
      if (file?.exists) file.delete();
    } catch {
      // cache leftovers are harmless
    }
  }
}

/**
 * Which image a viewer may save. The author gets the original (it is their own photo and
 * location). Everyone else gets the re-encoded `feed` variant, never the original upload,
 * because the original keeps the author's EXIF GPS. No variant → nothing to offer.
 */
function savablePostPhotoUrl(post: MobilePostType, isOwner: boolean): string | null {
  if (post.type !== 'gps-photo') return null;
  if (isOwner) return post.image || null;
  return post.imageVariants?.feed ?? null;
}

/** The "save photo" row for a post's ⋯ menu, or `null` when there's nothing to save here. */
export function savePhotoOption(post: MobilePostType, isOwner: boolean): PostOption | null {
  if (!canSaveToGallery) return null;
  const url = savablePostPhotoUrl(post, isOwner);
  if (!url) return null;
  return {
    key: 'save-photo',
    label: 'ფოტოს შენახვა',
    icon: 'download',
    onPress: async () => {
      const ok = await downloadPhotoToGallery(url);
      ToastAndroid.show(ok ? 'ფოტო შენახულია გალერეაში' : 'ფოტოს შენახვა ვერ მოხერხდა', ToastAndroid.SHORT);
    },
  };
}
