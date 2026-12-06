// client/pages/BuildProgress.tsx
// 独立构建进度窗口：复用前端资源，但由 build-progress 窗口标签进入。
// 构建进程在 Rust 后台任务里，关闭本窗口不会中断构建。

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';

interface BuildStatus {
  running: boolean;
  log: string[];
  started_at: string;
  command: string;
  exit_code: number | null;
  cancelled: boolean;
  error: string | null;
}

const formatElapsed = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const BuildProgress: React.FC = () => {
  const [status, setStatus] = useState<BuildStatus | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [autoScroll, setAutoScroll] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;

    const poll = async () => {
      try {
        const next = await invoke<BuildStatus>('get_build_status');
        if (!alive) return;
        setStatus(next);
        setError('');
      } catch (e) {
        if (alive) setError(String(e));
      }
    };

    void poll();
    const statusTimer = window.setInterval(poll, 800);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      window.clearInterval(statusTimer);
      window.clearInterval(clockTimer);
    };
  }, []);

  useEffect(() => {
    if (!autoScroll) return;
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [status?.log.length, autoScroll]);

  const running = status?.running ?? false;
  const startedAt = status?.started_at
    ? new Date(status.started_at.replace(' ', 'T')).getTime()
    : 0;
  const elapsed =
    running && startedAt
      ? Math.max(0, Math.floor((now - startedAt) / 1000))
      : null;

  const state = running
    ? { label: '构建中', className: 'text-amber-300', icon: Loader2 }
    : status?.cancelled
      ? { label: '已取消', className: 'text-neutral-400', icon: XCircle }
      : status?.error
        ? { label: '构建失败', className: 'text-red-300', icon: XCircle }
        : status?.log.length && status?.exit_code === 0
          ? {
              label: '构建完成',
              className: 'text-emerald-300',
              icon: CheckCircle2,
            }
          : status?.log.length
            ? {
                label: '构建结束',
                className: 'text-neutral-300',
                icon: CheckCircle2,
              }
            : {
                label: '等待构建',
                className: 'text-neutral-500',
                icon: Terminal,
              };

  const lines = (status?.log ?? []).slice(-2000);
  const StatusIcon = state.icon;

  const closeWindow = () => {
    void getCurrentWindow().close();
  };

  const cancelBuild = async () => {
    try {
      await invoke('cancel_build');
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-neutral-950 text-neutral-200">
      {/* 标题栏 */}
      <header className="flex shrink-0 items-center justify-between border-b border-red-500/20 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Terminal size={16} className="shrink-0 text-red-400" />
          <span className="text-sm font-600 text-white">构建进度</span>
          <span
            className={`flex items-center gap-1 rounded-full border border-neutral-700/60 px-2 py-0.5 text-10px ${state.className}`}
          >
            <StatusIcon
              size={11}
              className={running ? 'animate-spin' : undefined}
            />
            {state.label}
          </span>
        </div>
        <button
          type="button"
          title="关闭进度窗口"
          onClick={closeWindow}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
        >
          <X size={15} />
        </button>
      </header>

      {/* 命令与计时 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-4 py-2 text-10px text-neutral-500">
        <span className="min-w-0 truncate" title={status?.command}>
          {status?.command || '尚未开始构建'}
        </span>
        <span className="shrink-0">
          {elapsed !== null ? `已运行 ${formatElapsed(elapsed)}` : '后台构建'}
        </span>
      </div>

      {running && (
        <div className="h-0.5 shrink-0 overflow-hidden bg-neutral-800">
          <div className="h-full w-1/3 animate-pulse bg-red-500" />
        </div>
      )}

      {error && (
        <div className="shrink-0 border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* 日志 */}
      <div
        ref={logRef}
        className="min-h-0 flex-1 overflow-y-auto bg-black/50 p-3 font-mono text-11px leading-relaxed whitespace-pre-wrap break-all"
      >
        {lines.length === 0 ? (
          <span className="text-neutral-600">
            等待构建开始。构建命令由 Rust 后台任务执行，切换主窗口页面不会中断。
          </span>
        ) : (
          lines.map((line, index) => (
            <div
              key={`${index}-${line.slice(0, 24)}`}
              className={
                line.includes('失败') || line.startsWith('✖')
                  ? 'text-red-400'
                  : line.includes('完成') ||
                      line.includes('成功') ||
                      line.startsWith('✔')
                    ? 'text-emerald-400'
                    : line.startsWith('──')
                      ? 'text-cyan-400'
                      : 'text-neutral-300'
              }
            >
              {line}
            </div>
          ))
        )}
      </div>

      {/* 底部操作 */}
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-neutral-800 px-4 py-2">
        <label className="flex cursor-pointer items-center gap-1 text-10px text-neutral-500">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
          />
          自动滚动
        </label>
        <div className="flex items-center gap-2">
          {running && (
            <button
              type="button"
              onClick={() => void cancelBuild()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/20 px-3 py-1.5 text-xs text-red-300 transition-colors hover:bg-red-500/30"
            >
              <Square size={11} />
              取消构建
            </button>
          )}
          <button
            type="button"
            onClick={closeWindow}
            className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-1.5 text-xs text-neutral-300 transition-colors hover:bg-neutral-700"
          >
            关闭窗口
          </button>
        </div>
      </footer>
    </div>
  );
};

export default BuildProgress;
