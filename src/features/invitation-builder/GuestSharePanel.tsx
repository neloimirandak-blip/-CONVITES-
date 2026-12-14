import { Check, Copy, Download, ExternalLink, Lock, QrCode, Share2, ShieldCheck, UserCheck } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../services/api.ts';

interface SharePassResponse {
  guest: {
    id: string;
    fullName: string;
    inviteCode: string;
    status: string;
  };
  sharePath: string;
  shareUrl?: string;
  qrText: string;
  qrDataUrl: string;
}

interface GuestSharePanelProps {
  projectId: string;
  slug: string;
  title: string;
  onToast?: (message: string) => void;
  onPassCreated?: () => void;
}

export function GuestSharePanel({ projectId, slug, title, onToast, onPassCreated }: GuestSharePanelProps) {
  const [guestName, setGuestName] = useState('');
  const [passData, setPassData] = useState<SharePassResponse | null>(null);
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const trimmedName = guestName.trim();
  const isReadyToShare = trimmedName.length >= 2;
  const fallbackShareUrl = `${window.location.origin}/i/${encodeURIComponent(slug)}?convidado=${encodeURIComponent(
    trimmedName,
  )}`;

  useEffect(() => {
    if (!isReadyToShare) {
      setPassData(null);
      setPreviewQrUrl('');
      setError(null);
      return;
    }

    let cancelled = false;

    // Immediate local QR encoding the full auto-open URL with guest name while server issues cryptographic code
    QRCode.toDataURL(fallbackShareUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setPreviewQrUrl(url);
      })
      .catch(() => {});

    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch<SharePassResponse>(`/api/projects/${encodeURIComponent(projectId)}/share-pass`, {
          method: 'POST',
          body: JSON.stringify({
            guestName: trimmedName,
            origin: window.location.origin,
          }),
        });
        if (!cancelled) {
          setPassData(res);
          onPassCreated?.();
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao gerar passe de segurança.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 380);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedName, isReadyToShare, projectId, fallbackShareUrl]);

  const ensurePass = async (): Promise<SharePassResponse | null> => {
    if (!isReadyToShare) return null;
    if (passData && passData.guest.fullName.toLowerCase() === trimmedName.toLowerCase()) {
      return passData;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<SharePassResponse>(`/api/projects/${encodeURIComponent(projectId)}/share-pass`, {
        method: 'POST',
        body: JSON.stringify({
          guestName: trimmedName,
          origin: window.location.origin,
        }),
      });
      setPassData(res);
      onPassCreated?.();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gerar passe de segurança.';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const resolveShareUrl = (resolved: SharePassResponse | null) =>
    resolved?.shareUrl || (resolved ? `${window.location.origin}${resolved.sharePath}` : fallbackShareUrl);

  const handleCopyLink = async () => {
    const resolved = await ensurePass();
    const fullUrl = resolveShareUrl(resolved);
    await navigator.clipboard.writeText(fullUrl);
    setCopied(true);
    onToast?.(`Link exclusivo de ${trimmedName} copiado.`);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleWhatsAppShare = async () => {
    const resolved = await ensurePass();
    const fullUrl = resolveShareUrl(resolved);
    const message = `Olá ${trimmedName}! Temos um convite especial para "${title}". Abra o seu convite personalizado com passe QR: ${fullUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    onToast?.(`Convite preparado para partilha com ${trimmedName}.`);
  };

  const handleDownloadQr = async () => {
    const resolved = await ensurePass();
    const imgSrc = resolved?.qrDataUrl || previewQrUrl;
    if (!imgSrc) return;
    const guestLabel = resolved?.guest.fullName || trimmedName;
    const inviteCodeLabel = resolved?.guest.inviteCode || '';

    // Composite a branded PNG card showing both the auto-open QR Code and the guest's name
    const img = new Image();
    img.onload = () => {
      const width = 420;
      const height = 510;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const fallbackLink = document.createElement('a');
        fallbackLink.href = imgSrc;
        fallbackLink.download = `qr-${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
        fallbackLink.click();
        return;
      }

      ctx.fillStyle = '#FAF7F2';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = '#C6A769';
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, width - 28, height - 28);

      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.font = '600 18px Georgia, serif';
      ctx.fillText(title.slice(0, 34), width / 2, 54);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(60, 74, 300, 300);
      ctx.drawImage(img, 70, 84, 280, 280);

      ctx.fillStyle = '#8E6F36';
      ctx.font = '600 11px sans-serif';
      ctx.fillText('CONVIDADO(A) · ACESSO AUTOMÁTICO', width / 2, 404);

      ctx.fillStyle = '#111111';
      ctx.font = '700 22px Georgia, serif';
      ctx.fillText(guestLabel.slice(0, 30), width / 2, 438);

      if (inviteCodeLabel) {
        ctx.fillStyle = '#555555';
        ctx.font = '500 13px monospace';
        ctx.fillText(inviteCodeLabel, width / 2, 466);
      }

      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `qr-${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      link.click();
    };
    img.src = imgSrc;
  };

  const displayedQr = passData?.qrDataUrl || previewQrUrl;
  const shareUrl = resolveShareUrl(passData);

  return (
    <div className="rounded-2xl border border-[#E5DEC9] bg-[#FAF7F2] p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#111111] text-[#C6A769] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-[#111111]">Sistema de Partilha Segura com QR Code</h4>
          <p className="text-xs text-neutral-600 mt-0.5">
            Introduza o nome do convidado antes de partilhar. O QR Code mostra o nome do convidado e abre o convite automaticamente ao ser lido. Este campo não aparece no convite enviado.
          </p>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-[#111111] mb-1.5">
          Nome do Convidado *
        </label>
        <input
          type="text"
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          placeholder="Ex.: Maria Clara & Família"
          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-neutral-300 bg-white text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#C6A769]"
        />
      </div>

      {!isReadyToShare ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-white/70 p-4 flex items-center gap-2.5 text-xs text-neutral-600">
          <Lock className="w-4 h-4 text-[#C6A769] shrink-0" />
          <span>Preencha o nome do convidado para gerar o QR Code nominal e desbloquear o botão Partilhar.</span>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="flex flex-col items-center shrink-0">
              <div className="w-32 h-32 rounded-xl border border-neutral-200 bg-white p-2 flex items-center justify-center">
                {displayedQr ? (
                  <img
                    src={displayedQr}
                    alt={`QR Code de ${trimmedName}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <QrCode className="w-8 h-8 text-neutral-300" />
                )}
              </div>
              <span className="mt-1.5 text-[11px] font-semibold text-[#111111] text-center max-w-[130px] truncate">
                {passData?.guest.fullName || trimmedName}
              </span>
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                <UserCheck className="w-3.5 h-3.5" />
                <span>QR Nominal: {passData?.guest.fullName || trimmedName}</span>
              </span>
              <p className="text-xs text-neutral-600">
                {loading
                  ? 'A registar código e ligação automática...'
                  : passData
                    ? `Código: ${passData.guest.inviteCode} · Abre o convite no automático`
                    : 'QR com abertura automática pronto para partilha.'}
              </p>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#8E6F36] hover:underline break-all"
              >
                <span>{shareUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </div>
          </div>

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
            <button
              type="button"
              onClick={handleWhatsAppShare}
              disabled={loading}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222] disabled:opacity-50"
            >
              <Share2 className="w-3.5 h-3.5 text-[#C6A769]" />
              <span>Partilhar</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-[#111111] hover:bg-neutral-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar Link'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!displayedQr}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-[#111111] hover:bg-neutral-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>QR PNG</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
