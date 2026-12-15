import {
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  FolderOpen,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  Palette,
  Plus,
  QrCode,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Ticket,
  Trash2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useCallback, useEffect, useState } from 'react';
import {
  CATEGORY_NAME_BY_SLUG,
  EVENT_CATEGORIES,
  OPENING_NAME_BY_TYPE,
  formatKwanza,
  type OpeningType,
} from '../../schemas/invitation.ts';
import { apiFetch } from '../../services/api.ts';
import { AdminConsole } from '../administration/AdminConsole.tsx';
import { useAuth } from '../authentication/AuthContext.tsx';
import { GuestSharePanel } from '../invitation-builder/GuestSharePanel.tsx';
import { SmartWizard } from '../invitation-builder/SmartWizard.tsx';
import { VisualEditor } from '../invitation-builder/VisualEditor.tsx';
import { TicketsModule } from '../tickets/TicketsModule.tsx';

type NavSection =
  | 'overview'
  | 'create'
  | 'projects'
  | 'templates'
  | 'media'
  | 'guests'
  | 'rsvp'
  | 'tickets'
  | 'stats'
  | 'billing'
  | 'profile'
  | 'settings'
  | 'admin';

interface UserDashboardProps {
  onNavigateHome: () => void;
  initialSection?: NavSection;
  initialPlanId?: string;
}

export function UserDashboard({ onNavigateHome, initialSection, initialPlanId }: UserDashboardProps) {
  const { user, logout, refreshUser } = useAuth();
  const [section, setSection] = useState<NavSection>(initialSection || 'overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [wizardTemplateId, setWizardTemplateId] = useState<string | null>(null);

  // Live data states
  const [overview, setOverview] = useState<{ stats: Record<string, number>; recentLogs: Array<Record<string, unknown>> } | null>(null);
  const [projects, setProjects] = useState<Array<Record<string, unknown>>>([]);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [templateFilter, setTemplateFilter] = useState('all');
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState('all');
  const [media, setMedia] = useState<Array<Record<string, unknown>>>([]);
  const [guests, setGuests] = useState<Array<Record<string, unknown>>>([]);
  const [rsvps, setRsvps] = useState<Array<Record<string, unknown>>>([]);
  const [billing, setBilling] = useState<{
    plans: Array<Record<string, unknown>>;
    payments: Array<Record<string, unknown>>;
    offlinePayment?: {
      mode: string;
      iban: string;
      accountHolder: string;
      express: string;
    };
  } | null>(null);

  // Forms & QR Security Modals
  const [guestProjectId, setGuestProjectId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestGroup, setGuestGroup] = useState('Família');
  const [sharingProject, setSharingProject] = useState<{ id: string; slug: string; title: string } | null>(null);
  const [qrScanInput, setQrScanInput] = useState('');
  const [qrScanResult, setQrScanResult] = useState<{
    valid: boolean;
    message: string;
    guest?: { fullName: string; inviteCode: string; status: string; projectTitle: string };
  } | null>(null);
  const [guestQrModal, setGuestQrModal] = useState<{
    fullName: string;
    inviteCode: string;
    dataUrl: string;
    shareUrl?: string;
  } | null>(null);

  // Billing offline checkout state
  const [payMethod, setPayMethod] = useState<'bank_transfer' | 'multicaixa_express'>('bank_transfer');
  const [checkoutPlan, setCheckoutPlan] = useState<Record<string, unknown> | null>(null);
  const [checkoutNotes, setCheckoutNotes] = useState('');
  const [checkoutFile, setCheckoutFile] = useState<File | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [handledInitialPlan, setHandledInitialPlan] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Profile / password forms
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [whatsapp, setWhatsapp] = useState(user?.whatsapp || '');
  const [companyName, setCompanyName] = useState(user?.companyName || '');
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone);
      setWhatsapp(user.whatsapp);
      setCompanyName(user.companyName);
    }
  }, [user]);

  const loadSectionData = useCallback(async (sec: NavSection) => {
    try {
      if (sec === 'overview' || sec === 'stats') {
        const [ov, pr] = await Promise.all([
          apiFetch<{ stats: Record<string, number>; recentLogs: Array<Record<string, unknown>> }>('/api/dashboard/overview'),
          apiFetch<{ projects: Array<Record<string, unknown>> }>('/api/projects'),
        ]);
        setOverview(ov);
        setProjects(pr.projects || []);
      } else if (sec === 'projects') {
        const res = await apiFetch<{ projects: Array<Record<string, unknown>> }>('/api/projects');
        setProjects(res.projects || []);
      } else if (sec === 'templates') {
        const res = await apiFetch<{ templates: Array<Record<string, unknown>> }>('/api/public/templates');
        setTemplates(res.templates || []);
      } else if (sec === 'media') {
        const res = await apiFetch<{ items: Array<Record<string, unknown>> }>('/api/media');
        setMedia(res.items || []);
      } else if (sec === 'guests') {
        const [gRes, pRes] = await Promise.all([
          apiFetch<{ guests: Array<Record<string, unknown>> }>('/api/guests'),
          apiFetch<{ projects: Array<Record<string, unknown>> }>('/api/projects'),
        ]);
        setGuests(gRes.guests || []);
        setProjects(pRes.projects || []);
        if (pRes.projects?.[0] && !guestProjectId) {
          setGuestProjectId(String(pRes.projects[0].id));
        }
      } else if (sec === 'rsvp') {
        const res = await apiFetch<{ responses: Array<Record<string, unknown>> }>('/api/rsvp');
        setRsvps(res.responses || []);
      } else if (sec === 'billing') {
        const res = await apiFetch<{
          plans: Array<Record<string, unknown>>;
          payments: Array<Record<string, unknown>>;
          offlinePayment?: {
            mode: string;
            iban: string;
            accountHolder: string;
            express: string;
          };
        }>('/api/billing/summary');
        setBilling(res);
      }
    } catch {
      // ignore
    }
  }, [guestProjectId]);

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
    }
  }, [initialSection]);

  useEffect(() => {
    if (initialPlanId && billing?.plans && handledInitialPlan !== initialPlanId) {
      const target = billing.plans.find((pl) => String(pl.id) === initialPlanId);
      if (target && String(target.slug) !== user?.plan?.slug && Number(target.price_monthly || 0) > 0) {
        setCheckoutPlan(target);
      }
      setHandledInitialPlan(initialPlanId);
    }
  }, [initialPlanId, billing, handledInitialPlan, user?.plan?.slug]);

  useEffect(() => {
    if (!editingProjectId) {
      loadSectionData(section);
    }
  }, [section, editingProjectId, loadSectionData]);

  const isPaidAccount = Boolean(
    user?.plan &&
      (user.plan.remove_watermark ||
        Number(user.plan.price_monthly || 0) > 0 ||
        (user.plan.slug && user.plan.slug !== 'free')),
  );

  const isAdmin = user?.roleSlug === 'super_admin' || user?.roleSlug === 'admin';

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
    { id: 'create', label: 'Criar convite', icon: Plus },
    { id: 'projects', label: 'Meus convites', icon: FolderOpen },
    { id: 'templates', label: 'Modelos', icon: LayoutTemplate },
    { id: 'media', label: 'Biblioteca multimédia', icon: ImageIcon },
    { id: 'guests', label: 'Convidados', icon: Users },
    { id: 'rsvp', label: 'Confirmações RSVP', icon: CheckCircle2 },
    { id: 'tickets', label: 'Ingressos', icon: Ticket },
    { id: 'stats', label: 'Estatísticas', icon: BarChart3 },
    { id: 'billing', label: 'Subscrição e pagamentos', icon: CreditCard },
    { id: 'profile', label: 'Perfil', icon: User },
    { id: 'settings', label: 'Definições', icon: Settings },
  ];

  const storageMb = ((user?.usage?.storage_bytes || 0) / (1024 * 1024)).toFixed(2);
  const maxStorageMb = Number(user?.plan?.max_storage_mb || 50);

  if (editingProjectId) {
    return (
      <div className="min-h-screen bg-[#F5F4F0] p-3 sm:p-6">
        <VisualEditor
          projectId={editingProjectId}
          onBack={() => {
            setEditingProjectId(null);
            setSection('projects');
          }}
          onDuplicated={(newId) => {
            setEditingProjectId(newId);
            flash('Cópia criada com sucesso.');
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden h-14 px-4 bg-white border-b border-neutral-200 flex items-center justify-between sticky top-0 z-30">
        <button type="button" onClick={onNavigateHome} className="font-display text-xl font-semibold tracking-tight text-[#111111]">
          INVITTA STUDIO
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg border border-neutral-200 text-[#111111]"
          aria-label="Abrir menu"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-0 top-14 z-40 block bg-white' : 'hidden'
        } lg:block lg:w-64 lg:shrink-0 bg-white border-r border-neutral-200 flex flex-col justify-between overflow-y-auto`}
      >
        <div className="p-5 space-y-6">
          <div className="hidden lg:block">
            <button type="button" onClick={onNavigateHome} className="font-display text-2xl font-semibold tracking-tight text-[#111111]">
              INVITTA STUDIO
            </button>
            <p className="text-xs text-neutral-500 mt-1 truncate">{user?.fullName}</p>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setWizardTemplateId(null);
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-[#111111] text-white' : 'text-neutral-600 hover:bg-neutral-100 hover:text-[#111111]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#C6A769]' : 'text-neutral-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

            {isAdmin && (
              <div className="pt-3 mt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => {
                    setSection('admin');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    section === 'admin'
                      ? 'bg-[#8E6F36] text-white'
                      : 'text-[#8E6F36] bg-[#FAF7F2] hover:bg-[#F2ECE0]'
                  }`}
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>Administração Master</span>
                </button>
              </div>
            )}
          </nav>
        </div>

        <div className="p-5 border-t border-neutral-200 space-y-3 text-xs">
          <div>
            <div className="flex items-center justify-between text-neutral-600">
              <span>Plano {user?.plan?.name}</span>
              <span className="font-mono-tabular">
                {storageMb}/{maxStorageMb} MB
              </span>
            </div>
            <div className="h-1.5 bg-neutral-100 rounded-full mt-1.5 overflow-hidden">
              <div
                className="h-full bg-[#C6A769]"
                style={{ width: `${Math.min(100, (Number(storageMb) / maxStorageMb) * 100)}%` }}
              />
            </div>
          </div>

          {!isPaidAccount && (
            <button
              type="button"
              onClick={() => {
                setSection('billing');
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#111111] text-white hover:bg-[#222222] font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#C6A769]" />
              <span>Assinar Plano</span>
            </button>
          )}

          <button
            type="button"
            onClick={async () => {
              await logout();
              onNavigateHome();
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 font-medium"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Terminar Sessão</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-8 max-w-6xl">
        {toast && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-medium inline-flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-[#C6A769]" />
            <span>{toast}</span>
          </div>
        )}

        {/* OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#111111]">
                  Olá, {user?.fullName}
                </h1>
                <p className="text-sm text-neutral-600 mt-1">
                  Plano {user?.plan?.name} · {user?.usage?.total_projects || 0} convite(s) criado(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('create')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
              >
                <Plus className="w-4 h-4 text-[#C6A769]" />
                <span>Criar Convite</span>
              </button>
            </div>

            {!isPaidAccount && (
              <div className="bg-white border border-[#C6A769]/60 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#111111]">
                    Plano Gratuito · Os convites incluem marca de água INVITTA STUDIO
                  </p>
                  <p className="text-xs text-neutral-600">
                    Assine um plano pago via Pagamento Offline (Transferência IBAN ou Multicaixa Express) para remover a marca de água imediatamente de todos os seus convites.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('billing')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C6A769]" />
                  <span>Assinar Plano</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                ['Convites Criados', overview?.stats?.total_invitations ?? 0],
                ['Publicados', overview?.stats?.published_invitations ?? 0],
                ['Em Rascunho', overview?.stats?.draft_invitations ?? 0],
                ['Visualizações Totais', overview?.stats?.total_views ?? 0],
                ['Presenças Confirmadas', overview?.stats?.confirmed_rsvps ?? 0],
                ['Ingressos Emitidos', overview?.stats?.issued_tickets ?? 0],
                ['Ingressos Validados', overview?.stats?.validated_tickets ?? 0],
                ['Armazenamento (MB)', storageMb],
              ].map(([label, val]) => (
                <div key={String(label)} className="bg-white border border-neutral-200 rounded-xl p-5">
                  <p className="text-xs text-neutral-500">{label}</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-[#111111] mt-2">{val}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#111111]">Convites Recentes</h2>
                  <button type="button" onClick={() => setSection('projects')} className="text-xs underline text-neutral-600">
                    Ver todos
                  </button>
                </div>
                {projects.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4">Ainda não criou convites. Utilize o Construtor Inteligente para começar.</p>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {projects.slice(0, 5).map((p) => (
                      <div key={String(p.id)} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111111] truncate">{String(p.title)}</p>
                          <p className="text-neutral-500 font-mono-tabular">
                            {p.status === 'published' ? 'Publicado' : 'Rascunho'} · {Number(p.view_count || 0)} vis.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingProjectId(String(p.id))}
                          className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 font-medium shrink-0"
                        >
                          Editar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[#111111]">Histórico de Actividades</h2>
                {!overview?.recentLogs?.length ? (
                  <p className="text-xs text-neutral-500 py-4">Sem actividades registadas.</p>
                ) : (
                  <div className="divide-y divide-neutral-100">
                    {overview.recentLogs.slice(0, 6).map((l) => (
                      <div key={String(l.id)} className="py-2.5 flex items-center justify-between text-xs">
                        <span className="font-medium text-neutral-800">{String(l.action)}</span>
                        <span className="font-mono-tabular text-neutral-400">{String(l.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* CREATE WIZARD */}
        {section === 'create' && (
          <SmartWizard
            initialTemplateId={wizardTemplateId}
            onCancel={() => setSection('overview')}
            onCreated={(projId, openEditor) => {
              refreshUser();
              if (openEditor) {
                setEditingProjectId(projId);
              } else {
                setSection('projects');
                flash('Convite criado com sucesso.');
              }
            }}
          />
        )}

        {/* MY INVITATIONS */}
        {section === 'projects' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#111111]">Meus Convites</h2>
                <p className="text-sm text-neutral-600 mt-1">Edite, duplique, publique ou partilhe os seus convites digitais.</p>
              </div>
              <button
                type="button"
                onClick={() => setSection('create')}
                className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-semibold"
              >
                + Novo Convite
              </button>
            </div>

            {projects.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center space-y-3">
                <Palette className="w-8 h-8 text-[#C6A769] mx-auto" />
                <p className="text-sm font-medium text-[#111111]">Ainda não tem projectos guardados</p>
                <button
                  type="button"
                  onClick={() => setSection('create')}
                  className="px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold"
                >
                  Criar Primeiro Convite
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {projects.map((p) => (
                  <div key={String(p.id)} className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                        <span>{CATEGORY_NAME_BY_SLUG[String(p.category_slug)] || String(p.category_slug)}</span>
                        <span className="font-mono-tabular">
                          {p.status === 'published' ? 'Publicado' : 'Rascunho'} · v{Number(p.version || 1)}
                        </span>
                      </div>
                      <h3 className="font-display text-2xl font-semibold text-[#111111] mt-1">{String(p.title)}</h3>
                      <p className="text-xs font-mono-tabular text-neutral-500 mt-1">
                        /i/{String(p.slug)} · {Number(p.view_count || 0)} visualizações · {Number(p.confirmed_count || 0)} confirmados
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-neutral-100 text-xs">
                      <button
                        type="button"
                        onClick={() => setEditingProjectId(String(p.id))}
                        className="px-3.5 py-2 rounded-lg bg-[#111111] text-white font-medium"
                      >
                        Abrir Editor
                      </button>
                      {p.status === 'published' && (
                        <button
                          type="button"
                          onClick={() =>
                            setSharingProject({
                              id: String(p.id),
                              slug: String(p.slug),
                              title: String(p.title),
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C6A769] bg-[#FAF7F2] text-[#111111] font-semibold hover:bg-[#F3ECE0]"
                        >
                          <Share2 className="w-3.5 h-3.5 text-[#8E6F36]" />
                          <span>Partilhar com QR</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/projects/${p.id}/duplicate`, { method: 'POST' });
                          flash('Convite duplicado.');
                          loadSectionData('projects');
                        }}
                        className="px-3 py-2 rounded-lg border border-neutral-200 hover:bg-neutral-50"
                      >
                        Duplicar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/projects/${p.id}`, { method: 'DELETE' });
                          flash('Convite eliminado.');
                          loadSectionData('projects');
                          refreshUser();
                        }}
                        className="p-2 rounded-lg text-neutral-400 hover:text-red-600 ml-auto"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TEMPLATES GALLERY */}
        {section === 'templates' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#111111]">Galeria de Modelos</h2>
                <p className="text-sm text-neutral-600 mt-1">
                  Escolha um modelo com degradê elegante e substitua fotografias e textos no assistente.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={templateCategoryFilter}
                  onChange={(e) => setTemplateCategoryFilter(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white font-medium text-neutral-700"
                >
                  <option value="all">Todas as categorias ({templates.length})</option>
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
                  {[
                    ['all', 'Todos'],
                    ['free', 'Gratuitos'],
                    ['premium', 'Premium'],
                  ].map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setTemplateFilter(k)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                        templateFilter === k ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates
                .filter((t) =>
                  templateFilter === 'all' ? true : templateFilter === 'free' ? !t.is_premium : Boolean(t.is_premium),
                )
                .filter((t) =>
                  templateCategoryFilter === 'all' ? true : String(t.category_slug) === templateCategoryFilter,
                )
                .map((t) => {
                  let pal: Record<string, string> = {};
                  try {
                    pal = JSON.parse(String(t.palette_json || '{}')) as Record<string, string>;
                  } catch {
                    pal = {};
                  }
                  const bgStart = pal.background || '#1C1917';
                  const bgEnd = pal.gradientTo || '#2F2721';
                  const accent = pal.accent || String(t.preview_accent || '#C6A769');
                  const previewImg = pal.previewImageUrl;

                  return (
                    <div
                      key={String(t.id)}
                      className="bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col justify-between"
                    >
                      <div
                        className="relative h-52 p-5 flex flex-col justify-between border-b-2 overflow-hidden"
                        style={{
                          background: `linear-gradient(145deg, ${bgStart} 0%, ${bgEnd} 100%)`,
                          borderColor: accent,
                        }}
                      >
                        {previewImg && (
                          <>
                            <img
                              src={previewImg}
                              alt={String(t.name)}
                              referrerPolicy="no-referrer"
                              className="absolute inset-0 w-full h-full object-cover object-[50%_22%] opacity-100"
                            />
                            <div
                              className="absolute inset-0"
                              style={{
                                background:
                                  'linear-gradient(to top, rgba(14,12,10,0.82) 0%, rgba(14,12,10,0.14) 55%, transparent 100%)',
                              }}
                            />
                          </>
                        )}
                        <span className="relative z-10 text-[11px] uppercase tracking-widest text-white/90 font-medium">
                          {String(t.category_name)} · {t.is_premium ? 'Premium' : 'Gratuito'}
                        </span>
                        <h3 className="relative z-10 font-display text-2xl text-white drop-shadow-sm">
                          {String(t.name)}
                        </h3>
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <p className="text-xs text-neutral-600">{String(t.description)}</p>
                          <p className="text-[11px] text-neutral-400 font-mono-tabular">
                            {String(t.style_tag)} · {OPENING_NAME_BY_TYPE[t.opening_type as OpeningType] || String(t.opening_type)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setWizardTemplateId(String(t.id));
                            setSection('create');
                          }}
                          className="w-full py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                        >
                          Usar e Editar este Modelo
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* MEDIA LIBRARY */}
        {section === 'media' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#111111]">Biblioteca Multimédia</h2>
                <p className="text-sm text-neutral-600 mt-1">
                  Armazenamento utilizado: {storageMb} MB de {maxStorageMb} MB disponíveis no plano {user?.plan?.name}.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold cursor-pointer">
                <Upload className="w-4 h-4 text-[#C6A769]" />
                <span>Carregar Ficheiro</span>
                <input
                  type="file"
                  className="hidden"
                  accept="image/*,video/mp4,video/webm,audio/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const fd = new FormData();
                      fd.append('file', file);
                      await apiFetch('/api/media/upload', { method: 'POST', body: fd });
                      flash('Ficheiro carregado com sucesso.');
                      loadSectionData('media');
                      refreshUser();
                    } catch (err) {
                      flash(err instanceof Error ? err.message : 'Erro no upload.');
                    }
                  }}
                />
              </label>
            </div>

            {media.length === 0 ? (
              <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center text-xs text-neutral-500">
                Sem fotografias, vídeos ou áudios carregados.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {media.map((m) => (
                  <div key={String(m.id)} className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
                    {m.media_kind === 'image' ? (
                      <img src={`/r2/${String(m.r2_key)}`} alt={String(m.file_name)} className="w-full h-40 object-cover" />
                    ) : (
                      <div className="w-full h-40 bg-neutral-100 flex items-center justify-center text-xs font-mono-tabular text-neutral-500">
                        {String(m.media_kind).toUpperCase()}
                      </div>
                    )}
                    <div className="p-3.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{String(m.file_name)}</p>
                        <p className="text-neutral-500 font-mono-tabular">{(Number(m.file_size || 0) / 1024).toFixed(1)} KB</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/media/${m.id}`, { method: 'DELETE' });
                          flash('Ficheiro eliminado.');
                          loadSectionData('media');
                          refreshUser();
                        }}
                        className="p-1.5 text-neutral-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* GUESTS */}
        {section === 'guests' && (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#111111]">Lista de Convidados & Segurança QR</h2>
              <p className="text-sm text-neutral-600 mt-1">
                Gira os convidados, emita QR Codes nominais e valide a entrada pelo código QR do convidado.
              </p>
            </div>

            {/* Door / Security QR Validator */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setQrScanResult(null);
                try {
                  const res = await apiFetch<{
                    valid: boolean;
                    guest: { fullName: string; inviteCode: string; status: string; projectTitle: string };
                  }>('/api/guests/validate-qr', {
                    method: 'POST',
                    body: JSON.stringify({ qrInput: qrScanInput, markCheckedIn: true }),
                  });
                  setQrScanResult({
                    valid: true,
                    message: `Acesso autorizado: ${res.guest.fullName} (${res.guest.inviteCode})`,
                    guest: res.guest,
                  });
                  loadSectionData('guests');
                } catch (err) {
                  setQrScanResult({
                    valid: false,
                    message: err instanceof Error ? err.message : 'QR Code inválido.',
                  });
                }
              }}
              className="bg-[#FAF7F2] border border-[#E5DEC9] rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111111]">
                <ShieldCheck className="w-4 h-4 text-[#8E6F36]" />
                <span>Validar QR Code do Convidado na Entrada</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={qrScanInput}
                  onChange={(e) => setQrScanInput(e.target.value)}
                  placeholder="Leia ou cole o link QR ou código (ex.: ...?convidado=Maria&c=INV-XXXX)"
                  className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222] shrink-0"
                >
                  Validar QR
                </button>
              </div>
              {qrScanResult && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium border ${
                    qrScanResult.valid
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  <p>{qrScanResult.message}</p>
                  {qrScanResult.guest && (
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Evento: {qrScanResult.guest.projectTitle} · Estado: {qrScanResult.guest.status}
                    </p>
                  )}
                </div>
              )}
            </form>

            {projects.length > 0 && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/guests', {
                    method: 'POST',
                    body: JSON.stringify({
                      projectId: guestProjectId || String(projects[0].id),
                      fullName: guestName,
                      email: guestEmail,
                      phone: guestPhone,
                      groupLabel: guestGroup,
                    }),
                  });
                  setGuestName('');
                  setGuestEmail('');
                  setGuestPhone('');
                  flash('Convidado adicionado.');
                  loadSectionData('guests');
                }}
                className="bg-white border border-neutral-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
              >
                <select
                  value={guestProjectId}
                  onChange={(e) => setGuestProjectId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                >
                  {projects.map((p) => (
                    <option key={String(p.id)} value={String(p.id)}>
                      {String(p.title)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Nome do convidado"
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
                <input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="E-mail"
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
                <input
                  type="tel"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="WhatsApp"
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
                <input
                  type="text"
                  value={guestGroup}
                  onChange={(e) => setGuestGroup(e.target.value)}
                  placeholder="Grupo"
                  className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white">
                  Adicionar
                </button>
              </form>
            )}

            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                    <th className="py-3 px-4 font-medium">Nome</th>
                    <th className="py-3 px-4 font-medium">Convite</th>
                    <th className="py-3 px-4 font-medium">Código QR</th>
                    <th className="py-3 px-4 font-medium">Estado</th>
                    <th className="py-3 px-4 font-medium text-right">Acções</th>
                  </tr>
                </thead>
                <tbody>
                  {guests.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-neutral-500">
                        Nenhum convidado registado.
                      </td>
                    </tr>
                  ) : (
                    guests.map((g) => (
                      <tr key={String(g.id)} className="border-b border-neutral-100">
                        <td className="py-3 px-4 font-medium">{String(g.full_name)}</td>
                        <td className="py-3 px-4 text-neutral-500">{String(g.project_title)}</td>
                        <td className="py-3 px-4 font-mono-tabular">{String(g.invite_code)}</td>
                        <td className="py-3 px-4">
                          <select
                            value={String(g.status)}
                            onChange={async (e) => {
                              await apiFetch(`/api/guests/${g.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: e.target.value }),
                              });
                              loadSectionData('guests');
                            }}
                            className="px-2 py-1 rounded border border-neutral-300 bg-white"
                          >
                            <option value="Convidado">Convidado</option>
                            <option value="Confirmado">Confirmado</option>
                            <option value="Pendente">Pendente</option>
                            <option value="Recusado">Recusado</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const fullNameVal = String(g.full_name);
                              const codeVal = String(g.invite_code);
                              const projSlug = String(g.project_slug || '');
                              const shareUrl = projSlug
                                ? `${window.location.origin}/i/${encodeURIComponent(
                                    projSlug,
                                  )}?convidado=${encodeURIComponent(fullNameVal)}&c=${encodeURIComponent(codeVal)}`
                                : '';
                              const qrPayload = shareUrl || `${fullNameVal} (${codeVal})`;
                              const dataUrl = await QRCode.toDataURL(qrPayload, {
                                width: 280,
                                margin: 2,
                                color: { dark: '#111111', light: '#FFFFFF' },
                              });
                              setGuestQrModal({ fullName: fullNameVal, inviteCode: codeVal, dataUrl, shareUrl });
                            }}
                            title="Ver QR Code Nominal com Abertura Automática"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>QR</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/guests/${g.id}`, { method: 'DELETE' });
                              loadSectionData('guests');
                            }}
                            className="text-neutral-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* RSVP RESPONSES */}
        {section === 'rsvp' && (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#111111]">Confirmações RSVP</h2>
              <p className="text-sm text-neutral-600 mt-1">Respostas recebidas em tempo real através dos links públicos.</p>
            </div>
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                    <th className="py-3 px-4 font-medium">Convidado</th>
                    <th className="py-3 px-4 font-medium">Convite</th>
                    <th className="py-3 px-4 font-medium">Resposta</th>
                    <th className="py-3 px-4 font-medium">Acompanhantes</th>
                    <th className="py-3 px-4 font-medium">Observações</th>
                  </tr>
                </thead>
                <tbody>
                  {rsvps.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-neutral-500">
                        Nenhuma resposta RSVP recebida ainda.
                      </td>
                    </tr>
                  ) : (
                    rsvps.map((r) => (
                      <tr key={String(r.id)} className="border-b border-neutral-100">
                        <td className="py-3 px-4 font-medium">{String(r.guest_name)}</td>
                        <td className="py-3 px-4">{String(r.project_title)}</td>
                        <td className="py-3 px-4 font-medium">
                          {r.attendance === 'confirmed'
                            ? 'Confirmado'
                            : r.attendance === 'declined'
                              ? 'Recusado'
                              : 'Talvez'}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular">{Number(r.companions_count || 0)}</td>
                        <td className="py-3 px-4 text-neutral-500">{String(r.message || '—')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TICKETS */}
        {section === 'tickets' && <TicketsModule />}

        {/* STATS */}
        {section === 'stats' && (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-3xl font-semibold text-[#111111]">Estatísticas dos Convites</h2>
            </div>
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                    <th className="py-3 px-4 font-medium">Convite</th>
                    <th className="py-3 px-4 font-medium">Estado</th>
                    <th className="py-3 px-4 font-medium text-right">Visualizações</th>
                    <th className="py-3 px-4 font-medium text-right">Confirmados</th>
                    <th className="py-3 px-4 font-medium text-right">Total Confirmações</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={String(p.id)} className="border-b border-neutral-100">
                      <td className="py-3 px-4 font-medium">{String(p.title)}</td>
                      <td className="py-3 px-4">{p.status === 'published' ? 'Publicado' : 'Rascunho'}</td>
                      <td className="py-3 px-4 text-right font-mono-tabular">{Number(p.view_count || 0)}</td>
                      <td className="py-3 px-4 text-right font-mono-tabular">{Number(p.confirmed_count || 0)}</td>
                      <td className="py-3 px-4 text-right font-mono-tabular">{Number(p.total_rsvp || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* BILLING & SUBSCRIPTIONS */}
        {section === 'billing' && billing && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-semibold text-[#111111]">Subscrição e Pagamentos</h2>
                <p className="text-sm text-neutral-600 mt-1">
                  Plano actual: <strong className="text-[#111111]">{user?.plan?.name}</strong>
                  {' · '}
                  {isPaidAccount ? 'Convites publicados sem marca de água' : 'Inclui marca de água INVITTA STUDIO'}
                </p>
              </div>
            </div>

            {/* Dados de Pagamento Offline */}
            <div className="bg-white border border-[#C6A769]/60 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8E6F36]">
                    Modalidade: Pagamento Offline
                  </p>
                  <h3 className="font-display text-2xl font-semibold text-[#111111] mt-0.5">
                    Dados Bancários e Multicaixa Express
                  </h3>
                </div>
                <span className="text-xs text-neutral-600">Moeda oficial: Kuanza Angolano (AOA / Kz)</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-xl bg-[#FAF9F6] border border-neutral-200 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-neutral-500 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#8E6F36]" />
                      <span>IBAN</span>
                    </p>
                    <p className="font-mono-tabular font-semibold text-sm text-[#111111] mt-1 break-all">
                      004000004414822210234
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText('004000004414822210234');
                      flash('IBAN copiado.');
                    }}
                    className="p-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 shrink-0"
                    title="Copiar IBAN"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-[#FAF9F6] border border-neutral-200 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-neutral-500">Titular da Conta</p>
                    <p className="font-semibold text-sm text-[#111111] mt-1">
                      {billing.offlinePayment?.accountHolder || 'NELOI A.M. CASSUADA'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(billing.offlinePayment?.accountHolder || 'NELOI A.M. CASSUADA');
                      flash('Nome do titular copiado.');
                    }}
                    className="p-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 shrink-0"
                    title="Copiar titular"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-4 rounded-xl bg-[#FAF9F6] border border-neutral-200 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-neutral-500 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#8E6F36]" />
                      <span>Multicaixa Express</span>
                    </p>
                    <p className="font-mono-tabular font-semibold text-sm text-[#111111] mt-1">
                      942644781
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText('942644781');
                      flash('Número Express copiado.');
                    }}
                    className="p-2 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 shrink-0"
                    title="Copiar Express"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-neutral-600">
                Escolha um plano abaixo e clique em <strong>Assinar Plano</strong>. Após efectuar o Pagamento Offline via Transferência Bancária ou Multicaixa Express, envie o comprovativo para activar o plano sem marca de água.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-medium text-neutral-700">Forma de Pagamento Offline:</span>
              {[
                ['bank_transfer', 'Transferência Bancária (IBAN)'],
                ['multicaixa_express', 'Multicaixa Express'],
              ].map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m as typeof payMethod)}
                  className={`px-3 py-1.5 rounded-lg border ${
                    payMethod === m ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white border-neutral-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {billing.plans.map((pl) => {
                const isCurrent = pl.slug === user?.plan?.slug;
                const isPaid =
                  Boolean(pl.remove_watermark) ||
                  Number(pl.price_monthly || 0) > 0 ||
                  (String(pl.slug || '') !== 'free' && String(pl.slug || '') !== '');
                const features = JSON.parse(String(pl.features_json || '[]')) as string[];
                return (
                  <div
                    key={String(pl.id)}
                    className={`bg-white rounded-2xl p-6 border flex flex-col justify-between gap-5 ${
                      pl.is_recommended ? 'border-[#C6A769]' : 'border-neutral-200'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-mono-tabular text-neutral-500">
                        {pl.is_recommended ? 'Recomendado' : 'Plano'}
                      </p>
                      <h3 className="font-display text-2xl font-semibold text-[#111111] mt-1">{String(pl.name)}</h3>
                      <p className="font-mono-tabular text-3xl font-semibold text-[#111111] mt-3">
                        {formatKwanza(Number(pl.price_monthly || 0), String(pl.currency || 'AOA'))}
                        {Number(pl.price_monthly) > 0 && <span className="text-xs text-neutral-500 font-normal"> / mês</span>}
                      </p>
                      <p className="text-[11px] font-medium mt-1.5 text-neutral-600">
                        {isPaid
                          ? 'Sem marca de água · Pagamento Offline'
                          : 'Com marca de água INVITTA STUDIO'}
                      </p>
                      <ul className="mt-4 space-y-2 text-xs text-neutral-600">
                        {features.map((f, i) => (
                          <li key={i}>· {f}</li>
                        ))}
                      </ul>
                    </div>

                    {isCurrent ? (
                      <div className="py-2.5 text-center rounded-lg bg-neutral-100 text-xs font-semibold text-neutral-700">
                        Plano Activo
                      </div>
                    ) : isPaid ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutNotes('');
                          setCheckoutFile(null);
                          setCheckoutPlan(pl);
                        }}
                        className="w-full py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
                      >
                        Assinar Plano
                      </button>
                    ) : (
                      <div className="py-2.5 text-center rounded-lg border border-neutral-200 text-xs font-medium text-neutral-500">
                        Plano Base Gratuito
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-neutral-200">
                <h3 className="text-sm font-semibold text-[#111111]">Histórico de Pagamentos</h3>
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                    <th className="py-3 px-4 font-medium">Referência</th>
                    <th className="py-3 px-4 font-medium">Plano</th>
                    <th className="py-3 px-4 font-medium">Valor</th>
                    <th className="py-3 px-4 font-medium">Estado</th>
                    <th className="py-3 px-4 font-medium text-right">Comprovativo</th>
                  </tr>
                </thead>
                <tbody>
                  {billing.payments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-neutral-500">
                        Sem pagamentos registados.
                      </td>
                    </tr>
                  ) : (
                    billing.payments.map((pay) => (
                      <tr key={String(pay.id)} className="border-b border-neutral-100">
                        <td className="py-3 px-4 font-mono-tabular font-medium">{String(pay.reference_code)}</td>
                        <td className="py-3 px-4">{String(pay.plan_name)}</td>
                        <td className="py-3 px-4 font-mono-tabular">{formatKwanza(Number(pay.amount || 0), String(pay.currency || 'AOA'))}</td>
                        <td className="py-3 px-4 font-medium">{String(pay.status)}</td>
                        <td className="py-3 px-4 text-right">
                          {pay.proof_r2_key ? (
                            <span className="text-emerald-700">Enviado</span>
                          ) : (
                            <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-neutral-300 cursor-pointer hover:bg-neutral-50">
                              <Upload className="w-3 h-3" />
                              <span>Enviar Comprovativo</span>
                              <input
                                type="file"
                                className="hidden"
                                accept=".pdf,.png,.jpg,.jpeg"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  const fd = new FormData();
                                  fd.append('file', f);
                                  await apiFetch(`/api/billing/payments/${pay.id}/proof`, { method: 'POST', body: fd });
                                  flash('Comprovativo enviado para análise administrativa.');
                                  loadSectionData('billing');
                                }}
                              />
                            </label>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PROFILE */}
        {section === 'profile' && (
          <div className="max-w-xl space-y-6">
            <h2 className="font-display text-3xl font-semibold text-[#111111]">Perfil da Conta</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/auth/profile', {
                  method: 'PATCH',
                  body: JSON.stringify({ fullName, phone, whatsapp, companyName }),
                });
                await refreshUser();
                flash('Perfil actualizado.');
              }}
              className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 text-xs"
            >
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Nome Completo</label>
                <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-neutral-300" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Telefone</label>
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-neutral-300" />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">WhatsApp</label>
                  <input type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-neutral-300" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Empresa / Marca (opcional)</label>
                <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-neutral-300" />
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-neutral-500">
                  E-mail: {user?.email} ({user?.emailVerified ? 'Verificado' : 'Por verificar'})
                </span>
                {!user?.emailVerified && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('/api/auth/verify-email', { method: 'POST' });
                      await refreshUser();
                      flash('E-mail verificado.');
                    }}
                    className="underline text-[#8E6F36] font-medium"
                  >
                    Verificar agora
                  </button>
                )}
              </div>
              <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#111111] text-white font-semibold">
                Guardar Perfil
              </button>
            </form>
          </div>
        )}

        {/* SETTINGS & PRIVACY */}
        {section === 'settings' && (
          <div className="max-w-xl space-y-6">
            <h2 className="font-display text-3xl font-semibold text-[#111111]">Segurança e Dados</h2>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/api/auth/change-password', {
                    method: 'POST',
                    body: JSON.stringify({ currentPassword: currPass, newPassword: newPass }),
                  });
                  setCurrPass('');
                  setNewPass('');
                  flash('Palavra-passe alterada com sucesso.');
                } catch (err) {
                  flash(err instanceof Error ? err.message : 'Erro ao alterar palavra-passe.');
                }
              }}
              className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 text-xs"
            >
              <h3 className="text-sm font-semibold text-[#111111]">Alterar Palavra-passe</h3>
              <input
                type="password"
                required
                value={currPass}
                onChange={(e) => setCurrPass(e.target.value)}
                placeholder="Palavra-passe actual"
                className="w-full px-3 py-2.5 rounded-lg border border-neutral-300"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                placeholder="Nova palavra-passe (mín. 8 caracteres)"
                className="w-full px-3 py-2.5 rounded-lg border border-neutral-300"
              />
              <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#111111] text-white font-semibold">
                Actualizar Palavra-passe
              </button>
            </form>

            <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 text-xs">
              <h3 className="text-sm font-semibold text-[#111111]">Privacidade e Portabilidade</h3>
              <div className="flex flex-wrap gap-3">
                <a
                  href="/api/auth/export-data"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-neutral-300 font-medium hover:bg-neutral-50"
                >
                  <Download className="w-4 h-4" />
                  <span>Exportar os Meus Dados (JSON)</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/api/auth/delete-account', { method: 'DELETE' });
                    onNavigateHome();
                  }}
                  className="px-4 py-2.5 rounded-lg border border-red-300 text-red-700 font-medium hover:bg-red-50"
                >
                  Eliminar Conta Permanentemente
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MASTER ADMIN CONSOLE */}
        {section === 'admin' && isAdmin && <AdminConsole />}
      </main>

      {/* Host Guest-Locked Share Modal */}
      {sharingProject && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setSharingProject(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-neutral-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#111111]">Partilhar Convite</h3>
                <p className="text-xs text-neutral-500">{sharingProject.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSharingProject(null)}
                className="p-2 rounded-lg border border-neutral-200 hover:bg-neutral-50"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <GuestSharePanel
              projectId={sharingProject.id}
              slug={sharingProject.slug}
              title={sharingProject.title}
              onToast={flash}
              onPassCreated={() => loadSectionData('guests')}
            />
          </div>
        </div>
      )}

      {/* Nominal Guest QR Code Viewer Modal */}
      {guestQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setGuestQrModal(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-xs w-full p-6 text-center space-y-4 border border-neutral-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-2xl font-semibold text-[#111111]">{guestQrModal.fullName}</h3>
            <img
              src={guestQrModal.dataUrl}
              alt={`QR Code de ${guestQrModal.fullName}`}
              className="w-48 h-48 mx-auto p-2 border border-neutral-200 rounded-xl object-contain"
            />
            <p className="text-xs font-mono-tabular text-neutral-600">
              {guestQrModal.fullName} · {guestQrModal.inviteCode}
            </p>
            {guestQrModal.shareUrl && (
              <a
                href={guestQrModal.shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-[11px] font-medium text-[#8E6F36] hover:underline break-all"
              >
                Abrir convite personalizado automaticamente
              </a>
            )}
            <button
              type="button"
              onClick={() => setGuestQrModal(null)}
              className="w-full py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Offline Plan Subscription Checkout Modal */}
      {checkoutPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => !checkoutBusy && setCheckoutPlan(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-5 border border-neutral-200 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8E6F36]">
                  Pagamento Offline
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#111111] mt-0.5">
                  Assinar Plano {String(checkoutPlan.name)}
                </h3>
                <p className="font-mono-tabular text-lg font-semibold text-[#111111] mt-1">
                  {formatKwanza(Number(checkoutPlan.price_monthly || 0), String(checkoutPlan.currency || 'AOA'))}
                  <span className="text-xs font-normal text-neutral-500"> / mês · Sem marca de água</span>
                </p>
              </div>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={() => setCheckoutPlan(null)}
                className="p-2 rounded-lg border border-neutral-200 hover:bg-neutral-50"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#C6A769]/50 space-y-2.5 text-xs">
              <p className="font-semibold text-[#111111]">Dados para Pagamento Offline</p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-600">IBAN:</span>
                <div className="flex items-center gap-2 font-mono-tabular font-semibold text-[#111111]">
                  <span>004000004414822210234</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText('004000004414822210234');
                      flash('IBAN copiado.');
                    }}
                    className="p-1 rounded border border-neutral-300 bg-white hover:bg-neutral-50"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-600">Titular:</span>
                <span className="font-semibold text-[#111111]">
                  {billing?.offlinePayment?.accountHolder || 'NELOI A.M. CASSUADA'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-600">Multicaixa Express:</span>
                <div className="flex items-center gap-2 font-mono-tabular font-semibold text-[#111111]">
                  <span>942644781</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText('942644781');
                      flash('Número Express copiado.');
                    }}
                    className="p-1 rounded border border-neutral-300 bg-white hover:bg-neutral-50"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="font-medium text-neutral-700 mb-1.5">Forma de Pagamento Offline</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ['bank_transfer', 'Transferência (IBAN)'],
                    ['multicaixa_express', 'Multicaixa Express'],
                  ].map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m as typeof payMethod)}
                      className={`py-2 px-3 rounded-lg border font-medium ${
                        payMethod === m ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white border-neutral-300 text-neutral-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 mb-1">
                  Referência ou Observação da Transferência (opcional)
                </label>
                <input
                  type="text"
                  value={checkoutNotes}
                  onChange={(e) => setCheckoutNotes(e.target.value)}
                  placeholder="Ex.: Transferência feita pelo Express em nome de..."
                  className="w-full px-3 py-2 rounded-lg border border-neutral-300"
                />
              </div>

              <div>
                <label className="block font-medium text-neutral-700 mb-1">
                  Anexar Comprovativo Agora (PDF, PNG ou JPG — opcional)
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 hover:bg-neutral-100 cursor-pointer">
                  <span className="truncate text-neutral-600">
                    {checkoutFile ? checkoutFile.name : 'Seleccionar comprovativo do pagamento...'}
                  </span>
                  <Upload className="w-4 h-4 text-[#8E6F36] shrink-0" />
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => setCheckoutFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={() => setCheckoutPlan(null)}
                className="px-4 py-2.5 rounded-lg border border-neutral-300 text-xs font-medium text-neutral-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={async () => {
                  setCheckoutBusy(true);
                  try {
                    const idem = `pay_${user?.id}_${checkoutPlan.id}_${Date.now()}`;
                    const created = await apiFetch<{ payment: { id: string } }>('/api/billing/payments', {
                      method: 'POST',
                      body: JSON.stringify({
                        planId: checkoutPlan.id,
                        method: payMethod,
                        idempotencyKey: idem,
                        notes: checkoutNotes.trim() || undefined,
                      }),
                    });
                    if (checkoutFile && created.payment?.id) {
                      const fd = new FormData();
                      fd.append('file', checkoutFile);
                      await apiFetch(`/api/billing/payments/${created.payment.id}/proof`, {
                        method: 'POST',
                        body: fd,
                      });
                      flash('Assinatura registada com comprovativo enviado para validação!');
                    } else {
                      flash('Pedido de assinatura registado. Envie o comprovativo no histórico para activar o plano.');
                    }
                    setCheckoutPlan(null);
                    setCheckoutFile(null);
                    setCheckoutNotes('');
                    loadSectionData('billing');
                    refreshUser();
                  } catch (err) {
                    flash(err instanceof Error ? err.message : 'Erro ao registar pedido.');
                  } finally {
                    setCheckoutBusy(false);
                  }
                }}
                className="px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
              >
                {checkoutBusy ? 'A registar...' : 'Confirmar Pagamento Offline'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
