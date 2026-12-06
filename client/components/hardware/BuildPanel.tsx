// client/components/hardware/BuildPanel.tsx
// 硬件实验室：装机单列表与详情
//
// 交互主线：
//   先选主板 → 主板插槽推导出各槽位上限 → 往槽位里放部件（同类可多个）
//   → 每次增删后重新校验，把「不兼容 / 提示」直接列出来。
//
// 槽位上限由后端算好（detail.slots），这里只负责展示与拦截：
// limit 为 null 表示主板/机箱没有声明，允许继续添加，校验时给提示。

import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import Modal from '../Modal';
import { useMsg } from '../Msg';
import {
  describeSpecs,
  formatPrice,
  TYPE_META,
} from '../../config/hardware.config';
import type {
  BuildDetail,
  BuildInput,
  BuildItem,
  BuildSummary,
  ComponentType,
  HardwareComponent,
  SlotInfo,
} from '../../interface/hardware';

interface BuildPanelProps {
  components: HardwareComponent[];
  builds: BuildSummary[];
  loading: boolean;
  /** 部件库变化时递增，用来刷新已打开的装机单详情 */
  componentsVersion: number;
  onRefreshBuilds: () => Promise<void>;
  onCreateComponent: (type: ComponentType) => void;
}

/** 部件的一行摘要（最多取前三条条件） */
function specLine(component: HardwareComponent): string {
  return describeSpecs(component)
    .slice(0, 3)
    .map((item) => `${item.label} ${item.text}`)
    .join(' · ');
}

const levelStyle: Record<
  string,
  { badge: string; text: string; label: string }
> = {
  incompatible: {
    badge: 'bg-red-500/15 text-red-300 border-red-500/40',
    text: '不兼容',
    label: '不兼容',
  },
  notice: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    text: '提示',
    label: '提示',
  },
};

const BuildPanel: React.FC<BuildPanelProps> = ({
  components,
  builds,
  loading,
  componentsVersion,
  onRefreshBuilds,
  onCreateComponent,
}) => {
  const { showMsg } = useMsg();

  const [detail, setDetail] = useState<BuildDetail | null>(null);

  // 新建 / 编辑装机单
  const [buildFormOpen, setBuildFormOpen] = useState(false);
  const [editingBuild, setEditingBuild] = useState<{
    id: number;
    name: string;
    note: string;
    motherboard_id: number;
  } | null>(null);
  const [formName, setFormName] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formBoard, setFormBoard] = useState<number | ''>('');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // 添加部件
  const [addSlot, setAddSlot] = useState<SlotInfo | null>(null);
  const [addQuery, setAddQuery] = useState('');
  // 配置预览
  const [previewOpen, setPreviewOpen] = useState(false);

  const motherboards = useMemo(
    () => components.filter((c) => c.type === 'motherboard'),
    [components],
  );

  const openBuild = async (id: number) => {
    try {
      const data = await invoke<BuildDetail>('get_hardware_build', { id });
      setPreviewOpen(false);
      setDetail(data);
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  /** 从列表直接打开配置预览 */
  const previewBuild = async (id: number) => {
    try {
      const data = await invoke<BuildDetail>('get_hardware_build', { id });
      setDetail(data);
      setPreviewOpen(true);
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  // 部件库保存后，若正看着某张装机单，刷新它的校验结果
  const detailId = detail?.build.id ?? null;
  useEffect(() => {
    if (detailId === null) return;
    void openBuild(detailId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [componentsVersion]);

  /* ---------- 装机单表单 ---------- */

  const openCreateForm = () => {
    setEditingBuild(null);
    setFormName('');
    setFormNote('');
    setFormBoard(motherboards[0]?.id ?? '');
    setFormError('');
    setBuildFormOpen(true);
  };

  const openEditForm = () => {
    if (!detail) return;
    setEditingBuild({
      id: detail.build.id,
      name: detail.build.name,
      note: detail.build.note,
      motherboard_id: detail.build.motherboard_id,
    });
    setFormName(detail.build.name);
    setFormNote(detail.build.note);
    setFormBoard(detail.build.motherboard_id);
    setFormError('');
    setBuildFormOpen(true);
  };

  const submitBuild = async () => {
    if (!formName.trim()) {
      setFormError('请填写装机单名称');
      return;
    }
    if (formBoard === '') {
      setFormError('请选择主板');
      return;
    }

    const input: BuildInput = {
      id: editingBuild?.id ?? null,
      name: formName.trim(),
      note: formNote.trim(),
      motherboard_id: Number(formBoard),
    };

    setFormSaving(true);
    setFormError('');
    try {
      const saved = await invoke<BuildDetail>(
        editingBuild ? 'update_hardware_build' : 'create_hardware_build',
        { input },
      );
      setDetail(saved);
      await onRefreshBuilds();
      setBuildFormOpen(false);
      showMsg(editingBuild ? '装机单已更新' : '装机单已创建', 'success', 2500);
    } catch (e) {
      setFormError(String(e));
    } finally {
      setFormSaving(false);
    }
  };

  const deleteBuild = async (build: BuildSummary | BuildDetail['build']) => {
    if (!window.confirm(`确定删除装机单「${build.name}」？`)) return;
    try {
      await invoke('delete_hardware_build', { id: build.id });
      if (detail?.build.id === build.id) setDetail(null);
      await onRefreshBuilds();
      showMsg('装机单已删除', 'success', 2500);
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  /* ---------- 增删部件 ---------- */

  const addItem = async (component: HardwareComponent) => {
    if (!detail) return;
    try {
      const next = await invoke<BuildDetail>('add_hardware_build_item', {
        buildId: detail.build.id,
        componentId: component.id,
      });
      setDetail(next);
      await onRefreshBuilds();
      showMsg(`已添加「${component.name}」`, 'success', 2000);
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  const removeItem = async (item: BuildItem) => {
    if (!detail) return;
    try {
      const next = await invoke<BuildDetail>('remove_hardware_build_item', {
        buildId: detail.build.id,
        itemId: item.id,
      });
      setDetail(next);
      await onRefreshBuilds();
    } catch (e) {
      showMsg(String(e), 'error', 4000);
    }
  };

  /* ---------- 添加部件弹窗数据 ---------- */

  const addCandidates = useMemo(() => {
    if (!addSlot) return [];
    const keyword = addQuery.trim().toLowerCase();
    return components
      .filter((c) => c.type === addSlot.type)
      .filter(
        (c) =>
          keyword === '' ||
          c.name.toLowerCase().includes(keyword) ||
          c.brand.toLowerCase().includes(keyword),
      );
  }, [addSlot, addQuery, components]);

  const slotUsed = (slot: SlotInfo): number => {
    if (!detail) return 0;
    if (slot.type === 'motherboard') return 1;
    return detail.items.filter((item) => item.component.type === slot.type)
      .length;
  };

  const slotFull = (slot: SlotInfo): boolean => {
    if (slot.type === 'motherboard') return true;
    if (slot.limit === null) return false;
    return slotUsed(slot) >= slot.limit;
  };

  /* ==================== 渲染：装机单详情 ==================== */

  if (detail) {
    const incompatible = detail.warnings.filter(
      (w) => w.level === 'incompatible',
    );
    const notices = detail.warnings.filter((w) => w.level === 'notice');
    const previewRows: Array<{
      key: string;
      label: string;
      component: HardwareComponent;
    }> = [
      { key: 'motherboard', label: '主板', component: detail.motherboard },
      ...detail.slots
        .filter((slot) => slot.type !== 'motherboard')
        .flatMap((slot) => {
          const items = detail.items.filter(
            (item) => item.component.type === slot.type,
          );
          return items.map((item, index) => ({
            key: `item-${item.id}`,
            label: items.length > 1 ? `${slot.label}${index + 1}` : slot.label,
            component: item.component,
          }));
        }),
    ];

    return (
      <div className="flex flex-col gap-4">
        <button
          className="self-start text-xs text-neutral-500 hover:text-red-300 transition-colors cursor-pointer bg-transparent"
          onClick={() => {
            setPreviewOpen(false);
            setDetail(null);
          }}
        >
          ← 返回装机单列表
        </button>

        {/* 概览 */}
        <div className="rounded-2xl border border-red-500/20 bg-gradient-to-br from-red-950/40 to-neutral-900/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-xl font-600 text-white">
                {detail.build.name}
              </h3>
              <p className="mt-1 text-xs text-neutral-500">
                {detail.build.note || '暂无备注'} · 更新于{' '}
                {detail.build.updated_at}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                className="px-3 py-1.5 rounded-lg text-xs bg-red-500/10 text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
                onClick={() => setPreviewOpen(true)}
              >
                预览
              </button>
              <button
                className="px-3 py-1.5 rounded-lg text-xs bg-neutral-800 text-neutral-300 hover:bg-neutral-700 transition-colors cursor-pointer"
                onClick={openEditForm}
              >
                编辑信息
              </button>
              <button
                className="px-3 py-1.5 rounded-lg text-xs bg-red-500/10 text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                onClick={() => void deleteBuild(detail.build)}
              >
                删除装机单
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* 左侧：配置 */}
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-neutral-500">主板</span>
                <span className="text-sm text-neutral-200">
                  🧩 {detail.motherboard.name}
                  {detail.motherboard.brand && (
                    <span className="text-neutral-500">
                      {' '}
                      · {detail.motherboard.brand}
                    </span>
                  )}
                </span>
                <button
                  className="ml-auto text-xs text-red-300 hover:text-red-200 transition-colors cursor-pointer bg-transparent"
                  onClick={openEditForm}
                >
                  更换
                </button>
              </div>
            </div>

            {/* 槽位 */}
            <div className="flex flex-col gap-3">
              {detail.slots
                .filter((slot) => slot.type !== 'motherboard')
                .map((slot) => {
                  const used = slotUsed(slot);
                  const full = slotFull(slot);
                  const items: BuildItem[] = detail.items.filter(
                    (item) => item.component.type === slot.type,
                  );

                  return (
                    <div
                      key={slot.type}
                      className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4"
                    >
                      <div className="mb-3 flex items-center gap-2">
                        <span className="text-base">
                          {TYPE_META[slot.type].icon}
                        </span>
                        <span className="text-sm text-neutral-200">
                          {slot.label}
                        </span>
                        <span className="text-10px text-neutral-500">
                          {used}/
                          {slot.limit === null ? '上限未声明' : slot.limit}
                        </span>
                        <button
                          className="ml-auto px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                          disabled={full}
                          title={full ? '槽位已满' : `添加${slot.label}`}
                          onClick={() => {
                            setAddQuery('');
                            setAddSlot(slot);
                          }}
                        >
                          + 添加
                        </button>
                      </div>

                      {items.length === 0 ? (
                        <p className="text-xs text-neutral-600">还没有添加</p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-start gap-3 rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-2"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm text-neutral-200">
                                  {item.component.name}
                                  {item.component.brand && (
                                    <span className="text-neutral-500">
                                      {' '}
                                      · {item.component.brand}
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 truncate text-10px text-neutral-500">
                                  {specLine(item.component) || '未填写条件'}
                                </p>
                              </div>
                              <button
                                className="shrink-0 px-1.5 py-0.5 rounded text-xs text-neutral-500 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                                title="从装机单移除"
                                onClick={() => void removeItem(item)}
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

          {/* 右侧：搭配校验 + 评分 */}
          <div className="flex flex-col gap-4">
            {/* 搭配校验 */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-600 text-neutral-200">搭配校验</h4>
                <div className="flex items-center gap-2">
                  {incompatible.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-10px bg-red-500/15 text-red-300 border border-red-500/40">
                      不兼容 {incompatible.length}
                    </span>
                  )}
                  {notices.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-10px bg-amber-500/15 text-amber-300 border border-amber-500/40">
                      提示 {notices.length}
                    </span>
                  )}
                  {detail.warnings.length === 0 && detail.items.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-10px bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                      未发现冲突
                    </span>
                  )}
                </div>
              </div>

              {detail.warnings.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  {detail.items.length === 0
                    ? '还没有放入部件。从左侧槽位开始组装，放进来后会自动检查搭配。'
                    : '当前部件之间的条件都能对上。补齐更多条件后，校验会更准确。'}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {detail.warnings.map((warning, index) => {
                    const style =
                      levelStyle[warning.level] ?? levelStyle.notice;
                    return (
                      <li
                        key={`${warning.level}-${index}`}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${style.badge}`}
                      >
                        <span className="mt-0.5 shrink-0 font-600">
                          {style.label}
                        </span>
                        <span className="text-neutral-300">
                          {warning.message}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* 评分 */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-5">
              <h4 className="text-sm font-600 text-neutral-200">评分</h4>
              <div className="mt-3 flex flex-col gap-2">
                {[
                  {
                    label: '性能合计',
                    value: `${detail.totals.performance} 分`,
                  },
                  { label: '总价', value: formatPrice(detail.totals.price) },
                  {
                    label: '估算功耗',
                    value: `${detail.totals.power} W`,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/60 px-4 py-3"
                  >
                    <span className="text-xs text-neutral-500">
                      {item.label}
                    </span>
                    <span className="text-base font-600 text-neutral-100">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 配置预览 */}
        <Modal
          isOpen={previewOpen}
          onClose={() => setPreviewOpen(false)}
          size="lg"
        >
          <div className="max-h-[70vh] overflow-y-auto">
            <div className="flex flex-col gap-2">
              {previewRows.map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded bg-red-500/15 px-1.5 py-0.5 text-10px text-red-300">
                      {row.label}
                    </span>
                    <span className="truncate text-sm text-neutral-100">
                      {row.component.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-neutral-300">
                    {formatPrice(row.component.price)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-end gap-2 border-t border-neutral-800 pt-3">
              <span className="text-xs text-neutral-500">总价</span>
              <span className="text-base font-600 text-red-300">
                {formatPrice(detail.totals.price)}
              </span>
            </div>
          </div>
        </Modal>

        {/* 添加部件弹窗 */}
        <Modal
          isOpen={addSlot !== null}
          onClose={() => setAddSlot(null)}
          title={addSlot ? `添加${addSlot.label}` : '添加部件'}
          size="lg"
        >
          {addSlot && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-10px text-neutral-500">
                <span>
                  {detail.build.name} · {addSlot.label} {slotUsed(addSlot)}/
                  {addSlot.limit === null ? '上限未声明' : addSlot.limit}
                </span>
                <span>点击条目直接加入</span>
              </div>

              <input
                className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none focus:border-red-500/60"
                placeholder={`搜索${addSlot.label}名称或品牌`}
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
              />

              {addCandidates.length === 0 ? (
                <div className="rounded-lg border border-dashed border-neutral-700 px-4 py-6 text-center">
                  <p className="text-xs text-neutral-500">
                    没有可添加的{addSlot.label}
                  </p>
                  <button
                    className="mt-3 px-3 py-1.5 rounded-lg text-xs bg-red-600 text-white hover:bg-red-500 transition-colors cursor-pointer"
                    onClick={() => {
                      setAddSlot(null);
                      onCreateComponent(addSlot.type);
                    }}
                  >
                    去部件库创建
                  </button>
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto scroll-none flex flex-col gap-2">
                  {addCandidates.map((component) => {
                    const full = slotFull(addSlot);
                    const selectedCount = detail.items.filter(
                      (item) => item.component.id === component.id,
                    ).length;
                    return (
                      <button
                        key={component.id}
                        disabled={full}
                        className="text-left rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-2 transition-colors cursor-pointer hover:border-red-500/40 disabled:opacity-40 disabled:cursor-not-allowed"
                        onClick={() => void addItem(component)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm text-neutral-200">
                            {component.name}
                            {component.brand && (
                              <span className="text-neutral-500">
                                {' '}
                                · {component.brand}
                              </span>
                            )}
                            {selectedCount > 0 && (
                              <span className="ml-2 rounded-full bg-red-500/15 px-1.5 py-0.5 text-10px text-red-300">
                                已选 {selectedCount}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-10px text-neutral-500">
                            性能 {component.performance} ·{' '}
                            {formatPrice(component.price)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-10px text-neutral-500">
                          {specLine(component) || '未填写条件'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* 编辑信息弹窗 */}
        <BuildFormModal
          isOpen={buildFormOpen}
          editing={editingBuild !== null}
          name={formName}
          note={formNote}
          motherboardId={formBoard}
          motherboards={motherboards}
          saving={formSaving}
          error={formError}
          onName={setFormName}
          onNote={setFormNote}
          onMotherboard={setFormBoard}
          onClose={() => setBuildFormOpen(false)}
          onSubmit={() => void submitBuild()}
        />
      </div>
    );
  }

  /* ==================== 渲染：装机单列表 ==================== */

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-600 text-neutral-200">装机单</h3>
          <p className="mt-0.5 text-10px text-neutral-500">
            先选主板，主板插槽决定每个部件槽位的上限
          </p>
        </div>
        <button
          className="px-4 py-2 rounded-lg text-sm bg-red-600 text-white hover:bg-red-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={motherboards.length === 0}
          title={
            motherboards.length === 0 ? '请先在部件库添加主板' : '新建装机单'
          }
          onClick={openCreateForm}
        >
          + 新建装机单
        </button>
      </div>

      {motherboards.length === 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
          装机单需要先有主板。请先到「部件库」创建一块主板。
          <button
            className="ml-2 underline hover:text-amber-100 cursor-pointer bg-transparent"
            onClick={() => onCreateComponent('motherboard')}
          >
            去创建主板
          </button>
        </div>
      )}

      {loading ? (
        <p className="py-10 text-center text-xs text-neutral-500">加载中…</p>
      ) : builds.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-700 px-6 py-14 text-center">
          <p className="text-sm text-neutral-400">还没有装机单</p>
          <p className="mt-1 text-xs text-neutral-600">
            创建一张装机单，把部件库里的零件放进去，看看它们能否装在一起。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {builds.map((build) => {
            const notices = build.warning_count - build.incompatible_count;
            return (
              <div
                key={build.id}
                className="cursor-pointer rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 transition-colors hover:border-red-500/40"
                onClick={() => void openBuild(build.id)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-600 text-neutral-100">
                      {build.name}
                    </p>
                    <p className="mt-0.5 truncate text-10px text-neutral-500">
                      🧩 {build.motherboard_name}
                      {build.note && <span> · {build.note}</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      className="rounded-md px-2 py-1 text-10px text-red-300 transition-colors hover:bg-red-500/10 hover:text-red-200 cursor-pointer"
                      title="预览配置"
                      onClick={(e) => {
                        e.stopPropagation();
                        void previewBuild(build.id);
                      }}
                    >
                      预览
                    </button>
                    <button
                      className="shrink-0 px-2 py-1 rounded-md text-10px text-neutral-500 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                      title="删除装机单"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteBuild(build);
                      }}
                    >
                      删除
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-10px">
                  <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                    {build.item_count} 个部件
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                    性能 {build.total_performance}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                    总价 {formatPrice(build.total_price)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-400">
                    {build.total_power} W
                  </span>
                  {build.item_count === 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-500">
                      空装机单
                    </span>
                  ) : build.incompatible_count > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/40">
                      不兼容 {build.incompatible_count}
                    </span>
                  ) : notices > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40">
                      提示 {notices}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                      未发现冲突
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BuildFormModal
        isOpen={buildFormOpen}
        editing={editingBuild !== null}
        name={formName}
        note={formNote}
        motherboardId={formBoard}
        motherboards={motherboards}
        saving={formSaving}
        error={formError}
        onName={setFormName}
        onNote={setFormNote}
        onMotherboard={setFormBoard}
        onClose={() => setBuildFormOpen(false)}
        onSubmit={() => void submitBuild()}
      />
    </div>
  );
};

/* ==================== 装机单表单弹窗 ==================== */

interface BuildFormModalProps {
  isOpen: boolean;
  editing: boolean;
  name: string;
  note: string;
  motherboardId: number | '';
  motherboards: HardwareComponent[];
  saving: boolean;
  error: string;
  onName: (value: string) => void;
  onNote: (value: string) => void;
  onMotherboard: (value: number | '') => void;
  onClose: () => void;
  onSubmit: () => void;
}

const BuildFormModal: React.FC<BuildFormModalProps> = ({
  isOpen,
  editing,
  name,
  note,
  motherboardId,
  motherboards,
  saving,
  error,
  onName,
  onNote,
  onMotherboard,
  onClose,
  onSubmit,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title={editing ? '编辑装机单' : '新建装机单'}
    size="lg"
    animationType="scale"
  >
    <div className="flex flex-col gap-4">
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-neutral-400">
          名称 <span className="text-red-400">*</span>
        </label>
        <input
          className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none focus:border-red-500/60"
          value={name}
          placeholder="如 主力机、给家里的二奶机"
          onChange={(e) => onName(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-neutral-400">
          主板 <span className="text-red-400">*</span>
        </label>
        <select
          className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 outline-none focus:border-red-500/60"
          value={motherboardId}
          onChange={(e) =>
            onMotherboard(e.target.value === '' ? '' : Number(e.target.value))
          }
        >
          <option value="">请选择主板</option>
          {motherboards.map((board) => (
            <option key={board.id} value={board.id}>
              {board.name}
              {board.brand ? ` · ${board.brand}` : ''}
            </option>
          ))}
        </select>
        <p className="text-10px text-neutral-600">
          主板的「插槽数量和类型」决定装机单里内存、外存、显卡、风扇的上限。
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-neutral-400">备注</label>
        <textarea
          className="w-full min-h-20 resize-y bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none focus:border-red-500/60"
          value={note}
          placeholder="可选"
          onChange={(e) => onNote(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-neutral-800 pt-3">
        <button
          className="px-4 py-2 rounded-lg text-sm text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer"
          onClick={onClose}
        >
          取消
        </button>
        <button
          className="px-5 py-2 rounded-lg text-sm bg-red-600 text-white hover:bg-red-500 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
          disabled={saving}
          onClick={onSubmit}
        >
          {saving ? '保存中…' : editing ? '保存修改' : '创建装机单'}
        </button>
      </div>
    </div>
  </Modal>
);

export default BuildPanel;
