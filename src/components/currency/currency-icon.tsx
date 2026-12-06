import Image from 'next/image';

/**
 * A currency's artwork. Without one the app draws a plain coin, so a currency added before
 * its icon exists still reads as money.
 */
export default function CurrencyIcon({
  iconUrl,
  name,
  className = 'w-5 h-5',
  size = 32,
}: {
  iconUrl: string | null;
  name: string;
  className?: string;
  size?: number;
}) {
  if (iconUrl) {
    return (
      <Image
        src={iconUrl}
        alt={name}
        width={size}
        height={size}
        className={`${className} object-contain`}
        unoptimized
      />
    );
  }

  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#f5b301" stroke="#b47d00" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="6.5" stroke="#b47d00" strokeWidth="1.2" opacity="0.7" />
    </svg>
  );
}
