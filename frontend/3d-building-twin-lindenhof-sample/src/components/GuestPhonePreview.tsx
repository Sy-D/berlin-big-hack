import React from 'react';
import { Check, MessageCircle } from 'lucide-react';
import type { UnitCaseState } from '../twin/types';

interface GuestPhonePreviewProps {
  unitCase: UnitCaseState;
  clockLabel: string;
}

/**
 * Arbio guest-facing mobile preview (.ark design system: #DDF299 lime, #121212 ink).
 * Strictly omits all internal ops jargon (case, job, P1, SLA, escalated).
 */
export const GuestPhonePreview: React.FC<GuestPhonePreviewProps> = ({
  unitCase,
  clockLabel,
}) => {
  const { guestView } = unitCase;

  return (
    <div
      data-testid="guest-phone-preview"
      className="ark flex h-full w-full flex-col overflow-hidden rounded-[22px] border-[3px] border-[#262626] bg-white text-[#121212] shadow-2xl"
    >
      {/* Top Arbio Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#eceae4] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 rounded-md bg-[#DDF299] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#121212]">
            Your stay
          </span>
          <span className="truncate text-xs font-semibold text-[#121212]">
            {unitCase.guestFirstName}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[10px] text-[#707070] tabular-nums">
          {clockLabel}
        </span>
      </div>

      {/* Live Status & 5-step Tracker */}
      <div className="space-y-2.5 overflow-y-auto p-3.5 flex-1">
        <div className="rounded-xl border border-[#e2e2e2] bg-[#fafaf8] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#6e6e6e]">
              Update
            </span>
            <span className="rounded bg-[#DDF299] px-1.5 py-0.5 font-mono text-[10px] font-semibold">
              {guestView.fixedBy}
            </span>
          </div>
          <div className="mt-1 text-sm font-bold leading-tight">
            {guestView.headline}
          </div>
          <div className="mt-0.5 text-[11px] text-[#666666]">
            {guestView.nextUpdate}
          </div>

          {/* Steps */}
          <div className="mt-2.5 flex items-center justify-between gap-1">
            {guestView.steps.map((st) => (
              <div key={st.label} className="flex flex-1 flex-col items-center text-center">
                <div
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                    st.state === 'done'
                      ? 'bg-[#121212] text-[#DDF299]'
                      : st.state === 'now'
                        ? 'border-2 border-[#121212] bg-[#DDF299] text-[#121212]'
                        : 'bg-[#eceae4] text-[#8c8c8c]'
                  }`}
                >
                  {st.state === 'done' ? (
                    <Check className="h-3 w-3" />
                  ) : st.state === 'now' ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#121212]" />
                  ) : (
                    <span className="h-1 w-1 rounded-full bg-[#8c8c8c]" />
                  )}
                </div>
                <span className="mt-1 text-[9px] font-semibold leading-tight">
                  {st.label}
                </span>
                <span className="font-mono text-[8px] text-[#7a7a7a]">
                  {st.time}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* One-tap Choice Offer (when part delayed at 16:45+) */}
        {guestView.offer && (
          <div className="rounded-xl border border-[#121212] bg-[#f7fae9] p-3">
            <div className="text-xs font-bold">{guestView.offer.title}</div>
            <p className="mt-0.5 text-[11px] text-[#454545]">
              {guestView.offer.body}
            </p>
            <div className="mt-2 flex gap-1.5">
              <span className="flex-1 whitespace-nowrap rounded-lg bg-[#DDF299] px-2 py-1.5 text-center text-[11px] font-semibold tracking-normal text-[#121212]">
                {guestView.offer.primary}
              </span>
              <span className="flex-1 whitespace-nowrap rounded-lg border border-[#121212]/20 bg-white px-2 py-1.5 text-center text-[11px] font-semibold tracking-normal">
                {guestView.offer.secondary}
              </span>
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="space-y-2">
          {guestView.messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3 py-2 text-[11px] leading-snug ${
                m.who === 'guest'
                  ? 'ml-4 bg-[#f1f0ec] text-[#121212]'
                  : m.lime
                    ? 'mr-3 bg-[#DDF299] text-[#121212]'
                    : 'mr-3 border border-[#e2e2e2] bg-white text-[#121212]'
              }`}
            >
              <div className="mb-0.5 flex items-center justify-between font-mono text-[9px] text-[#6d6d6d]">
                <span>{m.who === 'guest' ? unitCase.guestFirstName : 'Arbio'}</span>
                <span>{m.time}</span>
              </div>
              <p>{m.text}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Talk to us bar */}
      <div className="flex items-center justify-between border-t border-[#eceae4] bg-[#fafaf8] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#666666]">
          <MessageCircle className="h-3.5 w-3.5" />
          Reply anytime
        </span>
        <span className="rounded-lg bg-[#121212] px-2.5 py-1 text-[10px] font-semibold text-[#DDF299]">
          Talk to us
        </span>
      </div>
    </div>
  );
};
