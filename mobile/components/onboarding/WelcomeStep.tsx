import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import MapboxGL from '@rnmapbox/maps';
import { Feather } from '@expo/vector-icons';
import { MapPin, MAP_PIN_ANCHOR } from '@/components/map/MapPin';
import { Button } from '@/components/ui/Button';
import { PinchZoomImage } from '@/components/ui/ZoomableImage';
import { useTheme } from '@/constants/colors';
import { formatGuessDistance } from '@/lib/guessIndex';
import { useLayout } from '@/lib/layout';
import { fitCamera, mapMaxBounds, mapMaxZoom, mapPinColors } from '@/lib/map';
import { onboardingApi, type DemoPost } from '@/lib/onboarding';

MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN ?? '');

/** No photo to offer (an empty site, or a server without one): just greet. */
function Greeting({ padding }: { padding: number }) {
  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: padding, paddingTop: 32, paddingBottom: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <Text className="text-2xl font-bold text-brand mb-6">G&apos;Spot</Text>
      <Text className="text-3xl font-extrabold text-zinc-900 dark:text-zinc-50">
        კეთილი იყოს შენი მობრძანება
      </Text>
      <Text className="mt-3 text-base leading-6 text-zinc-600 dark:text-zinc-300">
        შემოუერთდი ქართულ ლოკაციის გამომცნობ თამაშს
      </Text>
    </ScrollView>
  );
}

/**
 * One real photo and a map: place a pin, learn how far off it was. Nothing is saved, and
 * the flow's own button moves on whether or not a try was made.
 */
function TryGuess({ post, padding }: { post: DemoPost; padding: number }) {
  const theme = useTheme();
  const { isTwoPane } = useLayout();
  const [pick, setPick] = useState<[number, number] | null>(null); // [lng, lat]
  const [sending, setSending] = useState(false);
  const [distance, setDistance] = useState<number | null>(null);
  const [problem, setProblem] = useState<'outside' | 'failed' | null>(null);
  const locked = sending || distance !== null;

  // Opens on the whole country. As on the other maps, the fit is worked out from the view's
  // measured size, so the map is mounted only once that is known.
  const [mapSize, setMapSize] = useState<{ width: number; height: number } | null>(null);
  const camera = useMemo(
    () => mapSize && fitCamera([mapMaxBounds.sw, mapMaxBounds.ne], mapSize, 8, mapMaxZoom),
    [mapSize]
  );

  const place = (e: GeoJSON.Feature<GeoJSON.Point>) => {
    if (locked) return;
    setPick(e.geometry.coordinates as [number, number]);
    setProblem(null);
  };

  const submit = async () => {
    if (!pick || locked) return;
    setSending(true);
    setProblem(null);
    try {
      const result = await onboardingApi.demoGuess(post.id, { longitude: pick[0], latitude: pick[1] });
      if ('distance' in result) setDistance(result.distance);
      else setProblem('outside');
    } catch {
      setProblem('failed');
    }
    setSending(false);
  };

  return (
    <View
      className="flex-1"
      // Sideways there is no height to spare and width to use, so the form's centring gutter goes.
      style={{ paddingHorizontal: isTwoPane ? 16 : padding, paddingTop: isTwoPane ? 8 : 24 }}
    >
      <Text
        className={`${isTwoPane ? 'text-xl mb-2' : 'text-2xl mb-4'} font-extrabold text-zinc-900 dark:text-zinc-50`}
      >
        სადაა გადაღებული?
      </Text>

      <View style={{ flex: 1, flexDirection: isTwoPane ? 'row' : 'column', gap: 8 }}>
        <View className="flex-1 rounded-xl overflow-hidden bg-zinc-200 dark:bg-zinc-900">
          <PinchZoomImage uri={post.image} style={{ flex: 1 }} />
        </View>

        <View
          className="flex-1 rounded-xl overflow-hidden bg-zinc-200 dark:bg-zinc-900"
          onLayout={(e) =>
            setMapSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })
          }
        >
          {camera ? (
            <MapboxGL.MapView
              style={{ flex: 1 }}
              styleURL="mapbox://styles/mapbox/standard-satellite"
              onPress={place}
              // A TextureView follows the step's slide-in and the rounded corners; a surface does not.
              surfaceView={false}
              pitchEnabled={false}
              rotateEnabled={false}
              attributionEnabled={false}
              logoEnabled={false}
            >
              <MapboxGL.Camera defaultSettings={camera} maxZoomLevel={mapMaxZoom} />

              {pick ? (
                <MapboxGL.PointAnnotation
                  id="demo-guess-marker"
                  coordinate={pick}
                  anchor={MAP_PIN_ANCHOR}
                  draggable={!locked}
                  onDragEnd={place}
                >
                  <MapPin color={mapPinColors.pick} />
                </MapboxGL.PointAnnotation>
              ) : null}
            </MapboxGL.MapView>
          ) : null}
        </View>
      </View>

      <View className="flex-row items-center gap-3 pt-2" style={{ minHeight: 58 }}>
        <Text className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 shrink" numberOfLines={1}>
          &apos;{post.author}
        </Text>
        <View className="flex-row items-center gap-1">
          <Feather name="map-pin" size={14} color={theme.textMuted} />
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">{post.guessCount}</Text>
        </View>

        <View className="flex-1 flex-row items-center justify-end gap-3">
          {distance !== null ? (
            <Text className="text-base font-bold text-zinc-900 dark:text-zinc-50 text-right shrink">
              {distance === 0 ? '100 მ-ზე ახლოს ხარ!' : `მანძილი: ~${formatGuessDistance(distance)}`}
            </Text>
          ) : (
            <>
              {problem ? (
                <Text className="text-sm text-red-500 text-right shrink">
                  {problem === 'outside' ? 'ლოკაცია უნდა იყოს საქართველოში' : 'შეცდომა. სცადე ხელახლა.'}
                </Text>
              ) : !pick ? (
                <Text className="text-sm text-zinc-500 dark:text-zinc-400 text-right shrink">
                  მონიშნე ადგილი რუკაზე
                </Text>
              ) : null}
              {pick && problem !== 'outside' ? (
                <View style={{ minWidth: 96 }}>
                  <Button title="ცდა" onPress={submit} loading={sending} />
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </View>
  );
}

/**
 * The first thing a new account does is the game itself.
 *
 * Mirrors web components/onboarding/welcome-step.
 */
export function WelcomeStep({ post, padding }: { post: DemoPost | undefined; padding: number }) {
  return post ? <TryGuess post={post} padding={padding} /> : <Greeting padding={padding} />;
}
