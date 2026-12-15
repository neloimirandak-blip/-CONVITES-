import { ArrowRight, ExternalLink, ShieldCheck, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../features/authentication/AuthContext.tsx';
import { EVENT_CATEGORIES, OPENING_CATALOG, formatKwanza } from '../schemas/invitation.ts';
import { apiFetch } from '../services/api.ts';

interface LandingPageProps {
  onEnterApp: (tab?: string, planId?: string) => void;
  onOpenPublicSlug: (slug: string) => void;
}

export function LandingPage({ onEnterApp, onOpenPublicSlug }: LandingPageProps) {
  const { user, bootstrapStatus, login, register, claimAdmin, adminPasscodeLogin } = useAuth();
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);
  const [showcaseTemplates, setShowcaseTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [authModal, setAuthModal] = useState<'login' | 'register' | 'claim_admin' | null>(null);
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);

  // Auth form fields
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ plans: Array<Record<string, unknown>> }>('/api/public/plans')
      .then((res) => setPlans(res.plans || []))
      .catch(() => {});
    apiFetch<{ templates: Array<Record<string, unknown>> }>('/api/public/templates')
      .then((res) => setShowcaseTemplates(res.templates || []))
      .catch(() => {});
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      if (authModal === 'login') {
        await login(email, password);
      } else if (authModal === 'register') {
        await register({ email, fullName, password, phone });
      } else if (authModal === 'claim_admin') {
        if (bootstrapStatus.hasEnvPasscode && passcode.trim()) {
          await adminPasscodeLogin(passcode);
        } else {
          await claimAdmin({ email, fullName, password });
        }
      }
      setAuthModal(null);
      if (pendingPlanId) {
        const chosen = pendingPlanId;
        setPendingPlanId(null);
        onEnterApp('billing', chosen);
      } else {
        onEnterApp();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erro de autenticação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111111]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="/" className="font-display text-xl font-semibold tracking-tight text-[#111111] whitespace-nowrap shrink-0">
            INVITTA STUDIO
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-600">
            <a href="#experiencias" className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0">
              Aberturas
            </a>
            <a href="#categorias" className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0">
              Categorias
            </a>
            <a href="#demonstracoes" className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0">
              Convites Vivos
            </a>
            <a href="#planos" className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0">
              Planos
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onEnterApp()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#111111] rounded-lg hover:bg-[#222222] transition-colors whitespace-nowrap shrink-0"
              >
                Abrir Estúdio
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPendingPlanId(null);
                  setAuthModal('login');
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#111111] rounded-lg hover:bg-[#222222] transition-colors whitespace-nowrap shrink-0"
              >
                Iniciar Sessão
              </button>
            )}
          </div>
        </div>
      </header>

      {/* First-Run Admin Claim Banner when no super_admin exists */}
      {!bootstrapStatus.hasSuperAdmin && (
        <div className="bg-[#111111] text-white border-b border-[#C6A769]/40">
          <div className="max-w-6xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#C6A769]" />
              <span>Configuração inicial pendente: defina o primeiro Administrador Principal da plataforma.</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthModal('claim_admin')}
              className="px-3.5 py-1.5 rounded-lg bg-[#C6A769] text-[#111111] font-semibold whitespace-nowrap"
            >
              Configurar Administrador
            </button>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium tracking-[0.22em] uppercase text-[#8E6F36]">
            Plataforma SaaS de Convites Digitais Cinematográficos
          </p>
          <h1 className="font-display text-4xl sm:text-6xl font-semibold tracking-tight text-[#111111] leading-[1.08] text-balance">
            Transforma momentos especiais em experiências inesquecíveis.
          </h1>
          <p className="text-base sm:text-lg text-neutral-600 max-w-xl leading-relaxed">
            Crie páginas interactivas com portas duplas que se abrem, envelopes lacrados, scroll bidireccional,
            confirmação RSVP, mapas e bilhética com QR Code validado no servidor.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => (user ? onEnterApp() : setAuthModal('register'))}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#111111] text-white text-xs font-semibold uppercase tracking-wider hover:bg-[#222222] transition-colors"
            >
              <span>{user ? 'Ir para o Painel' : 'Criar Conta Gratuita'}</span>
              <ArrowRight className="w-4 h-4 text-[#C6A769]" />
            </button>
            <button
              type="button"
              onClick={() => onOpenPublicSlug('ana-miguel')}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-[#111111] hover:bg-neutral-50 transition-colors"
            >
              <span>Experimentar Convite Vivo</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8E6F36]" />
            </button>
          </div>
        </div>

        {/* Architectural Foil Card Visual */}
        <div className="lg:col-span-5">
          <div className="bg-[#141414] text-white rounded-3xl p-8 sm:p-10 border border-[#C6A769]/40 shadow-xl space-y-6">
            <div className="flex items-center justify-between text-xs text-[#C6A769] font-mono-tabular">
              <span>Experiência Pública</span>
              <span>/i/ana-miguel</span>
            </div>
            <div className="border border-[#C6A769]/35 rounded-2xl p-8 text-center space-y-4 bg-[#1B1A17]">
              <div className="w-16 h-16 rounded-full border border-[#C6A769] mx-auto flex items-center justify-center font-display text-2xl text-[#C6A769]">
                AM
              </div>
              <p className="text-xs tracking-[0.25em] uppercase text-neutral-400">Portas Duplas Majestosas</p>
              <h2 className="font-display text-3xl text-white">Ana & Miguel</h2>
              <p className="text-xs text-neutral-300">19 de Setembro · Quinta da Bellavista</p>
              <button
                type="button"
                onClick={() => onOpenPublicSlug('ana-miguel')}
                className="w-full py-2.5 rounded-lg bg-[#C6A769] text-[#111111] text-xs font-semibold hover:opacity-95"
              >
                Abrir Demonstração Real
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Public Showcase Demos */}
      <section id="demonstracoes" className="border-y border-neutral-200 bg-white py-16">
        <div className="max-w-6xl mx-auto px-6 space-y-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#111111]">
              01. Links Independentes Prontos para WhatsApp
            </h2>
            <p className="text-sm text-neutral-600 mt-2">
              Cada convite publicado abre directamente no telemóvel sem exigir conta aos convidados.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="border border-neutral-200 rounded-2xl p-6 bg-[#FAF7F2] flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs text-[#8E6F36] font-mono-tabular">Casamentos · Portas Duplas</p>
                <h3 className="font-display text-2xl font-semibold mt-1">Ana & Miguel</h3>
                <p className="text-xs text-neutral-600 mt-1">
                  Inclui foto em degradê suave, contagem decrescente, cronograma, mapa com direcções e formulário RSVP integrado.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenPublicSlug('ana-miguel')}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#111111] underline underline-offset-4"
              >
                <span>Abrir /i/ana-miguel</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="border border-neutral-200 rounded-2xl p-6 bg-[#F6F7F9] flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs text-[#1E3A5F] font-mono-tabular">Defesas Académicas · Livro Editorial</p>
                <h3 className="font-display text-2xl font-semibold mt-1">Defesa de Mestrado — João Almeida</h3>
                <p className="text-xs text-neutral-600 mt-1">
                  Campos académicos dedicados para instituição, título da tese, orientador, júri e sala.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenPublicSlug('defesa-joao')}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#111111] underline underline-offset-4"
              >
                <span>Abrir /i/defesa-joao</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showcaseTemplates.length > 0 && (
            <div className="pt-6 space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#111111]">
                    Modelos Prontos com Degradê & Fotos Editáveis
                  </h3>
                  <p className="text-xs text-neutral-600 mt-1">
                    {showcaseTemplates.length} modelos cinematográficos disponíveis para casamentos, XV anos, empresas, cultura e academia.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (user ? onEnterApp() : setAuthModal('register'))}
                  className="text-xs font-semibold text-[#111111] underline underline-offset-4"
                >
                  Personalizar no Estúdio
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {showcaseTemplates.slice(0, 8).map((tpl) => {
                  let pal: Record<string, string> = {};
                  try {
                    pal = JSON.parse(String(tpl.palette_json || '{}')) as Record<string, string>;
                  } catch {
                    pal = {};
                  }
                  const bgStart = pal.background || '#1C1917';
                  const bgEnd = pal.gradientTo || '#2F2721';
                  const accent = pal.accent || String(tpl.preview_accent || '#C6A769');
                  const previewImg = pal.previewImageUrl;

                  return (
                    <div
                      key={String(tpl.id)}
                      className="rounded-2xl border border-neutral-200 overflow-hidden bg-white flex flex-col justify-between"
                    >
                      <div
                        className="relative h-48 p-4 flex flex-col justify-between border-b-2 overflow-hidden"
                        style={{
                          background: `linear-gradient(145deg, ${bgStart} 0%, ${bgEnd} 100%)`,
                          borderColor: accent,
                        }}
                      >
                        {previewImg && (
                          <>
                            <img
                              src={previewImg}
                              alt={String(tpl.name)}
                              referrerPolicy="no-referrer"
                              className="absolute inset-0 w-full h-full object-cover object-[50%_22%] opacity-100"
                            />
                            <div
                              className="absolute inset-0"
                              style={{
                                background:
                                  'linear-gradient(to top, rgba(14,12,10,0.84) 0%, rgba(14,12,10,0.14) 55%, transparent 100%)',
                              }}
                            />
                          </>
                        )}
                        <span className="relative z-10 text-[10px] uppercase tracking-widest text-white/90 font-medium">
                          {String(tpl.category_name)}
                        </span>
                        <p className="relative z-10 font-display text-xl text-white leading-tight drop-shadow-sm">
                          {String(tpl.name)}
                        </p>
                      </div>
                      <div className="p-3.5 flex items-center justify-between gap-2 text-xs">
                        <span className="text-neutral-500 truncate">{String(tpl.style_tag)}</span>
                        <button
                          type="button"
                          onClick={() => (user ? onEnterApp() : setAuthModal('register'))}
                          className="font-semibold text-[#111111] hover:underline shrink-0"
                        >
                          Editar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 10 Openings Library */}
      <section id="experiencias" className="max-w-6xl mx-auto px-6 py-16 space-y-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#111111]">
            02. Motor de Aberturas Cinematográficas
          </h2>
          <p className="text-sm text-neutral-600 mt-2">
            Dez experiências interactivas de entrada combinadas com animações bidireccionais no scroll.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {OPENING_CATALOG.map((op, i) => (
            <div key={op.type} className="bg-white border border-neutral-200 rounded-xl p-4 space-y-2">
              <p className="text-[11px] font-mono-tabular text-[#8E6F36]">
                {String(i + 1).padStart(2, '0')} · {op.tier === 'premium' ? 'Premium' : 'Base'}
              </p>
              <h3 className="text-sm font-semibold text-[#111111]">{op.name}</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">{op.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 13 Categories */}
      <section id="categorias" className="border-y border-neutral-200 bg-white py-16">
        <div className="max-w-6xl mx-auto px-6 space-y-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#111111]">
              03. Treze Categorias com Formulários Inteligentes
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {EVENT_CATEGORIES.map((c) => (
              <div key={c.slug} className="p-4 rounded-xl border border-neutral-200 bg-[#FAFAFA]">
                <h3 className="text-sm font-semibold text-[#111111]">{c.name}</h3>
                <p className="text-xs text-neutral-600 mt-1">{c.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing Plans */}
      <section id="planos" className="max-w-6xl mx-auto px-6 py-16 space-y-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#111111]">
            04. Planos Transparentes e Configuráveis
          </h2>
          <p className="text-sm text-neutral-600 mt-2">
            Comece gratuitamente e evolua conforme a dimensão dos seus eventos.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((pl) => {
            const features = JSON.parse(String(pl.features_json || '[]')) as string[];
            const isPaid =
              Boolean(pl.remove_watermark) ||
              Number(pl.price_monthly || 0) > 0 ||
              (String(pl.slug || '') !== 'free' && String(pl.slug || '') !== '');
            return (
              <div
                key={String(pl.id)}
                className={`bg-white rounded-2xl p-6 border flex flex-col justify-between gap-6 ${
                  pl.is_recommended ? 'border-[#C6A769]' : 'border-neutral-200'
                }`}
              >
                <div>
                  <p className="text-xs font-mono-tabular text-[#8E6F36]">
                    {pl.is_recommended ? 'Plano Recomendado' : String(pl.tagline)}
                  </p>
                  <h3 className="font-display text-2xl font-semibold mt-1">{String(pl.name)}</h3>
                  <p className="font-mono-tabular text-3xl font-semibold mt-3">
                    {formatKwanza(Number(pl.price_monthly || 0), String(pl.currency || 'AOA'))}
                    {Number(pl.price_monthly) > 0 && <span className="text-xs text-neutral-500 font-normal"> / mês</span>}
                  </p>
                  <p className="text-[11px] font-medium mt-1.5 text-neutral-600">
                    {isPaid
                      ? 'Sem marca de água · Pagamento Offline'
                      : 'Inclui marca de água INVITTA STUDIO'}
                  </p>
                  <ul className="mt-5 space-y-2 text-xs text-neutral-600">
                    {features.map((f, idx) => (
                      <li key={idx}>· {f}</li>
                    ))}
                  </ul>
                </div>
                {isPaid ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (user) {
                        onEnterApp('billing', String(pl.id));
                      } else {
                        setPendingPlanId(String(pl.id));
                        setAuthModal('register');
                      }
                    }}
                    className="w-full py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222] transition-colors"
                  >
                    Assinar Plano
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (user) {
                        onEnterApp();
                      } else {
                        setPendingPlanId(null);
                        setAuthModal('register');
                      }
                    }}
                    className="w-full py-2.5 rounded-lg border border-neutral-300 bg-white text-[#111111] text-xs font-semibold hover:bg-neutral-50 transition-colors"
                  >
                    Começar Gratuitamente
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-neutral-200 rounded-2xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-[#111111]">Pagamento Offline em Kuanza Angolano (AOA / Kz)</p>
            <p className="text-neutral-600">
              Nos planos pagos, os convites são publicados totalmente sem marca de água. Envie o comprovativo no seu painel para activação.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 shrink-0 font-mono-tabular">
            <div>
              <p className="text-[11px] text-neutral-500 font-sans">IBAN</p>
              <p className="font-semibold text-[#111111]">004000004414822210234</p>
            </div>
            <div>
              <p className="text-[11px] text-neutral-500 font-sans">Titular</p>
              <p className="font-semibold text-[#111111]">NELOI A.M. CASSUADA</p>
            </div>
            <div>
              <p className="text-[11px] text-neutral-500 font-sans">Multicaixa Express</p>
              <p className="font-semibold text-[#111111]">942644781</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-neutral-200 bg-white py-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-500">
          <span>INVITTA STUDIO — Plataforma de Convites Digitais Cinematográficos</span>
          <span>Pagamentos em Kuanza Angolano (Kz) · Tecnologia Cloudflare</span>
        </div>
      </footer>

      {/* Auth Modal */}
      {authModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setAuthModal(null)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-neutral-200" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-[#111111]">
                {authModal === 'login'
                  ? 'Iniciar Sessão'
                  : authModal === 'register'
                    ? 'Criar Conta INVITTA'
                    : 'Configurar Administrador Principal'}
              </h2>
              <button type="button" onClick={() => setAuthModal(null)} className="p-1 text-neutral-400 hover:text-neutral-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3.5 text-xs">
              {authModal === 'claim_admin' && bootstrapStatus.hasEnvPasscode ? (
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Código Mestre (ADMIN_PASSCODE)</label>
                  <input
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300"
                  />
                </div>
              ) : (
                <>
                  {(authModal === 'register' || authModal === 'claim_admin') && (
                    <div>
                      <label className="block font-medium text-neutral-700 mb-1">Nome Completo</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="O seu nome"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-medium text-neutral-700 mb-1">E-mail</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@exemplo.com"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-neutral-700 mb-1">Palavra-passe</label>
                    <input
                      type="password"
                      required
                      minLength={authModal === 'login' ? 1 : 8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300"
                    />
                  </div>
                  {authModal === 'register' && (
                    <div>
                      <label className="block font-medium text-neutral-700 mb-1">WhatsApp (opcional)</label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+244 923 456 789"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300"
                      />
                    </div>
                  )}
                </>
              )}

              {authError && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{authError}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 rounded-lg bg-[#111111] text-white font-semibold hover:bg-[#222222]"
              >
                {busy
                  ? 'A processar...'
                  : authModal === 'login'
                    ? 'Entrar no Estúdio'
                    : authModal === 'register'
                      ? 'Criar Conta'
                      : 'Activar Administrador'}
              </button>
            </form>

            <div className="pt-2 border-t border-neutral-200 flex items-center justify-between text-xs text-neutral-600">
              {authModal === 'login' ? (
                <button type="button" onClick={() => setAuthModal('register')} className="underline">
                  Não tem conta? Registar-se
                </button>
              ) : (
                <button type="button" onClick={() => setAuthModal('login')} className="underline">
                  Já tem conta? Iniciar sessão
                </button>
              )}
              {!bootstrapStatus.hasSuperAdmin && authModal !== 'claim_admin' && (
                <button type="button" onClick={() => setAuthModal('claim_admin')} className="underline text-[#8E6F36]">
                  Configurar Admin
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
