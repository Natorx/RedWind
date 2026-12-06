// client/layout/taskbar.tsx
// 底部系统任务栏
//
// 左侧：所有模块（气泡，4 列，滚轮翻页）、系统设置
// 中间：本次会话打开过的模块
// 右侧：时钟
//
// 「所有模块」是气泡而不是抽屉；系统设置仍打开右侧设置抽屉。

import { useEffect, useRef, useState } from 'react';
import sidebarItems from '../config/sidebar.config';
import useAppStore from '../stores/app';

/** 气泡里的首页入口 */
const HOME_ENTRY = { id: 'start', label: '首页', icon: '🏠' } as const;

const Taskbar: React.FC = () => {
  const activeItem = useAppStore((state) => state.activeItem);
  const setActiveItem = useAppStore((state) => state.setActiveItem);
  const setSettingOpen = useAppStore((state) => state.setSettingOpen);

  const [modulesOpen, setModulesOpen] = useState(false);
  /** 本次会话打开过的模块，作为任务栏里的「运行中任务」 */
  const [visited, setVisited] = useState<string[]>(() =>
    activeItem !== 'start' ? [activeItem] : [],
  );
  const [now, setNow] = useState(() => new Date());

  const popoverRef = useRef<HTMLDivElement>(null);
  const modulesButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (activeItem === 'start') return;
    setVisited((prev) =>
      prev.includes(activeItem) ? prev : [...prev, activeItem],
    );
  }, [activeItem]);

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

  const tasks = sidebarItems.filter((item) => visited.includes(item.id));
  const entries = [HOME_ENTRY, ...sidebarItems];

  const time = now.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const date = now.toLocaleDateString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  });

  return (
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

      {/* 运行中的模块 */}
      <div className="scroll-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {tasks.length === 0 ? (
          <span className="px-2 text-10px text-neutral-600">
            点击左上角图标选择模块
          </span>
        ) : (
          tasks.map((item) => {
            const active = activeItem === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setActiveItem(item.id)}
                className={`flex h-10 shrink-0 items-center gap-2 rounded-lg px-2.5 text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-red-600/20 text-white ring-1 ring-red-500/30'
                    : 'bg-transparent text-neutral-400 hover:bg-neutral-800/70 hover:text-neutral-200'
                }`}
              >
                <span className="text-base">{item.icon}</span>
                <span className="hidden md:inline">{item.label}</span>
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
  );
};

export default Taskbar;
