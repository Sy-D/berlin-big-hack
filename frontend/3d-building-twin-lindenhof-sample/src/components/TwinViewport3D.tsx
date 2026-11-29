import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { SunAndSkyState } from '../twin/dayNight';
import {
  buildLindenhofScene,
  type TwinAnchor,
  type TwinSceneHandle,
} from '../twin/three/buildLindenhofScene';
import type {
  BuildingId,
  NavLevel,
  ReplaySnapshot,
  TwinLayer,
} from '../twin/types';
import { LINDENHOF_SPEC } from '../twin/lindenhofData';

interface TwinViewport3DProps {
  snapshot: ReplaySnapshot;
  sky: SunAndSkyState;
  navLevel: NavLevel;
  selectedBuildingId: BuildingId | null;
  selectedUnitId: string | null;
  selectedEquipmentId: string | null;
  activeLayer: TwinLayer;
  explodedFactor: number;
  focusedFloor: number | null;
  reducedMotion: boolean;
  darkStage: boolean;
  resetSignal: number;
  onSelectBuilding: (buildingId: BuildingId) => void;
  onSelectUnit: (unitId: string, buildingId: BuildingId) => void;
  onSelectEquipment: (equipmentId: string, unitId?: string, buildingId?: BuildingId) => void;
  onWebglUnavailable: () => void;
}

const _projVec = new THREE.Vector3();

export const TwinViewport3D: React.FC<TwinViewport3DProps> = ({
  snapshot,
  sky,
  navLevel,
  selectedBuildingId,
  selectedUnitId,
  selectedEquipmentId,
  activeLayer,
  explodedFactor,
  focusedFloor,
  reducedMotion,
  darkStage,
  resetSignal,
  onSelectBuilding,
  onSelectUnit,
  onSelectEquipment,
  onWebglUnavailable,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hotspotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [anchors, setAnchors] = useState<TwinAnchor[]>([]);
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);

  // Latest props kept in refs so the mounted WebGL loop never restarts
  const latestRef = useRef({
    snapshot,
    sky,
    navLevel,
    selectedBuildingId,
    selectedUnitId,
    selectedEquipmentId,
    activeLayer,
    explodedFactor,
    focusedFloor,
    reducedMotion,
    darkStage,
    onSelectBuilding,
    onSelectUnit,
    onSelectEquipment,
    onWebglUnavailable,
  });
  latestRef.current = {
    snapshot,
    sky,
    navLevel,
    selectedBuildingId,
    selectedUnitId,
    selectedEquipmentId,
    activeLayer,
    explodedFactor,
    focusedFloor,
    reducedMotion,
    darkStage,
    onSelectBuilding,
    onSelectUnit,
    onSelectEquipment,
    onWebglUnavailable,
  };

  const sceneHandleRef = useRef<TwinSceneHandle | null>(null);
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(24.5, 22.0, 33.0),
    target: new THREE.Vector3(-0.7, 4.8, -0.8),
    active: false,
  });
  const requestRenderFnRef = useRef<() => void>(() => {});

  // Trigger camera transition whenever nav level, selection, explode, or resetSignal changes
  useEffect(() => {
    const handle = sceneHandleRef.current;
    if (!handle) return;
    const pose = handle.getCameraPoseForNav({
      level: navLevel,
      buildingId: selectedBuildingId,
      unitId: selectedUnitId,
      equipmentId: selectedEquipmentId,
      explodedFactor,
    });
    cameraGoalRef.current.pos.copy(pose.position);
    cameraGoalRef.current.target.copy(pose.target);
    cameraGoalRef.current.active = true;
    requestRenderFnRef.current();
  }, [navLevel, selectedBuildingId, selectedUnitId, selectedEquipmentId, explodedFactor, resetSignal]);

  // Wake renderer on snapshot / sky / slider updates
  useEffect(() => {
    requestRenderFnRef.current();
  }, [snapshot, sky, explodedFactor, focusedFloor, activeLayer, reducedMotion]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      latestRef.current.onWebglUnavailable();
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const glRendererName = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    const isSoftwareGl = /swiftshader|llvmpipe|softpipe|mesa/i.test(glRendererName);

    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(container.clientWidth || 900, container.clientHeight || 620);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    if (!isSoftwareGl) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const handle = buildLindenhofScene(
      renderer.capabilities.getMaxAnisotropy(),
      !isSoftwareGl,
    );
    sceneHandleRef.current = handle;
    setAnchors([...handle.anchors]);

    // Ambient PMREM environment reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    handle.scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const width = container.clientWidth || 900;
    const height = container.clientHeight || 620;
    const camera = new THREE.PerspectiveCamera(43, width / height, 0.3, 180);
    camera.position.set(24.5, 22.0, 33.0);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(-0.7, 4.8, -0.8);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4.2;
    controls.maxDistance = 54;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();

    // Optional GPU post-processing (skipped on software GL)
    let composer: EffectComposer | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(handle.scene, camera));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.24,
        0.35,
        0.86,
      );
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    }

    // Raycasting for 3D direct clicks
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      cameraGoalRef.current.active = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(handle.interactables, false);
      const hitUnit = hits[0]?.object?.userData?.unitId as string | undefined;
      setHoveredUnitId(hitUnit ?? null);
      canvas.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDownPos) return;
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      pointerDownPos = null;
      if (Math.hypot(dx, dy) > 6) return;

      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(handle.interactables, false);
      if (!hits.length) return;
      const data = hits[0].object.userData as {
        kind?: string;
        id?: string;
        buildingId?: BuildingId;
        unitId?: string;
        equipmentId?: string;
      };
      if (data.kind === 'equipment' && data.equipmentId) {
        latestRef.current.onSelectEquipment(
          data.equipmentId,
          data.unitId,
          data.buildingId,
        );
      } else if (data.kind === 'unit' && data.unitId && data.buildingId) {
        latestRef.current.onSelectUnit(data.unitId, data.buildingId);
      } else if (data.kind === 'gate' && data.id) {
        latestRef.current.onSelectEquipment(data.id);
      } else if (data.kind === 'building_door' && data.buildingId) {
        latestRef.current.onSelectBuilding(data.buildingId);
      } else if (data.kind === 'building' && data.buildingId) {
        latestRef.current.onSelectBuilding(data.buildingId);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    let needsRender = true;
    const startMs = performance.now();
    let disposed = false;

    const afterDraw = () => {
      if (!isSoftwareGl) return;
      const gl2 = gl as WebGL2RenderingContext;
      if (typeof gl2.fenceSync === 'function') {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl2.flush();
          gl2.deleteSync(sync);
        }
      }
    };

    const projectHotspots = (w: number, h: number) => {
      for (const anchor of handle.anchors) {
        const el = hotspotRefs.current[anchor.id];
        if (!el) continue;
        anchor.object.getWorldPosition(_projVec);
        _projVec.project(camera);
        if (_projVec.z > 1 || _projVec.z < -1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const rawX = (_projVec.x * 0.5 + 0.5) * w;
        const rawY = (-_projVec.y * 0.5 + 0.5) * h;
        const sx = Math.max(82, Math.min(w - 82, rawX));
        const sy = Math.max(46, Math.min(h - 108, rawY));
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
      }
    };

    const renderFrame = () => {
      if (disposed) return;
      rafId = 0;

      const cur = latestRef.current;
      const elapsed = (performance.now() - startMs) * 0.001;

      handle.updateLighting(cur.sky);
      handle.updateFromSnapshot(
        cur.snapshot,
        {
          level: cur.navLevel,
          buildingId: cur.selectedBuildingId,
          unitId: cur.selectedUnitId,
          equipmentId: cur.selectedEquipmentId,
          explodedFactor: cur.explodedFactor,
          focusedFloor: cur.focusedFloor,
        },
        elapsed,
        cur.reducedMotion,
      );

      // Smoothly interpolate camera toward navigation pose (immediate settle on reducedMotion)
      let animatingCamera = false;
      if (cameraGoalRef.current.active) {
        const alpha = cur.reducedMotion ? 1.0 : isSoftwareGl ? 0.65 : 0.16;
        camera.position.lerp(cameraGoalRef.current.pos, alpha);
        controls.target.lerp(cameraGoalRef.current.target, alpha);
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.12 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.12
        ) {
          camera.position.copy(cameraGoalRef.current.pos);
          controls.target.copy(cameraGoalRef.current.target);
          cameraGoalRef.current.active = false;
        } else {
          animatingCamera = true;
        }
      }

      controls.update();

      if (composer) {
        composer.render();
      } else {
        renderer.render(handle.scene, camera);
      }
      afterDraw();

      const w = container.clientWidth || width;
      const h = container.clientHeight || height;
      projectHotspots(w, h);

      // Keep subtle pulse alive only on hardware GPU or when camera is still interpolating
      const hasRedPulse =
        !isSoftwareGl &&
        !cur.reducedMotion &&
        Object.values(cur.snapshot.units).some((u) => u.visualState === 'red');

      if (animatingCamera || hasRedPulse || needsRender) {
        needsRender = false;
        if (animatingCamera || hasRedPulse) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      }
    };

    const requestRender = () => {
      if (disposed) return;
      needsRender = true;
      if (!rafId) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };
    requestRenderFnRef.current = requestRender;

    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.max(200, Math.round(entry.contentRect.width));
        const ch = Math.max(200, Math.round(entry.contentRect.height));
        camera.aspect = cw / ch;
        camera.updateProjectionMatrix();
        renderer.setSize(cw, ch);
        composer?.setSize(cw, ch);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = 0;
    };
    const onContextRestored = () => {
      requestRender();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // Kick first frame
    requestRender();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      composer?.dispose();
      envTarget.dispose();
      handle.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  // Determine which projected DOM hotspots to display cleanly without clutter
  const isAnchorVisible = (anchor: TwinAnchor): boolean => {
    if (navLevel === 'property') {
      if (anchor.kind === 'unit' || anchor.kind === 'building') return true;
      if (activeLayer === 'locks') {
        return anchor.kind === 'gate' || anchor.kind === 'building_door';
      }
      return false;
    }
    if (navLevel === 'building') {
      if (anchor.kind === 'unit') {
        return !selectedBuildingId || anchor.buildingId === selectedBuildingId;
      }
      if (activeLayer === 'locks' && anchor.kind === 'building_door') {
        return anchor.buildingId === selectedBuildingId;
      }
      return false;
    }
    if (navLevel === 'apartment' || navLevel === 'equipment') {
      if (anchor.kind === 'equipment') {
        return anchor.unitId === selectedUnitId;
      }
      return false;
    }
    return false;
  };

  const getBadgeTone = (anchor: TwinAnchor, isSelected: boolean): string => {
    if (anchor.kind === 'unit' && anchor.unitId) {
      const uCase = snapshot.units[anchor.unitId];
      if (!uCase) return 'border-zinc-500/40 bg-zinc-900/90 text-zinc-100';
      if (uCase.visualState === 'red') {
        return isSelected
          ? 'border-[#E5484D] bg-[#fdecec] text-[#4a1013]'
          : 'border-[#E5484D] bg-[#2a1214]/95 text-white';
      }
      if (uCase.visualState === 'amber') {
        return isSelected
          ? 'border-[#E69A0E] bg-[#fdf3dd] text-[#3b2600]'
          : 'border-[#E69A0E] bg-[#281f0e]/95 text-[#ffe6b0]';
      }
      if (uCase.visualState === 'green') {
        return isSelected
          ? 'border-[#18A058] bg-[#e5f6ec] text-[#09361e]'
          : 'border-[#18A058] bg-[#0e2619]/95 text-[#b6f5d0]';
      }
    }
    if (anchor.kind === 'building') {
      if (anchor.buildingId === 'bld-c4dd6b9eba2c' && snapshot.frontBuildingCaseActive) {
        return 'border-[#E69A0E]/80 bg-[#1e1912]/95 text-[#ffd98e]';
      }
      return darkStage
        ? 'border-white/20 bg-[#181920]/90 text-zinc-200'
        : 'border-black/15 bg-white/95 text-zinc-800';
    }
    if (anchor.kind === 'equipment') {
      return isSelected
        ? 'border-[#6D3FC0] bg-[#6D3FC0] text-white'
        : 'border-white/25 bg-[#16171d]/95 text-zinc-100 hover:border-[#6D3FC0]';
    }
    return darkStage
      ? 'border-white/20 bg-[#16171d]/92 text-zinc-200'
      : 'border-black/15 bg-white/95 text-zinc-800';
  };

  return (
    <div className="relative h-full w-full overflow-hidden select-none">
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        data-testid="twin-webgl-container"
        className="h-full w-full"
      />

      {/* Vorderhaus Building Case Callout Banner (top-left of canvas) */}
      {snapshot.frontBuildingCaseActive && navLevel === 'property' && (
        <button
          type="button"
          onClick={() => onSelectBuilding('bld-c4dd6b9eba2c')}
          className={`absolute top-4 left-4 z-10 flex items-center gap-2 rounded-lg border border-dashed border-[#E69A0E]/80 px-3 py-1.5 text-xs font-medium transition-colors ${
            darkStage
              ? 'bg-[#1c1710]/90 text-[#ffd584] hover:bg-[#2a2115]'
              : 'bg-[#fff9ec]/95 text-[#8a5700] hover:bg-[#ffefd1]'
          }`}
        >
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#E69A0E]">
            Building case
          </span>
          <span>Vorderhaus · central heating (20 Nov email)</span>
        </button>
      )}

      {/* Projected Keyboard-Accessible DOM Hotspots */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {anchors.map((anchor) => {
          const visible = isAnchorVisible(anchor);
          if (!visible) return null;

          const uCase = anchor.unitId ? snapshot.units[anchor.unitId] : undefined;
          const uSpec = anchor.unitId
            ? LINDENHOF_SPEC.units.find((u) => u.id === anchor.unitId)
            : undefined;

          const isSelected =
            (anchor.kind === 'unit' && anchor.unitId === selectedUnitId) ||
            (anchor.kind === 'building' && anchor.buildingId === selectedBuildingId && navLevel === 'building') ||
            (anchor.kind === 'equipment' && anchor.equipmentId === selectedEquipmentId);

          const isHovered = Boolean(anchor.unitId && anchor.unitId === hoveredUnitId);

          return (
            <button
              key={anchor.id}
              ref={(el) => {
                hotspotRefs.current[anchor.id] = el;
              }}
              type="button"
              data-hotspot-id={anchor.id}
              data-hotspot-kind={anchor.kind}
              aria-label={anchor.label}
              onClick={() => {
                if (anchor.kind === 'equipment' && anchor.equipmentId) {
                  onSelectEquipment(anchor.equipmentId, anchor.unitId, anchor.buildingId);
                } else if (anchor.kind === 'unit' && anchor.unitId && anchor.buildingId) {
                  onSelectUnit(anchor.unitId, anchor.buildingId);
                } else if (anchor.kind === 'building' && anchor.buildingId) {
                  onSelectBuilding(anchor.buildingId);
                } else if ((anchor.kind === 'gate' || anchor.kind === 'building_door') && anchor.equipmentId) {
                  onSelectEquipment(anchor.equipmentId, undefined, anchor.buildingId);
                }
              }}
              className={`absolute top-0 left-0 flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left shadow-lg transition-shadow focus:outline-none focus:ring-2 focus:ring-[#6D3FC0] ${getBadgeTone(anchor, Boolean(isSelected))} ${
                isSelected || isHovered ? 'ring-2 ring-white/80' : ''
              }`}
              style={{ willChange: 'transform', opacity: 0 }}
            >
              {anchor.kind === 'unit' && uCase && uSpec && (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[11px] leading-tight">
                      {uSpec.shortName}
                    </span>
                    <span className="font-mono text-[10px] opacity-80">
                      {uSpec.floorLabel} · {uSpec.areaSqm}m²
                    </span>
                    {uCase.prevented && (
                      <span className="prevented-stamp text-[9px] leading-none">
                        PREVENTED
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] opacity-90">
                    {activeLayer === 'locks' ? (
                      <span className="font-mono">
                        Lock {uCase.lockBatteryPct}% ({uCase.lockStatus})
                      </span>
                    ) : activeLayer === 'jobs' ? (
                      <span>{uCase.jobs[0]?.vendor ?? uCase.etaDisplay}</span>
                    ) : activeLayer === 'flats' ? (
                      <span>
                        {uSpec.heatingType === 'own_gas_boiler'
                          ? 'Own Vaillant boiler'
                          : 'VH central gas'}
                      </span>
                    ) : (
                      <span>
                        {uCase.guestFirstName} ·{' '}
                        {uSpec.id === 'unt-a80ad179fd0b'
                          ? 'Own boiler F.28'
                          : uCase.prevented
                            ? 'Lock 100%'
                            : 'Cold shower'}
                      </span>
                    )}
                  </div>
                </>
              )}

              {anchor.kind === 'building' && (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[11px]">
                    {anchor.buildingId === 'bld-650cdd7b0c00'
                      ? 'Back Building · Hinterhaus'
                      : 'Front Building · Vorderhaus'}
                  </span>
                  <span className="font-mono text-[10px] opacity-75">
                    {anchor.buildingId === 'bld-650cdd7b0c00' ? 'HH' : 'VH'}
                  </span>
                </div>
              )}

              {anchor.kind === 'equipment' && (
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[11px]">{anchor.label}</span>
                </div>
              )}

              {(anchor.kind === 'gate' || anchor.kind === 'building_door') && (
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px]">{anchor.label}</span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
