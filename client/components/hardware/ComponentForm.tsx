// client/components/hardware/ComponentForm.tsx
// 硬件实验室：新建 / 编辑部件
//
// 表单结构：
//   通用项（名称、品牌、类型、性能、价格、备注）
//   + 按类型渲染的「搭配条件」（字段定义见 config/hardware.config.ts）
//
// 条件都可以不填：缺少信息时后端给出「提示」，不会阻止保存。

import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import Modal from '../Modal';
import { FieldControl, FieldShell, ScoreInput } from './FieldControls';
import {
  COMPONENT_TYPES,
  TYPE_FIELDS,
  TYPE_META,
} from '../../config/hardware.config';
import type {
  ComponentInput,
  ComponentSpecs,
  ComponentType,
  HardwareComponent,
  SlotRow,
} from '../../interface/hardware';

interface ComponentFormProps {
  isOpen: boolean;
  /** null 表示新建 */
  initial: HardwareComponent | null;
  defaultType?: ComponentType;
  onClose: () => void;
  onSaved: (component: HardwareComponent) => void;
}

/** 只保留当前类型下有意义的条件，避免切换类型后残留旧字段 */
function cleanSpecs(
  type: ComponentType,
  specs: ComponentSpecs,
): ComponentSpecs {
  const out: Record<string, unknown> = {};
  for (const def of TYPE_FIELDS[type] ?? []) {
    const value = specs[def.key];
    if (value === undefined || value === null) continue;
    if (def.kind === 'multi') {
      const list = Array.isArray(value)
        ? value.map((v) => String(v).trim()).filter(Boolean)
        : [];
      if (list.length > 0) out[def.key] = list;
      continue;
    }
    if (def.kind === 'slots') {
      const rows = Array.isArray(value) ? (value as SlotRow[]) : [];
      const cleaned = rows
        .map((row) => ({ type: row.type.trim(), count: Number(row.count) }))
        .filter(
          (row) =>
            row.type !== '' && Number.isFinite(row.count) && row.count > 0,
        );
      if (cleaned.length > 0) out[def.key] = cleaned;
      continue;
    }
    if (def.kind === 'number' || def.kind === 'score') {
      if (typeof value === 'number' && Number.isFinite(value))
        out[def.key] = value;
      continue;
    }
    if (def.kind === 'bool') {
      if (typeof value === 'boolean') out[def.key] = value;
      continue;
    }
    if (typeof value === 'string' && value.trim() !== '')
      out[def.key] = value.trim();
  }
  return out as unknown as ComponentSpecs;
}

const ComponentForm: React.FC<ComponentFormProps> = ({
  isOpen,
  initial,
  defaultType = 'cpu',
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [type, setType] = useState<ComponentType>(defaultType);
  const [performance, setPerformance] = useState<number | undefined>(5);
  const [price, setPrice] = useState<number | undefined>(undefined);
  const [note, setNote] = useState('');
  const [specs, setSpecs] = useState<ComponentSpecs>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // 打开时回填 / 重置
  useEffect(() => {
    if (!isOpen) return;
    if (initial) {
      setName(initial.name);
      setBrand(initial.brand);
      setType(initial.type);
      setPerformance(initial.performance);
      setPrice(initial.price);
      setNote(initial.note);
      setSpecs(initial.specs ?? {});
    } else {
      setName('');
      setBrand('');
      setType(defaultType);
      setPerformance(5);
      setPrice(undefined);
      setNote('');
      setSpecs({});
    }
    setError('');
    setSaving(false);
  }, [isOpen, initial, defaultType]);

  const fields = TYPE_FIELDS[type] ?? [];

  const handleTypeChange = (next: ComponentType) => {
    setType(next);
    // 新建时换类型直接清空条件；编辑时类型被禁用，不会走到这里
    setSpecs({});
  };

  const setSpecValue = (key: keyof ComponentSpecs, value: unknown) => {
    setSpecs((prev) => {
      const next = { ...prev } as Record<string, unknown>;
      if (value === undefined) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next as unknown as ComponentSpecs;
    });
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('请填写部件名称');
      return;
    }
    if (performance === undefined) {
      setError('请选择性能评分（0-10）');
      return;
    }
    if (price === undefined || !Number.isFinite(price) || price < 0) {
      setError('请填写有效价格（不小于 0，可带小数）');
      return;
    }

    const payload: ComponentInput = {
      id: initial?.id ?? null,
      name: name.trim(),
      brand: brand.trim(),
      type,
      performance,
      // 金额保留两位小数
      price: Math.round(price * 100) / 100,
      note: note.trim(),
      specs: cleanSpecs(type, specs),
    };

    setSaving(true);
    setError('');
    try {
      const saved = await invoke<HardwareComponent>(
        initial ? 'update_hardware_component' : 'create_hardware_component',
        { input: payload },
      );
      onSaved(saved);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initial ? '编辑部件' : '新建部件'}
      size="2xl"
      animationType="scale"
    >
      <div className="flex flex-col gap-5">
        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {/* ---- 通用项 ---- */}
        <section className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4">
            <FieldShell label="名称" required>
              <input
                className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60"
                value={name}
                placeholder="如 i5-13600K、B760M、SN850X"
                onChange={(e) => setName(e.target.value)}
              />
            </FieldShell>
            <FieldShell label="品牌" hint="可选">
              <input
                className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60"
                value={brand}
                placeholder="如 Intel、华硕、三星"
                onChange={(e) => setBrand(e.target.value)}
              />
            </FieldShell>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FieldShell
              label="类型"
              required
              hint={initial ? '编辑时不可修改' : '决定下方条件字段'}
            >
              <select
                className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 outline-none transition-colors focus:border-red-500/60 disabled:opacity-60"
                value={type}
                disabled={!!initial}
                onChange={(e) =>
                  handleTypeChange(e.target.value as ComponentType)
                }
              >
                {COMPONENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_META[t].icon} {TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </FieldShell>
            <div />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FieldShell label="性能评分" hint="0-10 分">
              <ScoreInput
                value={performance}
                min={0}
                max={10}
                onChange={(v) => setPerformance(v)}
              />
            </FieldShell>
            <FieldShell label="价格" hint="元，可填小数" required>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-500">
                  ¥
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="w-full bg-neutral-900/70 border border-neutral-700 rounded-lg pl-7 pr-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60"
                  value={price === undefined ? '' : price}
                  placeholder="如 1299"
                  onChange={(e) => {
                    const raw = e.target.value;
                    setPrice(raw === '' ? undefined : Number(raw));
                  }}
                />
              </div>
            </FieldShell>
          </div>
        </section>

        {/* ---- 搭配条件 ---- */}
        <section className="border-t border-neutral-800 pt-4">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-sm font-600 text-neutral-200">
              {TYPE_META[type].icon} {TYPE_META[type].label} · 搭配条件
            </h4>
            <span className="text-10px text-neutral-600">
              都可以不填，缺失只提示不拦截
            </span>
          </div>

          {fields.length === 0 ? (
            <p className="text-xs text-neutral-600">该类型暂无专属条件。</p>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {fields.map((def) => (
                <div
                  key={def.key}
                  className={
                    def.kind === 'multi' || def.kind === 'slots'
                      ? 'col-span-2'
                      : ''
                  }
                >
                  <FieldShell label={def.label} hint={def.hint}>
                    <FieldControl
                      def={def}
                      value={specs[def.key]}
                      onChange={(value) => setSpecValue(def.key, value)}
                    />
                  </FieldShell>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ---- 备注 ---- */}
        <FieldShell label="备注" hint="可选">
          <textarea
            className="w-full min-h-20 resize-y bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60"
            value={note}
            placeholder="补充说明，如购买渠道、使用感受"
            onChange={(e) => setNote(e.target.value)}
          />
        </FieldShell>

        {/* ---- 操作 ---- */}
        <div className="flex items-center justify-end gap-3 border-t border-neutral-800 pt-4">
          <button
            type="button"
            className="px-4 py-2 rounded-lg text-sm text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors cursor-pointer"
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            className="px-5 py-2 rounded-lg text-sm bg-red-600 text-white hover:bg-red-500 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
            onClick={() => void handleSubmit()}
          >
            {saving ? '保存中…' : initial ? '保存修改' : '创建部件'}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default ComponentForm;
