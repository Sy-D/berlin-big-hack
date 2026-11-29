import React from 'react';
import { LINDENHOF_SPEC } from '../twin/lindenhofData';
import type {
  BuildingId,
  CaseVisualState,
  NavLevel,
  ReplaySnapshot,
  TwinLayer,
} from '../twin/types';

interface TwinSchematic2DProps {
  snapshot: ReplaySnapshot;
  navLevel: NavLevel;
  selectedBuildingId: BuildingId | null;
  selectedUnitId: string | null;
  selectedEquipmentId: string | null;
  activeLayer: TwinLayer;
  darkStage: boolean;
  onSelectBuilding: (buildingId: BuildingId) => void;
  onSelectUnit: (unitId: string, buildingId: BuildingId) => void;
  onSelectEquipment: (equipmentId: string, unitId?: string, buildingId?: BuildingId) => void;
}

const STATE_FILL: Record<CaseVisualState, { fill: string; stroke: string; text: string }> = {
  red: { fill: 'rgba(229, 72, 77, 0.24)', stroke: '#E5484D', text: '#ffd3d5' },
  amber: { fill: 'rgba(230, 154, 14, 0.22)', stroke: '#E69A0E', text: '#ffe6b0' },
  green: { fill: 'rgba(24, 160, 88, 0.22)', stroke: '#18A058', text: '#bbf7d0' },
  blue: { fill: 'rgba(47, 111, 237, 0.22)', stroke: '#2F6FED', text: '#cfe0ff' },
  violet: { fill: 'rgba(109, 63, 192, 0.24)', stroke: '#6D3FC0', text: '#e5d6ff' },
  neutral: { fill: 'rgba(160, 160, 170, 0.12)', stroke: '#6c6f78', text: '#b5b8c0' },
};

export const TwinSchematic2D: React.FC<TwinSchematic2DProps> = ({
  snapshot,
  navLevel,
  selectedBuildingId,
  selectedUnitId,
  selectedEquipmentId,
  activeLayer,
  darkStage,
  onSelectBuilding,
  onSelectUnit,
  onSelectEquipment,
}) => {
  const isApartmentPlan =
    (navLevel === 'apartment' || navLevel === 'equipment') && selectedUnitId;
  const activeUnit = isApartmentPlan
    ? LINDENHOF_SPEC.units.find((u) => u.id === selectedUnitId)
    : null;
  const activeCase = activeUnit ? snapshot.units[activeUnit.id] : null;

  if (activeUnit && activeCase) {
    // Architectural 2D Floor Plan for the selected apartment
    const padX = 360;
    const padY = 230;
    const scale = 38;
    const uW = activeUnit.localBounds.width * scale;
    const uD = activeUnit.localBounds.depth * scale;

    return (
      <div
        data-testid="twin-2d-apartment-plan"
        className={`flex h-full w-full flex-col items-center justify-center p-4 ${
          darkStage ? 'bg-[#121319] text-zinc-100' : 'bg-[#f4f1ea] text-zinc-900'
        }`}
      >
        <div className="mb-2 flex items-center gap-3 text-xs">
          <span className="font-semibold">{activeUnit.name}</span>
          <span className="font-mono opacity-75">
            {activeUnit.floorLabel} · {activeUnit.areaSqm} m² ·{' '}
            {activeUnit.heatingType === 'own_gas_boiler'
              ? 'Own Vaillant boiler'
              : 'VH central gas'}
          </span>
        </div>

        <svg
          viewBox="0 0 720 460"
          className="max-h-full w-full max-w-4xl"
          role="img"
          aria-label={`${activeUnit.name} 2D floor plan`}
        >
          {/* Outer apartment slab */}
          <rect
            x={padX - uW / 2}
            y={padY - uD / 2}
            width={uW}
            height={uD}
            rx={6}
            fill={darkStage ? '#1b1d24' : '#ffffff'}
            stroke={STATE_FILL[activeCase.visualState].stroke}
            strokeWidth={2.5}
          />

          {/* Rooms */}
          {activeUnit.rooms.map((room) => {
            const rx = padX + (room.x - room.width / 2) * scale;
            const ry = padY + (room.z - room.depth / 2) * scale;
            const rw = room.width * scale;
            const rd = room.depth * scale;
            return (
              <g key={room.id}>
                <rect
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rd}
                  fill={
                    room.kind === 'bathroom'
                      ? darkStage
                        ? 'rgba(130,170,210,0.08)'
                        : 'rgba(130,170,210,0.16)'
                      : room.kind === 'balcony'
                        ? darkStage
                          ? 'rgba(255,255,255,0.04)'
                          : 'rgba(0,0,0,0.05)'
                        : darkStage
                          ? 'rgba(210,175,130,0.08)'
                          : 'rgba(210,175,130,0.18)'
                  }
                  stroke={darkStage ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)'}
                  strokeDasharray={room.kind === 'balcony' ? '4 4' : undefined}
                />
                <text
                  x={rx + 8}
                  y={ry + 16}
                  fontSize={10}
                  fill={darkStage ? '#b8bcc8' : '#4a4a52'}
                  fontFamily="DM Sans, sans-serif"
                >
                  {room.name}
                </text>
              </g>
            );
          })}

          {/* Furniture silhouettes */}
          {activeUnit.furniture.map((f) => {
            const fx = padX + (f.x - f.width / 2) * scale;
            const fy = padY + (f.z - f.depth / 2) * scale;
            return (
              <g key={f.id}>
                <rect
                  x={fx}
                  y={fy}
                  width={f.width * scale}
                  height={f.depth * scale}
                  rx={3}
                  fill={darkStage ? 'rgba(255,255,255,0.1)' : 'rgba(18,18,18,0.08)'}
                  stroke={darkStage ? 'rgba(255,255,255,0.22)' : 'rgba(18,18,18,0.22)'}
                />
                <text
                  x={fx + (f.width * scale) / 2}
                  y={fy + (f.depth * scale) / 2 + 3}
                  textAnchor="middle"
                  fontSize={9}
                  fill={darkStage ? '#d4d6de' : '#333338'}
                >
                  {f.label}
                </text>
              </g>
            );
          })}

          {/* Clickable Equipment Hotspots */}
          {activeUnit.equipment.map((eq) => {
            const ex = padX + eq.localPos[0] * scale;
            const ey = padY + eq.localPos[2] * scale;
            const selected = selectedEquipmentId === eq.id;
            return (
              <g
                key={eq.id}
                className="cursor-pointer"
                onClick={() =>
                  onSelectEquipment(eq.id, activeUnit.id, activeUnit.buildingId)
                }
              >
                <circle
                  cx={ex}
                  cy={ey}
                  r={selected ? 13 : 10}
                  fill={selected ? '#6D3FC0' : '#E5484D'}
                  stroke="#ffffff"
                  strokeWidth={2}
                />
                <rect
                  x={ex + 14}
                  y={ey - 12}
                  width={158}
                  height={24}
                  rx={5}
                  fill={darkStage ? '#14151b' : '#ffffff'}
                  stroke={selected ? '#6D3FC0' : darkStage ? '#383a44' : '#cccccc'}
                />
                <text
                  x={ex + 22}
                  y={ey + 3}
                  fontSize={10}
                  fontWeight={600}
                  fill={darkStage ? '#ffffff' : '#121212'}
                >
                  {eq.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // Property / Building Elevation Schematic (Hinterhaus back-left, Courtyard middle, Vorderhaus right)
  const loft31 = snapshot.units['unt-a80ad179fd0b'];
  const balcony21 = snapshot.units['unt-6afae923ccc8'];
  const studio11 = snapshot.units['unt-04d1cfc2733a'];

  const renderUnitTile = (
    x: number,
    y: number,
    w: number,
    h: number,
    unitId: string,
    buildingId: BuildingId,
    shortLabel: string,
    subLabel: string,
  ) => {
    const uCase = snapshot.units[unitId];
    const palette = uCase ? STATE_FILL[uCase.visualState] : STATE_FILL.neutral;
    const isSelected = selectedUnitId === unitId;

    return (
      <g
        key={unitId}
        className="cursor-pointer"
        onClick={() => onSelectUnit(unitId, buildingId)}
      >
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={6}
          fill={palette.fill}
          stroke={isSelected ? '#ffffff' : palette.stroke}
          strokeWidth={isSelected ? 2.5 : 1.75}
        />
        <text
          x={x + 12}
          y={y + 22}
          fontSize={12}
          fontWeight={700}
          fill={darkStage ? palette.text : '#121212'}
        >
          {shortLabel}
        </text>
        <text
          x={x + 12}
          y={y + 42}
          fontSize={10}
          fill={darkStage ? '#d4d6de' : '#4a4a52'}
        >
          {activeLayer === 'locks'
            ? `Lock ${uCase.lockBatteryPct}% (${uCase.lockStatus})`
            : subLabel}
        </text>
        {uCase.prevented && (
          <g transform={`translate(${x + w - 76}, ${y + h - 24})`}>
            <rect
              width={66}
              height={16}
              rx={4}
              fill="rgba(24,160,88,0.18)"
              stroke="#18A058"
            />
            <text
              x={33}
              y={11}
              textAnchor="middle"
              fontSize={8.5}
              fontWeight={700}
              fill="#18A058"
            >
              PREVENTED
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div
      data-testid="twin-2d-schematic"
      className={`flex h-full w-full items-center justify-center p-4 ${
        darkStage ? 'bg-[#121319]' : 'bg-[#f4f1ea]'
      }`}
    >
      <svg
        viewBox="0 0 860 440"
        className="max-h-full w-full max-w-5xl"
        role="img"
        aria-label="Lindenhof 2D building twin schematic"
      >
        {/* Ground baseline */}
        <line
          x1={24}
          y1={392}
          x2={836}
          y2={392}
          stroke={darkStage ? '#383a44' : '#b8b4aa'}
          strokeWidth={2}
        />

        {/* BACK BUILDING · HINTERHAUS (Left) */}
        <g>
          <text
            x={50}
            y={40}
            fontSize={12}
            fontWeight={700}
            fill={darkStage ? '#e4e6ee' : '#1e1f24'}
            className="cursor-pointer"
            onClick={() => onSelectBuilding('bld-650cdd7b0c00')}
          >
            BACK BUILDING · HINTERHAUS (BLD-9012)
          </text>
          <text
            x={50}
            y={56}
            fontSize={10}
            fill={darkStage ? '#9a9da8' : '#66666e'}
          >
            Own apartment gas boilers
          </text>

          {/* Outer shell */}
          <rect
            x={46}
            y={74}
            width={264}
            height={318}
            rx={8}
            fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.75)'}
            stroke={
              selectedBuildingId === 'bld-650cdd7b0c00'
                ? '#6D3FC0'
                : darkStage
                  ? '#353742'
                  : '#c8c3b8'
            }
            strokeWidth={2}
          />

          {/* 3. OG: Loft 31 (FULL TOP FLOOR) */}
          {renderUnitTile(
            58,
            88,
            240,
            66,
            'unt-a80ad179fd0b',
            'bld-650cdd7b0c00',
            'Loft 31 · 3. OG (78 m²)',
            `Anna · Own Vaillant boiler · ${loft31.etaDisplay}`,
          )}

          {/* Unlabelled lower floors (2. OG, 1. OG, EG + Storage) */}
          {[
            { y: 164, label: '2. OG · Unlabelled flats' },
            { y: 240, label: '1. OG · Unlabelled flats' },
            { y: 316, label: 'EG · Storage room (2nd heater)' },
          ].map((fl) => (
            <g key={fl.label}>
              <rect
                x={58}
                y={fl.y}
                width={240}
                height={64}
                rx={5}
                fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'}
                stroke={darkStage ? '#2b2d36' : '#d5d0c6'}
              />
              <text
                x={70}
                y={fl.y + 36}
                fontSize={10}
                fill={darkStage ? '#7c808d' : '#6c6c75'}
              >
                {fl.label}
              </text>
            </g>
          ))}
        </g>

        {/* GREEN COURTYARD + GATE + BIKE ROOM (Center) */}
        <g>
          <rect
            x={330}
            y={334}
            width={176}
            height={58}
            rx={6}
            fill="rgba(76, 107, 67, 0.25)"
            stroke="#5a7d4a"
          />
          <text
            x={418}
            y={356}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill={darkStage ? '#a8d199' : '#2e5224'}
          >
            Green Courtyard
          </text>
          <text
            x={418}
            y={374}
            textAnchor="middle"
            fontSize={9.5}
            fill={darkStage ? '#94a88d' : '#4a6b3e'}
          >
            Gate sml-66f47d830895 · Bike room
          </text>
          <circle cx={376} cy={312} r={18} fill="rgba(90,125,74,0.45)" stroke="#5a7d4a" />
          <line x1={376} y1={330} x2={376} y2={345} stroke="#5c4636" strokeWidth={3} />
          <circle cx={456} cy={315} r={14} fill="rgba(111,148,88,0.45)" stroke="#5a7d4a" />
          <line x1={456} y1={329} x2={456} y2={345} stroke="#5c4636" strokeWidth={3} />
        </g>

        {/* FRONT BUILDING · VORDERHAUS (Right) */}
        <g>
          <text
            x={530}
            y={40}
            fontSize={12}
            fontWeight={700}
            fill={darkStage ? '#e4e6ee' : '#1e1f24'}
            className="cursor-pointer"
            onClick={() => onSelectBuilding('bld-c4dd6b9eba2c')}
          >
            FRONT BUILDING · VORDERHAUS (BLD-9011)
          </text>
          <text
            x={530}
            y={56}
            fontSize={10}
            fill={darkStage ? '#ffd584' : '#9c6500'}
          >
            Central gas heating (HV Brandl) · Building case active
          </text>

          {/* Dashed Amber Building Case outline */}
          <rect
            x={522}
            y={68}
            width={294}
            height={328}
            rx={10}
            fill={darkStage ? 'rgba(230,154,14,0.04)' : 'rgba(230,154,14,0.06)'}
            stroke={snapshot.frontBuildingCaseActive ? '#E69A0E' : '#383a44'}
            strokeWidth={2.2}
            strokeDasharray="7 5"
          />

          {/* 3. OG unlabelled */}
          <rect
            x={534}
            y={82}
            width={270}
            height={60}
            rx={5}
            fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'}
            stroke={darkStage ? '#2b2d36' : '#d5d0c6'}
          />
          <text x={546} y={116} fontSize={10} fill={darkStage ? '#7c808d' : '#6c6c75'}>
            3. OG · Unlabelled flats
          </text>

          {/* 2. OG: Left unlabelled, Right = Balcony 21 */}
          <rect
            x={534}
            y={152}
            width={106}
            height={68}
            rx={5}
            fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'}
            stroke={darkStage ? '#2b2d36' : '#d5d0c6'}
          />
          <text x={544} y={190} fontSize={9.5} fill={darkStage ? '#7c808d' : '#6c6c75'}>
            2. OG Left
          </text>
          {renderUnitTile(
            648,
            152,
            156,
            68,
            'unt-6afae923ccc8',
            'bld-c4dd6b9eba2c',
            'Balcony 21 · 2. OG',
            `Sarah · ${balcony21.heldForMove ? 'Held warm flat' : 'Cold shower'}`,
          )}

          {/* 1. OG: Left = Studio 11, Right unlabelled */}
          {renderUnitTile(
            534,
            230,
            158,
            68,
            'unt-04d1cfc2733a',
            'bld-c4dd6b9eba2c',
            'Studio 11 · 1. OG',
            `Daniel · Lock ${studio11.lockBatteryPct}%`,
          )}
          <rect
            x={700}
            y={230}
            width={104}
            height={68}
            rx={5}
            fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'}
            stroke={darkStage ? '#2b2d36' : '#d5d0c6'}
          />
          <text x={712} y={268} fontSize={9.5} fill={darkStage ? '#7c808d' : '#6c6c75'}>
            1. OG Right
          </text>

          {/* EG + Front Door Lock */}
          <rect
            x={534}
            y={308}
            width={270}
            height={74}
            rx={5}
            fill={darkStage ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)'}
            stroke={darkStage ? '#2b2d36' : '#d5d0c6'}
          />
          <text x={546} y={342} fontSize={10} fill={darkStage ? '#9a9da8' : '#55555d'}>
            EG · Front Door (sml-32265bcdf9fd) + Central Boiler
          </text>
          <text x={546} y={360} fontSize={9.5} fill="#E69A0E">
            VH heating managed by HV Brandl (20 Nov email)
          </text>
        </g>
      </svg>
    </div>
  );
};
