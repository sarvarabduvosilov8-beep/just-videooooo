import {
  ChevronDown,
  ChevronUp,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {useState} from 'react';
import type {LineKind, LyricLine, TokenRole} from '../types';
import {formatTimeShort} from '../utils/formatter';

interface TimelineEditorProps {
  lines: LyricLine[];
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  hasAudio: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onChangePlaybackRate: (rate: number) => void;
  onUpdateLineKind: (lineId: string, kind: LineKind) => void;
  onCycleTokenRole: (lineId: string, tokenId: string) => void;
  onUpdateTokenText: (lineId: string, tokenId: string, text: string) => void;
  onShiftLineTiming: (lineId: string, delta: number) => void;
  onAddLine: () => void;
  onDeleteLine: (lineId: string) => void;
  onApplyPattern: (pattern: 'mixed' | 'code' | 'comment' | 'plain') => void;
}

const ROLE_COLORS: Record<TokenRole, string> = {
  normal: '#F5F5FA',
  accent: '#FF5A6D',
  argument: '#E9C46A',
  muted: '#A2A2B4',
  keyword: '#7AA2F7',
};

const KIND_LABELS: Record<LineKind, string> = {
  comment: '// izoh',
  code: 'kod()',
  plain: 'matn',
};

export function TimelineEditor({
  lines,
  duration,
  currentTime,
  isPlaying,
  playbackRate,
  hasAudio,
  onTogglePlay,
  onSeek,
  onChangePlaybackRate,
  onUpdateLineKind,
  onCycleTokenRole,
  onUpdateTokenText,
  onShiftLineTiming,
  onAddLine,
  onDeleteLine,
  onApplyPattern,
}: TimelineEditorProps) {
  const [expanded, setExpanded] = useState(true);
  const [editingTokenId, setEditingTokenId] = useState<string | null>(null);

  const safeDur = Math.max(
    1,
    duration || (lines.length > 0 ? lines[lines.length - 1].end + 3 : 30)
  );
  const progressPct = Math.max(0, Math.min(100, (currentTime / safeDur) * 100));

  const nextKind = (kind: LineKind): LineKind => {
    if (kind === 'comment') return 'code';
    if (kind === 'code') return 'plain';
    return 'comment';
  };

  return (
    <section
      id="subtitrlar"
      className="glass-panel flex shrink-0 flex-col rounded-2xl overflow-hidden"
    >
      {/* Playback Transport Bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSeek(0)}
            title="Boshiga qaytish"
            className="glass-btn flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!hasAudio && lines.length === 0}
            aria-label={isPlaying ? 'Pauza' : 'Ijro etish'}
            className="glass-btn-primary flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-0.5" />
            )}
          </button>
        </div>

        <div className="font-mono text-xs text-[#F5F5FA] tabular-nums whitespace-nowrap">
          <span>{formatTimeShort(currentTime)}</span>
          <span className="mx-1.5 text-white/30">/</span>
          <span className="text-[#A2A2B4]">{formatTimeShort(safeDur)}</span>
        </div>

        {/* Glass timeline scrubber with lyric markers */}
        <div
          className="relative flex h-6 min-w-[140px] flex-1 cursor-pointer items-center"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            onSeek(ratio * safeDur);
          }}
        >
          <div className="relative h-2 w-full overflow-hidden rounded-full border border-white/12 bg-black/40">
            {lines.map((line) => {
              const left = (line.start / safeDur) * 100;
              const width = Math.max(0.6, ((line.end - line.start) / safeDur) * 100);
              return (
                <span
                  key={line.id}
                  className="absolute top-0 h-full bg-white/18"
                  style={{left: `${left}%`, width: `${width}%`}}
                />
              );
            })}
            <span
              className="absolute left-0 top-0 h-full bg-gradient-to-r from-[#EF3B4F] to-[#FF6B7D]"
              style={{width: `${progressPct}%`}}
            />
          </div>
          <span
            className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-white/95 shadow-[0_0_12px_rgba(239,59,79,0.75)]"
            style={{left: `${progressPct}%`}}
          />
        </div>

        <select
          aria-label="Ijro tezligi"
          value={playbackRate}
          onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
          className="glass-input rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums"
        >
          <option value={0.5} className="bg-[#121218]">0.5x</option>
          <option value={0.75} className="bg-[#121218]">0.75x</option>
          <option value={1} className="bg-[#121218]">1.0x</option>
          <option value={1.25} className="bg-[#121218]">1.25x</option>
          <option value={1.5} className="bg-[#121218]">1.5x</option>
        </select>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="glass-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap"
        >
          <span>Subtitrlar ({lines.length})</span>
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Expandable Subtitle Line Editor */}
      {expanded && (
        <div className="flex max-h-[212px] flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-[11px]">
            <span className="text-[#A2A2B4]">
              So&apos;zga 1 marta bosing — rang · 2 marta bosing — tahrirlash
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onApplyPattern('mixed')}
                className="flex items-center gap-1 text-[#F5F5FA] hover:text-[#FF5A6D] whitespace-nowrap"
              >
                <Sparkles className="h-3 w-3 text-[#FF5A6D]" />
                <span>Aralash JS</span>
              </button>
              <span className="text-white/20">·</span>
              <button
                type="button"
                onClick={() => onApplyPattern('code')}
                className="text-[#A2A2B4] hover:text-[#F5F5FA] whitespace-nowrap"
              >
                Kod
              </button>
              <span className="text-white/20">·</span>
              <button
                type="button"
                onClick={() => onApplyPattern('comment')}
                className="text-[#A2A2B4] hover:text-[#F5F5FA] whitespace-nowrap"
              >
                Izoh
              </button>
              <span className="text-white/20">·</span>
              <button
                type="button"
                onClick={onAddLine}
                className="flex items-center gap-1 font-medium text-[#FF5A6D] hover:text-white whitespace-nowrap"
              >
                <Plus className="h-3 w-3" />
                <span>Qo&apos;shish</span>
              </button>
            </div>
          </div>

          {lines.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
              <p className="text-xs text-[#A2A2B4]">
                Hozircha subtitr qatorlari yo&apos;q. Audio yuklab Whisper orqali yarating yoki demo loyihani oching.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] overflow-y-auto">
              {lines.map((line, idx) => {
                const isActive =
                  currentTime >= line.start - 0.1 && currentTime <= line.end + 0.15;
                return (
                  <div
                    key={line.id}
                    className={`flex flex-wrap items-center gap-3 px-4 py-2 transition-colors ${
                      isActive ? 'bg-[#EF3B4F]/14' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSeek(line.start)}
                      className="flex w-[94px] shrink-0 items-center gap-2 text-left font-mono text-[11px] tabular-nums"
                    >
                      <span className="w-5 text-white/35">{idx + 1}</span>
                      <span className={isActive ? 'text-[#FF5A6D]' : 'text-[#A2A2B4]'}>
                        {formatTimeShort(line.start)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateLineKind(line.id, nextKind(line.kind))}
                      className="w-[62px] shrink-0 rounded-md border border-white/12 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-[#A2A2B4] transition-colors hover:border-white/25 hover:text-white"
                    >
                      {KIND_LABELS[line.kind]}
                    </button>

                    <div className="flex min-w-[180px] flex-1 flex-wrap items-center gap-1.5 font-mono text-xs">
                      {line.tokens.map((tok) =>
                        editingTokenId === tok.id ? (
                          <input
                            key={tok.id}
                            autoFocus
                            value={tok.text}
                            onChange={(e) => onUpdateTokenText(line.id, tok.id, e.target.value)}
                            onBlur={() => setEditingTokenId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') {
                                setEditingTokenId(null);
                              }
                            }}
                            className="glass-input w-24 rounded px-1.5 py-0.5 text-xs"
                          />
                        ) : (
                          <button
                            key={tok.id}
                            type="button"
                            onClick={() => onCycleTokenRole(line.id, tok.id)}
                            onDoubleClick={() => setEditingTokenId(tok.id)}
                            className="rounded px-1 py-0.5 transition-colors hover:bg-white/12"
                            style={{color: ROLE_COLORS[tok.role]}}
                          >
                            {tok.text}
                          </button>
                        )
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title="-0.1 soniya"
                        onClick={() => onShiftLineTiming(line.id, -0.1)}
                        className="rounded p-1 text-[#A2A2B4] hover:bg-white/10 hover:text-white"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="+0.1 soniya"
                        onClick={() => onShiftLineTiming(line.id, 0.1)}
                        className="rounded p-1 text-[#A2A2B4] hover:bg-white/10 hover:text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Qatorni o'chirish"
                        onClick={() => onDeleteLine(line.id)}
                        className="ml-1 rounded p-1 text-white/35 hover:bg-[#EF3B4F]/20 hover:text-[#FF5A6D]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
