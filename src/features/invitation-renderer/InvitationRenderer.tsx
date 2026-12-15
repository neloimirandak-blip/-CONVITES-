import gsap from 'gsap';
import {
  Calendar,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useRef, useState } from 'react';
import {
  OPENING_NAME_BY_TYPE,
  formatPortugueseDate,
  safeCssUrl,
  type InvitationDocument,
  type InvitationSection,
} from '../../schemas/invitation.ts';
import { apiFetch } from '../../services/api.ts';
import { AmbientOverlay } from './AmbientOverlay.tsx';
import { DecorativeArt } from './DecorativeArt.tsx';
import { OpeningStage } from './OpeningStage.tsx';

export interface GuestPassMeta {
  guestName: string;
  inviteCode: string;
  status: string;
}

interface InvitationRendererProps {
  doc: InvitationDocument;
  slug?: string;
  isPreview?: boolean;
  contained?: boolean;
  invitePassword?: string;
  guestPass?: GuestPassMeta | null;
  onSelectSection?: (sectionId: string) => void;
  selectedSectionId?: string;
}

function BidirectionalSection({
  section,
  themeGradientTo,
  hasTopBleedPhoto,
  isHero,
  opened,
  scrollRoot,
  children,
  isSelected,
  onClick,
}: {
  section: InvitationSection;
  themeGradientTo?: string;
  hasTopBleedPhoto?: boolean;
  isHero?: boolean;
  opened?: boolean;
  scrollRoot?: HTMLElement | null;
  children: React.ReactNode;
  isSelected?: boolean;
  onClick?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isHero || prefersReduced || !section.animation || section.animation.type === 'none') {
      gsap.killTweensOf(el);
      el.style.opacity = '1';
      el.style.transform = 'none';
      el.style.filter = 'none';
      return;
    }

    if (!opened) {
      return;
    }

    const anim = section.animation;
    const dur = Math.max(0.25, ((anim.durationMs || 850) / 1000) / Math.max(0.4, anim.speed || 1));
    const intensity = anim.intensity || 1;
    const delay = (anim.delayMs || 0) / 1000;

    const getHiddenVars = (): gsap.TweenVars => {
      switch (anim.type) {
        case 'fade-down':
          return { opacity: 0, y: -34 * intensity };
        case 'zoom-in':
          return { opacity: 0, scale: 0.92 };
        case 'zoom-out':
          return { opacity: 0, scale: 1.08 };
        case 'parallax-3d':
          return { opacity: 0.25, y: 46 * intensity, rotateX: 4 };
        case 'blur-reveal':
          return { opacity: 0, filter: 'blur(10px)', y: 18 };
        case 'word-reveal':
        case 'progressive-image':
        case 'depth-shift':
        case 'fade-up':
        default:
          return { opacity: 0, y: 36 * intensity };
      }
    };

    const visibleVars: gsap.TweenVars = {
      opacity: 1,
      y: 0,
      x: 0,
      scale: 1,
      rotateX: 0,
      filter: 'blur(0px)',
      duration: dur,
      delay,
      ease: 'power3.out',
      overwrite: 'auto',
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            gsap.to(el, visibleVars);
          } else if (anim.bidirectional && anim.exitEffect !== 'none') {
            gsap.to(el, {
              ...getHiddenVars(),
              duration: Math.max(0.2, dur * 0.55),
              ease: 'power2.inOut',
              overwrite: 'auto',
            });
          }
        }
      },
      { root: scrollRoot || null, threshold: 0.14, rootMargin: '0px 0px -40px 0px' },
    );

    gsap.set(el, getHiddenVars());
    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [section.animation, isHero, opened, scrollRoot]);

  const paddingClass = hasTopBleedPhoto
    ? 'pt-0 pb-14 px-0'
    : section.paddingY === 'compact'
      ? 'py-10 px-6'
      : section.paddingY === 'airy'
        ? 'py-20 px-6'
        : 'py-14 px-6';

  const angle = section.gradientAngle ?? 155;
  const gradTo = section.gradientTo || themeGradientTo || section.backgroundColor;
  const gradVia = section.gradientVia;
  const safeBgMedia = safeCssUrl(section.backgroundMediaUrl);

  const bgStyle: React.CSSProperties =
    section.backgroundType === 'gradient'
      ? {
          background: gradVia
            ? `linear-gradient(${angle}deg, ${section.backgroundColor} 0%, ${gradVia} 50%, ${gradTo} 100%)`
            : `linear-gradient(${angle}deg, ${section.backgroundColor} 0%, ${gradTo} 100%)`,
        }
      : section.backgroundType === 'image' && safeBgMedia
        ? {
            backgroundImage: `linear-gradient(rgba(12,10,8,0.45), rgba(12,10,8,0.65)), url(${safeBgMedia})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }
        : { backgroundColor: section.backgroundColor };

  return (
    <section
      ref={ref}
      id={section.id}
      onClick={onClick}
      data-cinematic-animated="true"
      style={{
        ...bgStyle,
        color: section.backgroundType === 'image' && safeBgMedia ? '#FFFFFF' : section.textColor,
      }}
      className={`relative transition-shadow ${paddingClass} ${
        onClick ? 'cursor-pointer hover:ring-2 hover:ring-[#C6A769]/50' : ''
      } ${isSelected ? 'ring-2 ring-[#C6A769]' : ''}`}
    >
      <div className={hasTopBleedPhoto ? 'w-full' : 'max-w-2xl mx-auto'}>{children}</div>
    </section>
  );
}

function resolveCountdownTarget(doc: InvitationDocument, section: InvitationSection): string {
  const rawDate = doc.eventDetails?.eventDate?.trim() || '';
  const rawTime = doc.eventDetails?.ceremonyTime?.trim() || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const cleanTime = /^\d{2}:\d{2}/.test(rawTime) ? rawTime.slice(0, 5) : '17:00';
    return `${rawDate}T${cleanTime}:00`;
  }
  if (typeof section.data?.targetDate === 'string' && section.data.targetDate.trim()) {
    return section.data.targetDate.trim();
  }
  return '2026-09-19T17:00:00';
}

function normalizeSectionForDisplay(doc: InvitationDocument, section: InvitationSection): InvitationSection {
  const venue = doc.eventDetails?.ceremonyVenue?.trim() || '';
  let { title, subtitle, body } = section;

  if (section.type === 'hero' && subtitle && /^save the date/i.test(subtitle)) {
    subtitle = subtitle.replace(/^save the date/i, 'Guarde Esta Data');
  }
  if (section.type === 'program' && title === 'Programa do Evento') {
    title = 'Programa do Horário';
  }
  if (section.type === 'dress-code' && title === 'Dress Code & Presentes') {
    title = 'Código de Vestuário & Presentes';
  }
  if (section.type === 'rsvp' && subtitle && /^rsvp online/i.test(subtitle)) {
    subtitle = subtitle.replace(/^rsvp online/i, 'Confirmação Online');
  }
  if (section.type === 'gallery') {
    if (title === 'Galeria Visual') {
      title = 'Fotos do Local do Evento';
    }
    if (!subtitle || /^momentos de\b/i.test(subtitle.trim())) {
      subtitle = venue ? `Espaço da Celebração · ${venue}` : 'Local do Evento';
    }
    if (
      !body ||
      /adicione ou substitua fotografias da sua biblioteca multimédia/i.test(body)
    ) {
      body = 'Conheça os ambientes e detalhes do espaço preparado para receber este momento especial.';
    }
  }

  if (title === section.title && subtitle === section.subtitle && body === section.body) {
    return section;
  }
  return { ...section, title, subtitle, body };
}

function CountdownBlock({ targetDate, accent }: { targetDate: string; accent: string }) {
  const [remaining, setRemaining] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, reached: false });

  useEffect(() => {
    const compute = () => {
      const target = new Date(targetDate).getTime();
      const targetMs = Number.isNaN(target) ? Date.now() + 86400000 * 30 : target;
      const diff = targetMs - Date.now();
      if (diff <= 0) {
        setRemaining({ days: 0, hours: 0, minutes: 0, seconds: 0, reached: true });
        return;
      }
      setRemaining({
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((diff / (1000 * 60)) % 60),
        seconds: Math.floor((diff / 1000) % 60),
        reached: false,
      });
    };
    compute();
    const timer = setInterval(compute, 1000);
    return () => clearInterval(timer);
  }, [targetDate]);

  const units = [
    { label: 'Dias', val: remaining.days },
    { label: 'Horas', val: remaining.hours },
    { label: 'Min', val: remaining.minutes },
    { label: 'Seg', val: remaining.seconds },
  ];

  return (
    <div className="mt-6 space-y-3">
      <div className="grid grid-cols-4 gap-3 sm:gap-4 max-w-md mx-auto">
        {units.map((u) => (
          <div
            key={u.label}
            className="rounded-xl border py-4 px-2 text-center"
            style={{ borderColor: `${accent}44`, backgroundColor: 'rgba(255,255,255,0.45)' }}
          >
            <div className="font-mono-tabular text-2xl sm:text-3xl font-semibold">
              {String(u.val).padStart(2, '0')}
            </div>
            <div className="text-[11px] uppercase tracking-widest opacity-70 mt-1">{u.label}</div>
          </div>
        ))}
      </div>
      {remaining.reached && (
        <p className="text-xs font-semibold uppercase tracking-[0.2em]" style={{ color: accent }}>
          Chegou o grande dia!
        </p>
      )}
    </div>
  );
}

export function InvitationRenderer({
  doc,
  slug,
  isPreview = false,
  contained = false,
  invitePassword,
  guestPass = null,
  onSelectSection,
  selectedSectionId,
}: InvitationRendererProps) {
  const [opened, setOpened] = useState(isPreview);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [guestQrDataUrl, setGuestQrDataUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // RSVP state
  const [rsvpName, setRsvpName] = useState(guestPass?.guestName || '');
  const [rsvpEmail, setRsvpEmail] = useState('');
  const [rsvpPhone, setRsvpPhone] = useState('');
  const [rsvpAttendance, setRsvpAttendance] = useState<'confirmed' | 'declined' | 'maybe'>('confirmed');
  const [rsvpCompanions, setRsvpCompanions] = useState(0);
  const [rsvpNotes, setRsvpNotes] = useState('');
  const [rsvpSubmitting, setRsvpSubmitting] = useState(false);
  const [rsvpDone, setRsvpDone] = useState<string | null>(null);
  const [rsvpError, setRsvpError] = useState<string | null>(null);

  useEffect(() => {
    if (!guestPass) {
      setGuestQrDataUrl(null);
      return;
    }
    setRsvpName((prev) => prev || guestPass.guestName);
    const qrPayload = slug
      ? `${window.location.origin}/i/${encodeURIComponent(slug)}?convidado=${encodeURIComponent(
          guestPass.guestName,
        )}&c=${encodeURIComponent(guestPass.inviteCode)}`
      : `${guestPass.guestName} (${guestPass.inviteCode})`;
    QRCode.toDataURL(qrPayload, {
      width: 260,
      margin: 2,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((url) => setGuestQrDataUrl(url))
      .catch(() => setGuestQrDataUrl(null));
  }, [guestPass, slug]);

  const safeMusicUrl = safeCssUrl(doc.ambient.musicUrl);

  // Lock page scrolling on public view while closed and always reset to top when opened
  useEffect(() => {
    if (!contained) {
      if (!opened) {
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.scrollTo({ top: 0, behavior: 'auto' });
        return () => {
          document.body.style.overflow = prevOverflow;
        };
      }
    }
  }, [contained, opened]);

  useEffect(() => {
    if (opened) {
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
      if (!contained) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      const rafId = requestAnimationFrame(() => {
        if (containerRef.current) containerRef.current.scrollTop = 0;
        if (!contained) window.scrollTo({ top: 0, behavior: 'auto' });
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [opened, contained]);

  const handleOpened = () => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
    if (!contained) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setOpened(true);
    if (doc.ambient.musicEnabled && safeMusicUrl && audioRef.current) {
      audioRef.current
        .play()
        .then(() => setMusicPlaying(true))
        .catch(() => setMusicPlaying(false));
    }
  };

  const toggleMusic = () => {
    if (!audioRef.current) return;
    if (musicPlaying) {
      audioRef.current.pause();
      setMusicPlaying(false);
    } else {
      audioRef.current
        .play()
        .then(() => setMusicPlaying(true))
        .catch(() => setMusicPlaying(false));
    }
  };

  const submitRsvp = async (e: React.FormEvent) => {
    e.preventDefault();
    setRsvpError(null);
    if (isPreview || !slug) {
      setRsvpDone('Pré-visualização: confirmação simulada com sucesso.');
      return;
    }
    setRsvpSubmitting(true);
    try {
      const res = await apiFetch<{ status: string }>(`/api/public/invitations/${slug}/rsvp`, {
        method: 'POST',
        headers: invitePassword ? { 'X-Invite-Password': invitePassword } : undefined,
        body: JSON.stringify({
          guestName: rsvpName,
          guestEmail: rsvpEmail,
          guestPhone: rsvpPhone,
          attendance: rsvpAttendance,
          companionsCount: Number(rsvpCompanions),
          message: rsvpNotes,
          inviteCode: guestPass?.inviteCode,
        }),
      });
      setRsvpDone(`Obrigado! Estado registado: ${res.status}.`);
      setRsvpName('');
      setRsvpNotes('');
    } catch (err) {
      setRsvpError(err instanceof Error ? err.message : 'Não foi possível enviar a confirmação.');
    } finally {
      setRsvpSubmitting(false);
    }
  };

  const visibleSections = doc.sections.filter((s) => (isPreview ? true : s.visible));
  const rootClassName = !opened
    ? contained
      ? 'relative h-full w-full overflow-hidden'
      : 'relative h-screen w-full overflow-hidden'
    : contained
      ? 'relative h-full w-full overflow-y-auto overflow-x-hidden'
      : 'relative min-h-screen w-full overflow-x-hidden';

  return (
    <div
      ref={containerRef}
      className={rootClassName}
      style={{ backgroundColor: doc.theme.background, color: doc.theme.text }}
    >
      {!opened && (
        <OpeningStage
          doc={doc}
          onOpened={handleOpened}
          contained={contained}
          guestName={guestPass?.guestName}
        />
      )}

      {opened && (
        <AmbientOverlay
          effect={doc.ambient.effect}
          intensity={doc.ambient.intensity}
          accentColor={doc.theme.accent}
        />
      )}

      {doc.ambient.musicEnabled && safeMusicUrl && (
        <>
          <audio ref={audioRef} src={safeMusicUrl} loop preload="none" />
          <button
            type="button"
            onClick={toggleMusic}
            className="fixed bottom-4 right-4 z-30 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full shadow-lg border text-xs font-medium backdrop-blur-md transition-transform hover:scale-105"
            style={{
              backgroundColor: `${doc.theme.surface}E6`,
              borderColor: `${doc.theme.accent}55`,
              color: doc.theme.text,
            }}
            aria-label={musicPlaying ? 'Pausar música ambiente' : 'Reproduzir música ambiente'}
          >
            {musicPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{doc.ambient.musicTitle || 'Música'}</span>
            {musicPlaying ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 opacity-60" />}
          </button>
        </>
      )}

      {/* Large Diagonal Watermark Overlay when active */}
      {opened && doc.showWatermark && (
        <div
          aria-hidden="true"
          className={`${
            contained ? 'sticky top-0 h-0 overflow-visible' : 'fixed inset-0'
          } pointer-events-none select-none z-30 flex items-center justify-center`}
        >
          <div
            className={`${
              contained ? 'mt-56' : ''
            } -rotate-18 text-center px-6 py-3 border-2 rounded-2xl backdrop-blur-[1px]`}
            style={{
              borderColor: `${doc.theme.accent}45`,
              backgroundColor: 'rgba(255,255,255,0.12)',
            }}
          >
            <p
              className="font-display text-4xl sm:text-6xl font-bold uppercase tracking-[0.22em] leading-none"
              style={{ color: doc.theme.accent, opacity: 0.34 }}
            >
              INVITTA STUDIO
            </p>
            <p
              className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.36em] mt-1.5"
              style={{ color: doc.theme.text, opacity: 0.38 }}
            >
              MARCA DE ÁGUA · CONVITE DIGITAL
            </p>
          </div>
        </div>
      )}

      {/* Replay Opening Trigger in Preview / Wizard Mode */}
      {(isPreview || contained) && opened && (
        <div className="sticky top-2 z-30 flex justify-center pointer-events-none h-0 overflow-visible">
          <button
            type="button"
            onClick={() => {
              if (containerRef.current) containerRef.current.scrollTop = 0;
              setOpened(false);
            }}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium shadow-md border bg-white/95 text-[#111111] border-[#E5E0D5] hover:bg-[#FAF7F2] h-8"
          >
            <Sparkles className="w-3 h-3 text-[#C6A769]" />
            <span>Rever Abertura ({OPENING_NAME_BY_TYPE[doc.opening.type] || doc.opening.type})</span>
          </button>
        </div>
      )}

      <div className="relative z-20">
        {visibleSections.map((rawSection, idx) => {
          const section = normalizeSectionForDisplay(doc, rawSection);
          const alignClass =
            section.textAlign === 'left' ? 'text-left' : section.textAlign === 'right' ? 'text-right' : 'text-center';
          const titleSizeClass =
            section.fontSize === 'xl'
              ? 'text-4xl sm:text-6xl'
              : section.fontSize === 'lg'
                ? 'text-3xl sm:text-4xl'
                : 'text-2xl sm:text-3xl';
          const fontStyle =
            section.fontFamily === 'Cormorant Garamond' ? 'font-display' : 'font-sans';

          const elements = section.elements || [];
          const topElements = elements.filter((el) => el.position === 'top');
          const bottomElements = elements.filter((el) => el.position !== 'top');

          const sectionPhotoUrl = safeCssUrl(
            section.backgroundMediaUrl ||
              (typeof section.data?.photoUrl === 'string' ? section.data.photoUrl : ''),
          );
          const photoStyle = section.photoStyle || 'fade-bottom';
          const showInlinePhoto = Boolean(sectionPhotoUrl) && section.backgroundType !== 'image';
          const hasTopBleedPhoto =
            showInlinePhoto &&
            section.type === 'hero' &&
            (photoStyle === 'fade-bottom' || photoStyle === 'full-cinematic');

          const quickActionTargets = [
            { id: 'sec-location', label: 'Local', icon: MapPin },
            { id: 'sec-rsvp', label: 'Confirmar', icon: Check },
            { id: 'sec-program', label: 'Programa', icon: Clock },
            { id: 'sec-contacts', label: 'Contacto', icon: MessageCircle },
          ].filter((item) => visibleSections.some((vs) => vs.id === item.id || vs.type === item.id.replace('sec-', '')));

          const scrollToSection = (e: React.MouseEvent, targetKey: string) => {
            e.stopPropagation();
            const target = visibleSections.find(
              (vs) => vs.id === targetKey || vs.type === targetKey.replace('sec-', ''),
            );
            if (!target) return;
            const node = document.getElementById(target.id);
            if (node) {
              node.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          };

          const renderPhoto = () => {
            if (!showInlinePhoto || !sectionPhotoUrl) return null;

            if (photoStyle === 'fade-bottom' || photoStyle === 'full-cinematic') {
              const bleedClass = hasTopBleedPhoto
                ? 'relative w-full h-[390px] sm:h-[490px] overflow-hidden'
                : 'relative mx-auto max-w-md h-80 sm:h-96 rounded-2xl overflow-hidden mb-6 shadow-xl';
              return (
                <div className={bleedClass}>
                  <img
                    src={sectionPhotoUrl}
                    alt={section.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[50%_22%]"
                  />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        photoStyle === 'fade-bottom'
                          ? `linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 56%, ${section.backgroundColor}BA 84%, ${section.backgroundColor} 100%)`
                          : `linear-gradient(to bottom, rgba(0,0,0,0) 0%, transparent 55%, ${section.backgroundColor}C8 88%, ${section.backgroundColor} 100%)`,
                    }}
                  />
                </div>
              );
            }

            if (photoStyle === 'framed-gold') {
              return (
                <div className="relative mx-auto max-w-lg rounded-2xl overflow-hidden shadow-2xl mb-7">
                  <img
                    src={sectionPhotoUrl}
                    alt={section.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-[350px] sm:h-[430px] object-cover object-[50%_22%]"
                  />
                  <div
                    className="absolute inset-3 border-2 pointer-events-none rounded-xl"
                    style={{ borderColor: `${section.accentColor}CC` }}
                  />
                  <div
                    className="absolute inset-x-0 bottom-0 h-16 pointer-events-none"
                    style={{
                      background: `linear-gradient(to top, ${section.backgroundColor}CC 0%, transparent 100%)`,
                    }}
                  />
                </div>
              );
            }

            if (photoStyle === 'polaroid') {
              return (
                <div className="mx-auto max-w-[300px] sm:max-w-[330px] bg-white p-3.5 pb-8 shadow-2xl rounded-sm -rotate-1 hover:rotate-0 transition-transform duration-500 mb-7 border border-neutral-200/90">
                  <div className="aspect-[4/4.2] overflow-hidden bg-neutral-100">
                    <img
                      src={sectionPhotoUrl}
                      alt={section.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-[50%_22%]"
                    />
                  </div>
                  <p className="mt-3.5 font-display text-lg italic text-[#2B2620] text-center">
                    {doc.opening.monogram ? `${doc.opening.monogram} · ` : ''}
                    {section.title}
                  </p>
                </div>
              );
            }

            if (photoStyle === 'oval-editorial') {
              return (
                <div
                  className="mx-auto w-64 h-80 sm:w-72 sm:h-96 rounded-t-full rounded-b-3xl overflow-hidden border-2 p-1.5 shadow-2xl mb-7"
                  style={{ borderColor: section.accentColor, backgroundColor: `${section.accentColor}15` }}
                >
                  <img
                    src={sectionPhotoUrl}
                    alt={section.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[50%_22%] rounded-t-full rounded-b-2xl"
                  />
                </div>
              );
            }

            return null;
          };

          return (
            <BidirectionalSection
              key={section.id}
              section={section}
              themeGradientTo={doc.theme.gradientTo}
              hasTopBleedPhoto={hasTopBleedPhoto}
              isHero={idx === 0 || section.type === 'hero'}
              opened={opened}
              scrollRoot={contained ? containerRef.current : null}
              isSelected={selectedSectionId === section.id}
              onClick={onSelectSection ? () => onSelectSection(section.id) : undefined}
            >
              {hasTopBleedPhoto && renderPhoto()}

              <div
                className={`${alignClass} ${!section.visible ? 'opacity-45' : ''} ${
                  hasTopBleedPhoto ? 'max-w-2xl mx-auto px-6 -mt-6 relative z-10' : ''
                }`}
              >
                {!hasTopBleedPhoto && renderPhoto()}

                {topElements.map((el) => (
                  <div key={el.id} className="mb-4">
                    <DecorativeArt element={el} />
                  </div>
                ))}

                {section.subtitle && (
                  <p
                    className="text-xs tracking-[0.22em] uppercase font-medium mb-2"
                    style={{ color: section.accentColor }}
                  >
                    {section.subtitle}
                  </p>
                )}

                <h2 className={`${fontStyle} ${titleSizeClass} font-semibold tracking-tight text-balance`}>
                  {section.title}
                </h2>

                {section.body && (
                  <p className="mt-4 text-sm sm:text-base leading-relaxed opacity-85 whitespace-pre-line">
                    {section.body}
                  </p>
                )}

                {/* Quick Circular Action Buttons on Hero (inspired by Olive & XV Anos models) */}
                {section.type === 'hero' && quickActionTargets.length > 0 && (
                  <div className="mt-7 flex flex-wrap items-center justify-center gap-4 sm:gap-5">
                    {quickActionTargets.map((act) => {
                      const Icon = act.icon;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={(e) => scrollToSection(e, act.id)}
                          className="group flex flex-col items-center gap-1.5 focus:outline-none"
                        >
                          <span
                            className="w-11 h-11 rounded-full flex items-center justify-center border shadow-sm transition-transform duration-200 group-hover:-translate-y-0.5"
                            style={{
                              backgroundColor: section.accentColor,
                              borderColor: `${section.accentColor}`,
                              color: '#111111',
                            }}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="text-[10px] uppercase tracking-[0.16em] font-medium opacity-80 group-hover:opacity-100">
                            {act.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Section-Specific Modules */}
                {section.type === 'countdown' && (
                  <CountdownBlock
                    targetDate={resolveCountdownTarget(doc, section)}
                    accent={section.accentColor}
                  />
                )}

                {section.type === 'date' && (
                  <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-6 px-6 py-4 rounded-xl border" style={{ borderColor: `${section.accentColor}44` }}>
                    <div className="flex items-center gap-2 text-sm">
                      <Calendar className="w-4 h-4" style={{ color: section.accentColor }} />
                      <span className="font-mono-tabular">
                        {formatPortugueseDate(doc.eventDetails.eventDate) || '19 de Setembro de 2026'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <Clock className="w-4 h-4" style={{ color: section.accentColor }} />
                      <span className="font-mono-tabular">{doc.eventDetails.ceremonyTime || '17:00'}</span>
                    </div>
                  </div>
                )}

                {section.type === 'program' && Array.isArray(section.data?.items) && (
                  <div className="mt-6 space-y-3 text-left max-w-lg mx-auto">
                    {(section.data.items as Array<{ time: string; title: string }>).map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-baseline gap-4 p-3.5 rounded-xl border"
                        style={{ borderColor: `${section.accentColor}33`, backgroundColor: 'rgba(255,255,255,0.35)' }}
                      >
                        <span className="font-mono-tabular text-xs font-semibold shrink-0" style={{ color: section.accentColor }}>
                          {item.time}
                        </span>
                        <span className="text-sm font-medium">{item.title}</span>
                      </div>
                    ))}
                  </div>
                )}

                {section.type === 'location' && (
                  <div className="mt-6 space-y-4">
                    <div
                      className="rounded-xl border p-6 flex flex-col items-center justify-center gap-3"
                      style={{ borderColor: `${section.accentColor}44`, backgroundColor: 'rgba(0,0,0,0.03)' }}
                    >
                      <MapPin className="w-6 h-6" style={{ color: section.accentColor }} />
                      <p className="text-sm font-medium">
                        {String(section.data?.address || doc.eventDetails.ceremonyVenue || section.subtitle)}
                      </p>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          String(section.data?.address || doc.eventDetails.ceremonyVenue || section.subtitle),
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
                        style={{ backgroundColor: section.accentColor, color: '#111111' }}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Abrir Direcções no Mapa</span>
                      </a>
                    </div>
                  </div>
                )}

                {section.type === 'gallery' && (
                  <div className="mt-6">
                    {Array.isArray(section.data?.images) && (section.data.images as string[]).length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {(section.data.images as string[]).map((rawUrl, gIdx) => {
                          const url = safeCssUrl(rawUrl);
                          if (!url) return null;
                          return (
                            <button
                              key={gIdx}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxUrl(url);
                              }}
                              className="aspect-square rounded-xl overflow-hidden border group"
                              style={{ borderColor: `${section.accentColor}33` }}
                            >
                              <img
                                src={url}
                                alt={`Fotografia ${gIdx + 1}`}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                              />
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        className="rounded-xl border border-dashed py-8 px-4 text-xs opacity-65"
                        style={{ borderColor: `${section.accentColor}55` }}
                      >
                        Espaço reservado para fotografias do local do evento.
                      </div>
                    )}
                  </div>
                )}

                {Boolean(safeCssUrl(section.data?.videoUrl)) && (
                  <div className="mt-6 rounded-xl overflow-hidden border" style={{ borderColor: `${section.accentColor}44` }}>
                    <video
                      src={safeCssUrl(section.data.videoUrl)}
                      controls
                      preload="metadata"
                      className="w-full max-h-[380px] object-cover"
                    />
                  </div>
                )}

                {section.type === 'rsvp' && (
                  <form
                    onSubmit={submitRsvp}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-6 text-left max-w-md mx-auto p-6 rounded-2xl border space-y-4"
                    style={{ borderColor: `${section.accentColor}44`, backgroundColor: 'rgba(255,255,255,0.65)' }}
                  >
                    {rsvpDone ? (
                      <div className="py-4 text-center space-y-2">
                        <div className="w-10 h-10 rounded-full mx-auto flex items-center justify-center bg-emerald-600 text-white">
                          <Check className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-medium text-[#111111]">{rsvpDone}</p>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-xs font-medium text-[#333333] mb-1">Nome completo</label>
                          <input
                            type="text"
                            required
                            value={rsvpName}
                            onChange={(e) => setRsvpName(e.target.value)}
                            placeholder="O seu nome"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#C6A769]"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-[#333333] mb-1">Presença</label>
                            <select
                              value={rsvpAttendance}
                              onChange={(e) => setRsvpAttendance(e.target.value as 'confirmed' | 'declined' | 'maybe')}
                              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111]"
                            >
                              <option value="confirmed">Confirmo presença</option>
                              <option value="maybe">Talvez</option>
                              <option value="declined">Não poderei ir</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-[#333333] mb-1">Acompanhantes</label>
                            <input
                              type="number"
                              min={0}
                              max={15}
                              value={rsvpCompanions}
                              onChange={(e) => setRsvpCompanions(Number(e.target.value))}
                              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111]"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="email"
                            value={rsvpEmail}
                            onChange={(e) => setRsvpEmail(e.target.value)}
                            placeholder="E-mail (opcional)"
                            className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111]"
                          />
                          <input
                            type="tel"
                            value={rsvpPhone}
                            onChange={(e) => setRsvpPhone(e.target.value)}
                            placeholder="Telefone / WhatsApp"
                            className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={rsvpNotes}
                          onChange={(e) => setRsvpNotes(e.target.value)}
                          placeholder="Observações ou restrições alimentares..."
                          className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#DCD6CA] bg-white text-[#111111]"
                        />
                        {rsvpError && <p className="text-xs text-red-700">{rsvpError}</p>}
                        <button
                          type="submit"
                          disabled={rsvpSubmitting}
                          className="w-full py-3 rounded-lg text-xs font-semibold uppercase tracking-wider transition-opacity hover:opacity-90"
                          style={{ backgroundColor: section.accentColor, color: '#111111' }}
                        >
                          {rsvpSubmitting ? 'A enviar...' : 'Confirmar Presença'}
                        </button>
                      </>
                    )}
                  </form>
                )}

                {section.type === 'contacts' && (
                  <div className="mt-6 space-y-5">
                    {guestPass && guestQrDataUrl && (
                      <div
                        className="mx-auto max-w-xs rounded-2xl border p-5 bg-white/95 text-[#111111] shadow-md space-y-3"
                        style={{ borderColor: `${section.accentColor}66` }}
                      >
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                          <ShieldCheck className="w-4 h-4" />
                          <span>Passe QR de Acesso</span>
                        </div>
                        <img
                          src={guestQrDataUrl}
                          alt={`QR Code de ${guestPass.guestName}`}
                          className="w-40 h-40 mx-auto p-1.5 border border-neutral-200 rounded-xl object-contain bg-white"
                        />
                        <div>
                          <p className="font-display text-xl font-semibold text-[#111111]">
                            {guestPass.guestName}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-neutral-500 mt-0.5">
                            {guestPass.inviteCode}
                          </p>
                        </div>
                        <p className="text-[11px] text-neutral-500">
                          Apresente este código QR na entrada do evento para verificação.
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <a
                        href={`https://wa.me/${String(section.data?.whatsapp || doc.eventDetails.whatsapp || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                          `Olá! Recebi o convite "${doc.title}" e gostaria de falar com a organização.`,
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#111111] text-white hover:bg-[#222222]"
                      >
                        <MessageCircle className="w-4 h-4 text-[#C6A769]" />
                        <span>Contactar via WhatsApp</span>
                      </a>
                    </div>
                  </div>
                )}

                {bottomElements.map((el) => (
                  <div key={el.id} className="mt-6">
                    <DecorativeArt element={el} />
                  </div>
                ))}
              </div>
            </BidirectionalSection>
          );
        })}

        {doc.showWatermark && (
          <footer
            className="py-14 px-6 text-center border-t-2 select-none"
            style={{
              borderColor: `${doc.theme.accent}55`,
              backgroundColor: doc.theme.background,
              color: doc.theme.text,
            }}
          >
            <p className="text-xs uppercase tracking-[0.35em] opacity-70 mb-2">
              Convite Digital Criado Com
            </p>
            <p
              className="font-display text-4xl sm:text-6xl font-bold tracking-[0.2em] uppercase leading-tight"
              style={{ color: doc.theme.accent }}
            >
              INVITTA STUDIO
            </p>
          </footer>
        )}
      </div>

      {/* Gallery Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
            onClick={() => setLightboxUrl(null)}
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Ampliação"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
