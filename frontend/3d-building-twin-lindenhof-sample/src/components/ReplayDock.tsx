import React from 'react';
import { ChevronDown, ChevronUp, Layers, Pause, Play } from 'lucide-react';
import { REPLAY_TICKS } from '../twin/replayEngine';
import type { NavLevel } from '../twin/types';

interface ReplayDockProps {
  minutesFrom1000: number;
  clockLabel: string;
  phaseLabel: string;
  playing: boolean;
  collapsed: boolean;
  navLevel: NavLevel;
  explodedFactor: number;
  focusedFloor: number | null;
  darkStage: boolean;
  onChangeMinutes: (m: number) => void;
  onTogglePlay: () => void;
  onToggleCollapsed: () => void;
  onChangeExplodedFactor: (v: number) => void;
  onChangeFocusedFloor: (f: number | null) => void;
}

export const ReplayDock: React.FC<ReplayDockProps> = ({
  minutesFrom1000,
  clockLabel,
  phaseLabel,
  playing,
  collapsed,
  navLevel,
  explodedFactor,
  focusedFloor,
  darkStage,
  onChangeMinutes,
  onTogglePlay,
  onToggleCollapsed,
  onChangeExplodedFactor,
  onChangeFocusedFloor,
}) => {
  const surface = darkStage
    ? 'border-[#282a34] bg-[#14151c]/95 text-zinc-100'
    : 'border-black/12 bg-white/95 text-zinc-900';

  if (collapsed) {
    return (
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleCollapsed}
          className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium shadow-lg ${surface}`}
        >
          <span className="font-mono tabular-nums font-semibold">{clockLabel}</span>
          <span className="opacity-70">{phaseLabel}</span>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="replay-dock"
      className={`pointer-events-auto w-full max-w-4xl rounded-xl border px-3.5 py-2.5 shadow-2xl ${surface}`}
    >
      {/* Top Row: Play + Clock + Scrubber + Floor Explode */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-testid="replay-play-btn"
          onClick={onTogglePlay}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#6D3FC0] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#5c32a8]"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Pause' : 'Play 60×'}</span>
        </button>

        <div className="flex items-baseline gap-1.5">
          <span
            data-testid="replay-clock"
            className="font-mono text-sm font-bold tabular-nums"
          >
            {clockLabel}
          </span>
          <span className="text-[11px] opacity-70">{phaseLabel}</span>
        </div>

        {/* Main Time Scrubber */}
        <input
          type="range"
          aria-label="Replay clock scrubber"
          data-testid="replay-scrubber"
          min={0}
          max={880}
          step={1}
          value={minutesFrom1000}
          onChange={(e) => onChangeMinutes(Number(e.target.value))}
          className="sparekey-range min-w-[140px] flex-1"
        />

        {/* Floor Separation / Explode Slider (always handy in Property/Building view) */}
        {navLevel !== 'apartment' && navLevel !== 'equipment' && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 opacity-65" />
            <span className="font-mono text-[10px] uppercase opacity-70">Explode</span>
            <input
              type="range"
              aria-label="Floor separation slider"
              data-testid="explode-slider"
              min={0}
              max={1}
              step={0.05}
              value={explodedFactor}
              onChange={(e) => onChangeExplodedFactor(Number(e.target.value))}
              className="sparekey-range w-20 shrink-0"
            />
          </div>
        )}

        {/* Floor slice selector on Building level */}
        {navLevel === 'building' && (
          <div className="flex items-center gap-1">
            {[
              { val: null, label: 'All' },
              { val: 0, label: 'EG' },
              { val: 1, label: '1.OG' },
              { val: 2, label: '2.OG' },
              { val: 3, label: '3.OG' },
            ].map((fl) => (
              <button
                key={fl.label}
                type="button"
                onClick={() => onChangeFocusedFloor(fl.val)}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                  focusedFloor === fl.val
                    ? 'bg-[#6D3FC0] text-white'
                    : darkStage
                      ? 'bg-white/8 text-zinc-300 hover:bg-white/15'
                      : 'bg-black/6 text-zinc-700 hover:bg-black/12'
                }`}
              >
                {fl.label}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Collapse replay dock (H)"
          className="rounded p-1 opacity-65 hover:opacity-100"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom Row: Key Scenario Beat Ticks */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
        {REPLAY_TICKS.map((tick) => {
          const active = Math.abs(minutesFrom1000 - tick.minutesFrom1000) <= 6;
          return (
            <button
              key={tick.timeLabel}
              type="button"
              data-tick-time={tick.timeLabel}
              onClick={() => onChangeMinutes(tick.minutesFrom1000)}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                active
                  ? 'bg-[#6D3FC0] font-semibold text-white'
                  : darkStage
                    ? 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
                    : 'text-zinc-600 hover:bg-black/6 hover:text-zinc-900'
              }`}
            >
              {tick.shortLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
};
