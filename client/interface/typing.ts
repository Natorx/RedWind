// client/interface/typing.ts
// 打字练习（Quotes）的数据结构

/** 一条 Quote：原文 + 可编辑的译文 */
export interface Quote {
  id: number;
  /** 原文 */
  content: string;
  /** 译文（可为空） */
  translation: string;
  created_at: string;
  updated_at: string;
}

/** 百度翻译结果 */
export interface TranslationResult {
  source: string;
  target: string;
  to_lang: string;
}
