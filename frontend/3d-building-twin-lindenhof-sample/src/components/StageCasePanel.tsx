import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { LINDENHOF_SPEC } from '../twin/lindenhofData';
import { LENS_OPTIONS, projectCaseForLens } from '../twin/lenses';
import type {
  BuildingId,
  EvidenceItem,
  LensId,
  NavLevel,
  ReplaySnapshot,
  UnitCaseState,
} from '../twin/types';

interface StageCasePanelProps {
  snapshot: ReplaySnapshot;
  navLevel: NavLevel;
  selectedUnitId: string | null;
  selectedEquipmentId: string | null;
  activeEvidenceId: string | null;
  activeLens: LensId;
  darkStage: boolean;
  onChangeLens: (lens: LensId) => void;
  onSelectUnit: (unitId: string, buildingId: BuildingId) => void;
  onSelectEquipment: (equipmentId: string, unitId?: string, buildingId?: BuildingId) => void;
  onSelectEvidence: (evidenceId: string | null) => void;
  onApproveProposal: (key: string) => void;
}

export const StageCasePanel: React.FC<StageCasePanelProps> = ({
  snapshot,
  navLevel,
  selectedUnitId,
  selectedEquipmentId,
  activeEvidenceId,
  activeLens,
  darkStage,
  onChangeLens,
  onSelectUnit,
  onSelectEquipment,
  onSelectEvidence,
  onApproveProposal,
}) => {
  const effectiveUnitId = selectedUnitId ?? 'unt-a80ad179fd0b';
  const activeCase: UnitCaseState =
    snapshot.units[effectiveUnitId] ?? snapshot.units['unt-a80ad179fd0b'];
  const unitSpec = LINDENHOF_SPEC.units.find((u) => u.id === activeCase.unitId)!;
  const projected = projectCaseForLens(activeCase, activeLens);
  const lensMeta = LENS_OPTIONS.find((l) => l.id === activeLens)!;

  const selectedEq =
    selectedEquipmentId === LINDENHOF_SPEC.gateLock.id
      ? {
          id: LINDENHOF_SPEC.gateLock.id,
          label: 'Gate Lock · Lindenhof',
          subtitle: 'Property perimeter gate (vendor_a)',
          specs: ['Location: Courtyard street gate', 'Status: Online', 'Checked 23:40 arrival'],
        }
      : unitSpec.equipment.find((e) => e.id === selectedEquipmentId) ?? null;

  const selectedEvidence: EvidenceItem | null =
    (activeEvidenceId &&
      activeCase.evidence.find((e) => e.id === activeEvidenceId)) ||
    null;

  const pastEvents = snapshot.timelineEvents.filter(
    (e) => !e.isFuture && e.unit_id === activeCase.unitId,
  );

  const badgeTone = (state: UnitCaseState['visualState']) => {
    if (state === 'red')
      return 'bg-[#E5484D]/15 text-[#ff8d90] border-[#E5484D]/40';
    if (state === 'amber')
      return 'bg-[#E69A0E]/15 text-[#ffd27d] border-[#E69A0E]/40';
    if (state === 'green')
      return 'bg-[#18A058]/15 text-[#6ee7a8] border-[#18A058]/40';
    return 'bg-[#2F6FED]/15 text-[#8cb4ff] border-[#2F6FED]/40';
  };

  const cardBg = darkStage
    ? 'bg-[#17181f] border-[#2a2c36] text-zinc-100'
    : 'bg-white border-black/10 text-zinc-900';

  const subCardBg = darkStage
    ? 'bg-[#1e2029] border-[#2e313d]'
    : 'bg-[#f7f6f2] border-black/8';

  return (
    <aside
      data-testid="stage-case-panel"
      className={`flex h-full w-full flex-col overflow-hidden border-l ${
        darkStage
          ? 'border-[#262832] bg-[#13141a] text-zinc-100'
          : 'border-black/10 bg-[#faf9f6] text-zinc-900'
      }`}
    >
      {/* Flat quick-jump strip (clicking flies camera to flat) */}
      <div
        className={`flex items-center gap-1.5 border-b px-3 py-2 ${
          darkStage ? 'border-[#252730]' : 'border-black/10'
        }`}
      >
        {LINDENHOF_SPEC.units.map((u) => {
          const uc = snapshot.units[u.id];
          const isCurrent = u.id === activeCase.unitId;
          const dotColor =
            uc.visualState === 'red'
              ? 'bg-[#E5484D]'
              : uc.visualState === 'amber'
                ? 'bg-[#E69A0E]'
                : 'bg-[#18A058]';

          return (
            <button
              key={u.id}
              type="button"
              data-panel-unit={u.id}
              onClick={() => onSelectUnit(u.id, u.buildingId)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                isCurrent
                  ? darkStage
                    ? 'border-[#6D3FC0] bg-[#6D3FC0]/20 text-white'
                    : 'border-[#6D3FC0] bg-[#6D3FC0]/10 text-[#4c2496]'
                  : darkStage
                    ? 'border-[#2a2c36] bg-[#191b22] text-zinc-300 hover:border-zinc-500'
                    : 'border-black/10 bg-white text-zinc-700 hover:border-black/25'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${dotColor}`} />
              <span className="truncate">{u.shortName}</span>
            </button>
          );
        })}
      </div>

      {/* Lens Switcher Bar */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-3 py-2 text-xs ${
          darkStage ? 'border-[#252730] bg-[#15171e]' : 'border-black/10 bg-[#f2f0ea]'
        }`}
      >
        <label htmlFor="lens-select" className="shrink-0 font-mono text-[10px] uppercase tracking-wider opacity-70">
          Lens
        </label>
        <div className="relative min-w-0 flex-1">
          <select
            id="lens-select"
            data-testid="lens-switcher"
            value={activeLens}
            onChange={(e) => onChangeLens(e.target.value as LensId)}
            className={`h-8 w-full appearance-none rounded-md border pr-7 pl-2.5 text-xs font-medium leading-8 focus:outline-none focus:ring-1 focus:ring-[#6D3FC0] ${
              darkStage
                ? 'border-[#2e303c] bg-[#1d1f28] text-zinc-100'
                : 'border-black/15 bg-white text-zinc-900'
            }`}
          >
            {LENS_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 opacity-65" />
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#18A058]/40 bg-[#18A058]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#18A058]">
          <ShieldCheck className="h-3 w-3" />0 leaks
        </span>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {/* Equipment / Evidence Deep-Dive Card (Level 4) */}
        {(navLevel === 'equipment' || selectedEq || selectedEvidence) && (
          <div className={`rounded-xl border p-3 ${cardBg}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-[#6D3FC0]" />
                <div>
                  <div className="text-xs font-semibold">
                    {selectedEvidence
                      ? selectedEvidence.sourceLabel
                      : selectedEq?.label ?? 'Equipment & Evidence'}
                  </div>
                  <div className="text-[11px] opacity-70">
                    {selectedEvidence
                      ? selectedEvidence.timestamp
                      : selectedEq?.subtitle}
                  </div>
                </div>
              </div>
              {selectedEvidence && (
                <button
                  type="button"
                  onClick={() => onSelectEvidence(null)}
                  className="rounded px-1.5 py-0.5 text-[11px] opacity-70 hover:opacity-100"
                >
                  Close
                </button>
              )}
            </div>

            {selectedEvidence ? (
              <blockquote className={`mt-2.5 rounded-lg border p-2.5 text-xs leading-relaxed ${subCardBg}`}>
                “{selectedEvidence.quote}”
              </blockquote>
            ) : selectedEq ? (
              <ul className="mt-2 space-y-1 text-xs opacity-90">
                {selectedEq.specs.map((sp) => (
                  <li key={sp} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3 w-3 text-[#6D3FC0]" />
                    <span>{sp}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}

        {/* Active Unit Header & Physical Context */}
        <div className={`rounded-xl border p-3.5 ${cardBg}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider opacity-65">
                  {unitSpec.buildingId === 'bld-650cdd7b0c00'
                    ? 'Hinterhaus (Back) · 3. OG'
                    : `Vorderhaus (Front) · ${unitSpec.floorLabel}`}
                </span>
                <span className="font-mono text-[10px] opacity-60">
                  · {unitSpec.areaSqm} m²
                </span>
              </div>
              <h2 className="mt-0.5 text-base font-bold tracking-tight">
                {unitSpec.name}
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              {activeCase.prevented && (
                <span className="prevented-stamp">PREVENTED</span>
              )}
              {activeLens !== 'guest' && (
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${badgeTone(
                    activeCase.visualState,
                  )}`}
                >
                  {activeCase.visualState === 'red'
                    ? 'Needs human'
                    : activeCase.visualState === 'amber'
                      ? 'Waiting'
                      : 'Done'}
                </span>
              )}
            </div>
          </div>

          <p className="mt-2 text-xs font-medium leading-snug">
            {projected.headline}
          </p>

          {/* Distinct cause badge: own boiler vs VH central heating */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${subCardBg}`}
            >
              {unitSpec.heatingType === 'own_gas_boiler'
                ? 'Own Vaillant boiler (unit-only)'
                : 'VH central gas (building-wide)'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] ${subCardBg}`}
            >
              <Lock className="h-3 w-3" />
              {activeCase.lockBatteryPct}%
            </span>
          </div>

          {/* Lens-projected fields (omitted from DOM when null) */}
          <div className={`mt-3 grid grid-cols-2 gap-2 rounded-lg border p-2.5 text-xs ${subCardBg}`}>
            {projected.guestDisplay !== null && (
              <div>
                <div className="font-mono text-[10px] uppercase opacity-60">Guest</div>
                <div className="font-medium">{projected.guestDisplay}</div>
              </div>
            )}
            {projected.moneyDisplay !== null && (
              <div>
                <div className="font-mono text-[10px] uppercase opacity-60">Budget / Money</div>
                <div className="font-medium">{projected.moneyDisplay}</div>
              </div>
            )}
            {projected.accessDisplay !== null && (
              <div className="col-span-2">
                <div className="font-mono text-[10px] uppercase opacity-60">Access</div>
                <div className="font-medium">{projected.accessDisplay}</div>
              </div>
            )}
          </div>

          {/* Redacted receipt for transparency */}
          {projected.redactedFields.length > 0 && activeLens !== 'guest' && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] opacity-65">
              <EyeOff className="h-3 w-3 shrink-0" />
              <span>
                {lensMeta.shortLabel} omits: {projected.redactedFields.join(', ')}
              </span>
            </div>
          )}
        </div>

        {/* Next Move Hero Strip */}
        <div
          className={`rounded-xl border p-3.5 ${
            darkStage
              ? 'border-[#6D3FC0]/50 bg-[#1c172b]'
              : 'border-[#6D3FC0]/35 bg-[#f4f0fc]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#9d77ea]">
              <Sparkles className="h-3 w-3" />
              Next move
            </span>
            <span className="font-mono text-[11px] opacity-80">
              {activeCase.nextMoveActor} · {activeCase.nextMoveByWhen}
            </span>
          </div>
          <p className="mt-1.5 text-xs font-semibold leading-snug">
            {projected.nextMove}
          </p>

          {/* Approve / Alternative Actions */}
          {activeCase.proposal && activeLens !== 'guest' && (
            <div className="mt-3 space-y-2">
              <p className="text-[11px] opacity-80">{activeCase.proposal.detail}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={activeCase.proposal.approved}
                  onClick={() =>
                    onApproveProposal(
                      activeCase.proposal!.title.includes('Balcony 21')
                        ? 'case-7ee8c7cb-move'
                        : activeCase.caseId,
                    )
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-colors ${
                    activeCase.proposal.approved
                      ? 'bg-[#18A058] cursor-default'
                      : 'bg-[#6D3FC0] hover:bg-[#5c32a8]'
                  }`}
                >
                  {activeCase.proposal.approved ? 'Approved ✓' : 'Approve'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectEvidence(activeCase.evidence[0]?.id ?? null)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    darkStage
                      ? 'border-white/15 bg-white/5 hover:bg-white/10'
                      : 'border-black/15 bg-white hover:bg-black/5'
                  }`}
                >
                  {activeCase.proposal.alternativeLabel}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Equipment Quick Pins for current flat */}
        <div className={`rounded-xl border p-3 ${cardBg}`}>
          <div className="mb-2 font-mono text-[10px] uppercase tracking-wider opacity-65">
            Flat equipment & locks
          </div>
          <div className="flex flex-wrap gap-1.5">
            {unitSpec.equipment.map((eq) => (
              <button
                key={eq.id}
                type="button"
                onClick={() => onSelectEquipment(eq.id, unitSpec.id, unitSpec.buildingId)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  selectedEquipmentId === eq.id
                    ? 'border-[#6D3FC0] bg-[#6D3FC0] text-white'
                    : subCardBg
                }`}
              >
                <Wrench className="h-3 w-3" />
                <span>{eq.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Close-When Two-Part Checklist */}
        {activeLens !== 'guest' && (
          <div className={`rounded-xl border p-3 ${cardBg}`}>
            <div className="mb-2 font-mono text-[10px] uppercase tracking-wider opacity-65">
              Close when
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className={`flex items-center gap-2 rounded-lg border p-2 ${subCardBg}`}>
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    activeCase.closeChecklist.fixed
                      ? 'text-[#18A058]'
                      : 'opacity-35'
                  }`}
                />
                <div>
                  <div className="font-medium">Fixed</div>
                  <div className="font-mono text-[10px] opacity-70">
                    {activeCase.closeChecklist.fixedNote}
                  </div>
                </div>
              </div>
              <div className={`flex items-center gap-2 rounded-lg border p-2 ${subCardBg}`}>
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    activeCase.closeChecklist.guestTold
                      ? 'text-[#18A058]'
                      : 'opacity-35'
                  }`}
                />
                <div>
                  <div className="font-medium">Guest told</div>
                  <div className="font-mono text-[10px] opacity-70">
                    {activeCase.closeChecklist.guestToldNote}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Evidence Receipts & Why-Chips (omitted cleanly in Guest/Owner/Technician lenses) */}
        {projected.showWhyChips && (
          <div className={`rounded-xl border p-3 ${cardBg}`}>
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider opacity-65">
                Evidence & why-chain
              </span>
              <span className="font-mono text-[10px] opacity-60">
                {activeCase.evidence.length} sources
              </span>
            </div>
            <div className="space-y-1.5">
              {activeCase.evidence.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() =>
                    onSelectEvidence(activeEvidenceId === ev.id ? null : ev.id)
                  }
                  className={`flex w-full items-start justify-between gap-2 rounded-lg border p-2 text-left text-xs transition-colors ${
                    activeEvidenceId === ev.id
                      ? 'border-[#6D3FC0] bg-[#6D3FC0]/15'
                      : subCardBg
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {ev.trust === 'conflict' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#E69A0E]" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#6D3FC0]" />
                      )}
                      <span className="font-medium truncate">{ev.sourceLabel}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] opacity-75">
                      {ev.quote}
                    </p>
                  </div>
                  <span className="why-chip shrink-0">why</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live Event Log for Unit */}
        {projected.internalNotesVisible && (
          <div className={`rounded-xl border p-3 ${cardBg}`}>
            <div className="mb-2 font-mono text-[10px] uppercase tracking-wider opacity-65">
              Case timeline up to {snapshot.clockLabel}
            </div>
            <div className="space-y-2">
              {pastEvents.map((ev) => (
                <div
                  key={ev.seq}
                  className={`flex items-start gap-2 rounded-lg border p-2 text-xs ${subCardBg}`}
                >
                  <span className="font-mono text-[10px] opacity-65 tabular-nums pt-0.5">
                    {ev.timeLabel}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-[11px]">
                        {ev.actor}
                      </span>
                      {ev.whyRef && (
                        <button
                          type="button"
                          onClick={() => onSelectEvidence(ev.evidenceId ?? null)}
                          className="why-chip"
                        >
                          why · {ev.whyRef}
                        </button>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug opacity-85">
                      {ev.summary}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
