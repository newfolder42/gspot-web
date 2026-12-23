'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadMapCharactersAction } from '@/actions/characterMap';
import ProfileAvatar from '@/components/common/profileAvatar';
import { XIcon } from '@/components/icons';
import TradeWindow from '@/components/map/trade-window';
import { getInitials } from '@/lib/getInitials';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';
import { mapDefaultCenter, mapMaxBounds, mapMaxZoom, mapOverviewZoom } from '@/lib/map';
import {
  filterMapCharacters,
  formatMapDistance,
  formatMapStatusDetail,
  formatMapWeek,
  MAP_ACTIVE_FILTER_LABEL,
  MAP_AWAY_LABEL,
  MAP_CHARACTERS_REFRESH_MS,
  MAP_HERE_LABEL,
  MAP_HOURS_LABEL,
  MAP_IN_RANGE_LABEL,
  MAP_NO_MATCH_TEXT,
  mapFilterOptions,
  type MapCharacterType,
} from '@/types/character-map';

declare global {
  interface Window {
    mapboxgl: any;
  }
}

/** Zoom used when centring on the user: close enough to see what is within walking distance. */
const NEARBY_ZOOM = 16;

type Coords = { latitude: number; longitude: number };

function loadMapboxAssets(onReady: () => void) {
  if (!document.querySelector('link[href*="mapbox-gl.css"]')) {
    const link = document.createElement('link');
    link.href = 'https://api.mapbox.com/mapbox-gl-js/v3.20.0/mapbox-gl.css';
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }

  if (typeof window.mapboxgl !== 'undefined') {
    onReady();
    return;
  }

  const existingScript = document.querySelector('script[src*="mapbox-gl.js"]');
  if (existingScript) {
    existingScript.addEventListener('load', onReady, { once: true });
    return;
  }

  const script = document.createElement('script');
  script.src = 'https://api.mapbox.com/mapbox-gl-js/v3.20.0/mapbox-gl.js';
  script.onload = onReady;
  document.head.appendChild(script);
}

/** The round avatar that stands on the map. Plain DOM, since mapbox owns the marker. */
function characterMarkerElement(character: MapCharacterType, onSelect: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `w-11 h-11 rounded-full border-2 bg-zinc-900 shadow-lg overflow-hidden cursor-pointer flex items-center justify-center text-xs font-bold text-white ${
    character.active ? 'border-teal-400 z-10' : 'border-zinc-400 grayscale brightness-75'
  }`;
  element.setAttribute(
    'aria-label',
    `${character.characterName}, ${character.zoneName}, ${character.active ? MAP_HERE_LABEL : MAP_AWAY_LABEL}`,
  );

  if (character.avatarUrl) {
    const image = document.createElement('img');
    image.src = character.avatarUrl;
    image.alt = '';
    image.className = 'w-full h-full object-cover';
    element.appendChild(image);
  } else {
    element.textContent = getInitials(character.characterName);
  }

  element.addEventListener('click', (event) => {
    // or the map's own click would close the card this one opens
    event.stopPropagation();
    onSelect();
  });
  return element;
}

function insideMapBounds({ latitude, longitude }: Coords): boolean {
  const [[west, south], [east, north]] = mapMaxBounds;
  return longitude >= west && longitude <= east && latitude >= south && latitude <= north;
}

function FilterChip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`shrink-0 cursor-pointer flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
        selected
          ? 'border-teal-600 bg-teal-600 text-white'
          : 'border-zinc-200 dark:border-zinc-700 bg-white/90 dark:bg-zinc-900/90 text-zinc-900 dark:text-zinc-100'
      }`}
    >
      {children}
    </button>
  );
}

export default function CharacterMap({
  initial,
  phone,
}: {
  initial: MapCharacterType[];
  /** the browser is a phone's, which is what may trade */
  phone: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const userMarkerRef = useRef<any>(null);
  const centredOnUserRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [characters, setCharacters] = useState(initial);
  const [activeOnly, setActiveOnly] = useState(false);
  const [characterIds, setCharacterIds] = useState<number[]>([]);
  const visible = useMemo(
    () => filterMapCharacters(characters, { activeOnly, characterIds }),
    [characters, activeOnly, characterIds],
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [tradingId, setTradingId] = useState<number | null>(null);
  const closeTrade = useCallback(() => setTradingId(null), []);
  const [position, setPosition] = useState<Coords | null>(null);
  const [locationBlocked, setLocationBlocked] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadMapboxAssets(() => {
      if (cancelled || !containerRef.current || mapRef.current || !window.mapboxgl) return;

      window.mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;

      const map = new window.mapboxgl.Map({
        container: containerRef.current,
        style: 'mapbox://styles/mapbox/standard-satellite',
        center: mapDefaultCenter,
        zoom: mapOverviewZoom,
        renderWorldCopies: false,
        maxBounds: mapMaxBounds,
        maxZoom: mapMaxZoom,
      });
      mapRef.current = map;

      map.addControl(new window.mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('click', () => setSelectedId(null));
      map.on('load', () => {
        if (!cancelled) setReady(true);
      });
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      userMarkerRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    if (!ready || !mapRef.current) return;

    const markers = visible.map((character) =>
      new window.mapboxgl.Marker({
        element: characterMarkerElement(character, () => setSelectedId(character.locationId)),
      })
        .setLngLat([character.longitude, character.latitude])
        .addTo(mapRef.current),
    );
    return () => markers.forEach((marker) => marker.remove());
  }, [ready, visible]);

  // Schedules open and close with the clock, so the list is asked for again while the page is
  // in view. A failed answer keeps what is already on the map.
  useEffect(() => {
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await loadMapCharactersAction();
        if (next) setCharacters(next);
      } catch {
        // offline or a redeploy mid-request: the next tick tries again
      }
    };
    const timer = setInterval(refresh, MAP_CHARACTERS_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({ latitude: coords.latitude, longitude: coords.longitude });
        setLocationBlocked(false);
      },
      (error) => {
        // a timeout or a lost signal is passing; only a refusal is worth telling the user
        if (error.code === error.PERMISSION_DENIED) setLocationBlocked(true);
      },
      { enableHighAccuracy: true, maximumAge: 10_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const centreOn = useCallback((coords: Coords) => {
    mapRef.current?.flyTo({ center: [coords.longitude, coords.latitude], zoom: NEARBY_ZOOM });
  }, []);

  useEffect(() => {
    if (!ready || !mapRef.current || !position) return;

    if (!userMarkerRef.current) {
      const dot = document.createElement('div');
      dot.className = 'w-4 h-4 rounded-full bg-sky-500 border-2 border-white shadow-[0_0_0_6px_rgba(14,165,233,0.3)]';
      userMarkerRef.current = new window.mapboxgl.Marker({ element: dot })
        .setLngLat([position.longitude, position.latitude])
        .addTo(mapRef.current);
    } else {
      userMarkerRef.current.setLngLat([position.longitude, position.latitude]);
    }

    // once, on the first fix: after that the map stays wherever the user left it
    if (!centredOnUserRef.current && insideMapBounds(position)) {
      centredOnUserRef.current = true;
      centreOn(position);
    }
  }, [ready, position, centreOn]);

  /** Picks or unpicks a character, and brings the picked ones' places into view. */
  const toggleCharacter = (characterId: number) => {
    const next = characterIds.includes(characterId)
      ? characterIds.filter((id) => id !== characterId)
      : [...characterIds, characterId];
    setCharacterIds(next);

    const shown = filterMapCharacters(characters, { activeOnly, characterIds: next });
    if (next.length === 0 || shown.length === 0 || !mapRef.current) return;
    const bounds = new window.mapboxgl.LngLatBounds();
    shown.forEach((c) => bounds.extend([c.longitude, c.latitude]));
    mapRef.current.fitBounds(bounds, { padding: 80, maxZoom: NEARBY_ZOOM });
  };

  // looked up rather than stored, so the card closes by itself when the place is filtered out
  const selected = visible.find((c) => c.locationId === selectedId) ?? null;
  const distance = selected && position ? haversineMeters(position, selected) : null;

  return (
    <div className="relative">
      <div ref={containerRef} className="isolate h-[75vh] min-h-[420px] w-full rounded-md overflow-hidden" />

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center rounded-md bg-zinc-100/70 dark:bg-zinc-900/70 text-sm text-zinc-500 dark:text-zinc-400">
          იტვირთება...
        </div>
      )}

      {ready && (
        <div className="absolute top-3 left-3 right-14 flex flex-col items-start gap-2 pointer-events-none">
          {characters.length > 0 && (
            <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto pb-1">
              <FilterChip selected={activeOnly} onClick={() => setActiveOnly(!activeOnly)}>
                {MAP_ACTIVE_FILTER_LABEL}
              </FilterChip>
              {mapFilterOptions(characters).map((c) => (
                <FilterChip
                  key={c.characterId}
                  selected={characterIds.includes(c.characterId)}
                  onClick={() => toggleCharacter(c.characterId)}
                >
                  <ProfileAvatar
                    name={c.characterName}
                    photoUrl={c.avatarUrl}
                    className="shrink-0 w-5 h-5 rounded-full"
                    initialsClassName="text-[8px] font-bold"
                  />
                  {c.characterName}
                </FilterChip>
              ))}
            </div>
          )}
          {visible.length === 0 && (
            <p className="rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-200">
              {characters.length === 0 ? 'ამჟამად რუკაზე პერსონაჟი არ ჩანს' : MAP_NO_MATCH_TEXT}
            </p>
          )}
          {locationBlocked && (
            <p className="rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-200">
              ლოკაციაზე წვდომა გამორთულია, ამიტომ შენი პოზიცია და მანძილი არ ჩანს
            </p>
          )}
          {position && (
            <button
              type="button"
              onClick={() => centreOn(position)}
              className="pointer-events-auto cursor-pointer rounded-md bg-white/90 dark:bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100"
            >
              ჩემი ლოკაცია
            </button>
          )}
        </div>
      )}

      {selected && (
        <section className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-96 max-h-[60%] overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-lg">
          <div className="flex items-start gap-3">
            <ProfileAvatar
              name={selected.characterName}
              photoUrl={selected.avatarUrl}
              className="shrink-0 w-12 h-12 rounded-full"
              initialsClassName="text-sm font-bold"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50 break-words">
                {selected.characterName}
              </h2>
              <Link
                href={`/zone/${selected.zoneSlug}`}
                className="text-sm text-teal-600 dark:text-teal-400 hover:underline break-words"
              >
                {selected.zoneName}
              </Link>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="დახურვა"
              className="cursor-pointer p-1 rounded text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <XIcon className="w-5 h-5" />
            </button>
          </div>

          <p className="mt-3 text-sm text-zinc-900 dark:text-zinc-100">
            <span
              className={`font-semibold ${selected.active ? 'text-teal-600 dark:text-teal-400' : 'text-red-600 dark:text-red-400'}`}
            >
              {selected.active ? MAP_HERE_LABEL : MAP_AWAY_LABEL}
            </span>
            {' · '}
            {formatMapStatusDetail(selected)}
          </p>

          {selected.week && (
            <details key={selected.locationId} className="mt-1 text-sm">
              <summary className="cursor-pointer text-zinc-500 dark:text-zinc-400">{MAP_HOURS_LABEL}</summary>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                {formatMapWeek(selected.week).map(({ day, hours }) => (
                  <Fragment key={day}>
                    <dt className="text-zinc-500 dark:text-zinc-400">{day}</dt>
                    <dd className="text-zinc-900 dark:text-zinc-100">{hours}</dd>
                  </Fragment>
                ))}
              </dl>
            </details>
          )}

          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {distance !== null && (
              <>
                <dt className="text-zinc-500 dark:text-zinc-400">მანძილი</dt>
                <dd className="text-zinc-900 dark:text-zinc-100">
                  {formatMapDistance(distance)}
                  {distance <= selected.rangeMeters && (
                    <span className="ml-2 font-medium text-teal-600 dark:text-teal-400">{MAP_IN_RANGE_LABEL}</span>
                  )}
                </dd>
              </>
            )}
          </dl>

          {selected.description && (
            <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300 whitespace-pre-wrap break-words">
              {selected.description}
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-3">
            <Link
              href={`/zone/${selected.zoneSlug}/characters/${selected.characterSlug}`}
              className="text-sm font-medium text-teal-600 dark:text-teal-400 hover:underline"
            >
              პერსონაჟის გვერდი
            </Link>
            <button
              type="button"
              onClick={() => setTradingId(selected.locationId)}
              className="cursor-pointer rounded-md bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              გაცვლა
            </button>
          </div>
        </section>
      )}

      {selected && tradingId === selected.locationId && (
        <TradeWindow character={selected} position={position} phone={phone} onClose={closeTrade} />
      )}
    </div>
  );
}
