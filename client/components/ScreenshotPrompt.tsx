import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import Modal from './Modal';
import { useMsg } from './Msg';

/**
 * 全局截图询问弹窗。
 * 只有「开启检测、关闭自动保存」时 Rust 才会发 screenshot://detected。
 */
const ScreenshotPrompt: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const { showMsg } = useMsg();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let alive = true;

    void listen('screenshot://detected', () => {
      if (alive) setOpen(true);
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });

    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const images = await invoke<unknown[]>('capture_clipboard_image');
      showMsg(
        images.length > 1 ? `已保存 ${images.length} 张截图` : '截图已保存',
        'success',
        2500,
      );
      setOpen(false);
    } catch (e) {
      showMsg(`保存截图失败：${String(e)}`, 'error', 4000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={() => setOpen(false)}
      title="检测到截图"
      size="sm"
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-6 text-neutral-300">
          检测到 PrintScreen，是否保存到「个人媒体」？
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={saving}
            className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-800 px-4 py-2 text-xs text-neutral-300 transition-colors hover:bg-neutral-700 disabled:opacity-50"
          >
            不保存
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="cursor-pointer rounded-lg border border-red-500/40 bg-red-500/20 px-4 py-2 text-xs text-red-200 transition-colors hover:bg-red-500/30 disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存截图'}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default ScreenshotPrompt;
