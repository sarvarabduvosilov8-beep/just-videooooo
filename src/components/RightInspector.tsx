import {useRef, useState} from 'react';
import {Image as ImageIcon, Trash2, Upload} from 'lucide-react';
import type {AspectRatio, ThemeMode, VisualSettings} from '../types';

interface RightInspectorProps {
  fileName: string;
  settings: VisualSettings;
  bgImageUrl: string | null;
  bgImageName?: string;
  onUpdateSettings: (patch: Partial<VisualSettings>) => void;
  onUpdateFileName: (name: string) => void;
  onUploadBgImage: (file: File) => void;
  onRemoveBgImage: () => void;
}

const THEME_OPTIONS: Array<{id: ThemeMode; label: string; desc: string}> = [
  {id: 'js-code', label: 'JS kod', desc: 'camelCase, // izoh va me kursor'},
  {id: 'visual-code', label: 'Visual Code', desc: 'Shisha IDE oynasi va tablar'},
  {id: 'terminal', label: 'Terminal', desc: 'Buyruq qatori va blok kursor'},
];

const RATIO_OPTIONS: Array<{id: AspectRatio; label: string; sub: string}> = [
  {id: '9:16', label: '9:16', sub: 'Reels / Shorts'},
  {id: '16:9', label: '16:9', sub: 'YouTube'},
  {id: '1:1', label: '1:1', sub: 'Kvadrat'},
];

const ACCENT_PRESETS = [
  {name: 'Marjon qizil', hex: '#EF3B4F'},
  {name: 'Zumrad', hex: '#22C55E'},
  {name: 'Moviy', hex: '#3B82F6'},
  {name: 'Amber', hex: '#F59E0B'},
  {name: 'Binafsha', hex: '#A855F7'},
];

export function RightInspector({
  fileName,
  settings,
  bgImageUrl,
  bgImageName,
  onUpdateSettings,
  onUpdateFileName,
  onUploadBgImage,
  onRemoveBgImage,
}: RightInspectorProps) {
  const [tab, setTab] = useState<'uslub' | 'fon' | 'kursor' | 'outro'>('uslub');
  const bgInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <aside className="glass-panel flex w-full shrink-0 flex-col rounded-2xl lg:h-full lg:w-[298px] lg:overflow-y-auto">
      {/* 4-tab Liquid Glass Segmented Bar */}
      <div className="border-b border-white/10 p-3">
        <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
          {(
            [
              {id: 'uslub', label: 'Uslub'},
              {id: 'fon', label: 'Fon'},
              {id: 'kursor', label: 'Kursor'},
              {id: 'outro', label: 'Outro'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
                tab === item.id
                  ? 'glass-btn text-white'
                  : 'text-[#A2A2B4] hover:text-[#F5F5FA]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-5 p-4">
        {tab === 'uslub' && (
          <>
            <div>
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Bezak uslubi</h3>
              <div className="mt-2.5 space-y-2">
                {THEME_OPTIONS.map((opt) => {
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({theme: opt.id})}
                      className={`w-full rounded-xl px-3 py-2.5 text-left transition-all ${
                        active
                          ? 'glass-card-active'
                          : 'border border-white/10 bg-white/[0.03] hover:border-white/22 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#F5F5FA]">{opt.label}</div>
                      <div className="mt-0.5 text-[11px] text-[#A2A2B4]">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Video o&apos;lchami</h3>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {RATIO_OPTIONS.map((opt) => {
                  const active = settings.aspectRatio === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({aspectRatio: opt.id})}
                      className={`rounded-xl px-2 py-2 text-center transition-all ${
                        active
                          ? 'glass-card-active text-[#F5F5FA]'
                          : 'border border-white/10 bg-white/[0.03] text-[#A2A2B4] hover:border-white/22 hover:text-[#F5F5FA]'
                      }`}
                    >
                      <div className="font-mono text-xs font-semibold tabular-nums">{opt.label}</div>
                      <div className="mt-0.5 text-[10px] opacity-80 whitespace-nowrap">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="editor-filename" className="block text-xs font-semibold text-[#F5F5FA]">
                Fayl sarlavhasi
              </label>
              <input
                id="editor-filename"
                type="text"
                value={fileName}
                onChange={(e) => onUpdateFileName(e.target.value)}
                placeholder="last_christmas.js"
                className="glass-input mt-2 w-full rounded-lg px-2.5 py-2 font-mono text-xs"
              />
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Shrift o&apos;lchami</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {settings.fontSize}px
                  </span>
                </div>
                <input
                  type="range"
                  min={28}
                  max={64}
                  step={1}
                  value={settings.fontSize}
                  onChange={(e) => onUpdateSettings({fontSize: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Kamera yaqinligi</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round(settings.cameraZoom * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.55}
                  step={0.05}
                  value={settings.cameraZoom}
                  onChange={(e) => onUpdateSettings({cameraZoom: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Urg&apos;u rangi</h3>
              <div className="mt-2.5 flex items-center gap-2">
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.hex}
                    type="button"
                    title={preset.name}
                    aria-label={preset.name}
                    onClick={() => onUpdateSettings({accentColor: preset.hex})}
                    className={`h-7 w-7 rounded-full border-2 shadow-md transition-transform hover:scale-110 ${
                      settings.accentColor.toLowerCase() === preset.hex.toLowerCase()
                        ? 'border-white'
                        : 'border-white/20'
                    }`}
                    style={{backgroundColor: preset.hex}}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Maxsus rang tanlash"
                  value={settings.accentColor}
                  onChange={(e) => onUpdateSettings({accentColor: e.target.value})}
                  className="h-7 w-7 cursor-pointer rounded border border-white/15 bg-transparent"
                />
              </div>
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-4 text-xs">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#F5F5FA]">Fayl sarlavhasi</span>
                <input
                  type="checkbox"
                  checked={settings.showHeaderBar}
                  onChange={(e) => onUpdateSettings({showHeaderBar: e.target.checked})}
                  className="h-4 w-4 accent-[#EF3B4F]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#F5F5FA]">Qator raqamlari</span>
                <input
                  type="checkbox"
                  checked={settings.showLineNumbers}
                  onChange={(e) => onUpdateSettings({showLineNumbers: e.target.checked})}
                  className="h-4 w-4 accent-[#EF3B4F]"
                />
              </label>
            </div>
          </>
        )}

        {tab === 'fon' && (
          <>
            <div>
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Video orqa fon rasmi</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A2A2B4]">
                Video orqasiga istalgan rasm qo&apos;shing — eksport qilinganda ham xuddi shunday chiqadi.
              </p>

              <input
                ref={bgInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadBgImage(file);
                  e.target.value = '';
                }}
              />

              {bgImageUrl ? (
                <div className="mt-3 overflow-hidden rounded-xl border border-white/15 bg-black/30">
                  <div className="relative aspect-[16/9] w-full overflow-hidden">
                    <img
                      src={bgImageUrl}
                      alt={bgImageName || 'Fon rasmi'}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 py-2 text-[11px] text-white">
                      <span className="min-w-0 flex-1 truncate">{bgImageName || 'Rasm'}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 p-2.5">
                    <button
                      type="button"
                      onClick={() => bgInputRef.current?.click()}
                      className="glass-btn flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium"
                    >
                      <Upload className="h-3 w-3" />
                      <span>Almashtirish</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRemoveBgImage}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-[#EF3B4F]/40 bg-[#EF3B4F]/15 px-2 py-1.5 text-[11px] font-medium text-[#FFB4BD] hover:bg-[#EF3B4F]/25"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Olib tashlash</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => bgInputRef.current?.click()}
                  className="mt-3 flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-4 py-6 text-center transition-colors hover:border-white/35 hover:bg-white/[0.06]"
                >
                  <ImageIcon className="h-6 w-6 text-[#FF5A6D]" />
                  <span className="text-xs font-medium text-[#F5F5FA]">Rasm tanlash</span>
                  <span className="text-[11px] text-[#A2A2B4]">JPG, PNG, WebP · 10 MB gacha</span>
                </button>
              )}
            </div>

            <div className="space-y-4 border-t border-white/10 pt-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Xiralashtirish (Blur)</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {settings.bgImageBlur ?? 6}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={1}
                  value={settings.bgImageBlur ?? 6}
                  onChange={(e) => onUpdateSettings({bgImageBlur: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Qoraytirish (Scrim)</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round((settings.bgImageDim ?? 0.58) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.02}
                  value={settings.bgImageDim ?? 0.58}
                  onChange={(e) => onUpdateSettings({bgImageDim: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Rasm masshtabi</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round((settings.bgImageScale ?? 1.05) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={1.4}
                  step={0.02}
                  value={settings.bgImageScale ?? 1.05}
                  onChange={(e) => onUpdateSettings({bgImageScale: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Oyna zichligi (IDE)</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round((settings.bgFrameOpacity ?? 0.78) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={1}
                  step={0.05}
                  value={settings.bgFrameOpacity ?? 0.78}
                  onChange={(e) => onUpdateSettings({bgFrameOpacity: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
                <p className="mt-1 text-[10px] text-[#A2A2B4]">
                  Visual Code va Terminal oynalarining fon rasmi ustidagi shaffofligi.
                </p>
              </div>

              <label className="flex cursor-pointer items-center justify-between text-xs">
                <span className="text-[#F5F5FA]">Yengil zoom harakati</span>
                <input
                  type="checkbox"
                  checked={settings.bgImageKenBurns ?? true}
                  onChange={(e) => onUpdateSettings({bgImageKenBurns: e.target.checked})}
                  className="h-4 w-4 accent-[#EF3B4F]"
                />
              </label>
            </div>
          </>
        )}

        {tab === 'kursor' && (
          <>
            <div>
              <label htmlFor="cursor-label" className="block text-xs font-semibold text-[#F5F5FA]">
                Kursor yorlig&apos;i
              </label>
              <input
                id="cursor-label"
                type="text"
                maxLength={14}
                value={settings.cursorLabel}
                onChange={(e) => onUpdateSettings({cursorLabel: e.target.value})}
                placeholder="me"
                className="glass-input mt-2 w-full rounded-lg px-2.5 py-2 font-mono text-xs"
              />
              <p className="mt-1.5 text-[11px] text-[#A2A2B4]">
                Kursor ustida ko&apos;rinadigan qisqa nom (masalan: me, dev, @nik).
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#F5F5FA]">Yorliqni ko&apos;rsatish</span>
                <input
                  type="checkbox"
                  checked={settings.showCursorLabel}
                  onChange={(e) => onUpdateSettings({showCursorLabel: e.target.checked})}
                  className="h-4 w-4 accent-[#EF3B4F]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-[#F5F5FA]">Kamera kursorga ergashsin</span>
                <input
                  type="checkbox"
                  checked={settings.cameraFollow}
                  onChange={(e) => onUpdateSettings({cameraFollow: e.target.checked})}
                  className="h-4 w-4 accent-[#EF3B4F]"
                />
              </label>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#F5F5FA]">Yozilish usuli</h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({typingMode: 'char'})}
                  className={`rounded-xl px-2.5 py-2 text-xs font-medium transition-all ${
                    settings.typingMode === 'char'
                      ? 'glass-card-active text-[#F5F5FA]'
                      : 'border border-white/10 bg-white/[0.03] text-[#A2A2B4]'
                  }`}
                >
                  Harfma-harf
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({typingMode: 'word'})}
                  className={`rounded-xl px-2.5 py-2 text-xs font-medium transition-all ${
                    settings.typingMode === 'word'
                      ? 'glass-card-active text-[#F5F5FA]'
                      : 'border border-white/10 bg-white/[0.03] text-[#A2A2B4]'
                  }`}
                >
                  So&apos;zma-so&apos;z
                </button>
              </div>
            </div>

            <div className="space-y-4 border-t border-white/10 pt-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Kursor nuri (Glow)</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round(settings.glowIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.glowIntensity}
                  onChange={(e) => onUpdateSettings({glowIntensity: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F5F5FA]">Ekran donadorligi</span>
                  <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                    {Math.round(settings.grainIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.04}
                  value={settings.grainIntensity}
                  onChange={(e) => onUpdateSettings({grainIntensity: Number(e.target.value)})}
                  className="studio-slider mt-2 w-full"
                />
              </div>
            </div>

            <div className="border-t border-white/10 pt-4">
              <label htmlFor="arg-color" className="block text-xs font-semibold text-[#F5F5FA]">
                Argument rangi
              </label>
              <div className="mt-2 flex items-center gap-2">
                {['#E9C46A', '#67E8F9', '#A3E635', '#F9A8D4'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() => onUpdateSettings({argColor: hex})}
                    className={`h-6 w-6 rounded-full border-2 ${
                      settings.argColor.toLowerCase() === hex.toLowerCase()
                        ? 'border-white'
                        : 'border-white/20'
                    }`}
                    style={{backgroundColor: hex}}
                  />
                ))}
                <input
                  id="arg-color"
                  type="color"
                  value={settings.argColor}
                  onChange={(e) => onUpdateSettings({argColor: e.target.value})}
                  className="h-6 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
                />
              </div>
            </div>
          </>
        )}

        {tab === 'outro' && (
          <>
            <label className="flex cursor-pointer items-center justify-between text-xs">
              <span className="font-semibold text-[#F5F5FA]">Outro kartasini yoqish</span>
              <input
                type="checkbox"
                checked={settings.outroEnabled}
                onChange={(e) => onUpdateSettings({outroEnabled: e.target.checked})}
                className="h-4 w-4 accent-[#EF3B4F]"
              />
            </label>

            <div>
              <label htmlFor="outro-title" className="block text-xs font-semibold text-[#F5F5FA]">
                Sarlavha
              </label>
              <input
                id="outro-title"
                type="text"
                maxLength={28}
                value={settings.outroTitle}
                onChange={(e) => onUpdateSettings({outroTitle: e.target.value})}
                placeholder="TRIMMED_WHAM___LAST"
                className="glass-input mt-2 w-full rounded-lg px-2.5 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="outro-sub" className="block text-xs font-semibold text-[#F5F5FA]">
                Pastki yozuv
              </label>
              <input
                id="outro-sub"
                type="text"
                maxLength={32}
                value={settings.outroSubtitle}
                onChange={(e) => onUpdateSettings({outroSubtitle: e.target.value})}
                placeholder="kodlyric studio"
                className="glass-input mt-2 w-full rounded-lg px-2.5 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#F5F5FA]">Boshlanish kechikishi</span>
                <span className="font-mono text-[11px] text-[#A2A2B4] tabular-nums">
                  {settings.outroDuration.toFixed(1)} s
                </span>
              </div>
              <input
                type="range"
                min={1.2}
                max={4.5}
                step={0.1}
                value={settings.outroDuration}
                onChange={(e) => onUpdateSettings({outroDuration: Number(e.target.value)})}
                className="studio-slider mt-2 w-full"
              />
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#A2A2B4]">
                Oxirgi subtitr tugaganidan keyin necha soniya o&apos;tib waveform kartasi paydo bo&apos;lishi.
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
