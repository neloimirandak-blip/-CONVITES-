import React from 'react';
import type { DecorativeElement } from '../../schemas/invitation.ts';

export function DecorativeArt({ element }: { element: DecorativeElement }) {
  const color = element.color || '#C6A769';
  const size = element.size || 48;

  switch (element.kind) {
    case 'ornament':
      return (
        <svg
          width={size * 2.2}
          height={size * 0.65}
          viewBox="0 0 180 52"
          fill="none"
          style={{ opacity: element.opacity }}
          className="mx-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <path d="M12 26H68M112 26H168" stroke={color} strokeWidth="1" strokeLinecap="round" />
          <path
            d="M90 8C94 17 100 22 108 26C100 30 94 35 90 44C86 35 80 30 72 26C80 22 86 17 90 8Z"
            stroke={color}
            strokeWidth="1.2"
            fill={color}
            fillOpacity="0.12"
          />
          <circle cx="90" cy="26" r="3" fill={color} />
        </svg>
      );
    case 'flower':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          style={{ opacity: element.opacity }}
          className="mx-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <path d="M32 10C37 18 37 26 32 32C27 26 27 18 32 10Z" stroke={color} strokeWidth="1.3" fill={color} fillOpacity="0.14" />
          <path d="M32 54C37 46 37 38 32 32C27 38 27 46 32 54Z" stroke={color} strokeWidth="1.3" fill={color} fillOpacity="0.14" />
          <path d="M10 32C18 27 26 27 32 32C26 37 18 37 10 32Z" stroke={color} strokeWidth="1.3" fill={color} fillOpacity="0.14" />
          <path d="M54 32C46 27 38 27 32 32C38 37 46 37 54 32Z" stroke={color} strokeWidth="1.3" fill={color} fillOpacity="0.14" />
          <circle cx="32" cy="32" r="3.5" fill={color} />
        </svg>
      );
    case 'frame':
      return (
        <svg
          width={size * 2.5}
          height={size * 0.4}
          viewBox="0 0 220 32"
          fill="none"
          style={{ opacity: element.opacity }}
          className="mx-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <path d="M4 16H82L92 6L110 26L128 6L138 16H216" stroke={color} strokeWidth="1" />
        </svg>
      );
    case 'heart':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 48 48"
          fill="none"
          style={{ opacity: element.opacity }}
          className="mx-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <path
            d="M24 41C24 41 7 30.2 7 17.8C7 12.6 11.1 8.5 16.2 8.5C19.5 8.5 22.3 10.2 24 12.8C25.7 10.2 28.5 8.5 31.8 8.5C36.9 8.5 41 12.6 41 17.8C41 30.2 24 41 24 41Z"
            stroke={color}
            strokeWidth="1.4"
            fill={color}
            fillOpacity="0.15"
          />
        </svg>
      );
    case 'line':
      return (
        <div
          style={{ width: Math.max(48, size * 2), backgroundColor: color, opacity: element.opacity }}
          className="h-px mx-auto my-2"
          aria-hidden="true"
        />
      );
    case 'text':
      return (
        <p
          style={{ color, opacity: element.opacity }}
          className="text-xs tracking-[0.22em] uppercase font-medium text-center"
        >
          {element.customText || element.label}
        </p>
      );
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 48 48"
          fill="none"
          style={{ opacity: element.opacity }}
          className="mx-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <circle cx="24" cy="24" r="14" stroke={color} strokeWidth="1" strokeDasharray="3 3" />
          <circle cx="24" cy="24" r="4" fill={color} fillOpacity="0.6" />
        </svg>
      );
  }
}
