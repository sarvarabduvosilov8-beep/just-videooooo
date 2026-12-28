import type {
  LineKind,
  LyricLine,
  RawGroqSegment,
  RawGroqWord,
  ThemeMode,
  TokenRole,
  VisualSettings,
  WordToken,
} from '../types';

export const DEFAULT_SETTINGS: VisualSettings = {
  theme: 'js-code',
  aspectRatio: '9:16',
  fontSize: 44,
  accentColor: '#EF3B4F',
  argColor: '#E9C46A',
  cursorLabel: 'me',
  showCursorLabel: true,
  showHeaderBar: true,
  showLineNumbers: true,
  glowIntensity: 0.72,
  grainIntensity: 0.16,
  cameraZoom: 1.15,
  cameraFollow: true,
  typingMode: 'char',
  outroEnabled: true,
  outroDuration: 3.4,
  outroTitle: 'TRIMMED_WHAM___LAST',
  outroSubtitle: 'kodlyric studio',
  bgImageBlur: 6,
  bgImageDim: 0.58,
  bgImageScale: 1.05,
  bgImageKenBurns: true,
  bgFrameOpacity: 0.78,
  templateMode: 'slow',
  glitchIntensity: 0.55,
  brandName: 'JUSTVIDEO',
  tagline: 'kod uslubidagi lirika',
  handle: '@justvideo',
  songLine: '',
  bgDarkness: 0.6,
  useAiImages: true,
  codeLang: 'js',
  exportQuality: '1080p',
  cinemaTheme: 'energy',
  cinemaFont: 'montserrat',
  cinemaCameraIntensity: 0.6,
  cinemaParticleAmount: 0.6,
  cinemaGlow: 0.65,
  cinemaKeyWords: [],
};

const ACCENT_WORDS = new Set([
  'i',
  'me',
  'my',
  'you',
  'your',
  'ill',
  "i'll",
  'im',
  "i'm",
  'love',
  'heart',
  'save',
  'gave',
  'tears',
  'men',
  'meni',
  'mening',
  'sen',
  'seni',
  'sening',
  'biz',
  'sevgi',
  'yurak',
  'qalb',
  'baxt',
  'vaqt',
  'tun',
  'kun',
  'yoq',
  "yo'q",
  'bor',
  'я',
  'ты',
  'мой',
  'твой',
  'любовь',
  'сердце',
]);

let idCounter = 1;
export function makeId(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function cleanWord(raw: string): string {
  return raw.replace(/^[\s.,!?;:"'()[\]{}]+|[\s.,!?;:"'()[\]{}]+$/g, '');
}

export function toJsIdentifier(text: string): string {
  const cleaned = text
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim();
  if (!cleaned) return 'word';
  const parts = cleaned.split(/[\s-]+/).filter(Boolean);
  return parts
    .map((part, idx) => {
      const lower = part.toLowerCase();
      return idx === 0 ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}

export function pickTokenRole(word: string, index: number, total: number, kind: LineKind): TokenRole {
  if (kind === 'comment') {
    const clean = cleanWord(word).toLowerCase();
    if (ACCENT_WORDS.has(clean)) return 'accent';
    return 'muted';
  }
  const clean = cleanWord(word).toLowerCase();
  if (kind === 'code' && index === total - 1 && total >= 3) {
    return 'argument';
  }
  if (ACCENT_WORDS.has(clean)) return 'accent';
  return 'normal';
}

export function buildLinesFromGroq(
  words: RawGroqWord[],
  segments: RawGroqSegment[] = [],
  pattern: 'mixed' | 'code' | 'comment' | 'plain' = 'mixed'
): LyricLine[] {
  const validWords = words.filter((w) => w.word && w.word.trim().length > 0);
  if (validWords.length === 0) return [];

  const groups: RawGroqWord[][] = [];

  if (segments.length > 0) {
    // Group words into natural short lyric lines using segment boundaries & pause gaps
    let current: RawGroqWord[] = [];
    for (let i = 0; i < validWords.length; i += 1) {
      const w = validWords[i];
      const prev = validWords[i - 1];
      const gap = prev ? w.start - prev.end : 0;
      const crossedSegment =
        prev &&
        segments.some((s) => prev.start < s.end - 0.05 && w.start >= s.end - 0.08);
      const currentChars = current.reduce((acc, item) => acc + item.word.length + 1, 0);

      if (current.length > 0 && (gap > 0.55 || crossedSegment || current.length >= 6 || currentChars > 34)) {
        groups.push(current);
        current = [];
      }
      current.push(w);
    }
    if (current.length > 0) groups.push(current);
  } else {
    let current: RawGroqWord[] = [];
    for (let i = 0; i < validWords.length; i += 1) {
      const w = validWords[i];
      const prev = validWords[i - 1];
      const gap = prev ? w.start - prev.end : 0;
      const currentChars = current.reduce((acc, item) => acc + item.word.length + 1, 0);

      if (current.length > 0 && (gap > 0.5 || current.length >= 5 || currentChars > 32)) {
        groups.push(current);
        current = [];
      }
      current.push(w);
    }
    if (current.length > 0) groups.push(current);
  }

  return groups.map((group, lineIdx) => {
    let kind: LineKind = 'code';
    if (pattern === 'comment') kind = 'comment';
    else if (pattern === 'plain') kind = 'plain';
    else if (pattern === 'code') kind = 'code';
    else kind = lineIdx % 4 === 0 ? 'comment' : 'code';

    const tokens: WordToken[] = group.map((w, idx) => ({
      id: makeId('tok'),
      text: cleanWord(w.word) || w.word.trim(),
      start: Number(w.start.toFixed(3)),
      end: Number(Math.max(w.start + 0.08, w.end).toFixed(3)),
      role: pickTokenRole(w.word, idx, group.length, kind),
    }));

    return {
      id: makeId('ln'),
      kind,
      start: tokens[0].start,
      end: tokens[tokens.length - 1].end,
      tokens,
      rawText: group.map((g) => g.word.trim()).join(' '),
    };
  });
}

export function buildLinesFromPlainText(text: string, totalDuration: number): LyricLine[] {
  const rawLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return [];

  const safeDur = Math.max(rawLines.length * 1.6, totalDuration || rawLines.length * 2.6);
  const perLine = safeDur / rawLines.length;

  return rawLines.map((lineText, lineIdx) => {
    const start = Number((lineIdx * perLine).toFixed(2));
    const end = Number((start + perLine * 0.92).toFixed(2));
    const isComment = lineText.startsWith('//');
    const cleanLine = isComment ? lineText.replace(/^\/\/\s*/, '') : lineText;
    const words = cleanLine.split(/\s+/).filter(Boolean);
    const kind: LineKind = isComment ? 'comment' : lineIdx % 4 === 0 ? 'comment' : 'code';

    const dur = Math.max(0.4, end - start);
    const totalChars = words.reduce((acc, w) => acc + Math.max(1, w.length), 0);
    let cursor = start;

    const tokens: WordToken[] = words.map((w, idx) => {
      const weight = Math.max(1, w.length) / totalChars;
      const wDur = dur * weight;
      const token: WordToken = {
        id: makeId('tok'),
        text: cleanWord(w) || w,
        start: Number(cursor.toFixed(3)),
        end: Number((cursor + wDur).toFixed(3)),
        role: pickTokenRole(w, idx, words.length, kind),
      };
      cursor += wDur;
      return token;
    });

    return {
      id: makeId('ln'),
      kind,
      start,
      end,
      tokens,
      rawText: cleanLine,
    };
  });
}

function parseSrtTimestamp(raw: string): number {
  const m = raw.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0').slice(0, 3));
  return h * 3600 + min * 60 + s + ms / 1000;
}

/** Parses .srt subtitle cues into timed lyric lines with word timings. */
export function buildLinesFromSrt(srtText: string): LyricLine[] {
  const blocks = srtText.replace(/\r/g, '').split(/\n\s*\n/);
  const lines: LyricLine[] = [];
  for (const block of blocks) {
    const rows = block
      .split('\n')
      .map((r) => r.trim())
      .filter(Boolean);
    if (rows.length === 0) continue;
    const timeRowIdx = rows.findIndex((r) => r.includes('-->'));
    if (timeRowIdx < 0) continue;
    const [startRaw, endRaw] = rows[timeRowIdx].split('-->');
    const start = parseSrtTimestamp(startRaw || '');
    const end = Math.max(start + 0.3, parseSrtTimestamp(endRaw || ''));
    const textRows = rows.slice(timeRowIdx + 1).filter((r) => !/^\d+$/.test(r));
    if (textRows.length === 0) continue;
    const lineText = textRows.join(' ').trim();
    const isComment = lineText.startsWith('//') || lineText.startsWith('#');
    const cleanLine = isComment ? lineText.replace(/^(\/\/|#)\s*/, '') : lineText;
    const words = cleanLine.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const kind: LineKind = isComment ? 'comment' : 'code';
    const dur = Math.max(0.3, end - start);
    const totalChars = words.reduce((acc, w) => acc + Math.max(1, w.length), 0);
    let cursor = start;
    const tokens: WordToken[] = words.map((w, idx) => {
      const weight = Math.max(1, w.length) / totalChars;
      const wDur = dur * weight;
      const token: WordToken = {
        id: makeId('tok'),
        text: cleanWord(w) || w,
        start: Number(cursor.toFixed(3)),
        end: Number((cursor + wDur).toFixed(3)),
        role: pickTokenRole(w, idx, words.length, kind),
      };
      cursor += wDur;
      return token;
    });
    lines.push({
      id: makeId('ln'),
      kind,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      tokens,
      rawText: cleanLine,
    });
  }
  return lines.sort((a, b) => a.start - b.start);
}

export function applySmartPattern(
  lines: LyricLine[],
  pattern: 'mixed' | 'code' | 'comment' | 'plain'
): LyricLine[] {
  return lines.map((line, lineIdx) => {
    const kind: LineKind =
      pattern === 'mixed' ? (lineIdx % 4 === 0 ? 'comment' : 'code') : pattern;
    const tokens = line.tokens.map((tok, idx) => ({
      ...tok,
      role: pickTokenRole(tok.text, idx, line.tokens.length, kind),
    }));
    return {...line, kind, tokens};
  });
}

export interface RenderPiece {
  text: string;
  role: TokenRole | 'punctuation';
  tokenIndex: number; // -1 for prefix/suffix punctuation
  start: number;
  end: number;
}

/**
 * Converts a LyricLine into timed character pieces suitable for smooth typing
 * animation across all 3 visual themes (JS kod, Visual Code, Terminal).
 */
export function buildRenderPieces(line: LyricLine, theme: ThemeMode): RenderPiece[] {
  const pieces: RenderPiece[] = [];
  const tokens = line.tokens;
  if (tokens.length === 0) return pieces;

  const lineStart = tokens[0].start;
  const lineEnd = tokens[tokens.length - 1].end;

  if (theme === 'terminal') {
    const prompt = line.kind === 'comment' ? '# ' : '$ ';
    pieces.push({
      text: prompt,
      role: line.kind === 'comment' ? 'muted' : 'accent',
      tokenIndex: -1,
      start: lineStart,
      end: lineStart,
    });
    tokens.forEach((tok, idx) => {
      if (idx > 0) {
        pieces.push({
          text: ' ',
          role: 'punctuation',
          tokenIndex: idx,
          start: tok.start,
          end: tok.start,
        });
      }
      pieces.push({
        text: tok.text.toLowerCase(),
        role: line.kind === 'comment' ? 'muted' : tok.role === 'argument' ? 'argument' : tok.role === 'accent' ? 'accent' : 'normal',
        tokenIndex: idx,
        start: tok.start,
        end: tok.end,
      });
    });
    return pieces;
  }

  if (theme === 'visual-code') {
    if (line.kind === 'comment') {
      pieces.push({
        text: '// ',
        role: 'muted',
        tokenIndex: -1,
        start: lineStart,
        end: lineStart,
      });
    }
    tokens.forEach((tok, idx) => {
      if (idx > 0) {
        pieces.push({
          text: ' ',
          role: 'punctuation',
          tokenIndex: idx,
          start: tok.start,
          end: tok.start,
        });
      }
      pieces.push({
        text: tok.text,
        role: line.kind === 'comment' ? (tok.role === 'accent' ? 'accent' : 'muted') : tok.role,
        tokenIndex: idx,
        start: tok.start,
        end: tok.end,
      });
    });
    return pieces;
  }

  // Signature "js-code" theme matching the reference video
  if (line.kind === 'comment') {
    pieces.push({
      text: '// ',
      role: 'muted',
      tokenIndex: -1,
      start: lineStart,
      end: lineStart,
    });
    tokens.forEach((tok, idx) => {
      if (idx > 0) {
        pieces.push({
          text: ' ',
          role: 'muted',
          tokenIndex: idx,
          start: tok.start,
          end: tok.start,
        });
      }
      pieces.push({
        text: tok.text.toLowerCase(),
        role: tok.role === 'accent' ? 'accent' : 'muted',
        tokenIndex: idx,
        start: tok.start,
        end: tok.end,
      });
    });
    return pieces;
  }

  if (line.kind === 'plain') {
    tokens.forEach((tok, idx) => {
      if (idx > 0) {
        pieces.push({
          text: ' ',
          role: 'punctuation',
          tokenIndex: idx,
          start: tok.start,
          end: tok.start,
        });
      }
      pieces.push({
        text: tok.text.toLowerCase(),
        role: tok.role,
        tokenIndex: idx,
        start: tok.start,
        end: tok.end,
      });
    });
    return pieces;
  }

  // Dot-chained JS expression: e.g. heart.butThe.veryNext(day);
  const count = tokens.length;
  const hasArg = count >= 3;
  const bodyTokens = hasArg ? tokens.slice(0, count - 1) : tokens;
  const argToken = hasArg ? tokens[count - 1] : null;

  // Group body tokens into crisp dot-chained pairs like reference video
  const segments: WordToken[][] = [];
  if (bodyTokens.length <= 2) {
    bodyTokens.forEach((t) => segments.push([t]));
  } else {
    segments.push([bodyTokens[0]]);
    for (let i = 1; i < bodyTokens.length; i += 2) {
      if (i + 1 < bodyTokens.length) {
        segments.push([bodyTokens[i], bodyTokens[i + 1]]);
      } else {
        segments.push([bodyTokens[i]]);
      }
    }
  }

  let runningIdx = 0;
  segments.forEach((seg, segIdx) => {
    if (segIdx > 0) {
      pieces.push({
        text: '.',
        role: 'punctuation',
        tokenIndex: runningIdx,
        start: seg[0].start,
        end: seg[0].start,
      });
    }
    seg.forEach((tok, innerIdx) => {
      const cleaned = toJsIdentifier(tok.text);
      const formatted =
        innerIdx === 0
          ? cleaned
          : cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      pieces.push({
        text: formatted,
        role: tok.role === 'argument' ? 'normal' : tok.role,
        tokenIndex: runningIdx,
        start: tok.start,
        end: tok.end,
      });
      runningIdx += 1;
    });
  });

  if (argToken) {
    pieces.push({
      text: '(',
      role: 'punctuation',
      tokenIndex: count - 1,
      start: argToken.start,
      end: argToken.start,
    });
    pieces.push({
      text: toJsIdentifier(argToken.text),
      role: argToken.role === 'normal' ? 'argument' : argToken.role,
      tokenIndex: count - 1,
      start: argToken.start,
      end: argToken.end,
    });
    pieces.push({
      text: ');',
      role: 'punctuation',
      tokenIndex: count - 1,
      start: argToken.end,
      end: lineEnd,
    });
  } else {
    pieces.push({
      text: ';',
      role: 'punctuation',
      tokenIndex: Math.max(0, count - 1),
      start: lineEnd,
      end: lineEnd,
    });
  }

  return pieces;
}

export function formatTimeShort(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
}

export function formatTimeSrt(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatTimeVtt(seconds: number): string {
  return formatTimeSrt(seconds).replace(',', '.');
}

export function exportLinesToSrt(lines: LyricLine[]): string {
  return lines
    .map((line, i) => {
      const text = line.tokens.map((t) => t.text).join(' ');
      return `${i + 1}\n${formatTimeSrt(line.start)} --> ${formatTimeSrt(line.end)}\n${text}\n`;
    })
    .join('\n');
}

export function exportLinesToVtt(lines: LyricLine[]): string {
  const body = lines
    .map((line) => {
      const text = line.tokens.map((t) => t.text).join(' ');
      return `${formatTimeVtt(line.start)} --> ${formatTimeVtt(line.end)}\n${text}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function slugifyFileName(name: string, ext = '.js'): string {
  const base = name
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 22);
  return `${base || 'lyric_track'}${ext}`;
}

export function makeOutroTitle(name: string): string {
  const base = name
    .replace(/\.[^/.]+$/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return base || 'KODLYRIC_TRACK';
}
