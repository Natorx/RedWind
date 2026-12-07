import { listen } from '@tauri-apps/api/event';
import { useEffect, useRef, useState } from 'react';
import { Loader2, XCircle } from 'lucide-react';

interface AutoSaveEvent {
  state: 'saving' | 'done';
  ok: boolean;
}

/** 全局自动保存状态：右上角显示「截图自动保存中」 */
const ScreenshotAutoSaveToast: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const hideTimer = useRef<number | undefined>(undefined);
  const shownAt = useRef(0);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let alive = true;

    void listen<AutoSaveEvent>('screenshot://auto-save', (event) => {
      if (!alive) return;
      const { state, ok } = event.payload;
      if (hideTimer.current) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = undefined;
      }
      if (state === 'saving') {
        shownAt.current = Date.now();
        setStatus('saving');
        return;
      }
      if (ok) {
        // 保存通常很快，至少让「自动保存中」停留 900ms，避免一闪而过
        const remain = Math.max(0, 900 - (Date.now() - shownAt.current));
        hideTimer.current = window.setTimeout(() => setStatus('idle'), remain);
      } else {
        setStatus('failed');
        hideTimer.current = window.setTimeout(() => setStatus('idle'), 2200);
      }
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });

    return () => {
      alive = false;
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      unlisten?.();
    };
  }, []);

  if (status === 'idle') return null;

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[200]">
      <div
        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs shadow-2xl backdrop-blur-xl ${
          status === 'saving'
            ? 'border-red-500/30 bg-neutral-950/95 text-red-200'
            : 'border-amber-500/40 bg-neutral-950/95 text-amber-200'
        }`}
      >
        {status === 'saving' ? (
          <Loader2 size={14} className="animate-spin" />
        ) : (
          <XCircle size={14} />
        )}
        <span>
          {status === 'saving' ? '截图自动保存中' : '截图自动保存失败'}
        </span>
      </div>
    </div>
  );
};

export default ScreenshotAutoSaveToast;
