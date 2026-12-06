import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type WallpaperKind = 'image' | 'video';

export interface Wallpaper {
  kind: WallpaperKind;
  path: string;
}

interface WallpaperState {
  wallpaper: Wallpaper | null;
  setWallpaper: (wallpaper: Wallpaper) => void;
  clearWallpaper: () => void;
}

const useWallpaperStore = create<WallpaperState>()(
  persist(
    (set) => ({
      wallpaper: null,
      setWallpaper: (wallpaper) => set({ wallpaper }),
      clearWallpaper: () => set({ wallpaper: null }),
    }),
    {
      name: 'redwind-wallpaper',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ wallpaper: state.wallpaper }),
    },
  ),
);

export default useWallpaperStore;
