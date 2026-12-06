// client/layout/taskbar.tsx
// 底部系统任务栏
//
// 左侧：所有模块（气泡，4 列，滚轮翻页）、系统设置
// 中间：已打开的模块（持久化；右键可置顶/关闭）
// 右侧：时钟
//
// 「所有模块」是气泡而不是抽屉；系统设置仍打开右侧设置抽屉。

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pin, PinOff, X } from 'lucide-react';
import sidebarItems from '../config/sidebar.config';
import useAppStore from '../stores/app';
import useTaskbarStore from '../stores/taskbar';

/** 气泡里的首页入口 */
const HOME_ENTRY = { id: 'start', label: '首页', icon: '🏠' } as const;

type TaskItem = (typeof sidebarItems)[number];
type ContextMenuState = { id: string; x: number; y: number };

const Taskbar: React.FC = () => {
  const activeItem = useAppStore((state) => state.activeItem);
  const setActiveItem = useAppStore((state) => state.setActiveItem);
  const setSettingOpen = useAppStore((state) => state.setSettingOpen);

  const openIds = useTaskbarStore((state) => state.openIds);
  const pinnedIds = useTaskbarStore((state) => state.pinnedIds);
  const openTask = useTaskbarStore((state) => state.openTask);
  const closeTask = useTaskbarStore((state) => state.closeTask);
  const togglePin = useTaskbarStore((state) => state.togglePin);

  const [modulesOpen, setModulesOpen] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [now, setNow] = useState(() => new Date());

  const popoverRef = useRef<HTMLDivElement>(null);
  const modulesButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // 当前模块自动加入任务栏；任务列表本身持久化在 localStorage
  useEffect(() => {
    if (activeItem === 'start') return;
    if (!sidebarItems.some((item) => item.id === activeItem)) return;
    openTask(activeItem);
  }, [activeItem, openTask]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // 点击气泡外部 / ESC 关闭
  useEffect(() => {
    if (!modulesOpen) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        modulesButtonRef.current?.contains(target)
      ) {
        return;
      }
      setModulesOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModulesOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modulesOpen]);

  // 右键菜单：点击外部、ESC、滚动/缩放时关闭
  useEffect(() => {
    if (!menu) return;

    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null);
    };
    const onWindowChange = () => setMenu(null);

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onWindowChange);
      window.removeEventListener('scroll', onWindowChange, true);
    };
  }, [menu]);

  const tasks = useMemo(() => {
    const pinned = pinnedIds
      .map((id) => sidebarItems.find((item) => item.id === id))
      .filter((item): item is TaskItem => item !== undefined);
    const pinnedSet = new Set(pinned.map((item) => item.id));
    const opened = openIds
      .filter((id) => !pinnedSet.has(id))
      .map((id) => sidebarItems.find((item) => item.id === id))
      .filter((item): item is TaskItem => item !== undefined);
    return [...pinned, ...opened];
  }, [openIds, pinnedIds]);

  const entries = [HOME_ENTRY, ...sidebarItems];
  const menuTask = menu
    ? sidebarItems.find((item) => item.id === menu.id)
    : undefined;
  const menuPinned = menu ? pinnedIds.includes(menu.id) : false;

  const openMenu = (event: React.MouseEvent<HTMLButtonElement>, id: string) => {
    event.preventDefault();
    event.stopPropagation();

    const width = 176;
    const height = 108;
    const x = Math.max(
      8,
      Math.min(event.clientX, window.innerWidth - width - 8),
    );
    const y = Math.max(8, window.innerHeight - 56 - height - 8);
    setMenu({ id, x, y });
    setModulesOpen(false);
  };

  const handleTogglePin = (id: string) => {
    togglePin(id);
    setMenu(null);
  };

  const handleClose = (id: string) => {
    const remaining = tasks.filter((item) => item.id !== id);
    // 先切走再移除，避免「当前模块」的自动记录 effect 把刚关闭的项重新加回来
    if (activeItem === id) {
      setActiveItem(remaining[0]?.id ?? 'start');
    }
    closeTask(id);
    setMenu(null);
  };

  const time = now.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const date = now.toLocaleDateString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  });

  return (
    <>
      <footer className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-t border-red-500/20 bg-neutral-950 bg-gradient-to-r from-neutral-950/95 via-red-950/90 to-neutral-950/95 px-3 shadow-[0_-6px_24px_rgba(0,0,0,0.35)] backdrop-blur-xl">
        {/* 左一：所有模块（气泡） */}
        <div className="relative shrink-0">
          <button
            ref={modulesButtonRef}
            type="button"
            title="所有模块"
            aria-label="所有模块"
            aria-expanded={modulesOpen}
            onClick={() => setModulesOpen((open) => !open)}
            className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-base text-white transition-colors ${
              modulesOpen ? 'bg-red-500' : 'bg-red-600 hover:bg-red-500'
            }`}
          >
            ▦
          </button>

          {modulesOpen && (
            <div
              ref={popoverRef}
              className="absolute bottom-full left-0 z-50 mb-2 w-[340px] rounded-2xl border border-red-500/25 bg-neutral-950/95 p-3 shadow-2xl backdrop-blur-xl"
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-500 text-neutral-200">
                  所有模块
                </span>
                <span className="text-10px text-neutral-600">滚轮查看更多</span>
              </div>

              <div className="scroll-none grid max-h-[140px] grid-cols-4 gap-2 overflow-y-auto pr-0.5">
                {entries.map((item) => {
                  const active = activeItem === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        if (item.id !== 'start') openTask(item.id);
                        setActiveItem(item.id);
                        setModulesOpen(false);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 transition-colors cursor-pointer ${
                        active
                          ? 'border-red-500/40 bg-red-600/15'
                          : 'border-transparent bg-neutral-900/40 hover:bg-neutral-800/70'
                      }`}
                    >
                      <span className="text-lg leading-none">{item.icon}</span>
                      <span
                        className={`w-full truncate text-center text-10px ${
                          active ? 'text-white' : 'text-neutral-400'
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 左二：系统设置（右侧抽屉） */}
        <button
          type="button"
          title="系统设置"
          aria-label="系统设置"
          onClick={() => setSettingOpen(true)}
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-transparent text-base text-neutral-400 transition-colors hover:bg-neutral-800/70 hover:text-neutral-200"
        >
          ⚙️
        </button>

        <span className="h-6 w-px shrink-0 bg-red-500/20" />

        {/* 已打开的模块 */}
        <div className="scroll-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tasks.length === 0 ? (
            <span className="px-2 text-10px text-neutral-600">
              点击左侧 ▦ 选择模块；右键任务可置顶/关闭
            </span>
          ) : (
            tasks.map((item) => {
              const active = activeItem === item.id;
              const pinned = pinnedIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  title={`${item.label}${pinned ? '（已置顶）' : ''} · 右键可置顶/关闭`}
                  aria-current={active ? 'page' : undefined}
                  aria-haspopup="menu"
                  onClick={() => setActiveItem(item.id)}
                  onContextMenu={(event) => openMenu(event, item.id)}
                  className={`flex h-10 shrink-0 items-center gap-2 rounded-lg px-2.5 text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-red-600/20 text-white ring-1 ring-red-500/30'
                      : 'bg-transparent text-neutral-400 hover:bg-neutral-800/70 hover:text-neutral-200'
                  }`}
                >
                  <span className="text-base">{item.icon}</span>
                  <span className="hidden md:inline">{item.label}</span>
                  {pinned && (
                    <Pin size={10} className="shrink-0 text-red-300" />
                  )}
                  {active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* 时钟 */}
        <div className="shrink-0 pr-1 text-right text-10px leading-tight text-neutral-500">
          <div>{time}</div>
          <div>{date}</div>
        </div>
      </footer>

      {/* 右键菜单 */}
      {menu &&
        menuTask &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            className="fixed z-[100] w-44 overflow-hidden rounded-xl border border-red-500/20 bg-neutral-950/95 p-1 shadow-2xl backdrop-blur-xl"
            onContextMenu={(event) => event.preventDefault()}
          >
            <div className="truncate px-2 py-1.5 text-10px text-neutral-500">
              {menuTask.label}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleTogglePin(menu.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-neutral-300 transition-colors hover:bg-red-500/10 hover:text-white"
            >
              {menuPinned ? <PinOff size={13} /> : <Pin size={13} />}
              {menuPinned ? '取消置顶' : '置顶'}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleClose(menu.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-red-300 transition-colors hover:bg-red-500/15 hover:text-red-200"
            >
              <X size={13} />
              关闭
            </button>
          </div>,
          document.body,
        )}
    </>
  );
};

export default Taskbar;
