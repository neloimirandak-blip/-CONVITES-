import {
  Check,
  Copy,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  OPENING_CATALOG,
  OPENING_NAME_BY_TYPE,
  buildDefaultInvitation,
  formatKwanza,
  type OpeningType,
} from '../../schemas/invitation.ts';
import { apiFetch, getMemoryToken } from '../../services/api.ts';

const SETTING_LABELS: Record<string, string> = {
  platform_name: 'Nome da Plataforma',
  platform_slogan: 'Slogan Principal',
  primary_domain: 'Domínio Principal',
  support_email: 'E-mail de Suporte',
  whatsapp_contact: 'WhatsApp de Suporte',
  currency: 'Moeda (Kuanza Angolano)',
  language: 'Idioma Oficial',
  watermark_text: 'Texto da Marca de Água',
  max_upload_mb_global: 'Tamanho Máximo de Upload (MB)',
  storage_retention_days: 'Retenção de Armazenamento (Dias)',
  terms_text: 'Termos e Condições de Utilização',
  privacy_text: 'Política de Privacidade',
  payment_bank_iban: 'IBAN / Conta Bancária para Transferências',
  payment_multicaixa_entity: 'Dados Multicaixa Express',
};

type AdminTab =
  | 'dashboard'
  | 'users'
  | 'invitations'
  | 'templates'
  | 'categories'
  | 'animations'
  | 'media'
  | 'plans'
  | 'payments'
  | 'subscriptions'
  | 'tickets'
  | 'settings'
  | 'security';

export function AdminConsole() {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [overview, setOverview] = useState<{ metrics: Record<string, number>; recentAudit: Array<Record<string, unknown>> } | null>(null);
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [roles, setRoles] = useState<Array<Record<string, unknown>>>([]);
  const [invitations, setInvitations] = useState<Array<Record<string, unknown>>>([]);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<Record<string, unknown>>>([]);
  const [presets, setPresets] = useState<Array<Record<string, unknown>>>([]);
  const [media, setMedia] = useState<Array<Record<string, unknown>>>([]);
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [subscriptions, setSubscriptions] = useState<Array<Record<string, unknown>>>([]);
  const [ticketEvents, setTicketEvents] = useState<Array<Record<string, unknown>>>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [proofPreview, setProofPreview] = useState<{ url: string; mime: string } | null>(null);

  // New Template form
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplCatId, setTplCatId] = useState('cat_casamentos');
  const [tplOpening, setTplOpening] = useState<OpeningType>('double-doors');
  const [tplPremium, setTplPremium] = useState(false);

  // New Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3000);
  };

  const loadTab = useCallback(async (t: AdminTab) => {
    try {
      if (t === 'dashboard' || t === 'security') {
        const res = await apiFetch<{ metrics: Record<string, number>; recentAudit: Array<Record<string, unknown>> }>('/api/admin/overview');
        setOverview(res);
      } else if (t === 'users') {
        const res = await apiFetch<{ users: Array<Record<string, unknown>>; roles: Array<Record<string, unknown>> }>('/api/admin/users');
        setUsers(res.users);
        setRoles(res.roles);
      } else if (t === 'invitations') {
        const res = await apiFetch<{ invitations: Array<Record<string, unknown>> }>('/api/admin/invitations');
        setInvitations(res.invitations);
      } else if (t === 'templates') {
        const [tRes, cRes] = await Promise.all([
          apiFetch<{ templates: Array<Record<string, unknown>> }>('/api/admin/templates'),
          apiFetch<{ categories: Array<Record<string, unknown>> }>('/api/public/categories'),
        ]);
        setTemplates(tRes.templates);
        setCategories(cRes.categories);
      } else if (t === 'categories') {
        const res = await apiFetch<{ categories: Array<Record<string, unknown>> }>('/api/public/categories');
        setCategories(res.categories);
      } else if (t === 'animations') {
        const res = await apiFetch<{ presets: Array<Record<string, unknown>> }>('/api/public/presets');
        setPresets(res.presets);
      } else if (t === 'media') {
        const res = await apiFetch<{ items: Array<Record<string, unknown>> }>('/api/admin/media');
        setMedia(res.items);
      } else if (t === 'plans') {
        const res = await apiFetch<{ plans: Array<Record<string, unknown>> }>('/api/public/plans');
        setPlans(res.plans);
      } else if (t === 'payments') {
        const res = await apiFetch<{ payments: Array<Record<string, unknown>> }>('/api/admin/payments');
        setPayments(res.payments);
      } else if (t === 'subscriptions') {
        const res = await apiFetch<{ subscriptions: Array<Record<string, unknown>> }>('/api/admin/subscriptions');
        setSubscriptions(res.subscriptions);
      } else if (t === 'tickets') {
        const res = await apiFetch<{ events: Array<Record<string, unknown>> }>('/api/admin/tickets');
        setTicketEvents(res.events);
      } else if (t === 'settings') {
        const res = await apiFetch<Record<string, string>>('/api/public/settings');
        setSettings(res);
      }
    } catch {
      flash('Erro ao carregar dados administrativos.');
    }
  }, []);

  useEffect(() => {
    loadTab(tab);
  }, [tab, loadTab]);

  const tabs: Array<[AdminTab, string]> = [
    ['dashboard', 'Indicadores'],
    ['users', 'Utilizadores'],
    ['invitations', 'Convites'],
    ['templates', 'Modelos'],
    ['categories', 'Categorias'],
    ['animations', 'Animações'],
    ['media', 'Multimédia'],
    ['plans', 'Planos'],
    ['payments', 'Pagamentos'],
    ['subscriptions', 'Subscrições'],
    ['tickets', 'Ingressos'],
    ['settings', 'Configurações'],
    ['security', 'Auditoria'],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#8E6F36]">
            <Shield className="w-4 h-4" />
            <span>Painel Administrativo Master</span>
          </div>
          <h2 className="font-display text-3xl font-semibold text-[#111111] mt-1">
            Controlo Global da Plataforma
          </h2>
        </div>
        <button
          type="button"
          onClick={() => loadTab(tab)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Actualizar</span>
        </button>
      </div>

      {/* Horizontal Admin Subnav */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-neutral-200">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              tab === key ? 'bg-[#111111] text-white' : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-medium">
          {notice}
        </div>
      )}

      {/* TAB: DASHBOARD */}
      {tab === 'dashboard' && overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            ['Utilizadores Registados', overview.metrics.total_users],
            ['Convites Publicados', overview.metrics.active_invitations],
            ['Projectos Totais', overview.metrics.total_projects],
            ['Modelos Activos', overview.metrics.total_templates],
            ['Pagamentos Pendentes', overview.metrics.pending_payments],
            ['Receita Aprovada', formatKwanza(Number(overview.metrics.approved_revenue || 0), 'AOA')],
            ['Respostas de Presença', overview.metrics.total_rsvps],
            ['Ingressos Emitidos', overview.metrics.total_tickets],
          ].map(([label, val]) => (
            <div key={String(label)} className="bg-white border border-neutral-200 rounded-xl p-5">
              <p className="text-xs text-neutral-500">{label}</p>
              <p className="font-mono-tabular text-2xl font-semibold text-[#111111] mt-2">{val}</p>
            </div>
          ))}
        </div>
      )}

      {/* TAB: USERS */}
      {tab === 'users' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                  <th className="py-3 px-4 font-medium">Nome / E-mail</th>
                  <th className="py-3 px-4 font-medium">Perfil RBAC</th>
                  <th className="py-3 px-4 font-medium">Plano</th>
                  <th className="py-3 px-4 font-medium">Estado</th>
                  <th className="py-3 px-4 font-medium text-right">Acções</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={String(u.id)} className="border-b border-neutral-100">
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#111111]">{String(u.full_name || 'Sem nome')}</p>
                      <p className="text-neutral-500">{String(u.email)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={String(u.role_id)}
                        onChange={async (e) => {
                          await apiFetch(`/api/admin/users/${u.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ roleId: e.target.value }),
                          });
                          flash('Perfil actualizado.');
                          loadTab('users');
                        }}
                        className="px-2 py-1 rounded border border-neutral-300 bg-white text-xs"
                      >
                        {roles.map((r) => (
                          <option key={String(r.id)} value={String(r.id)}>
                            {String(r.name)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">{String(u.plan_name || 'Gratuito')}</td>
                    <td className="py-3 px-4">
                      <span className={u.status === 'active' ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                        {u.status === 'active' ? 'Activo' : 'Bloqueado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${u.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: u.status === 'active' ? 'blocked' : 'active' }),
                          });
                          flash('Estado do utilizador alterado.');
                          loadTab('users');
                        }}
                        className="px-2.5 py-1 rounded border border-neutral-300 hover:bg-neutral-50"
                      >
                        {u.status === 'active' ? 'Bloquear' : 'Desbloquear'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
                          flash('Utilizador removido.');
                          loadTab('users');
                        }}
                        className="p-1 text-neutral-400 hover:text-red-600"
                        title="Eliminar utilizador"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: INVITATIONS */}
      {tab === 'invitations' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                  <th className="py-3 px-4 font-medium">Título</th>
                  <th className="py-3 px-4 font-medium">Autor</th>
                  <th className="py-3 px-4 font-medium">Slug</th>
                  <th className="py-3 px-4 font-medium">Visualizações</th>
                  <th className="py-3 px-4 font-medium text-right">Acções</th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((inv) => (
                  <tr key={String(inv.id)} className="border-b border-neutral-100">
                    <td className="py-3 px-4 font-medium">{String(inv.title)}</td>
                    <td className="py-3 px-4 text-neutral-500">{String(inv.owner_email)}</td>
                    <td className="py-3 px-4 font-mono-tabular">/i/{String(inv.slug)}</td>
                    <td className="py-3 px-4 font-mono-tabular">{Number(inv.view_count || 0)}</td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <a href={`/i/${String(inv.slug)}`} target="_blank" rel="noopener noreferrer" className="underline">
                        Abrir
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/invitations/${inv.id}`, { method: 'DELETE' });
                          flash('Convite removido.');
                          loadTab('invitations');
                        }}
                        className="text-red-600 underline"
                      >
                        Remover
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: TEMPLATES */}
      {tab === 'templates' && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const catSlug = tplCatId.replace('cat_', '');
              const doc = buildDefaultInvitation(catSlug, tplName, {}, tplOpening);
              await apiFetch('/api/admin/templates', {
                method: 'POST',
                body: JSON.stringify({
                  name: tplName,
                  description: tplDesc,
                  categoryId: tplCatId,
                  styleTag: 'Editorial',
                  openingType: tplOpening,
                  isPremium: tplPremium,
                  schemaJson: JSON.stringify(doc),
                }),
              });
              setTplName('');
              setTplDesc('');
              flash('Novo modelo publicado na galeria.');
              loadTab('templates');
            }}
            className="bg-white border border-neutral-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
          >
            <input
              type="text"
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="Nome do modelo"
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
            />
            <input
              type="text"
              required
              value={tplDesc}
              onChange={(e) => setTplDesc(e.target.value)}
              placeholder="Descrição curta"
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
            />
            <select
              value={tplCatId}
              onChange={(e) => setTplCatId(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
            >
              {categories.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.name)}
                </option>
              ))}
            </select>
            <select
              value={tplOpening}
              onChange={(e) => setTplOpening(e.target.value as OpeningType)}
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
            >
              {OPENING_CATALOG.map((o) => (
                <option key={o.type} value={o.type}>
                  {o.name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={tplPremium} onChange={(e) => setTplPremium(e.target.checked)} />
                <span>Premium</span>
              </label>
              <button type="submit" className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white">
                <Plus className="w-3.5 h-3.5" />
                <span>Criar</span>
              </button>
            </div>
          </form>

          <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                  <th className="py-3 px-4 font-medium">Modelo</th>
                  <th className="py-3 px-4 font-medium">Categoria</th>
                  <th className="py-3 px-4 font-medium">Abertura</th>
                  <th className="py-3 px-4 font-medium">Plano</th>
                  <th className="py-3 px-4 font-medium text-right">Acções</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={String(t.id)} className="border-b border-neutral-100">
                    <td className="py-3 px-4 font-medium">{String(t.name)}</td>
                    <td className="py-3 px-4">{String(t.category_name)}</td>
                    <td className="py-3 px-4 font-mono-tabular">
                      {OPENING_NAME_BY_TYPE[String(t.opening_type) as OpeningType] || String(t.opening_type)}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/templates/${t.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isPremium: !Boolean(t.is_premium) }),
                          });
                          loadTab('templates');
                        }}
                        className="underline"
                      >
                        {t.is_premium ? 'Premium' : 'Gratuito'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/templates/${t.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !Boolean(t.is_active) }),
                          });
                          loadTab('templates');
                        }}
                        className="underline"
                      >
                        {t.is_active ? 'Desactivar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/templates/${t.id}/duplicate`, { method: 'POST' });
                          flash('Modelo duplicado.');
                          loadTab('templates');
                        }}
                        className="inline-flex items-center gap-1 underline"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Duplicar</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: CATEGORIES */}
      {tab === 'categories' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/admin/categories', {
                method: 'POST',
                body: JSON.stringify({ name: catName, description: catDesc }),
              });
              setCatName('');
              setCatDesc('');
              flash('Categoria adicionada.');
              loadTab('categories');
            }}
            className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-wrap gap-3"
          >
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nome da nova categoria"
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300 flex-1 min-w-[180px]"
            />
            <input
              type="text"
              required
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Descrição"
              className="px-3 py-2 text-xs rounded-lg border border-neutral-300 flex-[2] min-w-[240px]"
            />
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white">
              Adicionar Categoria
            </button>
          </form>

          <div className="bg-white border border-neutral-200 rounded-2xl divide-y divide-neutral-100">
            {categories.map((c) => (
              <div key={String(c.id)} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-semibold text-[#111111]">{String(c.name)}</p>
                  <p className="text-neutral-500">{String(c.description)}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/categories/${c.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isActive: !Boolean(c.is_active) }),
                    });
                    loadTab('categories');
                  }}
                  className="px-3 py-1.5 rounded border border-neutral-300"
                >
                  {c.is_active ? 'Activa' : 'Inactiva'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: ANIMATIONS */}
      {tab === 'animations' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                <th className="py-3 px-4 font-medium">Efeito</th>
                <th className="py-3 px-4 font-medium">Tipo</th>
                <th className="py-3 px-4 font-medium">Plano Mínimo</th>
                <th className="py-3 px-4 font-medium text-right">Estado</th>
              </tr>
            </thead>
            <tbody>
              {presets.map((p) => (
                <tr key={String(p.id)} className="border-b border-neutral-100">
                  <td className="py-3 px-4">
                    <p className="font-medium">{String(p.name)}</p>
                    <p className="text-neutral-500">{String(p.description)}</p>
                  </td>
                  <td className="py-3 px-4 font-mono-tabular">
                    {p.kind === 'opening' ? 'Abertura' : p.kind === 'scroll' ? 'Rolagem' : 'Ambiente'}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={String(p.min_plan_slug)}
                      onChange={async (e) => {
                        await apiFetch(`/api/admin/presets/${p.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ minPlanSlug: e.target.value }),
                        });
                        flash('Permissão do efeito actualizada.');
                        loadTab('animations');
                      }}
                      className="px-2 py-1 rounded border border-neutral-300 bg-white"
                    >
                      <option value="free">Gratuito</option>
                      <option value="premium">Premium</option>
                      <option value="pro">Profissional / Empresarial</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/presets/${p.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ isActive: !Boolean(p.is_active) }),
                        });
                        loadTab('animations');
                      }}
                      className="px-3 py-1 rounded border border-neutral-300"
                    >
                      {p.is_active ? 'Activo' : 'Desactivado'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: MEDIA */}
      {tab === 'media' && (
        <div className="bg-white border border-neutral-200 rounded-2xl divide-y divide-neutral-100">
          {media.length === 0 ? (
            <p className="p-6 text-xs text-neutral-500">Sem ficheiros armazenados na biblioteca.</p>
          ) : (
            media.map((m) => (
              <div key={String(m.id)} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <p className="font-medium">{String(m.file_name)}</p>
                  <p className="text-neutral-500 font-mono-tabular">
                    {String(m.owner_email)} · {String(m.r2_key)} · {(Number(m.file_size || 0) / 1024).toFixed(1)} KB
                  </p>
                </div>
                <a href={`/r2/${String(m.r2_key)}`} target="_blank" rel="noopener noreferrer" className="underline">
                  Ver Ficheiro
                </a>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: PLANS */}
      {tab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((pl) => (
            <PlanEditorCard
              key={String(pl.id)}
              plan={pl}
              onSaved={() => {
                flash('Plano actualizado na base de dados.');
                loadTab('plans');
              }}
            />
          ))}
        </div>
      )}

      {/* TAB: PAYMENTS */}
      {tab === 'payments' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                <th className="py-3 px-4 font-medium">Referência / Cliente</th>
                <th className="py-3 px-4 font-medium">Plano / Valor</th>
                <th className="py-3 px-4 font-medium">Comprovativo</th>
                <th className="py-3 px-4 font-medium">Estado</th>
                <th className="py-3 px-4 font-medium text-right">Decisão</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-neutral-500">
                    Nenhum pagamento submetido ainda.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={String(p.id)} className="border-b border-neutral-100">
                    <td className="py-3 px-4">
                      <p className="font-mono-tabular font-semibold">{String(p.reference_code)}</p>
                      <p className="text-neutral-500">{String(p.user_email)}</p>
                    </td>
                    <td className="py-3 px-4 font-mono-tabular">
                      {String(p.plan_name)} · {formatKwanza(Number(p.amount || 0), String(p.currency || 'AOA'))}
                    </td>
                    <td className="py-3 px-4">
                      {p.proof_r2_key ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const token = getMemoryToken();
                              const res = await fetch(`/r2/${String(p.proof_r2_key)}`, {
                                credentials: 'include',
                                headers: token ? { Authorization: `Bearer ${token}` } : undefined,
                              });
                              if (!res.ok) {
                                flash('Não foi possível abrir o comprovativo.');
                                return;
                              }
                              const blob = await res.blob();
                              const blobUrl = URL.createObjectURL(blob);
                              setProofPreview({ url: blobUrl, mime: blob.type || 'application/octet-stream' });
                            } catch {
                              flash('Erro ao carregar comprovativo.');
                            }
                          }}
                          className="underline text-[#8E6F36] hover:text-[#6E5423]"
                        >
                          Abrir Comprovativo
                        </button>
                      ) : (
                        <span className="text-neutral-400">Sem anexo</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium">{String(p.status)}</td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      {p.status !== 'Aprovado' && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/payments/${p.id}/review`, {
                                method: 'POST',
                                body: JSON.stringify({ status: 'Aprovado' }),
                              });
                              flash('Pagamento aprovado e subscrição activada.');
                              loadTab('payments');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white"
                          >
                            <Check className="w-3 h-3" />
                            <span>Aprovar</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/payments/${p.id}/review`, {
                                method: 'POST',
                                body: JSON.stringify({ status: 'Recusado' }),
                              });
                              flash('Pagamento recusado.');
                              loadTab('payments');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-300 text-red-700"
                          >
                            <X className="w-3 h-3" />
                            <span>Recusar</span>
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: SUBSCRIPTIONS */}
      {tab === 'subscriptions' && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                <th className="py-3 px-4 font-medium">Utilizador</th>
                <th className="py-3 px-4 font-medium">Plano</th>
                <th className="py-3 px-4 font-medium">Estado</th>
                <th className="py-3 px-4 font-medium text-right">Controlo</th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((s) => (
                <tr key={String(s.id)} className="border-b border-neutral-100">
                  <td className="py-3 px-4">{String(s.user_email)}</td>
                  <td className="py-3 px-4 font-medium">{String(s.plan_name)}</td>
                  <td className="py-3 px-4">
                    {s.status === 'active'
                      ? 'Activa'
                      : s.status === 'suspended'
                        ? 'Suspensa'
                        : s.status === 'expired'
                          ? 'Expirada'
                          : 'Cancelada'}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/subscriptions/${s.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                        });
                        loadTab('subscriptions');
                      }}
                      className="underline"
                    >
                      {s.status === 'active' ? 'Suspender' : 'Activar'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: TICKETS */}
      {tab === 'tickets' && (
        <div className="bg-white border border-neutral-200 rounded-2xl divide-y divide-neutral-100">
          {ticketEvents.length === 0 ? (
            <p className="p-6 text-xs text-neutral-500">Nenhum evento de bilhética registado.</p>
          ) : (
            ticketEvents.map((ev) => (
              <div key={String(ev.id)} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold">{String(ev.title)}</p>
                  <p className="text-neutral-500">
                    {String(ev.owner_email)} · {String(ev.venue_name)} · {String(ev.event_date)}
                  </p>
                </div>
                <div className="font-mono-tabular">
                  {Number(ev.validated_tickets || 0)} / {Number(ev.total_tickets || 0)} validados
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: GLOBAL SETTINGS */}
      {tab === 'settings' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiFetch('/api/admin/settings', {
              method: 'PATCH',
              body: JSON.stringify(settings),
            });
            flash('Configurações globais guardadas e aplicadas.');
          }}
          className="bg-white border border-neutral-200 rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 gap-4"
        >
          {Object.entries(settings).map(([k, v]) => (
            <div key={k} className={k.endsWith('_text') ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-medium text-neutral-600 mb-1">
                {SETTING_LABELS[k] || k}
              </label>
              <input
                type="text"
                value={v}
                onChange={(e) => setSettings((prev) => ({ ...prev, [k]: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
              />
            </div>
          ))}
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold">
              Guardar Configurações Globais
            </button>
          </div>
        </form>
      )}

      {/* TAB: SECURITY AUDIT */}
      {tab === 'security' && overview && (
        <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-500">
                <th className="py-3 px-4 font-medium">Data / Hora</th>
                <th className="py-3 px-4 font-medium">Utilizador</th>
                <th className="py-3 px-4 font-medium">Acção</th>
                <th className="py-3 px-4 font-medium">Entidade</th>
              </tr>
            </thead>
            <tbody>
              {overview.recentAudit.map((log) => (
                <tr key={String(log.id)} className="border-b border-neutral-100">
                  <td className="py-2.5 px-4 font-mono-tabular text-neutral-500">{String(log.created_at)}</td>
                  <td className="py-2.5 px-4">{String(log.user_email || 'Sistema')}</td>
                  <td className="py-2.5 px-4 font-medium">{String(log.action)}</td>
                  <td className="py-2.5 px-4 font-mono-tabular">{String(log.entity_type)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {proofPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => {
            URL.revokeObjectURL(proofPreview.url);
            setProofPreview(null);
          }}
        >
          <div
            className="bg-white rounded-2xl border border-neutral-200 max-w-2xl w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <h4 className="font-display text-xl font-semibold text-[#111111]">Comprovativo de Pagamento</h4>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(proofPreview.url);
                  setProofPreview(null);
                }}
                className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex justify-center bg-neutral-50 rounded-xl p-3 border border-neutral-200">
              {proofPreview.mime.includes('pdf') ? (
                <iframe src={proofPreview.url} title="Comprovativo PDF" className="w-full h-[62vh] rounded-lg" />
              ) : (
                <img src={proofPreview.url} alt="Comprovativo" className="max-w-full max-h-[62vh] object-contain rounded-lg" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PlanEditorCard({ plan, onSaved }: { plan: Record<string, unknown>; onSaved: () => void }) {
  const [name, setName] = useState(String(plan.name));
  const [priceKz, setPriceKz] = useState(Math.round(Number(plan.price_monthly || 0) / 100));
  const [maxInv, setMaxInv] = useState(Number(plan.max_invitations || 2));
  const [maxStorage, setMaxStorage] = useState(Number(plan.max_storage_mb || 50));
  const [removeWm, setRemoveWm] = useState(Boolean(plan.remove_watermark));

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await apiFetch(`/api/admin/plans/${plan.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            priceMonthly: Math.max(0, Math.round(Number(priceKz) * 100)),
            maxInvitations: Number(maxInv),
            maxStorageMb: Number(maxStorage),
            removeWatermark: removeWm,
          }),
        });
        onSaved();
      }}
      className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3 text-xs"
    >
      <p className="font-mono-tabular text-neutral-400">
        {plan.slug === 'free' ? 'gratuito' : plan.slug === 'premium' ? 'premium' : 'profissional'}
      </p>
      <div>
        <label className="block text-neutral-600 mb-1">Nome do Plano</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-neutral-300" />
      </div>
      <div>
        <label className="block text-neutral-600 mb-1">Preço Mensal (Kuanza Angolano - Kz, ex.: 15000)</label>
        <input type="number" min={0} step={1} value={priceKz} onChange={(e) => setPriceKz(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-neutral-300 font-mono-tabular" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-neutral-600 mb-1">Máx. Convites</label>
          <input type="number" value={maxInv} onChange={(e) => setMaxInv(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-neutral-300 font-mono-tabular" />
        </div>
        <div>
          <label className="block text-neutral-600 mb-1">Armazenamento (MB)</label>
          <input type="number" value={maxStorage} onChange={(e) => setMaxStorage(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-neutral-300 font-mono-tabular" />
        </div>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={removeWm} onChange={(e) => setRemoveWm(e.target.checked)} />
        <span>Remover marca de água INVITTA</span>
      </label>
      <button type="submit" className="w-full py-2 rounded-lg bg-[#111111] text-white font-semibold">
        Guardar Alterações
      </button>
    </form>
  );
}
