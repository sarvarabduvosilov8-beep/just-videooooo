import type {LyricLine, VisualSettings} from '../types';

export interface CodeTemplateFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  dt: number;
  duration: number;
  lines: LyricLine[];
  settings: VisualSettings;
  logoImage?: HTMLImageElement | null;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

type WordColor = 'white' | 'accent' | 'secondary' | 'muted';

const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS_FONT = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';

const CODE_KEYWORDS = new Set([
  'while', 'for', 'if', 'else', 'return', 'const', 'let', 'var', 'function', 'await', 'async',
  'new', 'true', 'false', 'null', 'undefined', 'try', 'catch', 'break', 'continue', 'do',
  'finally', 'class', 'switch', 'case', 'throw', 'typeof', 'this', 'import', 'export', 'default',
  'in', 'of', 'yield', 'void', 'delete', 'instanceof',
]);

const ACCENT_WORDS = new Set([
  'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'we', 'us', 'our', 'they', 'them',
  'ill', "i'll", 'im', "i'm", 'love', 'heart', 'save', 'saved', 'gave', 'tear', 'tears', 'why',
  'try', 'push', 'hold', 'holdon', 'forever', 'friends', 'friend', 'men', 'meni', 'mening',
  'sen', 'seni', 'sening', 'biz', 'sevgi', 'yurak', 'qalb', 'baxt', 'vaqt', 'tun', 'kun', 'yoq',
  "yo'q", 'bor', 'я', 'ты', 'мой', 'твой', 'любовь', 'сердце',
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

function classifyWord(word: string): WordColor {
  const lower = word.toLowerCase().replace(/[^a-zа-яё0-9'`]/gi, '');
  if (!lower) return 'muted';
  if (word.startsWith('//') || word.startsWith('#') || word.startsWith('/*')) return 'muted';
  if (CODE_KEYWORDS.has(lower) || ACCENT_WORDS.has(lower)) return 'accent';
  if (/^["'`].+["'`]$/.test(word)) return 'secondary';
  if (/^\d[\d,.]*$/.test(word)) return 'secondary';
  if (lower.length >= 5 && hashStr(lower) % 9 === 0) return 'secondary';
  return 'white';
}

interface CharCell {
  ch: string;
  color: WordColor;
}

function buildCells(text: string): CharCell[] {
  const cells: CharCell[] = [];
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      for (const ch of part) cells.push({ch, color: 'muted'});
      continue;
    }
    // Keep trailing punctuation out of keyword matching but draw same color group
    const color = classifyWord(part);
    for (const ch of part) cells.push({ch, color});
  }
  return cells;
}

interface TextRow {
  runs: Array<{text: string; color: WordColor; startIdx: number}>;
  startCol: number;
}

function colorToCss(color: WordColor, accent: Rgb, sec: Rgb): string {
  if (color === 'accent') return rgba(accent, 1);
  if (color === 'secondary') return rgba(sec, 1);
  if (color === 'muted') return '#9a9aa4';
  return '#ffffff';
}

/** Lays out monospace cells into rows (breaking at spaces when possible). */
function layoutCells(
  ctx: CanvasRenderingContext2D,
  cells: CharCell[],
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
      // try to break at the last whitespace within the row
      let breakAt = -1;
      for (let i = rowEnd - 1; i > rowStart + 1; i -= 1) {
        if (/\s/.test(cells[i].ch)) {
          breakAt = i;
          break;
        }
      }
      if (breakAt > 0) rowEnd = breakAt;
    }
    const runs: TextRow['runs'] = [];
    let current: {text: string; color: WordColor; startIdx: number} | null = null;
    for (let i = rowStart; i < rowEnd; i += 1) {
      const cell = cells[i];
      if (!current || current.color !== cell.color) {
        if (current) runs.push(current);
        current = {text: cell.ch, color: cell.color, startIdx: i};
      } else {
        current.text += cell.ch;
      }
    }
    if (current) runs.push(current);
    rows.push({runs, startCol: rowStart});
    rowStart = rowEnd;
  }

  return {rows, charW};
}

function drawColorRuns(
  ctx: CanvasRenderingContext2D,
  runs: TextRow['runs'],
  x: number,
  y: number,
  charW: number,
  accent: Rgb,
  sec: Rgb,
  glowBlur: number,
  alpha: number,
  chromatic = false
): void {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  const drawPass = (dx: number, colorOverride?: string) => {
    let cursorX = x;
    for (const run of runs) {
      ctx.fillStyle = colorOverride || colorToCss(run.color, accent, sec);
      const chars = Array.from(run.text);
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i];
        ctx.fillText(ch, cursorX + dx, y);
        cursorX += charW;
      }
    }
  };

  if (chromatic) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.34;
    ctx.shadowBlur = 0;
    drawPass(-1.6, rgba(accent, 1));
    drawPass(1.6, 'rgba(0, 225, 255, 1)');
    ctx.restore();
  }

  for (const run of runs) {
    const glow = run.color === 'accent' ? glowBlur : run.color === 'secondary' ? glowBlur * 0.55 : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (glow > 0) {
      ctx.shadowColor = colorToCss(run.color, accent, sec);
      ctx.shadowBlur = glow;
    }
    drawPass(0);
    ctx.restore();
  }
}

/** Draw a line of code/lyrics with typewriter progress. Returns the number of rows drawn. */
function drawTypedCodeBlock(
  ctx: CanvasRenderingContext2D,
  opts: {
    text: string;
    centerX: number;
    centerY: number;
    fontSize: number;
    maxWidth: number;
    visibleChars: number;
    accent: Rgb;
    sec: Rgb;
    glow: number;
    alpha?: number;
    showCursor?: boolean;
    cursorOn?: boolean;
    chromatic?: boolean;
  }
): {rows: TextRow[]; charW: number; totalRows: number; lineH: number; leftX: number; topY: number} {
  const cells = buildCells(opts.text);
  const {rows, charW} = layoutCells(ctx, cells, opts.fontSize, opts.maxWidth);
  const lineH = Math.round(opts.fontSize * 1.42);
  const totalRows = Math.max(1, rows.length);
  const totalH = totalRows * lineH;
  const leftX = opts.centerX - (Math.min(cells.length, Math.floor(opts.maxWidth / charW)) * charW) / 2;
  const topY = opts.centerY - totalH / 2 + opts.fontSize;

  let remaining = Math.max(0, Math.floor(opts.visibleChars));
  let cursorX = leftX;
  let cursorY = topY;

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const y = topY + r * lineH;
    const rowRuns: TextRow['runs'] = [];
    let consumed = 0;
    let rowCharCount = 0;
    for (const run of row.runs) {
      const chars = Array.from(run.text);
      rowCharCount += chars.length;
      if (consumed >= remaining) break;
      const take = Math.min(chars.length, remaining - consumed);
      const text = chars.slice(0, take).join('');
      rowRuns.push({text, color: run.color, startIdx: run.startIdx});
      cursorX = leftX + (consumed + take) * charW;
      cursorY = y;
      consumed += take;
    }
    remaining -= consumed;
    if (rowRuns.length > 0) {
      drawColorRuns(
        ctx,
        rowRuns,
        leftX,
        y,
        charW,
        opts.accent,
        opts.sec,
        opts.glow,
        opts.alpha ?? 1,
        opts.chromatic
      );
    }
    if (rowCharCount === 0) continue;
  }

  if (opts.showCursor && opts.cursorOn !== false) {
    ctx.save();
    ctx.globalAlpha = (opts.alpha ?? 1) * 0.95;
    ctx.fillStyle = rgba(opts.accent, 1);
    ctx.shadowColor = rgba(opts.accent, 1);
    ctx.shadowBlur = opts.glow * 0.6;
    const cursorH = opts.fontSize * 0.96;
    ctx.fillRect(cursorX + charW * 0.08, cursorY - cursorH * 0.82, Math.max(3, charW * 0.62), cursorH);
    ctx.restore();
  }

  return {rows, charW, totalRows, lineH, leftX, topY};
}

function getWordBoxes(
  rows: TextRow[],
  charW: number,
  leftX: number,
  topY: number,
  lineH: number
): Array<{word: string; x: number; y: number; w: number}> {
  const boxes: Array<{word: string; x: number; y: number; w: number}> = [];
  for (let r = 0; r < rows.length; r += 1) {
    let col = 0;
    for (const run of rows[r].runs) {
      const regex = /\S+/g;
      let m: RegExpExecArray | null;
      const text = run.text;
      while ((m = regex.exec(text))) {
        boxes.push({
          word: m[0],
          x: leftX + (col + m.index) * charW,
          y: topY + r * lineH,
          w: m[0].length * charW,
        });
      }
      col += Array.from(run.text).length;
    }
  }
  return boxes;
}

// ---------- background layers ----------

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
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.24, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawCenterGlow(ctx: CanvasRenderingContext2D, w: number, h: number, color: Rgb, strength: number): void {
  const g = ctx.createRadialGradient(w / 2, h * 0.47, 0, w / 2, h * 0.47, Math.max(w, h) * 0.62);
  g.addColorStop(0, rgba(color, strength));
  g.addColorStop(0.55, rgba(color, strength * 0.28));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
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

// ---------- glitch ----------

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
  strength: number,
  accent: Rgb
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

  // base frame slightly zoomed for a zoom-blur flash feel
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(snapEl, -w * 0.008, -h * 0.006, w * 1.016, h * 1.012);

  // red / cyan RGB split
  const drawTinted = (color: string, offsetX: number) => {
    tint.clearRect(0, 0, w, h);
    tint.globalCompositeOperation = 'source-over';
    tint.drawImage(snapEl, 0, 0);
    tint.globalCompositeOperation = 'multiply';
    tint.fillStyle = color;
    tint.fillRect(0, 0, w, h);
    tint.globalCompositeOperation = 'source-over';
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.6;
    ctx.drawImage(tintEl, offsetX, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
  drawTinted('#ff2b3d', dx);
  drawTinted('#00e5ff', -dx);

  // horizontal slice shifts
  const slices = 3;
  for (let i = 0; i < slices; i += 1) {
    const sy = Math.floor(hash01(frame * 3 + i) * h);
    const sh = Math.max(8, Math.floor((0.02 + hash01(frame + i * 9) * 0.05) * h));
    const shift = (hash01(frame * 7 + i) - 0.5) * w * 0.12 * (0.5 + strength);
    ctx.drawImage(snapEl, 0, sy, w, sh, shift, sy, w, sh);
  }

  // brief flicker
  ctx.fillStyle = `rgba(255,255,255,${(0.03 + hash01(frame * 11) * 0.05).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function glitchActive(time: number, period: number, length: number): boolean {
  if (period <= 0) return false;
  const phase = ((time % period) + period) % period;
  return phase < length;
}

// ---------- camera ----------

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

// ---------- shared pieces ----------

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
  // shackle
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.15, size * 0.3, Math.PI, 0);
  ctx.stroke();
  // body
  roundRectPath(ctx, cx - size * 0.42, cy - size * 0.05, size * 0.84, size * 0.62, size * 0.14);
  ctx.fill();
  ctx.restore();
}

function drawMetaChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lines: string[],
  fontSize: number,
  accent: Rgb,
  alpha: number
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${Math.round(fontSize)}px ${MONO_FONT}`;
  let maxW = 0;
  for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
  const padX = fontSize * 0.7;
  const padY = fontSize * 0.55;
  const lh = fontSize * 1.35;
  const wid = maxW + padX * 2;
  const hgt = lines.length * lh + padY * 2 - (lh - fontSize);
  roundRectPath(ctx, x, y, wid, hgt, fontSize * 0.7);
  ctx.fillStyle = 'rgba(8,8,10,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillStyle = i === 0 ? rgba(accent, 0.95) : 'rgba(225,225,232,0.85)';
    ctx.fillText(lines[i], x + padX, y + padY + i * lh);
  }
  ctx.restore();
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontSize: number,
  spacing: number,
  color: string,
  alpha: number,
  glowColor?: string,
  glowBlur = 0,
  fontFamily = SANS_FONT,
  weight = 800
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let x = cx - total / 2;
  ctx.fillStyle = color;
  if (glowBlur > 0 && glowColor) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = glowBlur;
  }
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], x, cy);
    x += widths[i] + spacing;
  }
  ctx.restore();
}

function drawLogoDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accent: Rgb,
  settings: VisualSettings,
  logoImage: HTMLImageElement | null | undefined,
  tLocal: number,
  alpha: number
): void {
  const pulse = 0.5 + 0.5 * Math.sin(tLocal * 2.2);
  // outer glow
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.4, cx, cy, radius * 2.6);
  glow.addColorStop(0, rgba(accent, 0.48 * alpha * (0.75 + pulse * 0.25)));
  glow.addColorStop(0.5, rgba(accent, 0.16 * alpha));
  glow.addColorStop(1, rgba(accent, 0));
  ctx.save();
  ctx.fillStyle = glow;
  ctx.fillRect(cx - radius * 2.6, cy - radius * 2.6, radius * 5.2, radius * 5.2);
  // ring + disc
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0b0e';
  ctx.fill();
  ctx.lineWidth = Math.max(2, radius * 0.035);
  ctx.strokeStyle = rgba(accent, 0.95);
  ctx.shadowColor = rgba(accent, 0.9);
  ctx.shadowBlur = radius * 0.35;
  ctx.stroke();
  ctx.shadowBlur = 0;

  const img = logoImage;
  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max((radius * 1.5) / img.naturalWidth, (radius * 1.5) / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.82, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();
  } else {
    const initial = (settings.brandName || settings.handle || 'J').replace(/^[@#]+/, '').charAt(0).toUpperCase() || 'J';
    ctx.font = `800 ${Math.round(radius * 0.95)}px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(accent, 1);
    ctx.shadowColor = rgba(accent, 0.9);
    ctx.shadowBlur = radius * 0.3;
    ctx.fillText(initial, cx, cy + radius * 0.06);
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function drawEndCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tLocal: number,
  phaseDur: number,
  settings: VisualSettings,
  logoImage: HTMLImageElement | null | undefined,
  accent: Rgb,
  secondary: Rgb
): void {
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, w, h);
  drawCenterGlow(ctx, w, h, accent, 0.16);
  drawFallingCode(ctx, w, h, tLocal + 20, 0.03);
  drawVignette(ctx, w, h, 0.72);

  const appear = easeOutCubic(clamp(tLocal / 0.7, 0, 1));
  const minDim = Math.min(w, h);
  const cx = w / 2;
  const discCy = h * 0.4;
  const discR = minDim * 0.125 * lerp(0.88, 1, appear);

  drawLogoDisc(ctx, cx, discCy, discR, accent, settings, logoImage, tLocal, appear);

  const brand = (settings.brandName || settings.handle || 'JUSTVIDEO').toUpperCase();
  const brandSize = Math.min(w * 0.1, minDim * 0.12);
  drawSpacedText(
    ctx,
    brand,
    cx,
    h * 0.6,
    brandSize * lerp(0.94, 1, appear),
    brandSize * 0.26,
    '#ffffff',
    appear,
    rgba(accent, 0.8),
    brandSize * 0.4,
    SANS_FONT,
    800
  );

  if (settings.tagline) {
    ctx.save();
    ctx.globalAlpha = appear * 0.92;
    ctx.font = `600 ${Math.round(minDim * 0.032)}px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(228,228,236,0.86)';
    ctx.fillText(settings.tagline.slice(0, 42), cx, h * 0.665);
    ctx.restore();
  }

  if (settings.handle) {
    ctx.save();
    ctx.globalAlpha = appear;
    ctx.font = `700 ${Math.round(minDim * 0.028)}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(secondary, 0.92);
    ctx.fillText(settings.handle.slice(0, 30), cx, h * 0.71);
    ctx.restore();
  }

  const bottomText = settings.songLine || settings.brandName;
  if (bottomText) {
    ctx.save();
    ctx.globalAlpha = appear * 0.8;
    ctx.font = `italic 500 ${Math.round(minDim * 0.03)}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(200,200,212,0.78)';
    ctx.fillText(bottomText.slice(0, 60), cx, h * 0.89);
    ctx.restore();
  }

  // subtle progress hint line
  ctx.save();
  ctx.globalAlpha = 0.35 * appear;
  const lineW = w * 0.18;
  ctx.fillStyle = rgba(accent, 0.8);
  ctx.fillRect(cx - lineW / 2, h * 0.76, lineW * clamp(tLocal / Math.max(0.5, phaseDur), 0, 1), 2);
  ctx.restore();
}

// ============================================================
// 《KOD-SHE'R》 — slow (poetic) mode
// ============================================================

function renderKodSherSlow(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines, logoImage} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.7, 1.4);
  const glow = Math.max(0, minDim * 0.045 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);
  const endDur = clamp(duration * 0.155, 3.5, 8);
  const endStart = duration - endDur;
  const accelStart = endStart - Math.min(8, duration * 0.2);

  // Background
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, w, h);
  const pulse = 0.82 + 0.18 * Math.sin(t * 0.9);
  drawCenterGlow(ctx, w, h, accent, 0.15 * pulse);
  drawFallingCode(ctx, w, h, t, 0.045);
  drawVignette(ctx, w, h, 0.7);

  if (t >= endStart) {
    drawEndCard(ctx, w, h, t - endStart, endDur, settings, logoImage, accent, secondary);
    drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
    return;
  }

  ctx.save();
  applyCamera(ctx, w, h, t, 1);

  const activeIdx = findActiveLine(lines, t);
  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const fontSize = Math.min(w * 0.084, minDim * 0.11) * fontScale;
  const maxWidth = w * 0.84;

  const prevCount = 3;
  const stackGap = fontSize * 1.15;

  // Previous lines scrolling up, dim + blurred
  for (let k = prevCount; k >= 1; k -= 1) {
    const idx = activeIdx - k;
    if (idx < 0) continue;
    const line = lines[idx];
    const text = getLineText(line);
    if (!text) continue;
    const age = t - line.start;
    const alpha = clamp(0.26 - k * 0.055, 0.05, 0.3);
    const fs = fontSize * (0.52 - k * 0.04);
    ctx.save();
    ctx.filter = `blur(${Math.round(fontSize * 0.055 * k)}px)`;
    ctx.globalAlpha = alpha;
    const cells = buildCells(text);
    const {rows, charW} = layoutCells(ctx, cells, fs, maxWidth);
    const leftX = w / 2 - Math.min(cells.length, Math.floor(maxWidth / charW)) * charW / 2;
    const baseY = h * 0.46 - stackGap * (k + 0.35) - (rows.length - 1) * fs * 1.3;
    for (let r = 0; r < rows.length; r += 1) {
      drawColorRuns(ctx, rows[r].runs, leftX, baseY + r * fs * 1.3, charW, accent, secondary, 0, alpha);
    }
    ctx.restore();
    if (settings.showLineNumbers) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.font = `600 ${Math.round(fs * 0.55)}px ${MONO_FONT}`;
      ctx.fillStyle = '#8b8b96';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(idx + 1), w * 0.075, baseY);
      ctx.restore();
    }
    void age;
  }

  // Active line
  let activeTextBox: {rows: TextRow[]; charW: number; totalRows: number; lineH: number; leftX: number; topY: number} | null = null;
  if (activeLine) {
    const text = getLineText(activeLine);
    const lineDur = Math.max(0.4, activeLine.end - activeLine.start);
    const typeDur = clamp(text.length * 0.045, 0.45, Math.min(lineDur, 3.2));
    const progress = clamp((t - activeLine.start + 0.08) / typeDur, 0, 1);
    const typedDone = progress >= 1;
    const visibleChars = Math.floor(progress * text.length);
    const cursorOn = !typedDone || Math.floor(t * 2.0) % 2 === 0;

    activeTextBox = drawTypedCodeBlock(ctx, {
      text,
      centerX: w / 2,
      centerY: h * 0.45,
      fontSize,
      maxWidth,
      visibleChars,
      accent,
      sec: secondary,
      glow,
      alpha: 1,
      showCursor: true,
      cursorOn,
      chromatic: true,
    });

    // line number
    if (settings.showLineNumbers) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.font = `600 ${Math.round(fontSize * 0.42)}px ${MONO_FONT}`;
      ctx.fillStyle = '#7c7c88';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(activeIdx + 1), w * 0.075, activeTextBox.topY + fontSize * 0.2);
      ctx.restore();
    }

    if (typedDone && activeTextBox) {
      const since = t - (activeLine.start + typeDur);
      const pop = easeOutCubic(clamp(since / 0.35, 0, 1));
      const boxes = getWordBoxes(
        activeTextBox.rows,
        activeTextBox.charW,
        activeTextBox.leftX,
        activeTextBox.topY,
        activeTextBox.lineH
      );
      const seed = hashStr(text);
      let tagUsed = 0;
      let lockUsed = false;

      for (let i = 0; i < boxes.length && tagUsed < 2; i += 1) {
        const box = boxes[i];
        const word = box.word.replace(/[^\p{L}\p{N}@#_]/gu, '');
        if (word.length < 2) continue;
        const lower = word.toLowerCase();
        const isPronoun = lower === 'you' || lower === 'me' || lower === 'i' || lower === 'we' || lower === 'us';
        const isPick = isPronoun || (hashStr(word + seed) % 11 === 0);
        if (!isPick) continue;
        const tag = isPronoun
          ? (lower === 'you' ? 'you' : lower === 'we' || lower === 'us' ? 'us' : 'me')
          : TAG_TEXTS[hashStr(word) % TAG_TEXTS.length];
        const useAccent = tagUsed === 0 || tag === 'me' || tag === 'you';
        const pillX = box.x + box.w / 2 + (hashStr(word + 'x') % 2 === 0 ? 1 : -1) * box.w * 0.25;
        const pillY = box.y - fontSize * 0.95 - pop * fontSize * 0.1;
        // connector line
        ctx.save();
        ctx.globalAlpha = pop * 0.8;
        ctx.strokeStyle = rgba(secondary, 0.9);
        ctx.lineWidth = Math.max(1.2, fontSize * 0.022);
        ctx.beginPath();
        ctx.moveTo(pillX, pillY + fontSize * 0.42);
        ctx.lineTo(box.x + box.w / 2, box.y - fontSize * 0.1);
        ctx.stroke();
        ctx.restore();
        drawTagPill(
          ctx,
          pillX,
          pillY,
          tag,
          useAccent ? rgba(accent, 0.95) : rgba(secondary, 0.95),
          useAccent ? '#ffffff' : '#0b0b0d',
          Math.max(11, fontSize * 0.235),
          pop
        );
        tagUsed += 1;
      }

      // lock under one word
      for (let i = 0; i < boxes.length && !lockUsed; i += 1) {
        const box = boxes[i];
        if (box.word.length < 3) continue;
        if (hashStr(box.word + seed + 'lock') % 5 === 0) {
          drawLockIcon(
            ctx,
            box.x + box.w / 2,
            box.y + fontSize * 0.42,
            Math.max(11, fontSize * 0.24),
            secondary,
            pop * 0.9
          );
          lockUsed = true;
        }
      }
    }

    // metadata chips under the line
    if (activeTextBox) {
      const chipFs = Math.max(10, fontSize * 0.195);
      const seed = hashStr(text);
      const year = 2016 + (seed % 6);
      const days = 1000 + (seed % 2400);
      const chipY = activeTextBox.topY + activeTextBox.totalRows * activeTextBox.lineH + fontSize * 0.42;
      const chipAlpha = easeOutCubic(clamp((t - activeLine.start - 0.2) / 0.5, 0, 1)) * 0.95;
      if (chipAlpha > 0.01) {
        const hexA = (seed % 0xffff).toString(16).padStart(4, '0');
        const phrase = CHIP_TEXTS[seed % CHIP_TEXTS.length];
        drawMetaChip(ctx, w * 0.09, chipY, [`${hexA}·${year} ${phrase}`], chipFs, accent, chipAlpha);
        const chipW = ctx.measureText(`${hexA}·${year} ${phrase}`).width + chipFs * 1.4;
        const daysStr = `${(days / 1000).toFixed(1)},${String(days % 1000).padStart(3, '0')} days`;
        drawMetaChip(ctx, w * 0.09 + chipW + chipFs * 0.8, chipY, [`${daysStr}`], chipFs, secondary, chipAlpha * 0.95);
      }
    }
  } else if (t < 1.6) {
    // intro: blinking cursor only
    ctx.save();
    ctx.globalAlpha = Math.floor(t * 2.2) % 2 === 0 ? 0.9 : 0.15;
    ctx.fillStyle = rgba(accent, 1);
    ctx.shadowColor = rgba(accent, 1);
    ctx.shadowBlur = glow;
    const ch = fontSize;
    ctx.fillRect(w / 2 - ch * 0.3, h * 0.45 - ch * 0.5, ch * 0.55, ch);
    ctx.restore();
  }

  ctx.restore();

  // periodic glitch
  const inAccel = t >= accelStart;
  const period = inAccel ? lerp(1.9, 1.0, glitchI) : lerp(11, 4.5, glitchI);
  if (t > 0.6 && glitchActive(t, period, 0.14 + glitchI * 0.1)) {
    applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.7, accent);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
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
  const scale = lerp(2.5, 1, inP) * lerp(1, 0.82, outP);
  const alpha = inP * (1 - outP);
  const fontSize = Math.min(w * 0.26, h * 0.16) * fontScale * clamp(1.4 - word.length * 0.05, 0.42, 1.25);
  const blur = (1 - inP) * 26 + outP * 12;

  ctx.save();
  ctx.translate(w / 2, h * 0.47);
  ctx.scale(scale, scale);
  ctx.rotate(Math.sin(p * 6 + word.length) * 0.03);
  ctx.globalAlpha = alpha;
  ctx.filter = blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : 'none';
  ctx.font = `800 ${Math.round(fontSize)}px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const color = isSecondary ? rgba(secondary, 1) : '#ffffff';
  ctx.fillStyle = color;
  ctx.shadowColor = isSecondary ? rgba(secondary, 0.95) : rgba(accent, 0.95);
  ctx.shadowBlur = fontSize * 0.34;
  ctx.fillText(word, 0, 0);
  ctx.shadowBlur = 0;
  ctx.fillStyle = isSecondary ? rgba(secondary, 0.55) : rgba(accent, 0.75);
  ctx.globalAlpha = alpha * 0.5;
  ctx.fillText(word, -fontSize * 0.018, 0);
  ctx.fillStyle = 'rgba(0, 220, 255, 0.5)';
  ctx.fillText(word, fontSize * 0.018, 0);
  ctx.restore();
}

function drawLoginWindow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  alpha: number
): void {
  const winW = w * 0.62;
  const winH = winW * 0.72;
  const x = w * 0.5 + Math.sin(t * 0.7) * w * 0.1;
  const y = h * 0.52 + Math.cos(t * 0.6) * h * 0.05;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(-0.16 + Math.sin(t * 0.9) * 0.22);
  ctx.transform(1, 0, Math.sin(t * 0.5) * 0.28, 1, 0, 0);
  ctx.scale(1 + Math.sin(t * 0.8) * 0.06, 1 + Math.sin(t * 0.8) * 0.06);

  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.045);
  ctx.fillStyle = 'rgba(250,250,252,0.95)';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 40;
  ctx.fill();
  ctx.shadowBlur = 0;

  const padX = winW * 0.08;
  const fieldH = winH * 0.15;
  ctx.font = `700 ${Math.round(winW * 0.045)}px ${SANS_FONT}`;
  ctx.fillStyle = '#16161c';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Sign in', -winW / 2 + padX, -winH / 2 + winH * 0.14);

  const field = (label: string, fy: number, focus: boolean) => {
    roundRectPath(ctx, -winW / 2 + padX, fy, winW - padX * 2, fieldH, fieldH * 0.28);
    ctx.fillStyle = '#f1f1f5';
    ctx.fill();
    ctx.strokeStyle = focus ? '#2b7fff' : 'rgba(0,0,0,0.12)';
    ctx.lineWidth = Math.max(1.5, winW * 0.006);
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,20,26,0.55)';
    ctx.font = `600 ${Math.round(winW * 0.038)}px ${SANS_FONT}`;
    ctx.fillText(label, -winW / 2 + padX * 1.5, fy + fieldH * 0.52);
  };
  field('Username', -winH / 2 + winH * 0.28, true);
  field('Password', -winH / 2 + winH * 0.47, false);

  const btnH = fieldH;
  roundRectPath(ctx, -winW / 2 + padX, winH / 2 - winH * 0.24, (winW - padX * 3) * 0.55, btnH, btnH * 0.28);
  ctx.fillStyle = '#22c55e';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(winW * 0.04)}px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('Kirish', -winW / 2 + padX + (winW - padX * 3) * 0.275, winH / 2 - winH * 0.24 + btnH * 0.52);

  roundRectPath(ctx, winW / 2 - padX - (winW - padX * 3) * 0.35, winH / 2 - winH * 0.24, (winW - padX * 3) * 0.35, btnH, btnH * 0.28);
  ctx.fillStyle = '#ef4444';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Bekor', winW / 2 - padX - (winW - padX * 3) * 0.175, winH / 2 - winH * 0.24 + btnH * 0.52);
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
  const bandY = h * (0.2 + hash01(Math.floor(time * 8)) * 0.6);
  const bandH = h * 0.09;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(5,5,5,0.55)';
  ctx.fillRect(0, bandY, w, bandH);
  ctx.font = `600 ${Math.round(w * 0.026)}px ${MONO_FONT}`;
  ctx.textBaseline = 'top';
  const rows = 7;
  for (let r = 0; r < rows; r += 1) {
    const text = BG_CODE_SNIPPETS[(r + Math.floor(time * 6)) % BG_CODE_SNIPPETS.length];
    const jitter = (hash01(r + Math.floor(time * 20)) - 0.5) * w * 0.08;
    ctx.filter = `blur(${r % 2 === 0 ? 1.6 : 0.4}px)`;
    ctx.fillStyle = r % 3 === 0 ? rgba(accent, 0.8) : r % 3 === 1 ? 'rgba(255,255,255,0.7)' : rgba(secondary, 0.75);
    ctx.fillText(text, ((r % 2) * w * 0.12 + jitter) - w * 0.04, bandY + (r / rows) * bandH);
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
  secondary: Rgb
): void {
  const cx = w / 2;
  const cy = h * 0.46;
  ctx.fillStyle = '#020203';
  ctx.fillRect(0, 0, w, h);
  drawCenterGlow(ctx, w, h, accent, 0.08);

  const colors = ['#39ff88', '#ff2bd6', '#ffd23f'];
  const layers = 16;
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
    const alpha = clamp(0.1 + z * 0.85, 0, 0.9) * (1 - z * 0.35);
    const col = colors[i % colors.length];
    ctx.strokeStyle = col;
    ctx.globalAlpha = alpha;
    ctx.shadowColor = col;
    ctx.shadowBlur = 12 + z * 22;
    ctx.strokeRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);
  }
  // diagonal corner lines
  ctx.shadowBlur = 10;
  for (let c = 0; c < 4; c += 1) {
    const sx = c === 0 || c === 3 ? -1 : 1;
    const sy = c < 2 ? -1 : 1;
    ctx.strokeStyle = colors[(c + Math.floor(tLocal * 2)) % colors.length];
    ctx.globalAlpha = 0.55;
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
  for (let i = 0; i < 14; i += 1) {
    const seed = i * 9.13;
    const angle = hash01(seed) * Math.PI * 2;
    const cycle = ((tLocal * (0.22 + hash01(seed + 2) * 0.2) + hash01(seed + 4)) % 1);
    const dist = cycle * cycle * Math.max(w, h) * 0.55;
    const px = cx + Math.cos(angle) * dist;
    const py = cy + Math.sin(angle) * dist * 1.2;
    const snippet = BG_CODE_SNIPPETS[i % BG_CODE_SNIPPETS.length].slice(0, 22);
    ctx.globalAlpha = clamp(cycle * 1.3, 0, 1) * 0.5;
    ctx.fillStyle = i % 3 === 0 ? rgba(accent, 0.9) : i % 3 === 1 ? rgba(secondary, 0.85) : 'rgba(255,255,255,0.7)';
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((hash01(seed + 5) - 0.5) * 0.7);
    ctx.fillText(snippet, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // center @handle
  const handle = (settings.handle || '@justvideo').trim();
  const fs = Math.min(w * 0.13, h * 0.075) * clamp((settings.fontSize || 44) / 44, 0.8, 1.3);
  ctx.save();
  ctx.font = `800 ${Math.round(fs)}px ${SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = fs * 0.45;
  ctx.fillText(handle, cx, cy);
  ctx.shadowColor = rgba(accent, 0.9);
  ctx.shadowBlur = fs * 0.75;
  ctx.globalAlpha = 0.35;
  ctx.fillText(handle, cx, cy);
  ctx.restore();

  drawVignette(ctx, w, h, 0.72);
}

function renderKodSherFast(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines, logoImage} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.75, 1.35);
  const glow = Math.max(0, minDim * 0.045 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);

  const k = duration / 33;
  const hookEnd = 3 * k;
  const mainEnd = 22 * k;
  const tunnelEnd = 29 * k;
  const words = collectWords(lines);

  // Base dark background
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, w, h);
  drawCenterGlow(ctx, w, h, accent, 0.12);
  drawFallingCode(ctx, w, h, t * 1.6, 0.05);
  drawVignette(ctx, w, h, 0.7);

  if (t < hookEnd) {
    const word = words[0] || 'you';
    drawBigWord(ctx, w, h, word, (t / hookEnd) * 0.9, accent, secondary, fontScale, false);
  } else if (t < mainEnd) {
    const local = t - hookEnd;
    const step = 0.92;
    const stepIdx = Math.floor(local / step);
    const stepT = local - stepIdx * step;

    // Every 3rd beat is a typed code line, otherwise a big flying word
    if (stepIdx % 3 === 2) {
      const line = lines[stepIdx % Math.max(1, lines.length)];
      if (line) {
        const text = getLineText(line);
        const fs = Math.min(w * 0.075, minDim * 0.1) * fontScale;
        const typeDur = Math.min(step * 0.8, Math.max(0.3, text.length * 0.035));
        const visibleChars = Math.floor(clamp(stepT / typeDur, 0, 1) * text.length);
        ctx.save();
        applyCamera(ctx, w, h, t, 0.7);
        drawTypedCodeBlock(ctx, {
          text,
          centerX: w / 2,
          centerY: h * 0.46,
          fontSize: fs,
          maxWidth: w * 0.86,
          visibleChars,
          accent,
          sec: secondary,
          glow,
          alpha: 1,
          showCursor: true,
          cursorOn: Math.floor(t * 6) % 2 === 0,
          chromatic: true,
        });
        ctx.restore();
      }
    } else {
      const word = words[(stepIdx * 7 + 3) % words.length];
      drawBigWord(ctx, w, h, word, stepT, accent, secondary, fontScale, stepIdx % 2 === 1);
    }

    // tilted login window mid-section
    const winStart = hookEnd + (mainEnd - hookEnd) * 0.3;
    const winEnd = hookEnd + (mainEnd - hookEnd) * 0.62;
    if (t >= winStart && t <= winEnd) {
      const a = easeOutCubic(clamp((t - winStart) / (k * 1.1), 0, 1)) *
        (1 - easeInOut(clamp((t - (winEnd - k * 0.9)) / (k * 0.9), 0, 1)));
      drawLoginWindow(ctx, w, h, t, clamp(a, 0, 1));
    }

    // glitch band
    if (glitchActive(t, lerp(2.4, 0.9, glitchI), 0.55)) {
      drawGlitchBand(ctx, w, h, t, accent, secondary, 0.9);
    }
  } else if (t < tunnelEnd) {
    drawTunnelScene(ctx, w, h, t - mainEnd, settings, accent, secondary);
  } else {
    // final fade: brand + handle
    const endLocal = t - tunnelEnd;
    const endDur = Math.max(0.8, duration - tunnelEnd);
    const appear = clamp(endLocal / 0.5, 0, 1);
    const fade = clamp(1 - (endLocal / endDur) * 0.55, 0, 1);
    const cx = w / 2;
    const brandSize = Math.min(w * 0.1, minDim * 0.11);
    drawSpacedText(
      ctx,
      (settings.brandName || 'JUSTVIDEO').toUpperCase(),
      cx,
      h * 0.47,
      brandSize,
      brandSize * 0.24,
      '#ffffff',
      appear * fade,
      rgba(accent, 0.8),
      brandSize * 0.4
    );
    ctx.save();
    ctx.globalAlpha = appear * fade * 0.9;
    ctx.font = `700 ${Math.round(minDim * 0.04)}px ${MONO_FONT}`;
    ctx.fillStyle = rgba(secondary, 0.95);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((settings.handle || '@justvideo').slice(0, 30), cx, h * 0.54);
    ctx.restore();
    void logoImage;
  }

  if (t > 0.4 && glitchActive(t, lerp(3.6, 1.4, glitchI), 0.13)) {
    applyGlitch(ctx, w, h, t, 0.6 + glitchI * 0.8, accent);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
}

// ============================================================
// 《EDITOR》 — floating 3D code editor window
// ============================================================

function renderEditorTemplate(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines, logoImage} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.72, 1.35);
  const glow = Math.max(0, minDim * 0.04 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);
  const endDur = clamp(duration * 0.14, 3.2, 7);
  const endStart = duration - endDur;

  // background
  ctx.fillStyle = '#06070c';
  ctx.fillRect(0, 0, w, h);
  drawCenterGlow(ctx, w, h, accent, 0.09);
  drawFallingCode(ctx, w, h, t, 0.035);
  drawVignette(ctx, w, h, 0.75);

  if (t >= endStart) {
    drawEndCard(ctx, w, h, t - endStart, endDur, settings, logoImage, accent, secondary);
    drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
    return;
  }

  const winW = w * 0.88;
  const winH = h * 0.58;
  const cx = w / 2;
  const cy = h * 0.47;

  ctx.save();
  // 3D-ish floating camera
  ctx.translate(cx, cy);
  const rot = Math.sin(t * 0.45) * 0.075 + Math.sin(t * 0.17) * 0.03;
  const skew = Math.sin(t * 0.33 + 1) * 0.06;
  const scale = 1 + Math.sin(t * 0.28) * 0.035;
  ctx.rotate(rot);
  ctx.transform(1, 0, skew, 1, 0, 0);
  ctx.scale(scale, scale);

  // window
  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.035);
  ctx.fillStyle = 'rgba(12, 15, 22, 0.96)';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 60;
  ctx.fill();
  ctx.shadowBlur = 24;
  ctx.shadowColor = rgba(accent, 0.18);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = Math.max(1.2, winW * 0.0022);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // title/tab bar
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

  // content
  const gutterW = winW * 0.075;
  const padTop = barH * 1.55;
  const contentX = -winW / 2 + gutterW + winW * 0.025;
  const fontSize = Math.min(winW * 0.045, winH * 0.09) * fontScale;
  const lineH = fontSize * 1.62;
  const activeIdx = findActiveLine(lines, t);
  const visibleAbove = 3;
  const floorIdx = Math.max(0, activeIdx - visibleAbove);

  ctx.save();
  roundRectPath(ctx, -winW / 2, -winH / 2, winW, winH, winW * 0.035);
  ctx.clip();

  for (let i = floorIdx; i <= activeIdx && i < lines.length; i += 1) {
    const line = lines[i];
    const row = i - floorIdx;
    const y = -winH / 2 + padTop + row * lineH + fontSize;
    const text = getLineText(line);
    const isActive = i === activeIdx;
    const lineDur = Math.max(0.4, line.end - line.start);
    const typeDur = clamp(text.length * 0.04, 0.4, Math.min(lineDur, 2.8));
    const typedFrac = isActive ? clamp((t - line.start + 0.06) / typeDur, 0, 1) : 1;
    const visibleChars = Math.floor(typedFrac * text.length);

    // line number
    ctx.font = `500 ${Math.round(fontSize * 0.72)}px ${MONO_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isActive ? rgba(accent, 0.75) : 'rgba(255,255,255,0.22)';
    ctx.fillText(String(i + 1), -winW / 2 + gutterW, y);

    const cells = buildCells(text);
    const maxW = winW - gutterW - winW * 0.07;
    const {rows, charW} = layoutCells(ctx, cells, fontSize, maxW);
    let remaining = visibleChars;
    for (let r = 0; r < rows.length; r += 1) {
      if (remaining <= 0 && r > 0) break;
      const rowRuns: TextRow['runs'] = [];
      let consumed = 0;
      for (const run of rows[r].runs) {
        if (consumed >= remaining) break;
        const chars = Array.from(run.text);
        const take = Math.min(chars.length, remaining - consumed);
        rowRuns.push({text: chars.slice(0, take).join(''), color: run.color, startIdx: run.startIdx});
        consumed += take;
      }
      remaining -= consumed;
      const alpha = isActive ? 1 : clamp(0.42 - (activeIdx - i) * 0.1, 0.12, 0.45);
      drawColorRuns(ctx, rowRuns, contentX, y + r * lineH, charW, accent, secondary, isActive ? glow : 0, alpha, isActive);
      if (isActive && r === rows.length - 1) {
        const used = rows[r].runs.reduce((acc, rn) => acc + Array.from(rn.text).length, 0);
        const cursorCol = Math.min(consumed, used);
        const blinking = typedFrac < 1 || Math.floor(t * 2) % 2 === 0;
        if (blinking) {
          ctx.save();
          ctx.fillStyle = rgba(accent, 0.95);
          ctx.shadowColor = rgba(accent, 0.9);
          ctx.shadowBlur = glow * 0.5;
          ctx.fillRect(contentX + cursorCol * charW + 1, y + r * lineH - fontSize * 0.86, Math.max(2.5, charW * 0.55), fontSize * 0.98);
          ctx.restore();
        }
      }
    }
  }
  ctx.restore();

  // status bar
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

  // glitch right after each new line starts (transition)
  if (activeIdx >= 0) {
    const sinceLine = t - lines[activeIdx].start;
    if (sinceLine >= 0 && sinceLine < 0.12 && glitchI > 0.05) {
      applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.6, accent);
    }
  }
  if (t > 1 && glitchActive(t, lerp(9, 4, glitchI), 0.13)) {
    applyGlitch(ctx, w, h, t, 0.4 + glitchI * 0.5, accent);
  }

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
}

// ============================================================
// 《NEON TERMINAL》 — CRT terminal
// ============================================================

function renderNeonTerminal(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines, logoImage} = p;
  const accent = hexToRgb(settings.accentColor, {r: 255, g: 43, b: 61});
  const secondary = hexToRgb(settings.argColor, {r: 255, g: 184, b: 77});
  const green: Rgb = {r: 61, g: 255, b: 138};
  const minDim = Math.min(w, h);
  const fontScale = clamp((settings.fontSize || 44) / 44, 0.72, 1.3);
  const glow = Math.max(0, minDim * 0.04 * (settings.glowIntensity ?? 0.72));
  const glitchI = clamp(settings.glitchIntensity ?? 0.55, 0, 1);
  const endDur = clamp(duration * 0.14, 3.2, 7);
  const endStart = duration - endDur;

  ctx.fillStyle = '#020402';
  ctx.fillRect(0, 0, w, h);
  drawCenterGlow(ctx, w, h, green, 0.07);
  drawVignette(ctx, w, h, 0.82);

  if (t >= endStart) {
    drawEndCard(ctx, w, h, t - endStart, endDur, settings, logoImage, accent, secondary);
    drawScanlines(ctx, w, h);
    drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
    return;
  }

  const fontSize = Math.min(w * 0.062, minDim * 0.085) * fontScale;
  const lineH = fontSize * 1.62;
  const leftX = w * 0.085;
  const topY = h * 0.2;
  const activeIdx = findActiveLine(lines, t);

  ctx.save();
  applyCamera(ctx, w, h, t, 0.55);

  // terminal header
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
    const lineDur = Math.max(0.4, line.end - line.start);
    const typeDur = clamp(text.length * 0.04, 0.4, Math.min(lineDur, 2.8));
    const typedFrac = isActive ? clamp((t - line.start + 0.06) / typeDur, 0, 1) : 1;
    const visibleChars = Math.floor(typedFrac * text.length);
    const alpha = isActive ? 1 : clamp(0.3 - (activeIdx - i) * 0.06, 0.08, 0.3);

    // prompt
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

    // typed text (draw typed cells with keyword coloring)
    const cells = buildCells(text);
    const prefixX = leftX + fontSize * 1.05;
    const maxW = w - prefixX - w * 0.07;
    const {rows, charW} = layoutCells(ctx, cells, fontSize, maxW);
    let remaining = visibleChars;
    for (let r = 0; r < rows.length; r += 1) {
      if (remaining <= 0 && r > 0) break;
      const rowRuns: TextRow['runs'] = [];
      let consumed = 0;
      for (const run of rows[r].runs) {
        if (consumed >= remaining) break;
        const chars = Array.from(run.text);
        const take = Math.min(chars.length, remaining - consumed);
        rowRuns.push({
          text: chars.slice(0, take).join(''),
          color: run.color === 'accent' ? 'accent' : run.color === 'secondary' ? 'secondary' : run.color === 'muted' ? 'muted' : 'white',
          startIdx: run.startIdx,
        });
        consumed += take;
      }
      remaining -= consumed;
      drawColorRuns(ctx, rowRuns, prefixX, y + r * lineH, charW, accent, secondary, isActive ? glow : 0, alpha, isActive);
      if (isActive && r === rows.length - 1) {
        const blinking = typedFrac < 1 || Math.floor(t * 2) % 2 === 0;
        if (blinking) {
          ctx.save();
          ctx.fillStyle = rgba(green, 0.95);
          ctx.shadowColor = rgba(green, 0.9);
          ctx.shadowBlur = glow * 0.5;
          ctx.fillRect(prefixX + consumed * charW + 1, y - fontSize * 0.85, Math.max(3, charW * 0.6), fontSize * 0.98);
          ctx.restore();
        }
      }
    }
  }

  ctx.restore();

  if (t > 0.6 && glitchActive(t, lerp(7.5, 3.2, glitchI), 0.14)) {
    applyGlitch(ctx, w, h, t, 0.55 + glitchI * 0.7, accent);
  }

  drawScanlines(ctx, w, h);
  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
}

function drawScanlines(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#000000';
  const step = Math.max(3, Math.round(w * 0.004));
  for (let y = 0; y < h; y += step) {
    ctx.fillRect(0, y, w, Math.max(1, step * 0.35));
  }
  ctx.restore();
}

// ============================================================

export function isCodeTemplateTheme(theme: VisualSettings['theme']): boolean {
  return theme === 'kod-sher' || theme === 'editor' || theme === 'neon-terminal';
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
  renderNeonTerminal(params);
}
