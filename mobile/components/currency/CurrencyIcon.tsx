import { View } from 'react-native';
import { RemoteImage } from '@/components/ui/RemoteImage';

/**
 * A currency's artwork. Without one the app draws a plain coin, so a currency added before
 * its icon exists still reads as money. Mirrors web src/components/currency/currency-icon.tsx.
 */
export function CurrencyIcon({ iconUrl, size = 20 }: { iconUrl: string | null; size?: number }) {
  if (iconUrl) {
    return <RemoteImage uri={iconUrl} style={{ width: size, height: size }} resizeMode="contain" />;
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: Math.max(1.5, size / 14),
        borderColor: '#b47d00',
        backgroundColor: '#f5b301',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: size * 0.55,
          height: size * 0.55,
          borderRadius: size,
          borderWidth: 1,
          borderColor: '#b47d00',
          opacity: 0.7,
        }}
      />
    </View>
  );
}
