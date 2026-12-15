import type Database from 'better-sqlite3';
import {
  EVENT_CATEGORIES,
  OPENING_CATALOG,
  THEME_PRESETS,
  buildDefaultInvitation,
  type AmbientEffectType,
  type OpeningType,
  type PhotoStyle,
} from '../../src/schemas/invitation.ts';

const ATTACHED_ASSETS = {
  envelopeSeloPolaroid:
    '/assets/aistudio/vFK2_muod7kPKMT5J0xy6si6bVRE3kGTvbTg2EX6auD2P7KJ7SrXPMdK-GKnF_iCWsG_eBR6m0E0TTGhF7vZdXvIog-qtyVPPldxqlMn-hUnkJbnhX8r99me9QCxUqeawJKpU-Vd5Ls6NcqE6GDHmto_waFCZhlNztHyNbfbF872NyY1K-Hgy7aPustuj9Af_396bcfd0.jfif',
  noiteFloralSchedule:
    '/assets/aistudio/k-z_dFg82Zrnea891SZnkAvVK8Igq-D8Qdm4B_Ce_HhZQDCrUIV1WoXhH7GVSg88HybEDSA6858cQ5UqFnrp46aaWVLDYj6r6YYGKrZnwftdpjXaXRw8r70RvQHBJFd_OznaV8Wo0otcV6wn29eHbtC9HS_8Src4xiTmeiDWOBNKplXdhmSyjpxgtakWeJak_2e640d34.jfif',
  olivaFloralMP: '/assets/aistudio/images__38__c2ff8add.jfif',
  casamentoVerdeOliva: '/assets/aistudio/images__37__c81632ef.jfif',
  editorialToscano:
    '/assets/aistudio/geDnQdxAbVqh5U0G_9ttLLO-MSrC7LEF4xuIj5AaXqY_ERsKJwG7Xt68b2gJq5dwkgOdPKP8kzU3lVBdiK7kkyEZ7uGliUfoNx88vUN8JdCDOp0BB8aVoWGldPyGeC6Xf3p96yAPpu8Yc8Kj-Boy2JHXh7HE9tnclKA9k_6ljfF37333wXjCPySLrU0I28Kl_aa0b52d5.jfif',
  xvAnosMariaClara: '/assets/aistudio/images__36__04c8deb0.jfif',
  quarentaAnosMaria: '/assets/aistudio/images__35__88da4ad6.jfif',
  verdeMusgoSelo: '/assets/aistudio/images__34__207bfe7f.jfif',
  outonoLuannaMario: '/assets/aistudio/images__33__9e20e8bd.jfif',
  pbOuroPauloDaiana: '/assets/aistudio/images__32__95eff2b5.jfif',
  porDoSolAnaPaulo: '/assets/aistudio/images__31__4b2bcbf6.jfif',
  eucaliptoValeriaMauricio: '/assets/aistudio/images__30__bae51a78.jfif',
  alice15AnosRosa: '/assets/aistudio/images__29__26d17f18.jfif',
  nevoaMarcelaRenato: '/assets/aistudio/images__28__43ac7503.jfif',
};

export function seedDatabase(db: Database.Database): void {
  const insertRole = db.prepare(`
    INSERT OR IGNORE INTO roles (id, slug, name, description, permissions_json)
    VALUES (?, ?, ?, ?, ?)
  `);

  const roles = [
    ['role_super_admin', 'super_admin', 'Administrador Principal', 'Controlo total da plataforma, planos, pagamentos e segurança', JSON.stringify(['*'])],
    ['role_admin', 'admin', 'Administrador', 'Gestão operacional de modelos, pagamentos e utilizadores', JSON.stringify(['manage_templates', 'manage_payments', 'manage_users'])],
    ['role_client', 'client', 'Cliente', 'Criação e publicação de convites digitais', JSON.stringify(['create_invitations', 'manage_own_guests'])],
    ['role_organizer', 'organizer', 'Organizador de Eventos', 'Gestão avançada de eventos e ingressos', JSON.stringify(['create_invitations', 'manage_events', 'manage_tickets'])],
    ['role_operator', 'ticket_operator', 'Operador de Validação', 'Leitura e validação de ingressos QR Code', JSON.stringify(['validate_tickets'])],
  ];

  for (const r of roles) insertRole.run(...r);

  const insertPlan = db.prepare(`
    INSERT OR IGNORE INTO plans (
      id, slug, name, tagline, price_monthly, currency,
      max_invitations, max_storage_mb, max_file_size_mb,
      allow_premium_templates, allow_cinematic_animations, allow_custom_music,
      remove_watermark, allow_tickets, allow_custom_domain, allow_team_management,
      features_json, is_recommended, is_active, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  insertPlan.run(
    'plan_free', 'free', 'Gratuito', 'Para experimentar a experiência INVITTA', 0, 'AOA',
    2, 50, 5, 0, 0, 0, 0, 0, 0, 0,
    JSON.stringify(['Modelos gratuitos curados', 'Até 2 convites activos', 'Aberturas clássicas', 'Link público e partilha WhatsApp', 'Marca de água INVITTA STUDIO']),
    0, 1
  );

  insertPlan.run(
    'plan_premium', 'premium', 'Premium', 'Ideal para casamentos, defesas e celebrações memoráveis', 1500000, 'AOA',
    15, 500, 25, 1, 1, 1, 1, 1, 0, 0,
    JSON.stringify(['Todos os modelos premium', 'Todas as 10 aberturas cinematográficas', 'Música de fundo personalizada', 'Sem marca de água', 'Estatísticas detalhadas e 500 MB de espaço', 'Emissão de até 100 ingressos QR']),
    1, 2
  );

  insertPlan.run(
    'plan_pro', 'pro', 'Profissional / Empresarial', 'Para agências, organizadores e eventos corporativos', 3500000, 'AOA',
    100, 2500, 50, 1, 1, 1, 1, 1, 1, 1,
    JSON.stringify(['Convites ilimitados (até 100 activos)', 'Ingressos com QR Code e equipa de portaria', 'Gestão avançada de convidados', 'Domínio personalizado', 'Identidade visual própria', '2.5 GB de armazenamento multimédia']),
    0, 3
  );

  // Migração segura de bases de dados antigas em EUR para Kuanza Angolano (AOA)
  db.prepare(`UPDATE plans SET currency = 'AOA', features_json = ? WHERE id = 'plan_free' AND currency = 'EUR'`).run(
    JSON.stringify(['Modelos gratuitos curados', 'Até 2 convites activos', 'Aberturas clássicas', 'Link público e partilha WhatsApp', 'Marca de água INVITTA STUDIO'])
  );
  db.prepare(`UPDATE plans SET currency = 'AOA', price_monthly = 1500000, features_json = ? WHERE id = 'plan_premium' AND (currency = 'EUR' OR price_monthly = 1900)`).run(
    JSON.stringify(['Todos os modelos premium', 'Todas as 10 aberturas cinematográficas', 'Música de fundo personalizada', 'Sem marca de água', 'Estatísticas detalhadas e 500 MB de espaço', 'Emissão de até 100 ingressos QR'])
  );
  db.prepare(`UPDATE plans SET currency = 'AOA', name = 'Profissional / Empresarial', price_monthly = 3500000, features_json = ? WHERE id = 'plan_pro' AND (currency = 'EUR' OR price_monthly = 4900 OR name = 'Pro / Business')`).run(
    JSON.stringify(['Convites ilimitados (até 100 activos)', 'Ingressos com QR Code e equipa de portaria', 'Gestão avançada de convidados', 'Domínio personalizado', 'Identidade visual própria', '2.5 GB de armazenamento multimédia'])
  );
  db.prepare(`UPDATE payments SET currency = 'AOA' WHERE currency = 'EUR'`).run();
  db.prepare(`UPDATE ticket_categories SET currency = 'AOA' WHERE currency = 'EUR'`).run();

  const upsertCategory = db.prepare(`
    INSERT INTO template_categories (id, slug, name, description, icon_name, default_fields_json, is_active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      default_fields_json = excluded.default_fields_json,
      sort_order = excluded.sort_order
  `);

  EVENT_CATEGORIES.forEach((cat, idx) => {
    upsertCategory.run(
      `cat_${cat.slug}`,
      cat.slug,
      cat.name,
      cat.description,
      'Sparkles',
      JSON.stringify(cat.fields),
      idx + 1
    );
  });

  const insertPreset = db.prepare(`
    INSERT OR IGNORE INTO animation_presets (id, slug, name, kind, description, min_plan_slug, config_json, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const op of OPENING_CATALOG) {
    insertPreset.run(
      `preset_op_${op.type}`,
      op.type,
      op.name,
      'opening',
      op.description,
      op.tier,
      JSON.stringify({ durationMs: 2400 }),
    );
  }

  const scrollPresets = [
    ['fade-up', 'Elevação Suave (Fade Up)', 'Entrada vertical bidireccional suave', 'free'],
    ['zoom-in', 'Zoom Cinematográfico', 'Aproximação gradual sincronizada com o scroll', 'free'],
    ['word-reveal', 'Revelação Tipográfica', 'Texto surge com elegância editorial', 'premium'],
    ['parallax-3d', 'Parallax 3D', 'Camadas com profundidade e deslocamento diferencial', 'premium'],
    ['blur-reveal', 'Foco Progressivo', 'Desfoque dissolve-se à medida que entra no ecrã', 'premium'],
    ['progressive-image', 'Galeria Progressiva', 'Fotografias revelam-se em sequência fluida', 'free'],
  ];

  for (const [slug, name, desc, minPlan] of scrollPresets) {
    insertPreset.run(`preset_sc_${slug}`, slug, name, 'scroll', desc, minPlan, '{}');
  }

  const ambientPresets = [
    ['gold-particles', 'Partículas Douradas', 'Brilhos dourados flutuantes em baixa densidade', 'free'],
    ['rose-petals', 'Pétalas de Rosa', 'Pétalas românticas em queda lenta contínua', 'premium'],
    ['light-shimmer', 'Iluminação Ambiente', 'Halo luminoso suave sobre o cabeçalho', 'free'],
  ];

  for (const [slug, name, desc, minPlan] of ambientPresets) {
    insertPreset.run(`preset_am_${slug}`, slug, name, 'ambient', desc, minPlan, '{}');
  }

  const upsertTemplate = db.prepare(`
    INSERT INTO invitation_templates (
      id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, is_personal, schema_json, preview_accent
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      category_id = excluded.category_id,
      name = excluded.name,
      description = excluded.description,
      style_tag = excluded.style_tag,
      palette_json = excluded.palette_json,
      opening_type = excluded.opening_type,
      is_premium = excluded.is_premium,
      schema_json = excluded.schema_json,
      preview_accent = excluded.preview_accent,
      updated_at = datetime('now')
  `);

  const templateSpecs: Array<{
    id: string;
    slug: string;
    categorySlug: string;
    name: string;
    description: string;
    styleTag: string;
    themeId: string;
    opening: OpeningType;
    isPremium: number;
    sampleTitle: string;
    previewImageUrl: string;
    photoStyle: PhotoStyle;
    ambientEffect?: AmbientEffectType;
    doorColor?: string;
    details: Record<string, string>;
  }> = [
    // --- 14 MODELOS INSPIRADOS NAS IMAGENS ENVIADAS ---
    {
      id: 'tpl_envelope_selo_polaroid',
      slug: 'envelope-selo-polaroid',
      categorySlug: 'casamentos',
      name: 'Envelope Selo Dourado & Retrato',
      description: 'Envelope cinza-oliva com selo de cera dourada, carta editorial e fotografia em retrato editável.',
      styleTag: 'Editorial Romântico',
      themeId: 'champagne-ivory',
      opening: 'wax-envelope',
      isPremium: 0,
      sampleTitle: 'Beatriz & Miguel',
      previewImageUrl: ATTACHED_ASSETS.envelopeSeloPolaroid,
      photoStyle: 'polaroid',
      ambientEffect: 'gold-particles',
      doorColor: '#5B594F',
      details: {
        hosts: 'Beatriz & Miguel',
        quote: 'Juntos com as nossas famílias convidamos para celebrar o nosso casamento.',
        eventDate: '2026-08-30',
        ceremonyTime: '15:00',
        ceremonyVenue: 'Conservatório das Camélias, Sintra',
        dressCode: 'Clássico Marfim & Ouro',
      },
    },
    {
      id: 'tpl_noite_floral_schedule',
      slug: 'noite-floral-cronograma',
      categorySlug: 'casamentos',
      name: 'Noite Floral & Cronograma',
      description: 'Fundo preto dramático com peónias marfim, degradê nocturno e linha temporal completa.',
      styleTag: 'Dramático Nocturno',
      themeId: 'obsidian-gold',
      opening: 'light-reveal',
      isPremium: 1,
      sampleTitle: 'Raquel & Gonçalo',
      previewImageUrl: ATTACHED_ASSETS.noiteFloralSchedule,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: {
        hosts: 'Raquel & Gonçalo',
        quote: 'Uma noite inesquecível sob luz de velas e flores de marfim.',
        eventDate: '2026-08-16',
        ceremonyTime: '18:00',
        ceremonyVenue: 'Casa Atlântica, Luanda',
        dressCode: 'Traje de Gala / Elegante',
      },
    },
    {
      id: 'tpl_oliva_floral_mp',
      slug: 'oliva-floral-interativo',
      categorySlug: 'casamentos',
      name: 'Oliva Floral Interativo',
      description: 'Portas duplas verde oliva com selo floral, degradê sálvia e botões circulares de acção.',
      styleTag: 'Botânico Oliva',
      themeId: 'olive-botanical',
      opening: 'double-doors',
      isPremium: 0,
      sampleTitle: 'Maria Eduarda & Pedro',
      previewImageUrl: ATTACHED_ASSETS.olivaFloralMP,
      photoStyle: 'oval-editorial',
      ambientEffect: 'light-shimmer',
      doorColor: '#4F6340',
      details: {
        hosts: 'Maria Eduarda & Pedro Regueira',
        quote: 'O amor tudo sofre, tudo crê, tudo espera, tudo suporta.',
        eventDate: '2026-09-20',
        ceremonyTime: '19:00',
        ceremonyVenue: 'Espaço Alvorada & Eventos',
        dressCode: 'Verde Oliva, Marfim e Neutros',
      },
    },
    {
      id: 'tpl_casamento_verde_oliva',
      slug: 'casamento-verde-oliva',
      categorySlug: 'casamentos',
      name: 'Casamento Verde Oliva Real',
      description: 'Abertura com selo verde oliva e eucalipto, cartão luminoso e confirmação instantânea.',
      styleTag: 'Verde Oliva',
      themeId: 'olive-botanical',
      opening: 'wax-envelope',
      isPremium: 0,
      sampleTitle: 'Juliana & Hugo',
      previewImageUrl: ATTACHED_ASSETS.casamentoVerdeOliva,
      photoStyle: 'fade-bottom',
      ambientEffect: 'gold-particles',
      doorColor: '#566945',
      details: {
        hosts: 'Juliana & Hugo',
        parents: 'Com a bênção de Deus e dos nossos pais',
        quote: 'O amor é paciente, o amor é bondoso.',
        eventDate: '2026-06-30',
        ceremonyTime: '18:30',
        ceremonyVenue: 'Igreja Matriz & Quinta das Oliveiras',
      },
    },
    {
      id: 'tpl_editorial_toscano',
      slug: 'editorial-toscano-minimal',
      categorySlug: 'casamentos',
      name: 'Editorial Toscano Minimalista',
      description: 'Estética minimalista em degradê creme, monograma circular e ilustrações finas.',
      styleTag: 'Editorial Toscano',
      themeId: 'champagne-ivory',
      opening: 'sliding-letter',
      isPremium: 1,
      sampleTitle: 'Helena & Mateus',
      previewImageUrl: ATTACHED_ASSETS.editorialToscano,
      photoStyle: 'oval-editorial',
      ambientEffect: 'light-shimmer',
      details: {
        hosts: 'Helena & Mateus',
        quote: 'Quinta Aurélia — Três dias de celebração, gastronomia e arte.',
        eventDate: '2027-09-18',
        ceremonyTime: '17:00',
        ceremonyVenue: 'Quinta Aurélia, Vale do Sol',
        dressCode: 'Traje de Gala Opcional',
      },
    },
    {
      id: 'tpl_xv_anos_gala_dourada',
      slug: 'xv-anos-gala-dourada',
      categorySlug: 'aniversarios',
      name: 'XV Anos Gala Dourada',
      description: 'Foto de debutante em degradê escuro cinematográfico, coroa dourada e brilhos de festa.',
      styleTag: 'Debutante Dourado',
      themeId: 'obsidian-gold',
      opening: 'cinematic-zoom',
      isPremium: 1,
      sampleTitle: 'Maria Clara — XV Anos',
      previewImageUrl: ATTACHED_ASSETS.xvAnosMariaClara,
      photoStyle: 'fade-bottom',
      ambientEffect: 'gold-particles',
      details: {
        honoree: 'Maria Clara — XV Anos',
        quote: 'Infância uma saudade, juventude uma esperança. Convida para o seu Baile de Máscaras.',
        eventDate: '2026-05-18',
        ceremonyTime: '19:00',
        ceremonyVenue: 'Salão Imperial das Artes',
        dressCode: 'Gala & Máscara Dourada',
      },
    },
    {
      id: 'tpl_40_anos_polaroid',
      slug: 'quarenta-anos-polaroid',
      categorySlug: 'aniversarios',
      name: '40 Anos Retrato Festivo',
      description: 'Fotografia em retrato editável com balões metálicos, degradê champanhe e confetes dourados.',
      styleTag: 'Festa Champanhe',
      themeId: 'champagne-ivory',
      opening: 'gift-box',
      isPremium: 0,
      sampleTitle: '40 Anos da Maria',
      previewImageUrl: ATTACHED_ASSETS.quarentaAnosMaria,
      photoStyle: 'polaroid',
      ambientEffect: 'gold-particles',
      details: {
        honoree: '40 da Maria',
        quote: 'Você é meu convidado especial para celebrar comigo os meus 40 anos.',
        eventDate: '2026-10-28',
        ceremonyTime: '20:00',
        ceremonyVenue: 'Terraço Jardim das Flores',
        dressCode: 'Branco & Toque Dourado',
      },
    },
    {
      id: 'tpl_verde_musgo_selo',
      slug: 'verde-musgo-selo-real',
      categorySlug: 'casamentos',
      name: 'Portas Musgo & Selo Real',
      description: 'Portas duplas verde musgo lacradas com monograma em cera e interior floral.',
      styleTag: 'Clássico Musgo',
      themeId: 'olive-botanical',
      opening: 'double-doors',
      isPremium: 1,
      sampleTitle: 'Jairo Filho & Gavani',
      previewImageUrl: ATTACHED_ASSETS.verdeMusgoSelo,
      photoStyle: 'fade-bottom',
      ambientEffect: 'light-shimmer',
      doorColor: '#4E5D3D',
      details: {
        hosts: 'Jairo Filho & Gavani',
        quote: 'No seu coração o homem planeia o seu caminho, mas o amor determina os seus passos.',
        eventDate: '2026-09-16',
        ceremonyTime: '17:00',
        ceremonyVenue: 'Recanto das Flores',
      },
    },
    {
      id: 'tpl_outono_degrade_romantico',
      slug: 'outono-degrade-romantico',
      categorySlug: 'casamentos',
      name: 'Outono Romântico Degradê',
      description: 'Foto do casal fundida em degradê suave creme e dourado com secção dedicada aos pais.',
      styleTag: 'Degradê Outono',
      themeId: 'terracotta-warm',
      opening: 'cinematic-zoom',
      isPremium: 1,
      sampleTitle: 'Luanna & Mário',
      previewImageUrl: ATTACHED_ASSETS.outonoLuannaMario,
      photoStyle: 'fade-bottom',
      ambientEffect: 'gold-particles',
      details: {
        hosts: 'Luanna & Mário',
        parents: 'Com as bênçãos dos nossos pais e famílias',
        quote: 'Acima de tudo, tenham amor, pois o amor une perfeitamente todas as coisas.',
        eventDate: '2026-10-28',
        ceremonyTime: '19:00',
        ceremonyVenue: 'Quinta do Outono Dourado',
      },
    },
    {
      id: 'tpl_pb_ouro_classico',
      slug: 'branco-ouro-fotografico',
      categorySlug: 'casamentos',
      name: 'Branco & Ouro Fotográfico',
      description: 'Retrato do casal com degradê branco luminoso, alianças douradas e folhagens delicadas.',
      styleTag: 'Fotográfico Clássico',
      themeId: 'champagne-ivory',
      opening: 'light-reveal',
      isPremium: 0,
      sampleTitle: 'Paulo & Daiana',
      previewImageUrl: ATTACHED_ASSETS.pbOuroPauloDaiana,
      photoStyle: 'fade-bottom',
      ambientEffect: 'light-shimmer',
      details: {
        hosts: 'Paulo & Daiana',
        quote: 'Celebrando o amor com elegância intemporal.',
        eventDate: '2026-08-20',
        ceremonyTime: '20:00',
        ceremonyVenue: 'Igreja dos Milagres & Salão Nobre',
      },
    },
    {
      id: 'tpl_por_do_sol_dourado',
      slug: 'por-do-sol-moldura-dourada',
      categorySlug: 'casamentos',
      name: 'Pôr-do-Sol Moldura Dourada',
      description: 'Foto cinematográfica em degradê âmbar quente com moldura dourada fina e estrelas suaves.',
      styleTag: 'Cinematográfico Âmbar',
      themeId: 'sunset-amber',
      opening: 'cinematic-zoom',
      isPremium: 1,
      sampleTitle: 'Ana & Paulo',
      previewImageUrl: ATTACHED_ASSETS.porDoSolAnaPaulo,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: {
        hosts: 'Ana & Paulo',
        quote: 'Sob a luz dourada do entardecer, dizemos sim para sempre.',
        eventDate: '2026-05-04',
        ceremonyTime: '19:30',
        ceremonyVenue: 'Espaço Villa Atlântica',
      },
    },
    {
      id: 'tpl_botanico_eucalipto',
      slug: 'botanico-eucalipto-aquarela',
      categorySlug: 'casamentos',
      name: 'Eucalipto Aquarela & 5 Acções',
      description: 'Folhagens verdes suaves em degradê marfim com acesso rápido a cerimónia, recepção e presentes.',
      styleTag: 'Aquarela Botânica',
      themeId: 'olive-botanical',
      opening: 'wax-envelope',
      isPremium: 0,
      sampleTitle: 'Valéria & Maurício',
      previewImageUrl: ATTACHED_ASSETS.eucaliptoValeriaMauricio,
      photoStyle: 'fade-bottom',
      ambientEffect: 'light-shimmer',
      details: {
        hosts: 'Valéria & Maurício',
        quote: 'O amor jamais acabará.',
        eventDate: '2026-04-26',
        ceremonyTime: '16:30',
        ceremonyVenue: 'Igreja da Alegria & Salão Fest',
      },
    },
    {
      id: 'tpl_alice_15_anos_rosa',
      slug: 'alice-15-anos-rosa-pastel',
      categorySlug: 'aniversarios',
      name: 'Rosa Pastel & Borboletas',
      description: 'Degradê rosa seda romântico, ilustração editável, balões pastel e atmosfera de sonho.',
      styleTag: 'Rosa Pastel',
      themeId: 'blush-rose',
      opening: 'gift-box',
      isPremium: 0,
      sampleTitle: 'Alice — 15 Anos',
      previewImageUrl: ATTACHED_ASSETS.alice15AnosRosa,
      photoStyle: 'fade-bottom',
      ambientEffect: 'rose-petals',
      details: {
        honoree: 'Alice — 15 Anos',
        quote: 'Venha celebrar essa data especial comigo!',
        eventDate: '2026-10-26',
        ceremonyTime: '19:00',
        ceremonyVenue: 'Espaço Jardim Encantado',
      },
    },
    {
      id: 'tpl_nevoa_branca_romantica',
      slug: 'nevoa-branca-romantica',
      categorySlug: 'casamentos',
      name: 'Névoa Branca Romântica',
      description: 'Foto do casal envolta em degradê névoa branca suave, monograma entrelaçado e flores brancas.',
      styleTag: 'Névoa Suave',
      themeId: 'champagne-ivory',
      opening: 'double-doors',
      isPremium: 1,
      sampleTitle: 'Marcela & Renato',
      previewImageUrl: ATTACHED_ASSETS.nevoaMarcelaRenato,
      photoStyle: 'fade-bottom',
      ambientEffect: 'rose-petals',
      details: {
        hosts: 'Marcela & Renato',
        quote: 'Convidam para a cerimónia e recepção do seu casamento.',
        eventDate: '2027-09-28',
        ceremonyTime: '16:30',
        ceremonyVenue: 'Sítio Catarina, Jardim das Rosas',
      },
    },

    // --- MODELOS COLORIDOS & CINEMATOGRÁFICOS PARA TODAS AS OUTRAS CATEGORIAS ---
    {
      id: 'tpl_soiree_borgonha',
      slug: 'soiree-borgonha-ouro',
      categorySlug: 'festas-privadas',
      name: 'Noite de Gala Borgonha & Ouro',
      description: 'Degradê profundo vinho borgonha com cortinas de teatro e partículas douradas.',
      styleTag: 'Borgonha Veludo',
      themeId: 'burgundy-velvet',
      opening: 'theater-curtains',
      isPremium: 1,
      sampleTitle: 'Festa de Outono na Baía',
      previewImageUrl: ATTACHED_ASSETS.noiteFloralSchedule,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { hosts: 'Festa Privada na Baía', eventDate: '2026-10-24', ceremonyTime: '21:00', ceremonyVenue: 'Pavilhão Atlântico, Benguela' },
    },
    {
      id: 'tpl_gala_safira_corp',
      slug: 'gala-safira-corporativa',
      categorySlug: 'corporativo',
      name: 'Gala Safira & Prata',
      description: 'Degradê azul safira executivo com feixe de luz cinematográfica para galas e prémios.',
      styleTag: 'Executivo Safira',
      themeId: 'royal-sapphire',
      opening: 'light-reveal',
      isPremium: 1,
      sampleTitle: 'Gala Lusitânia 2026',
      previewImageUrl: ATTACHED_ASSETS.editorialToscano,
      photoStyle: 'framed-gold',
      ambientEffect: 'light-shimmer',
      details: { company: 'Grupo Lusitânia', eventTitle: 'Gala Anual de Liderança', eventDate: '2026-11-12', ceremonyTime: '19:30', ceremonyVenue: 'Hotel Tivoli Avenida, Lisboa' },
    },
    {
      id: 'tpl_congresso_atlantico',
      slug: 'congresso-atlantico',
      categorySlug: 'congressos',
      name: 'Simpósio Atlântico',
      description: 'Degradê azul noite e prata com zoom 3D e agenda completa de painéis.',
      styleTag: 'Conferência Moderna',
      themeId: 'royal-sapphire',
      opening: 'cinematic-zoom',
      isPremium: 0,
      sampleTitle: 'Simpósio Internacional 2026',
      previewImageUrl: ATTACHED_ASSETS.editorialToscano,
      photoStyle: 'fade-bottom',
      ambientEffect: 'light-shimmer',
      details: { eventTitle: 'Simpósio Internacional de Arquitectura', organizer: 'Instituto Atlântico', eventDate: '2026-10-08', ceremonyTime: '09:00', ceremonyVenue: 'Centro Cultural de Belém' },
    },
    {
      id: 'tpl_teatro_festival',
      slug: 'teatro-sinfonico',
      categorySlug: 'espectaculos',
      name: 'Cortinas do Coliseu',
      description: 'Cortinas de teatro em veludo com degradê obsidiana e ouro para espectáculos e festivais.',
      styleTag: 'Palco & Cinema',
      themeId: 'obsidian-gold',
      opening: 'theater-curtains',
      isPremium: 1,
      sampleTitle: 'Noite Sinfónica à Luz das Velas',
      previewImageUrl: ATTACHED_ASSETS.xvAnosMariaClara,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { eventTitle: 'Noite Sinfónica à Luz das Velas', eventDate: '2026-09-05', ceremonyTime: '21:00', ceremonyVenue: 'Coliseu dos Recreios' },
    },
    {
      id: 'tpl_carta_pedido',
      slug: 'carta-intima-lavanda',
      categorySlug: 'pedidos',
      name: 'Carta ao Luar & Lavanda',
      description: 'Degradê lavanda romântico e rosa pérola com carta que desliza para fora do envelope.',
      styleTag: 'Lavanda Romântica',
      themeId: 'lavender-dream',
      opening: 'sliding-letter',
      isPremium: 0,
      sampleTitle: 'Para a Inês — Uma Pergunta Especial',
      previewImageUrl: ATTACHED_ASSETS.outonoLuannaMario,
      photoStyle: 'fade-bottom',
      ambientEffect: 'rose-petals',
      details: { recipient: 'Inês', sender: 'Tiago', eventDate: '2026-06-21', ceremonyTime: '19:30', ceremonyVenue: 'Miradouro de Santa Luzia' },
    },
    {
      id: 'tpl_formatura_reitoria',
      slug: 'formatura-honra',
      categorySlug: 'formaturas',
      name: 'Cerimónia de Grau & Ouro',
      description: 'Livro que se abre em degradê azul académico e dourado para colação de grau e baile.',
      styleTag: 'Académico Gala',
      themeId: 'academic-navy',
      opening: 'open-book',
      isPremium: 0,
      sampleTitle: 'Formatura da Beatriz',
      previewImageUrl: ATTACHED_ASSETS.porDoSolAnaPaulo,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { graduate: 'Beatriz Monteiro', institution: 'Universidade do Porto', eventDate: '2026-07-18', ceremonyTime: '17:00', ceremonyVenue: 'Aula Magna' },
    },
    {
      id: 'tpl_apresentacao_projecto',
      slug: 'lancamento-horizonte-3d',
      categorySlug: 'projectos',
      name: 'Estreia Horizonte Partículas',
      description: 'Transformação de partículas douradas sobre degradê escuro para empresas e lançamentos.',
      styleTag: 'Inovação & Design',
      themeId: 'obsidian-gold',
      opening: 'particle-morph',
      isPremium: 1,
      sampleTitle: 'Lançamento Estúdio Horizonte',
      previewImageUrl: ATTACHED_ASSETS.noiteFloralSchedule,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { projectTitle: 'Estúdio Horizonte 2026', presenter: 'Estúdio Forma & Luz', eventDate: '2026-09-29', ceremonyTime: '18:00', ceremonyVenue: 'Centro Cultural de Luanda' },
    },
    {
      id: 'tpl_defesa_magna',
      slug: 'defesa-magna',
      categorySlug: 'defesas-academicas',
      name: 'Livro Académico Magna',
      description: 'Degradê ardósia e marfim com abertura em livro, orientador, júri, instituição e sala.',
      styleTag: 'Editorial Académico',
      themeId: 'academic-navy',
      opening: 'open-book',
      isPremium: 0,
      sampleTitle: 'Defesa de Mestrado — João Almeida',
      previewImageUrl: ATTACHED_ASSETS.editorialToscano,
      photoStyle: 'framed-gold',
      ambientEffect: 'light-shimmer',
      details: {
        studentName: 'João Pedro Almeida',
        thesisTitle: 'Arquitectura Sustentável e Eficiência Energética em Património Histórico',
        institution: 'Universidade de Coimbra',
        course: 'Mestrado Integrado em Arquitectura',
        advisor: 'Prof. Doutora Helena Vasconcelos',
        jury: 'Prof. Dr. Carlos Mendes, Prof. Dr. Rui Nogueira',
        eventDate: '2026-07-10',
        ceremonyTime: '14:30',
        ceremonyVenue: 'Sala dos Capelos — Piso 2, Sala 204',
      },
    },
    {
      id: 'tpl_jardim_baptizado',
      slug: 'jardim-botanico',
      categorySlug: 'baptizados',
      name: 'Baptizado Jardim & Pérola',
      description: 'Degradê suave sálvia e marfim com envelope lacrado e folhagens delicadas.',
      styleTag: 'Orgânico Pastel',
      themeId: 'olive-botanical',
      opening: 'wax-envelope',
      isPremium: 0,
      sampleTitle: 'Baptizado da Sofia',
      previewImageUrl: ATTACHED_ASSETS.eucaliptoValeriaMauricio,
      photoStyle: 'oval-editorial',
      ambientEffect: 'light-shimmer',
      details: { honoree: 'Sofia', parents: 'Mariana & Diogo', eventDate: '2026-08-22', ceremonyTime: '11:30', ceremonyVenue: 'Capela de São Pedro, Cascais' },
    },
    {
      id: 'tpl_estreia_maison',
      slug: 'inauguracao-maison',
      categorySlug: 'inauguracoes',
      name: 'Porta Clássica Miramar',
      description: 'Porta antiga com puxador dourado e degradê terracota & mel para inaugurações.',
      styleTag: 'Arquitectónico Mel',
      themeId: 'terracotta-warm',
      opening: 'antique-door',
      isPremium: 1,
      sampleTitle: 'Inauguração Casa Valmont',
      previewImageUrl: ATTACHED_ASSETS.porDoSolAnaPaulo,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { brandName: 'Casa Valmont', eventDate: '2026-10-15', ceremonyTime: '19:00', ceremonyVenue: 'Avenida Comandante Gika, Luanda' },
    },
    {
      id: 'tpl_personalizado_lavanda',
      slug: 'personalizado-lavanda-sonho',
      categorySlug: 'personalizados',
      name: 'Sonho Lavanda & Ouro',
      description: 'Tela livre em degradê lavanda e pérola com foto editável e animações cinematográficas.',
      styleTag: 'Livre Colorido',
      themeId: 'lavender-dream',
      opening: 'cinematic-zoom',
      isPremium: 0,
      sampleTitle: 'Celebração Especial',
      previewImageUrl: ATTACHED_ASSETS.alice15AnosRosa,
      photoStyle: 'fade-bottom',
      ambientEffect: 'rose-petals',
      details: { eventTitle: 'Celebração Especial', eventDate: '2026-12-05', ceremonyTime: '19:00', ceremonyVenue: 'Salão das Artes' },
    },
    {
      id: 'tpl_palacio_dourado',
      slug: 'palacio-dourado',
      categorySlug: 'casamentos',
      name: 'Palácio Dourado',
      description: 'Portas duplas majestosas com degradê dourado imperial e retrato em moldura clássica.',
      styleTag: 'Imperial Dourado',
      themeId: 'champagne-ivory',
      opening: 'double-doors',
      isPremium: 1,
      sampleTitle: 'Leonor & Duarte',
      previewImageUrl: ATTACHED_ASSETS.verdeMusgoSelo,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { hosts: 'Leonor & Duarte', quote: 'Um palácio de memórias para celebrar o nosso sim.', eventDate: '2026-09-12', ceremonyTime: '17:00', ceremonyVenue: 'Palácio de Seteais, Sintra' },
    },
    {
      id: 'tpl_seda_romantica',
      slug: 'seda-romantica',
      categorySlug: 'casamentos',
      name: 'Seda & Selo de Cera',
      description: 'Envelope em seda marfim com selo lacrado a cera e fotografia romântica em degradê.',
      styleTag: 'Seda Editorial',
      themeId: 'blush-rose',
      opening: 'wax-envelope',
      isPremium: 0,
      sampleTitle: 'Catarina & Gonçalo',
      previewImageUrl: ATTACHED_ASSETS.nevoaMarcelaRenato,
      photoStyle: 'fade-bottom',
      ambientEffect: 'rose-petals',
      details: { hosts: 'Catarina & Gonçalo', quote: 'Entre pétalas e promessas, esperamos por si.', eventDate: '2026-07-24', ceremonyTime: '16:30', ceremonyVenue: 'Quinta da Marinha' },
    },
    {
      id: 'tpl_gala_noite',
      slug: 'gala-noite-obsidiana',
      categorySlug: 'corporativo',
      name: 'Gala Obsidiana',
      description: 'Degradê obsidiana cinematográfico com moldura dourada para noites de gala e prémios.',
      styleTag: 'Nocturno Luxo',
      themeId: 'obsidian-gold',
      opening: 'light-reveal',
      isPremium: 1,
      sampleTitle: 'Gala Áurea 2026',
      previewImageUrl: ATTACHED_ASSETS.noiteFloralSchedule,
      photoStyle: 'framed-gold',
      ambientEffect: 'gold-particles',
      details: { company: 'Fundação Áurea', eventTitle: 'Gala Anual Obsidiana', eventDate: '2026-11-28', ceremonyTime: '20:00', ceremonyVenue: 'Palácio da Bolsa, Porto' },
    },
    {
      id: 'tpl_aniversario_atelier',
      slug: 'atelier-champagne',
      categorySlug: 'aniversarios',
      name: 'Estúdio Champanhe',
      description: 'Aniversário luminoso em degradê champanhe com retrato festivo e confetes suaves.',
      styleTag: 'Celebrar Champanhe',
      themeId: 'champagne-ivory',
      opening: 'gift-box',
      isPremium: 0,
      sampleTitle: '30 Anos — Sofia Ribeiro',
      previewImageUrl: ATTACHED_ASSETS.quarentaAnosMaria,
      photoStyle: 'polaroid',
      ambientEffect: 'gold-particles',
      details: { honoree: '30 Anos — Sofia Ribeiro', quote: 'Um brinde dourado a uma nova década de sonhos.', eventDate: '2026-10-10', ceremonyTime: '20:30', ceremonyVenue: 'Salão das Palmeiras, Luanda' },
    },
  ];

  for (const t of templateSpecs) {
    const theme = THEME_PRESETS.find((th) => th.id === t.themeId) || THEME_PRESETS[0];
    const doc = buildDefaultInvitation(
      t.categorySlug,
      t.sampleTitle,
      t.details,
      t.opening,
      t.themeId,
      {
        heroPhotoUrl: t.previewImageUrl,
        galleryUrls: t.previewImageUrl ? [t.previewImageUrl] : [],
        photoStyle: t.photoStyle,
        ambientEffect: t.ambientEffect,
        doorColor: t.doorColor,
      },
    );
    upsertTemplate.run(
      t.id,
      t.slug,
      `cat_${t.categorySlug}`,
      t.name,
      t.description,
      t.styleTag,
      JSON.stringify({ ...theme, previewImageUrl: t.previewImageUrl }),
      t.opening,
      t.isPremium,
      JSON.stringify(doc),
      theme.accent
    );
  }

  // Global Platform Settings
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (setting_key, setting_value) VALUES (?, ?)
  `);

  const defaultSettings: Record<string, string> = {
    platform_name: 'INVITTA STUDIO',
    platform_slogan: 'Transforma momentos especiais em experiências inesquecíveis.',
    primary_domain: 'invittastudio.com',
    support_email: 'suporte@invittastudio.com',
    whatsapp_contact: '+244923456789',
    currency: 'AOA',
    language: 'pt-PT',
    watermark_text: 'INVITTA STUDIO',
    max_upload_mb_global: '50',
    storage_retention_days: '365',
    terms_text: 'Os convites publicados pertencem aos respectivos autores. É proibida a utilização abusiva ou envio de spam.',
    privacy_text: 'Os dados de convidados e confirmações de presença são protegidos e podem ser exportados ou eliminados a qualquer momento pelo titular da conta.',
    payment_bank_iban: '004000004414822210234 · Titular: NELOI A.M. CASSUADA',
    payment_multicaixa_entity: '942644781 · Titular: NELOI A.M. CASSUADA (Multicaixa Express)',
  };

  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  db.prepare(`UPDATE system_settings SET setting_value = 'AOA' WHERE setting_key = 'currency' AND setting_value = 'EUR'`).run();
  db.prepare(
    `UPDATE system_settings SET setting_value = ? WHERE setting_key = 'payment_bank_iban' AND (setting_value LIKE 'PT50%' OR setting_value LIKE '%Banco Invitta%' OR setting_value LIKE 'AO06 0040 0000 4567%')`,
  ).run(defaultSettings.payment_bank_iban);
  db.prepare(
    `UPDATE system_settings SET setting_value = ? WHERE setting_key = 'payment_multicaixa_entity' AND (setting_value NOT LIKE '%Multicaixa Express%' OR setting_value LIKE '%10542%')`,
  ).run(defaultSettings.payment_multicaixa_entity);
  db.prepare(`UPDATE system_settings SET setting_value = 'INVITTA STUDIO' WHERE setting_key = 'watermark_text' AND setting_value = 'Criado com INVITTA STUDIO'`).run();
  db.prepare(`UPDATE system_settings SET setting_value = '+244923456789' WHERE setting_key = 'whatsapp_contact' AND setting_value = '+351912345678'`).run();

  // Showcase user & public invitations
  const showcaseExists = db.prepare(`SELECT id FROM users WHERE id = 'user_showcase'`).get();
  if (!showcaseExists) {
    db.prepare(`
      INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified)
      VALUES ('user_showcase', 'galeria@invittastudio.internal', 'locked', 'locked', 'role_client', 'active', 1)
    `).run();
    db.prepare(`
      INSERT INTO user_profiles (user_id, full_name, company_name, timezone)
      VALUES ('user_showcase', 'Curadoria INVITTA STUDIO', 'INVITTA STUDIO', 'Africa/Luanda')
    `).run();
  }

  const demoWedding = buildDefaultInvitation(
    'casamentos',
    'Ana & Miguel',
    {
      hosts: 'Ana Beatriz & Miguel Duarte',
      parents: 'Com a bênção das nossas famílias',
      quote: 'O amor é paciente, o amor é bondoso — convidamos para celebrar o nosso dia.',
      eventDate: '2026-09-19',
      ceremonyTime: '16:00',
      ceremonyVenue: 'Salão Nobre das Palmeiras, Luanda',
      receptionVenue: 'Terraço Atlântico da Ilha',
      dressCode: 'Fato Escuro / Vestido Longo',
      whatsapp: '+244923456789',
    },
    'double-doors',
    'champagne-ivory',
    {
      heroPhotoUrl: ATTACHED_ASSETS.outonoLuannaMario,
      galleryUrls: [ATTACHED_ASSETS.outonoLuannaMario, ATTACHED_ASSETS.nevoaMarcelaRenato],
      photoStyle: 'fade-bottom',
      ambientEffect: 'gold-particles',
    },
  );
  demoWedding.showWatermark = false;

  const demoThesis = buildDefaultInvitation(
    'defesas-academicas',
    'Defesa de Dissertação — João Almeida',
    {
      studentName: 'João Pedro Almeida',
      thesisTitle: 'Arquitectura Sustentável e Eficiência Energética em Edifícios Históricos',
      institution: 'Universidade de Coimbra',
      course: 'Mestrado Integrado em Arquitectura',
      advisor: 'Prof. Doutora Helena Vasconcelos',
      jury: 'Prof. Dr. Carlos Mendes (Presidente), Prof. Dr. Rui Nogueira (Arguente)',
      eventDate: '2026-07-10',
      ceremonyTime: '14:30',
      ceremonyVenue: 'Sala dos Capelos — Piso 2, Sala 204',
      whatsapp: '+351919000888',
    },
    'open-book',
    'academic-navy',
    {
      heroPhotoUrl: ATTACHED_ASSETS.editorialToscano,
      galleryUrls: [ATTACHED_ASSETS.editorialToscano],
      photoStyle: 'framed-gold',
      ambientEffect: 'light-shimmer',
    },
  );
  demoThesis.showWatermark = false;

  const upsertProject = db.prepare(`
    INSERT INTO invitation_projects (id, user_id, template_id, category_slug, title, slug, status, visibility, draft_json)
    VALUES (?, 'user_showcase', ?, ?, ?, ?, 'published', 'public', ?)
    ON CONFLICT(id) DO UPDATE SET draft_json = excluded.draft_json
  `);
  const upsertPublished = db.prepare(`
    INSERT INTO invitations (id, project_id, user_id, slug, title, category_slug, published_json, og_title, og_description, visibility)
    VALUES (?, ?, 'user_showcase', ?, ?, ?, ?, ?, ?, 'public')
    ON CONFLICT(id) DO UPDATE SET published_json = excluded.published_json
  `);

  upsertProject.run('proj_demo_ana_miguel', 'tpl_outono_degrade_romantico', 'casamentos', 'Ana & Miguel', 'ana-miguel', JSON.stringify(demoWedding));
  upsertPublished.run(
    'inv_demo_ana_miguel',
    'proj_demo_ana_miguel',
    'ana-miguel',
    'Ana & Miguel',
    'casamentos',
    JSON.stringify(demoWedding),
    'Casamento Ana & Miguel — Convite Digital',
    'Convidamo-lo para celebrar o nosso casamento em Sintra.'
  );

  upsertProject.run('proj_demo_defesa_joao', 'tpl_defesa_magna', 'defesas-academicas', 'Defesa de Dissertação — João Almeida', 'defesa-joao', JSON.stringify(demoThesis));
  upsertPublished.run(
    'inv_demo_defesa_joao',
    'proj_demo_defesa_joao',
    'defesa-joao',
    'Defesa de Dissertação — João Almeida',
    'defesas-academicas',
    JSON.stringify(demoThesis),
    'Defesa de Dissertação — João Pedro Almeida',
    'Prova pública na Universidade de Coimbra. Consulte data, sala e júri.'
  );
}
