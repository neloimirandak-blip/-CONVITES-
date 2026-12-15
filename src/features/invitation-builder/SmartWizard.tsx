import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Eye,
  Image as ImageIcon,
  Monitor,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  AMBIENT_EFFECT_LABELS,
  EVENT_CATEGORIES,
  OPENING_CATALOG,
  OPENING_NAME_BY_TYPE,
  PHOTO_STYLES,
  PHOTO_STYLE_LABELS,
  SCROLL_ANIMATIONS,
  SCROLL_ANIMATION_LABELS,
  THEME_PRESETS,
  buildDefaultInvitation,
  getPrimaryNameKey,
  type AmbientEffectType,
  type InvitationDocument,
  type OpeningType,
  type PhotoStyle,
  type ProgramItem,
  type ScrollAnimationType,
} from '../../schemas/invitation.ts';
import { apiFetch } from '../../services/api.ts';
import { useAuth } from '../authentication/AuthContext.tsx';
import { InvitationRenderer } from '../invitation-renderer/InvitationRenderer.tsx';
import { GuestSharePanel } from './GuestSharePanel.tsx';

interface TemplateItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  style_tag: string;
  opening_type: OpeningType;
  is_premium: number;
  category_slug: string;
  category_name: string;
  preview_accent: string;
  palette_json?: string;
  schema_json: string;
}

interface SmartWizardProps {
  initialTemplateId?: string | null;
  onCreated: (projectId: string, openEditor: boolean) => void;
  onCancel: () => void;
}

const STEP_TITLES = [
  'Escolher categoria',
  'Escolher modelo',
  'Inserir informações e fotos',
  'Escolher abertura',
  'Personalizar animações',
  'Personalizar tema e degradês',
  'Pré-visualização completa',
  'Guardar e publicar',
];

function defaultProgramForCategory(catSlug: string, baseTime = '17:00'): ProgramItem[] {
  if (catSlug === 'defesas-academicas') {
    return [
      { time: baseTime || '14:30', title: 'Abertura da Sessão pelo Presidente do Júri' },
      { time: '15:00', title: 'Apresentação Oral do Candidato (25 min)' },
      { time: '15:30', title: 'Arguição e Debate Académico' },
      { time: '16:30', title: 'Deliberação e Proclamação dos Resultados' },
    ];
  }
  return [
    { time: baseTime || '17:00', title: 'Recepção de Boas-Vindas' },
    { time: '18:00', title: 'Momento Principal & Brinde' },
    { time: '20:00', title: 'Jantar de Celebração' },
    { time: '22:30', title: 'Música e Festa' },
  ];
}

function parsePaletteMeta(tpl: TemplateItem): {
  background: string;
  gradientTo: string;
  text: string;
  accent: string;
  previewImageUrl?: string;
} {
  try {
    const raw = JSON.parse(tpl.palette_json || '{}') as Record<string, string>;
    return {
      background: raw.background || '#1C1917',
      gradientTo: raw.gradientTo || '#2E2620',
      text: raw.text || '#FFFFFF',
      accent: raw.accent || tpl.preview_accent || '#C6A769',
      previewImageUrl: raw.previewImageUrl,
    };
  } catch {
    return {
      background: '#1C1917',
      gradientTo: '#2E2620',
      text: '#FFFFFF',
      accent: tpl.preview_accent || '#C6A769',
    };
  }
}

export function SmartWizard({ initialTemplateId, onCreated, onCancel }: SmartWizardProps) {
  const { user } = useAuth();
  const isPaidUser = Boolean(
    user?.plan &&
      (user.plan.remove_watermark ||
        Number(user.plan.price_monthly || 0) > 0 ||
        (user.plan.slug && user.plan.slug !== 'free')),
  );
  const [step, setStep] = useState(1);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('casamentos');
  const [templateScope, setTemplateScope] = useState<'category' | 'all'>('category');
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateItem | null>(null);
  const [formDetails, setFormDetails] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [heroPhotoUrl, setHeroPhotoUrl] = useState('');
  const [photoStyle, setPhotoStyle] = useState<PhotoStyle>('fade-bottom');
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [programItems, setProgramItems] = useState<ProgramItem[]>(() => defaultProgramForCategory('casamentos', '16:00'));
  const [programManuallyEdited, setProgramManuallyEdited] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [selectedOpening, setSelectedOpening] = useState<OpeningType>('double-doors');
  const [scrollAnim, setScrollAnim] = useState<ScrollAnimationType>('fade-up');
  const [ambientEffect, setAmbientEffect] = useState<AmbientEffectType>('gold-particles');
  const [animSpeed, setAnimSpeed] = useState<number>(1);
  const [themeId, setThemeId] = useState<string>('champagne-ivory');
  const [customMessage, setCustomMessage] = useState('');
  const [previewDoc, setPreviewDoc] = useState<InvitationDocument | null>(null);
  const [step3PreviewOpen, setStep3PreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [customSlug, setCustomSlug] = useState('');
  const [publishImmediately, setPublishImmediately] = useState(true);
  const [publishedProject, setPublishedProject] = useState<{ id: string; slug: string; title: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const userEditedFieldsRef = useRef<Set<string>>(new Set());

  const applyTemplateDefaults = (tpl: TemplateItem) => {
    setSelectedTemplate(tpl);
    setSelectedCategory(tpl.category_slug);
    setSelectedOpening(tpl.opening_type);
    try {
      const parsed = JSON.parse(tpl.schema_json) as InvitationDocument;
      if (parsed.theme?.id) setThemeId(parsed.theme.id);
      if (parsed.ambient?.effect) setAmbientEffect(parsed.ambient.effect);
      const heroSec = parsed.sections?.[0];
      const img = heroSec?.backgroundMediaUrl || parsed.opening?.coverPhotoUrl || '';
      if (img) setHeroPhotoUrl(img);
      if (heroSec?.photoStyle) setPhotoStyle(heroSec.photoStyle);
      const galSec = parsed.sections?.find((s) => s.type === 'gallery');
      if (Array.isArray(galSec?.data?.images)) {
        setGalleryUrls(galSec.data.images as string[]);
      }
      const progSec = parsed.sections?.find((s) => s.type === 'program');
      if (!programManuallyEdited) {
        if (Array.isArray(progSec?.data?.items) && progSec.data.items.length > 0) {
          setProgramItems(progSec.data.items as ProgramItem[]);
        } else {
          setProgramItems(defaultProgramForCategory(tpl.category_slug, parsed.eventDetails?.ceremonyTime));
        }
      }
      if (!titleManuallyEdited && parsed.title) {
        setTitle(parsed.title);
      }
      if (parsed.eventDetails) {
        setFormDetails((prev) => {
          const next = { ...parsed.eventDetails };
          for (const key of userEditedFieldsRef.current) {
            if (prev[key] !== undefined) {
              next[key] = prev[key];
            }
          }
          return next;
        });
      }
    } catch {
      // ignore invalid template json
    }
  };

  useEffect(() => {
    apiFetch<{ templates: TemplateItem[] }>('/api/public/templates')
      .then((res) => {
        setTemplates(res.templates || []);
        if (initialTemplateId) {
          const found = res.templates.find((t) => t.id === initialTemplateId);
          if (found) {
            applyTemplateDefaults(found);
            setStep(3);
          }
        }
      })
      .catch(() => {});
  }, [initialTemplateId]);

  const categoryMeta = EVENT_CATEGORIES.find((c) => c.slug === selectedCategory) || EVENT_CATEGORIES[0];
  const categoryMatches = templates.filter((t) => t.category_slug === selectedCategory);
  const filteredTemplates =
    templateScope === 'all' || categoryMatches.length === 0 ? templates : categoryMatches;

  const uploadSinglePhoto = async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await apiFetch<{ url: string }>('/api/media/upload', {
      method: 'POST',
      body: fd,
    });
    return res.url;
  };

  const handleHeroPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const url = await uploadSinglePhoto(file);
      setHeroPhotoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar fotografia.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const uploaded: string[] = [];
      for (const file of Array.from(files)) {
        const url = await uploadSinglePhoto(file);
        uploaded.push(url);
      }
      setGalleryUrls((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar fotografias para a galeria.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const buildCurrentDoc = (): InvitationDocument => {
    const primaryKey = getPrimaryNameKey(selectedCategory);
    const primaryFieldName = formDetails[primaryKey]?.trim() || '';
    const recipientSender =
      selectedCategory === 'pedidos' && formDetails.recipient?.trim()
        ? formDetails.sender?.trim()
          ? `${formDetails.recipient.trim()} & ${formDetails.sender.trim()}`
          : `Para ${formDetails.recipient.trim()}`
        : '';

    const resolvedTitle =
      title.trim() ||
      recipientSender ||
      primaryFieldName ||
      formDetails.hosts?.trim() ||
      formDetails.honoree?.trim() ||
      formDetails.eventTitle?.trim() ||
      formDetails.studentName?.trim() ||
      formDetails.graduate?.trim() ||
      formDetails.brandName?.trim() ||
      formDetails.company?.trim() ||
      categoryMeta.name;

    const cleanHeroPhoto = heroPhotoUrl.trim();
    const resolvedGallery =
      galleryUrls.length > 0 ? galleryUrls : cleanHeroPhoto ? [cleanHeroPhoto] : [];

    const doc = buildDefaultInvitation(
      selectedCategory,
      resolvedTitle,
      formDetails,
      selectedOpening,
      themeId,
      {
        heroPhotoUrl: cleanHeroPhoto,
        galleryUrls: resolvedGallery,
        photoStyle,
        ambientEffect,
        programItems: programItems.filter((it) => it.time.trim() || it.title.trim()),
      },
    );
    doc.sections = doc.sections.map((sec, idx) => {
      const next = {
        ...sec,
        animation: { ...sec.animation, type: idx === 0 ? 'zoom-in' : scrollAnim, speed: animSpeed },
      };
      if (sec.type === 'message' && customMessage.trim()) {
        next.body = customMessage.trim();
      }
      return next;
    });
    doc.showWatermark = !isPaidUser;
    return doc;
  };

  useEffect(() => {
    if (step === 7) {
      setPreviewDoc(buildCurrentDoc());
    }
  }, [step, title, formDetails, selectedCategory, selectedOpening, themeId, scrollAnim, ambientEffect, animSpeed, heroPhotoUrl, photoStyle, galleryUrls, programItems, customMessage, isPaidUser]);

  const handleFinish = async (openEditor: boolean) => {
    setError(null);
    setSubmitting(true);
    try {
      const doc = buildCurrentDoc();
      const res = await apiFetch<{ project: { id: string; slug: string } }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: doc.title,
          categorySlug: selectedCategory,
          templateId: selectedTemplate?.id,
          slug: customSlug.trim() || undefined,
          document: doc,
        }),
      });
      if (publishImmediately && !openEditor) {
        const pubRes = await apiFetch<{ project: { id: string; slug: string } }>(`/api/projects/${res.project.id}/publish`, {
          method: 'POST',
          body: JSON.stringify({
            slug: customSlug.trim() || res.project.slug,
            visibility: 'public',
          }),
        });
        setPublishedProject({
          id: res.project.id,
          slug: pubRes.project?.slug || customSlug.trim() || res.project.slug,
          title: doc.title,
        });
        return;
      }
      onCreated(res.project.id, openEditor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar convite.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
      {/* Progress Header */}
      <div className="border-b border-neutral-200 px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-[#FAF9F6]">
        <div>
          <p className="text-xs font-mono-tabular text-neutral-500">
            Etapa {step} de 8 · {STEP_TITLES[step - 1]}
          </p>
          <h2 className="font-display text-2xl font-semibold text-[#111111] mt-0.5">
            Construtor Inteligente de Convites
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-neutral-600 hover:text-neutral-900 border border-neutral-200 rounded-lg bg-white"
          >
            Cancelar
          </button>
        </div>
      </div>

      {/* Stepper Bar */}
      <div className="grid grid-cols-8 h-1.5 bg-neutral-100">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className={`transition-colors ${i + 1 <= step ? 'bg-[#C6A769]' : 'bg-transparent'}`}
          />
        ))}
      </div>

      <div className="p-6 sm:p-8">
        {/* Step 1: Category */}
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-[#111111]">Qual é o tipo de evento?</h3>
              <p className="text-sm text-neutral-600 mt-1">
                O formulário, as secções, o degradê sugerido e a abertura adaptam-se automaticamente à categoria escolhida.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {EVENT_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.slug;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      if (cat.slug !== selectedCategory && !titleManuallyEdited) {
                        setTitle('');
                      }
                      setSelectedCategory(cat.slug);
                      setSelectedOpening(cat.defaultOpening);
                      setThemeId(cat.defaultThemeId);
                      if (!programManuallyEdited) {
                        setProgramItems(defaultProgramForCategory(cat.slug, formDetails.ceremonyTime));
                      }
                      setStep(2);
                    }}
                    className={`text-left p-4 rounded-xl border transition-all ${
                      active
                        ? 'border-[#111111] bg-[#FAF7F2] ring-1 ring-[#111111]'
                        : 'border-neutral-200 hover:border-neutral-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111111]">{cat.name}</span>
                      {active && <Check className="w-4 h-4 text-[#C6A769] shrink-0" />}
                    </div>
                    <p className="text-xs text-neutral-600 mt-1.5 line-clamp-2">{cat.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 2: Template */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#111111]">Escolha um modelo inicial</h3>
                <p className="text-sm text-neutral-600 mt-1">
                  Todos os modelos têm degradês coloridos, fotos substituíveis e textos 100% editáveis.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setTemplateScope('category')}
                  className={`px-3 py-1.5 rounded-md font-medium ${
                    templateScope === 'category' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                  }`}
                >
                  {categoryMeta.name}
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateScope('all')}
                  className={`px-3 py-1.5 rounded-md font-medium ${
                    templateScope === 'all' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                  }`}
                >
                  Todos ({templates.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredTemplates.map((tpl) => {
                const active = selectedTemplate?.id === tpl.id;
                const pal = parsePaletteMeta(tpl);
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      applyTemplateDefaults(tpl);
                      setStep(3);
                    }}
                    className={`text-left rounded-xl border overflow-hidden transition-all flex flex-col ${
                      active ? 'border-[#111111] ring-2 ring-[#111111]' : 'border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    <div
                      className="relative h-52 w-full p-4 flex flex-col justify-between overflow-hidden"
                      style={{
                        background: `linear-gradient(145deg, ${pal.background} 0%, ${pal.gradientTo} 100%)`,
                        borderBottom: `2px solid ${pal.accent}`,
                      }}
                    >
                      {pal.previewImageUrl && (
                        <>
                          <img
                            src={pal.previewImageUrl}
                            alt={tpl.name}
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 w-full h-full object-cover object-[50%_22%] opacity-100"
                          />
                          <div
                            className="absolute inset-0"
                            style={{
                              background: `linear-gradient(to top, rgba(14,12,10,0.82) 0%, rgba(14,12,10,0.14) 55%, transparent 100%)`,
                            }}
                          />
                        </>
                      )}
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <span
                          className="text-[10px] tracking-widest uppercase font-semibold px-2 py-0.5 rounded bg-black/45 text-white backdrop-blur-sm"
                        >
                          {tpl.style_tag} · {tpl.is_premium ? 'Premium' : 'Gratuito'}
                        </span>
                        {active && (
                          <span className="w-6 h-6 rounded-full bg-[#C6A769] text-[#111111] flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                      <span
                        className="relative z-10 font-display text-2xl leading-tight drop-shadow-sm"
                        style={{ color: pal.previewImageUrl ? '#FFFFFF' : pal.text }}
                      >
                        {tpl.name}
                      </span>
                    </div>
                    <div className="p-4 bg-white flex-1 flex flex-col justify-between">
                      <p className="text-xs text-neutral-600 line-clamp-2">{tpl.description}</p>
                      <div className="flex items-center justify-between mt-3 pt-2 border-t border-neutral-100">
                        <span className="text-[11px] text-neutral-400 font-mono-tabular truncate">
                          {tpl.category_name} · {OPENING_NAME_BY_TYPE[tpl.opening_type] || tpl.opening_type}
                        </span>
                        <span
                          className="w-4 h-4 rounded-full border border-neutral-300 shrink-0"
                          style={{ background: `linear-gradient(135deg, ${pal.background}, ${pal.accent})` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 3: Category-Specific Information & Dedicated Photo Form */}
        {step === 3 && (
          <div className="space-y-8 max-w-3xl">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#111111]">
                  Informações & Fotografias — {categoryMeta.name}
                </h3>
                <p className="text-sm text-neutral-600 mt-1">
                  Personalize todos os textos, a fotografia de capa, o programa do horário e as fotos do local do evento.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep3PreviewOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#111111] bg-[#FAF7F2] text-[#111111] text-xs font-semibold hover:bg-[#F3ECE0] transition-colors shrink-0"
              >
                <Eye className="w-4 h-4 text-[#C6A769]" />
                <span>Pré-visualizar</span>
              </button>
            </div>

            {/* Dedicated Photo Form */}
            <div className="p-5 rounded-2xl border border-neutral-200 bg-[#FAF7F2] space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#111111] flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-[#C6A769]" />
                    <span>Fotografia de Capa & Fotos do Local do Evento</span>
                  </h4>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Carregue a foto principal do convite e adicione fotografias do local do evento para exibir aos convidados.
                  </p>
                </div>
                {uploadingPhoto && (
                  <span className="text-xs font-mono-tabular text-[#8E6F36]">A carregar foto...</span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-4">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden border border-neutral-300 bg-white flex items-center justify-center relative">
                    {heroPhotoUrl ? (
                      <>
                        <img
                          src={heroPhotoUrl}
                          alt="Foto principal do convite"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setHeroPhotoUrl('')}
                          title="Remover foto principal"
                          className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-black"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <div className="text-center p-4 text-xs text-neutral-400">
                        <ImageIcon className="w-6 h-6 mx-auto mb-1 opacity-60" />
                        <span>Sem foto de capa</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="md:col-span-8 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-semibold cursor-pointer hover:bg-[#222222]">
                      <Upload className="w-3.5 h-3.5 text-[#C6A769]" />
                      <span>Carregar Foto de Capa</span>
                      <input
                        type="file"
                        className="hidden"
                        accept="image/*"
                        onChange={handleHeroPhotoUpload}
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-[#111111] cursor-pointer hover:bg-neutral-50">
                      <Upload className="w-3.5 h-3.5 text-[#8E6F36]" />
                      <span>Adicionar Fotos do Local do Evento</span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        accept="image/*"
                        onChange={handleGalleryUpload}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 mb-1">
                        URL da Foto Principal (opcional)
                      </label>
                      <input
                        type="text"
                        value={heroPhotoUrl}
                        onChange={(e) => setHeroPhotoUrl(e.target.value)}
                        placeholder="https://... ou /r2/..."
                        className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 mb-1">
                        Efeito / Moldura da Fotografia
                      </label>
                      <select
                        value={photoStyle}
                        onChange={(e) => setPhotoStyle(e.target.value as PhotoStyle)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                      >
                        {PHOTO_STYLES.map((ps) => (
                          <option key={ps} value={ps}>
                            {PHOTO_STYLE_LABELS[ps]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {galleryUrls.length > 0 && (
                <div className="pt-3 border-t border-neutral-200/80 space-y-2">
                  <p className="text-[11px] font-medium text-neutral-700">
                    Fotografias do Local do Evento ({galleryUrls.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {galleryUrls.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="relative w-16 h-16 rounded-lg overflow-hidden border border-neutral-300 bg-white"
                      >
                        <img src={url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setGalleryUrls((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/75 text-white"
                          title="Remover foto"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {error && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>
            )}

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Título Principal do Convite (Capa e Abertura)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  const val = e.target.value;
                  setTitle(val);
                  setTitleManuallyEdited(val.trim().length > 0);
                  const pk = getPrimaryNameKey(selectedCategory);
                  if (!userEditedFieldsRef.current.has(pk)) {
                    setFormDetails((prev) => ({ ...prev, [pk]: val }));
                  }
                }}
                placeholder="Ex.: Ana & Miguel ou Maria Clara — XV Anos"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 focus:outline-none focus:ring-2 focus:ring-[#C6A769]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {categoryMeta.fields.map((field) => {
                const handleFieldChange = (val: string) => {
                  userEditedFieldsRef.current.add(field.key);
                  if (field.key === 'ceremonyTime' && !programManuallyEdited && val) {
                    setProgramItems((prev) =>
                      prev.length > 0 ? [{ ...prev[0], time: val }, ...prev.slice(1)] : defaultProgramForCategory(selectedCategory, val),
                    );
                  }
                  setFormDetails((prev) => {
                    const updated = { ...prev, [field.key]: val };
                    const pk = getPrimaryNameKey(selectedCategory);
                    if (!titleManuallyEdited) {
                      if (selectedCategory === 'pedidos' && (field.key === 'recipient' || field.key === 'sender')) {
                        const rec = (field.key === 'recipient' ? val : updated.recipient || '').trim();
                        const snd = (field.key === 'sender' ? val : updated.sender || '').trim();
                        if (rec) setTitle(snd ? `${rec} & ${snd}` : `Para ${rec}`);
                      } else if (field.key === pk || (selectedCategory === 'corporativo' && field.key === 'company' && !updated.eventTitle?.trim())) {
                        setTitle(val);
                      }
                    }
                    return updated;
                  });
                };

                return (
                  <div key={field.key} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                      {field.label}
                    </label>
                    {field.type === 'textarea' ? (
                      <textarea
                        rows={3}
                        value={formDetails[field.key] || ''}
                        onChange={(e) => handleFieldChange(e.target.value)}
                        placeholder={field.placeholder}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 focus:outline-none focus:ring-2 focus:ring-[#C6A769]"
                      />
                    ) : (
                      <input
                        type={field.type}
                        value={formDetails[field.key] || ''}
                        onChange={(e) => handleFieldChange(e.target.value)}
                        placeholder={field.placeholder}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 focus:outline-none focus:ring-2 focus:ring-[#C6A769]"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Editable Schedule (Programa do Horário) */}
            <div className="p-5 rounded-2xl border border-neutral-200 bg-[#FAF7F2] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#111111] flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#C6A769]" />
                    <span>Programa do Horário</span>
                  </h4>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Edite os horários e momentos que serão apresentados no convite.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProgramManuallyEdited(true);
                    setProgramItems((prev) => [...prev, { time: '21:00', title: 'Novo Momento' }]);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C6A769]" />
                  <span>Adicionar Horário</span>
                </button>
              </div>

              <div className="space-y-2">
                {programItems.map((item, idx) => (
                  <div key={idx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white p-2.5 rounded-xl border border-neutral-200">
                    <input
                      type="time"
                      value={item.time}
                      onChange={(e) => {
                        setProgramManuallyEdited(true);
                        const val = e.target.value;
                        setProgramItems((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, time: val } : row)));
                      }}
                      className="sm:w-32 px-3 py-2 text-xs rounded-lg border border-neutral-300 font-mono-tabular"
                    />
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => {
                        setProgramManuallyEdited(true);
                        const val = e.target.value;
                        setProgramItems((prev) => prev.map((row, rIdx) => (rIdx === idx ? { ...row, title: val } : row)));
                      }}
                      placeholder="Ex.: Recepção de Boas-Vindas"
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-neutral-300"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setProgramManuallyEdited(true);
                        setProgramItems((prev) => prev.filter((_, rIdx) => rIdx !== idx));
                      }}
                      title="Remover horário"
                      className="p-2 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-neutral-50 self-end sm:self-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Choose Opening */}
        {step === 4 && (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-semibold text-[#111111]">Experiência de Abertura</h3>
              <p className="text-sm text-neutral-600 mt-1">
                O momento em que o convidado toca para abrir o link.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {OPENING_CATALOG.map((op) => {
                const active = selectedOpening === op.type;
                return (
                  <button
                    key={op.type}
                    type="button"
                    onClick={() => {
                      setSelectedOpening(op.type);
                      setStep(5);
                    }}
                    className={`text-left p-4 rounded-xl border transition-all ${
                      active
                        ? 'border-[#111111] bg-[#FAF7F2] ring-1 ring-[#111111]'
                        : 'border-neutral-200 hover:border-neutral-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111111]">{op.name}</span>
                      <span className="text-[11px] font-mono-tabular text-neutral-500">
                        {op.tier === 'premium' ? 'Premium' : 'Base'}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-600 mt-1.5">{op.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 5: Animations */}
        {step === 5 && (
          <div className="space-y-6 max-w-2xl">
            <div>
              <h3 className="text-lg font-semibold text-[#111111]">Animações de Navegação & Atmosfera</h3>
              <p className="text-sm text-neutral-600 mt-1">
                Funcionam nos dois sentidos do scroll e respeitam automaticamente o modo de movimento reduzido.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">Efeito de Scroll das Secções</label>
                <select
                  value={scrollAnim}
                  onChange={(e) => setScrollAnim(e.target.value as ScrollAnimationType)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 bg-white"
                >
                  {SCROLL_ANIMATIONS.map((a) => (
                    <option key={a} value={a}>
                      {SCROLL_ANIMATION_LABELS[a]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">Partículas e Iluminação Ambiente</label>
                <select
                  value={ambientEffect}
                  onChange={(e) => setAmbientEffect(e.target.value as AmbientEffectType)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300 bg-white"
                >
                  <option value="gold-particles">{AMBIENT_EFFECT_LABELS['gold-particles']}</option>
                  <option value="rose-petals">{AMBIENT_EFFECT_LABELS['rose-petals']}</option>
                  <option value="light-shimmer">{AMBIENT_EFFECT_LABELS['light-shimmer']}</option>
                  <option value="none">{AMBIENT_EFFECT_LABELS.none}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Velocidade das Transições ({animSpeed.toFixed(1)}x)
              </label>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={animSpeed}
                onChange={(e) => setAnimSpeed(Number(e.target.value))}
                className="w-full accent-[#C6A769]"
              />
            </div>
          </div>
        )}

        {/* Step 6: Gradient Themes & Message */}
        {step === 6 && (
          <div className="space-y-6 max-w-3xl">
            <div>
              <h3 className="text-lg font-semibold text-[#111111]">Degradês Elegantes, Cores e Mensagem Inicial</h3>
              <p className="text-sm text-neutral-600 mt-1">
                Escolha um degradê romântico ou cinematográfico; poderá afinar cada secção depois no Editor Visual.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {THEME_PRESETS.map((th) => {
                const active = themeId === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setThemeId(th.id)}
                    className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                      active ? 'border-[#111111] ring-2 ring-[#111111]' : 'border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    <div className="text-left">
                      <p className="text-sm font-semibold text-[#111111]">{th.name}</p>
                      <p className="text-xs text-neutral-500 font-mono-tabular">
                        {th.background} → {th.gradientTo}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="w-12 h-8 rounded-lg border border-neutral-300 shadow-inner"
                        style={{
                          background: `linear-gradient(135deg, ${th.background} 0%, ${th.gradientTo} 100%)`,
                        }}
                      />
                      <span
                        className="w-5 h-5 rounded-full border border-neutral-300"
                        style={{ backgroundColor: th.accent }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Mensagem de Boas-Vindas Personalizada (opcional)
              </label>
              <textarea
                rows={4}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Escreva uma nota especial ou frase romântica para os seus convidados..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
              />
            </div>
          </div>
        )}

        {/* Step 7: Full Live Simulation */}
        {step === 7 && previewDoc && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#111111]">Pré-visualização Interactiva</h3>
                <p className="text-xs text-neutral-600">Teste a abertura e o scroll antes de publicar.</p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                    previewViewport === 'mobile' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Telemóvel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                    previewViewport === 'desktop' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Computador</span>
                </button>
              </div>
            </div>

            <div className="bg-neutral-100 rounded-2xl p-4 sm:p-6 flex justify-center border border-neutral-200">
              <div
                className={`relative bg-white rounded-2xl shadow-xl overflow-hidden border border-neutral-300 transition-all ${
                  previewViewport === 'mobile' ? 'w-[375px] h-[640px]' : 'w-full h-[640px]'
                }`}
              >
                <InvitationRenderer doc={previewDoc} isPreview={false} contained={true} />
              </div>
            </div>
          </div>
        )}

        {/* Step 8: Publication & Guest-Locked QR Share */}
        {step === 8 && (
          <div className="space-y-6 max-w-xl">
            {publishedProject ? (
              <div className="space-y-5">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-sm font-semibold text-emerald-900">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>Convite &ldquo;{publishedProject.title}&rdquo; criado e publicado!</span>
                </div>

                <GuestSharePanel
                  projectId={publishedProject.id}
                  slug={publishedProject.slug}
                  title={publishedProject.title}
                />

                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onCreated(publishedProject.id, false)}
                    className="px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                  >
                    Ir para Meus Convites
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreated(publishedProject.id, true)}
                    className="px-5 py-2.5 rounded-lg border border-neutral-300 text-xs font-semibold text-[#111111] hover:bg-neutral-50"
                  >
                    Abrir no Editor Visual
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <h3 className="text-lg font-semibold text-[#111111]">Pronto para Publicar</h3>
                  <p className="text-sm text-neutral-600 mt-1">
                    Defina o endereço exclusivo ou abra no Editor Visual Completo para personalizar cada elemento.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Endereço Exclusivo (Slug)
                  </label>
                  <div className="flex items-center rounded-lg border border-neutral-300 overflow-hidden">
                    <span className="px-3 py-2.5 bg-neutral-50 text-xs text-neutral-500 border-r border-neutral-200 font-mono-tabular">
                      /i/
                    </span>
                    <input
                      type="text"
                      value={customSlug}
                      onChange={(e) => setCustomSlug(e.target.value)}
                      placeholder="ana-miguel-2026 (opcional)"
                      className="flex-1 px-3 py-2.5 text-sm focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-3 p-4 rounded-xl border border-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishImmediately}
                    onChange={(e) => setPublishImmediately(e.target.checked)}
                    className="w-4 h-4 accent-[#111111]"
                  />
                  <div>
                    <p className="text-sm font-medium text-[#111111]">Publicar imediatamente e activar partilha QR</p>
                    <p className="text-xs text-neutral-500">Poderá editar o convite mais tarde e gerar passes QR nominais.</p>
                  </div>
                </label>

                {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>}

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleFinish(false)}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                  >
                    <Sparkles className="w-4 h-4 text-[#C6A769]" />
                    <span>{submitting ? 'A guardar...' : publishImmediately ? 'Criar e Publicar Convite' : 'Guardar Rascunho'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleFinish(true)}
                    className="px-5 py-3 rounded-lg border border-neutral-300 text-xs font-semibold text-[#111111] hover:bg-neutral-50"
                  >
                    Abrir no Editor Visual Completo
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div className="border-t border-neutral-200 px-6 py-4 flex items-center justify-between bg-[#FAF9F6]">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          disabled={step === 1}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-neutral-200 bg-white text-neutral-700 disabled:opacity-40"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Anterior</span>
        </button>

        <div className="flex items-center gap-2">
          {step === 3 && (
            <button
              type="button"
              onClick={() => setStep3PreviewOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-300 bg-white text-[#111111] hover:bg-neutral-50"
            >
              <Eye className="w-3.5 h-3.5 text-[#C6A769]" />
              <span>Pré-visualizar</span>
            </button>
          )}
          {step < 8 && (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(8, s + 1))}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white hover:bg-[#222222]"
            >
              <span>Continuar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Step 3 Live Preview Modal */}
      {step3PreviewOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setStep3PreviewOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-neutral-200 shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3 bg-[#FAF9F6]">
              <div>
                <h4 className="font-display text-xl font-semibold text-[#111111]">Pré-visualização do Convite</h4>
                <p className="text-[11px] text-neutral-500">Veja em tempo real como estão a ficar as fotos e os textos.</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('mobile')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                      previewViewport === 'mobile' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Telemóvel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('desktop')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                      previewViewport === 'desktop' ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Computador</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setStep3PreviewOpen(false)}
                  className="p-2 rounded-lg border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"
                  aria-label="Fechar pré-visualização"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-neutral-100 p-4 sm:p-6 flex justify-center overflow-hidden">
              <div
                className={`relative bg-white rounded-2xl shadow-xl overflow-hidden border border-neutral-300 transition-all ${
                  previewViewport === 'mobile' ? 'w-[375px] h-[600px]' : 'w-full h-[600px]'
                }`}
              >
                <InvitationRenderer doc={buildCurrentDoc()} isPreview={false} contained={true} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
