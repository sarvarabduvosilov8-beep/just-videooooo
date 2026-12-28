import {useEffect, useRef} from 'react';
import type {TemplateMode, ThemeMode, VisualSettings} from '../types';
import {createCameraState, renderKineticFrame} from '../utils/canvasRenderer';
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

    const rawLine =
      theme === 'cosmic-3d'
        ? 'see clearly'
        : theme === 'kod-sher'
          ? mode === 'fast'
            ? 'why would i do it'
            : 'friends since forever.'
          : theme === 'editor'
            ? 'how.canWe.goBack(toBeingFriends);'
            : 'while (i.holdOn) { ... }';

    const lineKind =
      theme === 'cosmic-3d' ? 'plain' : theme === 'kod-sher' && mode !== 'fast' ? 'comment' : 'code';
    const words = rawLine.split(' ').map((w) => w.replace(/[^\p{L}\p{N}]+/gu, '') || w);
    const lines = [
      {
        id: makeId('thumb'),
        kind: lineKind as 'comment' | 'code' | 'plain',
        start: 0.2,
        end: 3.4,
        rawText: rawLine,
        tokens: words.map((word, idx) => ({
          id: makeId('ttok'),
          text: word,
          start: 0.3 + idx * 0.25,
          end: 0.55 + idx * 0.25,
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

    const duration = mode === 'fast' ? 33 : 45;
    const time =
      theme === 'cosmic-3d' ? 0.68 : theme === 'kod-sher' ? (mode === 'fast' ? 1.6 : 1.8) : 1.7;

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
  }, [theme, mode]);

  return <canvas ref={canvasRef} className="h-full w-full object-cover" aria-hidden />;
}
