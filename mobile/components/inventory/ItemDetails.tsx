import { Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { formatPhotoTakenDate } from '@/lib/dates';
import {
  formatReservedLine,
  ITEM_TRADABLE_LABEL,
  itemQualityColor,
  itemQualityLabel,
  showsItemCount,
} from '@/types/item';
import type { FoundItemType, InventoryItemType, ItemDefinition, PostItemType } from '@/types/item';
import { ItemIcon } from './ItemIcon';

/** Mirrors web src/components/inventory/item-details.tsx. */

/** WoW tooltips are dark in every theme, so these are fixed colours. */
const TOOLTIP_BG = 'rgba(7, 11, 28, 0.96)';
const TOOLTIP_BORDER = '#4b5065';
const FLAVOR_COLOR = '#ffd100';
const MUTED_COLOR = '#9d9d9d';
const TRADE_COLOR = '#5eead4';
const TRADE_HINT_COLOR = '#e4e4e7';

type AnyItem = ItemDefinition | InventoryItemType | FoundItemType | PostItemType;

function isOwned(item: AnyItem): item is InventoryItemType {
  return 'acquiredAt' in item;
}

/** Stackable items skip it — the date is only the first find, not the whole stack. */
function acquiredLine(item: AnyItem): string | null {
  if (!isOwned(item) || showsItemCount(item)) return null;
  return formatPhotoTakenDate(item.acquiredAt);
}

export function ItemDetails({ item }: { item: AnyItem }) {
  const color = itemQualityColor(item.quality);
  const acquired = acquiredLine(item);
  // Catalog rows may have no flavour text, or only whitespace — skip the line either way.
  const description = item.description?.trim();
  // Only a bag entry carries it: a loot window or a reward tile says nothing about trading.
  const tradable = isOwned(item) && !!item.tradable;
  const tradeHints = (isOwned(item) && item.tradable && item.tradeHints) || [];
  const reserved = (isOwned(item) && item.reserved) || 0;

  return (
    <View className="flex-row items-start gap-1.5">
      <View
        className="w-14 h-14 rounded-md items-center justify-center overflow-hidden"
        style={{ backgroundColor: TOOLTIP_BG, borderWidth: 2, borderColor: color }}
      >
        <ItemIcon iconUrl={item.iconUrl} size={42} />
        {showsItemCount(item) && 'count' in item && (
          <Text
            className="absolute bottom-0.5 right-1 text-[11px] font-semibold text-white"
            style={{ textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}
          >
            {item.count}
          </Text>
        )}
      </View>

      <View
        className="flex-1 min-w-0 min-h-14 rounded px-2.5 py-2"
        style={{ backgroundColor: TOOLTIP_BG, borderWidth: 1, borderColor: TOOLTIP_BORDER }}
      >
        <Text className="text-[15px] font-semibold" style={{ color }}>
          {item.name}
        </Text>
        <Text className="text-xs mt-0.5" style={{ color }}>
          {itemQualityLabel(item.quality)}
        </Text>

        {!!description && (
          <Text className="text-xs mt-1.5" style={{ color: FLAVOR_COLOR }}>
            “{description}”
          </Text>
        )}

        {tradable && (
          <View className="mt-1.5">
            <View className="flex-row items-center gap-1">
              <MaterialCommunityIcons name="swap-horizontal" size={14} color={TRADE_COLOR} />
              <Text className="flex-1 text-xs" style={{ color: TRADE_COLOR }}>
                {ITEM_TRADABLE_LABEL}
              </Text>
            </View>
            {tradeHints.map((hint, index) => (
              <Text key={index} className="text-xs mt-0.5" style={{ color: TRADE_HINT_COLOR }}>
                {hint.zoneName} » {hint.characterName}
              </Text>
            ))}
          </View>
        )}

        {reserved > 0 && (
          <Text className="text-xs mt-1.5" style={{ color: '#fcd34d' }}>
            {formatReservedLine(reserved)}
          </Text>
        )}

        {!!acquired && (
          <Text className="text-[11px] mt-1.5" style={{ color: MUTED_COLOR }}>
            {acquired}
          </Text>
        )}
      </View>
    </View>
  );
}
