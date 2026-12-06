import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface TaskbarState {
  /** 已打开的模块，按打开顺序排列 */
  openIds: string[];
  /** 已置顶的模块，排在最前；新置顶的放最前 */
  pinnedIds: string[];
  openTask: (id: string) => void;
  closeTask: (id: string) => void;
  togglePin: (id: string) => void;
}

const useTaskbarStore = create<TaskbarState>()(
  persist(
    (set) => ({
      openIds: [],
      pinnedIds: [],
      openTask: (id) =>
        set((state) => {
          if (id === 'start' || state.openIds.includes(id)) return {};
          return { openIds: [...state.openIds, id] };
        }),
      closeTask: (id) =>
        set((state) => ({
          openIds: state.openIds.filter((item) => item !== id),
          pinnedIds: state.pinnedIds.filter((item) => item !== id),
        })),
      togglePin: (id) =>
        set((state) => {
          if (id === 'start') return {};
          const pinned = state.pinnedIds.includes(id);
          if (pinned) {
            return {
              pinnedIds: state.pinnedIds.filter((item) => item !== id),
            };
          }
          return {
            pinnedIds: [id, ...state.pinnedIds.filter((item) => item !== id)],
            openIds: state.openIds.includes(id)
              ? state.openIds
              : [...state.openIds, id],
          };
        }),
    }),
    {
      name: 'redwind-taskbar',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        openIds: state.openIds,
        pinnedIds: state.pinnedIds,
      }),
    },
  ),
);

export default useTaskbarStore;
