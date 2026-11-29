import type { LensId, UnitCaseState } from './types';

export interface LensOption {
  id: LensId;
  label: string;
  shortLabel: string;
  roleNote: string;
}

export const LENS_OPTIONS: LensOption[] = [
  {
    id: 'guest_comm',
    label: 'Guest Communication',
    shortLabel: 'Guest Comm',
    roleNote: 'Owns the guest relationship · sees full thread, limits, and draft actions',
  },
  {
    id: 'property_mgmt',
    label: 'Property Management',
    shortLabel: 'Property Mgmt',
    roleNote: 'Local DE team · sees jobs, budget, building scope, and owner consent',
  },
  {
    id: 'technician',
    label: 'Technician (Kowalczyk)',
    shortLabel: 'Technician',
    roleNote: 'External · sees unit history, access window, and repair cap only',
  },
  {
    id: 'owner',
    label: 'Owner (Frau Weiß)',
    shortLabel: 'Owner',
    roleNote: 'Only via Property Mgmt · sees boiler decision and cost; guest identity redacted',
  },
  {
    id: 'guest',
    label: 'Guest (Arbio world)',
    shortLabel: 'Guest',
    roleNote: 'Arbio language only · no internal notes, no P1/SLA jargon, clear next update time',
  },
  {
    id: 'judge',
    label: 'Judge / Lead',
    shortLabel: 'Judge / Lead',
    roleNote: 'Full audit trail, why-chains, prevented counters, and zero-leak receipt',
  },
];

export interface ProjectedCaseView {
  lens: LensId;
  headline: string;
  nextMove: string;
  guestDisplay: string | null;
  accessDisplay: string | null;
  moneyDisplay: string | null;
  internalNotesVisible: boolean;
  showWhyChips: boolean;
  showOwnerGate: boolean;
  redactedFields: string[];
}

export function projectCaseForLens(
  unitCase: UnitCaseState,
  lens: LensId,
): ProjectedCaseView {
  const isLoft = unitCase.unitId === 'unt-a80ad179fd0b';
  const isStudio = unitCase.unitId === 'unt-04d1cfc2733a';

  switch (lens) {
    case 'guest':
      return {
        lens,
        headline: unitCase.guestView.headline,
        nextMove: unitCase.guestView.nextUpdate,
        guestDisplay: 'You',
        accessDisplay: 'In your check-in guide',
        moneyDisplay: unitCase.guestView.offer ? 'Refund option available' : null,
        internalNotesVisible: false,
        showWhyChips: false,
        showOwnerGate: false,
        redactedFields: ['Internal notes', 'Vendor budget', 'Priority / SLA codes'],
      };

    case 'technician':
      return {
        lens,
        headline: isLoft
          ? 'Gas boiler F.28 · Lindenhof Hinterhaus 3. OG (Loft 31)'
          : isStudio
            ? 'Smart lock battery swap · Studio 11 (Vorderhaus 1. OG)'
            : 'Central heating / hot water check · Balcony 21 (VH 2. OG)',
        nextMove: unitCase.jobs[0]
          ? `${unitCase.jobs[0].title} · ETA ${unitCase.etaDisplay}`
          : unitCase.nextMove,
        guestDisplay: isLoft ? 'Guests home (toddler 2y)' : 'Occupied',
        accessDisplay: 'Scoped vendor PIN · active 15:30–18:00',
        moneyDisplay: isLoft ? 'Cap €400 without approval' : 'Standard call-out',
        internalNotesVisible: false,
        showWhyChips: false,
        showOwnerGate: false,
        redactedFields: ['Guest surname', 'Compensation / refund', 'Full guest chat'],
      };

    case 'owner':
      return {
        lens,
        headline: isLoft
          ? 'One decision: replace 2009 Vaillant boiler in Loft 31?'
          : 'Building central heating maintenance · Vorderhaus',
        nextMove: isLoft
          ? 'Review Kowalczyk Vaillant ecoTEC offer · reply to Property Mgmt'
          : 'Handled by HV Brandl (Hausverwaltung)',
        guestDisplay: null,
        accessDisplay: null,
        moneyDisplay: isLoft ? 'Repair ~€350 vs replacement offer' : 'Covered under building maintenance',
        internalNotesVisible: false,
        showWhyChips: false,
        showOwnerGate: true,
        redactedFields: ['Guest identity', 'Door access codes', 'Internal ops thread'],
      };

    case 'property_mgmt':
      return {
        lens,
        headline: unitCase.headline,
        nextMove: unitCase.nextMove,
        guestDisplay: `${unitCase.guestFirstName} (${unitCase.stayDates})`,
        accessDisplay: null,
        moneyDisplay: isLoft
          ? '€180 weekend call-out · budget €350'
          : '€330 committed of €350 budget',
        internalNotesVisible: true,
        showWhyChips: true,
        showOwnerGate: true,
        redactedFields: ['Raw door keypad PINs'],
      };

    case 'guest_comm':
      return {
        lens,
        headline: `${unitCase.priority} · ${unitCase.headline}`,
        nextMove: unitCase.nextMove,
        guestDisplay: `${unitCase.guestFullName} · ${unitCase.guestContext}`,
        accessDisplay: 'Redacted (logged request only)',
        moneyDisplay: isLoft ? 'Refund €312 within GC limit' : 'Within case budget',
        internalNotesVisible: true,
        showWhyChips: true,
        showOwnerGate: true,
        redactedFields: ['Raw door keypad PINs'],
      };

    case 'judge':
    default:
      return {
        lens,
        headline: `${unitCase.priority} · ${unitCase.headline}`,
        nextMove: unitCase.nextMove,
        guestDisplay: `${unitCase.guestFullName} · ${unitCase.guestContext}`,
        accessDisplay: null,
        moneyDisplay: isLoft ? '€330 committed · 0 leaks' : '0 leaks verified',
        internalNotesVisible: true,
        showWhyChips: true,
        showOwnerGate: true,
        redactedFields: ['Guest phone/email', 'Raw door access codes'],
      };
  }
}
