import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Plus,
  QrCode,
  ScanLine,
  ShieldAlert,
  Ticket,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatKwanza } from '../../schemas/invitation.ts';
import { apiFetch } from '../../services/api.ts';

interface TicketCategory {
  id: string;
  name: string;
  tier: string;
  price: number;
  quota: number;
  issued_count: number;
}

interface EventRecord {
  id: string;
  title: string;
  organizer_name: string;
  venue_name: string;
  venue_address: string;
  event_date: string;
  capacity: number;
  total_tickets: number;
  validated_tickets: number;
  categories: TicketCategory[];
}

interface TicketRow {
  id: string;
  ticket_number: string;
  participant_name: string;
  participant_email: string | null;
  category_name: string;
  tier: string;
  status: string;
  used_at: string | null;
  raw_code: string;
}

interface ScanRow {
  id: string;
  ticket_number: string;
  participant_name: string;
  result: string;
  scanned_at: string;
}

export function TicketsModule() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [scans, setScans] = useState<ScanRow[]>([]);
  const [showNewEvent, setShowNewEvent] = useState(false);

  // New event form
  const [evTitle, setEvTitle] = useState('');
  const [evOrg, setEvOrg] = useState('');
  const [evVenue, setEvVenue] = useState('');
  const [evAddr, setEvAddr] = useState('');
  const [evDate, setEvDate] = useState('2026-09-25');
  const [evCap, setEvCap] = useState(150);

  // Issue ticket form
  const [catId, setCatId] = useState('');
  const [partName, setPartName] = useState('');
  const [partEmail, setPartEmail] = useState('');

  // QR Scanner & Validation
  const [scanCode, setScanCode] = useState('');
  const [scanOutcome, setScanOutcome] = useState<{ valid: boolean; message: string; result: string } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [qrPreview, setQrPreview] = useState<{ code: string; number: string; name: string; imgUrl: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const loadEvents = useCallback(async () => {
    try {
      const res = await apiFetch<{ events: EventRecord[] }>('/api/events');
      setEvents(res.events || []);
      if (res.events.length > 0 && !selectedEventId) {
        setSelectedEventId(res.events[0].id);
      }
    } catch {
      // ignore
    }
  }, [selectedEventId]);

  const loadEventDetails = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await apiFetch<{ tickets: TicketRow[]; scans: ScanRow[] }>(`/api/events/${id}/tickets`);
      setTickets(res.tickets || []);
      setScans(res.scans || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (selectedEventId) {
      loadEventDetails(selectedEventId);
      const ev = events.find((e) => e.id === selectedEventId);
      if (ev?.categories?.[0]) setCatId(ev.categories[0].id);
    }
  }, [selectedEventId, events, loadEventDetails]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ eventId: string }>('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          title: evTitle,
          organizerName: evOrg,
          venueName: evVenue,
          venueAddress: evAddr || evVenue,
          eventDate: evDate,
          capacity: Number(evCap),
        }),
      });
      setShowNewEvent(false);
      setEvTitle('');
      setEvOrg('');
      setEvVenue('');
      setEvAddr('');
      setSelectedEventId(res.eventId);
      await loadEvents();
    } catch {
      // ignore
    }
  };

  const issueTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId || !catId) return;
    try {
      await apiFetch(`/api/events/${selectedEventId}/tickets`, {
        method: 'POST',
        body: JSON.stringify({
          categoryId: catId,
          participantName: partName,
          participantEmail: partEmail,
        }),
      });
      setPartName('');
      setPartEmail('');
      await loadEventDetails(selectedEventId);
      await loadEvents();
    } catch {
      // ignore
    }
  };

  const validateCode = async (codeToCheck: string) => {
    if (!codeToCheck.trim()) return;
    try {
      const res = await apiFetch<{ valid: boolean; message: string; result: string }>('/api/tickets/validate', {
        method: 'POST',
        body: JSON.stringify({ code: codeToCheck.trim(), eventId: selectedEventId || undefined }),
      });
      setScanOutcome(res);
      await loadEventDetails(selectedEventId);
      await loadEvents();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ingresso inválido ou já utilizado.';
      setScanOutcome({ valid: false, message: msg, result: 'rejected' });
      if (selectedEventId) loadEventDetails(selectedEventId);
    }
  };

  const startCameraScanner = async () => {
    if (cameraActive) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      setCameraActive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 100);

      // Use native BarcodeDetector when supported by browser
      if ('BarcodeDetector' in window) {
        // @ts-expect-error BarcodeDetector experimental browser API
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const interval = window.setInterval(async () => {
          if (!videoRef.current || !stream.active) {
            window.clearInterval(interval);
            return;
          }
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              const raw = String(codes[0].rawValue);
              const extracted = raw.includes('/t/') ? raw.split('/t/').pop() || raw : raw;
              setScanCode(extracted);
              await validateCode(extracted);
              window.clearInterval(interval);
              stream.getTracks().forEach((t) => t.stop());
              setCameraActive(false);
            }
          } catch {
            // ignore frame errors
          }
        }, 500);
      }
    } catch {
      setScanOutcome({
        valid: false,
        result: 'camera_error',
        message: 'Não foi possível aceder à câmara. Utilize a introdução manual do código QR abaixo.',
      });
    }
  };

  const openQrPreview = async (t: TicketRow) => {
    const passUrl = `${window.location.origin}/t/${t.raw_code}`;
    const imgUrl = await QRCode.toDataURL(passUrl, { width: 260, margin: 1 });
    setQrPreview({ code: t.raw_code, number: t.ticket_number, name: t.participant_name, imgUrl });
  };

  const currentEvent = events.find((e) => e.id === selectedEventId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-semibold text-[#111111]">
            Sistema de Ingressos Digitais & QR Code
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            Emissão numerada Normal/VIP com validação transaccional no servidor anti-reutilização.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewEvent((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#111111] text-white text-xs font-semibold hover:bg-[#222222]"
        >
          <Plus className="w-4 h-4 text-[#C6A769]" />
          <span>Novo Evento com Bilhética</span>
        </button>
      </div>

      {showNewEvent && (
        <form onSubmit={createEvent} className="bg-white border border-neutral-200 rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <input
            type="text"
            required
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            placeholder="Nome do evento"
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <input
            type="text"
            required
            value={evOrg}
            onChange={(e) => setEvOrg(e.target.value)}
            placeholder="Nome do organizador"
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <input
            type="text"
            required
            value={evVenue}
            onChange={(e) => setEvVenue(e.target.value)}
            placeholder="Local / Sala"
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <input
            type="text"
            value={evAddr}
            onChange={(e) => setEvAddr(e.target.value)}
            placeholder="Morada completa"
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <input
            type="date"
            required
            value={evDate}
            onChange={(e) => setEvDate(e.target.value)}
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <input
            type="number"
            min={1}
            value={evCap}
            onChange={(e) => setEvCap(Number(e.target.value))}
            placeholder="Lotação"
            className="px-3.5 py-2.5 text-sm rounded-lg border border-neutral-300"
          />
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewEvent(false)} className="px-4 py-2 text-xs rounded-lg border border-neutral-200">
              Cancelar
            </button>
            <button type="submit" className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white">
              Criar Evento e Categorias
            </button>
          </div>
        </form>
      )}

      {events.length === 0 ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-10 text-center space-y-3">
          <Ticket className="w-8 h-8 text-[#C6A769] mx-auto" />
          <h3 className="text-base font-semibold text-[#111111]">Nenhum evento com ingressos criado</h3>
          <p className="text-sm text-neutral-600 max-w-md mx-auto">
            Crie um evento para emitir bilhetes digitais Normal e VIP com QR Code único e controlo de entradas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Event selector, Issue Ticket & Table */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="px-3.5 py-2 text-sm font-semibold rounded-lg border border-neutral-300 bg-white"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.event_date})
                    </option>
                  ))}
                </select>
                {currentEvent && (
                  <div className="text-xs font-mono-tabular text-neutral-600">
                    Emitidos: {currentEvent.total_tickets} · Validados: {currentEvent.validated_tickets}
                  </div>
                )}
              </div>

              {currentEvent && (
                <form onSubmit={issueTicket} className="pt-4 border-t border-neutral-200 grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <select
                    value={catId}
                    onChange={(e) => setCatId(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg border border-neutral-300 bg-white"
                  >
                    {currentEvent.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.tier}) — {formatKwanza(Number(c.price || 0), 'AOA')}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={partName}
                    onChange={(e) => setPartName(e.target.value)}
                    placeholder="Nome do participante"
                    className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                  <input
                    type="email"
                    value={partEmail}
                    onChange={(e) => setPartEmail(e.target.value)}
                    placeholder="E-mail (opcional)"
                    className="px-3 py-2 text-xs rounded-lg border border-neutral-300"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white hover:bg-[#222222]"
                  >
                    Emitir Ingresso
                  </button>
                </form>
              )}
            </div>

            {/* Tickets List */}
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#111111]">Ingressos Emitidos ({tickets.length})</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500 bg-neutral-50">
                      <th className="py-2.5 px-4 font-medium">Número</th>
                      <th className="py-2.5 px-4 font-medium">Participante</th>
                      <th className="py-2.5 px-4 font-medium">Categoria</th>
                      <th className="py-2.5 px-4 font-medium">Estado</th>
                      <th className="py-2.5 px-4 font-medium text-right">Acções</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tickets.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-neutral-500">
                          Nenhum ingresso emitido para este evento.
                        </td>
                      </tr>
                    ) : (
                      tickets.map((t) => (
                        <tr key={t.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                          <td className="py-2.5 px-4 font-mono-tabular font-medium">{t.ticket_number}</td>
                          <td className="py-2.5 px-4">{t.participant_name}</td>
                          <td className="py-2.5 px-4">{t.tier}</td>
                          <td className="py-2.5 px-4 font-medium">
                            {t.status === 'valid' ? (
                              <span className="text-emerald-700">Válido</span>
                            ) : t.status === 'used' ? (
                              <span className="text-amber-700">Validado</span>
                            ) : (
                              <span className="text-red-700">{t.status}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openQrPreview(t)}
                              className="inline-flex items-center gap-1 text-neutral-700 hover:text-[#111111] underline"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>QR</span>
                            </button>
                            <a
                              href={`/t/${t.raw_code}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-neutral-700 hover:text-[#111111] underline"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Passe</span>
                            </a>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right: Server-Side Transactional QR Validator */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ScanLine className="w-4 h-4 text-[#C6A769]" />
                  <h3 className="text-sm font-semibold text-[#111111]">Painel de Validação (Portaria)</h3>
                </div>
                <button
                  type="button"
                  onClick={startCameraScanner}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-300 hover:bg-neutral-50"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{cameraActive ? 'Parar Câmara' : 'Ler com Câmara'}</span>
                </button>
              </div>

              {cameraActive && (
                <div className="rounded-xl overflow-hidden bg-black aspect-video">
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  validateCode(scanCode);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder="Código QR (ex.: INV-...) ou Nº do ingresso"
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-neutral-300 font-mono-tabular"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#111111] text-white hover:bg-[#222222]"
                >
                  Validar
                </button>
              </form>

              {scanOutcome && (
                <div
                  className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
                    scanOutcome.valid
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {scanOutcome.valid ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  )}
                  <div>
                    <p className="font-semibold">{scanOutcome.valid ? 'Entrada Autorizada' : 'Validação Recusada'}</p>
                    <p className="mt-0.5">{scanOutcome.message}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
              <h4 className="text-xs font-semibold text-neutral-700">Últimos Registos de Entrada</h4>
              {scans.length === 0 ? (
                <p className="text-xs text-neutral-500">Nenhuma leitura registada.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {scans.map((s) => (
                    <div key={s.id} className="flex items-center justify-between text-xs py-2 border-b border-neutral-100 last:border-0">
                      <div>
                        <span className="font-medium">{s.participant_name}</span>
                        <span className="text-neutral-400 mx-1.5">·</span>
                        <span className="font-mono-tabular text-neutral-500">{s.ticket_number}</span>
                      </div>
                      <span className={s.result === 'accepted' ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                        {s.result === 'accepted' ? 'Aceite' : s.result === 'already_used' ? 'Já utilizado' : s.result}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setQrPreview(null)}>
          <div className="bg-white rounded-2xl p-6 max-w-xs w-full text-center space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl font-semibold text-[#111111]">{qrPreview.name}</h3>
            <p className="text-xs font-mono-tabular text-neutral-500">{qrPreview.number}</p>
            <img src={qrPreview.imgUrl} alt="QR do ingresso" className="w-48 h-48 mx-auto border border-neutral-200 rounded-xl p-2" />
            <p className="text-xs font-mono-tabular text-neutral-600">{qrPreview.code}</p>
            <button
              type="button"
              onClick={() => {
                setScanCode(qrPreview.code);
                setQrPreview(null);
              }}
              className="w-full py-2 rounded-lg bg-[#111111] text-white text-xs font-semibold"
            >
              Copiar para Validador
            </button>
            <button
              type="button"
              onClick={() => setQrPreview(null)}
              className="w-full py-2 rounded-lg border border-neutral-200 text-xs"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
