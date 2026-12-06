import { convertFileSrc } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import useWallpaperStore from '../stores/wallpaper';

/**
 * 全局壁纸层：图片/视频铺满主界面，并加一层暗色遮罩保证内容可读。
 * 不使用壁纸时保持原来的 neutral-950 默认背景。
 */
const WallpaperLayer: React.FC = () => {
  const wallpaper = useWallpaperStore((state) => state.wallpaper);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [wallpaper?.kind, wallpaper?.path]);

  let src = '';
  if (wallpaper) {
    try {
      src = convertFileSrc(wallpaper.path);
    } catch {
      src = '';
    }
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-neutral-950"
    >
      {wallpaper &&
        !failed &&
        src &&
        (wallpaper.kind === 'video' ? (
          <video
            key={src}
            src={src}
            autoPlay
            muted
            loop
            playsInline
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            key={src}
            src={src}
            alt=""
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ))}

      {wallpaper && !failed && (
        <div className="absolute inset-0 bg-gradient-to-b from-neutral-950/40 via-neutral-950/55 to-neutral-950/80" />
      )}
    </div>
  );
};

export default WallpaperLayer;
