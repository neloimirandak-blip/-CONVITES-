import { Calendar, CheckCircle2, MapPin, ShieldAlert } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api.ts';

interface PublicTicketData {
  ticket_number: string;
  participant_name: string;
  status: string;
  used_at: string | null;
  category_name: string;
  tier: string;
  perks: string;
  event_title: string;
  organizer_name: string;
  venue_name: string;
  venue_address: string;
  event_date: string;
  raw_code: string;
}

export function PublicTicketPage({ code }: { code: string }) {
  const [ticket, setTicket] = useState<PublicTicketData | null>(null);
  const [qrUrl, setQrUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ ticket: PublicTicketData }>(`/api/public/tickets/${encodeURIComponent(code)}`)
      .then(async (res) => {
        setTicket(res.ticket);
        const dataUrl = await QRCode.toDataURL(res.ticket.raw_code, { width: 280, margin: 1 });
        setQrUrl(dataUrl);
      })
      .catch(() => setError('Ingresso digital não encontrado.'));
  }, [code]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2] p-6 text-center">
        <div className="space-y-3">
          <h1 className="font-display text-3xl font-semibold">{error}</h1>
          <a href="/" className="inline-block px-5 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold">
            Voltar à Plataforma
          </a>
        </div>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F2] text-sm text-neutral-600">
        A carregar ingresso digital...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#111111] flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full bg-white rounded-3xl overflow-hidden shadow-2xl border border-[#C6A769]/40">
        <div className="bg-[#181818] text-white p-6 border-b border-[#C6A769]/40">
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C6A769]">
            Ingresso Digital · {ticket.tier}
          </p>
          <h1 className="font-display text-3xl font-semibold mt-1">{ticket.event_title}</h1>
          <p className="text-xs text-neutral-300 mt-1">Organização: {ticket.organizer_name}</p>
        </div>

        <div className="p-6 space-y-5 text-center">
          <div>
            <p className="text-xs text-neutral-500">Titular do Ingresso</p>
            <p className="text-lg font-semibold text-[#111111]">{ticket.participant_name}</p>
            <p className="text-xs font-mono-tabular text-neutral-500 mt-0.5">{ticket.ticket_number}</p>
          </div>

          {qrUrl && (
            <img
              src={qrUrl}
              alt="QR Code de Acesso"
              className="w-52 h-52 mx-auto border border-neutral-200 rounded-2xl p-2"
            />
          )}

          <div
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold ${
              ticket.status === 'valid'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-amber-50 text-amber-800 border border-amber-200'
            }`}
          >
            {ticket.status === 'valid' ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Ingresso Válido para Entrada</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4" />
                <span>Já Utilizado ({ticket.used_at || 'Validado'})</span>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-neutral-200 text-left text-xs text-neutral-600 space-y-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#C6A769]" />
              <span>{ticket.event_date}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#C6A769]" />
              <span>
                {ticket.venue_name} — {ticket.venue_address}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
