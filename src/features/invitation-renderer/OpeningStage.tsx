import gsap from 'gsap';
import React, { useEffect, useRef, useState } from 'react';
import { safeCssUrl, type InvitationDocument } from '../../schemas/invitation.ts';

interface OpeningStageProps {
  doc: InvitationDocument;
  onOpened: () => void;
  contained?: boolean;
  guestName?: string;
}

export function OpeningStage({ doc, onOpened, contained = false, guestName }: OpeningStageProps) {
  const [isOpening, setIsOpening] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const flapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced && isOpening) {
      setDismissed(true);
      onOpened();
    }
  }, [isOpening, onOpened]);

  if (dismissed) return null;

  const durationSec = Math.max(0.8, Math.min(3.5, doc.opening.durationMs / 1000));
  const accent = doc.opening.sealColor || doc.theme.accent;
  const doorColor = doc.opening.doorColor || '#161616';
  const coverPhotoUrl = safeCssUrl(doc.opening.coverPhotoUrl || '');

  const triggerOpen = () => {
    if (isOpening) return;
    setIsOpening(true);

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDismissed(true);
      onOpened();
      return;
    }

    const tl = gsap.timeline({
      onComplete: () => {
        setDismissed(true);
        onOpened();
      },
    });

    const type = doc.opening.type;

    if (type === 'double-doors' || type === 'antique-door') {
      tl.to(leftRef.current, {
        rotateY: -102,
        duration: durationSec * 0.78,
        ease: 'power3.inOut',
      }, 0)
        .to(rightRef.current, {
          rotateY: type === 'double-doors' ? 102 : 0,
          opacity: type === 'antique-door' ? 0 : 1,
          duration: durationSec * 0.78,
          ease: 'power3.inOut',
        }, 0)
        .to(lightRef.current, { opacity: 1, scale: 1.4, duration: durationSec * 0.55 }, 0.15)
        .to(containerRef.current, { opacity: 0, duration: 0.45, ease: 'power2.out' }, durationSec * 0.72);
    } else if (type === 'theater-curtains') {
      tl.to(leftRef.current, { xPercent: -105, duration: durationSec * 0.8, ease: 'power3.inOut' }, 0)
        .to(rightRef.current, { xPercent: 105, duration: durationSec * 0.8, ease: 'power3.inOut' }, 0)
        .to(containerRef.current, { opacity: 0, duration: 0.4 }, durationSec * 0.75);
    } else if (type === 'wax-envelope' || type === 'sliding-letter') {
      tl.to(flapRef.current, { rotateX: 180, duration: durationSec * 0.42, ease: 'power2.inOut' }, 0)
        .to(cardRef.current, { y: -120, scale: 1.06, opacity: 1, duration: durationSec * 0.55, ease: 'power3.out' }, durationSec * 0.25)
        .to(containerRef.current, { opacity: 0, scale: 1.08, duration: 0.45 }, durationSec * 0.75);
    } else if (type === 'gift-box') {
      tl.to(flapRef.current, { y: -140, rotate: -8, opacity: 0, duration: durationSec * 0.5, ease: 'back.in(1.4)' }, 0)
        .to(lightRef.current, { opacity: 1, scale: 1.8, duration: durationSec * 0.5 }, 0.15)
        .to(containerRef.current, { opacity: 0, duration: 0.45 }, durationSec * 0.7);
    } else if (type === 'open-book') {
      tl.to(leftRef.current, { rotateY: -135, duration: durationSec * 0.8, ease: 'power3.inOut' }, 0)
        .to(containerRef.current, { opacity: 0, scale: 1.05, duration: 0.45 }, durationSec * 0.72);
    } else if (type === 'light-reveal') {
      tl.to(lightRef.current, { scale: 6, opacity: 1, duration: durationSec * 0.75, ease: 'power2.inOut' }, 0)
        .to(containerRef.current, { opacity: 0, duration: 0.45 }, durationSec * 0.7);
    } else if (type === 'particle-morph') {
      tl.to(cardRef.current, { scale: 1.25, opacity: 0, filter: 'blur(14px)', duration: durationSec * 0.65, ease: 'power2.in' }, 0)
        .to(containerRef.current, { opacity: 0, duration: 0.4 }, durationSec * 0.65);
    } else {
      // cinematic-zoom
      tl.to(cardRef.current, { scale: 2.2, opacity: 0, filter: 'blur(8px)', duration: durationSec * 0.75, ease: 'power3.in' }, 0)
        .to(containerRef.current, { opacity: 0, duration: 0.4 }, durationSec * 0.65);
    }
  };

  const wrapperClass = contained
    ? 'absolute inset-0 h-full w-full z-40 overflow-hidden select-none'
    : 'fixed inset-0 h-screen w-screen z-50 overflow-hidden select-none';

  return (
    <div
      ref={containerRef}
      className={wrapperClass}
      style={{ perspective: '1600px', backgroundColor: doorColor }}
      role="dialog"
      aria-label="Abertura do convite"
    >
      {/* Interior Light Burst */}
      <div
        ref={lightRef}
        className="pointer-events-none absolute inset-0 opacity-0"
        style={{
          background: `radial-gradient(circle at center, #FFFDF8 0%, ${accent}55 40%, transparent 72%)`,
        }}
      />

      {/* Double Doors / Antique Door / Open Book */}
      {(doc.opening.type === 'double-doors' || doc.opening.type === 'antique-door' || doc.opening.type === 'open-book') && (
        <div className="absolute inset-0 flex" style={{ transformStyle: 'preserve-3d' }}>
          <div
            ref={leftRef}
            className={`relative overflow-hidden h-full ${doc.opening.type === 'double-doors' ? 'w-1/2 border-r' : 'w-full'} flex items-center justify-end`}
            style={{
              backgroundColor: doorColor,
              borderColor: `${accent}44`,
              transformOrigin: 'left center',
              backgroundImage: `linear-gradient(135deg, rgba(255,255,255,0.06) 0%, transparent 50%, rgba(0,0,0,0.4) 100%)`,
            }}
          >
            {coverPhotoUrl && (
              <img
                src={coverPhotoUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/35 to-black/60 pointer-events-none" />
            {/* Classic architectural panel moulding */}
            <div className="absolute inset-6 sm:inset-12 border pointer-events-none" style={{ borderColor: `${accent}48` }} />
            <div className="absolute inset-10 sm:inset-16 border pointer-events-none" style={{ borderColor: `${accent}26` }} />
            {doc.opening.type === 'antique-door' && (
              <div
                className="relative z-10 mr-6 sm:mr-12 w-4 h-12 rounded-full border shadow-lg"
                style={{ backgroundColor: accent, borderColor: '#FFF8E7' }}
              />
            )}
          </div>

          {doc.opening.type === 'double-doors' && (
            <div
              ref={rightRef}
              className="relative overflow-hidden w-1/2 h-full border-l flex items-center justify-start"
              style={{
                backgroundColor: doorColor,
                borderColor: `${accent}44`,
                transformOrigin: 'right center',
                backgroundImage: `linear-gradient(225deg, rgba(255,255,255,0.06) 0%, transparent 50%, rgba(0,0,0,0.4) 100%)`,
              }}
            >
              {coverPhotoUrl && (
                <img
                  src={coverPhotoUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/35 to-black/60 pointer-events-none" />
              <div className="absolute inset-6 sm:inset-12 border pointer-events-none" style={{ borderColor: `${accent}48` }} />
              <div className="absolute inset-10 sm:inset-16 border pointer-events-none" style={{ borderColor: `${accent}26` }} />
            </div>
          )}
        </div>
      )}

      {/* Theater Curtains */}
      {doc.opening.type === 'theater-curtains' && (
        <div className="absolute inset-0 flex">
          <div
            ref={leftRef}
            className="w-1/2 h-full"
            style={{
              background: `repeating-linear-gradient(90deg, #2B0B14 0px, #4A1220 26px, #1D060C 52px)`,
              borderRight: `2px solid ${accent}66`,
            }}
          />
          <div
            ref={rightRef}
            className="w-1/2 h-full"
            style={{
              background: `repeating-linear-gradient(90deg, #1D060C 0px, #4A1220 26px, #2B0B14 52px)`,
              borderLeft: `2px solid ${accent}66`,
            }}
          />
        </div>
      )}

      {/* Wax Envelope / Sliding Letter / Gift Box */}
      {(doc.opening.type === 'wax-envelope' || doc.opening.type === 'sliding-letter' || doc.opening.type === 'gift-box') && (
        <div
          className="absolute inset-0 flex items-center justify-center p-6"
          style={{
            background: `linear-gradient(155deg, ${doc.theme.background} 0%, ${doc.theme.gradientTo || doc.theme.surface} 100%)`,
          }}
        >
          <div className="relative w-full max-w-md aspect-[4/3] rounded-xl shadow-2xl border overflow-visible" style={{ backgroundColor: doc.theme.surface, borderColor: `${accent}55` }}>
            <div
              ref={cardRef}
              className="absolute inset-4 rounded-lg border flex flex-col items-center justify-center p-6 text-center opacity-85 overflow-hidden"
              style={{ backgroundColor: '#FFFFFF', borderColor: `${accent}33` }}
            >
              {coverPhotoUrl && (
                <>
                  <img
                    src={coverPhotoUrl}
                    alt={doc.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-55"
                  />
                  <div className="absolute inset-0 bg-white/55 backdrop-blur-[1px]" />
                </>
              )}
              <p className="relative z-10 text-xs tracking-[0.25em] uppercase" style={{ color: accent }}>
                {doc.opening.headline}
              </p>
              <p className="relative z-10 font-display text-2xl sm:text-3xl mt-2" style={{ color: '#141414' }}>
                {doc.title}
              </p>
            </div>

            <div
              ref={flapRef}
              className="absolute inset-x-0 top-0 h-1/2 rounded-t-xl border-b flex items-end justify-center pb-3"
              style={{
                backgroundColor: doc.opening.type === 'gift-box' ? doorColor : '#F5EFE6',
                borderColor: `${accent}66`,
                transformOrigin: 'top center',
              }}
            >
              {doc.opening.type === 'gift-box' && (
                <div className="w-full h-3" style={{ backgroundColor: accent }} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Light Reveal / Particle Morph / Cinematic Zoom */}
      {(doc.opening.type === 'light-reveal' || doc.opening.type === 'particle-morph' || doc.opening.type === 'cinematic-zoom') && (
        <div
          ref={cardRef}
          className="absolute inset-0 flex items-center justify-center overflow-hidden"
          style={{
            background: `radial-gradient(circle at 50% 45%, ${accent}2E 0%, ${doorColor} 72%)`,
          }}
        >
          {coverPhotoUrl && (
            <>
              <img
                src={coverPhotoUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-[50%_25%] opacity-60 scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/35 to-black/75" />
            </>
          )}
        </div>
      )}

      {/* Interactive Center Seal & CTA */}
      <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 text-center">
        <button
          type="button"
          onClick={triggerOpen}
          disabled={isOpening}
          className="group relative flex flex-col items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-2xl p-4 sm:p-6 transition-transform duration-300 hover:scale-[1.03] active:scale-[0.98]"
        >
          {/* Wax / Metallic Monogram Seal (with prominent cover portrait background) */}
          <span
            className="relative overflow-hidden w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center border-2 shadow-2xl transition-all duration-300 group-hover:shadow-[0_0_40px_rgba(198,167,105,0.45)]"
            style={{
              backgroundColor: doc.opening.type === 'wax-envelope' ? accent : doorColor,
              borderColor: accent,
              color: doc.opening.type === 'wax-envelope' ? '#FFFFFF' : accent,
            }}
          >
            {coverPhotoUrl && doc.opening.type !== 'wax-envelope' && (
              <img
                src={coverPhotoUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-55"
              />
            )}
            <span className="relative z-10 font-display text-2xl sm:text-4xl font-semibold tracking-wider drop-shadow">
              {doc.opening.monogram || 'IS'}
            </span>
          </span>

          <span
            className="mt-4 sm:mt-5 text-[11px] tracking-[0.26em] uppercase font-medium"
            style={{ color: doc.opening.type === 'wax-envelope' || doc.opening.type === 'sliding-letter' ? doc.theme.text : '#E8DFCF' }}
          >
            {doc.opening.headline}
          </span>

          <span
            className="mt-1.5 font-display text-2xl sm:text-4xl max-w-md text-balance leading-tight"
            style={{ color: doc.opening.type === 'wax-envelope' || doc.opening.type === 'sliding-letter' ? doc.theme.text : '#FFFFFF' }}
          >
            {doc.title}
          </span>

          {guestName && (
            <span
              className="mt-2.5 px-3.5 py-1 rounded-md text-xs font-medium border backdrop-blur-sm"
              style={{
                backgroundColor: 'rgba(17,17,17,0.55)',
                borderColor: `${accent}88`,
                color: '#F5EFE6',
              }}
            >
              Para: {guestName}
            </span>
          )}

          <span
            className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-lg text-xs font-semibold tracking-wider uppercase border shadow-lg transition-colors"
            style={{
              backgroundColor: accent,
              borderColor: accent,
              color: '#111111',
            }}
          >
            {isOpening ? 'A abrir experiência...' : doc.opening.ctaLabel}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setDismissed(true);
            onOpened();
          }}
          className="mt-3 text-xs underline underline-offset-4 opacity-75 hover:opacity-100 transition-opacity"
          style={{ color: doc.opening.type === 'wax-envelope' || doc.opening.type === 'sliding-letter' ? doc.theme.secondary : '#D6CFC2' }}
        >
          Saltar abertura
        </button>
      </div>
    </div>
  );
}
