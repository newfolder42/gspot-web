import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ItemDetailsModal } from '@/components/inventory/ItemDetailsModal';
import { ItemIcon } from '@/components/inventory/ItemIcon';
import { TradeIcon } from '@/components/trade/TradeIcon';
import { CurrencyLine, RealCost, RealReward, TradeRecord, XpLine } from '@/components/trade/TradeRecord';
import { JoinButton } from '@/components/zone/JoinButton';
import { Colors } from '@/constants/colors';
import { haversineMeters } from '@/lib/guessScore';
import { useDialogScrollHeight } from '@/lib/layout';
import { newRequestKey, readTradePosition, tradesApi } from '@/lib/trades';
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
  type TradeRefusal,
} from '@/types/trade';

/** Mirrors web src/components/map/trade-window.tsx. */

/** The same fixed dark frame as the loot window. */
const FRAME_BG = 'rgba(10, 14, 32, 0.99)';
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
    <Pressable onPress={() => onOpen(line.item)} className="flex-row items-center gap-2">
      <View
        className="w-11 h-11 rounded items-center justify-center"
        style={{ borderWidth: 2, borderColor: color, backgroundColor: 'rgba(0,0,0,0.6)' }}
      >
        <ItemIcon iconUrl={line.item.iconUrl} size={30} />
        {showHeld && line.reserved > 0 && (
          <View className="absolute bottom-0 left-0">
            <Feather name="lock" size={11} color="#fcd34d" />
          </View>
        )}
        {showHeld && line.item.stackable && owned > 0 && (
          <Text
            className="absolute bottom-0 right-0.5 text-[11px] font-semibold text-white"
            style={{ textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}
          >
            {owned}
          </Text>
        )}
      </View>
      <Text className="flex-1 text-xs font-medium" style={{ color }}>
        {line.item.name}
        {line.quantity * multiplier > 1 ? ` × ${line.quantity * multiplier}` : ''}
      </Text>
    </Pressable>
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
  /** false while something about the viewer (membership, range) rules trading out */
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
  // greyed only for what the viewer lacks; range and membership leave the offer lit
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
    <View
      className="rounded p-2.5"
      style={{ borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)' }}
    >
      {!!offer.title && <Text className="mb-2 text-sm font-semibold text-zinc-100">{offer.title}</Text>}
      {manual && <Text className="mb-2 text-[11px] font-medium text-amber-300">{TRADE_MANUAL_LABEL}</Text>}

      <View className="flex-row items-center gap-2">
        <View className="flex-1 flex-row items-center gap-2" style={{ opacity: owned ? 1 : 0.4 }}>
          <View className="flex-1 gap-1.5">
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
            {!!offer.realCost && <RealCost text={offer.realCost} quantity={qty} />}
          </View>
          <Feather name="arrow-right" size={16} color="#71717a" />
          <View className="flex-1 gap-1.5">
            {offer.rewards.map((line) => (
              <TradeItem key={line.item.alias} line={line} showHeld={false} multiplier={qty} onOpen={onOpenItem} />
            ))}
            {offer.currencyRewards.map((line) => (
              <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * qty} large />
            ))}
            {offer.xpReward > 0 && <XpLine xp={offer.xpReward * qty} large />}
            {!!offer.realReward && <RealReward text={offer.realReward} quantity={qty} />}
          </View>
        </View>
        <Pressable
          onPress={() => {
            onTrade(qty);
            setPicked(1);
          }}
          disabled={!canTake || busy}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={manual ? 'მოთხოვნა' : 'გაცვლა'}
          className="w-11 h-11 rounded-md bg-teal-600 items-center justify-center"
          style={{ opacity: !canTake || (busy && !trading) ? 0.4 : 1 }}
        >
          {trading ? (
            <ActivityIndicator size="small" color={Colors.onAccent} />
          ) : (
            <TradeIcon size={24} color={Colors.onAccent} />
          )}
        </Pressable>
      </View>

      {canTake && max > 1 && (
        <View className="mt-2 flex-row items-center justify-end gap-2">
          <Pressable
            onPress={() => setPicked(Math.max(1, qty - 1))}
            disabled={busy || qty <= 1}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="შემცირება"
            className="w-9 h-9 rounded items-center justify-center"
            style={{
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.15)',
              backgroundColor: 'rgba(255,255,255,0.05)',
              opacity: busy || qty <= 1 ? 0.4 : 1,
            }}
          >
            <Text className="text-lg text-zinc-100">−</Text>
          </Pressable>
          <Text className="min-w-8 text-center text-sm font-semibold text-zinc-100">{qty}</Text>
          <Pressable
            onPress={() => setPicked(Math.min(max, qty + 1))}
            disabled={busy || qty >= max}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="გაზრდა"
            className="w-9 h-9 rounded items-center justify-center"
            style={{
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.15)',
              backgroundColor: 'rgba(255,255,255,0.05)',
              opacity: busy || qty >= max ? 0.4 : 1,
            }}
          >
            <Text className="text-lg text-zinc-100">+</Text>
          </Pressable>
        </View>
      )}

      {meta.length > 0 && <Text className="mt-2 text-[11px] text-zinc-400">{meta.join(' · ')}</Text>}
      {block && <Text className="mt-1.5 text-xs text-amber-300">{TRADE_REFUSAL_LABELS[block]}</Text>}
    </View>
  );
}

/**
 * A character's offers, laid out like a Warcraft merchant window. Anyone who sees the
 * character may look; trading needs an active membership and standing within range, both of
 * which the server checks again.
 */
export function TradeWindow({
  character,
  position,
  onClose,
}: {
  character: MapCharacterType;
  /** the map's latest reading, for the range hint; the trade takes its own */
  position: Coords | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const maxHeight = useDialogScrollHeight(120, 560);
  const [busy, setBusy] = useState(false);
  const [tradingId, setTradingId] = useState<number | null>(null);
  // a key is kept only while its answer is unknown, so trying again trades once
  const retryKeys = useRef(new Map<string, string>());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [openItem, setOpenItem] = useState<PostItemType | null>(null);

  const { data, isError, refetch } = useQuery({
    queryKey: ['trade-window', character.characterId],
    queryFn: () => tradesApi.getWindow(character.characterId),
    refetchOnMount: 'always',
  });

  const membership = data?.membership;
  const distance = position ? haversineMeters(position, character) : null;
  const obstacle: TradeRefusal | null =
    membership && membership.status !== 'active'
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
      const here = await readTradePosition();
      if (!here) {
        setNotice({ kind: 'refused', reason: 'no_location' });
        return;
      }

      // another quantity is another request, so it gets its own key
      const keyId = `${offer.id}:${quantity}`;
      const requestKey = retryKeys.current.get(keyId) ?? newRequestKey();
      retryKeys.current.set(keyId, requestKey);
      const result = await tradesApi.trade({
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
              }
      );
      // an error may have left the trade done: keeping the key makes a second try safe
      if (result.success || result.reason !== 'error') retryKeys.current.delete(keyId);
      if (result.success) {
        void queryClient.invalidateQueries({ queryKey: ['inventory'] });
        void queryClient.invalidateQueries({ queryKey: ['trade-lists'] });
      }
      await refetch();
    } catch {
      // the answer was lost on the way; the same key is sent again
      setNotice({ kind: 'refused', reason: 'error' });
    } finally {
      setBusy(false);
      setTradingId(null);
    }
  }

  function cancelRequest(tradeId: number) {
    if (busy) return;
    Alert.alert('გავაუქმო მოთხოვნა?', undefined, [
      { text: 'არა', style: 'cancel' },
      {
        text: 'გაუქმება',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            if (await tradesApi.cancel(tradeId)) {
              setNotice(null);
              void queryClient.invalidateQueries({ queryKey: ['inventory'] });
              void queryClient.invalidateQueries({ queryKey: ['trade-lists'] });
            }
            await refetch();
          } catch {
            setNotice({ kind: 'refused', reason: 'error' });
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)' }} className="items-center justify-center px-4">
        <View className="w-full max-w-md rounded-md overflow-hidden" style={{ backgroundColor: FRAME_BG }}>
          <View
            className="flex-row items-start justify-between gap-2 px-3 py-2"
            style={{ borderBottomWidth: 1, borderBottomColor: FRAME_RULE }}
          >
            <View className="flex-1">
              <Text className="text-sm font-semibold" style={{ color: TITLE_COLOR, letterSpacing: 0.5 }}>
                {character.characterName}
              </Text>
              <Text className="text-xs text-zinc-400">{character.zoneName}</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="დახურვა">
              <Feather name="x" size={18} color="#a1a1aa" />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight }} contentContainerStyle={{ padding: 8, gap: 8 }}>
            {membership && obstacle && (
              <View
                className="rounded px-3 py-2 gap-2 items-start"
                style={{ borderWidth: 1, borderColor: 'rgba(251,191,36,0.3)', backgroundColor: 'rgba(251,191,36,0.1)' }}
              >
                <Text className="text-sm text-amber-200">
                  {obstacle === 'not_member'
                    ? tradeMembershipMessage(membership.status, membership.joinPolicy)
                    : TRADE_REFUSAL_LABELS[obstacle]}
                  {obstacle === 'out_of_range' && distance !== null ? ` (${formatMapDistance(distance)})` : ''}
                </Text>
                {obstacle === 'not_member' && (
                  <JoinButton
                    slug={character.zoneSlug}
                    status={membership.status}
                    role={null}
                    joinPolicy={membership.joinPolicy}
                    onChanged={() => void refetch()}
                  />
                )}
              </View>
            )}

            {notice?.kind === 'received' && (
              <View
                className="rounded px-3 py-2"
                style={{ borderWidth: 1, borderColor: 'rgba(45,212,191,0.4)', backgroundColor: 'rgba(45,212,191,0.1)' }}
              >
                <Text className="text-sm font-semibold text-teal-200">მიღებულია</Text>
                {notice.lines.map(({ item, quantity }) => (
                  <Text key={item.alias} className="text-sm mt-0.5" style={{ color: itemQualityColor(item.quality) }}>
                    {item.name}
                    {quantity > 1 ? ` × ${quantity}` : ''}
                  </Text>
                ))}
                {notice.currencies.map(({ currency, amount }) => (
                  <Text key={currency.alias} className="text-sm mt-0.5 text-amber-300">
                    {currency.name} × {formatCurrencyAmount(amount)}
                  </Text>
                ))}
                {notice.xp > 0 && (
                  <Text className="text-sm mt-0.5 text-violet-300">
                    {formatCurrencyAmount(notice.xp)} {TRADE_XP_UNIT}
                  </Text>
                )}
              </View>
            )}
            {notice?.kind === 'requested' && (
              <View
                className="rounded px-3 py-2 items-center"
                style={{ borderWidth: 1, borderColor: 'rgba(251,191,36,0.4)', backgroundColor: 'rgba(251,191,36,0.1)' }}
              >
                <Text className="text-sm font-semibold text-amber-200">მოთხოვნა გაგზავნილია</Text>
                <Text className="my-1 text-3xl font-bold text-white" style={{ letterSpacing: 8 }}>
                  {notice.code}
                </Text>
                <Text className="text-xs text-zinc-300 text-center">
                  {TRADE_SHOW_CODE_TEXT} · ვადა {formatTradeDeadline(notice.expiresAt)}
                </Text>
              </View>
            )}
            {notice?.kind === 'refused' && (
              <View
                className="rounded px-3 py-2"
                style={{ borderWidth: 1, borderColor: 'rgba(248,113,113,0.4)', backgroundColor: 'rgba(248,113,113,0.1)' }}
              >
                <Text accessibilityRole="alert" className="text-sm text-red-200">
                  {TRADE_REFUSAL_LABELS[notice.reason]}
                </Text>
              </View>
            )}

            {!data && !isError && (
              <View className="py-6 items-center">
                <ActivityIndicator color={Colors.brand} />
              </View>
            )}
            {!data && isError && (
              <Pressable onPress={() => refetch()} className="py-4 items-center">
                <Text className="text-sm text-zinc-400">ჩატვირთვა ვერ მოხერხდა</Text>
                <Text className="text-sm font-semibold text-teal-300 mt-2">ხელახლა ცდა</Text>
              </Pressable>
            )}
            {data?.requests.map((request) => (
              <TradeRecord key={request.id} record={request} view="mine" frame>
                <Pressable onPress={() => cancelRequest(request.id)} disabled={busy} hitSlop={6} className="self-start">
                  <Text className="text-sm text-red-300">მოთხოვნის გაუქმება</Text>
                </Pressable>
              </TradeRecord>
            ))}

            {data && data.offers.length === 0 && (
              <Text className="py-4 text-center text-sm text-zinc-400">ამჟამად შეთავაზება არ არის</Text>
            )}

            {data?.offers.map((offer) => (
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

            <Pressable
              className="py-1 items-center"
              onPress={() => {
                onClose();
                router.push('/(app)/trades' as never);
              }}
            >
              <Text className="text-xs text-teal-300">ყველა ჩემი გაცვლა</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>

      {openItem && <ItemDetailsModal item={openItem} onClose={() => setOpenItem(null)} />}
    </Modal>
  );
}
