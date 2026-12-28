import * as THREE from 'three';
import {parse as parseFont} from 'opentype.js';

export type CinemaFontId = 'montserrat' | 'russo' | 'play';

export const CINEMA_FONTS: Array<{id: CinemaFontId; label: string; url: string}> = [
  {id: 'montserrat', label: 'Montserrat ExtraBold', url: '/assets/fonts/cinema-montserrat.ttf'},
  {id: 'russo', label: 'Russo One', url: '/assets/fonts/cinema-russo.ttf'},
  {id: 'play', label: 'Play Bold', url: '/assets/fonts/cinema-play.ttf'},
];

export function normalizeCinemaFont(value: unknown): CinemaFontId {
  if (value === 'russo' || value === 'play' || value === 'montserrat') return value;
  return 'montserrat';
}

interface PathCommand {
  type: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

interface OpentypeGlyph {
  advanceWidth?: number;
  getPath(x: number, y: number, fontSize: number): {commands: PathCommand[]};
}

export interface CinemaFont {
  unitsPerEm: number;
  charToGlyphIndex(ch: string): number;
  charToGlyph(ch: string): OpentypeGlyph;
}

const loadedFonts = new Map<CinemaFontId, CinemaFont>();
const fontRequests = new Map<CinemaFontId, Promise<CinemaFont>>();

export function getCinemaFontSync(id: CinemaFontId): CinemaFont | null {
  return loadedFonts.get(id) || null;
}

export function loadCinemaFont(id: CinemaFontId): Promise<CinemaFont> {
  const ready = loadedFonts.get(id);
  if (ready) return Promise.resolve(ready);
  const pending = fontRequests.get(id);
  if (pending) return pending;
  const meta = CINEMA_FONTS.find((f) => f.id === id) || CINEMA_FONTS[0];
  const req = fetch(meta.url)
    .then((res) => {
      if (!res.ok) throw new Error(`Font yuklanmadi: ${meta.url}`);
      return res.arrayBuffer();
    })
    .then((buf) => parseFont(buf) as unknown as CinemaFont)
    .then((font) => {
      loadedFonts.set(id, font);
      fontRequests.delete(id);
      return font;
    })
    .catch((err) => {
      fontRequests.delete(id);
      throw err;
    });
  fontRequests.set(id, req);
  return req;
}

export async function ensureCinemaFonts(primaryId: CinemaFontId): Promise<void> {
  await Promise.all([loadCinemaFont(primaryId), loadCinemaFont('montserrat')]);
}

// ============================================================
// Materials (created once, reused by every letter mesh)
// ============================================================

const sideColors = {
  a: new THREE.Color('#19e3d8'),
  b: new THREE.Color('#7b4bff'),
  front: new THREE.Color('#fff0d2'),
};

interface SideShaderUniforms {
  uSideA?: {value: THREE.Color};
  uSideB?: {value: THREE.Color};
}

interface CinemaMaterials {
  front: THREE.MeshStandardMaterial;
  side: THREE.MeshStandardMaterial;
  goldFront: THREE.MeshStandardMaterial;
  goldSide: THREE.MeshStandardMaterial;
  ghostFront: THREE.MeshBasicMaterial;
  ghostSide: THREE.MeshBasicMaterial;
}

let materials: CinemaMaterials | null = null;

export function getCinemaMaterials(): CinemaMaterials {
  if (materials) return materials;

  const front = new THREE.MeshStandardMaterial({
    color: 0xfff6e2,
    roughness: 0.5,
    metalness: 0.0,
    emissive: 0xffe9c2,
    emissiveIntensity: 0.5,
  });

  const side = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.12,
  });
  side.onBeforeCompile = (shader) => {
    shader.uniforms.uSideA = {value: sideColors.a.clone()};
    shader.uniforms.uSideB = {value: sideColors.b.clone()};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSideT;\nvarying float vSideT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSideT = aSideT;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uSideA;\nuniform vec3 uSideB;\nvarying float vSideT;'
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix( uSideA, uSideB, clamp( vSideT, 0.0, 1.0 ) );'
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix( uSideA, uSideB, clamp( vSideT, 0.0, 1.0 ) ) * 0.45;'
      );
    (side.userData as {shader?: {uniforms: SideShaderUniforms}}).shader = shader as unknown as {
      uniforms: SideShaderUniforms;
    };
  };
  side.customProgramCacheKey = () => 'cinema3d-side-v2';

  const goldFront = new THREE.MeshStandardMaterial({
    color: 0xffe07a,
    metalness: 0.08,
    roughness: 0.35,
    emissive: 0xffb232,
    emissiveIntensity: 0.55,
  });
  const goldSide = new THREE.MeshStandardMaterial({
    color: 0xffb84a,
    metalness: 0.08,
    roughness: 0.4,
    emissive: 0xc06a12,
    emissiveIntensity: 0.5,
  });

  const ghostFront = new THREE.MeshBasicMaterial({
    color: 0x9fb4ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    fog: true,
  });
  const ghostSide = new THREE.MeshBasicMaterial({
    color: 0x5f6fd6,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    fog: true,
  });

  materials = {front, side, goldFront, goldSide, ghostFront, ghostSide};

  // Push current palette into the already compiled shader if it exists
  const shader = (side.userData as {shader?: {uniforms: SideShaderUniforms}}).shader;
  if (shader && shader.uniforms.uSideA && shader.uniforms.uSideB) {
    shader.uniforms.uSideA.value.copy(sideColors.a);
    shader.uniforms.uSideB.value.copy(sideColors.b);
  }

  return materials;
}

export function setCinemaSideColors(a: THREE.Color, b: THREE.Color): void {
  if (sideColors.a.equals(a) && sideColors.b.equals(b)) return;
  sideColors.a.copy(a);
  sideColors.b.copy(b);
  const set = materials;
  if (!set) return;
  const shader = (set.side.userData as {shader?: {uniforms: SideShaderUniforms}}).shader;
  if (shader && shader.uniforms.uSideA && shader.uniforms.uSideB) {
    shader.uniforms.uSideA.value.copy(a);
    shader.uniforms.uSideB.value.copy(b);
  }
}

// ============================================================
// Glyph outlines -> extruded bevelled Three.js geometry
// ============================================================

const GLYPH_EM = 100;
const TRACKING_UNITS = 4;
const SPACE_UNITS = 28;
const EXTRUDE_DEPTH = 19;
const BEVEL_THICKNESS = 2.4;
const BEVEL_SIZE = 1.6;
const BEVEL_SEGMENTS = 2;
const CURVE_SAMPLES = 5;

/** Public scale applied to word groups so 100 glyph units become ~1.25 world units */
export const CINEMA_GLYPH_SCALE = 0.0125;

interface Pt {
  x: number;
  y: number;
}

function sampleContours(commands: PathCommand[], steps = CURVE_SAMPLES): Pt[][] {
  const contours: Pt[][] = [];
  let cur: Pt[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const push = (x: number, y: number) => {
    // opentype paths are y-down; flip to y-up for Three.js
    cur.push({x, y: -y});
    cx = x;
    cy = y;
  };

  for (const c of commands || []) {
    if (c.type === 'M') {
      if (cur.length > 2) contours.push(cur);
      cur = [];
      push(Number(c.x) || 0, Number(c.y) || 0);
      sx = cx;
      sy = cy;
    } else if (c.type === 'L') {
      push(Number(c.x) || 0, Number(c.y) || 0);
    } else if (c.type === 'Q') {
      const x1 = Number(c.x1) || 0;
      const y1 = Number(c.y1) || 0;
      const x = Number(c.x) || 0;
      const y = Number(c.y) || 0;
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        push(mt * mt * cx + 2 * mt * t * x1 + t * t * x, mt * mt * cy + 2 * mt * t * y1 + t * t * y);
      }
    } else if (c.type === 'C') {
      const x1 = Number(c.x1) || 0;
      const y1 = Number(c.y1) || 0;
      const x2 = Number(c.x2) || 0;
      const y2 = Number(c.y2) || 0;
      const x = Number(c.x) || 0;
      const y = Number(c.y) || 0;
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        push(
          mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x,
          mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y
        );
      }
    } else if (c.type === 'Z') {
      if (cur.length > 2) contours.push(cur);
      cur = [];
      cx = sx;
      cy = sy;
    }
  }
  if (cur.length > 2) contours.push(cur);
  return contours;
}

function polyArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % poly.length];
    a += p1.x * p2.y - p2.x * p1.y;
  }
  return a / 2;
}

function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersects = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function buildShapesFromContours(contours: Pt[][]): THREE.Shape[] {
  const valid = contours.filter((c) => Math.abs(polyArea(c)) > 0.7);
  const n = valid.length;
  const parent: number[] = new Array(n).fill(-1);
  const areas = valid.map(polyArea);

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      if (Math.abs(areas[j]) > Math.abs(areas[i]) && pointInPoly(valid[i][0], valid[j])) {
        parent[i] = j;
        break;
      }
    }
  }

  const shapes: THREE.Shape[] = [];
  const shapeByRoot = new Map<number, THREE.Shape>();
  for (let i = 0; i < n; i += 1) {
    if (parent[i] === -1) {
      const shape = new THREE.Shape(valid[i].map((p) => new THREE.Vector2(p.x, p.y)));
      shapes.push(shape);
      shapeByRoot.set(i, shape);
    }
  }
  for (let i = 0; i < n; i += 1) {
    if (parent[i] === -1) continue;
    let root = parent[i];
    while (parent[root] !== -1) root = parent[root];
    const target = shapeByRoot.get(root);
    if (target) {
      target.holes.push(new THREE.Path(valid[i].map((p) => new THREE.Vector2(p.x, p.y))));
    }
  }
  return shapes;
}

const glyphGeometryCache = new Map<string, THREE.BufferGeometry | null>();
const geometryOrder: string[] = [];
const MAX_GEOMETRY_CACHE = 320;

function getGlyphGeometry(fontKey: string, font: CinemaFont, ch: string): THREE.BufferGeometry | null {
  const cacheKey = `${fontKey}|${ch}`;
  if (glyphGeometryCache.has(cacheKey)) return glyphGeometryCache.get(cacheKey) || null;

  let geometry: THREE.BufferGeometry | null = null;
  try {
    const glyph = font.charToGlyph(ch);
    const path = glyph.getPath(0, 0, GLYPH_EM);
    const contours = sampleContours(path.commands || []);
    const shapes = buildShapesFromContours(contours);
    if (shapes.length === 0) {
      geometry = null;
    } else {
      geometry = new THREE.ExtrudeGeometry(shapes, {
        depth: EXTRUDE_DEPTH,
        bevelEnabled: true,
        bevelThickness: BEVEL_THICKNESS,
        bevelSize: BEVEL_SIZE,
        bevelSegments: BEVEL_SEGMENTS,
        curveSegments: 4,
      });
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();

      // Side gradient factor: 0 at front face, 1 at back face along extrusion depth
      const pos = geometry.getAttribute('position');
      const sideT = new Float32Array(pos.count);
      const zMin = -(BEVEL_THICKNESS + 0.5);
      const zMax = EXTRUDE_DEPTH + BEVEL_THICKNESS + 0.5;
      for (let i = 0; i < pos.count; i += 1) {
        sideT[i] = Math.min(1, Math.max(0, (pos.getZ(i) - zMin) / (zMax - zMin)));
      }
      geometry.setAttribute('aSideT', new THREE.BufferAttribute(sideT, 1));
    }
  } catch {
    geometry = null;
  }

  glyphGeometryCache.set(cacheKey, geometry);
  geometryOrder.push(cacheKey);
  while (geometryOrder.length > MAX_GEOMETRY_CACHE) {
    const oldKey = geometryOrder.shift();
    if (!oldKey) break;
    const old = glyphGeometryCache.get(oldKey);
    if (old) old.dispose();
    glyphGeometryCache.delete(oldKey);
  }
  return geometry;
}

const capHeightCache = new WeakMap<object, number>();

function getCapHeight(font: CinemaFont): number {
  const cached = capHeightCache.get(font as unknown as object);
  if (cached) return cached;
  let height = 72;
  try {
    const glyph = font.charToGlyph('H');
    const path = glyph.getPath(0, 0, GLYPH_EM);
    let maxY = 0;
    for (const c of path.commands || []) {
      if (typeof c.y === 'number') maxY = Math.max(maxY, c.y);
      if (typeof c.y1 === 'number') maxY = Math.max(maxY, c.y1);
      if (typeof c.y2 === 'number') maxY = Math.max(maxY, c.y2);
    }
    if (maxY > 30) height = maxY;
  } catch {
    // use default
  }
  capHeightCache.set(font as unknown as object, height);
  return height;
}

interface ResolvedGlyph {
  fontKey: string;
  font: CinemaFont;
  glyph: OpentypeGlyph;
  effectiveChar: string;
  advanceUnits: number;
}

function resolveGlyph(
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont,
  ch: string
): ResolvedGlyph | null {
  let useFont = primary;
  let fontKey = primaryId;
  let useChar = ch;
  let index = primary.charToGlyphIndex(ch);

  if (index === 0) {
    const fallbackIndex = fallback.charToGlyphIndex(ch);
    if (fallbackIndex > 0) {
      useFont = fallback;
      fontKey = 'montserrat';
    } else {
      index = primary.charToGlyphIndex('?');
      if (index === 0) return null;
      useChar = '?';
    }
  }

  const glyph = useFont.charToGlyph(useChar);
  if (!glyph) return null;
  const units = useFont.unitsPerEm || 1000;
  const advanceUnits = ((glyph.advanceWidth ?? units * 0.5) / units) * GLYPH_EM;
  return {fontKey, font: useFont, glyph, effectiveChar: useChar, advanceUnits};
}

export interface CinemaWordObject {
  group: THREE.Group;
  letters: Array<{mesh: THREE.Mesh; baseX: number; baseY: number; index: number; seed: number}>;
  width: number;
  height: number;
  text: string;
  key: boolean;
  baseScale: number;
}

export type CinemaWordKind = 'normal' | 'key' | 'ghost';

function disposeWordObject(word: CinemaWordObject): void {
  word.group.removeFromParent();
  // Geometries and materials are shared caches; only the mesh wrappers are dropped
  word.letters.length = 0;
}

export function disposeCinemaWord(word: CinemaWordObject): void {
  disposeWordObject(word);
}

export function createCinemaWord(
  rawText: string,
  primaryId: CinemaFontId,
  primary: CinemaFont,
  fallback: CinemaFont,
  kind: CinemaWordKind,
  key: boolean
): CinemaWordObject | null {
  const text = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const mats = getCinemaMaterials();
  const material =
    kind === 'ghost'
      ? [mats.ghostFront, mats.ghostSide]
      : kind === 'key' || key
        ? [mats.goldFront, mats.goldSide]
        : [mats.front, mats.side];

  const group = new THREE.Group();
  const letters: CinemaWordObject['letters'] = [];
  let cursor = 0;
  let letterIndex = 0;

  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) {
      cursor += SPACE_UNITS;
      continue;
    }
    const resolved = resolveGlyph(primaryId, primary, fallback, ch);
    if (!resolved) continue;
    const geometry = getGlyphGeometry(resolved.fontKey, resolved.font, resolved.effectiveChar);
    if (geometry) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(cursor, 0, 0);
      mesh.frustumCulled = true;
      group.add(mesh);
      letters.push({
        mesh,
        baseX: cursor,
        baseY: 0,
        index: letterIndex,
        seed: letterIndex * 7.31 + text.charCodeAt(0) * 0.13,
      });
      letterIndex += 1;
    }
    cursor += resolved.advanceUnits + TRACKING_UNITS;
  }

  if (letters.length === 0) return null;

  const capHeight = getCapHeight(primary);
  const totalWidthUnits = Math.max(1, cursor - TRACKING_UNITS);
  const shiftX = -totalWidthUnits / 2;
  const shiftY = -capHeight / 2;

  for (const lt of letters) {
    lt.baseX += shiftX;
    lt.baseY += shiftY;
    lt.mesh.position.set(lt.baseX, lt.baseY, 0);
  }

  group.scale.setScalar(CINEMA_GLYPH_SCALE);

  return {
    group,
    letters,
    width: totalWidthUnits * CINEMA_GLYPH_SCALE,
    height: capHeight * CINEMA_GLYPH_SCALE,
    text,
    key: key || kind === 'key',
    baseScale: CINEMA_GLYPH_SCALE,
  };
}

/** Number of live word meshes (for diagnostics/tests) */
export function cinemaGlyphCacheSize(): number {
  return glyphGeometryCache.size;
}
