// client/pages/HardwareLab.tsx
// 硬件实验室：部件库 + 装机单
//
// 页面只负责数据加载、筛选和部件库展示；表单与装机单面板拆到
// components/hardware/ 下，避免单文件过长。
//
// 两个页签都用 display 控制显隐而不是条件渲染：切到部件库再切回来时，
// 装机单详情、筛选条件等状态不会丢。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import PageBox from '../components/PageBox';
import { useMsg } from '../components/Msg';
import ComponentForm from '../components/hardware/ComponentForm';
import BuildPanel from '../components/hardware/BuildPanel';
import {
  COMPONENT_TYPES,
  TYPE_LABEL,
  TYPE_META,
  describeSpecs,
  formatPrice,
  scoreColor,
  typeBadgeClass,
} from '../config/hardware.config';
import type {
  BuildSummary,
  ComponentType,
  HardwareComponent,
} from '../interface/hardware';

type TabKey = 'library' | 'builds';

const ScoreBar: React.FC<{ label: string; value: number }> = ({
  label,
  value,
}) => (
  <div className="flex items-center gap-1.5">
    <span className="text-10px text-neutral-500">{label}</span>
    <div className="h-1 w-14 overflow-hidden rounded-full bg-neutral-800">
      <div
        className={`h-full rounded-full ${scoreColor(value)}`}
        style={{ width: `${Math.max(0, Math.min(100, value * 10))}%` }}
      />
    </div>
    <span className="text-10px text-neutral-400">{value}</span>
  </div>
);

const HardwareLab: React.FC = () => {
  const { showMsg } = useMsg();
  const showMsgRef = useRef(showMsg);
  showMsgRef.current = showMsg;

  const [tab, setTab] = useState<TabKey>('library');
  const [components, setComponents] = useState<HardwareComponent[]>([]);
  const [builds, setBuilds] = useState<BuildSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [componentsVersion, setComponentsVersion] = useState(0);

  // 部件库筛选
  const [typeFilter, setTypeFilter] = useState<ComponentType | 'all'>('all');
  const [keyword, setKeyword] = useState('');

  // 部件表单
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HardwareComponent | null>(null);
  const [defaultType, setDefaultType] = useState<ComponentType>('cpu');

  /** 加载部件库 + 装机单列表 */
  const loadAll = useCallback(async () => {
    try {
      const [list, buildList] = await Promise.all([
        invoke<HardwareComponent[]>('list_hardware_components', {
          typeFilter: null,
          keyword: null,
        }),
        invoke<BuildSummary[]>('list_hardware_builds'),
      ]);
      setComponents(list);
      setBuilds(buildList);
    } catch (e) {
      showMsgRef.current(String(e), 'error', 4000);
    }
  }, []);

  const loadBuilds = useCallback(async () => {
    try {
      setBuilds(await invoke<BuildSummary[]>('list_hardware_builds'));
    } catch (e) {
      showMsgRef.current(String(e), 'error', 4000);
    }
  }, []);

  useEffect(() => {
    void loadAll().finally(() => setLoading(false));
  }, [loadAll]);

  const counts = useMemo(() => {
    const map = new Map<ComponentType, number>();
    for (const c of components) {
      map.set(c.type, (map.get(c.type) ?? 0) + 1);
    }
    return map;
  }, [components]);

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return components.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (!query) return true;
      return (
        c.name.toLowerCase().includes(query) ||
        c.brand.toLowerCase().includes(query) ||
        c.note.toLowerCase().includes(query)
      );
    });
  }, [components, typeFilter, keyword]);

  const openCreate = (type: ComponentType = 'cpu') => {
    setEditing(null);
    setDefaultType(type);
    setFormOpen(true);
  };

  const openEdit = (component: HardwareComponent) => {
    setEditing(component);
    setDefaultType(component.type);
    setFormOpen(true);
  };

  const handleSaved = async (saved: HardwareComponent) => {
    const wasEditing = editing !== null;
    setFormOpen(false);
    setEditing(null);
    await loadAll();
    setComponentsVersion((v) => v + 1);
    showMsgRef.current(
      wasEditing ? '部件已更新' : `已创建「${saved.name}」`,
      'success',
      2500,
    );
  };

  const handleDelete = async (component: HardwareComponent) => {
    if (
      !window.confirm(
        `确定删除部件「${component.name}」？\n被装机单使用的部件需要先移除。`,
      )
    ) {
      return;
    }
    try {
      await invoke('delete_hardware_component', { id: component.id });
      await loadAll();
      showMsgRef.current('部件已删除', 'success', 2500);
    } catch (e) {
      showMsgRef.current(String(e), 'error', 4000);
    }
  };

  /** 从装机单面板跳来创建指定类型的部件 */
  const createFromBuild = (type: ComponentType) => {
    setTab('library');
    openCreate(type);
  };

  return (
    <PageBox>
      <div className="flex h-full">
        {/* ---- 左侧导航 ---- */}
        <aside className="flex w-52 shrink-0 flex-col border-r border-red-500/15 bg-neutral-950/40 p-4">
          <div>
            <h1 className="text-lg font-700 text-white">🧪 硬件实验室</h1>
            <p className="mt-1 text-10px leading-4 text-neutral-500">
              部件库 · 装机单 · 搭配校验
            </p>
          </div>

          <nav className="mt-5 flex flex-col gap-1">
            {(
              [
                ['library', '部件库', '🧩', components.length],
                ['builds', '装机单', '🧾', builds.length],
              ] as const
            ).map(([key, label, icon, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                  tab === key
                    ? 'bg-red-600/20 text-white'
                    : 'text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-200'
                }`}
              >
                <span className="text-base">{icon}</span>
                <span className="flex-1">{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-10px ${
                    tab === key
                      ? 'bg-red-500/20 text-red-200'
                      : 'bg-neutral-800 text-neutral-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
          </nav>

          <div className="mt-auto rounded-lg border border-neutral-800/80 bg-neutral-900/40 p-3 text-10px leading-5 text-neutral-600">
            <p>
              部件 {components.length} · 装机单 {builds.length}
            </p>
            <p className="mt-1">先建主板，再组装。</p>
          </div>
        </aside>

        {/* ---- 右侧内容 ---- */}
        <div className="min-w-0 flex-1 overflow-y-auto p-6">
          {/* ---- 部件库 ---- */}
          <div className={tab === 'library' ? 'block' : 'hidden'}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <button
                className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                  typeFilter === 'all'
                    ? 'bg-red-600/20 border-red-500/50 text-red-300'
                    : 'bg-neutral-800/60 border-neutral-700 text-neutral-400 hover:border-red-500/30'
                }`}
                onClick={() => setTypeFilter('all')}
              >
                全部 {components.length}
              </button>
              {COMPONENT_TYPES.map((type) => {
                const active = typeFilter === type;
                return (
                  <button
                    key={type}
                    className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'bg-red-600/20 border-red-500/50 text-red-300'
                        : 'bg-neutral-800/60 border-neutral-700 text-neutral-400 hover:border-red-500/30'
                    }`}
                    onClick={() => setTypeFilter(type)}
                  >
                    {TYPE_META[type].icon} {TYPE_LABEL[type]}
                    <span className="ml-1 text-neutral-500">
                      {counts.get(type) ?? 0}
                    </span>
                  </button>
                );
              })}

              <div className="ml-auto flex items-center gap-2">
                <input
                  className="w-48 bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-1.5 text-xs text-neutral-200 placeholder-neutral-600 outline-none focus:border-red-500/60"
                  placeholder="搜索名称 / 品牌 / 备注"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                <button
                  className="px-4 py-2 rounded-lg text-sm bg-red-600 text-white hover:bg-red-500 transition-colors cursor-pointer"
                  onClick={() =>
                    openCreate(typeFilter === 'all' ? 'cpu' : typeFilter)
                  }
                >
                  + 新建部件
                </button>
              </div>
            </div>

            {loading ? (
              <p className="py-16 text-center text-xs text-neutral-500">
                加载中…
              </p>
            ) : components.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-700 px-6 py-16 text-center">
                <p className="text-3xl">🧩</p>
                <p className="mt-3 text-sm text-neutral-300">部件库还是空的</p>
                <p className="mt-1 text-xs text-neutral-600">
                  从一块主板、一颗 CPU 开始，把常看的硬件录进来。
                </p>
                <button
                  className="mt-4 px-5 py-2 rounded-lg text-sm bg-red-600 text-white hover:bg-red-500 transition-colors cursor-pointer"
                  onClick={() => openCreate('motherboard')}
                >
                  新建第一个部件
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-700 px-6 py-14 text-center">
                <p className="text-sm text-neutral-400">没有符合条件的部件</p>
                <button
                  className="mt-3 text-xs text-red-300 hover:text-red-200 cursor-pointer bg-transparent"
                  onClick={() => {
                    setKeyword('');
                    setTypeFilter('all');
                  }}
                >
                  清除筛选
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {filtered.map((component) => {
                  const specs = describeSpecs(component);
                  return (
                    <div
                      key={component.id}
                      className="flex flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 transition-colors hover:border-red-500/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">
                            {TYPE_META[component.type].icon}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-10px border border-transparent ${typeBadgeClass(
                              component.type,
                            )}`}
                          >
                            {TYPE_LABEL[component.type]}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            className="px-2 py-1 rounded-md text-10px text-neutral-500 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer"
                            onClick={() => openEdit(component)}
                          >
                            编辑
                          </button>
                          <button
                            className="px-2 py-1 rounded-md text-10px text-neutral-500 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
                            onClick={() => void handleDelete(component)}
                          >
                            删除
                          </button>
                        </div>
                      </div>

                      <div>
                        <p className="text-sm font-600 text-neutral-100">
                          {component.name}
                        </p>
                        <p className="mt-0.5 text-10px text-neutral-500">
                          {component.brand || '未填写品牌'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <ScoreBar label="性能" value={component.performance} />
                        <span className="text-10px text-neutral-500">
                          价格{' '}
                          <span className="text-neutral-300">
                            {formatPrice(component.price)}
                          </span>
                        </span>
                      </div>

                      {specs.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {specs.slice(0, 6).map((item) => (
                            <span
                              key={item.label}
                              className="px-1.5 py-0.5 rounded bg-neutral-800/80 text-10px text-neutral-400"
                              title={`${item.label}：${item.text}`}
                            >
                              {item.label} {item.text}
                            </span>
                          ))}
                          {specs.length > 6 && (
                            <span className="px-1.5 py-0.5 rounded bg-neutral-800/80 text-10px text-neutral-500">
                              +{specs.length - 6}
                            </span>
                          )}
                        </div>
                      ) : (
                        <p className="text-10px text-neutral-600">
                          未填写搭配条件
                        </p>
                      )}

                      {component.note && (
                        <p className="line-clamp-2 text-10px text-neutral-500">
                          {component.note}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ---- 装机单 ---- */}
          <div className={tab === 'builds' ? 'block' : 'hidden'}>
            <BuildPanel
              components={components}
              builds={builds}
              loading={loading}
              componentsVersion={componentsVersion}
              onRefreshBuilds={loadBuilds}
              onCreateComponent={createFromBuild}
            />
          </div>
        </div>
      </div>

      <ComponentForm
        isOpen={formOpen}
        initial={editing}
        defaultType={defaultType}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={(saved) => void handleSaved(saved)}
      />
    </PageBox>
  );
};

export default HardwareLab;
