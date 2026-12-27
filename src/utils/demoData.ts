import type {LyricLine, ProjectData, TokenRole} from '../types';
import {DEFAULT_SETTINGS} from './formatter';

export const DEMO_MEDIA_URL = '/assets/aistudio/Trimmed-Wham-Last-Christmas-720p_c0ad3f72.mp4';

interface DemoWordSpec {
  t: string;
  s: number;
  e: number;
  r: TokenRole;
}

function makeDemoLine(id: string, kind: 'comment' | 'code', words: DemoWordSpec[]): LyricLine {
  return {
    id,
    kind,
    start: words[0].s,
    end: words[words.length - 1].e,
    rawText: words.map((w) => w.t).join(' '),
    tokens: words.map((w, idx) => ({
      id: `${id}_w${idx}`,
      text: w.t,
      start: w.s,
      end: w.e,
      role: w.r,
    })),
  };
}

export function createDemoProject(): ProjectData {
  const now = Date.now();
  return {
    id: 'demo_last_christmas',
    name: 'Last Christmas (Demo)',
    fileName: 'trimmed_wham_last_.js',
    audioName: 'Trimmed-Wham-Last-Christmas-720p.mp4',
    audioSourceType: 'demo',
    audioMimeType: 'video/mp4',
    duration: 46.0,
    language: 'en',
    createdAt: now,
    updatedAt: now,
    settings: {
      ...DEFAULT_SETTINGS,
      theme: 'js-code',
      aspectRatio: '9:16',
      cursorLabel: 'me',
      outroTitle: 'TRIMMED_WHAM___LAST',
      outroSubtitle: 'kodlyric studio',
    },
    lines: [
      makeDemoLine('dm_1', 'comment', [
        {t: 'last', s: 2.3, e: 3.1, r: 'muted'},
        {t: 'christmas', s: 3.1, e: 4.1, r: 'muted'},
        {t: 'i', s: 4.1, e: 4.45, r: 'accent'},
        {t: 'gave', s: 4.45, e: 4.9, r: 'muted'},
        {t: 'you', s: 4.9, e: 5.3, r: 'accent'},
        {t: 'my', s: 5.3, e: 5.65, r: 'muted'},
      ]),
      makeDemoLine('dm_2', 'code', [
        {t: 'heart', s: 5.65, e: 6.4, r: 'normal'},
        {t: 'but', s: 6.4, e: 6.8, r: 'normal'},
        {t: 'the', s: 6.8, e: 7.1, r: 'normal'},
        {t: 'very', s: 7.1, e: 7.55, r: 'normal'},
        {t: 'next', s: 7.55, e: 8.0, r: 'normal'},
        {t: 'day', s: 8.0, e: 8.7, r: 'argument'},
      ]),
      makeDemoLine('dm_3', 'code', [
        {t: 'you', s: 8.75, e: 9.2, r: 'accent'},
        {t: 'gave', s: 9.2, e: 9.6, r: 'normal'},
        {t: 'it', s: 9.6, e: 9.9, r: 'normal'},
        {t: 'away', s: 9.9, e: 10.65, r: 'normal'},
        {t: 'this', s: 10.65, e: 11.4, r: 'normal'},
        {t: 'year', s: 11.4, e: 12.6, r: 'argument'},
      ]),
      makeDemoLine('dm_4', 'code', [
        {t: 'to', s: 12.9, e: 13.4, r: 'normal'},
        {t: 'shed', s: 13.4, e: 13.9, r: 'accent'},
        {t: 'me', s: 13.9, e: 14.3, r: 'accent'},
        {t: 'from', s: 14.3, e: 14.7, r: 'normal'},
        {t: 'tears', s: 14.7, e: 15.2, r: 'normal'},
        {t: 'ill', s: 15.2, e: 15.8, r: 'accent'},
      ]),
      makeDemoLine('dm_5', 'comment', [
        {t: 'give', s: 16.0, e: 16.45, r: 'muted'},
        {t: 'it', s: 16.45, e: 16.7, r: 'muted'},
        {t: 'to', s: 16.7, e: 17.0, r: 'muted'},
        {t: 'someone', s: 17.0, e: 17.7, r: 'muted'},
        {t: 'special', s: 17.7, e: 18.8, r: 'muted'},
        {t: 'last', s: 18.8, e: 20.6, r: 'muted'},
      ]),
      makeDemoLine('dm_6', 'code', [
        {t: 'christmas', s: 20.8, e: 21.8, r: 'normal'},
        {t: 'i', s: 21.8, e: 22.1, r: 'accent'},
        {t: 'gave', s: 22.1, e: 22.5, r: 'accent'},
        {t: 'you', s: 22.5, e: 22.9, r: 'accent'},
        {t: 'my', s: 22.9, e: 23.3, r: 'accent'},
        {t: 'heart', s: 23.3, e: 24.0, r: 'normal'},
      ]),
      makeDemoLine('dm_7', 'code', [
        {t: 'but', s: 24.1, e: 24.5, r: 'normal'},
        {t: 'the', s: 24.5, e: 24.8, r: 'normal'},
        {t: 'very', s: 24.8, e: 25.25, r: 'normal'},
        {t: 'next', s: 25.25, e: 25.7, r: 'normal'},
        {t: 'day', s: 25.7, e: 26.3, r: 'normal'},
        {t: 'you', s: 26.3, e: 27.1, r: 'accent'},
      ]),
      makeDemoLine('dm_8', 'code', [
        {t: 'gave', s: 27.2, e: 27.7, r: 'normal'},
        {t: 'it', s: 27.7, e: 28.0, r: 'normal'},
        {t: 'away', s: 28.0, e: 28.9, r: 'normal'},
        {t: 'this', s: 28.9, e: 29.7, r: 'normal'},
        {t: 'year', s: 29.7, e: 30.8, r: 'normal'},
        {t: 'to', s: 30.8, e: 31.4, r: 'argument'},
      ]),
      makeDemoLine('dm_9', 'comment', [
        {t: 'save', s: 31.5, e: 32.0, r: 'muted'},
        {t: 'me', s: 32.0, e: 32.5, r: 'accent'},
        {t: 'from', s: 32.5, e: 33.0, r: 'muted'},
        {t: 'tears', s: 33.0, e: 33.6, r: 'muted'},
        {t: 'ill', s: 33.6, e: 34.1, r: 'accent'},
        {t: 'give', s: 34.1, e: 34.6, r: 'muted'},
      ]),
      makeDemoLine('dm_10', 'code', [
        {t: 'it', s: 34.7, e: 35.1, r: 'normal'},
        {t: 'to', s: 35.1, e: 35.4, r: 'normal'},
        {t: 'someone', s: 35.4, e: 36.2, r: 'normal'},
        {t: 'special', s: 36.2, e: 37.9, r: 'argument'},
      ]),
    ],
  };
}
