import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import MapboxGL from '@rnmapbox/maps';
import * as Location from 'expo-location';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TradeWindow } from '@/components/map/TradeWindow';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { Colors, useTheme } from '@/constants/colors';
import { characterMapApi } from '@/lib/characterMap';
import { haversineMeters } from '@/lib/guessScore';
import { useLayout } from '@/lib/layout';
import { mapDefaultCenter, mapMaxBounds, mapMaxZoom, mapOverviewZoom } from '@/lib/map';
import {
  formatMapDistance,
  formatMapHours,
  MAP_CHARACTERS_REFRESH_MS,
  MAP_IN_RANGE_LABEL,
  type MapCharacterType,
} from '@/types/character-map';

/** Mirrors web src/components/map/character-map.tsx. */

MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN ?? '');

/** Zoom used when centring on the user: close enough to see what is within walking distance. */
const NEARBY_ZOOM = 16;
const MARKER_SIZE = 48;
const MARKER_BORDER = 2;

type Coords = { latitude: number; longitude: number };

function insideMapBounds({ latitude, longitude }: Coords): boolean {
  const { sw, ne } = mapMaxBounds;
  return longitude >= sw[0] && longitude <= ne[0] && latitude >= sw[1] && latitude <= ne[1];
}

function Notice({ text }: { text: string }) {
  return (
    <View className="rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2">
      <Text className="text-xs text-zinc-700 dark:text-zinc-200">{text}</Text>
    </View>
  );
}

function CharacterCard({
  character,
  distance,
  onTrade,
  onClose,
}: {
  character: MapCharacterType;
  distance: number | null;
  onTrade: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const theme = useTheme();
  const inRange = distance !== null && distance <= character.rangeMeters;

  return (
    <View className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
      <View className="flex-row items-start gap-3">
        <ProfileAvatar name={character.characterName} photoUrl={character.avatarUrl} size={48} shape="full" />
        <View className="flex-1">
          <Text className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{character.characterName}</Text>
          <Pressable
            hitSlop={6}
            onPress={() => router.push({ pathname: '/(app)/zone/[slug]', params: { slug: character.zoneSlug } })}
          >
            <Text className="text-sm text-brand">{character.zoneName}</Text>
          </Pressable>
        </View>
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="დახურვა" className="p-1">
          <Feather name="x" size={20} color={theme.icon} />
        </Pressable>
      </View>

      <Text className="text-sm text-zinc-900 dark:text-zinc-100 mt-3">
        <Text className="text-zinc-500 dark:text-zinc-400">დღეს: </Text>
        {formatMapHours(character.hours)}
      </Text>
      {distance !== null && (
        <Text className="text-sm text-zinc-900 dark:text-zinc-100 mt-1">
          <Text className="text-zinc-500 dark:text-zinc-400">მანძილი: </Text>
          {formatMapDistance(distance)}
          {inRange && <Text className="font-semibold text-brand">{`  ${MAP_IN_RANGE_LABEL}`}</Text>}
        </Text>
      )}

      {!!character.description && (
        <ScrollView style={{ maxHeight: 96 }} className="mt-3">
          <Text className="text-sm text-zinc-600 dark:text-zinc-300 leading-5">{character.description}</Text>
        </ScrollView>
      )}

      <View className="mt-3 flex-row items-center justify-between gap-3">
        <Pressable
          hitSlop={6}
          onPress={() =>
            router.push({
              pathname: '/(app)/zone/[slug]/characters/[characterSlug]',
              params: { slug: character.zoneSlug, characterSlug: character.characterSlug },
            })
          }
        >
          <Text className="text-sm font-semibold text-brand">პერსონაჟის გვერდი</Text>
        </Pressable>
        <Pressable onPress={onTrade} className="rounded-md bg-teal-600 px-4 py-2">
          <Text className="text-sm font-semibold text-white">გაცვლა</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function CharacterMap() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { isLandscape } = useLayout();
  const cameraRef = useRef<MapboxGL.Camera>(null);
  const centredOnUserRef = useRef(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [permission, setPermission] = useState<'asking' | 'granted' | 'denied'>('asking');
  const [position, setPosition] = useState<Coords | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [tradingId, setTradingId] = useState<number | null>(null);

  // Schedules open and close with the clock, so the list is asked for again on a timer. A
  // failed refetch keeps what is already on the map.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['map-characters'],
    queryFn: () => characterMapApi.getCharacters(),
    refetchInterval: MAP_CHARACTERS_REFRESH_MS,
    refetchOnMount: 'always',
  });
  const characters = data ?? [];

  useEffect(() => {
    let cancelled = false;
    Location.requestForegroundPermissionsAsync()
      .then(({ granted }) => {
        if (!cancelled) setPermission(granted ? 'granted' : 'denied');
      })
      .catch(() => {
        if (!cancelled) setPermission('denied');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const centreOn = (coords: Coords) => {
    cameraRef.current?.setCamera({
      centerCoordinate: [coords.longitude, coords.latitude],
      zoomLevel: NEARBY_ZOOM,
      animationDuration: 800,
    });
  };

  // Once, on the first fix: after that the map stays wherever the user left it.
  useEffect(() => {
    if (!mapLoaded || !position || centredOnUserRef.current || !insideMapBounds(position)) return;
    centredOnUserRef.current = true;
    centreOn(position);
  }, [mapLoaded, position]);

  // Looked up rather than stored, so the card closes by itself when the character leaves.
  const selected = characters.find((c) => c.locationId === selectedId) ?? null;
  const distance = selected && position ? haversineMeters(position, selected) : null;

  return (
    <View className="flex-1">
      <MapboxGL.MapView
        style={{ flex: 1 }}
        styleURL="mapbox://styles/mapbox/standard-satellite"
        onDidFinishLoadingMap={() => setMapLoaded(true)}
        pitchEnabled={false}
        rotateEnabled={false}
        attributionEnabled={false}
        logoEnabled={false}
      >
        {/* Uncontrolled camera: only `defaultSettings` sets the initial view. */}
        <MapboxGL.Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: mapDefaultCenter, zoomLevel: mapOverviewZoom }}
          maxBounds={mapMaxBounds}
          maxZoomLevel={mapMaxZoom}
        />

        {permission === 'granted' && (
          <MapboxGL.UserLocation
            visible
            onUpdate={(location) =>
              setPosition({ latitude: location.coords.latitude, longitude: location.coords.longitude })
            }
          />
        )}

        {characters.map((character) => (
          // Both overlap flags matter: a character within reach sits right under the user's
          // own dot, and would otherwise be hidden exactly then.
          <MapboxGL.MarkerView
            key={character.locationId}
            coordinate={[character.longitude, character.latitude]}
            allowOverlap
            allowOverlapWithPuck
          >
            <Pressable
              onPress={() => setSelectedId(character.locationId)}
              accessibilityLabel={`${character.characterName}, ${character.zoneName}`}
              className="items-center justify-center overflow-hidden bg-zinc-900"
              style={{
                width: MARKER_SIZE,
                height: MARKER_SIZE,
                borderRadius: MARKER_SIZE / 2,
                borderWidth: MARKER_BORDER,
                borderColor: '#2dd4bf',
              }}
            >
              <ProfileAvatar
                name={character.characterName}
                photoUrl={character.avatarUrl}
                size={MARKER_SIZE - MARKER_BORDER * 2}
                shape="full"
                initialsClassName="text-sm font-bold text-white"
              />
            </Pressable>
          </MapboxGL.MarkerView>
        ))}
      </MapboxGL.MapView>

      <View className="absolute top-3 left-3 right-3 items-start gap-2" pointerEvents="box-none">
        {isLoading && (
          <View className="rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2">
            <ActivityIndicator color={Colors.brand} />
          </View>
        )}
        {isError && !data && (
          <Pressable onPress={() => refetch()} className="rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2">
            <Text className="text-xs text-zinc-700 dark:text-zinc-200">ჩატვირთვა ვერ მოხერხდა</Text>
            <Text className="text-xs font-semibold text-brand mt-1">ხელახლა ცდა</Text>
          </Pressable>
        )}
        {data && data.length === 0 && <Notice text="ამჟამად რუკაზე პერსონაჟი არ ჩანს" />}
        {permission === 'denied' && (
          <Notice text="ლოკაციაზე წვდომა გამორთულია, ამიტომ შენი პოზიცია და მანძილი არ ჩანს" />
        )}
        {position && (
          <Pressable
            onPress={() => centreOn(position)}
            className="flex-row items-center gap-1.5 rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2"
          >
            <Feather name="navigation" size={14} color={theme.icon} />
            <Text className="text-xs font-medium text-zinc-900 dark:text-zinc-100">ჩემი ლოკაცია</Text>
          </Pressable>
        )}
      </View>

      {selected && (
        // Sideways the card keeps to one side, so the map stays visible beside it.
        <View
          className="absolute left-3"
          style={{ bottom: insets.bottom + 12, ...(isLandscape ? { width: 360 } : { right: 12 }) }}
        >
          <CharacterCard
            character={selected}
            distance={distance}
            onTrade={() => setTradingId(selected.locationId)}
            onClose={() => setSelectedId(null)}
          />
        </View>
      )}

      {selected && tradingId === selected.locationId && (
        <TradeWindow character={selected} position={position} onClose={() => setTradingId(null)} />
      )}
    </View>
  );
}
