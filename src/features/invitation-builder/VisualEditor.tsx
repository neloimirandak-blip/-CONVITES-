import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  Image as ImageIcon,
  Monitor,
  Music,
  Plus,
  Redo2,
  Save,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AMBIENT_EFFECTS,
  AMBIENT_EFFECT_LABELS,
  OPENING_CATALOG,
  PHOTO_STYLES,
  PHOTO_STYLE_LABELS,
  SCROLL_ANIMATIONS,
  SCROLL_ANIMATION_LABELS,
  SECTION_TYPES,
  THEME_PRESETS,
  computeMonogram,
  formatPortugueseDate,
  type AmbientEffectType,
  type DecorativeElement,
  type InvitationDocument,
  type InvitationSection,
  type OpeningType,
  type PhotoStyle,
  type ScrollAnimationType,
  type SectionType,
} from '../../schemas/invitation.ts';
import { apiFetch } from '../../services/api.ts';
import { useAuth } from '../authentication/AuthContext.tsx';
import { InvitationRenderer } from '../invitation-renderer/InvitationRenderer.tsx';
import { GuestSharePanel } from './GuestSharePanel.tsx';

interface MediaRecord {
  id: string;
  r2_key: string;
  file_name: string;
  mime_type: string;
  media_kind: string;
}

interface VisualEditorProps {
  projectId: string;
  onBack: () => void;
  onDuplicated: (newProjectId: string) => void;
}

const SECTION_LABELS: Record<SectionType, string> = {
  hero: 'Capa',
  message: 'Mensagem',
  story: 'História',
  date: 'Data e Hora',
  countdown: 'Contagem Decrescente',
  location: 'Localização',
  program: 'Programa do Horário',
  gallery: 'Fotos do Local do Evento',
  video: 'Vídeo',
  'dress-code': 'Código de Vestuário',
  gifts: 'Lista de Presentes',
  contacts: 'Contactos & WhatsApp',
  rsvp: 'Confirmação de Presença',
  'thank-you': 'Agradecimento',
  custom: 'Secção Personalizada',
};

export function VisualEditor({ projectId, onBack, onDuplicated }: VisualEditorProps) {
  const { user } = useAuth();
  const isPaidUser = Boolean(
    user?.plan &&
      (user.plan.remove_watermark ||
        Number(user.plan.price_monthly || 0) > 0 ||
        (user.plan.slug && user.plan.slug !== 'free')),
  );
  const [doc, setDoc] = useState<InvitationDocument | null>(null);
  const [projectTitle, setProjectTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [status, setStatus] = useState('draft');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [leftTab, setLeftTab] = useState<'sections' | 'decor' | 'media' | 'opening'>('sections');
  const [viewport, setViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [history, setHistory] = useState<InvitationDocument[]>([]);
  const [future, setFuture] = useState<InvitationDocument[]>([]);
  const [mediaList, setMediaList] = useState<MediaRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);

  // Publish modal state
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [pubSlug, setPubSlug] = useState('');
  const [pubVisibility, setPubVisibility] = useState<'public' | 'private' | 'password'>('public');
  const [pubPassword, setPubPassword] = useState('');
  const [pubOgTitle, setPubOgTitle] = useState('');
  const [pubOgDesc, setPubOgDesc] = useState('');
  const [pubNotice, setPubNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const autosaveTimer = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    apiFetch<{ project: Record<string, unknown> }>(`/api/projects/${projectId}`)
      .then((res) => {
        const parsed = JSON.parse(String(res.project.draft_json)) as InvitationDocument;
        parsed.showWatermark = !isPaidUser;
        setDoc(parsed);
        setProjectTitle(String(res.project.title));
        setSlug(String(res.project.slug));
        setPubSlug(String(res.project.slug));
        setPubOgTitle(String(res.project.title));
        setPubOgDesc(parsed.subtitle || '');
        setStatus(String(res.project.status));
        if (parsed.sections[0]) setSelectedSectionId(parsed.sections[0].id);
      })
      .catch(() => showToast('Não foi possível carregar o projecto.'));

    apiFetch<{ items: MediaRecord[] }>('/api/media')
      .then((res) => setMediaList(res.items || []))
      .catch(() => {});
  }, [projectId, isPaidUser]);

  const persistDoc = useCallback(
    async (nextDoc: InvitationDocument, nextTitle: string) => {
      setSaveState('saving');
      try {
        const enforcedDoc = { ...nextDoc, showWatermark: !isPaidUser };
        await apiFetch(`/api/projects/${projectId}`, {
          method: 'PUT',
          body: JSON.stringify({ title: nextTitle, document: enforcedDoc }),
        });
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [projectId, isPaidUser],
  );

  const updateDoc = (updater: (prev: InvitationDocument) => InvitationDocument) => {
    if (!doc) return;
    setHistory((h) => [...h.slice(-24), doc]);
    setFuture([]);
    const next = { ...updater(doc), showWatermark: !isPaidUser };
    setDoc(next);
    setSaveState('unsaved');

    if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => {
      persistDoc(next, next.title);
    }, 900);
  };

  const handleUndo = () => {
    if (history.length === 0 || !doc) return;
    const prev = history[history.length - 1];
    setFuture((f) => [doc, ...f]);
    setHistory((h) => h.slice(0, -1));
    setDoc(prev);
    persistDoc(prev, prev.title);
  };

  const handleRedo = () => {
    if (future.length === 0 || !doc) return;
    const next = future[0];
    setHistory((h) => [...h, doc]);
    setFuture((f) => f.slice(1));
    setDoc(next);
    persistDoc(next, next.title);
  };

  if (!doc) {
    return (
      <div className="p-12 text-center text-sm text-neutral-500">
        A carregar estúdio visual...
      </div>
    );
  }

  const activeSection = doc.sections.find((s) => s.id === selectedSectionId) || doc.sections[0];

  const syncDocumentTitle = (newTitle: string) => {
    setProjectTitle(newTitle);
    updateDoc((prev) => {
      const oldTitle = prev.title?.trim() || '';
      const cleanNew = newTitle;
      const replaceOccurrences = (text: string) => {
        if (!oldTitle || oldTitle === cleanNew || !cleanNew.trim()) return text;
        return text.split(oldTitle).join(cleanNew);
      };

      const nextHeadline = oldTitle && prev.opening.headline.includes(oldTitle)
        ? replaceOccurrences(prev.opening.headline)
        : prev.opening.headline.includes('·')
          ? `${prev.opening.headline.split('·')[0].trim()} · ${cleanNew}`
          : prev.opening.headline;

      return {
        ...prev,
        title: cleanNew,
        opening: {
          ...prev.opening,
          monogram: cleanNew.trim() ? computeMonogram(cleanNew) : prev.opening.monogram,
          headline: nextHeadline,
        },
        sections: prev.sections.map((s) =>
          s.type === 'hero'
            ? {
                ...s,
                title: cleanNew,
                subtitle: replaceOccurrences(s.subtitle),
                body: replaceOccurrences(s.body),
              }
            : {
                ...s,
                title: replaceOccurrences(s.title),
                subtitle: replaceOccurrences(s.subtitle),
                body: replaceOccurrences(s.body),
              },
        ),
      };
    });
  };

  const updateSection = (sectionId: string, patch: Partial<InvitationSection>) => {
    const targetSec = doc.sections.find((s) => s.id === sectionId);
    if (targetSec?.type === 'hero' && typeof patch.title === 'string') {
      const { title: newHeroTitle, ...restPatch } = patch;
      syncDocumentTitle(newHeroTitle);
      if (Object.keys(restPatch).length === 0) return;
      updateDoc((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, ...restPatch } : s)),
      }));
      return;
    }
    updateDoc((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)),
    }));
  };

  const addSection = (type: SectionType) => {
    const newSec: InvitationSection = {
      id: `sec-${Date.now()}`,
      type,
      title: SECTION_LABELS[type],
      subtitle: '',
      body: 'Edite o texto desta secção na barra lateral direita.',
      visible: true,
      backgroundType: 'gradient',
      backgroundColor: doc.theme.surface,
      gradientTo: doc.theme.gradientTo || doc.theme.background,
      gradientAngle: 155,
      backgroundMediaUrl: '',
      photoStyle: 'fade-bottom',
      textColor: doc.theme.text,
      accentColor: doc.theme.accent,
      fontFamily: 'Cormorant Garamond',
      fontSize: 'md',
      textAlign: 'center',
      paddingY: 'normal',
      animation: {
        type: 'fade-up',
        speed: 1,
        intensity: 1,
        durationMs: 850,
        direction: 'up',
        delayMs: 0,
        exitEffect: 'fade',
        bidirectional: true,
      },
      elements: [],
      data: type === 'program' ? { items: [{ time: '18:00', title: 'Novo Momento' }] } : type === 'gallery' ? { images: [] } : {},
    };
    updateDoc((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    setSelectedSectionId(newSec.id);
  };

  const duplicateSection = (sec: InvitationSection) => {
    const copy: InvitationSection = { ...sec, id: `sec-${Date.now()}`, title: `${sec.title} (Cópia)` };
    updateDoc((prev) => ({ ...prev, sections: [...prev.sections, copy] }));
    setSelectedSectionId(copy.id);
  };

  const removeSection = (id: string) => {
    if (doc.sections.length <= 1) {
      showToast('O convite deve manter pelo menos uma secção.');
      return;
    }
    updateDoc((prev) => ({ ...prev, sections: prev.sections.filter((s) => s.id !== id) }));
    if (selectedSectionId === id) {
      const remaining = doc.sections.find((s) => s.id !== id);
      if (remaining) setSelectedSectionId(remaining.id);
    }
  };

  const addDecorativeElement = (kind: DecorativeElement['kind']) => {
    if (!activeSection) return;
    const el: DecorativeElement = {
      id: `el-${Date.now()}`,
      kind,
      label: kind === 'text' ? 'Subtítulo Editorial' : kind,
      color: activeSection.accentColor,
      size: 48,
      opacity: 0.9,
      position: 'top',
      customText: kind === 'text' ? 'CELEBRAÇÃO ESPECIAL' : undefined,
    };
    updateSection(activeSection.id, { elements: [...activeSection.elements, el] });
    showToast('Elemento adicionado à secção.');
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('projectId', projectId);
      const res = await apiFetch<{ item: MediaRecord; url: string }>('/api/media/upload', {
        method: 'POST',
        body: fd,
      });
      setMediaList((prev) => [res.item, ...prev]);
      showToast('Ficheiro carregado para a biblioteca multimédia.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Falha no upload.');
    } finally {
      setUploading(false);
    }
  };

  const applyMediaToSection = (item: MediaRecord) => {
    const url = `/r2/${item.r2_key}`;
    if (item.media_kind === 'audio') {
      updateDoc((prev) => ({
        ...prev,
        ambient: { ...prev.ambient, musicUrl: url, musicTitle: item.file_name, musicEnabled: true },
      }));
      showToast('Música ambiente associada ao convite.');
      return;
    }
    if (!activeSection) return;
    if (item.media_kind === 'video') {
      updateSection(activeSection.id, {
        type: 'video',
        data: { ...activeSection.data, videoUrl: url },
      });
      showToast('Vídeo associado à secção.');
      return;
    }
    if (activeSection.type === 'gallery') {
      const imgs = Array.isArray(activeSection.data?.images) ? (activeSection.data.images as string[]) : [];
      updateSection(activeSection.id, {
        data: { ...activeSection.data, images: [...imgs, url] },
      });
      showToast('Fotografia adicionada à galeria.');
    } else {
      updateSection(activeSection.id, {
        backgroundType: 'image',
        backgroundMediaUrl: url,
      });
      showToast('Imagem definida como fundo da secção.');
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPubNotice(null);
    try {
      await persistDoc(doc, projectTitle);
      const res = await apiFetch<{ publicPath: string; project: { slug: string } }>(`/api/projects/${projectId}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          slug: pubSlug,
          visibility: pubVisibility,
          password: pubVisibility === 'password' ? pubPassword : undefined,
          ogTitle: pubOgTitle,
          ogDescription: pubOgDesc,
        }),
      });
      setSlug(res.project.slug);
      setStatus('published');
      setPubNotice(`${window.location.origin}${res.publicPath}`);
      showToast('Convite publicado com sucesso.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao publicar.');
    }
  };

  const handleDuplicateProject = async () => {
    try {
      const res = await apiFetch<{ project: { id: string } }>(`/api/projects/${projectId}/duplicate`, {
        method: 'POST',
      });
      onDuplicated(res.project.id);
    } catch {
      showToast('Erro ao duplicar convite.');
    }
  };

  const handleSaveAsTemplate = async () => {
    try {
      await apiFetch(`/api/projects/${projectId}/save-template`, { method: 'POST' });
      showToast('Guardado como modelo pessoal.');
    } catch {
      showToast('Erro ao guardar modelo.');
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-[#F5F4F0] border border-neutral-200 rounded-2xl overflow-hidden">
      {/* Top Editor Toolbar */}
      <div className="h-14 px-4 bg-white border-b border-neutral-200 flex items-center justify-between gap-4 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 px-2.5 py-1.5 rounded-lg hover:bg-neutral-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar</span>
          </button>
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => syncDocumentTitle(e.target.value)}
            className="text-sm font-semibold text-[#111111] bg-transparent border-b border-transparent focus:border-[#C6A769] focus:outline-none px-1 py-0.5 w-44 sm:w-56"
          />
          <span className="text-[11px] font-mono-tabular text-neutral-500 whitespace-nowrap">
            {saveState === 'saving'
              ? 'A guardar...'
              : saveState === 'unsaved'
                ? 'Alterações pendentes'
                : saveState === 'error'
                  ? 'Erro ao guardar'
                  : 'Guardado automaticamente'}
            {' · '}
            {isPaidUser ? 'Sem marca de água' : 'Com marca de água (Plano Gratuito)'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Desfazer"
            className="p-2 rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 disabled:opacity-35"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={future.length === 0}
            title="Refazer"
            className="p-2 rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 disabled:opacity-35"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-0.5 p-0.5 bg-neutral-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`p-1.5 rounded-md ${viewport === 'mobile' ? 'bg-white shadow-sm text-[#111111]' : 'text-neutral-500'}`}
              title="Visualizar em telemóvel"
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`p-1.5 rounded-md ${viewport === 'desktop' ? 'bg-white shadow-sm text-[#111111]' : 'text-neutral-500'}`}
              title="Visualizar em computador"
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDuplicateProject}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 hover:bg-neutral-50 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Duplicar</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAsTemplate}
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 hover:bg-neutral-50 whitespace-nowrap"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Guardar Modelo</span>
          </button>

          <button
            type="button"
            onClick={() => persistDoc(doc, projectTitle)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 hover:bg-neutral-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Guardar</span>
          </button>

          {status === 'published' && (
            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[#C6A769] bg-[#FAF7F2] text-[#111111] hover:bg-[#F3ECE0] whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 text-[#8E6F36]" />
              <span>Partilhar QR</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPublishModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#111111] text-white hover:bg-[#222222] whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-[#C6A769]" />
            <span>{status === 'published' ? 'Actualizar Publicação' : 'Publicar'}</span>
          </button>
        </div>
      </div>

      {/* 3-Pane Studio Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR: Tools, Sections, Elements, Media */}
        <aside className="lg:col-span-3 bg-white border-r border-neutral-200 flex flex-col min-h-0">
          <div className="grid grid-cols-4 border-b border-neutral-200 text-[11px] font-medium">
            {[
              ['sections', 'Secções'],
              ['decor', 'Ornamentos'],
              ['media', 'Multimédia'],
              ['opening', 'Abertura'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLeftTab(key as typeof leftTab)}
                className={`py-2.5 px-1 text-center border-b-2 transition-colors ${
                  leftTab === key
                    ? 'border-[#111111] text-[#111111] font-semibold'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {leftTab === 'sections' && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-neutral-700">Ordem das Secções (arraste para reordenar)</p>
                  {doc.sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDraggedIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (draggedIdx === null || draggedIdx === idx) return;
                        updateDoc((prev) => {
                          const arr = [...prev.sections];
                          const [moved] = arr.splice(draggedIdx, 1);
                          arr.splice(idx, 0, moved);
                          return { ...prev, sections: arr };
                        });
                        setDraggedIdx(null);
                      }}
                      onClick={() => setSelectedSectionId(sec.id)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${
                        selectedSectionId === sec.id
                          ? 'border-[#111111] bg-[#FAF7F2]'
                          : 'border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        <span className="truncate font-medium">{sec.title}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateSection(sec.id, { visible: !sec.visible });
                          }}
                          className="p-1 text-neutral-500 hover:text-neutral-900"
                          title={sec.visible ? 'Ocultar' : 'Mostrar'}
                        >
                          {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicateSection(sec);
                          }}
                          className="p-1 text-neutral-500 hover:text-neutral-900"
                          title="Duplicar secção"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeSection(sec.id);
                          }}
                          className="p-1 text-neutral-400 hover:text-red-600"
                          title="Eliminar secção"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-neutral-200">
                  <p className="text-xs font-semibold text-neutral-700 mb-2">Adicionar Nova Secção</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SECTION_TYPES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => addSection(st)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-neutral-200 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 text-left"
                      >
                        <Plus className="w-3 h-3 text-[#C6A769] shrink-0" />
                        <span className="truncate">{SECTION_LABELS[st]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {leftTab === 'decor' && (
              <div className="space-y-3">
                <p className="text-xs text-neutral-600">
                  Adicione ornamentos à secção seleccionada ({activeSection.title}).
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ['ornament', 'Brasão Clássico'],
                    ['flower', 'Flor Botânica'],
                    ['heart', 'Coração Editorial'],
                    ['frame', 'Moldura Linha'],
                    ['line', 'Filete Dourado'],
                    ['icon', 'Medalhão'],
                    ['text', 'Etiqueta de Texto'],
                  ].map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => addDecorativeElement(kind as DecorativeElement['kind'])}
                      className="p-3 rounded-xl border border-neutral-200 text-xs font-medium hover:bg-[#FAF7F2] hover:border-[#C6A769] text-left"
                    >
                      + {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {leftTab === 'media' && (
              <div className="space-y-4">
                <label className="flex flex-col items-center justify-center p-4 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 hover:bg-neutral-100 cursor-pointer text-center">
                  <Upload className="w-5 h-5 text-[#C6A769] mb-1.5" />
                  <span className="text-xs font-semibold text-neutral-800">
                    {uploading ? 'A carregar ficheiro...' : 'Carregar Foto, Vídeo ou Áudio'}
                  </span>
                  <span className="text-[11px] text-neutral-500 mt-0.5">JPG, PNG, WebP, MP4, MP3</span>
                  <input type="file" className="hidden" onChange={handleMediaUpload} accept="image/*,video/mp4,video/webm,audio/*" />
                </label>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-neutral-700">Biblioteca Multimédia ({mediaList.length})</p>
                  {mediaList.length === 0 ? (
                    <p className="text-xs text-neutral-500">Ainda não carregou ficheiros multimédia.</p>
                  ) : (
                    mediaList.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 p-2 rounded-lg border border-neutral-200 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          {m.media_kind === 'audio' ? (
                            <Music className="w-4 h-4 text-[#C6A769] shrink-0" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-[#C6A769] shrink-0" />
                          )}
                          <span className="truncate">{m.file_name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => applyMediaToSection(m)}
                          className="px-2 py-1 rounded bg-[#111111] text-white text-[11px] shrink-0"
                        >
                          Usar
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {leftTab === 'opening' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Experiência de Abertura</label>
                  <select
                    value={doc.opening.type}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        opening: { ...prev.opening, type: e.target.value as OpeningType },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                  >
                    {OPENING_CATALOG.map((op) => (
                      <option key={op.type} value={op.type}>
                        {op.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Nomes / Título na Abertura</label>
                  <input
                    type="text"
                    value={doc.title}
                    onChange={(e) => syncDocumentTitle(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Subtítulo da Abertura</label>
                  <input
                    type="text"
                    value={doc.opening.headline}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        opening: { ...prev.opening, headline: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Monograma do Selo</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={doc.opening.monogram}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        opening: { ...prev.opening, monogram: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Texto de Chamada</label>
                  <input
                    type="text"
                    value={doc.opening.ctaLabel}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        opening: { ...prev.opening, ctaLabel: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Foto de Capa da Abertura</label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111111] text-white text-[11px] font-semibold cursor-pointer">
                      <Upload className="w-3 h-3 text-[#C6A769]" />
                      <span>Carregar Foto</span>
                      <input
                        type="file"
                        className="hidden"
                        accept="image/*"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploading(true);
                          try {
                            const fd = new FormData();
                            fd.append('file', file);
                            fd.append('projectId', projectId);
                            const res = await apiFetch<{ item: MediaRecord; url: string }>('/api/media/upload', {
                              method: 'POST',
                              body: fd,
                            });
                            setMediaList((prev) => [res.item, ...prev]);
                            updateDoc((prev) => ({
                              ...prev,
                              opening: { ...prev.opening, coverPhotoUrl: res.url },
                            }));
                            showToast('Foto da abertura actualizada.');
                          } catch {
                            showToast('Erro ao carregar fotografia.');
                          } finally {
                            setUploading(false);
                          }
                        }}
                      />
                    </label>
                    {doc.opening.coverPhotoUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          updateDoc((prev) => ({
                            ...prev,
                            opening: { ...prev.opening, coverPhotoUrl: '' },
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 text-[11px] text-neutral-600 hover:text-red-600"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Tema & Degradê Global</label>
                  <select
                    value={doc.theme.id}
                    onChange={(e) => {
                      const th = THEME_PRESETS.find((t) => t.id === e.target.value);
                      if (!th) return;
                      updateDoc((prev) => ({
                        ...prev,
                        theme: th,
                        opening: { ...prev.opening, sealColor: th.accent },
                        sections: prev.sections.map((s, i) => ({
                          ...s,
                          backgroundType: s.backgroundType === 'image' ? 'image' : 'gradient',
                          backgroundColor: i % 2 === 0 ? th.background : th.surface,
                          gradientTo: i % 2 === 0 ? th.gradientTo : th.background,
                          textColor: th.text,
                          accentColor: th.accent,
                        })),
                      }));
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                  >
                    {THEME_PRESETS.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Efeito Ambiente</label>
                  <select
                    value={doc.ambient.effect}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        ambient: { ...prev.ambient, effect: e.target.value as AmbientEffectType },
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                  >
                    {AMBIENT_EFFECTS.map((ef) => (
                      <option key={ef} value={ef}>
                        {AMBIENT_EFFECT_LABELS[ef]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* CENTER VIEWPORT: Live Preview */}
        <main className="lg:col-span-6 bg-[#ECEAE4] p-4 sm:p-6 flex items-center justify-center overflow-hidden min-h-0">
          <div
            className={`relative bg-white rounded-2xl shadow-xl border border-neutral-300 overflow-y-auto overflow-x-hidden transition-all h-full ${
              viewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'
            }`}
          >
            <InvitationRenderer
              doc={{ ...doc, showWatermark: !isPaidUser }}
              slug={slug}
              isPreview={true}
              contained={true}
              selectedSectionId={activeSection.id}
              onSelectSection={(id) => setSelectedSectionId(id)}
            />
          </div>
        </main>

        {/* RIGHT SIDEBAR: Properties & Animation Inspector */}
        <aside className="lg:col-span-3 bg-white border-l border-neutral-200 overflow-y-auto p-4 space-y-5 min-h-0">
          <div>
            <p className="text-[11px] font-mono-tabular text-neutral-400">
              Secção seleccionada · {SECTION_LABELS[activeSection.type] || activeSection.type}
            </p>
            <h3 className="text-sm font-semibold text-[#111111] mt-0.5">{activeSection.title}</h3>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Título</label>
              <input
                type="text"
                value={activeSection.title}
                onChange={(e) => updateSection(activeSection.id, { title: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Subtítulo</label>
              <input
                type="text"
                value={activeSection.subtitle}
                onChange={(e) => updateSection(activeSection.id, { subtitle: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Texto / Conteúdo</label>
              <textarea
                rows={4}
                value={activeSection.body}
                onChange={(e) => updateSection(activeSection.id, { body: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
              />
            </div>

            {/* Dedicated Photo & Media Form for Section */}
            <div className="p-3 rounded-xl border border-neutral-200 bg-[#FAF7F2] space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#111111]">Fotografia da Secção</p>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#111111] text-white text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-3 h-3 text-[#C6A769]" />
                  <span>{uploading ? 'A enviar...' : 'Trocar Foto'}</span>
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setUploading(true);
                      try {
                        const fd = new FormData();
                        fd.append('file', file);
                        fd.append('projectId', projectId);
                        const res = await apiFetch<{ item: MediaRecord; url: string }>('/api/media/upload', {
                          method: 'POST',
                          body: fd,
                        });
                        setMediaList((prev) => [res.item, ...prev]);
                        updateSection(activeSection.id, {
                          backgroundMediaUrl: res.url,
                          data: { ...activeSection.data, photoUrl: res.url },
                        });
                        showToast('Fotografia da secção actualizada.');
                      } catch {
                        showToast('Erro ao carregar fotografia.');
                      } finally {
                        setUploading(false);
                      }
                    }}
                  />
                </label>
              </div>

              {(activeSection.backgroundMediaUrl || typeof activeSection.data?.photoUrl === 'string') && (
                <div className="relative h-24 rounded-lg overflow-hidden border border-neutral-300 bg-white">
                  <img
                    src={activeSection.backgroundMediaUrl || String(activeSection.data?.photoUrl)}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSection(activeSection.id, {
                        backgroundMediaUrl: '',
                        backgroundType: activeSection.backgroundType === 'image' ? 'gradient' : activeSection.backgroundType,
                        data: { ...activeSection.data, photoUrl: '' },
                      })
                    }
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/75 text-white hover:bg-black"
                    title="Remover fotografia"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">URL da Fotografia</label>
                <input
                  type="text"
                  value={activeSection.backgroundMediaUrl}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      backgroundMediaUrl: e.target.value,
                      data: { ...activeSection.data, photoUrl: e.target.value },
                    })
                  }
                  placeholder="/r2/... ou https://..."
                  className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-neutral-300 bg-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Estilo de Moldura & Fade</label>
                <select
                  value={activeSection.photoStyle || 'fade-bottom'}
                  onChange={(e) =>
                    updateSection(activeSection.id, { photoStyle: e.target.value as PhotoStyle })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white"
                >
                  {PHOTO_STYLES.map((ps) => (
                    <option key={ps} value={ps}>
                      {PHOTO_STYLE_LABELS[ps]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(activeSection.type === 'countdown' || activeSection.type === 'date' || activeSection.type === 'hero') && (
              <div className="p-3 rounded-xl border border-neutral-200 bg-[#FAF7F2] space-y-2.5">
                <p className="text-xs font-semibold text-[#111111]">Data e Hora do Evento</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Data</label>
                    <input
                      type="date"
                      value={doc.eventDetails.eventDate || ''}
                      onChange={(e) => {
                        const newDate = e.target.value;
                        const timeVal = (doc.eventDetails.ceremonyTime || '17:00').slice(0, 5);
                        updateDoc((prev) => ({
                          ...prev,
                          eventDetails: { ...prev.eventDetails, eventDate: newDate },
                          sections: prev.sections.map((s) =>
                            s.type === 'countdown'
                              ? {
                                  ...s,
                                  subtitle: newDate ? `${formatPortugueseDate(newDate)} às ${timeVal}` : s.subtitle,
                                  data: { ...s.data, targetDate: `${newDate}T${timeVal}:00` },
                                }
                              : s,
                          ),
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Hora</label>
                    <input
                      type="time"
                      value={(doc.eventDetails.ceremonyTime || '17:00').slice(0, 5)}
                      onChange={(e) => {
                        const newTime = e.target.value || '17:00';
                        const dateVal = doc.eventDetails.eventDate || '2026-09-19';
                        updateDoc((prev) => ({
                          ...prev,
                          eventDetails: { ...prev.eventDetails, ceremonyTime: newTime },
                          sections: prev.sections.map((s) =>
                            s.type === 'countdown'
                              ? {
                                  ...s,
                                  subtitle: `${formatPortugueseDate(dateVal)} às ${newTime}`,
                                  data: { ...s.data, targetDate: `${dateVal}T${newTime}:00` },
                                }
                              : s,
                          ),
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 bg-white font-mono-tabular"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-neutral-500">
                  A contagem decrescente calcula automaticamente com base nesta data e hora.
                </p>
              </div>
            )}

            {activeSection.type === 'gallery' && (
              <div className="p-3 rounded-xl border border-neutral-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#111111]">Fotos do Local do Evento</p>
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-300 text-[11px] font-medium cursor-pointer hover:bg-neutral-50">
                    <Plus className="w-3 h-3" />
                    <span>Adicionar</span>
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      accept="image/*"
                      onChange={async (e) => {
                        const files = e.target.files;
                        if (!files || files.length === 0) return;
                        setUploading(true);
                        try {
                          const existing = Array.isArray(activeSection.data?.images)
                            ? (activeSection.data.images as string[])
                            : [];
                          const added: string[] = [];
                          for (const file of Array.from(files)) {
                            const fd = new FormData();
                            fd.append('file', file);
                            fd.append('projectId', projectId);
                            const res = await apiFetch<{ item: MediaRecord; url: string }>('/api/media/upload', {
                              method: 'POST',
                              body: fd,
                            });
                            setMediaList((prev) => [res.item, ...prev]);
                            added.push(res.url);
                          }
                          updateSection(activeSection.id, {
                            data: { ...activeSection.data, images: [...existing, ...added] },
                          });
                          showToast('Fotos adicionadas à galeria.');
                        } catch {
                          showToast('Erro ao carregar fotos.');
                        } finally {
                          setUploading(false);
                        }
                      }}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(Array.isArray(activeSection.data?.images) ? (activeSection.data.images as string[]) : []).map(
                    (imgUrl, idx) => (
                      <div key={idx} className="relative w-12 h-12 rounded-md overflow-hidden border border-neutral-200">
                        <img src={imgUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => {
                            const list = Array.isArray(activeSection.data?.images)
                              ? (activeSection.data.images as string[])
                              : [];
                            updateSection(activeSection.id, {
                              data: { ...activeSection.data, images: list.filter((_, i) => i !== idx) },
                            });
                          }}
                          className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/75 text-white"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ),
                  )}
                </div>
              </div>
            )}

            {activeSection.type === 'program' && (
              <div className="p-3 rounded-xl border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#111111]">Programa do Horário</p>
                  <button
                    type="button"
                    onClick={() => {
                      const items = Array.isArray(activeSection.data?.items)
                        ? (activeSection.data.items as Array<{ time: string; title: string }>)
                        : [];
                      updateSection(activeSection.id, {
                        data: { ...activeSection.data, items: [...items, { time: '20:00', title: 'Novo Momento' }] },
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-300 text-[11px]"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Horário</span>
                  </button>
                </div>
                {(Array.isArray(activeSection.data?.items)
                  ? (activeSection.data.items as Array<{ time: string; title: string }>)
                  : []
                ).map((item, idx, arr) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={item.time}
                      onChange={(e) => {
                        const copy = [...arr];
                        copy[idx] = { ...copy[idx], time: e.target.value };
                        updateSection(activeSection.id, { data: { ...activeSection.data, items: copy } });
                      }}
                      className="w-16 px-2 py-1 text-[11px] rounded border border-neutral-300 font-mono-tabular"
                    />
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => {
                        const copy = [...arr];
                        copy[idx] = { ...copy[idx], title: e.target.value };
                        updateSection(activeSection.id, { data: { ...activeSection.data, items: copy } });
                      }}
                      className="flex-1 px-2 py-1 text-[11px] rounded border border-neutral-300"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(activeSection.id, {
                          data: { ...activeSection.data, items: arr.filter((_, i) => i !== idx) },
                        })
                      }
                      className="text-neutral-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {activeSection.type === 'location' && (
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Morada para GPS / Mapa</label>
                <input
                  type="text"
                  value={String(activeSection.data?.address || '')}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      data: { ...activeSection.data, address: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
              </div>
            )}

            {activeSection.type === 'contacts' && (
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Número WhatsApp</label>
                <input
                  type="tel"
                  value={String(activeSection.data?.whatsapp || '')}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      data: { ...activeSection.data, whatsapp: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-300"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Fonte</label>
                <select
                  value={activeSection.fontFamily}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      fontFamily: e.target.value as InvitationSection['fontFamily'],
                    })
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                >
                  <option value="Cormorant Garamond">Serif Clássica</option>
                  <option value="Plus Jakarta Sans">Sans Moderna</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Alinhamento</label>
                <select
                  value={activeSection.textAlign}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      textAlign: e.target.value as InvitationSection['textAlign'],
                    })
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                >
                  <option value="center">Centro</option>
                  <option value="left">Esquerda</option>
                  <option value="right">Direita</option>
                </select>
              </div>
            </div>

            {/* Gradient & Colors */}
            <div className="p-3 rounded-xl border border-neutral-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111111]">Fundo & Degradê</span>
                <select
                  value={activeSection.backgroundType}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      backgroundType: e.target.value as InvitationSection['backgroundType'],
                    })
                  }
                  className="px-2 py-1 text-[11px] rounded border border-neutral-300 bg-white"
                >
                  <option value="gradient">Degradê</option>
                  <option value="solid">Cor Sólida</option>
                  <option value="image">Foto de Fundo</option>
                </select>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <div>
                  <label className="block text-[10px] text-neutral-600 mb-1">Início</label>
                  <input
                    type="color"
                    value={activeSection.backgroundColor}
                    onChange={(e) => updateSection(activeSection.id, { backgroundColor: e.target.value })}
                    className="w-full h-7 rounded border border-neutral-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-600 mb-1">Fim</label>
                  <input
                    type="color"
                    value={activeSection.gradientTo || doc.theme.gradientTo || activeSection.backgroundColor}
                    onChange={(e) => updateSection(activeSection.id, { gradientTo: e.target.value })}
                    className="w-full h-7 rounded border border-neutral-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-600 mb-1">Texto</label>
                  <input
                    type="color"
                    value={activeSection.textColor}
                    onChange={(e) => updateSection(activeSection.id, { textColor: e.target.value })}
                    className="w-full h-7 rounded border border-neutral-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-600 mb-1">Destaque</label>
                  <input
                    type="color"
                    value={activeSection.accentColor}
                    onChange={(e) => updateSection(activeSection.id, { accentColor: e.target.value })}
                    className="w-full h-7 rounded border border-neutral-300 cursor-pointer"
                  />
                </div>
              </div>

              {activeSection.backgroundType === 'gradient' && (
                <div>
                  <label className="block text-[10px] text-neutral-600 mb-1">
                    Ângulo do Degradê ({activeSection.gradientAngle ?? 155}°)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={activeSection.gradientAngle ?? 155}
                    onChange={(e) => updateSection(activeSection.id, { gradientAngle: Number(e.target.value) })}
                    className="w-full accent-[#C6A769]"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Animation Config */}
          <div className="pt-4 border-t border-neutral-200 space-y-3">
            <p className="text-xs font-semibold text-[#111111]">Animação da Secção</p>
            <div>
              <label className="block text-[11px] text-neutral-600 mb-1">Tipo de Efeito</label>
              <select
                value={activeSection.animation.type}
                onChange={(e) =>
                  updateSection(activeSection.id, {
                    animation: { ...activeSection.animation, type: e.target.value as ScrollAnimationType },
                  })
                }
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
              >
                {SCROLL_ANIMATIONS.map((a) => (
                  <option key={a} value={a}>
                    {SCROLL_ANIMATION_LABELS[a]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Duração (ms)</label>
                <input
                  type="number"
                  min={200}
                  max={3000}
                  step={50}
                  value={activeSection.animation.durationMs}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      animation: { ...activeSection.animation, durationMs: Number(e.target.value) },
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Atraso (ms)</label>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  step={50}
                  value={activeSection.animation.delayMs}
                  onChange={(e) =>
                    updateSection(activeSection.id, {
                      animation: { ...activeSection.animation, delayMs: Number(e.target.value) },
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-300 font-mono-tabular"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={activeSection.animation.bidirectional}
                onChange={(e) =>
                  updateSection(activeSection.id, {
                    animation: { ...activeSection.animation, bidirectional: e.target.checked },
                  })
                }
                className="accent-[#111111]"
              />
              <span>Scroll bidireccional (subir e descer)</span>
            </label>
          </div>

          {/* Elements inside section */}
          {activeSection.elements.length > 0 && (
            <div className="pt-4 border-t border-neutral-200 space-y-2">
              <p className="text-xs font-semibold text-[#111111]">Elementos na Secção</p>
              {activeSection.elements.map((el) => (
                <div key={el.id} className="flex items-center justify-between text-xs p-2 rounded-lg border border-neutral-200">
                  <span>{el.label || el.kind}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSection(activeSection.id, {
                        elements: activeSection.elements.filter((x) => x.id !== el.id),
                      })
                    }
                    className="text-neutral-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-medium shadow-xl flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-[#C6A769]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Publish Modal */}
      {showPublishModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handlePublish}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-neutral-200 shadow-2xl"
          >
            <h3 className="font-display text-2xl font-semibold text-[#111111]">Publicar Convite</h3>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Link Exclusivo</label>
              <div className="flex items-center rounded-lg border border-neutral-300 overflow-hidden">
                <span className="px-3 py-2 bg-neutral-50 text-xs text-neutral-500 border-r border-neutral-200 font-mono-tabular">
                  /i/
                </span>
                <input
                  type="text"
                  required
                  value={pubSlug}
                  onChange={(e) => setPubSlug(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Visibilidade</label>
              <select
                value={pubVisibility}
                onChange={(e) => setPubVisibility(e.target.value as 'public' | 'private' | 'password')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 bg-white"
              >
                <option value="public">Público (qualquer convidado com o link)</option>
                <option value="password">Protegido por palavra-passe</option>
                <option value="private">Privado (desactivado ao público)</option>
              </select>
            </div>

            {pubVisibility === 'password' && (
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Palavra-passe do Convite</label>
                <input
                  type="password"
                  required
                  value={pubPassword}
                  onChange={(e) => setPubPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Título de Partilha para WhatsApp</label>
              <input
                type="text"
                value={pubOgTitle}
                onChange={(e) => setPubOgTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Descrição para WhatsApp</label>
              <textarea
                rows={2}
                value={pubOgDesc}
                onChange={(e) => setPubOgDesc(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300"
              />
            </div>

            {pubNotice && (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-1.5 font-semibold">
                  <Check className="w-4 h-4" />
                  <span>Convite publicado! Preencha o nome do convidado para partilhar com QR Code.</span>
                </div>
                <GuestSharePanel projectId={projectId} slug={slug} title={projectTitle} onToast={showToast} />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPublishModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-neutral-200"
              >
                Fechar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white hover:bg-[#222222]"
              >
                Confirmar Publicação
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dedicated Secure QR Share Modal */}
      {showShareModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setShowShareModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-neutral-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-semibold text-[#111111]">Partilhar Convite</h3>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 hover:bg-neutral-50"
              >
                Fechar
              </button>
            </div>
            <GuestSharePanel projectId={projectId} slug={slug} title={projectTitle} onToast={showToast} />
          </div>
        </div>
      )}
    </div>
  );
}
