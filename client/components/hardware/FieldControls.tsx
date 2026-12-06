// client/components/hardware/FieldControls.tsx
// 硬件实验室：条件字段控件
//
// 统一的输入约定：
//   - 可清空：再次点击已选中的评分 / 布尔值会恢复为「未填写」，
//     缺失的数据由后端在搭配校验里转为「提示」。
//   - choice / number 用 <input list> + <datalist>：既能选固定选项，也能直接输入。
//   - multi 是标签多选，预设之外还能追加自定义值。

import { useId, useState } from 'react';
import type { FieldDef, PresetOption } from '../../config/hardware.config';
import { optionLabel } from '../../config/hardware.config';
import type { SlotRow } from '../../interface/hardware';

const inputClass =
  'w-full bg-neutral-900/70 border border-neutral-700 rounded-lg px-3 py-2 text-sm text-neutral-200 ' +
  'placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60';

/* ==================== 外壳 ==================== */

export const FieldShell: React.FC<{
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}> = ({ label, hint, required, children }) => (
  <div className="flex flex-col gap-1.5">
    <div className="flex items-baseline justify-between gap-2">
      <label className="text-xs text-neutral-400">
        {label}
        {required && <span className="text-red-400"> *</span>}
      </label>
      {hint && <span className="text-10px text-neutral-600">{hint}</span>}
    </div>
    {children}
  </div>
);

/* ==================== 评分 ==================== */

/** 数字评分按钮组：点选，再点一次清空 */
export const ScoreInput: React.FC<{
  value: number | undefined;
  min?: number;
  max?: number;
  suffix?: string;
  onChange: (value: number | undefined) => void;
}> = ({ value, min = 0, max = 10, suffix, onChange }) => {
  const numbers = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div>
      <div
        className="grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${numbers.length}, minmax(0, 1fr))`,
        }}
      >
        {numbers.map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(active ? undefined : n)}
              className={`h-7 rounded-md text-xs transition-colors cursor-pointer border ${
                active
                  ? 'bg-red-600 border-red-500 text-white'
                  : 'bg-neutral-800/60 border-neutral-700 text-neutral-400 hover:border-red-500/40 hover:text-neutral-200'
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-10px text-neutral-600">
        {value === undefined ? '未填写' : `${value}${suffix ?? ' 分'}`}
      </p>
    </div>
  );
};

/* ==================== 文本 / 数字 / 单选 ==================== */

const TextField: React.FC<{
  value: unknown;
  placeholder?: string;
  onChange: (value: unknown) => void;
}> = ({ value, placeholder, onChange }) => (
  <input
    className={inputClass}
    value={typeof value === 'string' ? value : ''}
    placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
  />
);

const NumberField: React.FC<{
  def: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ def, value, onChange }) => {
  const listId = useId();
  return (
    <div className="relative">
      <input
        type="number"
        list={def.options ? listId : undefined}
        className={`${inputClass} ${def.unit ? 'pr-14' : ''}`}
        value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
        min={def.min}
        max={def.max}
        step="any"
        placeholder={def.placeholder ?? '可自由输入'}
        onChange={(e) => {
          const raw = e.target.value;
          onChange(raw === '' ? undefined : Number(raw));
        }}
      />
      {def.unit && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-500">
          {def.unit}
        </span>
      )}
      {def.options && (
        <datalist id={listId}>
          {def.options.map((opt) => (
            <option key={String(opt.value)} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </datalist>
      )}
    </div>
  );
};

/** 单选：datalist 提供固定选项，输入框本身允许自由输入 */
const ChoiceField: React.FC<{
  def: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ def, value, onChange }) => {
  const listId = useId();
  return (
    <>
      <input
        className={inputClass}
        list={def.options ? listId : undefined}
        value={typeof value === 'string' ? value : ''}
        placeholder={def.options ? '选择或输入自定义值' : '可自由输入'}
        onChange={(e) => onChange(e.target.value)}
      />
      {def.options && (
        <datalist id={listId}>
          {def.options.map((opt) => (
            <option key={String(opt.value)} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </datalist>
      )}
    </>
  );
};

/* ==================== 多选 ==================== */

const chipClass = (active: boolean) =>
  `px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer select-none ${
    active
      ? 'bg-red-600/20 border-red-500/50 text-red-300'
      : 'bg-neutral-800/60 border-neutral-700 text-neutral-400 hover:border-red-500/30 hover:text-neutral-200'
  }`;

const MultiField: React.FC<{
  def: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ def, value, onChange }) => {
  const selected = Array.isArray(value) ? (value as string[]) : [];
  const [custom, setCustom] = useState('');

  const toggle = (option: string) => {
    if (selected.includes(option)) {
      onChange(selected.filter((v) => v !== option));
    } else {
      onChange([...selected, option]);
    }
  };

  const addCustom = () => {
    const text = custom.trim();
    if (!text || selected.includes(text)) {
      setCustom('');
      return;
    }
    onChange([...selected, text]);
    setCustom('');
  };

  const presetValues = new Set((def.options ?? []).map((o) => String(o.value)));
  const customSelected = selected.filter((v) => !presetValues.has(v));

  return (
    <div className="flex flex-wrap gap-1.5">
      {(def.options ?? []).map((opt) => {
        const optionValue = String(opt.value);
        return (
          <button
            key={optionValue}
            type="button"
            className={chipClass(selected.includes(optionValue))}
            onClick={() => toggle(optionValue)}
            title={opt.label}
          >
            {opt.label}
          </button>
        );
      })}
      {customSelected.map((v) => (
        <button
          key={v}
          type="button"
          className={chipClass(true)}
          onClick={() => toggle(v)}
          title="点击移除自定义值"
        >
          {v} ✕
        </button>
      ))}
      <span className="flex items-center gap-1">
        <input
          className="w-28 bg-neutral-900/70 border border-dashed border-neutral-700 rounded-md px-2 py-1 text-xs text-neutral-200 placeholder-neutral-600 outline-none focus:border-red-500/60"
          value={custom}
          placeholder="自定义…"
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCustom();
            }
          }}
        />
        <button
          type="button"
          onClick={addCustom}
          className="px-2 py-1 rounded-md text-xs bg-neutral-800 text-neutral-300 hover:bg-neutral-700 cursor-pointer"
        >
          添加
        </button>
      </span>
    </div>
  );
};

/* ==================== 插槽行 ==================== */

const SlotEditor: React.FC<{
  def: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ def, value, onChange }) => {
  const listId = useId();
  const rows = Array.isArray(value) ? (value as SlotRow[]) : [];

  const update = (index: number, patch: Partial<SlotRow>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 && (
        <p className="text-xs text-neutral-600">
          还没有插槽行。例如「DDR5 内存插槽 ×2」「M.2 插槽
          ×2」，装机单会据此推导槽位上限。
        </p>
      )}
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            className={`${inputClass} flex-1`}
            list={listId}
            value={row.type}
            placeholder="插槽类型"
            onChange={(e) => update(index, { type: e.target.value })}
          />
          <div className="relative w-24">
            <input
              type="number"
              min={0}
              className={`${inputClass} pr-8`}
              value={Number.isFinite(row.count) ? row.count : ''}
              onChange={(e) => update(index, { count: Number(e.target.value) })}
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-neutral-500">
              ×
            </span>
          </div>
          <button
            type="button"
            className="px-2 py-2 rounded-lg text-xs text-neutral-400 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
            title="删除这一行"
          >
            ✕
          </button>
        </div>
      ))}
      <datalist id={listId}>
        {(def.options ?? []).map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)}>
            {opt.label}
          </option>
        ))}
      </datalist>
      <button
        type="button"
        className="self-start px-3 py-1.5 rounded-lg text-xs bg-neutral-800 text-neutral-300 hover:bg-neutral-700 cursor-pointer"
        onClick={() => onChange([...rows, { type: '', count: 1 }])}
      >
        + 添加插槽行
      </button>
    </div>
  );
};

/* ==================== 布尔 ==================== */

const BoolField: React.FC<{
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ value, onChange }) => {
  const current = typeof value === 'boolean' ? value : undefined;
  return (
    <div className="flex gap-2">
      {[
        { v: true, text: '是' },
        { v: false, text: '否' },
      ].map(({ v, text }) => (
        <button
          key={text}
          type="button"
          onClick={() => onChange(current === v ? undefined : v)}
          className={`px-4 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
            current === v
              ? 'bg-red-600/20 border-red-500/50 text-red-300'
              : 'bg-neutral-800/60 border-neutral-700 text-neutral-400 hover:border-red-500/30'
          }`}
        >
          {text}
        </button>
      ))}
      {current === undefined && (
        <span className="self-center text-10px text-neutral-600">未填写</span>
      )}
    </div>
  );
};

/* ==================== 分发 ==================== */

export const FieldControl: React.FC<{
  def: FieldDef;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ def, value, onChange }) => {
  switch (def.kind) {
    case 'score':
      return (
        <ScoreInput
          value={typeof value === 'number' ? value : undefined}
          min={def.min ?? 0}
          max={def.max ?? 10}
          suffix={def.unit ? ` ${def.unit}` : ' 级'}
          onChange={onChange}
        />
      );
    case 'number':
      return <NumberField def={def} value={value} onChange={onChange} />;
    case 'choice':
      return <ChoiceField def={def} value={value} onChange={onChange} />;
    case 'multi':
      return <MultiField def={def} value={value} onChange={onChange} />;
    case 'slots':
      return <SlotEditor def={def} value={value} onChange={onChange} />;
    case 'bool':
      return <BoolField value={value} onChange={onChange} />;
    default:
      return (
        <TextField
          value={value}
          placeholder={def.placeholder}
          onChange={onChange}
        />
      );
  }
};

/** 供外部复用的预设展示：把选项数组转成 label 列表 */
export function presetLabels(
  options: PresetOption[],
  values: string[],
): string[] {
  return values.map((v) => optionLabel(options, v));
}
