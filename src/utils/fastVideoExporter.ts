import {ArrayBufferTarget, Muxer} from 'mp4-muxer';
import type {ExportFps, ExportResolution, ProjectData} from '../types';
import {masterAudioBuffer} from './audioMaster';
import {createCameraState, renderKineticFrame} from './canvasRenderer';
import {prepareCinema3D, renderCinemaFrameToWebGL} from './cinema3d';

export interface FastExportOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  duration: number;
  resolution: ExportResolution;
  fps: ExportFps;
  project: ProjectData;
  audioUrl: string | null;
  bgImage?: HTMLImageElement | null;
  bgVideo?: HTMLVideoElement | null;
  logoImage?: HTMLImageElement | null;
  gallery?: HTMLImageElement[] | null;
  baseFileName: string;
  isCancelled: () => boolean;
  onProgress: (pct: number, status: string) => void;
}

export interface FastExportResult {
  blob: Blob;
  fileName: string;
  engine: 'webcodecs';
  renderSeconds: number;
  totalFrames: number;
  effectiveFps: number;
}

export function getRecommendedBitrate(resolution: ExportResolution, fps: ExportFps): number {
  const base = resolution === '2k' ? 6_000_000 : resolution === '1080p' ? 3_600_000 : 2_000_000;
  const fpsMult = fps === 120 ? 1.85 : fps === 60 ? 1.4 : 1;
  return Math.round(base * fpsMult);
}

/** Caps the video bitrate so the final MP4 stays under ~48 MB (50 MB limit). */
export function getCappedBitrate(resolution: ExportResolution, fps: ExportFps, durationSec: number): number {
  const recommended = getRecommendedBitrate(resolution, fps);
  const audioBitrate = 128_000;
  const maxTotalBits = 46 * 1024 * 1024 * 8;
  const safeDur = Math.max(3, durationSec || 30);
  const cap = Math.max(600_000, Math.floor((maxTotalBits - audioBitrate * safeDur) / safeDur));
  return Math.min(recommended, cap);
}

function getAudioCtxCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext ||
    null
  );
}

async function pickSupportedVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  // Ordered from broad High/Main H.264 levels supporting up to 2K 120fps down to Baseline 720p
  const codecCandidates = [
    'avc1.640034', // High L5.2 (supports 2K 120fps)
    'avc1.640033', // High L5.1 (supports 2K 60fps / 1080p 120fps)
    'avc1.64002a', // High L4.2 (supports 1080p 60fps)
    'avc1.4d002a', // Main L4.2
    'avc1.640028', // High L4.0 (supports 1080p 30fps)
    'avc1.4d0028', // Main L4.0
    'avc1.42e01f', // Baseline L3.1 (supports 720p 30fps)
    'avc1.42001f',
  ];

  for (const codec of codecCandidates) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
      latencyMode: 'quality',
    };
    try {
      const check = await VideoEncoder.isConfigSupported(cfg);
      if (check.supported) {
        return check.config || cfg;
      }
    } catch {
      // try next profile
    }
  }

  // Retry without hardware preference (allows software encoder fallback in headless/older browsers)
  for (const codec of codecCandidates) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
    };
    try {
      const check = await VideoEncoder.isConfigSupported(cfg);
      if (check.supported) {
        return check.config || cfg;
      }
    } catch {
      // try next profile
    }
  }

  return null;
}

async function pickSupportedAudioConfig(
  sampleRate: number,
  numberOfChannels: number
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  const rates = [sampleRate, 48000, 44100].filter((r, i, arr) => r > 0 && arr.indexOf(r) === i);
  for (const rate of rates) {
    const cfg: AudioEncoderConfig = {
      codec: 'mp4a.40.2',
      numberOfChannels: Math.min(2, Math.max(1, numberOfChannels)),
      sampleRate: rate,
      bitrate: 128_000,
    };
    try {
      const check = await AudioEncoder.isConfigSupported(cfg);
      if (check.supported) return check.config || cfg;
    } catch {
      // try next rate
    }
  }
  return null;
}

/**
 * Safari's AAC AudioEncoder returns a full ESDS descriptor blob as `description`
 * (starting with tag 0x03), while mp4-muxer expects the raw AudioSpecificConfig.
 * Extract the DecoderSpecificInfo (tag 0x05) so the audio track is decodable.
 */
function extractAacSpecificConfig(description: unknown): ArrayBuffer | null {
  if (!description) return null;
  let bytes: Uint8Array;
  if (description instanceof ArrayBuffer) {
    bytes = new Uint8Array(description);
  } else if (ArrayBuffer.isView(description)) {
    const view = description as ArrayBufferView;
    bytes = new Uint8Array(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
  } else {
    return null;
  }
  const raw = bytes.slice().buffer;
  if (bytes.length === 0) return raw;
  if (bytes[0] !== 0x03) return raw;
  try {
    let p = 1;
    const readLen = (): number => {
      let len = 0;
      for (let i = 0; i < 4; i += 1) {
        const b = bytes[p];
        p += 1;
        len = (len << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return len;
    };
    readLen(); // ES_Descriptor length
    p += 2; // ES_ID
    const flags = bytes[p];
    p += 1;
    if (flags & 0x80) p += 2;
    if (flags & 0x40) {
      const urlLen = bytes[p];
      p += 1 + urlLen;
    }
    if (flags & 0x20) p += 2;
    while (p < bytes.length) {
      const tag = bytes[p];
      p += 1;
      const len = readLen();
      if (tag === 0x04) {
        p += 13;
        continue;
      }
      if (tag === 0x05) {
        return bytes.slice(p, p + len).buffer;
      }
      p += len;
    }
  } catch {
    // fall through to raw description
  }
  return raw;
}

async function seekBgVideo(video: HTMLVideoElement, t: number): Promise<void> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (!dur) return;
  const target = Math.max(0, Math.min(dur - 0.05, t % dur));
  if (Math.abs(video.currentTime - target) < 0.05) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish);
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
    setTimeout(finish, 160);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function exportVideoWithWebCodecs(
  opts: FastExportOptions
): Promise<FastExportResult | null> {
  const {
    canvas,
    width,
    height,
    duration,
    resolution,
    fps,
    project,
    audioUrl,
    bgImage,
    bgVideo,
    logoImage,
    gallery,
    baseFileName,
    isCancelled,
    onProgress,
  } = opts;

  // Ensure even dimensions required by H.264 encoders
  const safeW = width % 2 === 0 ? width : width - 1;
  const safeH = height % 2 === 0 ? height : height - 1;
  const bitrate = getCappedBitrate(resolution, fps, duration);

  const videoConfig = await pickSupportedVideoConfig(safeW, safeH, fps, bitrate);
  if (!videoConfig) return null;

  // Optional audio decoding + WebCodecs AAC support check
  let decodedAudio: AudioBuffer | null = null;
  let audioConfig: AudioEncoderConfig | null = null;
  let audioDecodeError: string | null = null;

  if (audioUrl) {
    try {
      onProgress(2, 'Qo\'shiq tayyorlanmoqda...');
      const res = await fetch(audioUrl);
      if (!res.ok) throw new Error('Audio faylni oqib bo\'lmadi.');
      const rawBuf = await res.arrayBuffer();
      const Ctor = getAudioCtxCtor();
      if (Ctor) {
        const tempCtx = new Ctor();
        try {
          decodedAudio = await tempCtx.decodeAudioData(rawBuf.slice(0));
        } finally {
          tempCtx.close().catch(() => {});
        }
        if (decodedAudio) {
          // -14 LUFS normalization + 1s fade-out before encoding
          masterAudioBuffer(decodedAudio);
          audioConfig = await pickSupportedAudioConfig(
            decodedAudio.sampleRate,
            decodedAudio.numberOfChannels
          );
          // If browser has audio track but lacks AAC AudioEncoder, fall back to MediaRecorder so audio is preserved!
          if (!audioConfig) {
            return null;
          }
        }
      }
    } catch (err) {
      // Proceed video-only only if there truly is no usable audio file
      audioDecodeError = err instanceof Error ? err.message : 'Audio oqilmadi.';
      decodedAudio = null;
      audioConfig = null;
    }
  }

  if (audioUrl && !decodedAudio) {
    throw new Error(
      'Qo\'shiqni o\'qib bo\'lmadi' + (audioDecodeError ? `: ${audioDecodeError}` : '.') + ' Boshqa formatda (MP3/M4A) yuklab ko\'ring.'
    );
  }

  // 3D Cinema needs fonts/scene ready and the song energy profile before the first frame
  if (project.settings.theme === 'cinema-3d') {
    try {
      await prepareCinema3D(project, decodedAudio ? {audioBuffer: decodedAudio} : undefined);
    } catch {
      // renderer falls back gracefully; keep exporting
    }
  }

  if (isCancelled()) return null;

  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext('2d', {alpha: false});
  if (!ctx) return null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: safeW,
      height: safeH,
      frameRate: fps,
    },
    ...(audioConfig
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: audioConfig.numberOfChannels,
            sampleRate: audioConfig.sampleRate,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder: AudioEncoder | null = null;
  let audioChunks = 0;
  if (audioConfig && decodedAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        audioChunks += 1;
        let fixedMeta = meta;
        if (meta && meta.decoderConfig && meta.decoderConfig.description) {
          const asc = extractAacSpecificConfig(meta.decoderConfig.description);
          if (asc) {
            fixedMeta = {
              ...meta,
              decoderConfig: {...meta.decoderConfig, description: asc},
            };
          }
        }
        try {
          muxer.addAudioChunk(chunk, fixedMeta as Parameters<typeof muxer.addAudioChunk>[1]);
        } catch {
          // ignore single bad chunk
        }
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioConfig);
  }

  const startWall = performance.now();

  try {
    // 1. Encode full audio track offline in ultra-fast planar chunks
    if (audioEncoder && decodedAudio && audioConfig) {
      onProgress(6, 'Audio kodlanmoqda (tezkor)...');
      const channels = audioConfig.numberOfChannels;
      const sampleRate = decodedAudio.sampleRate;
      const maxFrames = Math.min(decodedAudio.length, Math.ceil(duration * sampleRate));
      const chunkSize = 4096;

      for (let offset = 0; offset < maxFrames; offset += chunkSize) {
        if (isCancelled() || encoderError) break;
        const frameCount = Math.min(chunkSize, maxFrames - offset);
        const planar = new Float32Array(frameCount * channels);
        for (let ch = 0; ch < channels; ch += 1) {
          const src = decodedAudio.getChannelData(Math.min(ch, decodedAudio.numberOfChannels - 1));
          planar.set(src.subarray(offset, offset + frameCount), ch * frameCount);
        }
        const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: frameCount,
          numberOfChannels: channels,
          timestamp: timestampUs,
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 16) {
          await sleep(1);
        }
      }

      if (!isCancelled() && !encoderError) {
        await audioEncoder.flush();
      }
      audioEncoder.close();
      audioEncoder = null;
    }

    if (isCancelled()) return null;
    if (encoderError) throw encoderError;
    // Never ship a silent video: if AAC produced nothing, fall back to MediaRecorder
    if (audioUrl && audioChunks === 0) return null;

    // 2. Render & encode video frames offline as fast as CPU/GPU allows (NO real-time wait!)
    const totalFrames = Math.max(1, Math.ceil(duration * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyframeInterval = Math.max(30, fps * 2);
    const dt = 1 / fps;
    const camera = createCameraState();
    const uiYieldStep = fps >= 60 ? 3 : 2;
    let lastReport = performance.now();
    const isCinemaTheme = project.settings.theme === 'cinema-3d';

    const renderWith2D = (frameTime: number, snap: boolean): void => {
      try {
        renderKineticFrame({
          ctx,
          width: safeW,
          height: safeH,
          time: frameTime,
          dt,
          duration,
          fileName: project.fileName,
          lines: project.lines,
          settings: project.settings,
          camera,
          snapCamera: snap,
          bgImage,
          bgVideo,
          logoImage,
          gallery,
        });
      } catch {
        // one bad frame must never abort the whole export (and lose the audio track)
      }
    };

    onProgress(12, `Tezkor render (${resolution.toUpperCase()} · ${fps} fps)...`);

    for (let i = 0; i < totalFrames; i += 1) {
      if (isCancelled()) return null;
      if (encoderError) throw encoderError;

      const t = i / fps;
      if (bgVideo) {
        await seekBgVideo(bgVideo, t);
      }

      // 3D Cinema renders straight into its WebGL canvas; VideoFrame reads it
      // directly, skipping the expensive full-res 2D canvas copy every frame.
      let frameSource: HTMLCanvasElement = canvas;
      let renderedDirectly = false;
      if (isCinemaTheme) {
        const glCanvas = renderCinemaFrameToWebGL({
          width: safeW,
          height: safeH,
          time: t,
          duration,
          lines: project.lines,
          settings: project.settings,
        });
        if (glCanvas) {
          frameSource = glCanvas;
          renderedDirectly = true;
        }
      }
      if (!renderedDirectly) {
        renderWith2D(t, i === 0);
      }

      const timestampUs = Math.round(i * frameDurationUs);
      let frame: VideoFrame;
      try {
        frame = new VideoFrame(frameSource, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
      } catch {
        renderWith2D(t, i === 0);
        frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
      }
      videoEncoder.encode(frame, {keyFrame: i % keyframeInterval === 0});
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        await sleep(2);
        if (isCancelled()) return null;
        if (encoderError) throw encoderError;
      }

      // Yield to the UI regularly so the mini-app never appears frozen
      if (i % uiYieldStep === 0 || i === totalFrames - 1) {
        await sleep(0);
      }
      const nowMs = performance.now();
      if (nowMs - lastReport > 140 || i === totalFrames - 1) {
        lastReport = nowMs;
        const pct = 12 + Math.round(((i + 1) / totalFrames) * 85);
        const elapsedSec = Math.max(0.1, (nowMs - startWall) / 1000);
        const speed = Math.round((i + 1) / elapsedSec);
        onProgress(pct, `Tezkor render: ${i + 1}/${totalFrames} kadr (${speed} kadr/s)`);
      }
    }

    if (isCancelled()) return null;
    onProgress(98, 'MP4 fayl yig\'ilmoqda...');
    await videoEncoder.flush();
    videoEncoder.close();

    if (encoderError) throw encoderError;

    muxer.finalize();
    const blob = new Blob([target.buffer], {type: 'video/mp4'});
    if (blob.size < 1024) return null;

    const renderSeconds = Number(((performance.now() - startWall) / 1000).toFixed(1));
    const effectiveFps = Math.round(totalFrames / Math.max(0.1, renderSeconds));
    const fileName = `${baseFileName}_${project.settings.aspectRatio.replace(':', 'x')}_${resolution}_${fps}fps.mp4`;

    return {
      blob,
      fileName,
      engine: 'webcodecs',
      renderSeconds,
      totalFrames,
      effectiveFps,
    };
  } catch {
    try {
      videoEncoder.close();
    } catch {
      // ignore
    }
    if (audioEncoder) {
      try {
        audioEncoder.close();
      } catch {
        // ignore
      }
    }
    return null;
  }
}
