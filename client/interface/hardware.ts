// client/interface/hardware.ts
// 硬件实验室：部件、装机单与搭配校验的数据结构
//
// 字段命名与 Rust 侧保持一致：specs 的键是 snake_case，类型值见 ComponentType。

/** 部件类型（与后端 COMPONENT_TYPES 一一对应） */
export type ComponentType =
  | 'cpu'
  | 'cooler'
  | 'fan'
  | 'ram'
  | 'storage'
  | 'gpu'
  | 'psu'
  | 'motherboard'
  | 'case'
  | 'monitor'
  | 'mouse'
  | 'keyboard';

/** 主板插槽：类型 + 数量 */
export interface SlotRow {
  type: string;
  count: number;
}

/**
 * 各类型专属的「搭配条件」。
 *
 * 所有字段都可选：不同部件能提供的信息不同，缺什么就在校验时给「提示」。
 * 字段按类型分组如下（同一个键只属于一个含义，避免复用造成误读）：
 *   cpu          socket / chipsets / memory_gen / min_fan_power / power / has_igpu
 *   cooler       mounts / fan_power
 *   fan          fan_power / fan_size / fan_connector
 *   ram          ram_gen / capacity_gb / frequency_mhz
 *   storage      storage_interface / capacity_gb / power / speed_mbps
 *   gpu          power / vram_gb / vram_type / power_connector
 *   psu          wattage / efficiency / psu_form_factor / modular
 *   motherboard  form_factor / chipset / interfaces / slots
 *   case         case_form_factors / fan_slots
 *   monitor      screen_size_inch / resolution / refresh_hz / video_interfaces
 *   mouse        connection / io_interface
 *   keyboard     connection / io_interface / switch_type / layout
 */
export interface ComponentSpecs {
  // ---- CPU ----
  /** 支持的插槽，如 LGA1700 / AM5 */
  socket?: string[];
  /** 兼容的芯片组，如 B760 / Z790 */
  chipsets?: string[];
  /** 支持的内存代数：DDR4 / DDR5 */
  memory_gen?: string[];
  /** 需要的最低风扇风力（1-10 级） */
  min_fan_power?: number;
  /** 功耗（W） */
  power?: number;
  /** 是否带核显 */
  has_igpu?: boolean;

  // ---- 散热器 / 风扇 ----
  /** 卡扣类型（散热器）或多选接口（风扇共用风力打分） */
  mounts?: string[];
  /** 风力（1-10 级） */
  fan_power?: number;
  /** 风扇尺寸，如 120 mm */
  fan_size?: string;
  /** 风扇接口，如 4-pin PWM */
  fan_connector?: string;

  // ---- 内存 ----
  /** 内存代数：DDR4 / DDR5 */
  ram_gen?: string;
  /** 单条容量（GB） */
  capacity_gb?: number;
  /** 频率（MHz） */
  frequency_mhz?: number;

  // ---- 外存 ----
  /** 接口类型，如 M.2 NVMe (PCIe 4.0) */
  storage_interface?: string;
  /** 顺序读取速率（MB/s） */
  speed_mbps?: number;

  // ---- 显卡 ----
  /** 显存容量（GB） */
  vram_gb?: number;
  /** 显存类型：GDDR6 / GDDR6X / GDDR7 */
  vram_type?: string;
  /** 外接供电接口，如 8-pin ×2 */
  power_connector?: string;

  // ---- 电源 ----
  /** 额定功率（W） */
  wattage?: number;
  /** 80 PLUS 认证：白牌 / 铜牌 / 银牌 / 金牌 / 白金 / 钛金 */
  efficiency?: string;
  /** 电源尺寸：ATX（正常）/ SFX / SFX-L */
  psu_form_factor?: string;
  /** 模组类型：全模组 / 非全模组 */
  modular?: string;

  // ---- 主板 ----
  /** 主板尺寸：ITX / M-ATX / ATX / E-ATX */
  form_factor?: string;
  /** 芯片组 */
  chipset?: string;
  /** 接口类型（多选） */
  interfaces?: string[];
  /** 插槽数量与类型 */
  slots?: SlotRow[];

  // ---- 机箱 ----
  /** 可容纳的主板尺寸（多选） */
  case_form_factors?: string[];
  /** 风扇位数量 */
  fan_slots?: number;

  // ---- 显示器 ----
  /** 屏幕尺寸（英寸） */
  screen_size_inch?: number;
  /** 分辨率，如 2560×1440 */
  resolution?: string;
  /** 刷新率（Hz） */
  refresh_hz?: number;
  /** 视频接口（多选） */
  video_interfaces?: string[];

  // ---- 鼠标 / 键盘 ----
  /** 连接方式：有线 / 2.4G 无线 / 蓝牙 / 三模 */
  connection?: string;
  /** 接口：USB-A / USB-C / 无线接收器 */
  io_interface?: string;
  /** 轴体 */
  switch_type?: string;
  /** 配列 */
  layout?: string;
}

/** 一个部件 */
export interface HardwareComponent {
  id: number;
  name: string;
  brand: string;
  type: ComponentType;
  /** 性能评分 0-10 */
  performance: number;
  /** 价格（元），支持两位小数 */
  price: number;
  note: string;
  specs: ComponentSpecs;
  created_at: string;
  updated_at: string;
}

/** 新建 / 更新部件的入参 */
export interface ComponentInput {
  id?: number | null;
  name: string;
  brand: string;
  type: ComponentType;
  performance: number;
  price: number;
  note: string;
  specs: ComponentSpecs;
}

/** 一张装机单 */
export interface HardwareBuild {
  id: number;
  name: string;
  note: string;
  motherboard_id: number;
  created_at: string;
  updated_at: string;
}

/** 新建 / 更新装机单的入参 */
export interface BuildInput {
  id?: number | null;
  name: string;
  note: string;
  motherboard_id: number;
}

/** 槽位信息：limit 为 null 表示主板 / 机箱没有声明上限 */
export interface SlotInfo {
  type: ComponentType;
  label: string;
  limit: number | null;
  unit: string;
}

/** 一条搭配结论 */
export interface BuildWarning {
  level: 'incompatible' | 'notice';
  message: string;
  category: ComponentType | string;
}

export interface BuildTotals {
  /** 部件价格之和（元） */
  price: number;
  performance: number;
  /** 已填写功耗的部件之和（W） */
  power: number;
}

/** 装机单里的一条部件记录；同一部件可以重复加入 */
export interface BuildItem {
  /** hardware_build_items.id */
  id: number;
  component: HardwareComponent;
}

/** 装机单详情 */
export interface BuildDetail {
  build: HardwareBuild;
  motherboard: HardwareComponent;
  /** 除主板外的部件（同一部件可以出现多次） */
  items: BuildItem[];
  slots: SlotInfo[];
  warnings: BuildWarning[];
  totals: BuildTotals;
}

/** 装机单列表项 */
export interface BuildSummary extends HardwareBuild {
  motherboard_name: string;
  item_count: number;
  /** 部件价格之和（元） */
  total_price: number;
  total_performance: number;
  total_power: number;
  warning_count: number;
  incompatible_count: number;
}
