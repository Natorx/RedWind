// client/config/hardware.config.ts
// 硬件实验室：部件类型元数据、固定选项（预设）与表单字段定义
//
// 设计要点：
// 1. 固定选项只在前端维护，值本身是可读文本（LGA1700 / B760 / ATX…），
//    后端做归一化比较，因此提示信息可以直接展示这些值。
// 2. 所有「单选 / 数字」字段都允许自由输入（界面用 datalist）；
//    多选字段在预设之外也支持自定义追加。
// 3. 字段按类型集中定义，表单与卡片摘要共用一份，避免两处漂移。

import type {
  ComponentSpecs,
  ComponentType,
  HardwareComponent,
} from '../interface/hardware';

export interface PresetOption {
  value: string | number;
  label: string;
}

export interface TypeMeta {
  label: string;
  icon: string;
  unit: string;
  /** 无专属条件时给用户的说明 */
  hint?: string;
}

/** 类型元数据（顺序与后端 COMPONENT_TYPES 一致） */
export const COMPONENT_TYPES: ComponentType[] = [
  'cpu',
  'cooler',
  'fan',
  'ram',
  'storage',
  'gpu',
  'psu',
  'motherboard',
  'case',
  'monitor',
  'mouse',
  'keyboard',
];

export const TYPE_META: Record<ComponentType, TypeMeta> = {
  cpu: { label: 'CPU', icon: '🧠', unit: '颗' },
  cooler: { label: '散热器', icon: '❄️', unit: '个' },
  fan: { label: '风扇', icon: '🌀', unit: '个' },
  ram: { label: '内存', icon: '🧮', unit: '条' },
  storage: { label: '外存', icon: '💾', unit: '块' },
  gpu: { label: '显卡', icon: '🎮', unit: '张' },
  psu: { label: '电源', icon: '🔌', unit: '个' },
  motherboard: { label: '主板', icon: '🧩', unit: '块' },
  case: { label: '机箱', icon: '📦', unit: '个' },
  monitor: { label: '显示器', icon: '🖥️', unit: '台' },
  mouse: { label: '鼠标', icon: '🖱️', unit: '个' },
  keyboard: { label: '键盘', icon: '⌨️', unit: '把' },
};

export const TYPE_LABEL: Record<ComponentType, string> = COMPONENT_TYPES.reduce(
  (acc, type) => {
    acc[type] = TYPE_META[type].label;
    return acc;
  },
  {} as Record<ComponentType, string>,
);

// ==================== 固定选项 ====================

/** 主板尺寸：机箱也复用这一份（值必须一致，后端按它判断层级） */
export const BOARD_SIZES: PresetOption[] = [
  { value: 'ITX', label: '17×17 (ITX)' },
  { value: 'M-ATX', label: '24.4×24.4 (M-ATX)' },
  { value: 'ATX', label: '30.5×24.4 (ATX)' },
  { value: 'E-ATX', label: '30.5×27.7 (E-ATX)' },
];

/** CPU / 散热器共用的插槽与扣具 */
export const CPU_SOCKETS: PresetOption[] = [
  { value: 'LGA1700', label: 'LGA1700（Intel 12/13/14 代）' },
  { value: 'LGA1851', label: 'LGA1851（Core Ultra 200S）' },
  { value: 'LGA1200', label: 'LGA1200（Intel 10/11 代）' },
  { value: 'AM4', label: 'AM4（Ryzen 5000 及更早）' },
  { value: 'AM5', label: 'AM5（Ryzen 7000/9000）' },
];

export const CHIPSETS: PresetOption[] = [
  'H610',
  'B660',
  'B760',
  'Z690',
  'Z790',
  'B860',
  'Z890',
  'A520',
  'B550',
  'X570',
  'A620',
  'B650',
  'B650E',
  'X670',
  'X670E',
  'X870',
  'X870E',
].map((value) => ({ value, label: value }));

export const MEMORY_GENERATIONS: PresetOption[] = [
  { value: 'DDR4', label: 'DDR4' },
  { value: 'DDR5', label: 'DDR5' },
];

/** 主板接口类型 */
export const BOARD_INTERFACES: PresetOption[] = [
  { value: 'M.2 NVMe', label: 'M.2 NVMe' },
  { value: 'M.2 SATA', label: 'M.2 SATA' },
  { value: 'SATA 3.0', label: 'SATA 3.0' },
  { value: 'U.2', label: 'U.2' },
  { value: 'PCIe 5.0', label: 'PCIe 5.0' },
  { value: 'USB 3.2', label: 'USB 3.2' },
  { value: 'USB4 / 雷电', label: 'USB4 / 雷电' },
  { value: 'HDMI 2.1', label: 'HDMI 2.1' },
  { value: 'DP 1.4', label: 'DP 1.4' },
  { value: '2.5G 网口', label: '2.5G 网口' },
  { value: 'Wi-Fi 7', label: 'Wi-Fi 7' },
  { value: '蓝牙 5.4', label: '蓝牙 5.4' },
  { value: '3.5mm 音频', label: '3.5mm 音频' },
];

/** 主板插槽类型 */
export const SLOT_TYPES: PresetOption[] = [
  { value: 'DDR5 内存插槽', label: 'DDR5 内存插槽' },
  { value: 'DDR4 内存插槽', label: 'DDR4 内存插槽' },
  { value: 'M.2 插槽', label: 'M.2 插槽' },
  { value: 'SATA 接口', label: 'SATA 接口' },
  { value: 'U.2 接口', label: 'U.2 接口' },
  { value: 'PCIe x16 插槽', label: 'PCIe x16 插槽' },
  { value: 'PCIe x4 插槽', label: 'PCIe x4 插槽' },
  { value: 'PCIe x1 插槽', label: 'PCIe x1 插槽' },
  { value: '风扇接口', label: '风扇接口' },
  { value: 'USB 2.0 针脚', label: 'USB 2.0 针脚' },
  { value: 'USB 3.0 针脚', label: 'USB 3.0 针脚' },
];

export const STORAGE_INTERFACES: PresetOption[] = [
  { value: 'M.2 NVMe (PCIe 3.0)', label: 'M.2 NVMe (PCIe 3.0)' },
  { value: 'M.2 NVMe (PCIe 4.0)', label: 'M.2 NVMe (PCIe 4.0)' },
  { value: 'M.2 NVMe (PCIe 5.0)', label: 'M.2 NVMe (PCIe 5.0)' },
  { value: 'M.2 SATA', label: 'M.2 SATA' },
  { value: 'SATA 3.0', label: 'SATA 3.0' },
  { value: 'U.2', label: 'U.2' },
  { value: 'USB 3.2 (外接)', label: 'USB 3.2 (外接)' },
];

export const FAN_CONNECTORS: PresetOption[] = [
  { value: '4-pin PWM', label: '4-pin PWM' },
  { value: '3-pin DC', label: '3-pin DC' },
  { value: '2-pin', label: '2-pin' },
];

export const FAN_SIZES: PresetOption[] = [
  { value: '80 mm', label: '80 mm' },
  { value: '92 mm', label: '92 mm' },
  { value: '120 mm', label: '120 mm' },
  { value: '140 mm', label: '140 mm' },
  { value: '200 mm', label: '200 mm' },
];

export const RAM_CAPACITIES: PresetOption[] = [8, 16, 32, 48, 64, 96, 128].map(
  (value) => ({ value, label: `${value} GB` }),
);

export const RAM_FREQUENCIES: PresetOption[] = [
  2400, 2666, 3200, 3600, 4800, 5600, 6000, 6400, 7200, 8000,
].map((value) => ({ value, label: `${value} MHz` }));

export const STORAGE_CAPACITIES: PresetOption[] = [
  { value: 256, label: '256 GB' },
  { value: 512, label: '512 GB' },
  { value: 1024, label: '1 TB' },
  { value: 2048, label: '2 TB' },
  { value: 4096, label: '4 TB' },
  { value: 8192, label: '8 TB' },
];

export const STORAGE_SPEEDS: PresetOption[] = [
  500, 550, 3500, 5000, 7000, 12000,
].map((value) => ({ value, label: `${value} MB/s` }));

/** 显卡显存容量（GB） */
export const VRAM_CAPACITIES: PresetOption[] = [
  4, 6, 8, 10, 12, 16, 20, 24, 32, 48,
].map((value) => ({ value, label: `${value} GB` }));

/** 显卡显存类型 */
export const VRAM_TYPES: PresetOption[] = [
  { value: 'GDDR6', label: 'GDDR6' },
  { value: 'GDDR6X', label: 'GDDR6X' },
  { value: 'GDDR7', label: 'GDDR7' },
];

/** 显卡外接供电接口（数量已写进选项，选不到可自由输入） */
export const GPU_POWER_CONNECTORS: PresetOption[] = [
  { value: '无外接供电', label: '无外接供电' },
  { value: '6-pin ×1', label: '6-pin ×1' },
  { value: '8-pin ×1', label: '8-pin ×1' },
  { value: '8-pin ×2', label: '8-pin ×2' },
  { value: '8-pin ×3', label: '8-pin ×3' },
  { value: '12VHPWR (16-pin)', label: '12VHPWR (16-pin)' },
  { value: '12V-2x6', label: '12V-2x6' },
];

/** 电源 80 PLUS 认证（可选） */
export const PSU_EFFICIENCIES: PresetOption[] = [
  { value: '白牌', label: '白牌（80 PLUS）' },
  { value: '铜牌', label: '铜牌（80 PLUS Bronze）' },
  { value: '银牌', label: '银牌（80 PLUS Silver）' },
  { value: '金牌', label: '金牌（80 PLUS Gold）' },
  { value: '白金', label: '白金（80 PLUS Platinum）' },
  { value: '钛金', label: '钛金（80 PLUS Titanium）' },
];

/** 电源尺寸 */
export const PSU_FORM_FACTORS: PresetOption[] = [
  { value: 'ATX（正常）', label: 'ATX（正常）' },
  { value: 'SFX', label: 'SFX' },
  { value: 'SFX-L', label: 'SFX-L' },
];

/** 模组类型 */
export const MODULAR_TYPES: PresetOption[] = [
  { value: '全模组', label: '全模组' },
  { value: '非全模组', label: '非全模组' },
];

export const SCREEN_SIZES: PresetOption[] = [21.5, 24, 27, 32, 34, 49].map(
  (value) => ({ value, label: `${value} 英寸` }),
);

export const RESOLUTIONS: PresetOption[] = [
  { value: '1920×1080', label: '1920×1080 (FHD)' },
  { value: '2560×1440', label: '2560×1440 (2K)' },
  { value: '3440×1440', label: '3440×1440 (带鱼屏)' },
  { value: '3840×2160', label: '3840×2160 (4K)' },
  { value: '5120×1440', label: '5120×1440 (超宽)' },
];

export const REFRESH_RATES: PresetOption[] = [
  60, 75, 120, 144, 165, 240, 360,
].map((value) => ({ value, label: `${value} Hz` }));

export const VIDEO_INTERFACES: PresetOption[] = [
  { value: 'HDMI 2.0', label: 'HDMI 2.0' },
  { value: 'HDMI 2.1', label: 'HDMI 2.1' },
  { value: 'DP 1.4', label: 'DP 1.4' },
  { value: 'DP 2.1', label: 'DP 2.1' },
  { value: 'USB-C', label: 'USB-C' },
];

export const CONNECTIONS: PresetOption[] = [
  { value: '有线', label: '有线' },
  { value: '2.4G 无线', label: '2.4G 无线' },
  { value: '蓝牙', label: '蓝牙' },
  { value: '三模', label: '三模（有线 / 2.4G / 蓝牙）' },
];

export const IO_INTERFACES: PresetOption[] = [
  { value: 'USB-A', label: 'USB-A' },
  { value: 'USB-C', label: 'USB-C' },
  { value: '无线接收器', label: '无线接收器' },
];

export const SWITCH_TYPES: PresetOption[] = [
  { value: '机械-红轴', label: '机械-红轴' },
  { value: '机械-茶轴', label: '机械-茶轴' },
  { value: '机械-青轴', label: '机械-青轴' },
  { value: '磁轴', label: '磁轴' },
  { value: '薄膜', label: '薄膜' },
  { value: '静电容', label: '静电容' },
];

export const KEYBOARD_LAYOUTS: PresetOption[] = [
  { value: '60%', label: '60%' },
  { value: '65%', label: '65%' },
  { value: '75%', label: '75%' },
  { value: '87 (TKL)', label: '87 (TKL)' },
  { value: '98', label: '98' },
  { value: '104 (全尺寸)', label: '104 (全尺寸)' },
];

// ==================== 表单字段 ====================

export type FieldKind =
  | 'text'
  | 'number'
  | 'choice'
  | 'multi'
  | 'slots'
  | 'bool'
  | 'score';

export interface FieldDef {
  key: keyof ComponentSpecs;
  label: string;
  kind: FieldKind;
  /** 固定选项；choice / number 用 datalist，multi 用可选标签 */
  options?: PresetOption[];
  unit?: string;
  min?: number;
  max?: number;
  hint?: string;
  placeholder?: string;
}

export const TYPE_FIELDS: Record<ComponentType, FieldDef[]> = {
  cpu: [
    {
      key: 'socket',
      label: '插槽',
      kind: 'multi',
      options: CPU_SOCKETS,
      hint: '可多选',
    },
    {
      key: 'chipsets',
      label: '兼容芯片组',
      kind: 'multi',
      options: CHIPSETS,
      hint: '可多选',
    },
    {
      key: 'memory_gen',
      label: '内存代数',
      kind: 'multi',
      options: MEMORY_GENERATIONS,
    },
    {
      key: 'min_fan_power',
      label: '所需风扇最低风力',
      kind: 'score',
      min: 1,
      max: 10,
      hint: '与散热器的「风力」比较',
    },
    {
      key: 'power',
      label: '功耗',
      kind: 'number',
      unit: 'W',
      min: 0,
      max: 1000,
    },
    { key: 'has_igpu', label: '是否带核显', kind: 'bool' },
  ],
  cooler: [
    {
      key: 'mounts',
      label: '卡扣类型',
      kind: 'multi',
      options: CPU_SOCKETS,
      hint: '可多选',
    },
    { key: 'fan_power', label: '风力', kind: 'score', min: 1, max: 10 },
  ],
  fan: [
    { key: 'fan_power', label: '风力', kind: 'score', min: 1, max: 10 },
    { key: 'fan_size', label: '尺寸', kind: 'choice', options: FAN_SIZES },
    {
      key: 'fan_connector',
      label: '接口',
      kind: 'choice',
      options: FAN_CONNECTORS,
    },
  ],
  ram: [
    {
      key: 'ram_gen',
      label: '代数',
      kind: 'choice',
      options: MEMORY_GENERATIONS,
    },
    {
      key: 'capacity_gb',
      label: '容量',
      kind: 'number',
      unit: 'GB',
      min: 1,
      options: RAM_CAPACITIES,
    },
    {
      key: 'frequency_mhz',
      label: '频率',
      kind: 'number',
      unit: 'MHz',
      min: 0,
      options: RAM_FREQUENCIES,
    },
  ],
  storage: [
    {
      key: 'storage_interface',
      label: '接口类型',
      kind: 'choice',
      options: STORAGE_INTERFACES,
    },
    {
      key: 'capacity_gb',
      label: '容量',
      kind: 'number',
      unit: 'GB',
      min: 1,
      options: STORAGE_CAPACITIES,
    },
    {
      key: 'speed_mbps',
      label: '速率',
      kind: 'number',
      unit: 'MB/s',
      min: 0,
      options: STORAGE_SPEEDS,
    },
    {
      key: 'power',
      label: '功耗',
      kind: 'number',
      unit: 'W',
      min: 0,
      max: 100,
    },
  ],
  gpu: [
    {
      key: 'power',
      label: '功耗',
      kind: 'number',
      unit: 'W',
      min: 0,
      max: 1000,
    },
    {
      key: 'vram_gb',
      label: '显存容量',
      kind: 'number',
      unit: 'GB',
      min: 0,
      options: VRAM_CAPACITIES,
    },
    {
      key: 'vram_type',
      label: '显存类型',
      kind: 'choice',
      options: VRAM_TYPES,
    },
    {
      key: 'power_connector',
      label: '供电接口',
      kind: 'choice',
      options: GPU_POWER_CONNECTORS,
      hint: '外接供电',
    },
  ],
  psu: [
    {
      key: 'wattage',
      label: '瓦数',
      kind: 'number',
      unit: 'W',
      min: 0,
      max: 5000,
      placeholder: '如 750',
    },
    {
      key: 'efficiency',
      label: '80 PLUS 认证',
      kind: 'choice',
      options: PSU_EFFICIENCIES,
      hint: '可选',
    },
    {
      key: 'psu_form_factor',
      label: '尺寸',
      kind: 'choice',
      options: PSU_FORM_FACTORS,
    },
    {
      key: 'modular',
      label: '模组类型',
      kind: 'choice',
      options: MODULAR_TYPES,
    },
  ],
  motherboard: [
    {
      key: 'form_factor',
      label: '主板尺寸',
      kind: 'choice',
      options: BOARD_SIZES,
    },
    {
      key: 'chipset',
      label: '芯片组',
      kind: 'choice',
      options: CHIPSETS,
      hint: '决定可使用的 CPU',
    },
    {
      key: 'interfaces',
      label: '接口类型',
      kind: 'multi',
      options: BOARD_INTERFACES,
      hint: '可多选',
    },
    {
      key: 'slots',
      label: '插槽数量和类型',
      kind: 'slots',
      hint: '装机单的槽位上限由这里推导',
    },
  ],
  case: [
    {
      key: 'case_form_factors',
      label: '可容纳尺寸',
      kind: 'multi',
      options: BOARD_SIZES,
      hint: '可多选',
    },
    {
      key: 'fan_slots',
      label: '风扇位数量',
      kind: 'number',
      unit: '个',
      min: 0,
      max: 20,
    },
  ],
  monitor: [
    {
      key: 'screen_size_inch',
      label: '尺寸',
      kind: 'number',
      unit: '英寸',
      min: 1,
      options: SCREEN_SIZES,
    },
    {
      key: 'resolution',
      label: '分辨率',
      kind: 'choice',
      options: RESOLUTIONS,
    },
    {
      key: 'refresh_hz',
      label: '刷新率',
      kind: 'number',
      unit: 'Hz',
      min: 0,
      options: REFRESH_RATES,
    },
    {
      key: 'video_interfaces',
      label: '接口',
      kind: 'multi',
      options: VIDEO_INTERFACES,
    },
  ],
  mouse: [
    {
      key: 'connection',
      label: '连接方式',
      kind: 'choice',
      options: CONNECTIONS,
    },
    {
      key: 'io_interface',
      label: '接口',
      kind: 'choice',
      options: IO_INTERFACES,
    },
  ],
  keyboard: [
    {
      key: 'connection',
      label: '连接方式',
      kind: 'choice',
      options: CONNECTIONS,
    },
    {
      key: 'io_interface',
      label: '接口',
      kind: 'choice',
      options: IO_INTERFACES,
    },
    {
      key: 'switch_type',
      label: '轴体',
      kind: 'choice',
      options: SWITCH_TYPES,
    },
    { key: 'layout', label: '配列', kind: 'choice', options: KEYBOARD_LAYOUTS },
  ],
};

// ==================== 展示辅助 ====================

/** 在预设里查显示名；找不到时原样返回（支持自由输入的值） */
export function optionLabel(
  options: PresetOption[] | undefined,
  value: string | number,
): string {
  if (!options) return String(value);
  const hit = options.find((opt) =>
    typeof opt.value === 'number' || typeof value === 'number'
      ? Number(opt.value) === Number(value)
      : String(opt.value) === String(value),
  );
  return hit ? hit.label : String(value);
}

/** 把单字段的值格式化成展示文本 */
export function formatFieldValue(def: FieldDef, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  switch (def.kind) {
    case 'bool':
      return value ? '是' : '否';
    case 'multi':
      return Array.isArray(value)
        ? value.map((v) => optionLabel(def.options, String(v))).join(' / ')
        : String(value);
    case 'slots':
      return Array.isArray(value)
        ? (value as { type: string; count: number }[])
            .map((row) => `${row.type} ×${row.count}`)
            .join('，')
        : '';
    case 'number': {
      const text = optionLabel(def.options, Number(value));
      return text === String(value) && def.unit ? `${text} ${def.unit}` : text;
    }
    case 'score': {
      const text = optionLabel(def.options, Number(value));
      return text === String(value) ? `${text} ${def.unit ?? '级'}` : text;
    }
    default:
      return optionLabel(def.options, value as string);
  }
}

/** 卡片摘要：类型对应的非空条件 */
export function describeSpecs(
  component: HardwareComponent,
): { label: string; text: string }[] {
  const defs = TYPE_FIELDS[component.type] ?? [];
  const out: { label: string; text: string }[] = [];
  for (const def of defs) {
    const text = formatFieldValue(def, component.specs[def.key]);
    if (text) out.push({ label: def.label, text });
  }
  return out;
}

/** 金额展示：¥1,299 / ¥1,299.5 / ¥1,299.99 */
export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return '—';
  return `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

/** 分数色：0-3 低、4-6 中、7-10 高 */
export function scoreColor(score: number): string {
  if (score >= 7) return 'bg-red-500';
  if (score >= 4) return 'bg-amber-500';
  return 'bg-neutral-500';
}

/** 类型对应的浅色徽标样式 */
export function typeBadgeClass(type: ComponentType): string {
  const map: Record<ComponentType, string> = {
    cpu: 'bg-sky-500/15 text-sky-300',
    cooler: 'bg-cyan-500/15 text-cyan-300',
    fan: 'bg-teal-500/15 text-teal-300',
    ram: 'bg-violet-500/15 text-violet-300',
    storage: 'bg-emerald-500/15 text-emerald-300',
    gpu: 'bg-rose-500/15 text-rose-300',
    psu: 'bg-yellow-500/15 text-yellow-300',
    motherboard: 'bg-amber-500/15 text-amber-300',
    case: 'bg-orange-500/15 text-orange-300',
    monitor: 'bg-indigo-500/15 text-indigo-300',
    mouse: 'bg-fuchsia-500/15 text-fuchsia-300',
    keyboard: 'bg-lime-500/15 text-lime-300',
  };
  return map[type];
}
