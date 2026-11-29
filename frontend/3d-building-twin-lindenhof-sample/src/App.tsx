import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  ChevronRight,
  Map as MapIcon,
  Moon,
  RotateCcw,
  Smartphone,
  Sun,
} from 'lucide-react';
import { GuestPhonePreview } from './components/GuestPhonePreview';
import { ReplayDock } from './components/ReplayDock';
import { StageCasePanel } from './components/StageCasePanel';
import { TwinSchematic2D } from './components/TwinSchematic2D';
import { TwinViewport3D } from './components/TwinViewport3D';
import {
  lastSeq,
  postCaseAction,
  probeAndFetchLiveCases,
  subscribeLiveCaseStream,
} from './twin/apiClient';
import { computeSunAndSky } from './twin/dayNight';
import { LINDENHOF_SPEC } from './twin/lindenhofData';
import {
  computeSceneStateAtTime,
  type LiveCaseOverride,
} from './twin/replayEngine';
import type {
  AppScreenMode,
  BuildingId,
  LensId,
  NavLevel,
  TwinLayer,
} from './twin/types';

export default function App() {
  // Default to the signature 16:45 Golden Hour acceptance beat
  const [minutesFrom1000, setMinutesFrom1000] = useState<number>(405);
  const [playing, setPlaying] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);

  const [screenMode, setScreenMode] = useState<AppScreenMode>('stage');
  const [darkTheme, setDarkTheme] = useState<boolean>(true);
  const [showGuestPhone, setShowGuestPhone] = useState<boolean>(true);
  const [use2DSchematic, setUse2DSchematic] = useState<boolean>(false);
  const [webglFailed, setWebglFailed] = useState<boolean>(false);

  const [navLevel, setNavLevel] = useState<NavLevel>('property');
  const [selectedBuildingId, setSelectedBuildingId] = useState<BuildingId | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>('unt-a80ad179fd0b');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [activeEvidenceId, setActiveEvidenceId] = useState<string | null>(null);

  const [activeLayer, setActiveLayer] = useState<TwinLayer>('cases');
  const [activeLens, setActiveLens] = useState<LensId>('guest_comm');
  const [explodedFactor, setExplodedFactor] = useState<number>(0);
  const [focusedFloor, setFocusedFloor] = useState<number | null>(null);
  const [resetSignal, setResetSignal] = useState<number>(0);

  const [approvedProposals, setApprovedProposals] = useState<Record<string, boolean>>({});
  const [liveConnected, setLiveConnected] = useState<boolean>(false);
  const [liveCases, setLiveCases] = useState<LiveCaseOverride[]>([]);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  // Sync dark class on <html>
  useEffect(() => {
    const isDark = screenMode === 'stage' ? darkTheme : darkTheme;
    document.documentElement.classList.toggle('dark', isDark);
  }, [darkTheme, screenMode]);

  // Respect prefers-reduced-motion
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Live mode: read the case brain's cases and follow its event stream. Falls back to the replay story.
  useEffect(() => {
    let cleanupStream: (() => void) | undefined;
    let active = true;

    probeAndFetchLiveCases().then(({ connected, cases }) => {
      if (!active || !connected) return;
      setLiveConnected(true);
      setLiveCases(cases);
      cleanupStream = subscribeLiveCaseStream(() => {
        probeAndFetchLiveCases().then((refreshed) => {
          if (active && refreshed.connected) setLiveCases(refreshed.cases);
        });
      }, lastSeq(cases));
    });

    return () => {
      active = false;
      cleanupStream?.();
    };
  }, []);

  // Playback loop (60x speed = 1 sim minute per real second)
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setMinutesFrom1000((prev) => {
        if (prev >= 880) {
          setPlaying(false);
          return 880;
        }
        return prev + 1;
      });
    }, 300);
    return () => window.clearInterval(timer);
  }, [playing]);

  const snapshot = useMemo(
    () =>
      computeSceneStateAtTime(minutesFrom1000, {
        approvedProposals,
        liveCases,
      }),
    [minutesFrom1000, approvedProposals, liveCases],
  );

  const sky = useMemo(
    () => computeSunAndSky(minutesFrom1000, darkTheme),
    [minutesFrom1000, darkTheme],
  );

  const handleResetView = useCallback(() => {
    setNavLevel('property');
    setSelectedBuildingId(null);
    setSelectedEquipmentId(null);
    setActiveEvidenceId(null);
    setExplodedFactor(0);
    setFocusedFloor(null);
    setResetSignal((n) => n + 1);
  }, []);

  const handleSelectBuilding = useCallback((buildingId: BuildingId) => {
    setSelectedBuildingId(buildingId);
    setSelectedEquipmentId(null);
    setActiveEvidenceId(null);
    setNavLevel('building');
    setExplodedFactor((prev) => (prev < 0.45 ? 0.72 : prev));
    setFocusedFloor(null);
  }, []);

  const handleSelectUnit = useCallback((unitId: string, buildingId: BuildingId) => {
    setSelectedBuildingId(buildingId);
    setSelectedUnitId(unitId);
    setSelectedEquipmentId(null);
    setActiveEvidenceId(null);
    setNavLevel('apartment');
    setExplodedFactor(0);
    setFocusedFloor(null);
  }, []);

  const handleSelectEquipment = useCallback(
    (equipmentId: string, unitId?: string, buildingId?: BuildingId) => {
      if (unitId) setSelectedUnitId(unitId);
      if (buildingId) setSelectedBuildingId(buildingId);
      setSelectedEquipmentId(equipmentId);
      setNavLevel('equipment');
      // Auto-link primary evidence for instant Level 4 inspection
      if (equipmentId.includes('boiler')) {
        setActiveEvidenceId('ev-loft-job-14nov');
      } else if (equipmentId.includes('shower') || equipmentId.includes('balcony21')) {
        setActiveEvidenceId('ev-vh-email-20nov');
      } else if (equipmentId.includes('lock-studio11')) {
        setActiveEvidenceId('ev-s11-telemetry');
      }
    },
    [],
  );

  const handleStepUp = useCallback(() => {
    if (navLevel === 'equipment') {
      setSelectedEquipmentId(null);
      setActiveEvidenceId(null);
      setNavLevel('apartment');
    } else if (navLevel === 'apartment') {
      setNavLevel('building');
      setExplodedFactor(0.72);
    } else if (navLevel === 'building') {
      handleResetView();
    }
  }, [navLevel, handleResetView]);

  // Global keyboard shortcuts (Esc, Arrows, Space, H, D)
  useEffect(() => {
    const unitOrder = LINDENHOF_SPEC.units;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inFormControl = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';

      if (e.key === 'Escape') {
        e.preventDefault();
        handleStepUp();
        return;
      }
      if (inFormControl) return;

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      } else if (e.key === 'd' || e.key === 'D') {
        setDarkTheme((d) => !d);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const curIdx = unitOrder.findIndex((u) => u.id === selectedUnitId);
        const nextIdx =
          e.key === 'ArrowRight'
            ? (curIdx + 1) % unitOrder.length
            : (curIdx - 1 + unitOrder.length) % unitOrder.length;
        const targetUnit = unitOrder[nextIdx];
        handleSelectUnit(targetUnit.id, targetUnit.buildingId);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (navLevel === 'building') {
          setExplodedFactor((v) => Math.min(1, Number((v + 0.15).toFixed(2))));
        } else {
          handleStepUp();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (navLevel === 'building') {
          setExplodedFactor((v) => Math.max(0, Number((v - 0.15).toFixed(2))));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepUp, handleSelectUnit, navLevel, selectedUnitId]);

  const handleApproveProposal = useCallback(
    async (key: string) => {
      setApprovedProposals((prev) => ({ ...prev, [key]: true }));
      await postCaseAction(key, 'approve', 'Approved from 3D twin', liveConnected);
    },
    [liveConnected],
  );

  const selectedBuilding = selectedBuildingId
    ? LINDENHOF_SPEC.buildings.find((b) => b.id === selectedBuildingId)
    : null;
  const selectedUnit = selectedUnitId
    ? LINDENHOF_SPEC.units.find((u) => u.id === selectedUnitId)
    : null;
  const activeUnitCase =
    snapshot.units[selectedUnitId ?? 'unt-a80ad179fd0b'] ??
    snapshot.units['unt-a80ad179fd0b'];

  const show2D = use2DSchematic || webglFailed;

  const handleSwitchMode = (mode: AppScreenMode) => {
    setScreenMode(mode);
    if (mode === 'buildings') {
      setDarkTheme(false);
    } else {
      setDarkTheme(true);
    }
  };

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden ${
        darkTheme ? 'bg-[#0e0f14] text-zinc-100' : 'bg-[#f5f5f1] text-[#121212]'
      }`}
    >
      {/* Single-line Top Navigation & KPI Header */}
      <header
        className={`z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b px-3.5 text-xs ${
          darkTheme
            ? 'border-[#252730] bg-[#13141a] text-zinc-100'
            : 'border-black/10 bg-white text-[#121212]'
        }`}
      >
        {/* Brand + 4-level Breadcrumb */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex items-center gap-1.5 font-display text-sm font-bold tracking-tight">
            <img src={`${import.meta.env.BASE_URL}sparekey-logo.svg`} alt="" className="h-6 w-6" />
            <span>SpareKey</span>
          </div>
          <span
            data-testid="live-badge"
            title={
              liveConnected
                ? 'Showing live cases from the SpareKey case brain'
                : 'Case brain not reachable: showing the recorded replay'
            }
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide ${
              liveConnected ? 'bg-[#18A058]/20 text-[#3ddc84]' : 'bg-zinc-500/20 text-zinc-400'
            }`}
          >
            {liveConnected ? '● LIVE' : 'REPLAY'}
          </span>

          <span className="opacity-30">/</span>

          <nav aria-label="Building hierarchy breadcrumb" className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              data-testid="crumb-property"
              onClick={handleResetView}
              className={`rounded px-1.5 py-0.5 font-medium ${
                navLevel === 'property'
                  ? 'bg-[#6D3FC0]/20 text-[#9f7aea] font-semibold'
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              Lindenhof
            </button>

            {selectedBuilding && navLevel !== 'property' && (
              <>
                <ChevronRight className="h-3.5 w-3.5 opacity-40 shrink-0" />
                <button
                  type="button"
                  data-testid="crumb-building"
                  onClick={() => handleSelectBuilding(selectedBuilding.id)}
                  className={`rounded px-1.5 py-0.5 font-medium truncate ${
                    navLevel === 'building'
                      ? 'bg-[#6D3FC0]/20 text-[#9f7aea] font-semibold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {selectedBuilding.shortLabel}
                </button>
              </>
            )}

            {selectedUnit && (navLevel === 'apartment' || navLevel === 'equipment') && (
              <>
                <ChevronRight className="h-3.5 w-3.5 opacity-40 shrink-0" />
                <button
                  type="button"
                  data-testid="crumb-apartment"
                  onClick={() => handleSelectUnit(selectedUnit.id, selectedUnit.buildingId)}
                  className={`rounded px-1.5 py-0.5 font-medium truncate ${
                    navLevel === 'apartment'
                      ? 'bg-[#6D3FC0]/20 text-[#9f7aea] font-semibold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {selectedUnit.shortName}
                </button>
              </>
            )}

            {navLevel === 'equipment' && selectedEquipmentId && (
              <>
                <ChevronRight className="h-3.5 w-3.5 opacity-40 shrink-0" />
                <span className="rounded bg-[#6D3FC0] px-1.5 py-0.5 font-medium text-white truncate">
                  Evidence
                </span>
              </>
            )}
          </nav>

          <button
            type="button"
            data-testid="reset-view-btn"
            onClick={handleResetView}
            title="Reset view (Esc)"
            className={`ml-1 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
              darkTheme
                ? 'border-white/15 bg-white/5 hover:bg-white/10'
                : 'border-black/15 bg-black/4 hover:bg-black/8'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Reset view</span>
          </button>
        </div>

        {/* Center: Compact KPI Ribbon & View Layer Pills */}
        <div className="hidden items-center gap-3 lg:flex">
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            <span className="rounded bg-[#E5484D]/15 px-2 py-0.5 text-[#ff8d90]">
              {snapshot.kpis.openCases} open
            </span>
            <span className="rounded bg-[#6D3FC0]/18 px-2 py-0.5 text-[#b794f4]">
              {snapshot.kpis.sparekeySteps}/{snapshot.kpis.totalSteps} SpareKey
            </span>
            <span className="rounded bg-[#18A058]/15 px-2 py-0.5 text-[#5ce096]">
              {snapshot.kpis.preventedCount} prevented
            </span>
            <span className="opacity-70">{snapshot.kpis.slaAtRisk} SLA risk</span>
          </div>

          <div
            className={`flex items-center rounded-lg border p-0.5 ${
              darkTheme ? 'border-[#2b2d38] bg-[#191b22]' : 'border-black/10 bg-[#f1efe9]'
            }`}
          >
            {(
              [
                { id: 'cases', label: 'Cases' },
                { id: 'locks', label: 'Locks' },
                { id: 'jobs', label: 'Jobs' },
                { id: 'flats', label: 'Flats' },
              ] as const
            ).map((layer) => (
              <button
                key={layer.id}
                type="button"
                data-layer={layer.id}
                onClick={() => setActiveLayer(layer.id)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  activeLayer === layer.id
                    ? 'bg-[#6D3FC0] text-white'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                {layer.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Mode, 2D Schematic Fallback Toggle, Phone Toggle, Theme */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="toggle-2d-btn"
            onClick={() => setUse2DSchematic((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
              show2D
                ? 'border-[#6D3FC0] bg-[#6D3FC0] text-white'
                : darkTheme
                  ? 'border-white/15 bg-white/5 hover:bg-white/10'
                  : 'border-black/15 bg-black/4 hover:bg-black/8'
            }`}
          >
            {show2D ? <Box className="h-3.5 w-3.5" /> : <MapIcon className="h-3.5 w-3.5" />}
            <span>{show2D ? '3D Twin' : '2D Schematic'}</span>
          </button>

          {screenMode === 'stage' && (
            <button
              type="button"
              data-testid="toggle-phone-btn"
              onClick={() => setShowGuestPhone((v) => !v)}
              className={`hidden items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium xl:inline-flex ${
                showGuestPhone
                  ? 'border-[#DDF299] bg-[#DDF299]/20 text-[#DDF299]'
                  : darkTheme
                    ? 'border-white/15 bg-white/5'
                    : 'border-black/15 bg-black/4'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Guest view</span>
            </button>
          )}

          <div
            className={`flex items-center rounded-lg border p-0.5 ${
              darkTheme ? 'border-[#2b2d38] bg-[#191b22]' : 'border-black/10 bg-[#f1efe9]'
            }`}
          >
            <button
              type="button"
              data-testid="mode-stage-btn"
              onClick={() => handleSwitchMode('stage')}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                screenMode === 'stage' ? 'bg-[#6D3FC0] text-white' : 'opacity-70'
              }`}
            >
              Stage
            </button>
            <button
              type="button"
              data-testid="mode-buildings-btn"
              onClick={() => handleSwitchMode('buildings')}
              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                screenMode === 'buildings' ? 'bg-[#6D3FC0] text-white' : 'opacity-70'
              }`}
            >
              Buildings
            </button>
          </div>

          <button
            type="button"
            data-testid="toggle-theme-btn"
            aria-label="Toggle dark or light theme"
            onClick={() => setDarkTheme((d) => !d)}
            className={`rounded-md border p-1.5 ${
              darkTheme
                ? 'border-white/15 bg-white/5 hover:bg-white/10'
                : 'border-black/15 bg-black/4 hover:bg-black/8'
            }`}
          >
            {darkTheme ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Twin Canvas + Optional Guest Phone + Case & Evidence Panel */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left / Primary: 3D Twin or 2D Schematic + Bottom Replay Dock */}
        <section className="relative min-w-0 flex-1 overflow-hidden">
          {show2D ? (
            <TwinSchematic2D
              snapshot={snapshot}
              navLevel={navLevel}
              selectedBuildingId={selectedBuildingId}
              selectedUnitId={selectedUnitId}
              selectedEquipmentId={selectedEquipmentId}
              activeLayer={activeLayer}
              darkStage={darkTheme}
              onSelectBuilding={handleSelectBuilding}
              onSelectUnit={handleSelectUnit}
              onSelectEquipment={handleSelectEquipment}
            />
          ) : (
            <TwinViewport3D
              snapshot={snapshot}
              sky={sky}
              navLevel={navLevel}
              selectedBuildingId={selectedBuildingId}
              selectedUnitId={selectedUnitId}
              selectedEquipmentId={selectedEquipmentId}
              activeLayer={activeLayer}
              explodedFactor={explodedFactor}
              focusedFloor={focusedFloor}
              reducedMotion={reducedMotion}
              darkStage={darkTheme}
              resetSignal={resetSignal}
              onSelectBuilding={handleSelectBuilding}
              onSelectUnit={handleSelectUnit}
              onSelectEquipment={handleSelectEquipment}
              onWebglUnavailable={() => setWebglFailed(true)}
            />
          )}

          {/* Bottom Centered Replay & Explode Dock */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
            <ReplayDock
              minutesFrom1000={minutesFrom1000}
              clockLabel={snapshot.clockLabel}
              phaseLabel={sky.phaseLabel}
              playing={playing}
              collapsed={dockCollapsed}
              navLevel={navLevel}
              explodedFactor={explodedFactor}
              focusedFloor={focusedFloor}
              darkStage={darkTheme}
              onChangeMinutes={(m) => {
                setPlaying(false);
                setMinutesFrom1000(m);
              }}
              onTogglePlay={() => setPlaying((p) => !p)}
              onToggleCollapsed={() => setDockCollapsed((c) => !c)}
              onChangeExplodedFactor={setExplodedFactor}
              onChangeFocusedFloor={setFocusedFloor}
            />
          </div>
        </section>

        {/* Optional Arbio Guest Phone Preview on Stage Mode */}
        {screenMode === 'stage' && showGuestPhone && (
          <section
            className={`hidden w-[285px] shrink-0 flex-col justify-center border-l p-3 xl:flex ${
              darkTheme
                ? 'border-[#252730] bg-[#101116]'
                : 'border-black/10 bg-[#eceae4]'
            }`}
          >
            <div className="mb-1.5 flex items-center justify-between px-1 text-[10px] font-mono uppercase tracking-wider opacity-65">
              <span>What {activeUnitCase.guestFirstName} sees</span>
              <span>Arbio mobile</span>
            </div>
            <div className="h-[540px] max-h-full">
              <GuestPhonePreview
                unitCase={activeUnitCase}
                clockLabel={snapshot.clockLabel}
              />
            </div>
          </section>
        )}

        {/* Right Case & Evidence Panel */}
        <section className="w-[340px] shrink-0 sm:w-[375px]">
          <StageCasePanel
            snapshot={snapshot}
            navLevel={navLevel}
            selectedUnitId={selectedUnitId}
            selectedEquipmentId={selectedEquipmentId}
            activeEvidenceId={activeEvidenceId}
            activeLens={activeLens}
            darkStage={darkTheme}
            onChangeLens={setActiveLens}
            onSelectUnit={handleSelectUnit}
            onSelectEquipment={handleSelectEquipment}
            onSelectEvidence={setActiveEvidenceId}
            onApproveProposal={handleApproveProposal}
          />
        </section>
      </main>
    </div>
  );
}
