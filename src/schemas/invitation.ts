import { z } from 'zod';

export const OPENING_TYPES = [
  'double-doors',
  'antique-door',
  'wax-envelope',
  'sliding-letter',
  'theater-curtains',
  'gift-box',
  'open-book',
  'light-reveal',
  'particle-morph',
  'cinematic-zoom',
] as const;

export type OpeningType = (typeof OPENING_TYPES)[number];

export const SCROLL_ANIMATIONS = [
  'none',
  'fade-up',
  'fade-down',
  'zoom-in',
  'zoom-out',
  'parallax-3d',
  'word-reveal',
  'progressive-image',
  'blur-reveal',
  'depth-shift',
] as const;

export type ScrollAnimationType = (typeof SCROLL_ANIMATIONS)[number];

export const AMBIENT_EFFECTS = [
  'none',
  'rose-petals',
  'gold-particles',
  'light-shimmer',
] as const;

export type AmbientEffectType = (typeof AMBIENT_EFFECTS)[number];

export const PHOTO_STYLES = [
  'fade-bottom',
  'framed-gold',
  'polaroid',
  'full-cinematic',
  'oval-editorial',
] as const;

export type PhotoStyle = (typeof PHOTO_STYLES)[number];

export const SECTION_TYPES = [
  'hero',
  'message',
  'story',
  'date',
  'countdown',
  'location',
  'program',
  'gallery',
  'video',
  'dress-code',
  'gifts',
  'contacts',
  'rsvp',
  'thank-you',
  'custom',
] as const;

export type SectionType = (typeof SECTION_TYPES)[number];

export const AnimationConfigSchema = z.object({
  type: z.enum(SCROLL_ANIMATIONS).default('fade-up'),
  speed: z.number().min(0.4).max(2.5).default(1),
  intensity: z.number().min(0.2).max(2).default(1),
  durationMs: z.number().min(200).max(3000).default(850),
  direction: z.enum(['up', 'down', 'left', 'right', 'center']).default('up'),
  delayMs: z.number().min(0).max(1500).default(0),
  exitEffect: z.enum(['fade', 'slide', 'scale', 'none']).default('fade'),
  bidirectional: z.boolean().default(true),
});

export type AnimationConfig = z.infer<typeof AnimationConfigSchema>;

export const DecorativeElementSchema = z.object({
  id: z.string(),
  kind: z.enum(['flower', 'frame', 'line', 'icon', 'heart', 'ornament', 'illustration', 'text']),
  label: z.string().default(''),
  color: z.string().default('#C6A769'),
  size: z.number().min(12).max(240).default(48),
  opacity: z.number().min(0.1).max(1).default(0.85),
  position: z.enum(['top', 'center', 'bottom', 'floating']).default('top'),
  customText: z.string().optional(),
});

export type DecorativeElement = z.infer<typeof DecorativeElementSchema>;

export function isSafeMediaUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed === '') return true;
  if (/["'()<>\\\r\n]/.test(trimmed)) return false;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/r2/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function safeCssUrl(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  return isSafeMediaUrl(trimmed) ? trimmed : '';
}

const SafeMediaUrlSchema = z.string().max(1000).refine(isSafeMediaUrl, {
  message: 'URL de multimédia inválido ou não permitido.',
});

export const InvitationSectionSchema = z
  .object({
    id: z.string(),
    type: z.enum(SECTION_TYPES),
    title: z.string().min(1),
    subtitle: z.string().default(''),
    body: z.string().default(''),
    visible: z.boolean().default(true),
    backgroundType: z.enum(['solid', 'gradient', 'image', 'texture']).default('gradient'),
    backgroundColor: z.string().default('#FAF7F2'),
    gradientTo: z.string().default('#F3E5D8'),
    gradientVia: z.string().optional(),
    gradientAngle: z.number().min(0).max(360).default(155),
    backgroundMediaUrl: SafeMediaUrlSchema.default(''),
    photoStyle: z.enum(PHOTO_STYLES).default('fade-bottom'),
    textColor: z.string().default('#161616'),
    accentColor: z.string().default('#C6A769'),
    fontFamily: z.enum(['Cormorant Garamond', 'Plus Jakarta Sans']).default('Cormorant Garamond'),
    fontSize: z.enum(['sm', 'md', 'lg', 'xl']).default('md'),
    textAlign: z.enum(['left', 'center', 'right']).default('center'),
    paddingY: z.enum(['compact', 'normal', 'airy']).default('normal'),
    animation: AnimationConfigSchema.default({
      type: 'fade-up',
      speed: 1,
      intensity: 1,
      durationMs: 850,
      direction: 'up',
      delayMs: 0,
      exitEffect: 'fade',
      bidirectional: true,
    }),
    elements: z.array(DecorativeElementSchema).default([]),
    data: z.record(z.string(), z.unknown()).default({}),
  })
  .superRefine((sec, ctx) => {
    const d = sec.data || {};
    if (typeof d.photoUrl === 'string' && !isSafeMediaUrl(d.photoUrl)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'URL da fotografia inválido.' });
    }
    if (typeof d.videoUrl === 'string' && !isSafeMediaUrl(d.videoUrl)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'URL do vídeo inválido.' });
    }
    if (Array.isArray(d.images)) {
      for (const img of d.images) {
        if (typeof img !== 'string' || !isSafeMediaUrl(img)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'URL da galeria inválido.' });
          break;
        }
      }
    }
  });

export type InvitationSection = z.infer<typeof InvitationSectionSchema>;

export const ThemeSchema = z.object({
  id: z.string().default('champagne-ivory'),
  name: z.string().default('Champagne & Marfim'),
  background: z.string().default('#FAF7F2'),
  gradientTo: z.string().default('#EFE4D4'),
  surface: z.string().default('#FFFFFF'),
  text: z.string().default('#161616'),
  accent: z.string().default('#C6A769'),
  secondary: z.string().default('#6F6558'),
});

export const InvitationDocumentSchema = z.object({
  schemaVersion: z.number().int().default(2),
  title: z.string().min(1),
  subtitle: z.string().default(''),
  category: z.string().min(1),
  theme: ThemeSchema,
  opening: z.object({
    type: z.enum(OPENING_TYPES).default('double-doors'),
    durationMs: z.number().min(800).max(6000).default(2400),
    headline: z.string().default('Está convidado'),
    ctaLabel: z.string().default('Tocar para abrir o convite'),
    monogram: z.string().default('IS'),
    sealColor: z.string().default('#C6A769'),
    doorColor: z.string().default('#161616'),
    coverPhotoUrl: SafeMediaUrlSchema.default(''),
  }),
  ambient: z.object({
    effect: z.enum(AMBIENT_EFFECTS).default('gold-particles'),
    intensity: z.number().min(0.2).max(2).default(1),
    musicUrl: SafeMediaUrlSchema.default(''),
    musicTitle: z.string().default('Melodia Ambiente'),
    musicEnabled: z.boolean().default(false),
  }),
  eventDetails: z.record(z.string(), z.string()).default({}),
  sections: z.array(InvitationSectionSchema).min(1),
  showWatermark: z.boolean().default(true),
});

export type InvitationDocument = z.infer<typeof InvitationDocumentSchema>;

export const SCROLL_ANIMATION_LABELS: Record<ScrollAnimationType, string> = {
  none: 'Sem animação',
  'fade-up': 'Subida Suave',
  'fade-down': 'Descida Suave',
  'zoom-in': 'Aproximação Suave',
  'zoom-out': 'Afastamento Suave',
  'parallax-3d': 'Profundidade 3D',
  'word-reveal': 'Revelação Tipográfica',
  'progressive-image': 'Galeria Progressiva',
  'blur-reveal': 'Foco Progressivo',
  'depth-shift': 'Deslocamento em Profundidade',
};

export const AMBIENT_EFFECT_LABELS: Record<AmbientEffectType, string> = {
  none: 'Sem efeito ambiente',
  'rose-petals': 'Pétalas de Rosa',
  'gold-particles': 'Partículas Douradas',
  'light-shimmer': 'Brilho Suave',
};

export const PHOTO_STYLE_LABELS: Record<PhotoStyle, string> = {
  'fade-bottom': 'Degradê Suave na Base',
  'framed-gold': 'Moldura Dourada Editorial',
  polaroid: 'Retrato Clássico Inclinado',
  'oval-editorial': 'Arco / Oval Clássico',
  'full-cinematic': 'Cinematográfico Amplo',
};

export function formatKwanza(amountInCentimos: number, _currencyCode = 'AOA'): string {
  const numeric = Number(amountInCentimos || 0) / 100;
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Gratuito';
  const formatted = new Intl.NumberFormat('pt-AO', {
    minimumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(numeric);
  return `${formatted} Kz`;
}

export function formatPortugueseDate(dateStr?: string): string {
  if (!dateStr) return '';
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const [, y, m, d] = match;
  const months = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
  ];
  const monthName = months[Math.max(0, Math.min(11, Number(m) - 1))];
  return `${Number(d)} de ${monthName} de ${y}`;
}

export interface CategoryFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'date' | 'time' | 'url' | 'tel';
  placeholder: string;
  required?: boolean;
}

export interface CategoryMeta {
  slug: string;
  name: string;
  description: string;
  defaultOpening: OpeningType;
  defaultThemeId: string;
  fields: CategoryFieldDefinition[];
}

export const EVENT_CATEGORIES: CategoryMeta[] = [
  {
    slug: 'casamentos',
    name: 'Casamentos e Noivados',
    description: 'Experiências românticas com foto em degradê, cerimónia, pais, recepção e presentes.',
    defaultOpening: 'double-doors',
    defaultThemeId: 'champagne-ivory',
    fields: [
      { key: 'hosts', label: 'Nomes dos Noivos', type: 'text', placeholder: 'André & Mila', required: true },
      { key: 'parents', label: 'Pais dos Noivos (opcional)', type: 'text', placeholder: 'Com as bênçãos dos nossos pais' },
      { key: 'quote', label: 'Frase ou Versículo Romântico', type: 'text', placeholder: 'O amor é paciente, o amor é bondoso...' },
      { key: 'eventDate', label: 'Data do Evento', type: 'date', placeholder: '2026-09-19', required: true },
      { key: 'ceremonyTime', label: 'Hora da Cerimónia', type: 'time', placeholder: '16:00' },
      { key: 'ceremonyVenue', label: 'Local da Cerimónia', type: 'text', placeholder: 'Salão Nobre das Palmeiras, Luanda' },
      { key: 'receptionVenue', label: 'Local da Recepção', type: 'text', placeholder: 'Jardim das Acácias' },
      { key: 'dressCode', label: 'Código de Vestuário', type: 'text', placeholder: 'Fato Escuro / Vestido Longo' },
      { key: 'whatsapp', label: 'WhatsApp dos Noivos', type: 'tel', placeholder: '+244923000000' },
    ],
  },
  {
    slug: 'aniversarios',
    name: 'Aniversários Infantis e Adultos',
    description: 'Celebrações vibrantes, XV Anos ou 40 Anos com foto em destaque e degradê luminoso.',
    defaultOpening: 'gift-box',
    defaultThemeId: 'blush-rose',
    fields: [
      { key: 'honoree', label: 'Nome e Idade do Aniversariante', type: 'text', placeholder: 'Maria Clara — XV Anos', required: true },
      { key: 'quote', label: 'Frase Especial', type: 'text', placeholder: 'Infância uma saudade, juventude uma esperança...' },
      { key: 'eventDate', label: 'Data da Festa', type: 'date', placeholder: '2026-08-14', required: true },
      { key: 'ceremonyTime', label: 'Hora de Início', type: 'time', placeholder: '20:30' },
      { key: 'ceremonyVenue', label: 'Local da Celebração', type: 'text', placeholder: 'Espaço Miradouro, Lisboa' },
      { key: 'dressCode', label: 'Sugestão de Vestuário', type: 'text', placeholder: 'Elegante / Toque Dourado' },
      { key: 'whatsapp', label: 'WhatsApp de Contacto', type: 'tel', placeholder: '+351910000000' },
    ],
  },
  {
    slug: 'festas-privadas',
    name: 'Festas Privadas e Celebrações',
    description: 'Festas exclusivas, jantares privados e celebrações temáticas em degradê borgonha e ouro.',
    defaultOpening: 'theater-curtains',
    defaultThemeId: 'burgundy-velvet',
    fields: [
      { key: 'hosts', label: 'Anfitrião / Nome da Festa', type: 'text', placeholder: 'Festa de Verão em Luanda', required: true },
      { key: 'eventDate', label: 'Data', type: 'date', placeholder: '2026-07-25', required: true },
      { key: 'ceremonyTime', label: 'Hora', type: 'time', placeholder: '21:00' },
      { key: 'ceremonyVenue', label: 'Morada / Local do Evento', type: 'text', placeholder: 'Pavilhão Atlântico, Ilha de Luanda' },
      { key: 'dressCode', label: 'Código de Vestuário', type: 'text', placeholder: 'Veludo & Ouro' },
      { key: 'whatsapp', label: 'WhatsApp da Organização', type: 'tel', placeholder: '+244923000111' },
    ],
  },
  {
    slug: 'corporativo',
    name: 'Eventos Empresariais e Corporativos',
    description: 'Galas anuais, jantares executivos, entregas de prémios e contactos profissionais.',
    defaultOpening: 'light-reveal',
    defaultThemeId: 'royal-sapphire',
    fields: [
      { key: 'company', label: 'Empresa / Organização', type: 'text', placeholder: 'Grupo Atlântico Empresarial', required: true },
      { key: 'eventTitle', label: 'Nome do Evento', type: 'text', placeholder: 'Gala Anual de Liderança 2026', required: true },
      { key: 'eventDate', label: 'Data', type: 'date', placeholder: '2026-11-12', required: true },
      { key: 'ceremonyTime', label: 'Credenciamento', type: 'time', placeholder: '18:30' },
      { key: 'ceremonyVenue', label: 'Centro / Hotel', type: 'text', placeholder: 'Hotel Epic Sana, Luanda' },
      { key: 'dressCode', label: 'Traje Executivo', type: 'text', placeholder: 'Traje de Gala / Fato Formal' },
      { key: 'whatsapp', label: 'Contacto WhatsApp da Equipa', type: 'tel', placeholder: '+244923000222' },
    ],
  },
  {
    slug: 'congressos',
    name: 'Congressos, Conferências e Seminários',
    description: 'Programas multi-painel, oradores principais, localização e acreditação.',
    defaultOpening: 'cinematic-zoom',
    defaultThemeId: 'royal-sapphire',
    fields: [
      { key: 'eventTitle', label: 'Título do Congresso', type: 'text', placeholder: 'Simpósio Internacional de Arquitectura', required: true },
      { key: 'organizer', label: 'Entidade Promotora', type: 'text', placeholder: 'Instituto Atlântico' },
      { key: 'eventDate', label: 'Data de Abertura', type: 'date', placeholder: '2026-10-08', required: true },
      { key: 'ceremonyTime', label: 'Início das Sessões', type: 'time', placeholder: '09:00' },
      { key: 'ceremonyVenue', label: 'Auditório / Centro de Congressos', type: 'text', placeholder: 'Centro Cultural de Belém' },
      { key: 'whatsapp', label: 'Secretariado WhatsApp', type: 'tel', placeholder: '+351914000333' },
    ],
  },
  {
    slug: 'espectaculos',
    name: 'Ingressos para Espectáculos e Festivais',
    description: 'Concertos, estreias, mostras culturais e bilhética VIP integrada.',
    defaultOpening: 'theater-curtains',
    defaultThemeId: 'obsidian-gold',
    fields: [
      { key: 'eventTitle', label: 'Nome do Espectáculo', type: 'text', placeholder: 'Noite Sinfónica à Luz das Velas', required: true },
      { key: 'organizer', label: 'Produtora', type: 'text', placeholder: 'Aura Produções Culturais' },
      { key: 'eventDate', label: 'Data da Sessão', type: 'date', placeholder: '2026-09-05', required: true },
      { key: 'ceremonyTime', label: 'Abertura de Portas', type: 'time', placeholder: '20:00' },
      { key: 'ceremonyVenue', label: 'Sala / Recinto', type: 'text', placeholder: 'Coliseu dos Recreios, Lisboa' },
      { key: 'whatsapp', label: 'Bilheteira WhatsApp', type: 'tel', placeholder: '+351915000444' },
    ],
  },
  {
    slug: 'pedidos',
    name: 'Pedidos de Namoro e Casamento',
    description: 'Momentos íntimos com carta deslizante, música ambiente e degradê romântico.',
    defaultOpening: 'sliding-letter',
    defaultThemeId: 'lavender-dream',
    fields: [
      { key: 'recipient', label: 'Para Quem é o Pedido', type: 'text', placeholder: 'Para a Inês', required: true },
      { key: 'sender', label: 'De', type: 'text', placeholder: 'Com todo o amor, Tiago' },
      { key: 'eventDate', label: 'Data do Encontro', type: 'date', placeholder: '2026-06-21', required: true },
      { key: 'ceremonyTime', label: 'Hora Combinada', type: 'time', placeholder: '19:30' },
      { key: 'ceremonyVenue', label: 'Local Especial', type: 'text', placeholder: 'Miradouro de Santa Luzia' },
      { key: 'whatsapp', label: 'WhatsApp', type: 'tel', placeholder: '+351916000555' },
    ],
  },
  {
    slug: 'formaturas',
    name: 'Formaturas e Cerimónias Académicas',
    description: 'Colação de grau, bênção das pastas e baile de finalistas.',
    defaultOpening: 'open-book',
    defaultThemeId: 'academic-navy',
    fields: [
      { key: 'graduate', label: 'Nome do Finalista', type: 'text', placeholder: 'Beatriz Monteiro', required: true },
      { key: 'institution', label: 'Universidade / Faculdade', type: 'text', placeholder: 'Universidade do Porto — FEUP' },
      { key: 'course', label: 'Curso / Licenciatura', type: 'text', placeholder: 'Mestrado Integrado em Engenharia' },
      { key: 'eventDate', label: 'Data da Cerimónia', type: 'date', placeholder: '2026-07-18', required: true },
      { key: 'ceremonyTime', label: 'Hora', type: 'time', placeholder: '17:00' },
      { key: 'ceremonyVenue', label: 'Local da Cerimónia', type: 'text', placeholder: 'Aula Magna da Reitoria' },
      { key: 'whatsapp', label: 'WhatsApp', type: 'tel', placeholder: '+351917000666' },
    ],
  },
  {
    slug: 'projectos',
    name: 'Apresentações de Projectos',
    description: 'Demonstrações de arquitectura, design, startups e lançamentos criativos.',
    defaultOpening: 'particle-morph',
    defaultThemeId: 'obsidian-gold',
    fields: [
      { key: 'projectTitle', label: 'Nome do Projecto', type: 'text', placeholder: 'Atelier Horizonte 2026', required: true },
      { key: 'presenter', label: 'Equipa / Autor', type: 'text', placeholder: 'Estúdio Forma & Luz' },
      { key: 'eventDate', label: 'Data da Apresentação', type: 'date', placeholder: '2026-09-29', required: true },
      { key: 'ceremonyTime', label: 'Hora', type: 'time', placeholder: '18:00' },
      { key: 'ceremonyVenue', label: 'Espaço / Galeria', type: 'text', placeholder: 'Fábrica Braço de Prata' },
      { key: 'whatsapp', label: 'WhatsApp', type: 'tel', placeholder: '+351918000777' },
    ],
  },
  {
    slug: 'defesas-academicas',
    name: 'Defesas de Monografias, Dissertações e Teses',
    description: 'Formato académico oficial com orientador, júri, instituição e sala.',
    defaultOpening: 'open-book',
    defaultThemeId: 'academic-navy',
    fields: [
      { key: 'studentName', label: 'Nome do Estudante', type: 'text', placeholder: 'João Pedro Almeida', required: true },
      { key: 'thesisTitle', label: 'Título do Trabalho', type: 'textarea', placeholder: 'Arquitectura Sustentável e Eficiência Energética em Edifícios Históricos', required: true },
      { key: 'institution', label: 'Instituição de Ensino', type: 'text', placeholder: 'Universidade de Coimbra' },
      { key: 'course', label: 'Curso / Programa', type: 'text', placeholder: 'Mestrado em Arquitectura' },
      { key: 'advisor', label: 'Orientador(a)', type: 'text', placeholder: 'Prof. Doutora Helena Vasconcelos' },
      { key: 'jury', label: 'Composição do Júri', type: 'textarea', placeholder: 'Prof. Dr. Carlos Mendes (Presidente), Prof. Dr. Rui Nogueira (Arguente)' },
      { key: 'eventDate', label: 'Data da Defesa', type: 'date', placeholder: '2026-07-10', required: true },
      { key: 'ceremonyTime', label: 'Hora', type: 'time', placeholder: '14:30' },
      { key: 'ceremonyVenue', label: 'Sala / Auditório', type: 'text', placeholder: 'Sala dos Capelos — Piso 2, Sala 204' },
      { key: 'whatsapp', label: 'WhatsApp de Contacto', type: 'tel', placeholder: '+351919000888' },
    ],
  },
  {
    slug: 'baptizados',
    name: 'Baptizados e Celebrações Familiares',
    description: 'Tons marfim, eucalipto e pastel para baptizados, bodas e reuniões de família.',
    defaultOpening: 'wax-envelope',
    defaultThemeId: 'olive-botanical',
    fields: [
      { key: 'honoree', label: 'Nome da Criança / Homenageado', type: 'text', placeholder: 'Baptizado da pequena Sofia', required: true },
      { key: 'parents', label: 'Pais / Padrinhos', type: 'text', placeholder: 'Filha de Mariana & Diogo' },
      { key: 'eventDate', label: 'Data', type: 'date', placeholder: '2026-08-22', required: true },
      { key: 'ceremonyTime', label: 'Hora da Cerimónia', type: 'time', placeholder: '11:30' },
      { key: 'ceremonyVenue', label: 'Igreja / Capela', type: 'text', placeholder: 'Capela de São Pedro, Cascais' },
      { key: 'receptionVenue', label: 'Almoço de Celebração', type: 'text', placeholder: 'Casa da Guia, Cascais' },
      { key: 'whatsapp', label: 'WhatsApp da Família', type: 'tel', placeholder: '+351920000999' },
    ],
  },
  {
    slug: 'inauguracoes',
    name: 'Inaugurações e Lançamentos',
    description: 'Abertura de espaços comerciais, galerias, clínicas e novas marcas.',
    defaultOpening: 'antique-door',
    defaultThemeId: 'terracotta-warm',
    fields: [
      { key: 'brandName', label: 'Marca / Espaço', type: 'text', placeholder: 'Casa Valmont', required: true },
      { key: 'eventDate', label: 'Data de Inauguração', type: 'date', placeholder: '2026-10-15', required: true },
      { key: 'ceremonyTime', label: 'Recepção de Abertura', type: 'time', placeholder: '19:00' },
      { key: 'ceremonyVenue', label: 'Morada do Espaço', type: 'text', placeholder: 'Rua das Acácias 42, Talatona' },
      { key: 'dressCode', label: 'Código de Vestuário', type: 'text', placeholder: 'Traje Social Elegante' },
      { key: 'whatsapp', label: 'WhatsApp da Organização', type: 'tel', placeholder: '+244923000101' },
    ],
  },
  {
    slug: 'personalizados',
    name: 'Convites Personalizados',
    description: 'Tela livre para criar qualquer experiência cinematográfica em degradê à sua medida.',
    defaultOpening: 'cinematic-zoom',
    defaultThemeId: 'lavender-dream',
    fields: [
      { key: 'eventTitle', label: 'Título do Convite', type: 'text', placeholder: 'Encontro Especial', required: true },
      { key: 'hosts', label: 'Anfitriões', type: 'text', placeholder: 'Os Anfitriões' },
      { key: 'eventDate', label: 'Data', type: 'date', placeholder: '2026-12-05', required: true },
      { key: 'ceremonyTime', label: 'Hora', type: 'time', placeholder: '19:00' },
      { key: 'ceremonyVenue', label: 'Local', type: 'text', placeholder: 'A definir' },
      { key: 'whatsapp', label: 'WhatsApp', type: 'tel', placeholder: '+244923000202' },
    ],
  },
];

export const CATEGORY_NAME_BY_SLUG: Record<string, string> = Object.fromEntries(
  EVENT_CATEGORIES.map((c) => [c.slug, c.name]),
);

export const OPENING_CATALOG: Array<{
  type: OpeningType;
  name: string;
  description: string;
  tier: 'free' | 'premium';
}> = [
  { type: 'double-doors', name: 'Portas Duplas Majestosas', description: 'Duas folhas arquitectónicas abrem-se em profundidade com luz interior.', tier: 'free' },
  { type: 'wax-envelope', name: 'Envelope com Selo de Cera', description: 'Selo dourado quebra-se e a aba superior levanta suavemente.', tier: 'free' },
  { type: 'sliding-letter', name: 'Carta Deslizante', description: 'Folha tipográfica desliza para fora de um envelope artesanal.', tier: 'free' },
  { type: 'antique-door', name: 'Porta Antiga com Puxador Dourado', description: 'Porta clássica almofadada com puxador metálico que gira ao toque.', tier: 'premium' },
  { type: 'theater-curtains', name: 'Cortinas de Teatro', description: 'Cortinas em veludo afastam-se lateralmente revelando o palco.', tier: 'premium' },
  { type: 'gift-box', name: 'Caixa de Presente', description: 'Laço desata-se e a tampa abre com brilho comemorativo.', tier: 'free' },
  { type: 'open-book', name: 'Livro que se Abre', description: 'Encadernação editorial abre as páginas com sombra realista.', tier: 'premium' },
  { type: 'light-reveal', name: 'Feixe de Luz Cinematográfica', description: 'Clarão progressivo dissipa a penumbra e revela a capa.', tier: 'premium' },
  { type: 'particle-morph', name: 'Transformação de Partículas', description: 'Partículas douradas convergem para compor o convite.', tier: 'premium' },
  { type: 'cinematic-zoom', name: 'Zoom Cinematográfico 3D', description: 'Aproximação de câmara com profundidade de campo e desfoque suave.', tier: 'premium' },
];

export const OPENING_NAME_BY_TYPE: Record<OpeningType, string> = Object.fromEntries(
  OPENING_CATALOG.map((o) => [o.type, o.name]),
) as Record<OpeningType, string>;

export interface ThemePreset {
  id: string;
  name: string;
  background: string;
  gradientTo: string;
  surface: string;
  text: string;
  accent: string;
  secondary: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'champagne-ivory',
    name: 'Champagne & Marfim Real',
    background: '#FBF7F0',
    gradientTo: '#EBD9C1',
    surface: '#FFFDF9',
    text: '#1D1813',
    accent: '#C6A769',
    secondary: '#766754',
  },
  {
    id: 'sunset-amber',
    name: 'Pôr-do-Sol Âmbar & Ouro',
    background: '#2B1B14',
    gradientTo: '#7A4E2D',
    surface: '#3B251B',
    text: '#FDF6EC',
    accent: '#E3B96E',
    secondary: '#E2CBB0',
  },
  {
    id: 'blush-rose',
    name: 'Rosa Seda & Pérola',
    background: '#FDF3F4',
    gradientTo: '#F4D4DA',
    surface: '#FFF9FA',
    text: '#331F24',
    accent: '#C47B89',
    secondary: '#8C666F',
  },
  {
    id: 'olive-botanical',
    name: 'Verde Oliva & Eucalipto',
    background: '#F3F6F0',
    gradientTo: '#DCE5D5',
    surface: '#FFFFFF',
    text: '#1F2A1E',
    accent: '#5E7452',
    secondary: '#5B6854',
  },
  {
    id: 'obsidian-gold',
    name: 'Obsidiana & Ouro Velho',
    background: '#101014',
    gradientTo: '#25201A',
    surface: '#18181D',
    text: '#F7F3EA',
    accent: '#D9B66C',
    secondary: '#B2A898',
  },
  {
    id: 'lavender-dream',
    name: 'Lavanda Romântica & Pérola',
    background: '#F7F2FA',
    gradientTo: '#E4D4F0',
    surface: '#FCF9FE',
    text: '#281C33',
    accent: '#9C73B8',
    secondary: '#756085',
  },
  {
    id: 'burgundy-velvet',
    name: 'Vinho Borgonha & Champagne',
    background: '#2E1118',
    gradientTo: '#5A1F2D',
    surface: '#3D1720',
    text: '#FAF2EE',
    accent: '#DFB67E',
    secondary: '#DFC4C9',
  },
  {
    id: 'royal-sapphire',
    name: 'Azul Safira & Prata',
    background: '#0F1A2E',
    gradientTo: '#1E355C',
    surface: '#15243E',
    text: '#F4F7FC',
    accent: '#D5B56E',
    secondary: '#B6C6DF',
  },
  {
    id: 'terracotta-warm',
    name: 'Terracota Suave & Mel',
    background: '#FCF4EE',
    gradientTo: '#F0D5C2',
    surface: '#FFFBF7',
    text: '#2E1E16',
    accent: '#C4754B',
    secondary: '#876350',
  },
  {
    id: 'academic-navy',
    name: 'Ardósia Académica & Ouro',
    background: '#F3F5F9',
    gradientTo: '#DCE3EE',
    surface: '#FFFFFF',
    text: '#0F172A',
    accent: '#B48E48',
    secondary: '#475569',
  },
];

export interface ProgramItem {
  time: string;
  title: string;
}

export interface DefaultInvitationOptions {
  heroPhotoUrl?: string;
  galleryUrls?: string[];
  photoStyle?: PhotoStyle;
  ambientEffect?: AmbientEffectType;
  doorColor?: string;
  sealColor?: string;
  programItems?: ProgramItem[];
}

export function computeMonogram(rawTitle: string): string {
  const monogram = rawTitle
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['&', 'e', 'de', 'da', 'do', 'dos', 'das', 'para', '—', '-'].includes(w.toLowerCase()))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
  return monogram || 'IS';
}

export function getPrimaryNameKey(categorySlug: string): string {
  switch (categorySlug) {
    case 'casamentos':
    case 'festas-privadas':
      return 'hosts';
    case 'aniversarios':
    case 'baptizados':
      return 'honoree';
    case 'defesas-academicas':
      return 'studentName';
    case 'formaturas':
      return 'graduate';
    case 'inauguracoes':
      return 'brandName';
    case 'projectos':
      return 'projectTitle';
    case 'pedidos':
      return 'recipient';
    case 'corporativo':
    case 'congressos':
    case 'espectaculos':
    case 'personalizados':
    default:
      return 'eventTitle';
  }
}

export function buildDefaultInvitation(
  categorySlug: string,
  title: string,
  details: Record<string, string> = {},
  openingType?: OpeningType,
  themeId?: string,
  options: DefaultInvitationOptions = {},
): InvitationDocument {
  const cat = EVENT_CATEGORIES.find((c) => c.slug === categorySlug) || EVENT_CATEGORIES[0];
  const theme = THEME_PRESETS.find((t) => t.id === (themeId || cat.defaultThemeId)) || THEME_PRESETS[0];
  const chosenOpening = openingType || cat.defaultOpening;
  const eventDate = details.eventDate || '2026-09-19';
  const ceremonyTime = details.ceremonyTime || '17:00';
  const venue = details.ceremonyVenue || 'Quinta da Bellavista, Sintra';
  const whatsapp = details.whatsapp || '+351912345678';
  const heroPhotoUrl = options.heroPhotoUrl || details.heroPhotoUrl || '';
  const photoStyle: PhotoStyle = options.photoStyle || 'fade-bottom';

  const primaryKey = getPrimaryNameKey(categorySlug);
  const displayTitle =
    title.trim() ||
    (categorySlug === 'pedidos' && details.recipient
      ? details.sender
        ? `${details.recipient} & ${details.sender}`
        : `Para ${details.recipient}`
      : '') ||
    details[primaryKey]?.trim() ||
    details.hosts?.trim() ||
    details.honoree?.trim() ||
    details.studentName?.trim() ||
    details.graduate?.trim() ||
    details.brandName?.trim() ||
    details.eventTitle?.trim() ||
    details.company?.trim() ||
    cat.name;

  const displayHosts =
    categorySlug === 'pedidos' && details.recipient && details.sender
      ? `${details.sender} para ${details.recipient}`
      : details[primaryKey]?.trim() || displayTitle;

  const isAcademic = categorySlug === 'defesas-academicas';
  const subtitle = isAcademic
    ? `${details.institution || 'Universidade de Coimbra'} · ${details.course || 'Sessão Pública de Defesa'}`
    : `${formatPortugueseDate(eventDate)} · ${venue}`;

  const messageBody = isAcademic
    ? `Temos a honra de convidar V. Exa. para a prova pública de defesa do trabalho "${details.thesisTitle || 'Investigação Académica'}", apresentada por ${details.studentName || displayTitle}, sob orientação de ${details.advisor || 'Corpo Docente'}.`
    : details.quote ||
      `Com imensa alegria, ${displayHosts} convidam para celebrar este momento singular. A sua presença tornará esta ocasião verdadeiramente inesquecível.`;

  const storyTitle = isAcademic ? 'Banca e Orientação' : details.parents ? 'Com a Bênção dos Nossos Pais' : `História de ${displayHosts}`;
  const storyBody = isAcademic
    ? `Candidato(a): ${details.studentName || displayTitle}\nOrientação: ${details.advisor || 'Prof. Doutor(a) Orientador(a)'}\nJúri: ${details.jury || 'Presidente e Arguentes Designados'}\nLocal: ${venue}`
    : details.parents
      ? `${details.parents}\n\nCada capítulo trouxe ${displayHosts} até aqui. Reunimos família e amigos para brindar ao futuro com música, luz e memórias eternas.`
      : `Cada capítulo trouxe ${displayHosts} até aqui. Reunimos família e amigos para brindar ao futuro com música, luz e memórias eternas.`;

  const monogram = computeMonogram(displayTitle);

  const isDarkTheme = ['#2B1B14', '#101014', '#2E1118', '#0F1A2E'].includes(theme.background);
  const doorColor = options.doorColor || (isDarkTheme ? theme.background : '#1B1917');

  return {
    schemaVersion: 2,
    title: displayTitle,
    subtitle,
    category: categorySlug,
    theme,
    opening: {
      type: chosenOpening,
      durationMs: 2400,
      headline: isAcademic ? `Convite Académico · ${displayHosts}` : `Convite Especial · ${displayHosts}`,
      ctaLabel: 'Tocar para abrir o convite',
      monogram,
      sealColor: options.sealColor || theme.accent,
      doorColor,
      coverPhotoUrl: heroPhotoUrl,
    },
    ambient: {
      effect: options.ambientEffect || (isAcademic ? 'light-shimmer' : 'gold-particles'),
      intensity: 1,
      musicUrl: '',
      musicTitle: 'Prelúdio em Marfim',
      musicEnabled: false,
    },
    eventDetails: {
      ...details,
      eventDate,
      ceremonyTime,
      ceremonyVenue: venue,
      whatsapp,
      heroPhotoUrl,
    },
    showWatermark: true,
    sections: [
      {
        id: 'sec-hero',
        type: 'hero',
        title: displayTitle,
        subtitle,
        body: details.quote || (isAcademic ? `Sessão Pública Solene · ${displayHosts}` : `Guarde Esta Data · ${displayHosts}`),
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.background,
        gradientTo: theme.gradientTo,
        gradientAngle: 155,
        backgroundMediaUrl: heroPhotoUrl,
        photoStyle,
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'xl',
        textAlign: 'center',
        paddingY: 'airy',
        animation: { type: 'zoom-in', speed: 1, intensity: 1, durationMs: 900, direction: 'center', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [{ id: 'el-1', kind: 'ornament', label: 'Brasão Editorial', color: theme.accent, size: 56, opacity: 0.9, position: 'top' }],
        data: {
          photoUrl: heroPhotoUrl,
          showQuickActions: true,
          parents: details.parents || '',
        },
      },
      {
        id: 'sec-message',
        type: 'message',
        title: isAcademic ? 'Convite Formal' : 'Uma Nota Especial',
        subtitle: `Palavras de ${displayHosts}`,
        body: messageBody,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.surface,
        gradientTo: theme.background,
        gradientAngle: 180,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'lg',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'word-reveal', speed: 1, intensity: 1, durationMs: 950, direction: 'up', delayMs: 50, exitEffect: 'fade', bidirectional: true },
        elements: [{ id: 'el-2', kind: 'line', label: 'Filete Dourado', color: theme.accent, size: 48, opacity: 0.7, position: 'bottom' }],
        data: {},
      },
      {
        id: 'sec-story',
        type: 'story',
        title: storyTitle,
        subtitle: isAcademic ? `Comissão Avaliadora · ${displayHosts}` : `O Caminho de ${displayHosts}`,
        body: storyBody,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.background,
        gradientTo: theme.gradientTo,
        gradientAngle: 165,
        backgroundMediaUrl: '',
        photoStyle: 'polaroid',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 'md',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'fade-up', speed: 1, intensity: 1, durationMs: 800, direction: 'up', delayMs: 0, exitEffect: 'slide', bidirectional: true },
        elements: [],
        data: {},
      },
      {
        id: 'sec-countdown',
        type: 'countdown',
        title: 'Contagem Decrescente',
        subtitle: `${formatPortugueseDate(eventDate)} às ${ceremonyTime}`,
        body: `Falta pouco para celebrarmos com ${displayHosts}.`,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.surface,
        gradientTo: theme.gradientTo,
        gradientAngle: 145,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'lg',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'zoom-in', speed: 1, intensity: 1, durationMs: 850, direction: 'center', delayMs: 0, exitEffect: 'scale', bidirectional: true },
        elements: [],
        data: { targetDate: `${eventDate}T${ceremonyTime.slice(0, 5)}:00` },
      },
      {
        id: 'sec-program',
        type: 'program',
        title: 'Programa do Horário',
        subtitle: `Horários · ${displayHosts}`,
        body: `Cada momento de ${displayHosts} foi preparado ao detalhe.`,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.background,
        gradientTo: theme.surface,
        gradientAngle: 180,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 'md',
        textAlign: 'left',
        paddingY: 'normal',
        animation: { type: 'fade-up', speed: 1, intensity: 1, durationMs: 850, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [],
        data: {
          items:
            options.programItems && options.programItems.length > 0
              ? options.programItems
              : isAcademic
                ? [
                    { time: ceremonyTime, title: 'Abertura da Sessão pelo Presidente do Júri' },
                    { time: '15:00', title: 'Apresentação Oral do Candidato (25 min)' },
                    { time: '15:30', title: 'Arguição e Debate Académico' },
                    { time: '16:30', title: 'Deliberação e Proclamação dos Resultados' },
                  ]
                : [
                    { time: ceremonyTime, title: 'Recepção de Boas-Vindas' },
                    { time: '18:00', title: 'Momento Principal & Brinde' },
                    { time: '20:00', title: 'Jantar de Celebração' },
                    { time: '22:30', title: 'Música e Festa' },
                  ],
        },
      },
      {
        id: 'sec-location',
        type: 'location',
        title: 'Localização e Direcções',
        subtitle: venue,
        body: details.receptionVenue
          ? `Recepção (${displayHosts}): ${details.receptionVenue}`
          : `Local do evento de ${displayHosts} — toque abaixo para abrir a rota no mapa.`,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.surface,
        gradientTo: theme.background,
        gradientAngle: 170,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 'md',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'parallax-3d', speed: 1, intensity: 1, durationMs: 900, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [],
        data: { address: venue },
      },
      {
        id: 'sec-dress',
        type: 'dress-code',
        title: 'Código de Vestuário & Presentes',
        subtitle: details.dressCode || 'Traje Formal Elegante',
        body: `Sugerimos tons neutros, marfim, champagne ou preto clássico para harmonizar com a celebração de ${displayHosts}.`,
        visible: !isAcademic,
        backgroundType: 'gradient',
        backgroundColor: theme.background,
        gradientTo: theme.gradientTo,
        gradientAngle: 150,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'md',
        textAlign: 'center',
        paddingY: 'compact',
        animation: { type: 'blur-reveal', speed: 1, intensity: 1, durationMs: 800, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [],
        data: {},
      },
      {
        id: 'sec-gallery',
        type: 'gallery',
        title: 'Fotos do Local do Evento',
        subtitle: venue ? `Espaço da Celebração · ${venue}` : `Local do Evento · ${displayHosts}`,
        body: 'Conheça os ambientes e detalhes do espaço preparado para receber este momento especial.',
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.surface,
        gradientTo: theme.background,
        gradientAngle: 180,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'md',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'progressive-image', speed: 1, intensity: 1, durationMs: 900, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [],
        data: { images: options.galleryUrls || (heroPhotoUrl ? [heroPhotoUrl] : []) },
      },
      {
        id: 'sec-rsvp',
        type: 'rsvp',
        title: 'Confirmação de Presença',
        subtitle: `Confirmação de Presença · ${displayHosts}`,
        body: `Por favor confirme a sua presença no evento de ${displayHosts} e indique o número de acompanhantes.`,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.background,
        gradientTo: theme.gradientTo,
        gradientAngle: 160,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Cormorant Garamond',
        fontSize: 'lg',
        textAlign: 'center',
        paddingY: 'normal',
        animation: { type: 'fade-up', speed: 1, intensity: 1, durationMs: 850, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [],
        data: {},
      },
      {
        id: 'sec-contacts',
        type: 'contacts',
        title: 'Contactos & Organização',
        subtitle: `Organização · ${displayHosts}`,
        body: `Para qualquer dúvida sobre alojamento, acessos ou horários do evento de ${displayHosts}, contacte-nos via WhatsApp.`,
        visible: true,
        backgroundType: 'gradient',
        backgroundColor: theme.surface,
        gradientTo: theme.gradientTo,
        gradientAngle: 180,
        backgroundMediaUrl: '',
        photoStyle: 'fade-bottom',
        textColor: theme.text,
        accentColor: theme.accent,
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 'md',
        textAlign: 'center',
        paddingY: 'compact',
        animation: { type: 'fade-up', speed: 1, intensity: 1, durationMs: 750, direction: 'up', delayMs: 0, exitEffect: 'fade', bidirectional: true },
        elements: [{ id: 'el-end', kind: 'heart', label: 'Agradecimento Final', color: theme.accent, size: 32, opacity: 0.85, position: 'bottom' }],
        data: { whatsapp },
      },
    ],
  };
}
