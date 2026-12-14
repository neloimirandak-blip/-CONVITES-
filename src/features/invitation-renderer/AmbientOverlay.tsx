import React from 'react';
import type { AmbientEffectType } from '../../schemas/invitation.ts';

interface AmbientOverlayProps {
  effect: AmbientEffectType;
  intensity: number;
  accentColor: string;
}

export function AmbientOverlay({ effect, intensity, accentColor }: AmbientOverlayProps) {
  if (effect === 'none') return null;

  const count = Math.max(6, Math.min(20, Math.round(12 * intensity)));

  if (effect === 'rose-petals') {
    return (
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-10" aria-hidden="true">
        {Array.from({ length: count }).map((_, i) => (
          <span
            key={i}
            className="animate-petal absolute top-0 rounded-tl-full rounded-br-full"
            style={
              {
                left: `${(i * 97) % 100}%`,
                width: `${10 + (i % 4) * 3}px`,
                height: `${14 + (i % 3) * 4}px`,
                backgroundColor: i % 2 === 0 ? '#D99B9E' : '#E7B9BC',
                opacity: 0.45,
                '--petal-duration': `${8 + (i % 5) * 2}s`,
                '--petal-delay': `${(i % 6) * 1.1}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    );
  }

  if (effect === 'gold-particles') {
    return (
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-10" aria-hidden="true">
        {Array.from({ length: count }).map((_, i) => (
          <span
            key={i}
            className="animate-gold-particle absolute rounded-full"
            style={
              {
                left: `${(i * 73 + 11) % 98}%`,
                top: `${(i * 53 + 7) % 94}%`,
                width: `${3 + (i % 3) * 2}px`,
                height: `${3 + (i % 3) * 2}px`,
                backgroundColor: accentColor,
                boxShadow: `0 0 8px ${accentColor}`,
                '--particle-duration': `${3 + (i % 4)}s`,
                '--particle-delay': `${(i % 5) * 0.6}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10"
      aria-hidden="true"
      style={{
        background: `radial-gradient(circle at 50% 12%, ${accentColor}20 0%, transparent 55%)`,
      }}
    />
  );
}
