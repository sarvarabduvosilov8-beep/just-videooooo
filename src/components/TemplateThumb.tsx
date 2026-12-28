import {useEffect, useRef} from 'react';
import type {TemplateMode, ThemeMode, VisualSettings} from '../types';
import {createCameraState, renderKineticFrame} from '../utils/canvasRenderer';
import {warmCinemaFont} from '../utils/cinema3d';
import {DEFAULT_SETTINGS, makeId} from '../utils/formatter';

interface TemplateThumbProps {
  theme: ThemeMode;
  mode?: TemplateMode;
}

/** Small live-rendered preview of a template used in the template picker. */
export function TemplateThumb({theme, mode = 'slow'}: TemplateThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 180;
    const h = 320;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isCinema = theme === 'cinema-3d';
    const rawLine = isCinema
      ? '3D CINEMA'
      : theme === 'cosmic-3d'
        ? 'SIN GOLD EMPTY AROUND TO ME'
        : theme === 'kod-sher'
          ? mode === 'fast'
            ? 'why would i do it'
            : 'friends since forever.'
          : theme === 'editor'
            ? 'how.canWe.goBack(toBeingFriends);'
            : 'while (i.holdOn) { ... }';

    const lineKind =
      theme === 'cosmic-3d' || isCinema
        ? 'plain'
        : theme === 'kod-sher' && mode !== 'fast'
          ? 'comment'
          : 'code';
    const words = rawLine.split(' ').map((w) => w.replace(/[^\p{L}\p{N}]+/gu, '') || w);
    const isCosmic = theme === 'cosmic-3d';
    const tokenStep = isCosmic ? 0.7 : 0.25;
    const lines = [
      {
        id: makeId('thumb'),
        kind: lineKind as 'comment' | 'code' | 'plain',
        start: isCinema ? 0.25 : 0.2,
        end: isCinema ? 1.8 : isCosmic ? 4.6 : 3.4,
        rawText: rawLine,
        tokens: words.map((word, idx) => ({
          id: makeId('ttok'),
          text: word,
          start: isCinema ? (idx === 0 ? 0.25 : 0.35) : (isCosmic ? 0.25 : 0.3) + idx * tokenStep,
          end: isCinema ? (idx === 0 ? 0.9 : 1.6) : (isCosmic ? 0.6 : 0.55) + idx * tokenStep,
          role: 'normal' as const,
        })),
      },
    ];

    const settings: VisualSettings = {
      ...DEFAULT_SETTINGS,
      theme,
      templateMode: mode,
      aspectRatio: '9:16',
      accentColor: '#ff2b3d',
      argColor: '#ffb84d',
      brandName: 'JUSTVIDEO',
      tagline: 'kod uslubidagi lirika',
      handle: '@justvideo',
      songLine: 'back to friends · sombr',
      glowIntensity: 0.75,
      grainIntensity: 0.2,
      glitchIntensity: 0.5,
    };

    const duration = isCinema ? 4 : mode === 'fast' ? 33 : 45;
    const fixedTime = isCinema
      ? 1.05
      : theme === 'cosmic-3d'
        ? 0.68
        : theme === 'kod-sher'
          ? mode === 'fast'
            ? 1.6
            : 1.8
          : 1.7;

    const renderAt = (time: number) => {
      try {
        renderKineticFrame({
          ctx,
          width: w,
          height: h,
          time,
          dt: 0.016,
          duration,
          fileName: 'preview.js',
          lines,
          settings,
          camera: createCameraState(),
          snapCamera: true,
          bgImage: null,
          logoImage: null,
        });
      } catch {
        // ignore preview failure
      }
    };

    // 3D Motion thumbnail stays alive so the kinetic animation is visible in the picker
    if (isCosmic) {
      let raf = 0;
      let lastDraw = 0;
      const start = performance.now();
      const span = 0.25 + words.length * tokenStep;
      const tick = (now: number) => {
        if (now - lastDraw >= 34) {
          lastDraw = now;
          renderAt(0.25 + (((now - start) / 1000 + 0.35) % span));
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }

    // 3D Cinema: draw the instant 2D placeholder, then re-render in real Three.js once fonts load
    if (isCinema) {
      renderAt(fixedTime);
      let alive = true;
      void warmCinemaFont(settings.cinemaFont).then(() => {
        if (alive) renderAt(fixedTime);
      });
      return () => {
        alive = false;
      };
    }

    renderAt(fixedTime);
    return undefined;
  }, [theme, mode]);

  return <canvas ref={canvasRef} className="h-full w-full object-cover" aria-hidden />;
}
