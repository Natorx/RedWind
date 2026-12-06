import { convertFileSrc } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useState } from 'react';
import { Image as ImageIcon, RotateCcw, Video, X } from 'lucide-react';
import Modal from './Modal';
import { useMsg } from './Msg';
import useWallpaperStore from '../stores/wallpaper';
import type { WallpaperKind } from '../stores/wallpaper';

interface WallpaperSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

const FILTERS: Record<WallpaperKind, { name: string; extensions: string[] }[]> =
  {
    image: [
      {
        name: '图片',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
      },
    ],
    video: [{ name: '视频', extensions: ['mp4', 'webm', 'mov', 'm4v', 'ogv'] }],
  };

const WallpaperSettings: React.FC<WallpaperSettingsProps> = ({
  isOpen,
  onClose,
}) => {
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const setWallpaper = useWallpaperStore((state) => state.setWallpaper);
  const clearWallpaper = useWallpaperStore((state) => state.clearWallpaper);
  const { showMsg } = useMsg();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [isOpen, wallpaper?.kind, wallpaper?.path]);

  let previewSrc = '';
  if (wallpaper) {
    try {
      previewSrc = convertFileSrc(wallpaper.path);
    } catch {
      previewSrc = '';
    }
  }

  const choose = async (kind: WallpaperKind) => {
    try {
      const picked = await open({
        multiple: false,
        directory: false,
        title: kind === 'image' ? '选择图片壁纸' : '选择视频壁纸',
        filters: FILTERS[kind],
      });
      if (typeof picked !== 'string') return;

      setWallpaper({ kind, path: picked });
      setFailed(false);
      showMsg(
        kind === 'image' ? '图片壁纸已应用' : '视频壁纸已应用',
        'success',
        2000,
      );
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  const reset = () => {
    clearWallpaper();
    setFailed(false);
    showMsg('已恢复默认背景', 'success', 2000);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="壁纸设置" size="lg">
      <div className="flex flex-col gap-4">
        {/* 当前壁纸预览 */}
        <div className="relative aspect-video overflow-hidden rounded-xl border border-neutral-700 bg-neutral-950">
          {wallpaper && previewSrc && !failed ? (
            wallpaper.kind === 'video' ? (
              <video
                key={previewSrc}
                src={previewSrc}
                autoPlay
                muted
                loop
                playsInline
                onError={() => setFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                key={previewSrc}
                src={previewSrc}
                alt="壁纸预览"
                onError={() => setFailed(true)}
                className="h-full w-full object-cover"
              />
            )
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-neutral-500">
              <ImageIcon size={28} />
              <span className="text-xs">
                {failed ? '壁纸加载失败，请重新选择' : '当前使用默认背景'}
              </span>
            </div>
          )}

          {wallpaper && (
            <button
              type="button"
              title="还原默认背景"
              aria-label="还原默认背景"
              onClick={reset}
              className="absolute right-2 top-2 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-black/60 text-white backdrop-blur transition-colors hover:bg-red-600"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* 选择按钮 */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void choose('image')}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-neutral-200 transition-colors hover:border-red-500/40 hover:bg-neutral-700"
          >
            <ImageIcon size={14} />
            选择图片
          </button>
          <button
            type="button"
            onClick={() => void choose('video')}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs text-neutral-200 transition-colors hover:border-red-500/40 hover:bg-neutral-700"
          >
            <Video size={14} />
            选择视频
          </button>
        </div>

        {wallpaper && (
          <div className="flex items-center justify-between gap-3 text-10px text-neutral-500">
            <span className="min-w-0 truncate" title={wallpaper.path}>
              {wallpaper.path}
            </span>
            <span className="shrink-0 text-neutral-400">
              {wallpaper.kind === 'video' ? '视频壁纸' : '图片壁纸'}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-800 pt-3">
          <p className="text-10px text-neutral-500">
            支持图片与视频；右上角 ✕ 可恢复默认背景。
          </p>
          {wallpaper && (
            <button
              type="button"
              onClick={reset}
              className="flex cursor-pointer items-center gap-1 text-10px text-red-300 transition-colors hover:text-red-200"
            >
              <RotateCcw size={11} />
              恢复默认
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default WallpaperSettings;
