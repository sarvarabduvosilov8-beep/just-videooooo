import type {LyricLine, VisualSettings} from '../types';

export interface CodeTemplateFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  dt: number;
  duration: number;
  fileName?: string;
  lines: LyricLine[];
  settings: VisualSettings;
  logoImage?: HTMLImageElement | null;
  bgImage?: HTMLImageElement | null;
  bgVideo?: HTMLVideoElement | null;
  gallery?: HTMLImageElement[] | null;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

type WordColor = 'white' | 'accent' | 'secondary' | 'muted' | 'punct' | 'comment';

interface TimedCell {
  ch: string;
  color: WordColor;
  tokenIndex: number;
  appearAt: number;
}

const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS_FONT = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';

const CODE_KEYWORDS = new Set([
  'while', 'for', 'if', 'else', 'return', 'const', 'let', 'var', 'function', 'await', 'async',
  'new', 'true', 'false', 'null', 'undefined', 'try', 'catch', 'break', 'continue', 'do',
  'finally', 'class', 'switch', 'case', 'throw', 'typeof', 'this', 'import', 'export', 'default',
  'in', 'of', 'yield', 'void', 'delete', 'instanceof', 'def', 'elif', 'lambda', 'pass', 'raise',
  'with', 'yield', 'None', 'True', 'False', 'and', 'or', 'not', 'is',
]);

const ACCENT_WORDS = new Set([
  'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'we', 'us', 'our', 'they', 'them',
  'ill', "i'll", 'im', "i'm", 'love', 'heart', 'save', 'saved', 'gave', 'tear', 'tears', 'why',
  'try', 'push', 'hold', 'holdon', 'forever', 'friends', 'friend', 'men', 'meni', 'mening',
  'sen', 'seni', 'sening', 'biz', 'sevgi', 'yurak', 'qalb', 'baxt', 'vaqt', 'tun', 'kun', 'yoq',
  "yo'q", 'bor', 'я', 'ты', 'мой', 'твой', 'любовь', 'сердце',
]);

const BRIGHT_WORDS = new Set([
  'shoulder', 'lover', 'fire', 'moon', 'star', 'stars', 'sky', 'night', 'dream', 'dreams',
  'cry', 'crya', 'face', 'heart', 'soul', 'eyes', 'rain', 'snow', 'light', 'shadow', 'gold',
]);

const TAG_TEXTS = ['me', 'you', '2021', 'text', 'us', 'now', 'forever', '2017'];
const CHIP_TEXTS = ['met in class', 'not-in-close', 'since forever', 'on read', 'still here'];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOut(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function hexToRgb(hex: string, fallback: Rgb): Rgb {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if ([r, g, b].every((n) => Number.isFinite(n))) return {r, g, b};
    return fallback;
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return fallback;
  return {r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255};
}

function rgba(c: Rgb, a: number): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${clamp(a, 0, 1).toFixed(3)})`;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function getLineText(line: LyricLine): string {
  const base = (line.rawText || line.tokens.map((t) => t.text).join(' ')).trim();
  if (!base) return '';
  if (line.kind === 'comment' && !base.startsWith('//') && !base.startsWith('#')) {
    return `// ${base}`;
  }
  if (line.kind === 'comment' && base.startsWith('#')) {
    return `// ${base.replace(/^#\s*/, '')}`;
  }
  return base;
}

/** Before the first line's audio time, type its text as a teaser so the video never starts empty. */
function isPreRoll(lines: LyricLine[], t: number): boolean {
  return lines.length > 0 && t < lines[0].start - 0.12;
}

function applyPreRollTimings(cells: TimedCell[], t: number, lineStart: number): TimedCell[] {
  const span = Math.max(0.2, Math.min(2.4, lineStart - 0.25));
  const n = Math.max(1, cells.length);
  for (let i = 0; i < cells.length; i += 1) {
    cells[i].appearAt = 0.15 + (i / n) * span;
    cells[i].tokenIndex = -1;
  }
  return cells;
}

function classifyWord(word: string): WordColor {
  const lower = word.toLowerCase().replace(/[^a-zа-яё0-9'`]/gi, '');
  if (!lower) return 'muted';
  if (word.startsWith('//') || word.startsWith('#') || word.startsWith('/*')) return 'comment';
  if (CODE_KEYWORDS.has(lower) || ACCENT_WORDS.has(lower)) return 'accent';
  if (/^["'`].+["'`]$/.test(word)) return 'secondary';
  if (/^\d[\d,.]*$/.test(word)) return 'secondary';
  if (BRIGHT_WORDS.has(lower)) return 'secondary';
  if (lower.length >= 5 && hashStr(lower) % 9 === 0) return 'secondary';
  return 'white';
}

function buildCells(text: string): TimedCell[] {
  const cells: TimedCell[] = [];
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      for (const ch of part) cells.push({ch, color: 'muted', tokenIndex: -1, appearAt: 0});
      continue;
    }
    const color = classifyWord(part);
    for (const ch of part) cells.push({ch, color, tokenIndex: -1, appearAt: 0});
  }
  return cells;
}

/** Real-code syntax highlighter: keeps (), ;, ., {}, // and colours them like an editor. */
function buildRealCodeCells(text: string): TimedCell[] {
  const cells: TimedCell[] = [];
  const pushChars = (s: string, color: WordColor) => {
    for (const ch of s) cells.push({ch, color, tokenIndex: -1, appearAt: 0});
  };
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('//', i)) {
      pushChars(text.slice(i), 'comment');
      break;
    }
    const ch = text[i];
    if (/\s/.test(ch)) {
      pushChars(ch, 'muted');
      i += 1;
      continue;
    }
    if ('(){}[];.,:=<>+-*/&|!?'.includes(ch)) {
      pushChars(ch, 'punct');
      i += 1;
      continue;
    }
    if (/["'`]/.test(ch)) {
      const quote = ch;
      let j = i + 1;
      while (j < text.length && text[j] !== quote) j += 1;
      j = Math.min(text.length, j + 1);
      pushChars(text.slice(i, j), 'secondary');
      i = j;
      continue;
    }
    let j = i;
    while (j < text.length && /[\p{L}\p{N}_]/u.test(text[j])) j += 1;
    const word = text.slice(i, j);
    if (word) {
      const lower = word.toLowerCase();
      let color: WordColor = 'white';
      if (CODE_KEYWORDS.has(lower) || ACCENT_WORDS.has(lower)) color = 'accent';
      else if (/^\d+$/.test(word)) color = 'secondary';
      else if (BRIGHT_WORDS.has(lower) || (word.length >= 4 && hashStr(lower) % 5 === 0)) color = 'secondary';
      pushChars(word, color);
      i = j;
    } else {
      pushChars(ch, 'white');
      i += 1;
    }
  }
  return cells;
}

/**
 * Maps lyric word tokens (with Whisper/evenly-spread timings) onto the displayed text cells
 * so each word appears exactly when it is sung and can be highlighted while active.
 */
function applyTimings(cells: TimedCell[], line: LyricLine, text: string): TimedCell[] {
  const lineStart = Number.isFinite(line.start) ? line.start : 0;
  const lineEnd = Number.isFinite(line.end) && line.end > lineStart ? line.end : lineStart + 0.5;
  const tokens = line.tokens || [];

  if (tokens.length === 0) {
    const n = Math.max(1, cells.length);
    for (let i = 0; i < cells.length; i += 1) {
      cells[i].appearAt = lineStart + (i / n) * (lineEnd - lineStart);
      cells[i].tokenIndex = -1;
    }
    return cells;
  }

  const lowerText = text.toLowerCase();
  let cursor = 0;
  const assigned: boolean[] = new Array(cells.length).fill(false);

  for (let ti = 0; ti < tokens.length; ti += 1) {
    const tk = tokens[ti];
    const needle = (tk.text || '').toLowerCase();
    if (!needle) continue;
    let found = lowerText.indexOf(needle, cursor);
    if (found < 0) found = lowerText.indexOf(needle);
    if (found < 0) continue;
    const len = needle.length;
    const tStart = Number.isFinite(tk.start) ? tk.start : lineStart;
    const tEndRaw = Number.isFinite(tk.end) ? tk.end : tStart + 0.2;
    const tEnd = Math.max(tStart + 0.08, tEndRaw);
    for (let k = 0; k < len && found + k < cells.length; k += 1) {
      const idx = found + k;
      if (assigned[idx]) continue;
      cells[idx].tokenIndex = ti;
      cells[idx].appearAt = tStart + (k / Math.max(1, len)) * (tEnd - tStart);
      assigned[idx] = true;
    }
    cursor = found + len;
  }

  // Unmatched cells (punctuation, comment prefix...) follow the nearest word
  let lastTokenIndex = -1;
  let lastAppear = lineStart;
  for (let i = 0; i < cells.length; i += 1) {
    if (assigned[i]) {
      lastTokenIndex = cells[i].tokenIndex;
      lastAppear = cells[i].appearAt;
    } else {
      cells[i].appearAt = Math.max(lineStart, lastAppear);
      cells[i].tokenIndex = lastTokenIndex;
    }
  }
  // punctuation just after a word appears right after that word
  for (let i = cells.length - 1; i >= 0; i -= 1) {
    if (!assigned[i] && cells[i].tokenIndex >= 0) {
      const tk = tokens[cells[i].tokenIndex];
      const tEnd = Math.max(tk.start + 0.08, Number.isFinite(tk.end) ? tk.end : tk.start + 0.2);
      cells[i].appearAt = Math.min(cells[i].appearAt + 0.25, tEnd);
      if (cells[i].appearAt < cells[i].appearAt) cells[i].appearAt = tEnd;
    }
  }
  return cells;
}

function findActiveTokenIndex(line: LyricLine | null, t: number): number {
  if (!line || !line.tokens) return -1;
  for (let i = line.tokens.length - 1; i >= 0; i -= 1) {
    const tk = line.tokens[i];
    const s = Number.isFinite(tk.start) ? tk.start : 0;
    const e = Math.max(s + 0.1, Number.isFinite(tk.end) ? tk.end : s + 0.3);
    if (t >= s - 0.02 && t <= e + 0.1) return i;
  }
  return -1;
}

interface TextRow {
  cells: TimedCell[];
  startIdx: number;
}

function layoutCells(
  ctx: CanvasRenderingContext2D,
  cells: TimedCell[],
  fontSize: number,
  maxWidth: number
): {rows: TextRow[]; charW: number} {
  ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
  const charW = Math.max(1, ctx.measureText('M').width);
  const charsPerRow = Math.max(4, Math.floor(maxWidth / charW));
  const rows: TextRow[] = [];
  let rowStart = 0;
  while (rowStart < cells.length) {
    let rowEnd = Math.min(cells.length, rowStart + charsPerRow);
    if (rowEnd < cells.length) {
      let breakAt = -1;
      for (let i = rowEnd - 1; i > rowStart + 1; i -= 1) {
        if (/\s/.test(cells[i].ch)) {
          breakAt = i;
          break;
        }
      }
      if (breakAt > 0) rowEnd = breakAt;
    }
    rows.push({cells: cells.slice(rowStart, rowEnd), startIdx: rowStart});
    rowStart = rowEnd;
  }
  return {rows, charW};
}

function colorToCss(color: WordColor, accent: Rgb, sec: Rgb): string {
  if (color === 'accent') return rgba(accent, 1);
  if (color === 'secondary') return rgba(sec, 1);
  if (color === 'comment') return '#c9b26b';
  if (color === 'punct') return '#a9c8ff';
  if (color === 'muted') return '#9a9aa4';
  return '#ffffff';
}

/**
 * Draws a timed code block (typewriter via per-word timings).
 * The word currently being sung is highlighted in the accent colour with strong glow.
 */
function drawTimedBlock(
  ctx: CanvasRenderingContext2D,
  opts: {
    cells: TimedCell[];
    time: number;
    activeToken: number;
    centerX: number;
    centerY: number;
    fontSize: number;
    maxWidth: number;
    accent: Rgb;
    secondary: Rgb;
    glow: number;
    alpha?: number;
    showCursor?: boolean;
    cursorTag?: string;
    lineNumbers?: {value: number; leftX: number; color: string};
  }
): {rows: TextRow[]; charW: number; totalRows: number; lineH: number; leftX: number; topY: number; visibleCount: number} {
  const {cells, time, activeToken, fontSize, maxWidth, accent, secondary, glow} = opts;
  const visible: TimedCell[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i].appearAt <= time) visible.push(cells[i]);
    else break;
  }
  const {rows, charW} = layoutCells(ctx, visible, fontSize, maxWidth);
  const lineH = Math.round(fontSize * 1.42);
  const totalRows = Math.max(1, rows.length);
  const maxRowCols = Math.max(1, Math.floor(maxWidth / charW));
  const leftX = opts.centerX - (Math.min(Math.max(visible.length, 1), maxRowCols) * charW) / 2;
  const topY = opts.centerY - (totalRows * lineH) / 2 + fontSize;
  const alpha = opts.alpha ?? 1;

  ctx.save();
  ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  let cursorX = leftX;
  let cursorY = topY;

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const y = topY + r * lineH;
    // group consecutive cells that share the same final css colour
    let runText = '';
    let runColor = '';
    let runActive = false;
    const flush = () => {
      if (!runText) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = runColor;
      if (runActive || runColor === rgba(accent, 1) || runColor === rgba(secondary, 1)) {
        ctx.shadowColor = runColor;
        ctx.shadowBlur = runActive ? glow * 1.6 : glow * 0.8;
      }
      ctx.fillText(runText, cursorX - runText.length * charW, y);
      ctx.restore();
      runText = '';
      runActive = false;
    };

    let x = leftX;
    for (let c = 0; c < row.cells.length; c += 1) {
      const cell = row.cells[c];
      const isActive = activeToken >= 0 && cell.tokenIndex === activeToken && cell.color !== 'muted' && cell.color !== 'punct';
      const css = isActive ? '#ffffff' : colorToCss(cell.color, accent, secondary);
      // active word: sung word glows in the accent colour
      if (isActive) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = rgba(accent, 1);
        ctx.shadowColor = rgba(accent, 1);
        ctx.shadowBlur = glow * 2.2;
        ctx.fillText(cell.ch, x, y);
        ctx.restore();
      } else if (css === runColor && runColor !== '') {
        runText += cell.ch;
      } else {
        flush();
        runColor = css;
        runText = cell.ch;
        ctx.fillStyle = runColor;
      }
      x += charW;
      cursorX = x;
      cursorY = y;
    }
    flush();
  }
  // chromatic aberration accent layer for active/first row cells (subtle, cheap)
  ctx.restore();

  if (opts.lineNumbers) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.5;
    ctx.font = `500 ${Math.round(fontSize * 0.42)}px ${MONO_FONT}`;
    ctx.fillStyle = opts.lineNumbers.color;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(opts.lineNumbers.value), opts.lineNumbers.leftX, topY + fontSize * 0.1);
    ctx.restore();
  }

  if (opts.showCursor) {
    const typing = visible.length < cells.length;
    const blink = typing || Math.floor(time * 2.2) % 2 === 0;
    if (blink) {
      ctx.save();
      ctx.fillStyle = rgba(accent, 0.97);
      ctx.shadowColor = rgba(accent, 0.95);
      ctx.shadowBlur = glow * 0.8;
      const cw = Math.max(3, charW * 0.62);
      const chH = fontSize * 0.98;
      ctx.fillRect(cursorX + charW * 0.06, cursorY - chH * 0.86, cw, chH);
      if (opts.cursorTag) {
        ctx.shadowBlur = 0;
        const tagFs = Math.max(10, fontSize * 0.22);
        ctx.font = `700 ${Math.round(tagFs)}px ${MONO_FONT}`;
        const tw = ctx.measureText(opts.cursorTag).width + tagFs * 0.9;
        const th = tagFs * 1.55;
        const tx = cursorX + charW * 0.06 + cw / 2 - tw / 2;
        const ty = cursorY - chH * 0.86 - th - tagFs * 0.25;
        roundRectPath(ctx, tx, ty, tw, th, th * 0.38);
        ctx.fillStyle = rgba(accent, 0.96);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(opts.cursorTag, tx + tw / 2, ty + th * 0.54);
      }
      ctx.restore();
    }
  }

  return {rows, charW, totalRows, lineH, leftX, topY, visibleCount: visible.length};
}

function getWordBoxes(
  rows: TextRow[],
  charW: number,
  leftX: number,
  topY: number,
  lineH: number
): Array<{word: string; x: number; y: number; w: number; tokenIndex: number}> {
  const boxes: Array<{word: string; x: number; y: number; w: number; tokenIndex: number}> = [];
  for (let r = 0; r < rows.length; r += 1) {
    let col = 0;
    let startCol = -1;
    let word = '';
    let tokenIndex = -1;
    const push = () => {
      if (word) {
        boxes.push({word, x: leftX + startCol * charW, y: topY + r * lineH, w: word.length * charW, tokenIndex});
      }
      word = '';
      startCol = -1;
    };
    for (const cell of rows[r].cells) {
      if (/\s/.test(cell.ch)) {
        push();
      } else {
        if (!word) {
          startCol = col;
          tokenIndex = cell.tokenIndex;
        }
        word += cell.ch;
      }
      col += 1;
    }
    push();
  }
  return boxes;
}

// ---------- media background ----------

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  el: HTMLImageElement | HTMLVideoElement,
  w: number,
  h: number,
  zoom: number,
  alpha: number
): boolean {
  const nw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const nh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!nw || !nh) return false;
  const scale = Math.max(w / nw, h / nh) * zoom;
  const dw = nw * scale;
  const dh = nh * scale;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  try {
    ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } catch {
    ctx.restore();
    return false;
  }
  ctx.restore();
  return true;
}

function drawSceneBackground(
  p: CodeTemplateFrameParams,
  opts: {darkness: number; glow?: Rgb; glowStrength?: number; baseColor?: string}
): boolean {
  const {ctx, width: w, height: h, time: t, duration} = p;
  const gallery = (p.gallery || []).filter(Boolean) as HTMLImageElement[];
  let drawn = false;

  if (gallery.length > 0) {
    const segLen = Math.max(1.4, duration / gallery.length);
    const idx = Math.floor(t / segLen) % gallery.length;
    const local = (t % segLen) / segLen;
    const zoom = 1.05 + 0.1 * local;
    drawn = drawCoverMedia(ctx, gallery[idx], w, h, zoom, 1) || drawn;
    const fadeFrac = Math.min(0.22, 0.7 / segLen);
    if (local < fadeFrac) {
      const prev = gallery[(idx - 1 + gallery.length) % gallery.length];
      drawCoverMedia(ctx, prev, w, h, 1.15, 1 - local / fadeFrac);
    }
  }
  if (!drawn && p.bgVideo) {
    drawn = drawCoverMedia(ctx, p.bgVideo, w, h, 1.03 + 0.035 * Math.sin(t * 0.2), 1);
  }
  if (!drawn && p.bgImage) {
    const zoom = 1.04 + 0.07 * (0.5 + 0.5 * Math.sin(t * 0.09 + 0.4));
    drawn = drawCoverMedia(ctx, p.bgImage, w, h, zoom, 1);
  }

  if (drawn) {
    ctx.fillStyle = `rgba(4, 4, 5, ${clamp(opts.darkness, 0.25, 0.92).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = opts.baseColor || '#050505';
    ctx.fillRect(0, 0, w, h);
  }
  if (opts.glow) {
    const g = ctx.createRadialGradient(w / 2, h * 0.47, 0, w / 2, h * 0.47, Math.max(w, h) * 0.62);
    g.addColorStop(0, rgba(opts.glow, opts.glowStrength ?? 0.12));
    g.addColorStop(0.55, rgba(opts.glow, (opts.glowStrength ?? 0.12) * 0.3));
    g.addColorStop(1, rgba(opts.glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  return drawn;
}

// ---------- fx ----------

let grainTile: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const g = c.getContext('2d');
  if (g) {
    const img = g.createImageData(c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.floor(Math.random() * 255);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 42;
    }
    g.putImageData(img, 0, 0);
  }
  grainTile = c;
  return c;
}

function drawGrain(ctx: CanvasRenderingContext2D, w: number, h: number, time: number, strength: number): void {
  const alpha = clamp(strength, 0, 1) * 0.55;
  if (alpha <= 0.01) return;
  const tile = getGrainTile();
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const ox = Math.floor(hash01(Math.floor(time * 24)) * 160);
  const oy = Math.floor(hash01(Math.floor(time * 24) + 7) * 160);
  ctx.translate(-ox, -oy);
  ctx.fillStyle = pattern;
  ctx.fillRect(ox, oy, w, h);
  ctx.restore();
}

function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength = 0.78): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.26, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawStars(ctx: CanvasRenderingContext2D, w: number, h: number, time: number): void {
  ctx.save();
  const count = 46;
  for (let i = 0; i < count; i += 1) {
    const x = hash01(i * 3.7) * w;
    const y = hash01(i * 7.3 + 1) * h * 0.85;
    const r = 0.7 + hash01(i * 1.9 + 2) * 1.7;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * (0.4 + hash01(i) * 0.8) + i));
    ctx.globalAlpha = 0.22 * tw;
    ctx.fillStyle = '#dfe7ff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const BG_CODE_SNIPPETS = [
  'while (i.holdOn) { ... }',
  'how.canWe.goBack(toBeingFriends);',
  'const memory = load("2017");',
  'if (you.stay) return true;',
  'await heart.save();',
  '// friends since forever.',
  'for (let day = 0; day < 2983; day++)',
  'try { forget(you); } catch (e) {}',
];

function drawFallingCode(ctx: CanvasRenderingContext2D, w: number, h: number, time: number, alpha: number): void {
  if (alpha <= 0.004) return;
  const cols = Math.max(5, Math.min(10, Math.floor(w / 150)));
  ctx.save();
  ctx.font = `500 ${Math.round(w * 0.021)}px ${MONO_FONT}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  for (let c = 0; c < cols; c += 1) {
    const seed = c * 13.7;
    const speed = 14 + hash01(seed) * 26;
    const colX = ((c + 0.25) / cols) * w + (hash01(seed + 3) - 0.5) * w * 0.04;
    const span = h + 240;
    for (let k = 0; k < 3; k += 1) {
      const y = (((time * speed + k * 220 + hash01(seed + k) * 400) % span) + span) % span - 120;
      const text = BG_CODE_SNIPPETS[Math.floor(hash01(seed + k * 5 + 1) * BG_CODE_SNIPPETS.length)];
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
      ctx.fillText(text.slice(0, 22), colX, y);
    }
  }
  ctx.restore();
}

let snapCanvas: HTMLCanvasElement | null = null;
let tintCanvas: HTMLCanvasElement | null = null;

function ensureCanvasPair(w: number, h: number): void {
  if (!snapCanvas) snapCanvas = document.createElement('canvas');
  if (!tintCanvas) tintCanvas = document.createElement('canvas');
  if (snapCanvas.width !== w || snapCanvas.height !== h) {
    snapCanvas.width = w;
    snapCanvas.height = h;
  }
  if (tintCanvas.width !== w || tintCanvas.height !== h) {
    tintCanvas.width = w;
    tintCanvas.height = h;
  }
}

function applyGlitch(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  strength: number
): void {
  ensureCanvasPair(w, h);
  if (!snapCanvas || !tintCanvas) return;
  const snapEl: HTMLCanvasElement = snapCanvas;
  const tintEl: HTMLCanvasElement = tintCanvas;
  const snap = snapEl.getContext('2d');
  const tint = tintEl.getContext('2d');
  if (!snap || !tint) return;
  snap.clearRect(0, 0, w, h);
  snap.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, w, h);

  const frame = Math.floor(time * 30);
  const dx = (2 + hash01(frame) * 5) * w * 0.006 * (0.6 + strength);

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(snapEl, -w * 0.008, -h * 0.006, w * 1.016, h * 1.012);

  const drawTinted = (color: string, offsetX: number) => {
    tint.clearRect(0, 0, w, h);
    tint.globalCompositeOperation = 'source-over';
    tint.drawImage(snapEl, 0, 0);
    tint.globalCompositeOperation = 'multiply';
    tint.fillStyle = color;
    tint.fillRect(0, 0, w, h);
    tint.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.55;
    ctx.drawImage(tintEl, offsetX, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
  drawTinted('#ff2b3d', dx);
  drawTinted('#00e5ff', -dx);

  const slices = 3;
  for (let i = 0; i < slices; i += 1) {
    const sy = Math.floor(hash01(frame * 3 + i) * h);
    const sh = Math.max(8, Math.floor((0.02 + hash01(frame + i * 9) * 0.05) * h));
    const shift = (hash01(frame * 7 + i) - 0.5) * w * 0.12 * (0.5 + strength);
    ctx.drawImage(snapEl, 0, sy, w, sh, shift, sy, w, sh);
  }
  ctx.fillStyle = `rgba(255,255,255,${(0.025 + hash01(frame * 11) * 0.04).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function glitchActive(time: number, period: number, length: number): boolean {
  if (period <= 0) return false;
  const phase = ((time % period) + period) % period;
  return phase < length;
}

function applyCamera(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, amount: number): void {
  const zoom = 1 + 0.032 * amount * Math.sin(t * 0.33);
  const roll = 0.02 * amount * Math.sin(t * 0.21 + 0.6);
  const skew = 0.014 * amount * Math.sin(t * 0.17 + 1.2);
  const dx = Math.sin(t * 0.19) * w * 0.014 * amount;
  const dy = Math.cos(t * 0.23) * h * 0.009 * amount;
  ctx.translate(w / 2 + dx, h / 2 + dy);
  ctx.rotate(roll);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-w / 2, -h / 2);
}

function findActiveLine(lines: LyricLine[], t: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (t >= lines[i].start - 0.12) idx = i;
    else break;
  }
  return idx;
}

function drawTagPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  bg: string,
  fg: string,
  fontSize: number,
  alpha: number
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${Math.round(fontSize)}px ${MONO_FONT}`;
  const textW = ctx.measureText(label).width;
  const padX = fontSize * 0.55;
  const hgt = fontSize * 1.5;
  const wid = textW + padX * 2;
  roundRectPath(ctx, x - wid / 2, y - hgt / 2, wid, hgt, hgt / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + fontSize * 0.05);
  ctx.restore();
}

function drawLockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: Rgb, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = rgba(color, 1);
  ctx.fillStyle = rgba(color, 1);
  ctx.lineWidth = Math.max(1.5, size * 0.16);
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.15, size * 0.3, Math.PI, 0);
  ctx.stroke();
  roundRectPath(ctx, cx - size * 0.42, cy - size * 0.05, size * 0.84, size * 0.62, size * 0.14);
  ctx.fill();
  ctx.restore();
}

function drawMetaChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  fontSize: number,
  accent: Rgb,
  alpha: number
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${Math.round(fontSize)}px ${MONO_FONT}`;
  const maxW = ctx.measureText(text).width;
  const padX = fontSize * 0.7;
  const hgt = fontSize * 2;
  roundRectPath(ctx, x, y, maxW + padX * 2, hgt, fontSize * 0.7);
  ctx.fillStyle = 'rgba(8,8,10,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = rgba(accent, 0.95);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + hgt * 0.54);
  ctx.restore();
}

function drawWavyUnderline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  color: string,
  alpha: number
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, fontSize * 0.045);
  ctx.beginPath();
  const amp = fontSize * 0.06;
  const waveLen = fontSize * 0.28;
  for (let px = 0; px <= width; px += 2) {
    const py = y + Math.sin((px / waveLen) * Math.PI * 2) * amp;
    if (px === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x + px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function fadeToBlack(ctx: CanvasRenderingContext2D, w: number, h: number, duration: number, t: number): void {
  const remain = duration - t;
  if (remain < 0.7) {
    const a = clamp(1 - remain / 0.7, 0, 1);
    ctx.fillStyle = `rgba(0,0,0,${a.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
}

// ============================================================
// 《KOD-SHE'R》 — slow (poetic) mode
// ============================================================

function renderKodSherSlow(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.7, 1.4);
  const glow = Math.max(0, minDim * 0.045 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);
  const audioDriven = lines.length > 0 && lines.some((l) => l.rawText || l.tokens.length > 0);
  void audioDriven;

  // Background (AI gallery / photo / video or dark)
  const hasMedia = drawSceneBackground(p, {
    darkness: settings.bgDarkness ?? 0.62,
    glow: accent,
    glowStrength: 0.1,
  });
  if (!hasMedia) drawFallingCode(ctx, w, h, t, 0.04);
  drawVignette(ctx, w, h, 0.68);

  ctx.save();
  applyCamera(ctx, w, h, t, 1);

  const activeIdx = findActiveLine(lines, t);
  const preRoll = activeIdx < 0 && isPreRoll(lines, t);
  const activeLine = activeIdx >= 0 ? lines[activeIdx] : preRoll ? lines[0] : null;
  const fontSize = Math.min(w * 0.084, minDim * 0.11) * fontScale;
  const maxWidth = w * 0.84;

  // Previous lines scrolling up (dim, blurred)
  for (let k = 3; k >= 1; k -= 1) {
    const idx = activeIdx - k;
    if (idx < 0) continue;
    const line = lines[idx];
    const text = getLineText(line);
    if (!text) continue;
    const cells = applyTimings(buildCells(text), line, text);
    const fs = fontSize * (0.52 - k * 0.04);
    ctx.save();
    ctx.filter = `blur(${Math.round(fontSize * 0.05 * k)}px)`;
    ctx.globalAlpha = clamp(0.34 - k * 0.07, 0.08, 0.38);
    drawTimedBlock(ctx, {
      cells,
      time: 999999,
      activeToken: -1,
      centerX: w / 2,
      centerY: h * 0.44 - fontSize * 1.25 * (k + 0.4),
      fontSize: fs,
      maxWidth,
      accent,
      secondary,
      glow: 0,
    });
    ctx.restore();
  }

  // Active line
  if (activeLine) {
    const text = getLineText(activeLine);
    const cells = preRoll
      ? applyPreRollTimings(buildCells(text), t, activeLine.start)
      : applyTimings(buildCells(text), activeLine, text);
    const activeToken = preRoll ? -1 : findActiveTokenIndex(activeLine, t);
    const box = drawTimedBlock(ctx, {
      cells,
      time: t,
      activeToken,
      centerX: w / 2,
      centerY: h * 0.45,
      fontSize,
      maxWidth,
      accent,
      secondary,
      glow,
      showCursor: true,
      lineNumbers: settings.showLineNumbers
        ? {value: (activeIdx >= 0 ? activeIdx : 0) + 1, leftX: w * 0.075, color: '#8a8a96'}
        : undefined,
    });

    const lineDone = !preRoll && cells.length > 0 && t > (cells[cells.length - 1].appearAt || 0) + 0.15;
    if (lineDone && box.totalRows > 0) {
      const boxes = getWordBoxes(box.rows, box.charW, box.leftX, box.topY, box.lineH);
      const seed = hashStr(text);
      const pop = easeOutCubic(clamp((t - activeLine.end + 0.35) / 0.35, 0, 1));
      if (pop > 0.02) {
        let tagUsed = 0;
        let lockUsed = false;
        for (let i = 0; i < boxes.length && tagUsed < 2; i += 1) {
          const b = boxes[i];
          const word = b.word.replace(/[^\p{L}\p{N}@#_]/gu, '');
          if (word.length < 2) continue;
          const lower = word.toLowerCase();
          const isPronoun = lower === 'you' || lower === 'me' || lower === 'i' || lower === 'we' || lower === 'us';
          if (!isPronoun && hashStr(word + seed) % 13 !== 0) continue;
          const tag = isPronoun
            ? lower === 'you' ? 'you' : lower === 'we' || lower === 'us' ? 'us' : 'me'
            : TAG_TEXTS[hashStr(word) % TAG_TEXTS.length];
          const useAccent = tagUsed === 0 || tag === 'me' || tag === 'you';
          const pillX = b.x + b.w / 2;
          const pillY = b.y - fontSize * 0.95 - pop * fontSize * 0.1;
          ctx.save();
          ctx.globalAlpha = pop * 0.8;
          ctx.strokeStyle = rgba(secondary, 0.9);
          ctx.lineWidth = Math.max(1.2, fontSize * 0.022);
          ctx.beginPath();
          ctx.moveTo(pillX, pillY + fontSize * 0.42);
          ctx.lineTo(b.x + b.w / 2, b.y - fontSize * 0.12);
          ctx.stroke();
          ctx.restore();
          drawTagPill(
            ctx,
            pillX,
            pillY,
            tag,
            useAccent ? rgba(accent, 0.95) : rgba(secondary, 0.95),
            useAccent ? '#ffffff' : '#0b0b0d',
            Math.max(11, fontSize * 0.225),
            pop
          );
          tagUsed += 1;
        }
        for (let i = 0; i < boxes.length && !lockUsed; i += 1) {
          const b = boxes[i];
          if (b.word.length < 3) continue;
          if (hashStr(b.word + seed + 'lock') % 6 === 0) {
            drawLockIcon(ctx, b.x + b.w / 2, b.y + fontSize * 0.4, Math.max(11, fontSize * 0.22), secondary, pop * 0.9);
            lockUsed = true;
          }
        }
      }
    }

    // metadata chip (subtle)
    const chipFs = Math.max(10, fontSize * 0.18);
    const seed = hashStr(text);
    const chipY = box.topY + box.totalRows * box.lineH + fontSize * 0.34;
    const chipAlpha = easeOutCubic(clamp((t - activeLine.start - 0.3) / 0.5, 0, 1)) * 0.9;
    if (chipAlpha > 0.02) {
      const hexA = (seed % 0xffff).toString(16).padStart(4, '0');
      const year = 2016 + (seed % 6);
      const days = 1000 + (seed % 2400);
      drawMetaChip(ctx, w * 0.09, chipY, `${hexA}·${year} ${CHIP_TEXTS[seed % CHIP_TEXTS.length]}`, chipFs, accent, chipAlpha);
      const daysStr = `${(days / 1000).toFixed(1)},${String(days % 1000).padStart(3, '0')} days`;
      drawMetaChip(ctx, w * 0.09 + w * 0.34, chipY, daysStr, chipFs, secondary, chipAlpha * 0.9);
    }
  } else if (t < 1.8) {
    ctx.save();
    ctx.globalAlpha = Math.floor(t * 2.2) % 2 === 0 ? 0.9 : 0.15;
    ctx.fillStyle = rgba(accent, 1);
    ctx.shadowColor = rgba(accent, 1);
    ctx.shadowBlur = glow;
    ctx.fillRect(w / 2 - fontSize * 0.3, h * 0.45 - fontSize * 0.5, fontSize * 0.55, fontSize);
    ctx.restore();
  }

  ctx.restore();

  const sinceEnd = duration - t;
  const accelStart = duration - 8;
  const period = t >= accelStart ? lerp(1.9, 1.0, glitchI) : lerp(11, 4.5, glitchI);
  if (t > 0.6 && t < duration - 1 && glitchActive(t, period, 0.14 + glitchI * 0.1)) {
    applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.7);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
  void sinceEnd;
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================
// 《KOD-SHE'R》 — fast (kinetic) mode
// ============================================================

function collectWords(lines: LyricLine[]): string[] {
  const words: string[] = [];
  for (const line of lines) {
    const text = getLineText(line).replace(/^\/\/\s*/, '');
    for (const part of text.split(/\s+/)) {
      const clean = part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (clean.length >= 3) words.push(clean);
    }
  }
  if (words.length === 0) words.push('you', 'try', 'push', 'why would i do it');
  return words;
}

function drawBigWord(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  word: string,
  local: number,
  accent: Rgb,
  secondary: Rgb,
  fontScale: number,
  isSecondary: boolean
): void {
  const dur = 0.95;
  const p = clamp(local / dur, 0, 1);
  const inP = easeOutCubic(clamp(p / 0.35, 0, 1));
  const outP = easeInOut(clamp((p - 0.72) / 0.28, 0, 1));
  const scale = lerp(2.4, 1, inP) * lerp(1, 0.84, outP);
  const alpha = inP * (1 - outP);
  const fontSize = Math.min(w * 0.24, h * 0.15) * fontScale * clamp(1.4 - word.length * 0.05, 0.42, 1.25);
  const blur = (1 - inP) * 22 + outP * 10;

  ctx.save();
  ctx.translate(w / 2, h * 0.45);
  ctx.scale(scale, scale);
  ctx.rotate(Math.sin(p * 6 + word.length) * 0.025);
  ctx.globalAlpha = alpha;
  if (blur > 0.5) ctx.filter = `blur(${blur.toFixed(1)}px)`;
  ctx.font = `800 ${Math.round(fontSize)}px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // dark halo for readability over photos
  ctx.lineWidth = fontSize * 0.08;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.strokeText(word, 0, 0);
  ctx.fillStyle = isSecondary ? rgba(secondary, 1) : '#ffffff';
  ctx.shadowColor = isSecondary ? rgba(secondary, 0.95) : rgba(accent, 0.95);
  ctx.shadowBlur = fontSize * 0.3;
  ctx.fillText(word, 0, 0);
  ctx.restore();
}

function drawLoginWindow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  alpha: number
): void {
  const winW = w * 0.46;
  const winH = winW * 0.76;
  const x = w * 0.72 + Math.sin(t * 0.7) * w * 0.04;
  const y = h * 0.3 + Math.cos(t * 0.6) * h * 0.02;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(-0.14 + Math.sin(t * 0.9) * 0.12);
  ctx.transform(1, 0, Math.sin(t * 0.5) * 0.22, 1, 0, 0);
  ctx.scale(1 + Math.sin(t * 0.8) * 0.04, 1 + Math.sin(t * 0.8) * 0.04);

  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.055);
  ctx.fillStyle = 'rgba(250,250,252,0.94)';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 34;
  ctx.fill();
  ctx.shadowBlur = 0;

  const padX = winW * 0.08;
  const fieldH = winH * 0.17;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(winW * 0.075)}px ${SANS_FONT}`;
  ctx.fillStyle = '#14141a';
  ctx.fillText('Sign in', -winW / 2 + padX, -winH / 2 + winH * 0.15);

  const field = (label: string, fy: number, focus: boolean) => {
    roundRectPath(ctx, -winW / 2 + padX, fy, winW - padX * 2, fieldH, fieldH * 0.26);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = focus ? '#2b7fff' : 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1.5, winW * 0.009);
    ctx.stroke();
    ctx.fillStyle = '#3a3a44';
    ctx.font = `600 ${Math.round(winW * 0.062)}px ${SANS_FONT}`;
    ctx.fillText(label, -winW / 2 + padX * 1.6, fy + fieldH * 0.54);
  };
  field('Username', -winH / 2 + winH * 0.28, true);
  field('Password', -winH / 2 + winH * 0.5, false);

  const btnH = fieldH * 0.95;
  const btnY = winH / 2 - winH * 0.2;
  const btnW = (winW - padX * 3) * 0.55;
  roundRectPath(ctx, -winW / 2 + padX, btnY, btnW, btnH, btnH * 0.28);
  ctx.fillStyle = '#22c55e';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(winW * 0.058)}px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Kirish', -winW / 2 + padX + btnW / 2, btnY + btnH * 0.54);

  const btn2W = (winW - padX * 3) * 0.38;
  roundRectPath(ctx, winW / 2 - padX - btn2W, btnY, btn2W, btnH, btnH * 0.28);
  ctx.fillStyle = '#ef4444';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Bekor', winW / 2 - padX - btn2W / 2, btnY + btnH * 0.54);
  ctx.restore();
}

function drawGlitchBand(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  accent: Rgb,
  secondary: Rgb,
  alpha: number
): void {
  const bandY = h * (0.16 + hash01(Math.floor(time * 8)) * 0.68);
  const bandH = h * 0.085;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(5,5,5,0.5)';
  ctx.fillRect(0, bandY, w, bandH);
  ctx.font = `600 ${Math.round(w * 0.026)}px ${MONO_FONT}`;
  ctx.textBaseline = 'top';
  const rows = 6;
  for (let r = 0; r < rows; r += 1) {
    const text = BG_CODE_SNIPPETS[(r + Math.floor(time * 6)) % BG_CODE_SNIPPETS.length];
    const jitter = (hash01(r + Math.floor(time * 20)) - 0.5) * w * 0.08;
    ctx.filter = `blur(${r % 2 === 0 ? 1.4 : 0.3}px)`;
    ctx.fillStyle = r % 3 === 0 ? rgba(accent, 0.8) : r % 3 === 1 ? 'rgba(255,255,255,0.7)' : rgba(secondary, 0.75);
    ctx.fillText(text, (r % 2) * w * 0.12 + jitter - w * 0.04, bandY + (r / rows) * bandH);
  }
  ctx.restore();
}

function drawTunnelScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tLocal: number,
  settings: VisualSettings,
  accent: Rgb,
  secondary: Rgb,
  lines: LyricLine[],
  time: number
): void {
  const cx = w / 2;
  const cy = h * 0.46;
  ctx.fillStyle = '#020203';
  ctx.fillRect(0, 0, w, h);

  const colors = ['#39ff88', '#ff2bd6', '#ffd23f'];
  const layers = 15;
  const vanish = Math.min(w, h) * 0.05;
  const maxSpanX = w * 0.62;
  const maxSpanY = h * 0.55;

  ctx.save();
  ctx.lineWidth = Math.max(1.2, w * 0.0016);
  for (let i = 0; i < layers; i += 1) {
    const z = ((i / layers) + tLocal * 0.55) % 1;
    const scale = z * z * z;
    const halfW = vanish + maxSpanX * scale;
    const halfH = vanish + maxSpanY * scale;
    const alpha = clamp(0.08 + z * 0.8, 0, 0.85) * (1 - z * 0.4);
    const col = colors[i % colors.length];
    ctx.strokeStyle = col;
    ctx.globalAlpha = alpha;
    ctx.shadowColor = col;
    ctx.shadowBlur = 10 + z * 18;
    ctx.strokeRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);
  }
  ctx.shadowBlur = 8;
  for (let c = 0; c < 4; c += 1) {
    const sx = c === 0 || c === 3 ? -1 : 1;
    const sy = c < 2 ? -1 : 1;
    ctx.strokeStyle = colors[(c + Math.floor(tLocal * 2)) % colors.length];
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(cx + sx * vanish, cy + sy * vanish);
    ctx.lineTo(cx + sx * maxSpanX * 1.25, cy + sy * maxSpanY * 1.25);
    ctx.stroke();
  }
  ctx.restore();

  // flying tiny code snippets
  ctx.save();
  ctx.font = `600 ${Math.round(w * 0.024)}px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i += 1) {
    const seed = i * 9.13;
    const angle = hash01(seed) * Math.PI * 2;
    const cycle = ((tLocal * (0.22 + hash01(seed + 2) * 0.2) + hash01(seed + 4)) % 1);
    const dist = cycle * cycle * Math.max(w, h) * 0.55;
    const px = cx + Math.cos(angle) * dist;
    const py = cy + Math.sin(angle) * dist * 1.2;
    const snippet = BG_CODE_SNIPPETS[i % BG_CODE_SNIPPETS.length].slice(0, 20);
    ctx.globalAlpha = clamp(cycle * 1.3, 0, 1) * 0.4;
    ctx.fillStyle = i % 3 === 0 ? rgba(accent, 0.9) : i % 3 === 1 ? rgba(secondary, 0.85) : 'rgba(255,255,255,0.7)';
    ctx.fillText(snippet, px, py);
  }
  ctx.restore();

  // current lyric line in the centre — always readable
  const activeIdx = findActiveLine(lines, time);
  const line = activeIdx >= 0 ? lines[activeIdx] : lines[0];
  if (line) {
    const text = getLineText(line);
    const cells = applyTimings(buildCells(text), line, text);
    const fs = Math.min(w * 0.085, h * 0.07) * clamp((settings.fontSize || 44) / 44, 0.8, 1.3);
    ctx.save();
    ctx.fillStyle = 'rgba(2,2,3,0.55)';
    ctx.fillRect(w * 0.04, cy - h * 0.16, w * 0.92, h * 0.32);
    ctx.restore();
    drawTimedBlock(ctx, {
      cells,
      time: Math.max(time, line.start),
      activeToken: findActiveTokenIndex(line, time),
      centerX: cx,
      centerY: cy,
      fontSize: fs,
      maxWidth: w * 0.82,
      accent,
      secondary,
      glow: Math.max(0, Math.min(w, h) * 0.05 * (settings.glowIntensity ?? 0.72)),
    });
  }

  drawVignette(ctx, w, h, 0.7);
}

function renderKodSherFast(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.75, 1.35);
  const glow = Math.max(0, minDim * 0.045 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);

  const k = duration / 33;
  const hookEnd = 3 * k;
  const mainEnd = 22 * k;
  const tunnelEnd = Math.min(duration, 29 * k);
  const words = collectWords(lines);

  if (t >= mainEnd && t < tunnelEnd) {
    drawTunnelScene(ctx, w, h, t - mainEnd, settings, accent, secondary, lines, t);
    if (glitchActive(t, lerp(3.6, 1.4, glitchI), 0.12)) {
      applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.6);
    }
    drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
    fadeToBlack(ctx, w, h, duration, t);
    return;
  }

  // Background: AI gallery / photo / video with dark overlay, or dark
  const hasMedia = drawSceneBackground(p, {
    darkness: settings.bgDarkness ?? 0.62,
    glow: accent,
    glowStrength: 0.1,
  });
  if (!hasMedia) {
    drawFallingCode(ctx, w, h, t * 1.5, 0.05);
  } else {
    drawFallingCode(ctx, w, h, t * 1.5, 0.025);
  }
  drawVignette(ctx, w, h, 0.68);

  if (t < hookEnd) {
    const word = words[0] || 'you';
    drawBigWord(ctx, w, h, word, (t / hookEnd) * 0.9, accent, secondary, fontScale, false);
  } else if (t < mainEnd) {
    const local = t - hookEnd;
    const step = 0.92;
    const stepIdx = Math.floor(local / step);
    const stepT = local - stepIdx * step;

    // login window behind text, kept aside so lyrics stay fully readable
    const winStart = hookEnd + (mainEnd - hookEnd) * 0.42;
    const winEnd = hookEnd + (mainEnd - hookEnd) * 0.78;
    if (t >= winStart && t <= winEnd) {
      const a =
        easeOutCubic(clamp((t - winStart) / (k * 1.1), 0, 1)) *
        (1 - easeInOut(clamp((t - (winEnd - k * 0.9)) / (k * 0.9), 0, 1)));
      drawLoginWindow(ctx, w, h, t, clamp(a, 0, 0.95));
    }

    if (stepIdx % 3 === 2) {
      const line = lines[stepIdx % Math.max(1, lines.length)];
      if (line) {
        const text = getLineText(line);
        const cells = applyTimings(buildCells(text), line, text);
        const fs = Math.min(w * 0.078, minDim * 0.1) * fontScale;
        ctx.save();
        applyCamera(ctx, w, h, t, 0.7);
        // readability plate
        ctx.fillStyle = 'rgba(3,3,4,0.5)';
        ctx.fillRect(w * 0.03, h * 0.36, w * 0.94, h * 0.2);
        drawTimedBlock(ctx, {
          cells,
          time: Math.max(t, line.start),
          activeToken: findActiveTokenIndex(line, t),
          centerX: w / 2,
          centerY: h * 0.46,
          fontSize: fs,
          maxWidth: w * 0.86,
          accent,
          secondary,
          glow,
          showCursor: true,
        });
        ctx.restore();
      }
    } else {
      const word = words[(stepIdx * 7 + 3) % words.length];
      drawBigWord(ctx, w, h, word, stepT, accent, secondary, fontScale, stepIdx % 2 === 1);
    }

    if (glitchActive(t, lerp(2.4, 0.9, glitchI), 0.5)) {
      drawGlitchBand(ctx, w, h, t, accent, secondary, 0.85);
    }
  } else {
    // tail after tunnel (if any): last line scene
    const lastLine = lines[lines.length - 1];
    if (lastLine) {
      const text = getLineText(lastLine);
      const cells = applyTimings(buildCells(text), lastLine, text);
      drawTimedBlock(ctx, {
        cells,
        time: 999999,
        activeToken: -1,
        centerX: w / 2,
        centerY: h * 0.45,
        fontSize: Math.min(w * 0.078, minDim * 0.1) * fontScale,
        maxWidth: w * 0.86,
        accent,
        secondary,
        glow,
      });
    }
  }

  if (t > 0.4 && t < duration - 0.8 && glitchActive(t, lerp(3.6, 1.4, glitchI), 0.12)) {
    applyGlitch(ctx, w, h, t, 0.6 + glitchI * 0.8);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================
// 《EDITOR》 — floating 3D code editor window
// ============================================================

function renderEditorTemplate(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.72, 1.35);
  const glow = Math.max(0, minDim * 0.04 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);

  const hasMedia = drawSceneBackground(p, {
    darkness: settings.bgDarkness ?? 0.62,
    glow: accent,
    glowStrength: 0.08,
    baseColor: '#06070c',
  });
  if (!hasMedia) drawFallingCode(ctx, w, h, t, 0.035);
  drawVignette(ctx, w, h, 0.72);

  const winW = w * 0.88;
  const winH = h * 0.58;
  const cx = w / 2;
  const cy = h * 0.47;

  ctx.save();
  ctx.translate(cx, cy);
  const rot = Math.sin(t * 0.45) * 0.075 + Math.sin(t * 0.17) * 0.03;
  const skew = Math.sin(t * 0.33 + 1) * 0.06;
  const scale = 1 + Math.sin(t * 0.28) * 0.035;
  ctx.rotate(rot);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.scale(scale, scale);

  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.035);
  ctx.fillStyle = 'rgba(12, 15, 22, 0.94)';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 60;
  ctx.fill();
  ctx.shadowBlur = 20;
  ctx.shadowColor = rgba(accent, 0.18);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = Math.max(1.2, winW * 0.0022);
  ctx.stroke();
  ctx.shadowBlur = 0;

  const barH = winH * 0.085;
  ctx.save();
  roundRectPath(ctx, -winW / 2, -winH / 2, winW, barH * 2.2, winW * 0.035);
  ctx.clip();
  ctx.fillStyle = 'rgba(18, 22, 32, 0.98)';
  ctx.fillRect(-winW / 2, -winH / 2, winW, barH);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(-winW / 2, -winH / 2 + barH, winW, 1.2);
  const dotR = barH * 0.16;
  const dots = ['#ff5f57', '#febc2e', '#28c840'];
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(-winW / 2 + barH * 0.55 + i * dotR * 3.1, -winH / 2 + barH * 0.5, dotR, 0, Math.PI * 2);
    ctx.fillStyle = dots[i];
    ctx.fill();
  }
  ctx.font = `600 ${Math.round(barH * 0.4)}px ${MONO_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('lyrics.ts', -winW / 2 + barH * 4.4, -winH / 2 + barH * 0.52);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillText('index.ts', -winW / 2 + barH * 9.4, -winH / 2 + barH * 0.52);
  ctx.fillStyle = rgba(accent, 0.9);
  ctx.fillRect(-winW / 2 + barH * 4.2, -winH / 2 + barH * 0.88, barH * 3.2, 2.2);

  const gutterW = winW * 0.075;
  const padTop = barH * 1.55;
  const contentX = -winW / 2 + gutterW + winW * 0.025;
  const fontSize = Math.min(winW * 0.045, winH * 0.09) * fontScale;
  const lineH = fontSize * 1.62;
  const trueActiveIdx = findActiveLine(lines, t);
  const preRoll = trueActiveIdx < 0 && isPreRoll(lines, t);
  const activeIdx = trueActiveIdx >= 0 ? trueActiveIdx : preRoll ? 0 : -1;
  const visibleAbove = 3;
  const floorIdx = Math.max(0, activeIdx - visibleAbove);

  ctx.save();
  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.035);
  ctx.clip();

  // header bar
  ctx.fillStyle = 'rgba(12, 15, 22, 0.94)';
  ctx.fillRect(-winW / 2, -winH / 2, winW, winH);
  ctx.fillStyle = 'rgba(18, 22, 32, 0.98)';
  ctx.fillRect(-winW / 2, -winH / 2, winW, barH);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(-winW / 2, -winH / 2 + barH, winW, 1.2);
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(-winW / 2 + barH * 0.55 + i * dotR * 3.1, -winH / 2 + barH * 0.5, dotR, 0, Math.PI * 2);
    ctx.fillStyle = dots[i];
    ctx.fill();
  }
  ctx.font = `600 ${Math.round(barH * 0.4)}px ${MONO_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('lyrics.ts', -winW / 2 + barH * 4.4, -winH / 2 + barH * 0.52);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fillText('index.ts', -winW / 2 + barH * 9.4, -winH / 2 + barH * 0.52);
  ctx.fillStyle = rgba(accent, 0.9);
  ctx.fillRect(-winW / 2 + barH * 4.2, -winH / 2 + barH * 0.88, barH * 3.2, 2.2);

  let rowY = -winH / 2 + padTop + fontSize;
  for (let i = floorIdx; i <= activeIdx && i < lines.length; i += 1) {
    const line = lines[i];
    const text = getLineText(line);
    const isActive = i === activeIdx;
    const preRollLine = preRoll && i === 0;
    const cells = preRollLine
      ? applyPreRollTimings(buildCells(text), t, line.start)
      : applyTimings(buildCells(text), line, text);
    const lineClock = isActive ? (preRollLine ? t : Math.max(t, line.start)) : 999999;
    const visible = cells.filter((c) => c.appearAt <= lineClock);
    const {rows, charW} = layoutCells(ctx, visible, fontSize, winW - gutterW - winW * 0.07);
    const rowAlpha = isActive ? 1 : clamp(0.45 - (activeIdx - i) * 0.1, 0.14, 0.48);
    ctx.font = `500 ${Math.round(fontSize * 0.72)}px ${MONO_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isActive ? rgba(accent, 0.75) : 'rgba(255,255,255,0.22)';
    ctx.fillText(String(i + 1), -winW / 2 + gutterW, rowY);
    const activeToken = isActive && !preRollLine ? findActiveTokenIndex(line, t) : -1;
    for (let r = 0; r < rows.length; r += 1) {
      let x = contentX;
      for (const cell of rows[r].cells) {
        const isAct = activeToken >= 0 && cell.tokenIndex === activeToken && cell.color !== 'muted' && cell.color !== 'punct';
        ctx.save();
        ctx.globalAlpha = rowAlpha;
        ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        if (isAct) {
          ctx.fillStyle = rgba(accent, 1);
          ctx.shadowColor = rgba(accent, 0.95);
          ctx.shadowBlur = glow * 1.6;
          ctx.fillText(cell.ch, x, rowY + r * lineH);
        } else {
          ctx.fillStyle = colorToCss(cell.color, accent, secondary);
          if (cell.color === 'accent' || cell.color === 'secondary') {
            ctx.shadowColor = ctx.fillStyle;
            ctx.shadowBlur = isActive ? glow * 0.8 : 0;
          }
          ctx.fillText(cell.ch, x, rowY + r * lineH);
        }
        ctx.restore();
        x += charW;
      }
      if (isActive && r === rows.length - 1) {
        const typing = visible.length < cells.length;
        if (typing || Math.floor(t * 2) % 2 === 0) {
          ctx.save();
          ctx.fillStyle = rgba(accent, 0.95);
          ctx.shadowColor = rgba(accent, 0.9);
          ctx.shadowBlur = glow * 0.5;
          ctx.fillRect(x + 1, rowY + r * lineH - fontSize * 0.86, Math.max(2.5, charW * 0.55), fontSize * 0.98);
          ctx.restore();
        }
      }
    }
    rowY += rows.length * lineH;
    if (rowY > winH / 2 - barH) break;
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(-winW / 2, winH / 2 - barH * 0.72, winW, barH * 0.72);
  ctx.font = `500 ${Math.round(barH * 0.34)}px ${MONO_FONT}`;
  ctx.fillStyle = rgba(accent, 0.85);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('main*', -winW / 2 + barH * 0.6, winH / 2 - barH * 0.36);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.textAlign = 'right';
  ctx.fillText('UTF-8 · TypeScript', winW / 2 - barH * 0.6, winH / 2 - barH * 0.36);

  ctx.restore();

  if (activeIdx >= 0) {
    const sinceLine = t - lines[activeIdx].start;
    if (sinceLine >= 0 && sinceLine < 0.12 && glitchI > 0.05) {
      applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.6);
    }
  }
  if (t > 1 && t < duration - 0.8 && glitchActive(t, lerp(9, 4, glitchI), 0.13)) {
    applyGlitch(ctx, w, h, t, 0.4 + glitchI * 0.5);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================
// 《NEON TERMINAL》 — CRT terminal
// ============================================================

function drawScanlines(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = '#000000';
  const step = Math.max(3, Math.round(w * 0.004));
  for (let y = 0; y < h; y += step) {
    ctx.fillRect(0, y, w, Math.max(1, step * 0.35));
  }
  ctx.restore();
}

function renderNeonTerminal(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const green: Rgb = {r: 61, g: 255, b: 138};
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.72, 1.3);
  const glow = Math.max(0, minDim * 0.04 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);

  const hasMedia = drawSceneBackground(p, {
    darkness: settings.bgDarkness ?? 0.66,
    glow: green,
    glowStrength: 0.06,
    baseColor: '#020402',
  });
  void hasMedia;
  drawVignette(ctx, w, h, 0.8);

  const fontSize = Math.min(w * 0.062, minDim * 0.085) * fontScale;
  const lineH = fontSize * 1.62;
  const leftX = w * 0.085;
  const topY = h * 0.2;
  const trueNeonIdx = findActiveLine(lines, t);
  const preRoll = trueNeonIdx < 0 && isPreRoll(lines, t);
  const activeIdx = trueNeonIdx >= 0 ? trueNeonIdx : preRoll ? 0 : -1;

  ctx.save();
  applyCamera(ctx, w, h, t, 0.55);

  ctx.font = `600 ${Math.round(fontSize * 0.55)}px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = rgba(green, 0.8);
  ctx.shadowColor = rgba(green, 0.7);
  ctx.shadowBlur = glow * 0.4;
  ctx.fillText('justvideo@studio:~$ ./lyrics --play', leftX, topY - fontSize * 0.9);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(leftX, topY - fontSize * 0.55, w * 0.82, 1.2);

  const visibleCount = 4;
  const startIdx = Math.max(0, activeIdx - (visibleCount - 1));

  for (let i = startIdx; i <= activeIdx && i < lines.length; i += 1) {
    const line = lines[i];
    const row = i - startIdx;
    const y = topY + row * lineH + fontSize;
    const isActive = i === activeIdx;
    const text = getLineText(line);
    const preRollLine = preRoll && i === 0;
    const cells = preRollLine
      ? applyPreRollTimings(buildCells(text), t, line.start)
      : applyTimings(buildCells(text), line, text);
    const activeToken = isActive && !preRollLine ? findActiveTokenIndex(line, t) : -1;
    const alpha = isActive ? 1 : clamp(0.3 - (activeIdx - i) * 0.06, 0.08, 0.3);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${Math.round(fontSize)}px ${MONO_FONT}`;
    ctx.fillStyle = rgba(green, isActive ? 0.95 : 0.55);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (isActive) {
      ctx.shadowColor = rgba(green, 0.8);
      ctx.shadowBlur = glow * 0.45;
    }
    ctx.fillText(line.kind === 'comment' ? '#' : '$', leftX, y);
    ctx.restore();

    const prefixX = leftX + fontSize * 1.05;
    const maxW = w - prefixX - w * 0.07;
    const timeForLine = isActive ? (preRoll && i === 0 ? t : Math.max(t, line.start)) : 999999;
    const visible = cells.filter((c) => c.appearAt <= timeForLine);
    const {rows, charW} = layoutCells(ctx, visible, fontSize, maxW);
    let cursorX = prefixX;
    let cursorY = y;
    for (let r = 0; r < rows.length; r += 1) {
      let x = prefixX;
      for (const cell of rows[r].cells) {
        const isAct = activeToken >= 0 && cell.tokenIndex === activeToken && cell.color !== 'muted' && cell.color !== 'punct';
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        if (isAct) {
          ctx.fillStyle = rgba(accent, 1);
          ctx.shadowColor = rgba(accent, 0.95);
          ctx.shadowBlur = glow * 1.5;
        } else {
          ctx.fillStyle = colorToCss(cell.color, accent, secondary);
          if (cell.color === 'accent' || cell.color === 'secondary') {
            ctx.shadowColor = ctx.fillStyle;
            ctx.shadowBlur = isActive ? glow * 0.7 : 0;
          }
        }
        ctx.fillText(cell.ch, x, y + r * lineH);
        ctx.restore();
        x += charW;
        cursorX = x;
        cursorY = y + r * lineH;
      }
    }
    if (isActive) {
      const typing = visible.length < cells.length;
      if (typing || Math.floor(t * 2) % 2 === 0) {
        ctx.save();
        ctx.fillStyle = rgba(green, 0.95);
        ctx.shadowColor = rgba(green, 0.9);
        ctx.shadowBlur = glow * 0.5;
        ctx.fillRect(cursorX + 1, cursorY - fontSize * 0.85, Math.max(3, charW * 0.6), fontSize * 0.98);
        ctx.restore();
      }
    }
  }
  ctx.restore();

  if (t > 0.6 && t < duration - 0.8 && glitchActive(t, lerp(7.5, 3.2, glitchI), 0.14)) {
    applyGlitch(ctx, w, h, t, 0.55 + glitchI * 0.7);
  }

  drawScanlines(ctx, w, h);
  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================
// 《REAL CODE》 — real VS Code style editor with true code tokens
// ============================================================

function renderRealCodeTemplate(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const bright = hexToRgb(settings.argColor, {r: 255, g: 211, b: 61});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.72, 1.35);
  const glow = Math.max(0, minDim * 0.045 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);
  const darkness = clamp(settings.bgDarkness ?? 0.6, 0.3, 0.88);

  const hasMedia = drawSceneBackground(p, {darkness});
  if (!hasMedia) {
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, w, h);
    drawStars(ctx, w, h, t);
  } else {
    drawStars(ctx, w, h, t * 0.6);
    drawFallingCode(ctx, w, h, t, 0.025);
  }
  drawVignette(ctx, w, h, 0.7);

  // camera: slow zoom in, slight roll + 3D perspective
  ctx.save();
  ctx.translate(w / 2, h / 2);
  const zoom = 1.0 + 0.05 * clamp(t / Math.max(4, duration), 0, 1);
  const roll = 0.012 * Math.sin(t * 0.28 + 0.4);
  const skew = 0.01 * Math.sin(t * 0.2 + 1);
  ctx.rotate(roll);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.scale(zoom, zoom);
  ctx.translate(-w / 2, -h / 2);

  // tiny file name bar on top
  const fileName = (p.fileName || '2021-2025.js').replace(/[^\w.\-]/g, '_').slice(0, 40) || '2021-2025.js';
  const hash = hashStr(fileName + (lines[0]?.rawText || '')).toString(16).slice(0, 4).padStart(4, '0');
  const topFs = Math.max(11, w * 0.026);
  ctx.save();
  ctx.font = `500 ${Math.round(topFs)}px ${MONO_FONT}`;
  ctx.fillStyle = 'rgba(210,210,220,0.5)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${hash}...${fileName}`, w * 0.07, h * 0.055);
  ctx.fillStyle = 'rgba(210,210,220,0.3)';
  ctx.textAlign = 'right';
  ctx.fillText(settings.codeLang === 'py' ? 'Python' : 'JavaScript', w * 0.93, h * 0.055);
  ctx.restore();

  const trueRealIdx = findActiveLine(lines, t);
  const preRoll = trueRealIdx < 0 && isPreRoll(lines, t);
  const activeIdx = trueRealIdx >= 0 ? trueRealIdx : preRoll ? 0 : -1;
  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const fontSize = Math.min(w * 0.074, minDim * 0.095) * fontScale;
  const maxWidth = w * 0.86;
  const leftGutter = w * 0.075;

  // Previous lines above the current line, dim grey-white
  const prevLines: LyricLine[] = [];
  for (let k = 2; k >= 1; k -= 1) {
    const idx = activeIdx - k;
    if (idx >= 0) prevLines.push(lines[idx]);
  }
  let stackBottom = h * 0.46 - fontSize * 1.5;
  for (const line of prevLines) {
    const text = getLineText(line);
    if (!text) continue;
    const cells = applyTimings(buildRealCodeCells(text), line, text);
    ctx.save();
    ctx.globalAlpha = 0.4;
    drawTimedBlock(ctx, {
      cells,
      time: 999999,
      activeToken: -1,
      centerX: w / 2,
      centerY: stackBottom - fontSize * 0.75,
      fontSize: fontSize * 0.62,
      maxWidth,
      accent,
      secondary: bright,
      glow: 0,
    });
    ctx.restore();
    stackBottom -= fontSize * 1.05;
  }

  if (activeLine) {
    const text = getLineText(activeLine);
    const cells = preRoll
      ? applyPreRollTimings(buildRealCodeCells(text), t, activeLine.start)
      : applyTimings(buildRealCodeCells(text), activeLine, text);
    const activeToken = preRoll ? -1 : findActiveTokenIndex(activeLine, t);
    const box = drawTimedBlock(ctx, {
      cells,
      time: preRoll ? t : Math.max(t, activeLine.start),
      activeToken,
      centerX: w / 2,
      centerY: h * 0.45,
      fontSize,
      maxWidth,
      accent,
      secondary: bright,
      glow,
      showCursor: true,
      cursorTag: 'me',
      lineNumbers: {value: activeIdx + 1, leftX: leftGutter, color: '#8a8a96'},
    });

    // error squiggle (red) + occasional warning squiggle (yellow) under words
    const boxes = getWordBoxes(box.rows, box.charW, box.leftX, box.topY, box.lineH);
    const seed = hashStr(text);
    let errDone = false;
    let warnDone = false;
    for (let i = 0; i < boxes.length && boxes[i].word.length >= 3; i += 1) {
      const b = boxes[i];
      if (!errDone && hashStr(b.word + seed) % 4 === 0) {
        drawWavyUnderline(ctx, b.x, b.y + fontSize * 0.2, b.w, fontSize, '#ff3b4f', 0.85);
        errDone = true;
      } else if (!warnDone && hashStr(b.word + seed + 'w') % 7 === 0) {
        drawWavyUnderline(ctx, b.x, b.y + fontSize * 0.2, b.w, fontSize, '#ffd33d', 0.7);
        warnDone = true;
      }
    }
  } else if (t < 2) {
    // 0-2s: filename typing + blinking cursor
    const typedChars = Math.floor(clamp(t / 1.2, 0, 1) * (`${hash}...${fileName}`.length));
    ctx.save();
    ctx.font = `500 ${Math.round(topFs)}px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(210,210,220,0.5)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const prefix = `${hash}...${fileName}`.slice(0, typedChars);
    ctx.fillText(prefix, w * 0.07, h * 0.055);
    const cw = ctx.measureText('M').width;
    if (Math.floor(t * 2.4) % 2 === 0) {
      ctx.fillStyle = rgba(accent, 0.95);
      ctx.fillRect(w * 0.07 + prefix.length * cw + 1, h * 0.055, Math.max(2, cw * 0.6), topFs * 1.2);
    }
    ctx.restore();
  }

  ctx.restore();

  // glitch every ~6s
  if (t > 0.5 && t < duration - 0.8 && glitchActive(t, lerp(8, 4.5, glitchI), 0.14)) {
    applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.6);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================

export function isCodeTemplateTheme(theme: VisualSettings['theme']): boolean {
  return (
    theme === 'kod-sher' ||
    theme === 'editor' ||
    theme === 'neon-terminal' ||
    theme === 'real-code'
  );
}

export function renderCodeTemplateFrame(params: CodeTemplateFrameParams): void {
  const theme = params.settings.theme;
  if (theme === 'kod-sher') {
    if (params.settings.templateMode === 'fast') renderKodSherFast(params);
    else renderKodSherSlow(params);
    return;
  }
  if (theme === 'editor') {
    renderEditorTemplate(params);
    return;
  }
  if (theme === 'real-code') {
    renderRealCodeTemplate(params);
    return;
  }
  renderNeonTerminal(params);
}
