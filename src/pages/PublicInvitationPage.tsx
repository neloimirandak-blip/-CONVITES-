import { Lock } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { InvitationRenderer } from '../features/invitation-renderer/InvitationRenderer.tsx';
import type { InvitationDocument } from '../schemas/invitation.ts';
import { ApiError, apiFetch } from '../services/api.ts';

export interface PublicGuestPass {
  guestName: string;
  inviteCode: string;
  status: string;
}

export function PublicInvitationPage({ slug }: { slug: string }) {
  const [doc, setDoc] = useState<InvitationDocument | null>(null);
  const [guestPass, setGuestPass] = useState<PublicGuestPass | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [inviteTitle, setInviteTitle] = useState('');

  const loadInvite = async (pass?: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams(window.location.search);
      const guestCode = params.get('c')?.trim() || '';
      const query = guestCode ? `?c=${encodeURIComponent(guestCode)}` : '';
      const res = await apiFetch<{
        title: string;
        document: InvitationDocument;
        guestPass?: PublicGuestPass | null;
      }>(`/api/public/invitations/${encodeURIComponent(slug)}${query}`, {
        headers: pass ? { 'X-Invite-Password': pass } : undefined,
      });
      setDoc(res.document);
      setGuestPass(res.guestPass || null);
      setNeedsPassword(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && err.data.error === 'password_required') {
        setNeedsPassword(true);
        setInviteTitle(String(err.data.title || 'Convite Protegido'));
      } else {
        setError(err instanceof Error ? err.message : 'Convite indisponível.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvite();
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2] text-sm text-neutral-600">
        A preparar experiência...
      </div>
    );
  }

  if (needsPassword) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2] p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadInvite(password);
          }}
          className="bg-white border border-neutral-200 rounded-2xl p-8 max-w-sm w-full text-center space-y-4 shadow-sm"
        >
          <Lock className="w-7 h-7 text-[#C6A769] mx-auto" />
          <h1 className="font-display text-2xl font-semibold text-[#111111]">{inviteTitle}</h1>
          <p className="text-xs text-neutral-600">Este convite requer palavra-passe de acesso.</p>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Palavra-passe"
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold">
            Abrir Convite
          </button>
        </form>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2] p-6 text-center">
        <div className="space-y-3">
          <h1 className="font-display text-3xl font-semibold text-[#111111]">Convite não encontrado</h1>
          <p className="text-sm text-neutral-600">{error || 'Verifique o endereço partilhado.'}</p>
          <a href="/" className="inline-block px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold">
            Ir para INVITTA STUDIO
          </a>
        </div>
      </div>
    );
  }

  return (
    <InvitationRenderer
      doc={doc}
      slug={slug}
      isPreview={false}
      contained={false}
      invitePassword={password || undefined}
      guestPass={guestPass}
    />
  );
}
