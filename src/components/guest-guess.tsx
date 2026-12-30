'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { guessAsGuest } from '@/actions/guestGuess';
import { loadMapboxAssets } from '@/components/heatmap-map';
import SignUpButton from '@/components/common/signup-button';
import UserLink from '@/components/common/user-link';
import ZoomableImage from '@/components/common/zoomable-image';
import { MapPinIcon } from '@/components/icons';
import { formatGuessDistance } from '@/lib/guess-index';
import { mapMaxBounds, mapMaxZoom, mapPinColors } from '@/lib/map';
import type { GuestDemoPost } from '@/types/post';

type Coords = { latitude: number; longitude: number };

/**
 * A real photo and a map: a newcomer places one pin and is told how far off it was.
 *
 * `compact` is the welcome flow's version: stacked to fit its narrow card, one photo, and
 * nothing that leads away from the flow (no next photo, sign-up or profile link).
 */
export default function GuestGuess({ posts, compact = false }: { posts: GuestDemoPost[]; compact?: boolean }) {
  const [index, setIndex] = useState(0);
  // Every map created is billed, and most visitors never guess: on the home page it waits to be
  // asked for. The welcome flow is seen once per account, so there it opens straight away.
  const [mapOpen, setMapOpen] = useState(compact);
  const [pick, setPick] = useState<Coords | null>(null);
  const [sending, setSending] = useState(false);
  const [distance, setDistance] = useState<number | null>(null);
  const [problem, setProblem] = useState<'outside' | 'failed' | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  // Read by the map's handlers, which are bound once and outlive renders.
  const lockedRef = useRef(false);

  useEffect(() => {
    if (!mapOpen) return;
    let cancelled = false;

    loadMapboxAssets(() => {
      if (cancelled || !containerRef.current || mapRef.current || !window.mapboxgl) return;

      window.mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;

      const map = new window.mapboxgl.Map({
        container: containerRef.current,
        style: 'mapbox://styles/mapbox/standard-satellite',
        bounds: mapMaxBounds,
        maxZoom: mapMaxZoom,
        renderWorldCopies: false,
        // The map sits in a scrolling page: a wheel or a one-finger swipe has to keep scrolling it.
        cooperativeGestures: true,
        locale: {
          'ScrollZoomBlocker.CtrlMessage': 'რუკის გასადიდებლად: Ctrl + სქროლი',
          'ScrollZoomBlocker.CmdMessage': 'რუკის გასადიდებლად: ⌘ + სქროლი',
          'TouchPanBlocker.Message': 'რუკის გადასაადგილებლად ორი თითი გამოიყენე',
        },
      });
      map.addControl(new window.mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

      const place = (latitude: number, longitude: number) => {
        setPick({ latitude, longitude });
        setProblem(null);
      };

      map.on('click', (e: any) => {
        if (lockedRef.current) return;
        const { lng, lat } = e.lngLat;

        if (!markerRef.current) {
          const marker = new window.mapboxgl.Marker({ draggable: true, color: mapPinColors.pick })
            .setLngLat([lng, lat])
            .addTo(map);
          marker.on('dragend', () => {
            const dragged = marker.getLngLat();
            place(dragged.lat, dragged.lng);
          });
          markerRef.current = marker;
        } else {
          markerRef.current.setLngLat([lng, lat]);
        }

        place(lat, lng);
      });

      mapRef.current = map;
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [mapOpen]);

  const post = posts[index];

  const submit = async () => {
    if (!pick || sending) return;
    setSending(true);
    setProblem(null);
    lockedRef.current = true;
    markerRef.current?.setDraggable(false);

    const result = await guessAsGuest(post.id, pick).catch(() => null);

    if (result && 'distance' in result) {
      setDistance(result.distance);
    } else {
      lockedRef.current = false;
      markerRef.current?.setDraggable(true);
      setProblem(result ? 'outside' : 'failed');
    }
    setSending(false);
  };

  const next = () => {
    markerRef.current?.remove();
    markerRef.current = null;
    lockedRef.current = false;
    setPick(null);
    setDistance(null);
    setProblem(null);
    setIndex((i) => (i + 1) % posts.length);
    mapRef.current?.fitBounds(mapMaxBounds, { duration: 0 });
  };

  return (
    <div>
      <div className={compact ? 'grid gap-2' : 'grid gap-2 lg:h-[28rem] lg:grid-cols-5'}>
        <div
          className={`relative overflow-hidden rounded-lg bg-zinc-200 ${
            compact ? 'h-52 dark:bg-zinc-950' : 'aspect-[4/3] dark:bg-zinc-900 lg:col-span-3 lg:aspect-auto'
          }`}
        >
          {/* Keyed so the next photo does not open already zoomed in. */}
          <ZoomableImage key={post.id} className="h-full w-full">
            <Image
              src={post.image}
              alt={`'${post.author}-მომხმარებლის სურათი`}
              fill
              sizes={compact ? '(min-width: 512px) 28rem, 100vw' : '(min-width: 1024px) 40rem, 100vw'}
              loading="eager"
              fetchPriority="high"
              className="object-contain"
            />
          </ZoomableImage>
        </div>
        <div className={`overflow-hidden rounded-lg ${compact ? 'h-56' : 'h-72 lg:col-span-2 lg:h-auto'}`}>
          {mapOpen ? (
            <div ref={containerRef} className="h-full w-full bg-zinc-200 dark:bg-zinc-900" />
          ) : (
            <button
              type="button"
              onClick={() => setMapOpen(true)}
              className="relative flex h-full w-full items-center justify-center bg-zinc-200 p-4 transition-colors hover:bg-zinc-300 dark:bg-zinc-900 dark:hover:bg-zinc-800"
            >
              {/* A drawing of the border, not a map tile: it costs nothing to show. */}
              <Image src="/georgia-outline.svg" alt="" fill unoptimized className="object-contain p-4" />
              <span className="relative inline-flex items-center gap-2 rounded-md bg-teal-500 px-5 py-2 text-black">
                <MapPinIcon className="h-4 w-4" />
                რუკის გახსნა
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
          {compact ? <span className="font-semibold">&apos;{post.author}</span> : <UserLink alias={post.author} />}
          <span className="flex items-center gap-1">
            <MapPinIcon className="h-4 w-4" />
            {post.guessCount}
          </span>
        </div>

        {/* On its own row where space is short, whatever it holds: otherwise placing the pin
            drops the hint and the button jumps up beside the author, out from under the thumb. */}
        <div
          className={`ml-auto flex min-h-10 w-full flex-wrap items-center justify-end gap-3 ${compact ? '' : 'sm:w-auto'}`}
          aria-live="polite"
        >
          {distance === null ? (
            <>
              <span className={`text-sm ${problem ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
                {problem === 'outside' && 'ლოკაცია უნდა იყოს საქართველოში'}
                {problem === 'failed' && 'შეცდომა მოხდა. სცადე თავიდან.'}
                {!problem && !pick && mapOpen && 'მონიშნე ადგილი რუკაზე'}
              </span>
              <button
                type="button"
                onClick={submit}
                disabled={!pick || sending}
                className="inline-flex items-center gap-2 rounded-md bg-teal-500 px-6 py-2 text-black transition-colors hover:bg-teal-600 disabled:opacity-50 disabled:hover:bg-teal-500"
              >
                <MapPinIcon className="h-4 w-4" />
                {sending ? 'მიმდინარეობს...' : 'ცდა'}
              </button>
            </>
          ) : (
            <>
              <span className="text-lg font-semibold">
                {distance === 0 ? '100 მ-ზე ახლოს ხარ!' : `მანძილი: ~${formatGuessDistance(distance)}`}
              </span>
              {!compact && posts.length > 1 && (
                <button
                  type="button"
                  onClick={next}
                  className="rounded-md border border-zinc-300 px-4 py-2 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  შემდეგი
                </button>
              )}
              {!compact && <SignUpButton />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
