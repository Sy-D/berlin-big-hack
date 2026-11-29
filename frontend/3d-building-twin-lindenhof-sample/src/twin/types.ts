export type CaseVisualState = 'red' | 'amber' | 'green' | 'blue' | 'violet' | 'neutral';

export type TwinLayer = 'cases' | 'locks' | 'jobs' | 'flats';

export type NavLevel = 'property' | 'building' | 'apartment' | 'equipment';

export type LensId =
  | 'guest_comm'
  | 'property_mgmt'
  | 'technician'
  | 'owner'
  | 'guest'
  | 'judge';

export type AppScreenMode = 'stage' | 'buildings';

export type BuildingId = 'bld-c4dd6b9eba2c' | 'bld-650cdd7b0c00';

export interface RoomRect {
  id: string;
  name: string;
  kind: 'living' | 'bedroom' | 'kitchen' | 'bathroom' | 'balcony' | 'entry';
  /** Local offsets in meters relative to unit center (X, Z) */
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface FurnitureBlock {
  id: string;
  label: string;
  kind: 'sofa' | 'table' | 'bed' | 'crib' | 'counter' | 'shower' | 'toilet' | 'desk';
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotationY?: number;
}

export interface EquipmentHotspot {
  id: string;
  unitId: string;
  kind: 'boiler' | 'radiator' | 'smart_lock' | 'heater_portable' | 'shower' | 'gate_lock' | 'building_door';
  label: string;
  subtitle: string;
  /** Local offset in meters inside the unit (or world offset for property/building locks) */
  localPos: [number, number, number];
  specs: string[];
}

export interface SmartLockSpec {
  id: string;
  name: string;
  level: 'property' | 'building' | 'unit';
  provider: 'vendor_a' | 'vendor_b';
  initialBattery: number | null;
  status: 'online' | 'low_battery' | 'replaced';
}

export interface TwinUnitSpec {
  id: string;
  name: string;
  shortName: string;
  buildingId: BuildingId;
  floor: number; // 0 = EG, 1 = 1. OG, 2 = 2. OG, 3 = 3. OG
  floorLabel: string;
  doorSide: 'left' | 'right' | 'full';
  areaSqm: number;
  heatingType: 'central_gas' | 'own_gas_boiler';
  heatingLabel: string;
  maxOccupancy: number;
  amenities: string[];
  operationalNotes: string;
  lock: SmartLockSpec;
  /** Center position in building-local space */
  localBounds: {
    x: number;
    z: number;
    width: number;
    depth: number;
    height: number;
  };
  rooms: RoomRect[];
  furniture: FurnitureBlock[];
  equipment: EquipmentHotspot[];
}

export interface UnlabelledVolumeSpec {
  id: string;
  buildingId: BuildingId;
  floor: number;
  doorSide: 'left' | 'right' | 'full';
  localBounds: {
    x: number;
    z: number;
    width: number;
    depth: number;
    height: number;
  };
}

export interface TwinBuildingSpec {
  id: BuildingId;
  name: string;
  shortLabel: string;
  code: string;
  role: 'front' | 'back';
  heatingSystem: string;
  heatingOwner: string;
  doorLock: SmartLockSpec;
  worldCenter: [number, number, number];
  footprint: {
    width: number;
    depth: number;
    floorHeight: number;
    floors: number;
  };
}

export interface LindenhofTwinSpec {
  propertyId: string;
  propertyName: string;
  address: string;
  city: string;
  gateLock: SmartLockSpec & { worldPos: [number, number, number] };
  buildings: TwinBuildingSpec[];
  units: TwinUnitSpec[];
  unlabelledVolumes: UnlabelledVolumeSpec[];
}

export interface EvidenceItem {
  id: string;
  sourceType: 'job_notes' | 'email' | 'telemetry' | 'knowledge' | 'conflict' | 'playbook';
  sourceLabel: string;
  timestamp: string;
  quote: string;
  trust: 'verified' | 'documented' | 'conflict';
  unitId?: string;
  buildingId?: BuildingId;
}

export interface CaseJob {
  job_id: string;
  team: string;
  teamLabel: string;
  category: string;
  title: string;
  vendor: string;
  eta: string;
  est_cost_eur: number;
  status: 'pending' | 'on_the_way' | 'done' | 'disrupted' | 'blocked';
}

export interface CaseEventRow {
  seq: number;
  at: string;
  timeLabel: string;
  minutesFrom1000: number;
  actor: string;
  actorKind: 'sparekey' | 'guest' | 'human' | 'team' | 'system';
  type: string;
  case_id: string;
  unit_id: string;
  summary: string;
  whyRef?: string;
  evidenceId?: string;
  isFuture?: boolean;
}

export interface UnitCaseState {
  caseId: string;
  unitId: string;
  unitName: string;
  buildingId: BuildingId;
  guestFirstName: string;
  guestFullName: string;
  guestContext: string;
  reservationId: string;
  channel: string;
  stayDates: string;
  caseType: string;
  priority: 'P1' | 'P2' | 'P3';
  status: 'triaged' | 'in_progress' | 'needs_human' | 'resolved';
  visualState: CaseVisualState;
  scope: 'reservation' | 'building';
  ownerTeam: string;
  headline: string;
  nextMove: string;
  nextMoveActor: string;
  nextMoveByWhen: string;
  etaDisplay: string;
  pendingLabel: string;
  prevented: boolean;
  preventedReason?: string;
  lockBatteryPct: number;
  lockStatus: 'online' | 'low' | 'critical' | 'replaced';
  secondHeaterDelivered: boolean;
  indoorTempC?: number;
  heldForMove?: boolean;
  proposal?: {
    title: string;
    detail: string;
    whyRef: string;
    approved: boolean;
    alternativeLabel: string;
  };
  jobs: CaseJob[];
  evidence: EvidenceItem[];
  guestView: {
    headline: string;
    nextUpdate: string;
    fixedBy: string;
    steps: { label: string; time: string; state: 'done' | 'now' | 'todo' }[];
    offer?: { title: string; body: string; primary: string; secondary: string };
    messages: { who: 'guest' | 'sparekey'; text: string; lime?: boolean; time: string }[];
  };
  closeChecklist: {
    fixed: boolean;
    fixedNote: string;
    guestTold: boolean;
    guestToldNote: string;
  };
}

export interface ReplaySnapshot {
  minutesFrom1000: number;
  clockLabel: string;
  dateLabel: string;
  units: Record<string, UnitCaseState>;
  frontBuildingCaseActive: boolean;
  frontBuildingCaseLabel: string;
  backBuildingCaseActive: boolean;
  timelineEvents: CaseEventRow[];
  kpis: {
    openCases: number;
    sparekeySteps: number;
    totalSteps: number;
    preventedCount: number;
    slaAtRisk: number;
    leaksToGuests: number;
  };
}
