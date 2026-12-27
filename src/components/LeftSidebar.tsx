import {useRef, useState} from 'react';
import {
  FileAudio,
  FolderPlus,
  Loader2,
  PlayCircle,
  TextQuote,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type {ProjectData, QuotaSnapshot, ServerStatus, TranscriptionLang} from '../types';
import {formatTimeShort} from '../utils/formatter';

interface LeftSidebarProps {
  projects: ProjectData[];
  activeProject: ProjectData;
  serverStatus: ServerStatus | null;
  quota: QuotaSnapshot | null;
  isTranscribing: boolean;
  transcribeStage: string;
  transcribeError: string | null;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onLoadDemo: () => void;
  onUploadFile: (file: File) => void;
  onTranscribe: () => void;
  onChangeLanguage: (lang: TranscriptionLang) => void;
  onOpenManualModal: () => void;
  onRenameProject: (name: string) => void;
}

const LANG_OPTIONS: Array<{value: TranscriptionLang; label: string}> = [
  {value: 'auto', label: 'Avtomatik aniqlash'},
  {value: 'uz', label: "O'zbekcha"},
  {value: 'en', label: 'Inglizcha'},
  {value: 'ru', label: 'Ruscha'},
  {value: 'tr', label: 'Turkcha'},
  {value: 'kk', label: 'Qozoqcha'},
];

export function LeftSidebar({
  projects,
  activeProject,
  serverStatus,
  quota,
  isTranscribing,
  transcribeStage,
  transcribeError,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onLoadDemo,
  onUploadFile,
  onTranscribe,
  onChangeLanguage,
  onOpenManualModal,
  onRenameProject,
}: LeftSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onUploadFile(file);
  };

  const hasAudio = activeProject.audioSourceType !== 'none';

  return (
    <aside className="glass-panel flex w-full shrink-0 flex-col rounded-2xl lg:h-full lg:w-[276px] lg:overflow-y-auto">
      {/* Audio upload & Groq Whisper section */}
      <div className="border-b border-white/10 p-4">
        <h2 className="text-xs font-semibold tracking-wide text-[#A2A2B4]">
          Audio va Transkripsiya
        </h2>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-3 rounded-xl border border-dashed p-3.5 text-center transition-all ${
            isDragging
              ? 'border-[#EF3B4F] bg-[#EF3B4F]/15 shadow-[inset_0_0_24px_rgba(239,59,79,0.2)]'
              : 'border-white/18 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/mp4,video/webm,video/quicktime,.mp3,.wav,.m4a,.ogg,.flac"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center gap-1.5 text-center focus-visible:outline-none"
          >
            <Upload className="h-5 w-5 text-[#FF5A6D]" />
            <span className="text-xs font-medium text-[#F5F5FA]">
              Audio yoki video yuklash
            </span>
            <span className="text-[11px] text-[#A2A2B4]">
              MP3, WAV, M4A, MP4 · 25 MB gacha
            </span>
          </button>
        </div>

        {/* Active loaded audio info */}
        {hasAudio && (
          <div className="mt-3 flex items-center gap-2 text-xs text-[#F5F5FA]">
            <FileAudio className="h-4 w-4 shrink-0 text-[#A2A2B4]" />
            <span className="min-w-0 flex-1 truncate">{activeProject.audioName}</span>
            <span className="shrink-0 font-mono text-[11px] text-[#A2A2B4] tabular-nums">
              {formatTimeShort(activeProject.duration)}
            </span>
          </div>
        )}

        {/* Language select */}
        <div className="mt-3">
          <label htmlFor="whisper-lang" className="block text-[11px] text-[#A2A2B4]">
            Audio tili (Groq Whisper)
          </label>
          <select
            id="whisper-lang"
            value={activeProject.language}
            onChange={(e) => onChangeLanguage(e.target.value as TranscriptionLang)}
            className="glass-input mt-1.5 w-full rounded-lg px-2.5 py-2 text-xs"
          >
            {LANG_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#121218] text-[#F5F5FA]">
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Primary Liquid Glass transcribe button */}
        <button
          type="button"
          disabled={!hasAudio || isTranscribing}
          onClick={onTranscribe}
          className="glass-btn-primary mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
        >
          {isTranscribing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{transcribeStage || 'Qayta ishlanmoqda...'}</span>
            </>
          ) : (
            <>
              <Wand2 className="h-3.5 w-3.5" />
              <span>Subtitr yaratish (Whisper)</span>
            </>
          )}
        </button>

        {quota && (
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#A2A2B4] tabular-nums">
            <span>Kunlik limit</span>
            <span className={quota.unlimited ? 'font-medium text-emerald-400' : quota.remaining === 0 ? 'font-medium text-[#FF5A6D]' : 'text-[#F5F5FA]'}>
              {quota.unlimited ? 'Cheksiz (Admin)' : `${quota.used} / ${quota.limit}`}
            </span>
          </div>
        )}

        {serverStatus && !serverStatus.groqConfigured && (
          <p className="mt-2.5 text-[11px] leading-relaxed text-[#E9C46A]/95">
            GROQ_API_KEY hali kiritilmagan. Uni Settings → Secrets bo&apos;limiga qo&apos;shing yoki demo/matn rejimidan foydalaning.
          </p>
        )}

        {transcribeError && (
          <p className="mt-2.5 rounded-lg border border-[#EF3B4F]/45 bg-[#EF3B4F]/15 px-2.5 py-2 text-[11px] leading-relaxed text-[#FFC4CC]">
            {transcribeError}
          </p>
        )}

        {/* Secondary Liquid Glass actions */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onLoadDemo}
            className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-medium whitespace-nowrap"
          >
            <PlayCircle className="h-3.5 w-3.5 text-[#FF5A6D]" />
            <span>Demo</span>
          </button>
          <button
            type="button"
            onClick={onOpenManualModal}
            className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-medium whitespace-nowrap"
          >
            <TextQuote className="h-3.5 w-3.5 text-[#E9C46A]" />
            <span>Matn</span>
          </button>
        </div>
      </div>

      {/* Active project name */}
      <div className="border-b border-white/10 p-4">
        <label htmlFor="project-title" className="block text-[11px] text-[#A2A2B4]">
          Loyiha nomi
        </label>
        <input
          id="project-title"
          type="text"
          value={activeProject.name}
          onChange={(e) => onRenameProject(e.target.value)}
          placeholder="Masalan: Sevimli trek"
          className="glass-input mt-1.5 w-full rounded-lg px-2.5 py-2 text-xs"
        />
      </div>

      {/* Saved projects list */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-[#A2A2B4]">
            Loyihalar
          </h2>
          <button
            type="button"
            onClick={onCreateProject}
            title="Yangi loyiha"
            className="flex items-center gap-1 text-[11px] font-medium text-[#F5F5FA] transition-colors hover:text-[#FF5A6D] whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Yangi</span>
          </button>
        </div>

        <ul className="mt-3 space-y-1.5">
          {projects.map((proj) => {
            const isActive = proj.id === activeProject.id;
            return (
              <li
                key={proj.id}
                className={`group flex items-center justify-between rounded-xl px-2.5 py-2 transition-all ${
                  isActive
                    ? 'glass-card-active text-[#F5F5FA]'
                    : 'border border-transparent text-[#A2A2B4] hover:border-white/10 hover:bg-white/[0.05] hover:text-[#F5F5FA]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectProject(proj.id)}
                  className="min-w-0 flex-1 text-left focus-visible:outline-none"
                >
                  <div className="truncate text-xs font-medium">{proj.name}</div>
                  <div className="mt-0.5 text-[11px] opacity-75 tabular-nums">
                    {proj.lines.length} qator · {formatTimeShort(proj.duration)}
                  </div>
                </button>
                {projects.length > 1 && (
                  <button
                    type="button"
                    aria-label="Loyihani o'chirish"
                    onClick={() => onDeleteProject(proj.id)}
                    className="ml-2 shrink-0 p-1 text-[#A2A2B4] opacity-0 transition-opacity hover:text-[#FF5A6D] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
