import {useEffect, useRef} from 'react';
import {Pause, Play} from 'lucide-react';
import type {ProjectData} from '../types';
import {createCameraState, getCanvasDimensions, renderKineticFrame} from '../utils/canvasRenderer';

interface CanvasStageProps {
  project: ProjectData;
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  getLiveTime: () => number;
  seekVersion: number;
  bgImageElement: HTMLImageElement | null;
  bgVideoElement?: HTMLVideoElement | null;
  logoImage: HTMLImageElement | null;
}

const THEME_LABELS: Record<string, string> = {
  'js-code': 'JS kod',
  'visual-code': 'Visual Code',
  terminal: 'Terminal',
  'kod-sher': "Kod-She'r",
  editor: 'Editor',
  'neon-terminal': 'Neon Terminal',
  'real-code': 'Real Code',
  'cosmic-3d': '3D Motion',
  'cinema-3d': '3D Cinema',
};

export function CanvasStage({
  project,
  currentTime,
  isPlaying,
  onTogglePlay,
  getLiveTime,
  seekVersion,
  bgImageElement,
  bgVideoElement,
  logoImage,
}: CanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef(createCameraState());
  const projectRef = useRef(project);
  const isPlayingRef = useRef(isPlaying);
  const currentTimeRef = useRef(currentTime);
  const getLiveTimeRef = useRef(getLiveTime);
  const bgImageRef = useRef<HTMLImageElement | null>(bgImageElement);
  const bgVideoRef = useRef<HTMLVideoElement | null>(bgVideoElement || null);
  const logoImageRef = useRef<HTMLImageElement | null>(logoImage);
  const snapNextRef = useRef(true);
  const cinemaCostRef = useRef(0);

  projectRef.current = project;
  isPlayingRef.current = isPlaying;
  currentTimeRef.current = currentTime;
  getLiveTimeRef.current = getLiveTime;
  bgImageRef.current = bgImageElement;
  bgVideoRef.current = bgVideoElement || null;
  logoImageRef.current = logoImage;

  useEffect(() => {
    snapNextRef.current = true;
  }, [seekVersion, project.id, project.settings.aspectRatio, project.settings.theme, project.settings.templateMode]);

  useEffect(() => {
    let rafId = 0;
    let lastPerf = performance.now();
    let lastCinemaDraw = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastPerf) / 1000));
      lastPerf = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const activeProj = projectRef.current;
        const isCinema = activeProj.settings.theme === 'cinema-3d';
        // 3D Cinema uses WebGL: run at 60fps when the phone keeps up, drop to ~30fps
        // automatically if a frame costs too much, and ease off when paused.
        if (isCinema) {
          const cost = cinemaCostRef.current;
          const minInterval = isPlayingRef.current ? (cost > 19 ? 34 : 0) : 200;
          if (minInterval > 0 && now - lastCinemaDraw < minInterval) {
            rafId = requestAnimationFrame(draw);
            return;
          }
          lastCinemaDraw = now;
        }
        // Preview renders at 720p for buttery-smooth animation on phones; export uses full quality
        const dims = getCanvasDimensions(activeProj.settings.aspectRatio, '720p');
        if (canvas.width !== dims.width || canvas.height !== dims.height) {
          canvas.width = dims.width;
          canvas.height = dims.height;
          snapNextRef.current = true;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const t = isPlayingRef.current ? getLiveTimeRef.current() : currentTimeRef.current;
          const renderStart = performance.now();
          renderKineticFrame({
            ctx,
            width: canvas.width,
            height: canvas.height,
            time: t,
            dt,
            duration: activeProj.duration,
            fileName: activeProj.fileName,
            lines: activeProj.lines,
            settings: activeProj.settings,
            camera: cameraRef.current,
            snapCamera: snapNextRef.current,
            bgImage: bgImageRef.current,
            bgVideo: bgVideoRef.current,
            logoImage: logoImageRef.current,
            preview: true,
          });
          if (isCinema) {
            cinemaCostRef.current = performance.now() - renderStart;
          }
          snapNextRef.current = false;
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const ar = project.settings.aspectRatio;
  const aspectClass =
    ar === '9:16'
      ? 'aspect-[9/16] h-[42vh] max-h-full w-auto max-w-full'
      : ar === '16:9'
        ? 'aspect-[16/9] w-full max-w-[560px] max-h-[30vh] h-auto'
        : 'aspect-square h-[36vh] max-h-full w-auto max-w-full';

  return (
    <div className="relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-transparent px-3 py-2">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? 'Pauza' : 'Ijro etish'}
        className={`group relative overflow-hidden rounded-2xl border border-white/20 bg-black/50 shadow-[0_28px_70px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EF3B4F] ${aspectClass}`}
      >
        <canvas ref={canvasRef} className="block h-full w-full object-contain" />

        {/* Subtle Liquid Glass play/pause hover overlay */}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          <span className="glass-btn flex h-14 w-14 items-center justify-center rounded-full text-white">
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-0.5" />}
          </span>
        </span>
      </button>

      {/* Quiet dimension readout */}
      <div className="pointer-events-none absolute right-5 top-4 hidden text-xs text-[#A2A2B4] tabular-nums sm:block">
        <span>{ar}</span>
        <span className="mx-1.5 text-white/25">·</span>
        <span>{THEME_LABELS[project.settings.theme] || project.settings.theme}</span>
      </div>
    </div>
  );
}
