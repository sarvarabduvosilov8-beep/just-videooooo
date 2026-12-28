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
 * Draws a timed lyric block: words appear exactly at their sung time (word-by-word pop-in)
 * and the word currently being sung is highlighted in the accent colour with strong glow.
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
    /** Optional fixed origin (left edge / first baseline) instead of centering the block */
    originLeft?: number;
    originTop?: number;
    /** 1 = word pop-in animation on, 0 = static */
    anim?: number;
  }
): {rows: TextRow[]; charW: number; totalRows: number; lineH: number; leftX: number; topY: number; visibleCount: number} {
  const {cells, time, activeToken, fontSize, maxWidth, accent, secondary, glow} = opts;
  const alpha = opts.alpha ?? 1;
  const anim = opts.anim ?? 1;

  // Stable layout from the full line so wrapped rows never jump while typing
  const {rows, charW} = layoutCells(ctx, cells, fontSize, maxWidth);
  const lineH = Math.round(fontSize * 1.42);
  const totalRows = Math.max(1, rows.length);
  const maxCols = Math.max(1, ...rows.map((r) => r.cells.length));
  const leftX = opts.originLeft !== undefined ? opts.originLeft : opts.centerX - (maxCols * charW) / 2;
  const topY = opts.originTop !== undefined ? opts.originTop : opts.centerY - (totalRows * lineH) / 2 + fontSize;

  // First appearance time for every word token (drives the pop-in animation)
  const tokenStart: number[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const c = cells[i];
    if (c.tokenIndex < 0) continue;
    const prev = tokenStart[c.tokenIndex];
    tokenStart[c.tokenIndex] = prev === undefined ? c.appearAt : Math.min(prev, c.appearAt);
  }

  let visibleCount = 0;
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i].appearAt <= time) visibleCount += 1;
    else break;
  }

  const accentCss = rgba(accent, 1);
  const secondaryCss = rgba(secondary, 1);

  ctx.save();
  ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  let cursorX = leftX;
  let cursorY = topY;
  let cellsBefore = 0;

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const y = topY + r * lineH;
    let col = 0;
    while (col < row.cells.length) {
      const cell = row.cells[col];
      if (cell.appearAt > time) {
        col += 1;
        continue;
      }
      const ti = cell.tokenIndex;
      // Group contiguous visible cells of the same word token so the pop moves them together
      let endCol = col + 1;
      if (ti >= 0) {
        while (
          endCol < row.cells.length &&
          row.cells[endCol].tokenIndex === ti &&
          row.cells[endCol].appearAt <= time
        ) {
          endCol += 1;
        }
      }
      let popScale = 1;
      let popAlpha = 1;
      let popDy = 0;
      if (anim > 0 && ti >= 0) {
        const t0 = tokenStart[ti];
        const age = Number.isFinite(t0) ? time - t0 : 1;
        const e = easeOutCubic(clamp(age / 0.16, 0, 1));
        popScale = 1 + 0.24 * (1 - e) + (ti === activeToken ? 0.045 : 0);
        popAlpha = 0.3 + 0.7 * clamp(age / 0.1, 0, 1);
        popDy = (1 - e) * fontSize * 0.16;
      }
      const chunkCenterX = leftX + (col + (endCol - col) / 2) * charW;
      const chunkCenterY = y - fontSize * 0.34 + popDy;
      ctx.save();
      if (popScale !== 1 || popDy !== 0) {
        ctx.translate(chunkCenterX, chunkCenterY);
        ctx.scale(popScale, popScale);
        ctx.translate(-chunkCenterX, -chunkCenterY);
      }
      let c = col;
      while (c < endCol) {
        const cur = row.cells[c];
        const isActive =
          activeToken >= 0 && cur.tokenIndex === activeToken && cur.color !== 'muted' && cur.color !== 'punct';
        const css = isActive ? accentCss : colorToCss(cur.color, accent, secondary);
        let run = cur.ch;
        let j = c + 1;
        while (j < endCol) {
          const nx = row.cells[j];
          const nxActive =
            activeToken >= 0 && nx.tokenIndex === activeToken && nx.color !== 'muted' && nx.color !== 'punct';
          const nxCss = nxActive ? accentCss : colorToCss(nx.color, accent, secondary);
          if (nxCss !== css || nxActive !== isActive) break;
          run += nx.ch;
          j += 1;
        }
        ctx.save();
        ctx.globalAlpha = alpha * popAlpha;
        ctx.fillStyle = css;
        if (isActive) {
          ctx.shadowColor = accentCss;
          ctx.shadowBlur = glow * 2.2;
        } else if (css === accentCss || css === secondaryCss) {
          ctx.shadowColor = css;
          ctx.shadowBlur = glow * 0.8;
        }
        ctx.fillText(run, leftX + c * charW, y);
        ctx.restore();
        c = j;
      }
      ctx.restore();
      col = endCol;
    }
    const rowVisible = clamp(visibleCount - cellsBefore, 0, row.cells.length);
    if (rowVisible > 0) {
      cursorX = leftX + rowVisible * charW;
      cursorY = y;
    }
    cellsBefore += row.cells.length;
  }
  if (visibleCount === 0) {
    cursorX = leftX;
    cursorY = topY;
  }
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
    const typing = visibleCount < cells.length;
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

  return {rows, charW, totalRows, lineH, leftX, topY, visibleCount};
}

function getWordBoxes(
  rows: TextRow[],
  charW: number,
  leftX: number,
  topY: number,
  lineH: number
): Array<{word: string; x: number; y: number; w: number; tokenIndex: number; cellStart: number}> {
  const boxes: Array<{word: string; x: number; y: number; w: number; tokenIndex: number; cellStart: number}> = [];
  for (let r = 0; r < rows.length; r += 1) {
    let col = 0;
    let startCol = -1;
    let word = '';
    let tokenIndex = -1;
    const rowStart = rows[r].startIdx || 0;
    const push = () => {
      if (word) {
        boxes.push({
          word,
          x: leftX + startCol * charW,
          y: topY + r * lineH,
          w: word.length * charW,
          tokenIndex,
          cellStart: rowStart + startCol,
        });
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

  // User-provided background media always wins over AI gallery images
  if (p.bgVideo) {
    drawn = drawCoverMedia(ctx, p.bgVideo, w, h, 1.03 + 0.035 * Math.sin(t * 0.2), 1) || drawn;
  }
  if (!drawn && p.bgImage) {
    const zoom = 1.04 + 0.07 * (0.5 + 0.5 * Math.sin(t * 0.09 + 0.4));
    drawn = drawCoverMedia(ctx, p.bgImage, w, h, zoom, 1) || drawn;
  }
  if (!drawn && gallery.length > 0) {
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
    const start = Number.isFinite(lines[i].start) ? lines[i].start : 0;
    if (t >= start - 0.03) idx = i;
    else break;
  }
  if (idx < 0) return -1;
  const line = lines[idx];
  const start = Number.isFinite(line.start) ? line.start : 0;
  const nextStart = idx + 1 < lines.length ? lines[idx + 1].start : Number.POSITIVE_INFINITY;
  let end = Number.isFinite(line.end) && line.end > start ? line.end : Math.min(nextStart, start + 4);
  if (!Number.isFinite(end) || end <= start) end = start + 2;
  // Hide the line shortly after it ends so nothing lingers over instrumental gaps
  return t <= end + 0.45 ? idx : -1;
}

/** Shrinks the font size only when the longest word would not fit the given width. */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  baseSize: number,
  maxWidth: number,
  fontFor: (size: number) => string,
  minSize = 10
): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return baseSize;
  let longest = words[0];
  for (const w of words) if (w.length > longest.length) longest = w;
  ctx.save();
  ctx.font = fontFor(Math.round(baseSize));
  const w = ctx.measureText(longest).width;
  ctx.restore();
  if (w <= maxWidth || w <= 0) return baseSize;
  return Math.max(minSize, Math.floor((baseSize * maxWidth) / w));
}

function monoFont(size: number): string {
  return `700 ${Math.round(size)}px ${MONO_FONT}`;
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
  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const baseFontSize = Math.min(w * 0.084, minDim * 0.11) * fontScale;
  const maxWidth = w * 0.84;
  const activeText = activeLine ? getLineText(activeLine) : '';
  const fontSize = fitFontSize(ctx, activeText, baseFontSize, maxWidth, monoFont, 14);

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
      anim: 0,
    });
    ctx.restore();
  }

  // Active line — appears only when it is actually sung, word by word
  if (activeLine) {
    const cells = applyTimings(buildCells(activeText), activeLine, activeText);
    const activeToken = findActiveTokenIndex(activeLine, t);
    const lineAge = Math.max(0, t - activeLine.start);
    const enter = easeOutCubic(clamp(lineAge / 0.35, 0, 1));
    const enterScale = 0.955 + 0.045 * enter;
    ctx.save();
    ctx.translate(w / 2, h * 0.45);
    ctx.scale(enterScale, enterScale);
    ctx.translate(-w / 2, -h * 0.45);
    drawTimedBlock(ctx, {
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
        ? {value: activeIdx + 1, leftX: w * 0.075, color: '#8a8a96'}
        : undefined,
    });
    ctx.restore();
  } else if (lines.length === 0 && t < 1.8) {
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

  // current lyric line in the centre — only while it is actually being sung
  const activeIdx = findActiveLine(lines, time);
  const line = activeIdx >= 0 ? lines[activeIdx] : null;
  if (line) {
    const text = getLineText(line);
    const cells = applyTimings(buildCells(text), line, text);
    const baseFs = Math.min(w * 0.085, h * 0.07) * clamp((settings.fontSize || 44) / 44, 0.8, 1.3);
    const fs = fitFontSize(ctx, text, baseFs, w * 0.82, monoFont, 12);
    ctx.save();
    ctx.fillStyle = 'rgba(2,2,3,0.55)';
    ctx.fillRect(w * 0.04, cy - h * 0.16, w * 0.92, h * 0.32);
    ctx.restore();
    drawTimedBlock(ctx, {
      cells,
      time,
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

  if (t >= mainEnd && t < tunnelEnd) {
    drawTunnelScene(ctx, w, h, t - mainEnd, settings, accent, secondary, lines, t);
    if (glitchActive(t, lerp(3.6, 1.4, glitchI), 0.12)) {
      applyGlitch(ctx, w, h, t, 0.5 + glitchI * 0.6);
    }
    drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.2);
    fadeToBlack(ctx, w, h, duration, t);
    return;
  }

  // Background: user photo/video, AI gallery, or dark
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

  const activeIdx = findActiveLine(lines, t);
  const line = activeIdx >= 0 ? lines[activeIdx] : null;

  if (t >= hookEnd && t < mainEnd) {
    // login window behind the lyrics, kept aside so words stay fully readable
    const winStart = hookEnd + (mainEnd - hookEnd) * 0.42;
    const winEnd = hookEnd + (mainEnd - hookEnd) * 0.78;
    if (t >= winStart && t <= winEnd) {
      const a =
        easeOutCubic(clamp((t - winStart) / (k * 1.1), 0, 1)) *
        (1 - easeInOut(clamp((t - (winEnd - k * 0.9)) / (k * 0.9), 0, 1)));
      drawLoginWindow(ctx, w, h, t, clamp(a, 0, 0.95));
    }
  }

  const baseFs = Math.min(w * 0.082, minDim * 0.105) * fontScale;
  const text = line ? getLineText(line) : '';
  const lineFs = fitFontSize(ctx, text, baseFs, w * 0.86, monoFont, 12);

  if (line) {
    const cells = applyTimings(buildCells(text), line, text);
    const activeToken = findActiveTokenIndex(line, t);

    // kinetic beat pulse during the fast section
    let pulse = 0;
    if (t >= hookEnd && t < mainEnd) {
      const beat = 0.92;
      pulse = 1 - ((t - hookEnd) % beat) / beat;
    }
    // punch on every new sung word
    let wordPunch = 0;
    if (activeToken >= 0 && line.tokens[activeToken]) {
      wordPunch = 1 - clamp((t - line.tokens[activeToken].start) / 0.24, 0, 1);
    }

    ctx.save();
    applyCamera(ctx, w, h, t, t >= hookEnd && t < mainEnd ? 1.2 : 0.8);
    ctx.translate(w / 2, h * 0.45);
    ctx.rotate(
      Math.sin(t * 2.1) * 0.018 * pulse +
        (activeToken % 2 === 0 ? -1 : 1) * 0.014 * wordPunch
    );
    const punchScale = 1 + 0.06 * pulse + 0.1 * wordPunch;
    ctx.scale(punchScale, punchScale);
    ctx.translate(-w / 2, -h * 0.45);
    // soft readability plate behind lyrics
    const plate = ctx.createLinearGradient(0, h * 0.24, 0, h * 0.66);
    plate.addColorStop(0, 'rgba(3,3,4,0)');
    plate.addColorStop(0.2, 'rgba(3,3,4,0.48)');
    plate.addColorStop(0.8, 'rgba(3,3,4,0.48)');
    plate.addColorStop(1, 'rgba(3,3,4,0)');
    ctx.fillStyle = plate;
    ctx.fillRect(0, h * 0.24, w, h * 0.42);
    drawTimedBlock(ctx, {
      cells,
      time: t,
      activeToken,
      centerX: w / 2,
      centerY: h * 0.45,
      fontSize: lineFs,
      maxWidth: w * 0.86,
      accent,
      secondary,
      glow: glow * (1 + 0.5 * pulse + 0.6 * wordPunch),
      showCursor: true,
    });
    ctx.restore();

    if (t >= hookEnd && t < mainEnd && glitchActive(t, lerp(2.4, 0.9, glitchI), 0.5)) {
      drawGlitchBand(ctx, w, h, t, accent, secondary, 0.85);
    }
  } else if (lines.length === 0) {
    // no lyrics yet: blinking cursor
    ctx.save();
    ctx.globalAlpha = Math.floor(t * 2.2) % 2 === 0 ? 0.9 : 0.15;
    ctx.fillStyle = rgba(accent, 1);
    ctx.shadowColor = rgba(accent, 1);
    ctx.shadowBlur = glow;
    ctx.fillRect(w / 2 - baseFs * 0.3, h * 0.45 - baseFs * 0.5, baseFs * 0.55, baseFs);
    ctx.restore();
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
  ctx.fillStyle = rgba(accent, 0.9);
  ctx.fillRect(-winW / 2 + barH * 4.2, -winH / 2 + barH * 0.88, barH * 3.2, 2.2);

  const gutterW = winW * 0.075;
  const padTop = barH * 1.55;
  const contentX = -winW / 2 + gutterW + winW * 0.025;
  const contentW = winW - gutterW - winW * 0.07;
  const baseFontSize = Math.min(winW * 0.045, winH * 0.09) * fontScale;
  const activeIdx = findActiveLine(lines, t);
  const activeText = activeIdx >= 0 ? getLineText(lines[activeIdx]) : '';
  const fontSize = fitFontSize(ctx, activeText, baseFontSize, contentW, monoFont, 9);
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
  let rowY = -winH / 2 + padTop + fontSize;
  for (let i = floorIdx; i <= activeIdx && i < lines.length; i += 1) {
    const line = lines[i];
    const text = getLineText(line);
    if (!text) continue;
    const isActive = i === activeIdx;
    const cells = applyTimings(buildCells(text), line, text);
    const rowAlpha = isActive ? 1 : clamp(0.45 - (activeIdx - i) * 0.1, 0.14, 0.48);
    ctx.save();
    ctx.font = `500 ${Math.round(fontSize * 0.72)}px ${MONO_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = isActive ? rgba(accent, 0.75) : 'rgba(255,255,255,0.22)';
    ctx.fillText(String(i + 1), -winW / 2 + gutterW, rowY);
    ctx.restore();
    const box = drawTimedBlock(ctx, {
      cells,
      time: isActive ? t : 999999,
      activeToken: isActive ? findActiveTokenIndex(line, t) : -1,
      centerX: 0,
      centerY: 0,
      originLeft: contentX,
      originTop: rowY,
      fontSize,
      maxWidth: contentW,
      accent,
      secondary,
      glow,
      alpha: rowAlpha,
      showCursor: isActive,
      anim: isActive ? 1 : 0,
    });
    rowY += box.totalRows * box.lineH;
    if (rowY > winH / 2 - barH) break;
  }
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(-winW / 2, winH / 2 - barH * 0.72, winW, barH * 0.72);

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

  const baseFontSize = Math.min(w * 0.062, minDim * 0.085) * fontScale;
  const leftX = w * 0.085;
  const topY = h * 0.2;
  const activeIdx = findActiveLine(lines, t);
  const activeText = activeIdx >= 0 ? getLineText(lines[activeIdx]) : '';
  const maxW = w - (leftX + baseFontSize * 1.05) - w * 0.07;
  const fontSize = fitFontSize(ctx, activeText, baseFontSize, maxW, monoFont, 9);
  const lineH = fontSize * 1.62;

  ctx.save();
  applyCamera(ctx, w, h, t, 0.55);

  const visibleCount = 4;
  const startIdx = Math.max(0, activeIdx - (visibleCount - 1));
  const prefixX = leftX + fontSize * 1.05;
  let rowY = topY + fontSize;

  for (let i = startIdx; i <= activeIdx && i < lines.length; i += 1) {
    const line = lines[i];
    const isActive = i === activeIdx;
    const text = getLineText(line);
    if (!text) continue;
    const cells = applyTimings(buildCells(text), line, text);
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
    ctx.fillText(line.kind === 'comment' ? '#' : '$', leftX, rowY);
    ctx.restore();

    const box = drawTimedBlock(ctx, {
      cells,
      time: isActive ? t : 999999,
      activeToken: isActive ? findActiveTokenIndex(line, t) : -1,
      centerX: 0,
      centerY: 0,
      originLeft: prefixX,
      originTop: rowY,
      fontSize,
      maxWidth: maxW,
      accent,
      secondary,
      glow,
      alpha,
      showCursor: isActive,
      anim: isActive ? 1 : 0,
    });
    rowY += box.totalRows * lineH;
    if (rowY > h - h * 0.08) break;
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

  const activeIdx = findActiveLine(lines, t);
  const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
  const activeText = activeLine ? getLineText(activeLine) : '';
  const baseFontSize = Math.min(w * 0.074, minDim * 0.095) * fontScale;
  const maxWidth = w * 0.86;
  const fontSize = fitFontSize(ctx, activeText, baseFontSize, maxWidth, monoFont, 12);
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
      anim: 0,
    });
    ctx.restore();
    stackBottom -= fontSize * 1.05;
  }

  if (activeLine) {
    const cells = applyTimings(buildRealCodeCells(activeText), activeLine, activeText);
    const activeToken = findActiveTokenIndex(activeLine, t);
    const box = drawTimedBlock(ctx, {
      cells,
      time: t,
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
    const seed = hashStr(activeText);
    let errDone = false;
    let warnDone = false;
    for (let i = 0; i < boxes.length && boxes[i].word.length >= 3; i += 1) {
      const b = boxes[i];
      if (b.cellStart + b.word.length > box.visibleCount) continue;
      if (!errDone && hashStr(b.word + seed) % 4 === 0) {
        drawWavyUnderline(ctx, b.x, b.y + fontSize * 0.2, b.w, fontSize, '#ff3b4f', 0.85);
        errDone = true;
      } else if (!warnDone && hashStr(b.word + seed + 'w') % 7 === 0) {
        drawWavyUnderline(ctx, b.x, b.y + fontSize * 0.2, b.w, fontSize, '#ffd33d', 0.7);
        warnDone = true;
      }
    }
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
// 《3D MOTION》 — cosmic kinetic typography, one word per cut
// ============================================================

interface WordShot {
  text: string;
  start: number;
  end: number;
  lineIdx: number;
  cutIdx: number;
  shotIdx: number;
  seed: number;
}

interface ActiveWordShot {
  shot: WordShot;
  local: number;
  dur: number;
}

type LyricToken = LyricLine['tokens'][number];

function buildWordShotsForLine(line: LyricLine, lineIdx: number): WordShot[] {
  const tokens = (line.tokens || []).filter((tk) => (tk.text || '').trim().length > 0);
  const lineStart = Number.isFinite(line.start) ? line.start : 0;
  const lineEnd = Number.isFinite(line.end) && line.end > lineStart ? line.end : lineStart + 2;

  if (tokens.length === 0) {
    const raw = getLineText(line).replace(/^(\/\/|#)\s*/, '').trim();
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const per = Math.max(0.4, (lineEnd - lineStart) / words.length);
    const shots: WordShot[] = [];
    words.forEach((w, i) => {
      const start = lineStart + i * per;
      const span = Math.min(1.15, Math.max(0.45, per));
      shots.push({
        text: w,
        start,
        end: Math.min(lineEnd + 0.45, start + span),
        lineIdx,
        cutIdx: i,
        shotIdx: 0,
        seed: hashStr(w.toUpperCase()) + lineIdx * 131 + i * 17.3,
      });
    });
    return shots;
  }

  // Merge very close words into short phrases ("I SAID", "TO ME", "SEE CLEARLY")
  const groups: LyricToken[][] = [];
  let cur: LyricToken[] = [];
  for (const tk of tokens) {
    const prev = cur[cur.length - 1];
    const curLen = cur.reduce((acc, x) => acc + x.text.length + 1, 0);
    if (prev && tk.start !== prev.start) {
      groups.push(cur);
      cur = [];
    }
    cur.push(tk);
  }
  if (cur.length > 0) groups.push(cur);

  const shots: WordShot[] = [];
  for (let g = 0; g < groups.length; g += 1) {
    const group = groups[g];
    const start = Number.isFinite(group[0].start) ? group[0].start : lineStart;
    const nextStart = g + 1 < groups.length ? groups[g + 1][0].start : Number.POSITIVE_INFINITY;
    const lastTok = group[group.length - 1];
    const groupEnd = Math.max(start + 0.45, Number.isFinite(lastTok.end) ? lastTok.end : start + 0.6);
    let windowEnd = groupEnd;
    if (Number.isFinite(nextStart) && nextStart > start) {
      windowEnd = Math.min(nextStart, groupEnd + 0.4);
    } else {
      windowEnd = Math.max(groupEnd, start + 0.85);
    }
    windowEnd = Math.min(windowEnd, lineEnd + 0.45);
    windowEnd = Math.min(nextStart, Math.max(windowEnd, start + 0.4));

    // Cut every 0.5-1.1 seconds: long words are re-cut in a new place/angle
    const span = windowEnd - start;
    const shotCount = Math.max(1, Math.ceil(span / 1.08));
    const shotLen = span / shotCount;
    const text = group.map((x) => x.text.trim()).join(' ');
    for (let s = 0; s < shotCount; s += 1) {
      shots.push({
        text,
        start: start + s * shotLen,
        end: start + (s + 1) * shotLen,
        lineIdx,
        cutIdx: g,
        shotIdx: s,
        seed: hashStr(text.toUpperCase()) + lineIdx * 131 + g * 17.3 + s * 53.7,
      });
    }
  }
  return shots;
}

function findActiveWordShot(lines: LyricLine[], t: number): ActiveWordShot | null {
  const lineIdx = findActiveLine(lines, t);
  if (lineIdx < 0) return null;
  const shots = buildWordShotsForLine(lines[lineIdx], lineIdx);
  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i];
    if (t >= shot.start && t < shot.end) {
      return {shot, local: t - shot.start, dur: Math.max(0.01, shot.end - shot.start)};
    }
  }
  return null;
}

type CosmicGlowKind = 'teal' | 'magenta' | 'blue' | 'white' | 'warm';
const cosmicGlowSprites: Partial<Record<CosmicGlowKind, HTMLCanvasElement>> = {};

function getCosmicGlowSprite(kind: CosmicGlowKind): HTMLCanvasElement {
  const cached = cosmicGlowSprites[kind];
  if (cached) return cached;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const palette: Record<CosmicGlowKind, [number, number, number]> = {
      teal: [20, 236, 222],
      magenta: [255, 45, 212],
      blue: [70, 132, 255],
      white: [225, 240, 255],
      warm: [255, 90, 200],
    };
    const [r, gg, b] = palette[kind];
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, `rgba(${r}, ${gg}, ${b}, 1)`);
    grad.addColorStop(0.35, `rgba(${r}, ${gg}, ${b}, 0.45)`);
    grad.addColorStop(0.7, `rgba(${r}, ${gg}, ${b}, 0.12)`);
    grad.addColorStop(1, `rgba(${r}, ${gg}, ${b}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  cosmicGlowSprites[kind] = c;
  return c;
}

/** Fast cached radial glow (drawImage of a 256px sprite) instead of building gradients every frame */
function drawCosmicGlow(
  ctx: CanvasRenderingContext2D,
  kind: CosmicGlowKind,
  cx: number,
  cy: number,
  radius: number,
  alpha: number
): void {
  if (alpha <= 0.004 || radius <= 0) return;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(getCosmicGlowSprite(kind), cx - radius, cy - radius, radius * 2, radius * 2);
}

let cosmicBackdropCanvas: HTMLCanvasElement | null = null;

function drawCosmicScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  strength: number,
  active: ActiveWordShot | null
): void {
  const s = clamp(strength, 0, 1);
  const maxDim = Math.max(w, h);
  const cx = w / 2;
  const cy = h * 0.46;

  // Smooth gradients and glows (space, clouds, bursts, lens flare) are painted on a
  // third-resolution backdrop and upscaled: much faster on phones, same soft look.
  const bw = Math.max(96, Math.round(w / 3));
  const bh = Math.max(160, Math.round(h / 3));
  let backdrop = cosmicBackdropCanvas;
  if (!backdrop) {
    backdrop = document.createElement('canvas');
    cosmicBackdropCanvas = backdrop;
  }
  if (backdrop.width !== bw) backdrop.width = bw;
  if (backdrop.height !== bh) backdrop.height = bh;
  const bctx = backdrop.getContext('2d');
  if (bctx) {
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.globalAlpha = 1;
    bctx.globalCompositeOperation = 'source-over';
    bctx.clearRect(0, 0, bw, bh);
    bctx.save();
    bctx.scale(bw / w, bh / h);

    // Deep space gradient
    const bg = bctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, maxDim * 0.78);
    bg.addColorStop(0, `rgba(13, 7, 38, ${(0.94 * s).toFixed(3)})`);
    bg.addColorStop(0.5, `rgba(6, 3, 18, ${(0.9 * s).toFixed(3)})`);
    bg.addColorStop(1, `rgba(2, 1, 6, ${(0.92 * s).toFixed(3)})`);
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, w, h);

    // Bright teal and magenta light clouds, drifting and pulsing (cached glow sprites)
    const clouds = [
      {kind: 'teal' as CosmicGlowKind, x: 0.24 + 0.11 * Math.sin(t * 0.34), y: 0.27 + 0.08 * Math.cos(t * 0.28), rad: 0.62},
      {kind: 'magenta' as CosmicGlowKind, x: 0.78 + 0.09 * Math.cos(t * 0.3 + 1), y: 0.33 + 0.09 * Math.sin(t * 0.32), rad: 0.58},
      {kind: 'blue' as CosmicGlowKind, x: 0.53 + 0.12 * Math.sin(t * 0.22 + 2), y: 0.72 + 0.08 * Math.cos(t * 0.25), rad: 0.62},
      {kind: 'warm' as CosmicGlowKind, x: 0.19 + 0.08 * Math.cos(t * 0.38 + 3), y: 0.78 + 0.05 * Math.sin(t * 0.27), rad: 0.5},
      {kind: 'teal' as CosmicGlowKind, x: 0.74 + 0.1 * Math.sin(t * 0.26 + 4), y: 0.64 + 0.08 * Math.cos(t * 0.23), rad: 0.48},
    ];
    bctx.save();
    bctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < clouds.length; i += 1) {
      const cl = clouds[i];
      const pulse = 0.34 + 0.1 * Math.sin(t * 1.15 + i * 1.9);
      drawCosmicGlow(bctx, cl.kind, w * cl.x, h * cl.y, maxDim * cl.rad * 0.8, pulse * s);
    }

    // Ambient light bursts every ~1.9s
    const burstPeriod = 1.9;
    const burstPhase = (t % burstPeriod) / burstPeriod;
    if (burstPhase < 0.34 && s > 0.1) {
      const burstSeed = Math.floor(t / burstPeriod) * 7.13 + 1;
      const bx = w * (0.16 + hash01(burstSeed) * 0.68);
      const by = h * (0.16 + hash01(burstSeed + 2) * 0.62);
      const br = maxDim * (0.2 + burstPhase * 1.05);
      const a = (1 - burstPhase / 0.34) * 0.75 * s;
      drawCosmicGlow(bctx, Math.floor(burstSeed) % 2 === 0 ? 'teal' : 'magenta', bx, by, br, a);
    }

    // Burst synced to each word cut, right behind the word
    if (active && active.local < 0.55 && s > 0.1) {
      const p = active.local / 0.55;
      const bx = w * (0.22 + 0.56 * hash01(active.shot.seed + 1));
      const by = h * (0.26 + 0.46 * hash01(active.shot.seed + 2));
      const br = maxDim * (0.2 + p * 0.7);
      const a = Math.pow(1 - p, 2) * 0.95 * s;
      drawCosmicGlow(bctx, Math.floor(active.shot.seed) % 2 === 0 ? 'teal' : 'magenta', bx, by, br, a);
    }

    // Lens flare drifting across the frame (cached glow sprites + one light streak)
    const fx = w * (0.28 + 0.44 * (0.5 + 0.5 * Math.sin(t * 0.42 + 0.4)));
    const fy = h * (0.2 + 0.16 * Math.sin(t * 0.35 + 1.7));
    const fr = maxDim * 0.13;
    drawCosmicGlow(bctx, 'white', fx, fy, fr, 0.95 * s);
    drawCosmicGlow(bctx, 'warm', fx, fy, fr * 1.5, 0.4 * s);
    const streak = bctx.createLinearGradient(fx - w * 0.36, fy, fx + w * 0.36, fy);
    streak.addColorStop(0, 'rgba(160, 230, 255, 0)');
    streak.addColorStop(0.5, `rgba(190, 240, 255, ${(0.55 * s).toFixed(3)})`);
    streak.addColorStop(1, 'rgba(160, 230, 255, 0)');
    bctx.globalAlpha = 1;
    bctx.fillStyle = streak;
    bctx.fillRect(fx - w * 0.36, fy - h * 0.0035, w * 0.72, h * 0.007);
    for (let i = 1; i <= 4; i += 1) {
      const gx = w * 0.5 + (fx - w * 0.5) * -i * 0.5;
      const gy = h * 0.45 + (fy - h * 0.45) * -i * 0.5;
      const gr = fr * (0.28 + i * 0.1);
      drawCosmicGlow(bctx, i % 2 === 0 ? 'teal' : 'magenta', gx, gy, gr, 0.42 * s);
    }
    bctx.restore();
    bctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(backdrop, 0, 0, w, h);
    ctx.restore();
  }

  // Real starfield: 3 depth layers flying outward from the centre with trails
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const starScale = Math.max(0.6, w / 1080);
  const maxR = Math.hypot(w, h) * 0.62;
  const warpCount = 120;
  for (let i = 0; i < warpCount; i += 1) {
    const layer = i % 3;
    const speed = 0.06 + layer * 0.045 + hash01(i * 2.31 + 7) * 0.04;
    const phase = (t * speed + hash01(i * 1.73 + 3)) % 1;
    const ang = hash01(i * 4.13 + 2) * Math.PI * 2;
    const r = Math.pow(phase, 1.75) * maxR;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r * 1.08;
    const tw = 0.55 + 0.45 * Math.sin(t * (2.4 + hash01(i * 3.1) * 3.5) + i * 1.3);
    const size = (0.65 + layer * 0.7 + phase * (1.1 + layer * 0.85)) * starScale * 1.55;
    const alpha = clamp((0.22 + phase * 0.78) * tw * s, 0, 1);

    if (layer >= 1 && phase > 0.07) {
      const prevPhase = Math.max(0, phase - (0.028 + layer * 0.014));
      const pr = Math.pow(prevPhase, 1.75) * maxR;
      const px = cx + Math.cos(ang) * pr;
      const py = cy + Math.sin(ang) * pr * 1.08;
      ctx.globalAlpha = 1;
      ctx.strokeStyle =
        i % 4 === 0
          ? `rgba(255, 160, 240, ${(alpha * 0.8).toFixed(3)})`
          : `rgba(190, 230, 255, ${(alpha * 0.8).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, size * 0.55);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
    }

    ctx.globalAlpha = alpha;
    ctx.fillStyle = i % 6 === 0 ? '#c9e9ff' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();

    if (layer === 2 && size > 2.2 && i % 4 === 0) {
      drawCosmicGlow(ctx, 'white', x, y, size * 5, alpha * 0.55);
    }
  }
  ctx.restore();

  // Twinkling glint stars
  ctx.save();
  for (let i = 0; i < 42; i += 1) {
    const x = hash01(i * 3.71 + 1) * w;
    const y = hash01(i * 7.13 + 4) * h;
    const r = (0.6 + hash01(i * 1.3 + 2) * 1.6) * starScale * 1.3;
    const tw = 0.2 + 0.8 * Math.abs(Math.sin(t * (0.7 + hash01(i) * 1.8) + i * 1.7));
    ctx.globalAlpha = 0.6 * tw * s;
    ctx.fillStyle = i % 5 === 0 ? '#cfe8ff' : '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (i % 9 === 0 && tw > 0.78) {
      ctx.globalAlpha = 0.55 * tw * s;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, r * 0.45);
      ctx.beginPath();
      ctx.moveTo(x - r * 4.5, y);
      ctx.lineTo(x + r * 4.5, y);
      ctx.moveTo(x, y - r * 4.5);
      ctx.lineTo(x, y + r * 4.5);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Shooting star every ~2.6s
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const shootPeriod = 2.6;
  const shootLocal = t % shootPeriod;
  if (shootLocal < 0.55) {
    const p = shootLocal / 0.55;
    const idx = Math.floor(t / shootPeriod);
    const sx = w * (0.08 + hash01(idx * 5.7 + 1) * 0.55);
    const sy = h * (0.06 + hash01(idx * 3.3 + 2) * 0.34);
    const dir = 0.42 + hash01(idx * 7.1 + 3) * 0.3;
    const dist = maxDim * 0.62;
    const hx = sx + Math.cos(dir) * dist * p;
    const hy = sy + Math.sin(dir) * dist * p;
    const tx = hx - Math.cos(dir) * maxDim * 0.16;
    const ty = hy - Math.sin(dir) * maxDim * 0.16;
    const sg = ctx.createLinearGradient(tx, ty, hx, hy);
    sg.addColorStop(0, 'rgba(160, 225, 255, 0)');
    sg.addColorStop(1, `rgba(255, 255, 255, ${(0.9 * s * (1 - p * 0.6)).toFixed(3)})`);
    ctx.strokeStyle = sg;
    ctx.lineWidth = Math.max(2, w * 0.005);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(160, 225, 255, 0.9)';
    ctx.shadowBlur = w * 0.025;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCosmicWord(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  active: ActiveWordShot
): void {
  const {shot, local, dur} = active;
  const text = shot.text.toUpperCase();
  if (!text) return;
  const baseSize = Math.min(w * 0.225, h * 0.12);
  const fontAt = (size: number) => `900 ${Math.round(size)}px ${SANS_FONT}`;
  const stretch = 1.1;

  ctx.save();
  ctx.font = fontAt(100);
  const ratio = Math.max(0.1, ctx.measureText(text).width / 100);
  ctx.restore();
  const maxW = w * 0.76;
  const fontSize = Math.max(24, Math.min(baseSize, maxW / (ratio * stretch)));

  // Per-letter metrics at the final size
  ctx.save();
  ctx.font = fontAt(fontSize);
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  ctx.restore();
  const tracking = fontSize * 0.015;
  const totalW = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);

  const seed = shot.seed;
  // Strong zoom punch on every cut, then slow push-in
  const p = clamp(local / 0.16, 0, 1);
  const pe = easeOutCubic(p);
  const punch = 1 - pe;
  const push = 1 + 0.1 * clamp(local / Math.max(0.3, dur), 0, 1);
  const scaleCap = Math.max(1.05, (w * 0.96) / Math.max(1, totalW * stretch));
  const scale = Math.min((1 + 0.8 * punch) * push, scaleCap);

  // Different place and angle for every shot
  const px = w * (0.22 + 0.56 * hash01(seed + 1));
  const py = h * (0.26 + 0.46 * hash01(seed + 2));
  const baseAngle = (hash01(seed + 3) - 0.5) * 0.56;
  const baseYaw = (hash01(seed + 4) - 0.5) * 1.1;
  const yaw = baseYaw + Math.sin(local * 3.4 + seed) * 0.32 + punch * 0.5;
  const pitch = (hash01(seed + 5) - 0.5) * 0.4 + Math.sin(local * 2.8 + seed) * 0.1;
  const angle =
    baseAngle + Math.sin(local * 2.2 + seed) * 0.055 + (hash01(seed + 9) - 0.5) * 0.16 * punch;

  // Drift + float during the shot so the word never sits still
  const driftDir = hash01(seed + 10) * Math.PI * 2;
  const driftP = clamp(local / Math.max(0.3, dur), 0, 1);
  const floatX = Math.sin(local * 4.2 + seed) * w * 0.012;
  const floatY = Math.cos(local * 3.6 + seed * 1.3) * h * 0.01;

  // Short shake right after the cut
  const shakeAmp = Math.max(0, 1 - local / 0.24) * w * 0.028;
  const frame = Math.floor((shot.start + local) * 60);
  const shakeX = (hash01(frame * 2.7 + seed) - 0.5) * 2 * shakeAmp;
  const shakeY = (hash01(frame * 4.9 + seed + 5) - 0.5) * 2 * shakeAmp;

  // Fit the rotated, scaled word fully inside the frame so no letter is ever cut off
  const cosA = Math.abs(Math.cos(angle));
  const sinA = Math.abs(Math.sin(angle));
  const wordW = totalW * stretch * scale;
  const wordH = fontSize * 0.82 * scale;
  const extX = (wordW / 2) * cosA + (wordH / 2) * sinA + w * 0.02;
  const extY = (wordH / 2) * cosA + (wordW / 2) * sinA + h * 0.015;
  const pxTarget = px + Math.cos(driftDir) * w * 0.05 * driftP + floatX + shakeX;
  const pyTarget = py + Math.sin(driftDir) * h * 0.04 * driftP + floatY + shakeY;
  const cx = extX * 2 >= w ? w / 2 : clamp(pxTarget, extX, w - extX);
  const cy = extY * 2 >= h ? h / 2 : clamp(pyTarget, extY, h - extY);

  const alpha = clamp(0.3 + 0.7 * easeOutCubic(clamp(local / 0.09, 0, 1)), 0, 1);
  const ribbon = hash01(seed + 6) > 0.35;
  const depthColor = hash01(seed + 7) < 0.5 ? 'rgba(20, 215, 210, 0.9)' : 'rgba(255, 45, 205, 0.9)';
  const depthDark = 'rgba(16, 12, 48, 0.95)';

  // Soft blue-white halo behind the whole word (much cheaper than per-letter shadows)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawCosmicGlow(ctx, 'white', cx, cy, Math.max(wordW * 0.66, fontSize * 2.2), 0.34 * alpha);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const cosYaw = clamp(Math.cos(yaw), 0.55, 1);
  ctx.transform(cosYaw, 0, Math.sin(yaw) * 0.28, 1, 0, 0);
  ctx.scale(scale * stretch, scale);
  ctx.font = fontAt(fontSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (ribbon) {
    // Moving thin white light ribbon behind the text
    const rw = Math.max(fontSize * 2.4, totalW * 0.78);
    const amp = fontSize * 0.34;
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.shadowColor = 'rgba(160, 225, 255, 0.95)';
    ctx.shadowBlur = fontSize * 0.5;
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass += 1) {
      ctx.beginPath();
      for (let i = 0; i <= 48; i += 1) {
        const u = i / 48;
        const rx = -rw + u * rw * 2;
        const ry =
          Math.sin(u * Math.PI * 2.6 + local * 5.2 + seed) * amp * (0.35 + 0.65 * Math.sin(u * Math.PI));
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.strokeStyle = pass === 0 ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.95)';
      ctx.lineWidth = pass === 0 ? Math.max(4, fontSize * 0.07) : Math.max(1.5, fontSize * 0.02);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3D depth vector
  const depthLen = fontSize * 0.24;
  const depthX = -Math.sin(yaw) * depthLen;
  const depthY = (0.3 + Math.sin(pitch) * 0.6) * depthLen;
  const layers = 3;

  let cursor = -totalW / 2;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const cw = widths[i];
    const charX = cursor + cw / 2;
    cursor += cw + tracking;
    if (!ch.trim()) continue;

    // Per-letter staggered entrance + continuous idle bob/wobble
    const delay = i / Math.max(1, chars.length - 1) * Math.min(0.12, dur * 0.16);
    const lp = clamp((local - delay) / Math.min(0.15, dur * 0.24) + 0.22, 0, 1);
    const le = easeOutCubic(lp);
    const lSeed = seed + i * 13.7;
    const ox = (hash01(lSeed + 1) - 0.5) * fontSize * 0.9 * (1 - le);
    const oy =
      (hash01(lSeed + 2) - 0.5) * fontSize * 0.9 * (1 - le) +
      Math.sin(local * 3.4 + i * 0.8) * fontSize * 0.025;
    const lScale = 0.4 + 0.6 * le;
    const lRot = (hash01(lSeed + 3) - 0.5) * 1.4 * (1 - le) + Math.sin(local * 2.8 + i) * 0.025;
    const lAlpha = alpha * clamp(lp * 1.4, 0, 1);
    if (lAlpha <= 0.01) continue;

    ctx.save();
    ctx.translate(charX + ox, oy);
    ctx.rotate(lRot);
    ctx.scale(lScale, lScale);
    ctx.globalAlpha = lAlpha;

    // 3D extruded back layers
    for (let l = layers; l >= 1; l -= 1) {
      const k = l / layers;
      ctx.fillStyle = k > 0.4 ? depthDark : depthColor;
      ctx.globalAlpha = lAlpha * (0.5 + 0.4 * (1 - k));
      ctx.fillText(ch, depthX * k, depthY * k);
    }

    // Teal / magenta chromatic rim
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = lAlpha * 0.6;
    ctx.fillStyle = 'rgba(40, 220, 220, 0.7)';
    ctx.fillText(ch, -fontSize * 0.022, 0);
    ctx.fillStyle = 'rgba(255, 50, 210, 0.65)';
    ctx.fillText(ch, fontSize * 0.022, 0);
    ctx.restore();

    // Front cream face (halo already painted behind the word)
    ctx.save();
    ctx.globalAlpha = lAlpha;
    ctx.fillStyle = '#FFF2D2';
    ctx.fillText(ch, 0, 0);
    ctx.restore();

    ctx.restore();
  }
  ctx.restore();
}

function renderCosmicTemplate(p: CodeTemplateFrameParams): void {
  const {ctx, width: w, height: h, time: t, duration, settings, lines} = p;
  const darkness = clamp(settings.bgDarkness ?? 0.68, 0.3, 0.9);
  const active = findActiveWordShot(lines, t);

  // Camera shake right after each cut (whole scene, slightly overscanned)
  let shakeX = 0;
  let shakeY = 0;
  if (active) {
    const amp = Math.max(0, 1 - active.local / 0.22) * w * 0.02;
    if (amp > 0.01) {
      const f = Math.floor(t * 60);
      shakeX = (hash01(f * 3.13 + active.shot.seed) - 0.5) * 2 * amp;
      shakeY = (hash01(f * 5.71 + active.shot.seed + 7) - 0.5) * 2 * amp;
    }
  }

  ctx.save();
  ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
  ctx.scale(1.04, 1.04);
  ctx.translate(-w / 2, -h / 2);

  ctx.fillStyle = '#020106';
  ctx.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);

  // Optional user background photo / video, then the cosmic layer over it
  let hasMedia = false;
  if (p.bgVideo) {
    hasMedia = drawCoverMedia(ctx, p.bgVideo, w, h, 1.03 + 0.03 * Math.sin(t * 0.2), 1) || hasMedia;
  }
  if (!hasMedia && p.bgImage) {
    hasMedia = drawCoverMedia(ctx, p.bgImage, w, h, 1.04 + 0.06 * (0.5 + 0.5 * Math.sin(t * 0.09)), 1) || hasMedia;
  }
  if (hasMedia) {
    ctx.fillStyle = `rgba(2, 1, 6, ${clamp(darkness, 0.3, 0.9).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  drawCosmicScene(ctx, w, h, t, hasMedia ? 0.7 : 1, active);
  drawVignette(ctx, w, h, 0.55);

  if (active) {
    drawCosmicWord(ctx, w, h, active);
  }

  ctx.restore();

  drawGrain(ctx, w, h, t, settings.grainIntensity ?? 0.18);
  fadeToBlack(ctx, w, h, duration, t);
}

// ============================================================

export function isCodeTemplateTheme(theme: VisualSettings['theme']): boolean {
  return (
    theme === 'kod-sher' ||
    theme === 'editor' ||
    theme === 'neon-terminal' ||
    theme === 'real-code' ||
    theme === 'cosmic-3d'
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
  if (theme === 'cosmic-3d') {
    renderCosmicTemplate(params);
    return;
  }
  renderNeonTerminal(params);
}
