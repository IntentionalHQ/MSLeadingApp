// The Community House Church house mark, same drawing as public/icon.svg.
export default function HouseMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="20 20 600 600" fill="none" stroke="currentColor" strokeWidth={32}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M228 62 A266 266 0 1 1 137 113 L150 96 L150 420 Q150 432 162 432 L268 432 L268 331 Q268 311 288 311 L338 311 Q358 311 358 331 L358 432 L466 432 Q478 432 478 420 L478 240 L320 164 L232 206" />
    </svg>
  );
}
