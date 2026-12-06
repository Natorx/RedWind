/**
 * client/pages/Drives.tsx
 * @Description: 磁盘测试页 —— 验证 RedWind 能否读取本机映射的网络盘（Samba 共享）
 *
 * 上半：全部逻辑盘（网络盘在前），显示盘符、UNC 路径、容量、映射状态
 * 下半：点击任一目录进入浏览，验证网络盘是否真的可读
 */
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useState } from 'react';
import {
  HardDrive,
  Network,
  RefreshCw,
  Folder,
  File as FileIcon,
  Loader2,
  ChevronRight,
  AlertCircle,
  Home,
} from 'lucide-react';
import PageBox from '../components/PageBox';
import { useMsg } from '../components/Msg';

/* ==================== 类型 ==================== */

interface DriveInfo {
  letter: string;
  root: string;
  label: string;
  kind: string;
  is_network: boolean;
  remote: string;
  host: string;
  share: string;
  total_bytes: number;
  free_bytes: number;
  fs: string;
  status: string;
}

interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: string;
}

/* ==================== 工具 ==================== */

/** 字节数转可读体积 */
function humanSize(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** 盘类型 → 中文 */
const KIND_LABEL: Record<string, string> = {
  remote: '网络盘',
  fixed: '本地磁盘',
  removable: '可移动',
  cdrom: '光驱',
  ramdisk: '内存盘',
  unknown: '未知',
};

/** 映射状态 → 展示样式 */
function statusStyle(status: string): { text: string; cls: string } {
  const s = status.toUpperCase();
  if (!s) return { text: '', cls: '' };
  if (s.includes('OK') || s.includes('正常')) {
    return { text: '已连接', cls: 'bg-emerald-500/15 text-emerald-400' };
  }
  if (s.includes('UNAVAILABLE') || s.includes('不可用')) {
    return { text: '不可用', cls: 'bg-amber-500/15 text-amber-400' };
  }
  if (s.includes('DISCONNECT') || s.includes('断开')) {
    return { text: '已断开', cls: 'bg-red-500/15 text-red-400' };
  }
  return { text: status, cls: 'bg-neutral-600/30 text-neutral-400' };
}

/* ==================== 主页面 ==================== */

const Drives: React.FC = () => {
  const { showMsg } = useMsg();

  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  /** 当前浏览的路径；为空表示未进入浏览 */
  const [curPath, setCurPath] = useState('');
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await invoke<DriveInfo[]>('list_drives');
      setDrives(list);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** 进入一个目录 */
  const openDir = useCallback(
    async (path: string) => {
      setCurPath(path);
      setBrowsing(true);
      setBrowseError('');
      try {
        const list = await invoke<DirEntry[]>('list_dir', { path });
        setEntries(list);
      } catch (e) {
        setEntries([]);
        setBrowseError(String(e));
        showMsg(String(e), 'error', 4000);
      } finally {
        setBrowsing(false);
      }
    },
    [showMsg],
  );

  /** 返回上一级（到盘符根为止） */
  const goUp = () => {
    if (!curPath) return;
    const norm = curPath.replace(/\//g, '\\').replace(/\\+$/, '');
    const idx = norm.lastIndexOf('\\');
    // "S:" 或 "S:\" 已到根，不再上溯
    if (idx <= 1 || norm.length <= 2) return;
    void openDir(norm.slice(0, idx));
  };

  const netDrives = drives.filter((d) => d.is_network);
  const localDrives = drives.filter((d) => !d.is_network);

  return (
    <PageBox>
      <div className="p-6 max-w-[1400px] mx-auto">
        {/* ---- 顶部 ---- */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <HardDrive size={18} className="text-red-400" />
            <div>
              <h1 className="text-sm font-semibold text-white">磁盘测试</h1>
              <p className="text-[0.688rem] text-neutral-500">
                共 {drives.length} 个逻辑盘
                {netDrives.length > 0 && ` · 其中网络盘 ${netDrives.length} 个`}
              </p>
            </div>
          </div>
          <button
            onClick={() => void load()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg
                bg-neutral-700 text-neutral-200 cursor-pointer border-none
                hover:bg-neutral-600 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            刷新
          </button>
        </div>

        {error && (
          <div
            className="mb-4 flex items-start gap-2 px-3 py-2 rounded-lg
              bg-red-500/10 border border-red-500/30 text-xs text-red-400"
          >
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex gap-4 items-start flex-col lg:flex-row">
          {/* ---- 左：磁盘列表 ---- */}
          <div className="flex-1 min-w-0 w-full">
            {loading ? (
              <div className="text-center py-12 text-xs text-neutral-500">
                读取中…
              </div>
            ) : (
              <>
                {netDrives.length > 0 && (
                  <DriveGroup
                    title="🌐 网络盘（已映射的 Samba 共享）"
                    drives={netDrives}
                    onOpen={(p) => void openDir(p)}
                    activePath={curPath}
                  />
                )}
                <DriveGroup
                  title="💽 本地磁盘"
                  drives={localDrives}
                  onOpen={(p) => void openDir(p)}
                  activePath={curPath}
                />
              </>
            )}
          </div>

          {/* ---- 右：目录浏览 ---- */}
          <aside className="w-full lg:w-[440px] shrink-0">
            <div className="bg-neutral-900/80 border border-red-500/15 rounded-xl overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-white/[0.07]">
                <div className="text-xs text-neutral-300 mb-1">目录浏览</div>
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 text-[0.688rem] font-mono text-neutral-500 truncate">
                    {curPath || '点击左侧磁盘或目录进入'}
                  </span>
                  <button
                    onClick={goUp}
                    disabled={!curPath || curPath.length <= 3}
                    className="p-1 rounded bg-neutral-700 text-neutral-200 cursor-pointer
                        border-none hover:bg-neutral-600 disabled:opacity-40 shrink-0"
                    title="上一级"
                  >
                    <Home size={12} />
                  </button>
                </div>
              </div>

              <div className="h-[62vh] min-h-[300px] overflow-y-auto">
                {!curPath ? (
                  <div className="p-6 text-center text-xs text-neutral-600">
                    选择左侧任一磁盘，验证是否可读
                  </div>
                ) : browsing ? (
                  <div className="p-6 text-center text-xs text-neutral-500">
                    <Loader2 size={16} className="animate-spin mx-auto mb-2" />
                    读取中…
                  </div>
                ) : browseError ? (
                  <div className="p-4 text-xs text-red-400 break-all">
                    {browseError}
                  </div>
                ) : entries.length === 0 ? (
                  <div className="p-6 text-center text-xs text-neutral-600">
                    该目录为空
                  </div>
                ) : (
                  entries.map((e) => (
                    <button
                      key={e.path}
                      onClick={() => e.is_dir && void openDir(e.path)}
                      disabled={!e.is_dir}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs
                          border-none bg-transparent transition-colors
                          ${
                            e.is_dir
                              ? 'cursor-pointer hover:bg-white/[0.05] text-neutral-200'
                              : 'cursor-default text-neutral-500'
                          }`}
                    >
                      {e.is_dir ? (
                        <Folder size={13} className="text-amber-400 shrink-0" />
                      ) : (
                        <FileIcon
                          size={13}
                          className="text-neutral-600 shrink-0"
                        />
                      )}
                      <span className="flex-1 min-w-0 truncate">{e.name}</span>
                      <span className="text-[0.625rem] text-neutral-600 shrink-0 tabular-nums">
                        {e.is_dir ? '' : humanSize(e.size)}
                      </span>
                      <span className="text-[0.625rem] text-neutral-700 shrink-0 w-20 text-right">
                        {e.modified}
                      </span>
                      {e.is_dir && (
                        <ChevronRight
                          size={12}
                          className="text-neutral-700 shrink-0"
                        />
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </PageBox>
  );
};

/* ==================== 子组件 ==================== */

/** 一组磁盘 */
const DriveGroup: React.FC<{
  title: string;
  drives: DriveInfo[];
  onOpen: (path: string) => void;
  activePath: string;
}> = ({ title, drives, onOpen, activePath }) => {
  if (drives.length === 0) return null;
  return (
    <section className="mb-4">
      <h2 className="text-xs text-neutral-400 mb-2 px-1">{title}</h2>
      <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {drives.map((d) => {
          const st = statusStyle(d.status);
          const used = d.total_bytes - d.free_bytes;
          const pct = d.total_bytes > 0 ? (used / d.total_bytes) * 100 : 0;
          return (
            <button
              key={d.letter}
              onClick={() => onOpen(d.root)}
              className={`text-left p-3 rounded-xl border transition-colors cursor-pointer
                  bg-neutral-900/80 ${
                    activePath === d.root
                      ? 'border-red-500'
                      : 'border-red-500/15 hover:border-red-500/40'
                  }`}
            >
              <div className="flex items-center gap-2 mb-1.5">
                {d.is_network ? (
                  <Network size={14} className="text-cyan-400 shrink-0" />
                ) : (
                  <HardDrive size={14} className="text-neutral-400 shrink-0" />
                )}
                <span className="text-sm font-mono font-medium text-white">
                  {d.letter}
                </span>
                {st.text && (
                  <span
                    className={`text-[0.625rem] px-1.5 py-0.5 rounded ${st.cls}`}
                  >
                    {st.text}
                  </span>
                )}
                <span className="ml-auto text-[0.625rem] text-neutral-600 shrink-0">
                  {KIND_LABEL[d.kind] ?? d.kind}
                </span>
              </div>

              <div className="text-[0.688rem] text-neutral-400 truncate mb-1">
                {d.label || (d.share ? `共享：${d.share}` : '（无卷标）')}
              </div>

              {d.remote && (
                <div
                  className="text-[0.625rem] font-mono text-cyan-500/80 truncate mb-1.5"
                  title={d.remote}
                >
                  {d.remote}
                </div>
              )}

              {d.total_bytes > 0 ? (
                <>
                  <div className="h-1 rounded-full bg-neutral-800 overflow-hidden mb-1">
                    <div
                      className={`h-full rounded-full ${
                        pct > 90
                          ? 'bg-red-500'
                          : pct > 75
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[0.625rem] text-neutral-600">
                    <span>已用 {humanSize(used)}</span>
                    <span>
                      可用 {humanSize(d.free_bytes)} /{' '}
                      {humanSize(d.total_bytes)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-[0.625rem] text-neutral-600">
                  容量不可读{d.fs ? ` · ${d.fs}` : ''}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default Drives;
