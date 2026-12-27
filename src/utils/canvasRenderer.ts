import type {AspectRatio, LyricLine, TokenRole, VisualSettings} from '../types';
import {buildRenderPieces, type RenderPiece} from './formatter';
import {isCodeTemplateTheme, renderCodeTemplateFrame} from './templateRenderer';

export interface CameraState {
  x: number;
  y: number;
  initialized: boolean;
}

export function createCameraState(): CameraState {
  return {x: 0, y: 0, initialized: false};
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  quality: '720p' | '1080p' | '2k' = '1080p'
): {width: number; height: number} {
  if (quality === '720p') {
    if (aspectRatio === '9:16') return {width: 720, height: 1280};
    if (aspectRatio === '16:9') return {width: 1280, height: 720};
    return {width: 720, height: 720};
  }
  if (quality === '2k') {
    if (aspectRatio === '9:16') return {width: 1440, height: 2560};
    if (aspectRatio === '16:9') return {width: 2560, height: 1440};
    return {width: 1440, height: 1440};
  }
  if (aspectRatio === '9:16') return {width: 1080, height: 1920};
  if (aspectRatio === '16:9') return {width: 1920, height: 1080};
  return {width: 1080, height: 1080};
}

function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return {r: Number.isNaN(r) ? 239 : r, g: Number.isNaN(g) ? 59 : g, b: Number.isNaN(b) ? 79 : b};
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return {r: 239, g: 59, b: 79};
  return {r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255};
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

const pieceCache = new WeakMap<LyricLine, Map<string, RenderPiece[]>>();
function getCachedPieces(line: LyricLine, theme: VisualSettings['theme']): RenderPiece[] {
  let themeMap = pieceCache.get(line);
  if (!themeMap) {
    themeMap = new Map();
    pieceCache.set(line, themeMap);
  }
  let cached = themeMap.get(theme);
  if (!cached) {
    cached = buildRenderPieces(line, theme);
    themeMap.set(theme, cached);
  }
  return cached;
}

let grainCanvas: HTMLCanvasElement | null = null;
function getGrainCanvas(): HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const c = document.createElement('canvas');
  c.width = 180;
  c.height = 180;
  const ctx = c.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const val = Math.floor(Math.random() * 255);
      d[i] = val;
      d[i + 1] = val;
      d[i + 2] = val;
      d[i + 3] = 28;
    }
    ctx.putImageData(img, 0, 0);
  }
  grainCanvas = c;
  return c;
}

// Offscreen cache for blurred background photo so ctx.filter="blur()" runs ONCE instead of every frame (10x-20x faster at 2K/120fps)
let bgCache: {
  key: string;
  canvas: HTMLCanvasElement;
} | null = null;

function getCachedBlurredBg(
  img: HTMLImageElement,
  width: number,
  height: number,
  blurPx: number,
  baseScale: number
): HTMLCanvasElement | null {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return null;

  const key = `${img.src}|${width}x${height}|${blurPx.toFixed(1)}|${baseScale.toFixed(2)}`;
  if (bgCache && bgCache.key === key) {
    return bgCache.canvas;
  }

  const off = bgCache?.canvas || document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d');
  if (!octx) return null;

  const imgRatio = natW / natH;
  const canvasRatio = width / height;
  const blurOverscan = blurPx > 0 ? 1 + Math.min(0.18, blurPx * 0.008) : 1;
  const zoom = Math.max(1, baseScale) * blurOverscan;

  let drawW = width;
  let drawH = height;
  if (imgRatio > canvasRatio) {
    drawH = height * zoom;
    drawW = drawH * imgRatio;
  } else {
    drawW = width * zoom;
    drawH = drawW / imgRatio;
  }
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;

  octx.clearRect(0, 0, width, height);
  octx.save();
  if (blurPx > 0.2) {
    try {
      octx.filter = `blur(${blurPx.toFixed(1)}px)`;
    } catch {
      // older canvas fallback
    }
  }
  octx.drawImage(img, dx, dy, drawW, drawH);
  octx.restore();

  bgCache = {key, canvas: off};
  return off;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function resolveColor(role: TokenRole | 'punctuation', settings: VisualSettings): string {
  const theme = settings.theme;
  if (role === 'accent') return settings.accentColor;
  if (role === 'argument') return settings.argColor;
  if (role === 'keyword') return theme === 'terminal' ? '#6EE7B7' : '#7AA2F7';
  if (role === 'muted') return theme === 'terminal' ? '#6D7682' : '#7F7B82';
  if (role === 'punctuation') return theme === 'js-code' ? '#B9B6BC' : '#9494A3';
  return theme === 'terminal' ? '#E4F0EE' : '#EFEFF2';
}

interface VisiblePiece {
  text: string;
  role: TokenRole | 'punctuation';
  /** True for the word that is being sung right now (word-by-word sync highlight) */
  active?: boolean;
}

function slicePiecesAtTime(
  pieces: RenderPiece[],
  time: number,
  typingMode: 'char' | 'word'
): {visible: VisiblePiece[]; fullChars: number; totalChars: number; isTyping: boolean} {
  const visible: VisiblePiece[] = [];
  let fullChars = 0;
  let totalChars = 0;
  let isTyping = false;

  for (const p of pieces) {
    totalChars += p.text.length;
    if (time < p.start) continue;

    const isActivePiece =
      p.tokenIndex >= 0 &&
      p.end > p.start + 0.04 &&
      time >= p.start - 0.02 &&
      time <= p.end + 0.06;

    if (time >= p.end || p.end <= p.start) {
      visible.push({text: p.text, role: p.role, active: isActivePiece});
      fullChars += p.text.length;
    } else {
      isTyping = true;
      if (typingMode === 'word') {
        visible.push({text: p.text, role: p.role, active: isActivePiece});
        fullChars += p.text.length;
      } else {
        const ratio = clamp((time - p.start) / (p.end - p.start), 0, 1);
        const chars = Math.max(1, Math.ceil(ratio * p.text.length));
        const sliced = p.text.slice(0, chars);
        visible.push({text: sliced, role: p.role, active: isActivePiece});
        fullChars += sliced.length;
      }
    }
  }

  return {visible, fullChars, totalChars, isTyping};
}

function drawOutroCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  time: number,
  settings: VisualSettings
): void {
  const accent = hexToRgb(settings.accentColor);
  const minDim = Math.min(width, height);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  // Dark matte background
  ctx.fillStyle = '#111012';
  ctx.fillRect(0, 0, width, height);

  // Soft crimson ambient radial vignette glow
  const glow = ctx.createRadialGradient(
    width / 2,
    height * 0.47,
    minDim * 0.03,
    width / 2,
    height * 0.47,
    minDim * 0.62
  );
  const gStrength = 0.28 * Math.max(0.25, settings.glowIntensity);
  glow.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${gStrength})`);
  glow.addColorStop(0.55, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${gStrength * 0.22})`);
  glow.addColorStop(1, 'rgba(17, 16, 18, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height * 0.46;
  const radius = minDim * 0.145;
  const popScale = 0.92 + 0.08 * easeOutCubic(alpha);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(popScale, popScale);

  // Outer badge circle
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = settings.accentColor;
  ctx.fill();

  // Subtle recessed inner ring like the reference outro
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.85, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(17, 16, 18, 0.22)';
  ctx.lineWidth = Math.max(2, radius * 0.03);
  ctx.stroke();

  // 5 animated equalizer bars
  const barCount = 5;
  const barWidth = radius * 0.115;
  const barGap = radius * 0.095;
  const totalBarsWidth = barCount * barWidth + (barCount - 1) * barGap;
  const startX = -totalBarsWidth / 2;
  const baseHeights = [0.34, 0.62, 0.88, 0.56, 0.3];

  ctx.fillStyle = '#181416';
  for (let i = 0; i < barCount; i += 1) {
    const wave = 0.72 + 0.28 * Math.sin(time * 5.2 + i * 1.1);
    const barH = Math.max(barWidth * 1.2, radius * 0.84 * baseHeights[i] * wave);
    const bx = startX + i * (barWidth + barGap);
    const by = -barH / 2;
    drawRoundedRect(ctx, bx, by, barWidth, barH, barWidth / 2);
    ctx.fill();
  }

  ctx.restore();

  // Tracked-out monospace title
  const titleText = (settings.outroTitle || 'KODLYRIC_TRACK').trim().toUpperCase();
  const titleFontSize = Math.max(18, Math.round(minDim * 0.042));
  ctx.font = `500 ${titleFontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(242, 242, 245, 0.9)';

  const trackedChars = titleText.split('');
  const charTracking = titleFontSize * 0.24;
  const totalTitleW =
    trackedChars.reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) +
    Math.max(0, trackedChars.length - 1) * charTracking;
  let tx = cx - totalTitleW / 2;
  const titleY = cy + radius + minDim * 0.095;

  ctx.textAlign = 'left';
  const maxSafeWidth = width * 0.88;
  const titleScale = totalTitleW > maxSafeWidth ? maxSafeWidth / totalTitleW : 1;
  ctx.save();
  ctx.translate(cx, titleY);
  ctx.scale(titleScale, titleScale);
  tx = -totalTitleW / 2;
  for (const ch of trackedChars) {
    ctx.fillText(ch, tx, 0);
    tx += ctx.measureText(ch).width + charTracking;
  }
  ctx.restore();

  // Small caption underneath
  if (settings.outroSubtitle.trim()) {
    const subSize = Math.max(13, Math.round(minDim * 0.023));
    ctx.font = `400 ${subSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(242, 242, 245, 0.36)';
    ctx.fillText(settings.outroSubtitle.trim(), cx, titleY + titleFontSize * 1.45);
  }

  // Subtle matte grain on outro too
  if (settings.grainIntensity > 0.01) {
    const grain = getGrainCanvas();
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = clamp(alpha * settings.grainIntensity * 0.45, 0, 0.35);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawBackgroundImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  time: number,
  settings: VisualSettings,
  scaleFactor: number,
  extraDim = 0
): void {
  const blurPx = Math.max(0, (settings.bgImageBlur ?? 0) * scaleFactor);
  const baseScale = Math.max(1, settings.bgImageScale ?? 1.05);
  const cachedBg = getCachedBlurredBg(img, width, height, blurPx, baseScale);

  if (cachedBg) {
    const kenBurns = settings.bgImageKenBurns ? 1 + 0.045 * (0.5 + 0.5 * Math.sin(time * 0.28)) : 1;
    if (kenBurns > 1.001) {
      const dw = width * kenBurns;
      const dh = height * kenBurns;
      ctx.drawImage(cachedBg, (width - dw) / 2, (height - dh) / 2, dw, dh);
    } else {
      ctx.drawImage(cachedBg, 0, 0, width, height);
    }
  }

  // Measured dark contrast scrim so lyrics stay effortlessly readable
  const dim = clamp((settings.bgImageDim ?? 0.58) + extraDim, 0, 0.94);
  if (dim > 0.01) {
    ctx.fillStyle = `rgba(10, 9, 12, ${dim.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}

function drawBackgroundVideo(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  settings: VisualSettings,
  extraDim = 0
): void {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const coverScale = Math.max(width / vw, height / vh);
  const dw = vw * coverScale;
  const dh = vh * coverScale;
  try {
    ctx.drawImage(video, (width - dw) / 2, (height - dh) / 2, dw, dh);
  } catch {
    return;
  }
  const dim = clamp((settings.bgImageDim ?? 0.58) + extraDim, 0, 0.94);
  if (dim > 0.01) {
    ctx.fillStyle = `rgba(10, 9, 12, ${dim.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  dt: number;
  duration: number;
  fileName: string;
  lines: LyricLine[];
  settings: VisualSettings;
  camera: CameraState;
  snapCamera?: boolean;
  bgImage?: HTMLImageElement | null;
  bgVideo?: HTMLVideoElement | null;
  logoImage?: HTMLImageElement | null;
  gallery?: HTMLImageElement[] | null;
}

export function renderKineticFrame(params: RenderFrameParams): void {
  const {ctx, width, height, time, dt, fileName, lines, settings, camera, snapCamera, bgImage, bgVideo, logoImage, gallery} = params;
  if (isCodeTemplateTheme(settings.theme)) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    renderCodeTemplateFrame({
      ctx,
      width,
      height,
      time,
      dt,
      duration: params.duration,
      fileName,
      lines,
      settings,
      logoImage,
      bgImage,
      bgVideo,
      gallery,
    });
    ctx.restore();
    return;
  }
  const accent = hexToRgb(settings.accentColor);
  const minDim = Math.min(width, height);
  const scale = minDim / 720;

  // Determine active line index
  let activeIndex = -1;
  if (lines.length > 0) {
    for (let i = 0; i < lines.length; i += 1) {
      if (time >= lines[i].start - 0.15) {
        activeIndex = i;
      }
    }
    if (activeIndex === -1) activeIndex = 0;
  }

  // Determine outro fade progress
  const lastEnd = lines.length > 0 ? lines[lines.length - 1].end : 0;
  const outroStart = lastEnd + Math.max(1.2, Math.min(3.5, settings.outroDuration));
  let outroAlpha = 0;
  if (settings.outroEnabled && lines.length > 0 && time >= outroStart) {
    outroAlpha = clamp((time - outroStart) / 0.85, 0, 1);
  }

  // Base background fill or custom uploaded background photo / video
  const hasBgVideo = Boolean(bgVideo && bgVideo.readyState >= 2 && bgVideo.videoWidth > 0);
  if (hasBgVideo && bgVideo) {
    drawBackgroundVideo(ctx, bgVideo, width, height, settings);
  } else if (bgImage && bgImage.complete && bgImage.naturalWidth > 0) {
    drawBackgroundImage(ctx, bgImage, width, height, time, settings, scale);
  } else {
    if (settings.theme === 'terminal') {
      ctx.fillStyle = '#090B0D';
    } else if (settings.theme === 'visual-code') {
      ctx.fillStyle = '#121216';
    } else {
      ctx.fillStyle = '#121011';
    }
    ctx.fillRect(0, 0, width, height);

    // Subtle ambient vignette before drawing editor text
    if (settings.theme === 'js-code') {
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        minDim * 0.08,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.8
      );
      vig.addColorStop(0, 'rgba(30, 26, 28, 0.45)');
      vig.addColorStop(1, 'rgba(10, 9, 10, 0.85)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Draw Visual Code / Terminal outer chrome frame if selected
  const hasFrame = settings.theme !== 'js-code';
  const framePad = hasFrame ? Math.round(minDim * 0.055) : 0;
  const frameX = framePad;
  const frameY = hasFrame ? Math.round(height * (height > width ? 0.14 : 0.085)) : 0;
  const frameW = width - framePad * 2;
  const frameH = hasFrame ? height - frameY - Math.round(height * (height > width ? 0.14 : 0.085)) : height;
  const chromeBarH = hasFrame ? Math.round(44 * scale) : 0;

  if (hasFrame) {
    const hasBg = Boolean(
      (bgImage && bgImage.complete && bgImage.naturalWidth > 0) ||
        (bgVideo && bgVideo.readyState >= 2 && bgVideo.videoWidth > 0)
    );
    const frameAlpha = hasBg ? clamp(settings.bgFrameOpacity ?? 0.78, 0.25, 1) : 1;
    ctx.save();
    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, Math.round(20 * scale));
    ctx.fillStyle =
      settings.theme === 'terminal'
        ? `rgba(10, 14, 18, ${frameAlpha})`
        : `rgba(24, 24, 30, ${frameAlpha})`;
    ctx.fill();
    ctx.strokeStyle = hasBg ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.stroke();

    // Clip editor interior inside chrome frame
    ctx.clip();

    // Window topbar
    if (settings.showHeaderBar) {
      ctx.fillStyle =
        settings.theme === 'terminal'
          ? `rgba(18, 24, 30, ${Math.min(1, frameAlpha + 0.08)})`
          : `rgba(18, 18, 24, ${Math.min(1, frameAlpha + 0.08)})`;
      ctx.fillRect(frameX, frameY, frameW, chromeBarH);

      // macOS window control dots (quiet, authentic IDE chrome)
      const dotY = frameY + chromeBarH / 2;
      const dotR = Math.max(4, 5.2 * scale);
      const dotColors = ['#FF5F56', '#FFBD2E', '#27C93F'];
      dotColors.forEach((col, idx) => {
        ctx.beginPath();
        ctx.arc(frameX + (22 + idx * 18) * scale, dotY, dotR, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.78;
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      // Tab / Shell title
      const tabFont = Math.round(13 * scale);
      ctx.font = `500 ${tabFont}px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'middle';
      if (settings.theme === 'terminal') {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(226, 232, 240, 0.62)';
        ctx.fillText(`zsh — ${fileName.replace(/\.[^/.]+$/, '')}`, frameX + frameW / 2, dotY);
      } else {
        // Active VS Code file tab
        const tabX = frameX + 92 * scale;
        const tabText = fileName || 'track.js';
        const tabW = ctx.measureText(tabText).width + 34 * scale;
        ctx.fillStyle = '#1B1B20';
        ctx.fillRect(tabX, frameY + 4 * scale, tabW, chromeBarH - 4 * scale);
        ctx.fillStyle = settings.accentColor;
        ctx.fillRect(tabX, frameY + 4 * scale, tabW, Math.max(2, 2 * scale));
        ctx.textAlign = 'left';
        ctx.fillStyle = '#EFEFF2';
        ctx.fillText(tabText, tabX + 17 * scale, dotY + 1 * scale);
      }

      // Subtle divider under chrome bar
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(frameX, frameY + chromeBarH, frameW, 1);
    }
  }

  // Content clip area
  const contentX = frameX;
  const contentY = frameY + (hasFrame && settings.showHeaderBar ? chromeBarH : 0);
  const contentW = frameW;
  const contentH = frameH - (hasFrame && settings.showHeaderBar ? chromeBarH : 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(contentX, contentY, contentW, contentH);
  ctx.clip();

  // Compute font metrics & zoom
  const zoom = settings.theme === 'js-code' ? settings.cameraZoom : Math.min(1.18, settings.cameraZoom * 0.92);
  const baseFontSize = Math.round(settings.fontSize * scale * zoom);
  const fontSize = Math.max(18, Math.min(Math.round(92 * scale), baseFontSize));
  const lineHeight = Math.round(fontSize * (settings.theme === 'terminal' ? 1.72 : 1.95));
  const gutterW = settings.showLineNumbers && settings.theme !== 'terminal' ? Math.round(fontSize * 1.65) : Math.round(fontSize * 0.45);
  const leftOriginX = Math.round(fontSize * 0.45) + gutterW;

  ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // Build render data for empty state if no lines yet
  const effectiveLines: LyricLine[] =
    lines.length > 0
      ? lines
      : [
          {
            id: 'empty_1',
            kind: 'comment',
            start: 0,
            end: 2,
            tokens: [
              {id: 'e1', text: 'audio', start: 0, end: 0.4, role: 'muted'},
              {id: 'e2', text: 'yuklang', start: 0.4, end: 0.85, role: 'accent'},
              {id: 'e3', text: 'yoki', start: 0.85, end: 1.15, role: 'muted'},
              {id: 'e4', text: 'demo', start: 1.15, end: 1.5, role: 'accent'},
              {id: 'e5', text: 'oching', start: 1.5, end: 1.9, role: 'muted'},
            ],
          },
        ];

  const safeActiveIdx = clamp(activeIndex === -1 ? 0 : activeIndex, 0, effectiveLines.length - 1);

  // Measure active line cursor world coordinates first so camera can track smoothly
  const activeLine = effectiveLines[safeActiveIdx];
  const activePieces = getCachedPieces(activeLine, settings.theme);
  const activeState = slicePiecesAtTime(
    activePieces,
    lines.length > 0 ? time : (time % 3.2),
    settings.typingMode
  );

  let cursorWorldX = leftOriginX;
  for (const vp of activeState.visible) {
    cursorWorldX += ctx.measureText(vp.text).width;
  }
  const activeLineWorldY = safeActiveIdx * lineHeight;

  // Target camera offset inside content viewport
  const focusScreenX =
    settings.theme === 'js-code' ? contentW * 0.62 : contentW * 0.68;
  const focusScreenY =
    settings.theme === 'js-code' ? contentH * 0.36 : contentH * 0.45;

  let targetCamX = 0;
  if (settings.cameraFollow) {
    const desiredShift = cursorWorldX - focusScreenX;
    // Allow slight right-edge breathing room, clamp left so gutter never drifts far right
    const minShift = settings.theme === 'js-code' ? -Math.round(fontSize * 0.4) : 0;
    targetCamX = Math.max(minShift, desiredShift);
  }
  const targetCamY = activeLineWorldY - focusScreenY;

  if (!camera.initialized || snapCamera) {
    camera.x = targetCamX;
    camera.y = targetCamY;
    camera.initialized = true;
  } else {
    const followSpeed = settings.theme === 'js-code' ? 6.2 : 7.5;
    const alpha = 1 - Math.exp(-followSpeed * Math.max(0.001, Math.min(0.1, dt)));
    camera.x += (targetCamX - camera.x) * alpha;
    camera.y += (targetCamY - camera.y) * alpha;
  }

  // Transform world -> screen
  const worldToScreenX = (wx: number) => contentX + wx - camera.x;
  const worldToScreenY = (wy: number) => contentY + wy - camera.y;

  // Soft crimson ambient glow centered on live cursor position
  const cursorScreenX = worldToScreenX(cursorWorldX);
  const cursorScreenY = worldToScreenY(activeLineWorldY);
  if (settings.glowIntensity > 0.02) {
    const glowRadius = minDim * (settings.theme === 'js-code' ? 0.56 : 0.42);
    const cg = ctx.createRadialGradient(
      cursorScreenX,
      cursorScreenY,
      0,
      cursorScreenX,
      cursorScreenY,
      glowRadius
    );
    const intensity =
      (settings.theme === 'js-code' ? 0.25 : 0.14) * settings.glowIntensity;
    cg.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${intensity})`);
    cg.addColorStop(0.45, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${intensity * 0.28})`);
    cg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(contentX, contentY, contentW, contentH);
  }

  // Subtle active line highlight band
  const bandY = cursorScreenY - lineHeight * 0.5;
  ctx.fillStyle =
    settings.theme === 'terminal'
      ? 'rgba(255, 255, 255, 0.025)'
      : 'rgba(255, 255, 255, 0.045)';
  ctx.fillRect(contentX, bandY, contentW, lineHeight);

  // Draw visible lines
  const startVisible = Math.max(0, safeActiveIdx - 6);
  const endVisible = Math.min(effectiveLines.length - 1, safeActiveIdx + 5);

  for (let i = startVisible; i <= endVisible; i += 1) {
    const line = effectiveLines[i];
    const wy = i * lineHeight;
    const sy = worldToScreenY(wy);

    if (sy < contentY - lineHeight * 1.5 || sy > contentY + contentH + lineHeight * 1.5) continue;

    // Fade distant lines softly for cinema depth
    const dist = Math.abs(i - safeActiveIdx);
    const lineOpacity =
      i === safeActiveIdx
        ? 1
        : i < safeActiveIdx
          ? Math.max(0.28, 0.72 - dist * 0.14)
          : Math.max(0.12, 0.28 - dist * 0.08);

    // Line number gutter
    if (settings.showLineNumbers && settings.theme !== 'terminal') {
      const numSize = Math.round(fontSize * 0.62);
      ctx.font = `400 ${numSize}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'right';
      ctx.fillStyle =
        i === safeActiveIdx
          ? 'rgba(242, 242, 245, 0.68)'
          : `rgba(142, 142, 155, ${0.42 * lineOpacity})`;
      const numX = worldToScreenX(leftOriginX - Math.round(fontSize * 0.62));
      ctx.fillText(String(i + 1), numX, sy);
    }

    // Restore main code font
    ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';

    const pieces = getCachedPieces(line, settings.theme);
    const lineTime =
      lines.length === 0
        ? time % 3.2
        : i < safeActiveIdx
          ? line.end + 1
          : i === safeActiveIdx
            ? time
            : -1;

    if (lineTime < 0) continue;

    const sliced = slicePiecesAtTime(pieces, lineTime, settings.typingMode);
    let drawX = worldToScreenX(leftOriginX);

    ctx.save();
    ctx.globalAlpha = lineOpacity;
    for (const part of sliced.visible) {
      if (part.active) {
        // Word-by-word sync: the word being sung glows in the accent colour
        ctx.save();
        ctx.fillStyle = settings.accentColor;
        ctx.shadowColor = settings.accentColor;
        ctx.shadowBlur = Math.max(8, Math.round(22 * settings.glowIntensity * scale));
        ctx.fillText(part.text, drawX, sy);
        ctx.restore();
      } else {
        ctx.fillStyle = resolveColor(part.role, settings);
        ctx.fillText(part.text, drawX, sy);
      }
      drawX += ctx.measureText(part.text).width;
    }
    ctx.restore();

    // Draw signature blinking block cursor with floating badge on the active line
    if (i === safeActiveIdx) {
      const blinkOn = activeState.isTyping || Math.floor(time * 2.1) % 2 === 0;
      const cursorW =
        settings.theme === 'visual-code'
          ? Math.max(4, Math.round(fontSize * 0.14))
          : Math.max(12, Math.round(fontSize * 0.44));
      const cursorH = Math.round(fontSize * 1.18);
      const cx = drawX + Math.round(fontSize * 0.06);
      const cy = sy - cursorH / 2;

      if (blinkOn || settings.theme === 'js-code') {
        const cursorAlpha = blinkOn ? 1 : 0.78;
        ctx.save();
        ctx.globalAlpha = cursorAlpha;
        ctx.shadowColor = settings.accentColor;
        ctx.shadowBlur = Math.round(18 * settings.glowIntensity * scale);
        ctx.fillStyle = settings.accentColor;
        drawRoundedRect(ctx, cx, cy, cursorW, cursorH, Math.max(2, 3 * scale));
        ctx.fill();
        ctx.restore();
      }

      // Floating collaborative cursor badge ("me") like the reference video
      if (settings.showCursorLabel && settings.cursorLabel.trim() && settings.theme !== 'terminal') {
        const label = settings.cursorLabel.trim().slice(0, 14);
        const badgeFont = Math.max(11, Math.round(fontSize * 0.34));
        ctx.save();
        ctx.font = `600 ${badgeFont}px "JetBrains Mono", monospace`;
        const textW = ctx.measureText(label).width;
        const padX = Math.max(6, Math.round(badgeFont * 0.48));
        const badgeW = textW + padX * 2;
        const badgeH = Math.round(badgeFont * 1.48);
        const badgeX = cx + cursorW / 2 - badgeW / 2;
        const badgeY = cy - badgeH + Math.round(2 * scale);

        ctx.shadowColor = settings.accentColor;
        ctx.shadowBlur = Math.round(12 * settings.glowIntensity * scale);
        ctx.fillStyle = settings.accentColor;
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, Math.max(3, 5 * scale));
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.fillStyle = '#120C0E';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5 * scale);
        ctx.restore();
      }
    }
  }

  // Subtle top file header inside JS-code mode (matching reference video's dim filename bar)
  if (settings.theme === 'js-code' && settings.showHeaderBar) {
    const headerH = Math.round(height * 0.085);
    const hg = ctx.createLinearGradient(0, 0, 0, headerH);
    hg.addColorStop(0, 'rgba(18, 16, 17, 0.96)');
    hg.addColorStop(0.75, 'rgba(18, 16, 17, 0.65)');
    hg.addColorStop(1, 'rgba(18, 16, 17, 0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, 0, width, headerH);

    const hFont = Math.max(14, Math.round(minDim * 0.031));
    ctx.font = `400 ${hFont}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(242, 242, 245, 0.56)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fileName || 'lyric_track.js', Math.round(width * 0.065), Math.round(headerH * 0.52));
  }

  ctx.restore(); // end content clip

  if (hasFrame) {
    ctx.restore(); // end frame clip
  }

  // Authentic matte screen grain overlay
  if (settings.grainIntensity > 0.01) {
    const grain = getGrainCanvas();
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = clamp(settings.grainIntensity * 0.55, 0, 0.42);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }

  // Subtle horizontal CRT scanlines strictly for Terminal theme
  if (settings.theme === 'terminal' && settings.grainIntensity > 0.05) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.14 * settings.grainIntensity})`;
    const step = Math.max(3, Math.round(4 * scale));
    for (let y = 0; y < height; y += step) {
      ctx.fillRect(0, y, width, 1);
    }
    ctx.restore();
  }

  // Cross-fade into Outro card at the end of the track
  if (outroAlpha > 0) {
    drawOutroCard(ctx, width, height, outroAlpha, time, settings);
  }
}
