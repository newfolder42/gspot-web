'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cancelTradeAction, executeTradeAction, loadTradeWindowAction } from '@/actions/trades';
import { LockIcon, TradeIcon, XIcon } from '@/components/icons';
import ItemDetailsDialog from '@/components/inventory/item-details-dialog';
import ItemIcon from '@/components/inventory/item-icon';
import TradeRecord, { CurrencyLine, RealCost, RealReward, XpLine } from '@/components/trade/trade-record';
import BecomeZoneMemberButton from '@/components/zone/become-zone-member-button';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';
import { formatMapDistance, type MapCharacterType } from '@/types/character-map';
import { formatCurrencyAmount, type CurrencyType } from '@/types/currency';
import { itemQualityColor, type PostItemType } from '@/types/item';
import {
  formatTradeDeadline,
  formatTradeLimit,
  TRADE_MANUAL_LABEL,
  TRADE_REFUSAL_LABELS,
  TRADE_SHOW_CODE_TEXT,
  TRADE_XP_UNIT,
  tradeMembershipMessage,
  type TradeLineType,
  type TradeOfferType,
  type TradePosition,
  type TradeRefusal,
  type TradeWindowType,
} from '@/types/trade';

/** The same fixed dark frame as the loot window. */
const FRAME_BG = 'linear-gradient(180deg, rgba(20, 24, 44, 0.99) 0%, rgba(7, 11, 28, 0.99) 100%)';
const FRAME_RULE = '#2b2412';
const TITLE_COLOR = '#ffd100';

type Coords = { latitude: number; longitude: number };

type Notice =
  | {
      kind: 'received';
      lines: { item: PostItemType; quantity: number }[];
      currencies: { currency: CurrencyType; amount: number }[];
      xp: number;
    }
  | { kind: 'requested'; code: string; expiresAt: string }
  | { kind: 'refused'; reason: TradeRefusal };

/** A fresh reading at the moment of the trade, not the map's last one. */
function readPosition(): Promise<TradePosition | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
    );
  });
}

function TradeItem({
  line,
  showHeld,
  multiplier = 1,
  onOpen,
}: {
  line: TradeLineType;
  /** the price side shows how many the viewer has, as the bag does */
  showHeld: boolean;
  /** how many exchanges are about to be taken */
  multiplier?: number;
  onOpen: (item: PostItemType) => void;
}) {
  const color = itemQualityColor(line.item.quality);
  const owned = line.held + line.reserved;

  return (
    <button
      type="button"
      onClick={() => onOpen(line.item)}
      className="cursor-pointer flex items-center gap-2 text-left w-full"
    >
      <span
        className="relative shrink-0 w-11 h-11 rounded flex items-center justify-center bg-black/60"
        style={{ border: `2px solid ${color}` }}
      >
        <ItemIcon iconUrl={line.item.iconUrl} name={line.item.name} className="w-8 h-8" />
        {showHeld && line.reserved > 0 && (
          <span className="absolute bottom-0.5 left-0.5 flex items-center justify-center w-4 h-4 rounded-sm bg-black/70 text-amber-300">
            <LockIcon className="w-3 h-3" strokeWidth={2.5} />
          </span>
        )}
        {showHeld && line.item.stackable && owned > 0 && (
          <span className="absolute bottom-0.5 right-1 text-[11px] font-semibold leading-none text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
            {owned}
          </span>
        )}
      </span>
      <span className="min-w-0 text-xs font-medium leading-tight break-words" style={{ color }}>
        {line.item.name}
        {line.quantity * multiplier > 1 && ` × ${line.quantity * multiplier}`}
      </span>
    </button>
  );
}

function OfferCard({
  offer,
  tradable,
  trading,
  busy,
  onTrade,
  onOpenItem,
}: {
  offer: TradeOfferType;
  /** false while something about the viewer (device, membership, range) rules trading out */
  tradable: boolean;
  /** this offer's trade is on its way */
  trading: boolean;
  busy: boolean;
  onTrade: (quantity: number) => void;
  onOpenItem: (item: PostItemType) => void;
}) {
  const canTake = tradable && offer.block === null;
  // how many exchanges one tap takes; never above what the viewer can take now
  const [picked, setPicked] = useState(1);
  const max = Math.max(1, offer.maxQuantity);
  const qty = Math.min(picked, max);
  const manual = offer.mode === 'manual';
  // greyed only for what the viewer lacks; device and range leave the offer lit
  const owned =
    offer.costs.every((line) => line.held >= line.quantity) &&
    offer.currencyCosts.every((line) => line.held >= line.amount);
  // the greyed state already says the viewer is short of the price
  const block = offer.block === 'not_enough_items' || offer.block === 'not_enough_currency' ? null : offer.block;

  const meta = [
    offer.stockRemaining === null ? null : `დარჩენილია ${offer.stockRemaining}`,
    offer.limit ? formatTradeLimit(offer.limit) : null,
    offer.endsOn ? `ბოლო დღე ${offer.endsOn}` : null,
  ].filter(Boolean);

  return (
    <li className="rounded border border-white/10 bg-white/5 p-2.5">
      {offer.title && <p className="mb-2 text-sm font-semibold text-zinc-100 break-words">{offer.title}</p>}
      {manual && <p className="mb-2 text-[11px] font-medium text-amber-300">{TRADE_MANUAL_LABEL}</p>}

      <div className="flex items-center gap-2">
        <div
          className={`grid min-w-0 flex-1 grid-cols-[1fr_auto_1fr] items-center gap-2 ${owned ? '' : 'opacity-50 grayscale'}`}
        >
          <div className="space-y-1.5">
            {offer.costs.map((line) => (
              <TradeItem key={line.item.alias} line={line} showHeld multiplier={qty} onOpen={onOpenItem} />
            ))}
            {offer.currencyCosts.map((line) => (
              <CurrencyLine
                key={line.currency.alias}
                currency={line.currency}
                amount={line.amount * qty}
                held={line.held}
                reserved={line.reserved}
                large
              />
            ))}
            {offer.realCost && <RealCost text={offer.realCost} quantity={qty} />}
          </div>
          <span aria-hidden className="text-zinc-500">
            →
          </span>
          <div className="space-y-1.5">
            {offer.rewards.map((line) => (
              <TradeItem
                key={line.item.alias}
                line={line}
                showHeld={false}
                multiplier={qty}
                onOpen={onOpenItem}
              />
            ))}
            {offer.currencyRewards.map((line) => (
              <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * qty} large />
            ))}
            {offer.xpReward > 0 && <XpLine xp={offer.xpReward * qty} large />}
            {offer.realReward && <RealReward text={offer.realReward} quantity={qty} />}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            onTrade(qty);
            setPicked(1);
          }}
          disabled={!canTake || busy}
          aria-label={manual ? 'მოთხოვნა' : 'გაცვლა'}
          title={manual ? 'მოთხოვნა' : 'გაცვლა'}
          className="shrink-0 cursor-pointer flex h-11 w-11 items-center justify-center rounded-md bg-teal-600 text-white hover:bg-teal-700 disabled:cursor-default disabled:opacity-40"
        >
          <TradeIcon className={`w-6 h-6 ${trading ? 'animate-pulse' : ''}`} />
        </button>
      </div>

      {canTake && max > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2" role="group" aria-label="რაოდენობა">
          <button
            type="button"
            onClick={() => setPicked(Math.max(1, qty - 1))}
            disabled={busy || qty <= 1}
            aria-label="შემცირება"
            className="cursor-pointer flex h-8 w-8 items-center justify-center rounded border border-white/15 bg-white/5 text-lg leading-none text-zinc-100 hover:bg-white/10 disabled:cursor-default disabled:opacity-40"
          >
            −
          </button>
          <span className="min-w-8 text-center text-sm font-semibold tabular-nums text-zinc-100">{qty}</span>
          <button
            type="button"
            onClick={() => setPicked(Math.min(max, qty + 1))}
            disabled={busy || qty >= max}
            aria-label="გაზრდა"
            className="cursor-pointer flex h-8 w-8 items-center justify-center rounded border border-white/15 bg-white/5 text-lg leading-none text-zinc-100 hover:bg-white/10 disabled:cursor-default disabled:opacity-40"
          >
            +
          </button>
        </div>
      )}

      {meta.length > 0 && <p className="mt-2 text-[11px] text-zinc-400">{meta.join(' · ')}</p>}
      {block && <p className="mt-1.5 text-xs text-amber-300">{TRADE_REFUSAL_LABELS[block]}</p>}
    </li>
  );
}

/**
 * A character's offers, laid out like a Warcraft merchant window. Anyone who sees the
 * character may look; trading needs a phone, an active membership and standing within range,
 * all of which the server checks again.
 */
export default function TradeWindow({
  character,
  position,
  phone,
  onClose,
}: {
  character: MapCharacterType;
  position: Coords | null;
  /** only a phone's browser may trade */
  phone: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<{ viewerId: number; window: TradeWindowType } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tradingId, setTradingId] = useState<number | null>(null);
  // a key is kept only while its answer is unknown, so trying again trades once
  const retryKeys = useRef(new Map<string, string>());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [openItem, setOpenItem] = useState<PostItemType | null>(null);

  // a failed reload keeps the offers already on screen
  const load = useCallback(
    () =>
      loadTradeWindowAction(character.characterId).then(
        (next) => {
          if (next) setData(next);
          setFailed(!next);
        },
        () => setFailed(true),
      ),
    [character.characterId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const membership = data?.window.membership;
  const distance = position ? haversineMeters(position, character) : null;
  const obstacle: TradeRefusal | null = !phone
    ? 'device'
    : membership && membership.status !== 'active'
      ? 'not_member'
      : !character.active
        ? 'character_away'
        : distance === null
        ? 'no_location'
        : distance > character.rangeMeters
          ? 'out_of_range'
          : null;

  /** One tap, one exchange. */
  async function trade(offer: TradeOfferType, quantity: number) {
    if (busy) return;
    setBusy(true);
    setTradingId(offer.id);
    setNotice(null);
    try {
      const here = await readPosition();
      if (!here) {
        setNotice({ kind: 'refused', reason: 'no_location' });
        return;
      }

      // another quantity is another request, so it gets its own key
      const keyId = `${offer.id}:${quantity}`;
      const requestKey = retryKeys.current.get(keyId) ?? crypto.randomUUID();
      retryKeys.current.set(keyId, requestKey);
      const result = await executeTradeAction({
        offerId: offer.id,
        quantity,
        requestKey,
        locationId: character.locationId,
        position: here,
      });
      setNotice(
        !result.success
          ? { kind: 'refused', reason: result.reason }
          : result.pending
            ? { kind: 'requested', code: result.pending.code, expiresAt: result.pending.expiresAt }
            : {
                kind: 'received',
                lines: offer.rewards.map((l) => ({ item: l.item, quantity: l.quantity * quantity })),
                currencies: offer.currencyRewards.map((l) => ({ currency: l.currency, amount: l.amount * quantity })),
                xp: offer.xpReward * quantity,
              },
      );
      // an error may have left the trade done: keeping the key makes a second try safe
      if (result.success || result.reason !== 'error') retryKeys.current.delete(keyId);
      await load();
    } catch {
      // the answer was lost on the way; the same key is sent again
      setNotice({ kind: 'refused', reason: 'error' });
    } finally {
      setBusy(false);
      setTradingId(null);
    }
  }

  async function cancelRequest(tradeId: number) {
    if (busy || !window.confirm('გავაუქმო მოთხოვნა?')) return;
    setBusy(true);
    try {
      if (await cancelTradeAction(tradeId)) setNotice(null);
      await load();
    } catch {
      setNotice({ kind: 'refused', reason: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`გაცვლა: ${character.characterName}`}
      className="fixed inset-0 z-layer-modal flex items-center justify-center bg-black/70 p-3"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-md max-h-full flex-col rounded-md"
        style={{ background: FRAME_BG, boxShadow: '0 12px 40px rgba(0, 0, 0, 0.6)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-start justify-between gap-2 px-3 py-2"
          style={{ borderBottom: `1px solid ${FRAME_RULE}` }}
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-wide break-words" style={{ color: TITLE_COLOR }}>
              {character.characterName}
            </h2>
            <p className="text-xs text-zinc-400 break-words">{character.zoneName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="cursor-pointer p-1 rounded text-zinc-400 hover:text-white"
          >
            <XIcon className="w-4 h-4" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto p-2 space-y-2">
          {data && obstacle && (
            <div className="rounded border border-amber-400/30 bg-amber-400/10 px-3 py-2 space-y-2">
              <p className="text-sm text-amber-200">
                {obstacle === 'not_member' && membership
                  ? tradeMembershipMessage(membership.status, membership.joinPolicy)
                  : TRADE_REFUSAL_LABELS[obstacle]}
                {obstacle === 'out_of_range' && distance !== null && ` (${formatMapDistance(distance)})`}
              </p>
              {obstacle === 'not_member' && membership && (
                <BecomeZoneMemberButton
                  zoneId={data.window.character.zoneId}
                  userId={data.viewerId}
                  joinPolicy={membership.joinPolicy}
                  initialStatus={membership.status}
                  onStatusChange={() => void load()}
                />
              )}
            </div>
          )}

          {notice?.kind === 'received' && (
            <div role="status" className="rounded border border-teal-400/40 bg-teal-400/10 px-3 py-2">
              <p className="text-sm font-semibold text-teal-200">მიღებულია</p>
              <ul className="mt-1">
                {notice.lines.map(({ item, quantity }) => (
                  <li key={item.alias} className="text-sm" style={{ color: itemQualityColor(item.quality) }}>
                    {item.name}
                    {quantity > 1 && ` × ${quantity}`}
                  </li>
                ))}
                {notice.currencies.map(({ currency, amount }) => (
                  <li key={currency.alias} className="text-sm text-amber-300">
                    {currency.name} × {formatCurrencyAmount(amount)}
                  </li>
                ))}
                {notice.xp > 0 && (
                  <li className="text-sm text-violet-300">
                    {formatCurrencyAmount(notice.xp)} {TRADE_XP_UNIT}
                  </li>
                )}
              </ul>
            </div>
          )}
          {notice?.kind === 'requested' && (
            <div role="status" className="rounded border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-center">
              <p className="text-sm font-semibold text-amber-200">მოთხოვნა გაგზავნილია</p>
              <p className="my-1 text-3xl font-bold tracking-[0.3em] tabular-nums text-white">{notice.code}</p>
              <p className="text-xs text-zinc-300">
                {TRADE_SHOW_CODE_TEXT} · ვადა {formatTradeDeadline(notice.expiresAt)}
              </p>
            </div>
          )}
          {notice?.kind === 'refused' && (
            <p role="alert" className="rounded border border-red-400/40 bg-red-400/10 px-3 py-2 text-sm text-red-200">
              {TRADE_REFUSAL_LABELS[notice.reason]}
            </p>
          )}

          {!data && !failed && <p className="p-4 text-center text-sm text-zinc-400">იტვირთება...</p>}
          {!data && failed && (
            <div className="p-4 text-center">
              <p className="text-sm text-zinc-400">ჩატვირთვა ვერ მოხერხდა</p>
              <button
                type="button"
                onClick={() => void load()}
                className="mt-2 cursor-pointer text-sm font-semibold text-teal-300"
              >
                ხელახლა ცდა
              </button>
            </div>
          )}
          {data && data.window.requests.length > 0 && (
            <ul className="space-y-2">
              {data.window.requests.map((request) => (
                <TradeRecord key={request.id} record={request} view="mine" frame>
                  <button
                    type="button"
                    onClick={() => void cancelRequest(request.id)}
                    disabled={busy}
                    className="cursor-pointer text-sm text-red-300 hover:text-red-200 disabled:opacity-50"
                  >
                    მოთხოვნის გაუქმება
                  </button>
                </TradeRecord>
              ))}
            </ul>
          )}

          {data && data.window.offers.length === 0 && (
            <p className="p-4 text-center text-sm text-zinc-400">ამჟამად შეთავაზება არ არის</p>
          )}

          {data && data.window.offers.length > 0 && (
            <ul className="space-y-2">
              {data.window.offers.map((offer) => (
                <OfferCard
                  key={offer.id}
                  offer={offer}
                  tradable={obstacle === null}
                  trading={tradingId === offer.id}
                  busy={busy}
                  onTrade={(quantity) => void trade(offer, quantity)}
                  onOpenItem={setOpenItem}
                />
              ))}
            </ul>
          )}

          <p className="pt-1 text-center">
            <Link href="/trades" className="text-xs text-teal-300 hover:underline">
              ყველა ჩემი გაცვლა
            </Link>
          </p>
        </div>
      </div>

      {openItem && (
        // inside the window's own click area, so closing the card keeps the window open
        <div onClick={(e) => e.stopPropagation()}>
          <ItemDetailsDialog item={openItem} onClose={() => setOpenItem(null)} />
        </div>
      )}
    </div>,
    document.body,
  );
}
