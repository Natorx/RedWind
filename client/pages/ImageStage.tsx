/**
 * client/pages/ImageStage.tsx
 * @Description: 个人媒体 —— 一键把剪贴板图片存入临时图库，并可 scp 传到远程主机；
 *               右侧面板还提供屏幕录制
 *
 * 依赖的后端命令见 src-tauri/src/mods/clipboard_image.rs
 *                     src-tauri/src/mods/screen_recording.rs
 */
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clipboard,
  Copy,
  Trash2,
  Upload,
  FolderOpen,
  Plus,
  RefreshCw,
  Check,
  AlertCircle,
  Server,
  Pencil,
  X,
  CheckSquare,
  Square,
  ChevronDown,
  Video,
  Camera,
} from 'lucide-react';
import PageBox from '../components/PageBox';
import Modal from '../components/Modal';
import { useMsg } from '../components/Msg';

/* ==================== 类型 ==================== */

interface StagedImage {
  id: number;
  file_name: string;
  path: string;
  title: string;
  width: number;
  height: number;
  bytes: number;
  format: string;
  source: string;
  created_at: string;
  uploaded: boolean;
  uploaded_to: string;
}

interface ScreenshotSettings {
  enabled: boolean;
  auto_save: boolean;
}

interface SshHost {
  id: number;
  name: string;
  host: string;
  port: number;
  user: string;
  remote_dir: string;
  key_path: string;
  created_at: string;
}

interface ImageStats {
  count: number;
  bytes: number;
  uploaded: number;
  dir: string;
}

interface TransferResult {
  ok: boolean;
  sent: number;
  failed: number;
  errors: string[];
  target: string;
}

interface TestResult {
  ok: boolean;
  dirExists: boolean;
  stdout: string;
  stderr: string;
  /** 失败时后端给出的可操作中文提示，优先展示 */
  hint: string;
  /** 本次实际使用的私钥路径，便于排查 */
  keyUsed: string;
  target: string;
}

/** 一次录屏结束后的结果（与后端 StopResult 对应） */
interface RecordingResult {
  ok: boolean;
  path: string;
  file_name: string;
  dir: string;
  bytes: number;
  duration_secs: number;
  error: string;
}

/** 一块显示器（与后端 DisplayInfo 对应） */
interface DisplayInfo {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  primary: boolean;
}

const EMPTY_HOST = {
  name: '',
  host: '',
  port: 22,
  user: '',
  remote_dir: '',
  key_path: '',
};

/* ==================== 工具 ==================== */

/** 字节数转可读体积 */
function humanSize(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** ISO 时间 -> 本地可读时间 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`;
}

/* ==================== 主页面 ==================== */

const ImageStage: React.FC = () => {
  const { showMsg } = useMsg();

  const [images, setImages] = useState<StagedImage[]>([]);
  const [stats, setStats] = useState<ImageStats | null>(null);
  const [hosts, setHosts] = useState<SshHost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** 正在抓取剪贴板 */
  const [capturing, setCapturing] = useState(false);
  /** 选中要传输的图片 id */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  /** 当前选中的主机 id */
  const [hostId, setHostId] = useState<number | null>(null);
  /** 传输中 */
  const [transferring, setTransferring] = useState(false);
  /** 连通性测试中 */
  const [testing, setTesting] = useState(false);
  /** 上次测试结果 */
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  /** 主机编辑弹窗 */
  const [hostFormOpen, setHostFormOpen] = useState(false);
  const [hostForm, setHostForm] = useState({ ...EMPTY_HOST });
  const [editingHostId, setEditingHostId] = useState<number | null>(null);
  const [savingHost, setSavingHost] = useState(false);
  const [hostError, setHostError] = useState('');

  /** 大图预览 */
  const [preview, setPreview] = useState<StagedImage | null>(null);

  /** 传输成功后询问是否删除图库内容 */
  const [askDelete, setAskDelete] = useState<{
    ids: number[];
    target: string;
  } | null>(null);

  /** 右侧「文件传输」面板展开状态（手风琴，默认展开） */
  const [transferOpen, setTransferOpen] = useState(true);
  /** 录屏中 */
  const [recording, setRecording] = useState(false);
  /** 录屏已进行秒数 */
  const [recSecs, setRecSecs] = useState(0);
  /** 启停录屏中（防止连点） */
  const [recBusy, setRecBusy] = useState(false);
  /** 最近一次录屏结果 */
  const [recResult, setRecResult] = useState<RecordingResult | null>(null);
  /** 可选显示器列表 */
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  /** 选中的屏幕；null 表示录全部屏幕 */
  const [recDisplay, setRecDisplay] = useState<number | null>(null);

  /** 全局截图检测设置 */
  const [shotSettings, setShotSettings] = useState<ScreenshotSettings>({
    enabled: false,
    auto_save: false,
  });
  const [shotSaving, setShotSaving] = useState(false);
  /** 当前正在复制到剪贴板的图片 id */
  const [copyingId, setCopyingId] = useState<number | null>(null);

  const selectedHost = useMemo(
    () => hosts.find((h) => h.id === hostId) ?? null,
    [hosts, hostId],
  );

  /* ---------- 数据加载 ---------- */

  const refresh = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([
        invoke<StagedImage[]>('list_images'),
        invoke<ImageStats>('image_stats'),
      ]);
      setImages(list);
      setStats(st);
      setError(null);
      // 选中的项若已被删除，同步剔除
      setSelected((prev) => {
        const alive = new Set(list.map((i) => i.id));
        const next = new Set([...prev].filter((id) => alive.has(id)));
        return next.size === prev.size ? prev : next;
      });
    } catch (err) {
      setError(String(err));
      console.error('加载图库失败:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHosts = useCallback(async () => {
    try {
      const list = await invoke<SshHost[]>('list_ssh_hosts');
      setHosts(list);
      setHostId((prev) => {
        if (prev && list.some((h) => h.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      console.error('加载主机失败:', err);
    }
  }, []);

  /** 加载显示器列表；失败时静默降级为「只录全部屏幕」 */
  const loadDisplays = useCallback(async () => {
    try {
      const list = await invoke<DisplayInfo[]>('list_displays');
      setDisplays(list);
      setRecDisplay((prev) => {
        // 之前选的屏若已断开，回退到全部屏幕
        if (prev !== null && !list.some((d) => d.index === prev)) return null;
        return prev;
      });
    } catch (err) {
      console.error('加载显示器失败:', err);
      setDisplays([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    void loadHosts();
    void loadDisplays();
  }, [refresh, loadHosts, loadDisplays]);

  // 全局截图保存 / 自动保存后刷新图库
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let alive = true;
    void listen('images://changed', () => {
      if (alive) void refresh();
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [refresh]);

  const loadShotSettings = useCallback(async () => {
    try {
      setShotSettings(
        await invoke<ScreenshotSettings>('get_screenshot_settings'),
      );
    } catch (err) {
      console.error('加载截图设置失败:', err);
    }
  }, []);

  useEffect(() => {
    void loadShotSettings();
  }, [loadShotSettings]);

  const updateShotSettings = async (enabled: boolean, autoSave: boolean) => {
    const previous = shotSettings;
    setShotSettings({ enabled, auto_save: autoSave });
    setShotSaving(true);
    try {
      const saved = await invoke<ScreenshotSettings>(
        'set_screenshot_settings',
        { enabled, autoSave },
      );
      setShotSettings(saved);
      showMsg('截图检测设置已保存', 'success', 2000);
    } catch (err) {
      setShotSettings(previous);
      showMsg(`保存截图设置失败：${String(err)}`, 'error', 4000);
    } finally {
      setShotSaving(false);
    }
  };

  /* ---------- 一键暂存剪贴板 ---------- */

  const capture = useCallback(async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      // 剪贴板可能同时含多张图（多选图片文件复制），后端返回数组
      const imgs = await invoke<StagedImage[]>('capture_clipboard_image');
      if (imgs.length === 1) {
        const img = imgs[0];
        showMsg(`已暂存 ${img.width}×${img.height} 图片`, 'success', 2000);
      } else {
        showMsg(`已暂存 ${imgs.length} 张图片`, 'success', 2500);
      }
      await refresh();
    } catch (err) {
      showMsg(String(err), 'error', 3000);
    } finally {
      setCapturing(false);
    }
  }, [capturing, refresh, showMsg]);

  const copyImage = async (img: StagedImage) => {
    if (copyingId !== null) return;
    setCopyingId(img.id);
    try {
      await invoke('copy_image_to_clipboard', { path: img.path });
      showMsg('已复制到剪贴板', 'success', 2000);
    } catch (err) {
      showMsg(`复制失败：${String(err)}`, 'error', 3000);
    } finally {
      setCopyingId(null);
    }
  };

  // 全局快捷键 Ctrl+Shift+V：截图后不用切回本页也能直接存
  const captureRef = useRef(capture);
  captureRef.current = capture;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'V' || e.key === 'v')) {
        e.preventDefault();
        void captureRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---------- 选择 ---------- */

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = images.length > 0 && selected.size === images.length;

  const toggleSelectAll = () => {
    setSelected(allSelected ? new Set() : new Set(images.map((i) => i.id)));
  };

  /* ---------- 删除 ---------- */

  const removeOne = async (img: StagedImage) => {
    if (!window.confirm(`确定删除「${img.title || img.file_name}」？`)) return;
    try {
      await invoke('delete_image', { id: img.id });
      showMsg('已删除', 'success', 1500);
      await refresh();
    } catch (err) {
      showMsg(`删除失败：${String(err)}`, 'error');
    }
  };

  const removeSelected = async () => {
    if (selected.size === 0) return;
    if (!window.confirm(`确定删除选中的 ${selected.size} 张图片？`)) return;
    try {
      const n = await invoke<number>('delete_images', { ids: [...selected] });
      showMsg(`已删除 ${n} 张`, 'success', 1500);
      setSelected(new Set());
      await refresh();
    } catch (err) {
      showMsg(`删除失败：${String(err)}`, 'error');
    }
  };

  const clearAll = async () => {
    if (images.length === 0) return;
    if (
      !window.confirm(
        `确定清空图库中的全部 ${images.length} 张图片？此操作不可恢复。`,
      )
    )
      return;
    try {
      const n = await invoke<number>('clear_images');
      showMsg(`已清空 ${n} 张`, 'success', 1500);
      setSelected(new Set());
      await refresh();
    } catch (err) {
      showMsg(`清空失败：${String(err)}`, 'error');
    }
  };

  const openImageDir = async () => {
    try {
      const dir = await invoke<string>('images_directory');
      await invoke('open_path', { path: dir });
    } catch (err) {
      showMsg(`打开目录失败：${String(err)}`, 'error');
    }
  };

  /* ---------- 录屏 ---------- */

  const startRecording = async () => {
    if (recBusy || recording) return;
    setRecBusy(true);
    try {
      // null = 整块桌面；否则只录选中的那块屏
      await invoke<string>('start_screen_recording', {
        displayIndex: recDisplay,
      });
      setRecording(true);
      setRecSecs(0);
      setRecResult(null);
      showMsg(
        recDisplay === null
          ? '已开始录屏（全部屏幕）'
          : `已开始录屏（${displays.find((d) => d.index === recDisplay)?.name ?? '所选屏幕'}）`,
        'success',
        2000,
      );
    } catch (err) {
      showMsg(String(err), 'error', 4000);
    } finally {
      setRecBusy(false);
    }
  };

  const stopRecording = async () => {
    if (recBusy || !recording) return;
    setRecBusy(true);
    try {
      // 后端会等 ffmpeg 收尾封装，可能耗时一两秒
      const res = await invoke<RecordingResult>('stop_screen_recording');
      setRecResult(res);
      setRecording(false);
      if (res.ok) {
        showMsg(`录屏已保存：${res.file_name}`, 'success', 3000);
      } else {
        showMsg(res.error || '录屏失败', 'error', 4000);
      }
    } catch (err) {
      showMsg(`结束录屏失败：${String(err)}`, 'error', 4000);
      setRecording(false);
    } finally {
      setRecBusy(false);
    }
  };

  /** 录制计时；同时兜住「后端已在录、前端刚打开页面」的情况 */
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      invoke<[boolean, number]>('recording_status')
        .then(([active, secs]) => {
          setRecSecs(secs);
          // 后端已不在录制（例如被外部结束），同步前端状态
          if (!active) setRecording(false);
        })
        .catch(() => {
          /* 状态查询失败时保持原样，下一轮再试 */
        });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  /** 打开录屏文件所在目录 */
  const openRecordingDir = async () => {
    try {
      const dir =
        recResult?.dir || (await invoke<string>('recording_directory'));
      await invoke('open_path', { path: dir });
    } catch (err) {
      showMsg(`打开目录失败：${String(err)}`, 'error');
    }
  };

  /** 秒数格式化为 HH:MM:SS */
  const formatDuration = (secs: number) => {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(Math.floor(secs / 3600))}:${p(Math.floor((secs % 3600) / 60))}:${p(
      secs % 60,
    )}`;
  };

  /* ---------- 传输 ---------- */

  const testHost = async () => {
    if (!selectedHost) {
      showMsg('请先添加并选择目标主机', 'error');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await invoke<TestResult>('test_ssh_host', {
        hostId: selectedHost.id,
      });
      setTestResult(res);
      if (res.ok) {
        showMsg(
          res.dirExists
            ? '连接成功，目标目录存在'
            : '连接成功，但目标目录不存在',
          res.dirExists ? 'success' : 'info',
          3000,
        );
      } else {
        showMsg('连接失败', 'error', 3000);
      }
    } catch (err) {
      showMsg(`测试失败：${String(err)}`, 'error');
    } finally {
      setTesting(false);
    }
  };

  const doTransfer = async () => {
    if (!selectedHost) {
      showMsg('请先添加并选择目标主机', 'error');
      return;
    }
    if (selected.size === 0) {
      showMsg('请先选择要传输的图片', 'error');
      return;
    }

    setTransferring(true);
    try {
      const res = await invoke<TransferResult>('transfer_images', {
        hostId: selectedHost.id,
        ids: [...selected],
      });

      if (res.sent > 0) {
        showMsg(`成功传输 ${res.sent} 张到 ${res.target}`, 'success', 3500);
      }
      if (res.failed > 0) {
        showMsg(`${res.failed} 张传输失败：${res.errors[0]}`, 'error', 5000);
      }

      await refresh();

      // 全部成功才询问是否清理，部分失败时保留以便重传
      if (res.sent > 0 && res.failed === 0) {
        setAskDelete({ ids: [...selected], target: res.target });
      }
    } catch (err) {
      showMsg(`传输失败：${String(err)}`, 'error', 4000);
    } finally {
      setTransferring(false);
    }
  };

  /** 传输成功后的清理询问：确认删除已传走的图片 */
  const confirmCleanup = async () => {
    if (!askDelete) return;
    try {
      const n = await invoke<number>('delete_images', { ids: askDelete.ids });
      showMsg(`已从图库删除 ${n} 张`, 'success', 2000);
      setSelected(new Set());
      await refresh();
    } catch (err) {
      showMsg(`删除失败：${String(err)}`, 'error');
    } finally {
      setAskDelete(null);
    }
  };

  /* ---------- 主机表单 ---------- */

  const openHostForm = (h?: SshHost) => {
    if (h) {
      setEditingHostId(h.id);
      setHostForm({
        name: h.name,
        host: h.host,
        port: h.port,
        user: h.user,
        remote_dir: h.remote_dir,
        key_path: h.key_path,
      });
    } else {
      setEditingHostId(null);
      setHostForm({ ...EMPTY_HOST });
    }
    setHostError('');
    setHostFormOpen(true);
  };

  const saveHost = async () => {
    setSavingHost(true);
    setHostError('');
    try {
      await invoke('save_ssh_host', {
        id: editingHostId,
        hostInput: hostForm,
      });
      showMsg(editingHostId ? '主机已更新' : '主机已添加', 'success', 2000);
      setHostFormOpen(false);
      await loadHosts();
    } catch (err) {
      setHostError(String(err));
    } finally {
      setSavingHost(false);
    }
  };

  const removeHost = async () => {
    if (!selectedHost) return;
    if (!window.confirm(`确定删除主机「${selectedHost.name}」？`)) return;
    try {
      await invoke('delete_ssh_host', { id: selectedHost.id });
      showMsg('主机已删除', 'success', 1500);
      setTestResult(null);
      await loadHosts();
    } catch (err) {
      showMsg(`删除失败：${String(err)}`, 'error');
    }
  };

  /* ---------- 渲染 ---------- */

  return (
    <PageBox>
      <div className="p-6 max-w-[1400px] mx-auto">
        {/* 顶部操作条 */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => void capture()}
              disabled={capturing}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium cursor-pointer
                  bg-red-500 hover:bg-red-600 text-white rounded-lg transition-colors
                  disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {capturing ? (
                <RefreshCw size={16} className="animate-spin" />
              ) : (
                <Clipboard size={16} />
              )}
              {capturing ? '读取中…' : '暂存剪贴板图片'}
            </button>
            <span className="text-[0.688rem] text-gray-500">
              或按 Ctrl+Shift+V
            </span>
          </div>

          <div className="flex items-center gap-2">
            {stats && (
              <span className="text-xs text-gray-400 mr-1">
                {stats.count} 张 · {humanSize(stats.bytes)}
              </span>
            )}
            <button
              onClick={() => void openImageDir()}
              title="打开图库文件夹"
              className="p-2 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                  border-none hover:bg-red-500 hover:text-white transition-colors"
            >
              <FolderOpen size={15} />
            </button>
            <button
              onClick={() => void refresh()}
              title="刷新"
              className="p-2 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                  border-none hover:bg-red-500 hover:text-white transition-colors"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 mb-4 text-xs text-red-500">
            ⚠️ {error}
          </div>
        )}

        <div className="flex gap-5 items-start flex-col lg:flex-row">
          {/* 左：图库 */}
          <section className="flex-1 min-w-0 w-full">
            {/* 批量操作条 */}
            {images.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-3 mb-3 px-3 py-2
                  bg-neutral-900/80 rounded-xl border border-red-500/15"
              >
                <button
                  onClick={toggleSelectAll}
                  className="flex items-center gap-1.5 text-xs text-gray-300 cursor-pointer
                      bg-transparent border-none hover:text-white transition-colors"
                >
                  {allSelected ? (
                    <CheckSquare size={14} />
                  ) : (
                    <Square size={14} />
                  )}
                  {allSelected ? '取消全选' : '全选'}
                </button>
                <span className="text-xs text-gray-500">
                  已选 {selected.size} 张
                </span>
                {selected.size > 0 && (
                  <button
                    onClick={() => void removeSelected()}
                    className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-md
                        bg-red-500/20 text-red-400 cursor-pointer border-none
                        hover:bg-red-500 hover:text-white transition-colors"
                  >
                    <Trash2 size={12} />
                    删除选中
                  </button>
                )}
                <button
                  onClick={() => void clearAll()}
                  className="ml-auto text-xs px-2.5 py-1 rounded-md bg-gray-700/60 text-gray-300
                      cursor-pointer border-none hover:bg-red-500 hover:text-white transition-colors"
                >
                  清空图库
                </button>
              </div>
            )}

            {loading ? (
              <div className="text-center py-16 text-sm text-gray-500">
                加载中…
              </div>
            ) : images.length === 0 ? (
              <div className="text-center py-16 px-5 bg-neutral-900/80 rounded-xl border border-red-500/15">
                <Clipboard size={36} className="mx-auto mb-3 text-gray-600" />
                <p className="text-sm text-gray-400">图库还是空的</p>
                <p className="text-xs text-gray-500 mt-1">
                  复制一张图片（截图后 Ctrl+C），再点上方「暂存剪贴板图片」
                </p>
              </div>
            ) : (
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
                {images.map((img) => {
                  const isSel = selected.has(img.id);
                  return (
                    <div
                      key={img.id}
                      className={`group relative rounded-xl overflow-hidden border transition-colors
                          bg-neutral-900/80 ${
                            isSel
                              ? 'border-red-500'
                              : 'border-red-500/15 hover:border-red-500/40'
                          }`}
                    >
                      {/* 缩略图 */}
                      <button
                        onClick={() => setPreview(img)}
                        title="点击预览"
                        className="block w-full aspect-video bg-neutral-950 cursor-pointer border-none p-0"
                      >
                        <img
                          src={convertFileSrc(img.path)}
                          alt={img.title || img.file_name}
                          loading="lazy"
                          className="w-full h-full object-contain"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display =
                              'none';
                          }}
                        />
                      </button>

                      {/* 选中框 */}
                      <button
                        onClick={() => toggleSelect(img.id)}
                        title={isSel ? '取消选择' : '选择'}
                        className={`absolute top-2 left-2 w-6 h-6 rounded-md flex items-center
                            justify-center cursor-pointer border transition-all ${
                              isSel
                                ? 'bg-red-500 border-red-500 text-white'
                                : 'bg-black/50 border-white/30 text-transparent opacity-0 group-hover:opacity-100'
                            }`}
                      >
                        <Check size={14} />
                      </button>

                      {/* 已上传标记 */}
                      {img.uploaded && (
                        <span
                          title={`已传输到 ${img.uploaded_to}`}
                          className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[0.625rem]
                              bg-emerald-500/90 text-white"
                        >
                          已传
                        </span>
                      )}

                      {/* 信息 + 操作 */}
                      <div className="p-2.5">
                        <div
                          className="text-[0.75rem] text-white truncate"
                          title={img.title || img.file_name}
                        >
                          {img.title || img.file_name}
                        </div>
                        <div className="text-[0.625rem] text-gray-500 mt-0.5 truncate">
                          {img.width}×{img.height} · {humanSize(img.bytes)}
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-[0.625rem] text-gray-600">
                            {formatTime(img.created_at)}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => void copyImage(img)}
                              disabled={copyingId !== null}
                              title="复制到剪贴板"
                              className="p-1 rounded bg-gray-700/60 text-gray-300 cursor-pointer
                                  border-none hover:bg-red-500 hover:text-white transition-colors
                                  disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {copyingId === img.id ? (
                                <RefreshCw size={12} className="animate-spin" />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                            <button
                              onClick={() => void removeOne(img)}
                              title="删除"
                              className="p-1 rounded bg-gray-700/60 text-gray-300 cursor-pointer
                                  border-none hover:bg-red-500 hover:text-white transition-colors"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 右侧：文件传输（可折叠）+ 屏幕录制 */}
          <aside className="w-full lg:w-80 shrink-0 flex flex-col gap-4 lg:sticky lg:top-6">
            {/* 截图检测设置 */}
            <div className="bg-neutral-900/80 rounded-xl border border-red-500/15 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Camera size={15} className="text-red-400" />
                <h2 className="text-[0.813rem] font-semibold text-white">
                  截图检测
                </h2>
              </div>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <span>
                  <span className="block text-xs text-gray-200">
                    检测 PrintScreen
                  </span>
                  <span className="block text-[0.688rem] text-gray-500 mt-0.5">
                    全局监听，Redwind 在后台也能响应
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={shotSettings.enabled}
                  disabled={shotSaving}
                  onChange={(e) =>
                    void updateShotSettings(
                      e.target.checked,
                      e.target.checked ? shotSettings.auto_save : false,
                    )
                  }
                  className="mt-0.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                />
              </label>

              <label
                className={`mt-3 flex items-start justify-between gap-3 ${
                  shotSettings.enabled
                    ? 'cursor-pointer'
                    : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <span>
                  <span className="block text-xs text-gray-200">自动保存</span>
                  <span className="block text-[0.688rem] text-gray-500 mt-0.5">
                    开启后不弹窗，直接存入图库
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={shotSettings.auto_save}
                  disabled={!shotSettings.enabled || shotSaving}
                  onChange={(e) =>
                    void updateShotSettings(
                      shotSettings.enabled,
                      e.target.checked,
                    )
                  }
                  className="mt-0.5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                />
              </label>

              <p className="mt-3 text-[0.625rem] leading-4 text-gray-500">
                {shotSettings.enabled
                  ? shotSettings.auto_save
                    ? '检测到截图后直接保存，不弹窗询问。'
                    : '检测到截图后弹窗询问是否保存。'
                  : '开启后才会响应 PrintScreen。'}
              </p>
            </div>

            {/* ---------------- 文件传输（手风琴） ---------------- */}
            <div className="bg-neutral-900/80 rounded-xl border border-red-500/15 overflow-hidden">
              {/* 标题栏：点击整行切换展开/收起 */}
              <div
                role="button"
                tabIndex={0}
                aria-expanded={transferOpen}
                onClick={() => setTransferOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setTransferOpen((v) => !v);
                  }
                }}
                className="w-full px-4 pt-3.5 pb-3 flex items-center justify-between gap-2
                    cursor-pointer select-none hover:bg-neutral-800/40 transition-colors
                    outline-none focus-visible:ring-1 focus-visible:ring-red-500/50"
              >
                <div className="flex items-center gap-2">
                  <Server size={15} className="text-red-400" />
                  <h2 className="text-[0.813rem] font-semibold text-white">
                    文件传输
                  </h2>
                  <span className="text-[0.625rem] text-gray-500">
                    {hosts.length > 0 ? `${hosts.length} 台主机` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      // 阻止冒泡，避免点「添加」时把面板收起
                      e.stopPropagation();
                      // 新主机表单放在收起状态下也需要可见，所以先展开
                      setTransferOpen(true);
                      openHostForm();
                    }}
                    title="添加主机"
                    className="p-1.5 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                        border-none hover:bg-red-500 hover:text-white transition-colors"
                  >
                    <Plus size={14} />
                  </button>
                  <ChevronDown
                    size={15}
                    className={`text-gray-400 transition-transform duration-200 ${
                      transferOpen ? '' : '-rotate-90'
                    }`}
                  />
                </div>
              </div>

              {/* 内容区：展开时渲染，收起时整体移除 */}
              {transferOpen && (
                <div className="px-4 pt-1 pb-4 flex flex-col gap-4 border-t border-red-500/15">
                  {hosts.length === 0 ? (
                    <div className="text-center py-6">
                      <p className="text-xs text-gray-400">
                        还没有可传输的主机
                      </p>
                      <button
                        onClick={() => openHostForm()}
                        className="mt-3 px-3 py-1.5 text-xs rounded-md bg-red-500 text-white
                            cursor-pointer border-none hover:bg-red-600 transition-colors"
                      >
                        添加主机
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* 主机选择 */}
                      <div>
                        <label className="block text-[0.688rem] text-gray-400 mb-1.5">
                          目标主机
                        </label>
                        <select
                          value={hostId ?? ''}
                          onChange={(e) => {
                            setHostId(
                              e.target.value ? Number(e.target.value) : null,
                            );
                            setTestResult(null);
                          }}
                          className="w-full px-3 py-2 text-sm bg-neutral-800 border border-red-500/20
                            rounded-lg text-white outline-none focus:border-red-500/60 transition-colors"
                        >
                          {hosts.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedHost && (
                        <>
                          <div
                            className="text-[0.688rem] text-gray-500 leading-relaxed
                            bg-neutral-800/50 rounded-lg p-2.5 border border-red-500/10"
                          >
                            <div className="text-gray-300">
                              {selectedHost.user}@{selectedHost.host}:
                              {selectedHost.port}
                            </div>
                            <div className="mt-1 break-all">
                              目标：{selectedHost.remote_dir}
                            </div>
                            {selectedHost.key_path && (
                              <div className="mt-1 break-all">
                                密钥：{selectedHost.key_path}
                              </div>
                            )}
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() => void testHost()}
                              disabled={testing}
                              className="flex-1 px-3 py-1.5 text-xs rounded-md bg-gray-700/60 text-gray-200
                                cursor-pointer border-none hover:bg-gray-600 transition-colors
                                disabled:opacity-50"
                            >
                              {testing ? '测试中…' : '测试连接'}
                            </button>
                            <button
                              onClick={() => openHostForm(selectedHost)}
                              title="编辑主机"
                              className="p-1.5 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                                border-none hover:bg-red-500 hover:text-white transition-colors"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              onClick={() => void removeHost()}
                              title="删除主机"
                              className="p-1.5 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                                border-none hover:bg-red-500 hover:text-white transition-colors"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>

                          {/* 测试结果 */}
                          {testResult && (
                            <div
                              className={`text-[0.688rem] rounded-lg p-2.5 border leading-relaxed ${
                                testResult.ok
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                  : 'bg-red-500/10 border-red-500/30 text-red-400'
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                {testResult.ok ? (
                                  <Check size={12} />
                                ) : (
                                  <AlertCircle size={12} />
                                )}
                                {testResult.ok ? '连接成功' : '连接失败'}
                              </div>
                              {testResult.ok && !testResult.dirExists && (
                                <div className="mt-1 text-amber-400">
                                  目标目录不存在，传输将失败
                                </div>
                              )}
                              {!testResult.ok && (
                                <div className="mt-1 leading-relaxed">
                                  {/* 后端已把 SSH 英文报错翻译成可操作提示，优先展示 */}
                                  {testResult.hint || testResult.stderr}
                                </div>
                              )}
                              {!testResult.ok && testResult.keyUsed && (
                                <div className="mt-1 break-all opacity-70">
                                  使用的私钥：{testResult.keyUsed}
                                </div>
                              )}
                              {testResult.ok && testResult.keyUsed && (
                                <div className="mt-1 break-all opacity-70">
                                  私钥：{testResult.keyUsed}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 传输 */}
                          <button
                            onClick={() => void doTransfer()}
                            disabled={transferring || selected.size === 0}
                            className="flex items-center justify-center gap-2 w-full px-4 py-2 text-sm
                              font-medium rounded-lg cursor-pointer border-none transition-colors
                              bg-red-500 hover:bg-red-600 text-white
                              disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {transferring ? (
                              <RefreshCw size={15} className="animate-spin" />
                            ) : (
                              <Upload size={15} />
                            )}
                            {transferring
                              ? '传输中…'
                              : `传输 ${selected.size > 0 ? `${selected.size} 张` : '选中图片'}`}
                          </button>

                          {selected.size === 0 && (
                            <p className="text-[0.688rem] text-gray-500 text-center -mt-2">
                              在上方图库中勾选要传输的图片
                            </p>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* ---------------- 屏幕录制 ---------------- */}
            <div className="bg-neutral-900/80 rounded-xl border border-red-500/15 overflow-hidden">
              <div className="px-4 pt-3.5 pb-3 border-b border-red-500/15 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video
                    size={15}
                    className={recording ? 'text-red-500' : 'text-red-400'}
                  />
                  <h2 className="text-[0.813rem] font-semibold text-white">
                    屏幕录制
                  </h2>
                  {/* 录制中的红点 + 计时 */}
                  {recording && (
                    <span className="flex items-center gap-1.5 text-[0.688rem] text-red-400 tabular-nums">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      {formatDuration(recSecs)}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-4 flex flex-col gap-3">
                {/* 选择屏幕：多显示器时可指定只录其中一块 */}
                {displays.length > 1 && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[0.688rem] text-gray-400">
                        录制屏幕
                      </label>
                      <button
                        onClick={() => void loadDisplays()}
                        disabled={recording}
                        title="重新检测显示器"
                        className="text-[0.625rem] text-gray-500 cursor-pointer bg-transparent
                            border-none hover:text-red-400 transition-colors
                            disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        刷新
                      </button>
                    </div>
                    <select
                      value={recDisplay ?? ''}
                      onChange={(e) =>
                        setRecDisplay(
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                      disabled={recording}
                      className="w-full px-3 py-2 text-sm bg-neutral-800 border border-red-500/20
                          rounded-lg text-white outline-none focus:border-red-500/60 transition-colors
                          disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="">全部屏幕（合并为一张）</option>
                      {displays.map((d) => (
                        <option key={d.index} value={d.index}>
                          {d.name} · {d.width}×{d.height}
                        </option>
                      ))}
                    </select>
                    {/* 录制中锁定选择，避免中途换屏导致前后画面尺寸不一致 */}
                    {recording && (
                      <p className="text-[0.625rem] text-gray-500 mt-1">
                        录制中无法切换屏幕
                      </p>
                    )}
                  </div>
                )}

                <button
                  onClick={() =>
                    void (recording ? stopRecording() : startRecording())
                  }
                  disabled={recBusy}
                  className={`flex items-center justify-center gap-2 w-full px-4 py-2 text-sm
                      font-medium rounded-lg cursor-pointer border-none transition-colors
                      disabled:opacity-50 disabled:cursor-not-allowed ${
                        recording
                          ? 'bg-red-500 hover:bg-red-600 text-white'
                          : 'bg-gray-700/60 text-gray-200 hover:bg-gray-600'
                      }`}
                >
                  {recBusy ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : recording ? (
                    <Square size={15} />
                  ) : (
                    <Video size={15} />
                  )}
                  {recBusy
                    ? recording
                      ? '正在保存…'
                      : '正在启动…'
                    : recording
                      ? '结束录屏'
                      : '开始录屏'}
                </button>

                {!recording && !recResult && (
                  <p className="text-[0.688rem] text-gray-500 leading-relaxed">
                    仅录制画面，不含系统声。
                    {displays.length > 1
                      ? '选某块屏幕只录该屏；选「全部屏幕」会把多屏拼成一张宽画面。'
                      : ''}
                  </p>
                )}

                {/* 录制结果：保存位置 + 一键打开 */}
                {recResult && !recording && (
                  <div
                    className={`text-[0.688rem] rounded-lg p-2.5 border leading-relaxed ${
                      recResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : 'bg-red-500/10 border-red-500/30'
                    }`}
                  >
                    {recResult.ok ? (
                      <>
                        <div className="flex items-center gap-1.5 text-emerald-400">
                          <Check size={12} />
                          已保存 · {formatDuration(
                            recResult.duration_secs,
                          )} · {humanSize(recResult.bytes)}
                        </div>
                        <div
                          className="mt-1.5 text-gray-300 truncate"
                          title={recResult.file_name}
                        >
                          {recResult.file_name}
                        </div>
                        <div
                          className="mt-1 text-gray-500 break-all"
                          title={recResult.dir}
                        >
                          {recResult.dir}
                        </div>
                      </>
                    ) : (
                      <div className="flex items-start gap-1.5 text-red-400">
                        <AlertCircle size={12} className="mt-0.5 shrink-0" />
                        {recResult.error || '录制失败'}
                      </div>
                    )}

                    <div className="flex gap-2 mt-2.5">
                      <button
                        onClick={() => void openRecordingDir()}
                        className="flex items-center justify-center gap-1.5 flex-1 px-3 py-1.5
                            text-xs rounded-md bg-gray-700/60 text-gray-200 cursor-pointer
                            border-none hover:bg-red-500 hover:text-white transition-colors"
                      >
                        <FolderOpen size={12} />
                        打开存储路径
                      </button>
                      {recResult.ok && (
                        <button
                          onClick={() => {
                            void invoke('open_path', {
                              path: recResult.path,
                            }).catch((err) =>
                              showMsg(`打开视频失败：${String(err)}`, 'error'),
                            );
                          }}
                          title="用系统默认播放器打开视频"
                          className="px-3 py-1.5 text-xs rounded-md bg-gray-700/60 text-gray-200
                              cursor-pointer border-none hover:bg-gray-600 transition-colors"
                        >
                          播放
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* 主机编辑弹窗 */}
      <Modal
        isOpen={hostFormOpen}
        onClose={() => setHostFormOpen(false)}
        title={editingHostId ? '编辑主机' : '添加主机'}
        size="lg"
      >
        <div className="flex flex-col gap-4">
          {[
            {
              key: 'name',
              label: '名称',
              ph: '便于识别的名字，如 服务器A（可留空）',
            },
            { key: 'host', label: '主机地址', ph: '如 192.168.101.6' },
            { key: 'user', label: '用户名', ph: '如 teabos' },
            {
              key: 'remote_dir',
              label: '目标路径',
              ph: '如 /home/teabos/pics',
            },
            {
              key: 'key_path',
              label: '私钥路径（选填）',
              ph: '留空则用默认密钥或 ssh-agent',
            },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-xs text-gray-400 mb-1.5">
                {f.label}
              </label>
              <input
                className="w-full px-3 py-2 text-sm bg-neutral-800 border border-red-500/20 rounded-lg
                    text-white placeholder-gray-600 outline-none focus:border-red-500/60 transition-colors"
                placeholder={f.ph}
                value={String(hostForm[f.key as keyof typeof hostForm] ?? '')}
                onChange={(e) =>
                  setHostForm({ ...hostForm, [f.key]: e.target.value })
                }
              />
            </div>
          ))}

          <div>
            <label className="block text-xs text-gray-400 mb-1.5">端口</label>
            <input
              type="number"
              className="w-full px-3 py-2 text-sm bg-neutral-800 border border-red-500/20 rounded-lg
                  text-white outline-none focus:border-red-500/60 transition-colors"
              value={hostForm.port}
              onChange={(e) =>
                setHostForm({ ...hostForm, port: Number(e.target.value) || 22 })
              }
            />
          </div>

          <p className="text-[0.688rem] text-gray-500 leading-relaxed">
            传输使用系统自带的 OpenSSH（scp）。请确保已配置免密登录：
            把公钥加入目标主机的
            ~/.ssh/authorized_keys，否则传输会因需要密码而失败。
          </p>

          {hostError && <p className="text-xs text-red-500">{hostError}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <button
              onClick={() => setHostFormOpen(false)}
              className="px-4 py-2 text-sm rounded-lg bg-gray-700/70 text-gray-300
                  cursor-pointer border-none hover:bg-gray-600 transition-colors"
            >
              取消
            </button>
            <button
              onClick={() => void saveHost()}
              disabled={savingHost}
              className="px-4 py-2 text-sm rounded-lg bg-red-500 text-white cursor-pointer
                  border-none hover:bg-red-600 transition-colors disabled:opacity-50"
            >
              {savingHost ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      </Modal>

      {/* 大图预览 */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/80 backdrop-blur-sm"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative max-w-[90vw] max-h-[90vh] bg-neutral-900 rounded-xl
                border border-red-500/30 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={convertFileSrc(preview.path)}
              alt={preview.title || preview.file_name}
              className="max-w-[90vw] max-h-[80vh] object-contain"
            />
            <div
              className="flex items-center justify-between gap-4 px-4 py-2.5
                border-t border-red-500/20 bg-neutral-900"
            >
              <div className="min-w-0">
                <div className="text-xs text-white truncate">
                  {preview.title || preview.file_name}
                </div>
                <div className="text-[0.625rem] text-gray-500">
                  {preview.width}×{preview.height} · {humanSize(preview.bytes)}{' '}
                  · {formatTime(preview.created_at)}
                </div>
              </div>
              <button
                onClick={() => setPreview(null)}
                className="p-1.5 rounded-md bg-gray-700/60 text-gray-300 cursor-pointer
                    border-none hover:bg-red-500 hover:text-white transition-colors shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 传输成功后的清理询问 */}
      {askDelete && (
        <Modal
          isOpen
          onClose={() => setAskDelete(null)}
          title="传输完成"
          size="md"
        >
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/15 shrink-0">
                <Check size={18} className="text-emerald-400" />
              </div>
              <div>
                <p className="text-sm text-white">
                  已成功传输 {askDelete.ids.length} 张图片
                </p>
                <p className="text-xs text-gray-400 mt-1 break-all">
                  目标：{askDelete.target}
                </p>
              </div>
            </div>

            <p className="text-sm text-gray-300">
              是否从图库中删除这些已传输的图片？
            </p>
            <p className="text-[0.688rem] text-gray-500 -mt-2">
              选择「保留」可继续在图库中查看，之后也能手动删除。
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => {
                  setAskDelete(null);
                  setSelected(new Set());
                }}
                className="px-4 py-2 text-sm rounded-lg bg-gray-700/70 text-gray-300
                    cursor-pointer border-none hover:bg-gray-600 transition-colors"
              >
                保留
              </button>
              <button
                onClick={() => void confirmCleanup()}
                className="px-4 py-2 text-sm rounded-lg bg-red-500 text-white cursor-pointer
                    border-none hover:bg-red-600 transition-colors"
              >
                删除图库内容
              </button>
            </div>
          </div>
        </Modal>
      )}
    </PageBox>
  );
};

export default ImageStage;
