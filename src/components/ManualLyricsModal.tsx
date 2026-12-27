import {useState} from 'react';
import {X} from 'lucide-react';

interface ManualLyricsModalProps {
  open: boolean;
  onClose: () => void;
  onApply: (text: string) => void;
}

const SAMPLE_UZ_TEXT = `// tungi shahar chiroqlari yonar
mening yuragimda sening isming bor
vaqt to'xtab qolsa edi bir zum
qalbimda faqat sevgi qoladi`;

export function ManualLyricsModal({open, onClose, onApply}: ManualLyricsModalProps) {
  const [text, setText] = useState(SAMPLE_UZ_TEXT);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md">
      <div className="glass-modal w-full max-w-lg rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/12 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#F5F5FA]">Matnni qo&apos;lda kiritish</h2>
            <p className="mt-0.5 text-xs text-[#A2A2B4]">
              Har bir qator alohida subtitr qatoriga aylanadi. `//` bilan boshlasangiz izoh bo&apos;ladi.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="glass-btn rounded-lg p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <textarea
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Subtitr matnini shu yerga yozing..."
            className="glass-input w-full rounded-xl p-3 font-mono text-xs leading-relaxed"
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn rounded-xl px-4 py-2 text-xs font-medium"
            >
              Bekor qilish
            </button>
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => {
                onApply(text);
                onClose();
              }}
              className="glass-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-40"
            >
              Subtitrga aylantirish
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
