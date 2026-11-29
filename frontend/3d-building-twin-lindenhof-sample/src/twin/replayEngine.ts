import type {
  CaseEventRow,
  EvidenceItem,
  ReplaySnapshot,
  UnitCaseState,
} from './types';
import { applyLiveCase, buildingCases, pickCaseForUnit, type LiveCase } from './liveOverlay.ts';

const FRONT_BUILDING = 'bld-c4dd6b9eba2c';
const BACK_BUILDING = 'bld-650cdd7b0c00';

export interface ReplayTick {
  minutesFrom1000: number;
  timeLabel: string;
  shortLabel: string;
}

export const REPLAY_TICKS: ReplayTick[] = [
  { minutesFrom1000: 0, timeLabel: '10:00', shortLabel: '10:00' },
  { minutesFrom1000: 20, timeLabel: '10:20', shortLabel: '10:20 Anna' },
  { minutesFrom1000: 100, timeLabel: '11:40', shortLabel: '11:40 Tech call' },
  { minutesFrom1000: 138, timeLabel: '12:18', shortLabel: '12:18 Heater ✓' },
  { minutesFrom1000: 210, timeLabel: '13:30', shortLabel: '13:30 Hotel?' },
  { minutesFrom1000: 300, timeLabel: '15:00', shortLabel: '15:00 Battery ✓' },
  { minutesFrom1000: 405, timeLabel: '16:45', shortLabel: '16:45 Part Mon' },
  { minutesFrom1000: 510, timeLabel: '18:30', shortLabel: '18:30 Lock 5%' },
  { minutesFrom1000: 820, timeLabel: '23:40', shortLabel: '23:40 Daniel' },
  { minutesFrom1000: 880, timeLabel: '00:40', shortLabel: '00:40' },
];

export function formatReplayClock(minutesFrom1000: number): {
  clockLabel: string;
  dateLabel: string;
} {
  const totalMinutes = 10 * 60 + Math.round(minutesFrom1000);
  const dayOffset = Math.floor(totalMinutes / (24 * 60));
  const rem = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(rem / 60)).padStart(2, '0');
  const mm = String(rem % 60).padStart(2, '0');
  return {
    clockLabel: `${hh}:${mm}`,
    dateLabel: dayOffset === 0 ? 'Sat 28 Nov' : 'Sun 29 Nov',
  };
}

const LOFT_31_EVIDENCE: EvidenceItem[] = [
  {
    id: 'ev-loft-job-14nov',
    sourceType: 'job_notes',
    sourceLabel: 'Job note · 14 Nov',
    timestamp: '2026-11-14 15:20',
    quote:
      'Ignition electrode dirty, cleaned, boiler works again. The boiler is from 2009, we recommend replacing it. Offer follows by email.',
    trust: 'verified',
    unitId: 'unt-a80ad179fd0b',
    buildingId: 'bld-650cdd7b0c00',
  },
  {
    id: 'ev-loft-email-26nov',
    sourceType: 'email',
    sourceLabel: 'Ops email · 26 Nov',
    timestamp: '2026-11-26 11:04',
    quote: 'Angebot Gastherme Lindenhofer Str. 38, HH 3. OG (Vaillant ecoTEC replacement, pending owner consent).',
    trust: 'verified',
    unitId: 'unt-a80ad179fd0b',
    buildingId: 'bld-650cdd7b0c00',
  },
  {
    id: 'ev-loft-conflict',
    sourceType: 'conflict',
    sourceLabel: 'Conflict · Auto-reply',
    timestamp: '2026-11-28 09:42',
    quote: 'Generic auto-reply suggested "reset the boiler". Repeat F.28 fault in a 2009 boiler means reset is not a fix.',
    trust: 'conflict',
    unitId: 'unt-a80ad179fd0b',
    buildingId: 'bld-650cdd7b0c00',
  },
  {
    id: 'ev-loft-rule-73',
    sourceType: 'playbook',
    sourceLabel: 'Playbook · Rule 7.3 + 10.2',
    timestamp: 'Rule active',
    quote: 'Repeat heating failure with child under 3 at 15 °C: dispatch backup heater immediately; if unfixable same day, hold warm unit in same building.',
    trust: 'documented',
    unitId: 'unt-a80ad179fd0b',
    buildingId: 'bld-650cdd7b0c00',
  },
];

const BALCONY_21_EVIDENCE: EvidenceItem[] = [
  {
    id: 'ev-vh-email-20nov',
    sourceType: 'email',
    sourceLabel: 'Email · 20 Nov',
    timestamp: '2026-11-27 08:40',
    quote: 'WG: Wartungsarbeiten Heizung Vorderhaus — HV Brandl announced central heating & hot water shutoff in front building.',
    trust: 'verified',
    unitId: 'unt-6afae923ccc8',
    buildingId: 'bld-c4dd6b9eba2c',
  },
  {
    id: 'ev-vh-knowledge',
    sourceType: 'knowledge',
    sourceLabel: 'Knowledge · Lindenhof',
    timestamp: '2025-11-04',
    quote: 'Front building (VH, flats 11 and 21): central gas heating and central hot water for the whole building. Run by HV Brandl, NOT by us.',
    trust: 'documented',
    unitId: 'unt-6afae923ccc8',
    buildingId: 'bld-c4dd6b9eba2c',
  },
  {
    id: 'ev-vh-scope',
    sourceType: 'playbook',
    sourceLabel: 'Scope widened · Rule 11.4',
    timestamp: '2026-11-28 10:00',
    quote: '2 heating_hot_water cases in Vorderhaus (Balcony 21 + Studio 11) merged into 1 building case; chase HV Brandl every 15 min.',
    trust: 'verified',
    buildingId: 'bld-c4dd6b9eba2c',
  },
];

const STUDIO_11_EVIDENCE: EvidenceItem[] = [
  {
    id: 'ev-s11-telemetry',
    sourceType: 'telemetry',
    sourceLabel: 'Lock telemetry · sml-a8eb8ee4c426',
    timestamp: '2026-11-28 09:58',
    quote: "Smart lock 'Lindenhof 11' (vendor_b) reported 9% battery at 10:00; Daniel Okafor arrives tonight at 23:40.",
    trust: 'verified',
    unitId: 'unt-04d1cfc2733a',
    buildingId: 'bld-c4dd6b9eba2c',
  },
  {
    id: 'ev-s11-prevented',
    sourceType: 'job_notes',
    sourceLabel: 'CleanCrew · 15:00',
    timestamp: '2026-11-28 15:00',
    quote: '4× AA batteries replaced in Lindenhof 11 before 18:30 critical threshold and 23:40 guest arrival. Lockout prevented.',
    trust: 'verified',
    unitId: 'unt-04d1cfc2733a',
    buildingId: 'bld-c4dd6b9eba2c',
  },
  ...BALCONY_21_EVIDENCE.slice(0, 2),
];

const MASTER_EVENTS: CaseEventRow[] = [
  {
    seq: 1,
    at: '2026-11-28T10:00:00+01:00',
    timeLabel: '10:00',
    minutesFrom1000: 0,
    actor: 'SpareKey',
    actorKind: 'sparekey',
    type: 'detector.fired',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Detected repeat F.28 boiler failure (10–14 Nov) + Vaillant replacement offer in Hinterhaus 3. OG.',
    whyRef: 'job notes',
    evidenceId: 'ev-loft-job-14nov',
  },
  {
    seq: 2,
    at: '2026-11-28T10:01:00+01:00',
    timeLabel: '10:01',
    minutesFrom1000: 1,
    actor: 'SpareKey',
    actorKind: 'sparekey',
    type: 'scope.widened',
    case_id: 'case-215328ff',
    unit_id: 'unt-6afae923ccc8',
    summary: 'Linked Balcony 21 + Studio 11 to Vorderhaus building case from 20 Nov Hausverwaltung email.',
    whyRef: 'email 20 Nov',
    evidenceId: 'ev-vh-email-20nov',
  },
  {
    seq: 3,
    at: '2026-11-28T10:02:00+01:00',
    timeLabel: '10:02',
    minutesFrom1000: 2,
    actor: 'SpareKey',
    actorKind: 'sparekey',
    type: 'lock.battery',
    case_id: 'case-eb97f674',
    unit_id: 'unt-04d1cfc2733a',
    summary: 'Studio 11 smart lock at 9% with 23:40 arrival; dispatched CleanCrew battery swap before 15:00.',
    whyRef: 'telemetry',
    evidenceId: 'ev-s11-telemetry',
  },
  {
    seq: 4,
    at: '2026-11-28T10:20:00+01:00',
    timeLabel: '10:20',
    minutesFrom1000: 20,
    actor: 'Anna',
    actorKind: 'guest',
    type: 'message.received',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Anna asked for news in German ("Es wird kälter"). SpareKey replied in 4 s and ordered a 2nd heater.',
    whyRef: 'rule 7.1',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 5,
    at: '2026-11-28T11:40:00+01:00',
    timeLabel: '11:40',
    minutesFrom1000: 100,
    actor: 'Lena (GC)',
    actorKind: 'human',
    type: 'human.approved',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Lena approved Kowalczyk today 16:00 (+€180 weekend call-out). Toddler at 15 °C beats waiting.',
    whyRef: 'rule 7.3',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 6,
    at: '2026-11-28T12:10:00+01:00',
    timeLabel: '12:10',
    minutesFrom1000: 130,
    actor: 'Property Mgmt',
    actorKind: 'team',
    type: 'case.waiting',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Owner Frau Weiß out of office until Monday; boiler consent job queued for Property Mgmt.',
    whyRef: 'email 26 Nov',
    evidenceId: 'ev-loft-email-26nov',
  },
  {
    seq: 7,
    at: '2026-11-28T12:18:00+01:00',
    timeLabel: '12:18',
    minutesFrom1000: 138,
    actor: 'CleanCrew',
    actorKind: 'team',
    type: 'job.completed',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'CleanCrew delivered 2nd portable heater from Hinterhaus storage to Loft 31 bedroom.',
    whyRef: 'rule 7.1',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 8,
    at: '2026-11-28T13:30:00+01:00',
    timeLabel: '13:30',
    minutesFrom1000: 210,
    actor: 'SpareKey Guard',
    actorKind: 'human',
    type: 'guard.blocked',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Anna asked for a hotel (son unwell). Money guard held auto-booking for Guest Experience.',
    whyRef: 'guard money',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 9,
    at: '2026-11-28T15:00:00+01:00',
    timeLabel: '15:00',
    minutesFrom1000: 300,
    actor: 'CleanCrew',
    actorKind: 'team',
    type: 'job.completed',
    case_id: 'case-eb97f674',
    unit_id: 'unt-04d1cfc2733a',
    summary: 'Replaced 4× AA batteries in Studio 11 smart lock (9% → 100%) ahead of 23:40 arrival.',
    whyRef: 'PREVENTED',
    evidenceId: 'ev-s11-prevented',
  },
  {
    seq: 10,
    at: '2026-11-28T16:45:00+01:00',
    timeLabel: '16:45',
    minutesFrom1000: 405,
    actor: 'Kowalczyk',
    actorKind: 'human',
    type: 'plan.amended',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'Technician: part arrives Monday. SpareKey updated ETA to Mon 08:00, held Balcony 21 for move, drafted €312 refund.',
    whyRef: 'rule 10.2',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 11,
    at: '2026-11-28T17:10:00+01:00',
    timeLabel: '17:10',
    minutesFrom1000: 430,
    actor: 'SpareKey',
    actorKind: 'sparekey',
    type: 'step.proposed',
    case_id: 'case-7ee8c7cb',
    unit_id: 'unt-a80ad179fd0b',
    summary: 'If Anna chooses move: confirm Balcony 21 (same property first) & schedule Central Ops turnover.',
    whyRef: 'rule 10.3',
    evidenceId: 'ev-loft-rule-73',
  },
  {
    seq: 12,
    at: '2026-11-28T18:30:00+01:00',
    timeLabel: '18:30',
    minutesFrom1000: 510,
    actor: 'Telemetry',
    actorKind: 'sparekey',
    type: 'detector.fired',
    case_id: 'case-eb97f674',
    unit_id: 'unt-04d1cfc2733a',
    summary: '5% critical lock threshold reached on schedule — already resolved at 15:00 (PREVENTED).',
    whyRef: 'PREVENTED',
    evidenceId: 'ev-s11-prevented',
  },
  {
    seq: 13,
    at: '2026-11-28T23:40:00+01:00',
    timeLabel: '23:40',
    minutesFrom1000: 820,
    actor: 'Daniel',
    actorKind: 'guest',
    type: 'case.resolved',
    case_id: 'case-eb97f674',
    unit_id: 'unt-04d1cfc2733a',
    summary: 'Daniel arrived after flight delay; gate, front door & Studio 11 lock opened on first tap.',
    whyRef: 'telemetry',
    evidenceId: 'ev-s11-prevented',
  },
];

/** A case from the live case brain (`GET /api/cases`). */
export type LiveCaseOverride = LiveCase;

export interface ComputeSnapshotOptions {
  approvedProposals?: Record<string, boolean>;
  liveCases?: LiveCaseOverride[];
}

export function computeSceneStateAtTime(
  minutesFrom1000: number,
  options: ComputeSnapshotOptions = {},
): ReplaySnapshot {
  const m = Math.max(0, Math.min(880, minutesFrom1000));
  const { clockLabel, dateLabel } = formatReplayClock(m);
  const approved = options.approvedProposals ?? {};

  const techApproved = m >= 100 || Boolean(approved['case-7ee8c7cb']);
  const secondHeaterDelivered = m >= 138;
  const batterySwapped = m >= 300;
  const partMonday = m >= 405;
  const offerSent = m >= 430;
  const danielArrived = m >= 820;

  // 1. Loft 31 (Back Building / Hinterhaus 3. OG, own Vaillant gas boiler)
  const loft31Visual: UnitCaseState['visualState'] =
    m < 100 && !techApproved
      ? 'red'
      : partMonday
        ? 'red'
        : secondHeaterDelivered
          ? 'amber'
          : 'red';

  const loft31Case: UnitCaseState = {
    caseId: 'case-7ee8c7cb',
    unitId: 'unt-a80ad179fd0b',
    unitName: 'Lindenhof Loft 31',
    buildingId: 'bld-650cdd7b0c00',
    guestFirstName: 'Anna',
    guestFullName: 'Anna Zielińska',
    guestContext: '2 adults, son 2y · DE/EN',
    reservationId: 'rsv-3eeb36b503f1',
    channel: 'Airbnb',
    stayDates: '26 Nov – 1 Dec',
    caseType: 'heating_hot_water',
    priority: partMonday || !techApproved ? 'P1' : 'P2',
    status: partMonday || !techApproved ? 'needs_human' : 'in_progress',
    visualState: loft31Visual,
    scope: 'reservation',
    ownerTeam: 'Guest Communication',
    headline: partMonday
      ? 'Own gas boiler F.28 · part arrives Monday'
      : 'Own gas boiler F.28 · repeat failure (10–14 Nov)',
    nextMove: partMonday
      ? offerSent
        ? 'Waiting on Anna: move to Balcony 21 tonight or €312 refund'
        : 'Send move (Balcony 21) or €312 refund offer · press R'
      : techApproved
        ? 'Kowalczyk arriving 16:00 · Property Mgmt to call Frau Weiß Mon'
        : 'Approve Kowalczyk today 16:00 (+€180 weekend call-out)',
    nextMoveActor: partMonday ? 'Guest Communication' : techApproved ? 'Kowalczyk' : 'Lena (GC)',
    nextMoveByWhen: partMonday ? 'by 18:30' : 'today 16:00',
    etaDisplay: partMonday ? 'Mon 08:00' : 'Today 16:00',
    pendingLabel: partMonday ? 'needs human · move or refund' : techApproved ? 'on the way · 16:00' : 'needs approval',
    prevented: false,
    lockBatteryPct: 78,
    lockStatus: 'online',
    secondHeaterDelivered,
    indoorTempC: 15,
    proposal: !techApproved
      ? {
          title: 'Book Kowalczyk today 16:00 (+€180 weekend call-out)',
          detail: 'Toddler 2y, 15 °C indoor, stay until Tue 1 Dec. Waiting until Monday means 2 cold nights.',
          whyRef: 'why · rule 7.3 + budget',
          approved: false,
          alternativeLabel: 'Monday instead',
        }
      : partMonday
        ? {
            title: 'Offer warm move to Balcony 21 (held) or €312 refund',
            detail: 'Part delayed to Monday 08:00. Balcony 21 held in Vorderhaus; €312 is within Guest Comm limit.',
            whyRef: 'why · rule 10.2 + 10.3',
            approved: Boolean(approved['case-7ee8c7cb-move']),
            alternativeLabel: 'Escalate hotel to GE',
          }
        : undefined,
    jobs: [
      {
        job_id: 'job-sk-694a6e',
        team: 'property_management_de',
        teamLabel: 'Property Mgmt DE',
        category: 'heating_hot_water',
        title: partMonday ? 'Fit Vaillant boiler part · Mon 08:00' : 'Inspect & fix Vaillant F.28 boiler',
        vendor: 'Haustechnik Kowalczyk',
        eta: partMonday ? 'Mon 08:00' : 'Today 16:00',
        est_cost_eur: 330,
        status: partMonday ? 'disrupted' : techApproved ? 'on_the_way' : 'pending',
      },
      {
        job_id: 'job-cc-heater',
        team: 'cleancrew',
        teamLabel: 'CleanCrew',
        category: 'equipment',
        title: 'Deliver 2nd portable heater from HH storage',
        vendor: 'CleanCrew',
        eta: '12:30',
        est_cost_eur: 0,
        status: secondHeaterDelivered ? 'done' : 'on_the_way',
      },
    ],
    evidence: LOFT_31_EVIDENCE,
    guestView: {
      headline: partMonday ? 'Heating fixed by Mon 08:00' : 'Technician comes today at 16:00',
      nextUpdate: partMonday ? 'Next update from us by 18:30.' : 'Next update from us by 16:30.',
      fixedBy: partMonday ? 'Mon, 08:00' : 'Today, 16:00',
      steps: [
        { label: 'Received', time: 'Sat 10:21', state: 'done' },
        { label: '2nd heater', time: secondHeaterDelivered ? '12:18' : 'by 12:30', state: secondHeaterDelivered ? 'done' : 'now' },
        { label: 'Technician', time: m >= 360 ? '16:00' : 'today 16:00', state: m >= 360 ? 'done' : techApproved ? 'now' : 'todo' },
        { label: partMonday ? 'Part ordered' : 'Repair', time: partMonday ? 'arrives Mon' : 'pending', state: partMonday ? 'now' : 'todo' },
        { label: 'Fixed', time: partMonday ? 'Mon 08:00' : '18:00', state: 'todo' },
      ],
      offer: partMonday
        ? {
            title: 'A warm flat tonight?',
            body: 'Same building, ready now. Or we refund the cold nights.',
            primary: 'Move me',
            secondary: 'Refund',
          }
        : undefined,
      messages: [
        { who: 'guest', text: 'Any news? It is getting colder. The heater only warms the living room.', time: '10:20' },
        {
          who: 'sparekey',
          text: 'I am sorry, Anna. A technician comes today at 16:00, and our cleaning partner brings a second heater for the bedroom by 12:30.',
          time: '10:21',
        },
        ...(partMonday
          ? [
              { who: 'guest' as const, text: 'So we will be cold until Monday??', time: '16:46' },
              {
                who: 'sparekey' as const,
                text: 'The part only arrives Monday. I have a warm flat for you in the same building tonight, or a refund for the cold nights. Which do you prefer?',
                lime: true,
                time: '16:47',
              },
            ]
          : []),
      ],
    },
    closeChecklist: {
      fixed: false,
      fixedNote: partMonday ? 'Mon 08:00' : 'Today 16:00',
      guestTold: m >= 20,
      guestToldNote: m >= 20 ? 'replied in 4 s' : 'draft ready',
    },
  };

  // 2. Balcony 21 (Front Building / Vorderhaus 2. OG, central gas heating & hot water)
  const balcony21Case: UnitCaseState = {
    caseId: 'case-215328ff',
    unitId: 'unt-6afae923ccc8',
    unitName: 'Lindenhof Balcony 21',
    buildingId: 'bld-c4dd6b9eba2c',
    guestFirstName: 'Sarah',
    guestFullName: 'Sarah Whitfield',
    guestContext: 'Airbnb · 25–29 Nov',
    reservationId: 'rsv-03585cf0370c',
    channel: 'Airbnb',
    stayDates: '25–29 Nov',
    caseType: 'heating_hot_water',
    priority: 'P2',
    status: 'in_progress',
    visualState: 'amber',
    scope: 'building',
    ownerTeam: 'Guest Communication',
    headline: partMonday
      ? 'Cold shower · waiting Hausverwaltung · held as warm option'
      : 'Cold shower · Vorderhaus central heating maintenance (20 Nov email)',
    nextMove: 'Chase HV Brandl (Hausverwaltung) every 15 min for restoration ETA',
    nextMoveActor: 'Property Mgmt DE',
    nextMoveByWhen: 'next call 17:00',
    etaDisplay: 'Pending HV Brandl',
    pendingLabel: partMonday ? 'waiting · Hausverwaltung (held)' : 'waiting · Hausverwaltung',
    prevented: false,
    lockBatteryPct: 64,
    lockStatus: 'online',
    secondHeaterDelivered: false,
    heldForMove: partMonday,
    jobs: [
      {
        job_id: 'job-sk-090c7c',
        team: 'property_management_de',
        teamLabel: 'Property Mgmt DE',
        category: 'heating_hot_water',
        title: 'Chase HV Brandl on VH central heating shutoff',
        vendor: 'HV Brandl (Hausverwaltung)',
        eta: 'Calling every 15 min',
        est_cost_eur: 0,
        status: 'pending',
      },
    ],
    evidence: BALCONY_21_EVIDENCE,
    guestView: {
      headline: 'Checking building hot water',
      nextUpdate: 'Next update from us by 17:30.',
      fixedBy: 'Update at 17:30',
      steps: [
        { label: 'Received', time: '08:15', state: 'done' },
        { label: 'Matched notice', time: '10:01', state: 'done' },
        { label: 'Building mgmt', time: 'chasing', state: 'now' },
        { label: 'Restored', time: 'pending', state: 'todo' },
      ],
      messages: [
        { who: 'guest', text: 'The shower is cold, no hot water since this morning.', time: '09:10' },
        {
          who: 'sparekey',
          text: 'Thanks Sarah, we are on it. Our team is contacting the building management about the front building heating loop. Next update by 17:30.',
          time: '10:02',
        },
      ],
    },
    closeChecklist: {
      fixed: false,
      fixedNote: 'waiting HV Brandl',
      guestTold: true,
      guestToldNote: 'updated at 10:02',
    },
  };

  // 3. Studio 11 (Front Building / Vorderhaus 1. OG, smart lock 9% -> swapped 15:00 PREVENTED + VH heating case)
  const studio11Visual: UnitCaseState['visualState'] = batterySwapped ? 'green' : 'amber';
  const studio11Case: UnitCaseState = {
    caseId: 'case-eb97f674',
    unitId: 'unt-04d1cfc2733a',
    unitName: 'Lindenhof Studio 11',
    buildingId: 'bld-c4dd6b9eba2c',
    guestFirstName: 'Daniel',
    guestFullName: 'Daniel Okafor',
    guestContext: 'Booking.com · arrives 23:40',
    reservationId: 'rsv-198d6c3f0eda',
    channel: 'Booking.com',
    stayDates: '28 Nov – 1 Dec',
    caseType: 'lock_battery',
    priority: 'P2',
    status: danielArrived ? 'resolved' : batterySwapped ? 'resolved' : 'in_progress',
    visualState: studio11Visual,
    scope: 'building',
    ownerTeam: 'Guest Communication',
    headline: batterySwapped
      ? 'Lock 9% → batteries replaced 15:00 · arrival 23:40 safe'
      : 'Lock battery 9% before 23:40 arrival + VH heating notice',
    nextMove: danielArrived
      ? 'Daniel checked in smoothly at 23:40 · lockout prevented'
      : batterySwapped
        ? 'Send proactive VH heating update before 23:40 arrival'
        : 'CleanCrew to replace 4× AA batteries in Lindenhof 11 by 15:00',
    nextMoveActor: batterySwapped ? 'SpareKey' : 'CleanCrew',
    nextMoveByWhen: batterySwapped ? '19:00' : '15:00',
    etaDisplay: batterySwapped ? 'Done 15:00' : 'Today 15:00',
    pendingLabel: batterySwapped ? 'PREVENTED · batteries 100%' : 'lock 9% · swap by 15:00',
    prevented: batterySwapped,
    preventedReason: batterySwapped
      ? 'Lock battery replaced at 15:00 before 18:30 critical drop and 23:40 arrival'
      : undefined,
    lockBatteryPct: batterySwapped ? 100 : m >= 510 ? 5 : 9,
    lockStatus: batterySwapped ? 'replaced' : m >= 510 ? 'critical' : 'low',
    secondHeaterDelivered: false,
    jobs: [
      {
        job_id: 'job-sk-c9fef7',
        team: 'cleancrew',
        teamLabel: 'CleanCrew',
        category: 'lock_battery',
        title: 'Replace smart lock battery (9%) before 23:40 arrival',
        vendor: 'Sophie Wendt / CleanCrew',
        eta: '15:00',
        est_cost_eur: 0,
        status: batterySwapped ? 'done' : 'on_the_way',
      },
    ],
    evidence: STUDIO_11_EVIDENCE,
    guestView: {
      headline: danielArrived ? 'Welcome to Studio 11' : 'Your check-in tonight is ready',
      nextUpdate: 'We will message you at 19:00 with building updates.',
      fixedBy: 'Ready for 23:40',
      steps: [
        { label: 'Booked', time: 'Confirmed', state: 'done' },
        { label: 'Door check', time: batterySwapped ? '15:00 ✓' : 'scheduled', state: batterySwapped ? 'done' : 'now' },
        { label: 'Arrival', time: '23:40', state: danielArrived ? 'done' : 'todo' },
      ],
      messages: [
        {
          who: 'sparekey',
          text: batterySwapped
            ? 'Hi Daniel, your apartment door lock has fresh batteries and is ready for your 23:40 arrival tonight.'
            : 'Hi Daniel, we are checking your apartment ahead of tonight’s arrival. We will update you by 15:30.',
          time: batterySwapped ? '15:10' : '10:05',
        },
      ],
    },
    closeChecklist: {
      fixed: batterySwapped,
      fixedNote: batterySwapped ? 'batteries swapped 15:00' : 'due 15:00',
      guestTold: batterySwapped,
      guestToldNote: batterySwapped ? 'arrival notice ready' : 'pending swap',
    },
  };

  let units: Record<string, UnitCaseState> = {
    [loft31Case.unitId]: loft31Case,
    [balcony21Case.unitId]: balcony21Case,
    [studio11Case.unitId]: studio11Case,
  };

  // Live mode: the case brain's cases replace the replay story for the flats they touch.
  const live = options.liveCases ?? [];
  const liveBuildings = buildingCases(live);
  if (live.length) {
    units = Object.fromEntries(
      Object.entries(units).map(([unitId, unit]) => {
        const match = pickCaseForUnit(live, unitId);
        return [unitId, match ? applyLiveCase(unit, match) : unit];
      }),
    );
  }

  const timelineEvents: CaseEventRow[] = MASTER_EVENTS.map((ev) => ({
    ...ev,
    isFuture: ev.minutesFrom1000 > m,
  }));

  const openCases = Object.values(units).filter((u) => u.status !== 'resolved').length;
  const sparekeyEventsDone = timelineEvents.filter(
    (e) => !e.isFuture && e.actorKind === 'sparekey',
  ).length;
  const totalPastSteps = Math.max(
    1,
    timelineEvents.filter((e) => !e.isFuture).length,
  );
  const preventedCount =
    (units[studio11Case.unitId].prevented ? 1 : 0) + (secondHeaterDelivered ? 1 : 0);
  const slaAtRisk = Object.values(units).filter((u) => u.visualState === 'red').length;

  return {
    minutesFrom1000: m,
    clockLabel,
    dateLabel,
    units,
    frontBuildingCaseActive: live.length ? Boolean(liveBuildings[FRONT_BUILDING]) : true,
    frontBuildingCaseLabel: live.length
      ? (liveBuildings[FRONT_BUILDING]?.label ?? '')
      : 'BUILDING CASE · central heating maintenance (20 Nov email)',
    backBuildingCaseActive: Boolean(liveBuildings[BACK_BUILDING]),
    timelineEvents,
    kpis: {
      openCases: Math.max(1, openCases),
      sparekeySteps: sparekeyEventsDone + 3,
      totalSteps: totalPastSteps + 3,
      preventedCount,
      slaAtRisk,
      leaksToGuests: 0,
    },
  };
}
