// client/pages/Quotes.tsx
// 打字练习（Quotes）
//
// 交互：
//   1. 在输入框里写一句 Quote，按下 Enter 调用百度翻译；
//   2. 译文从右侧抽屉滑出，可直接修改；在译文框里按 Enter 保存；
//   3. 已保存的 Quotes 收在右上角按钮打开的右侧抽屉里，可编辑 / 删除。
//
// 本页只做 UI 编排，翻译与存储仍走已有的 translate_text / *_quote 命令。

import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import PageBox from '../components/PageBox';
import Drawer from '../components/Drawer';
import { useMsg } from '../components/Msg';
import type { Quote, TranslationResult } from '../interface/typing';

const DRAWER_WIDTH = 'w-[92vw] md:w-[520px]';

const Quotes: React.FC = () => {
  const { showMsg } = useMsg();
  const showMsgRef = useRef(showMsg);
  showMsgRef.current = showMsg;

  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);

  // 当前草稿
  const [content, setContent] = useState('');
  const [translation, setTranslation] = useState('');
  const [translationFor, setTranslationFor] = useState('');
  const [translated, setTranslated] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [saving, setSaving] = useState(false);
  /** null 表示新建；数字表示正在编辑哪一条 */
  const [editingId, setEditingId] = useState<number | null>(null);
  const [translateError, setTranslateError] = useState('');
  const [configOk, setConfigOk] = useState<boolean | null>(null);

  // 右侧抽屉
  const [translationOpen, setTranslationOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  const quoteRef = useRef<HTMLTextAreaElement>(null);
  const translationRef = useRef<HTMLTextAreaElement>(null);
  /** 翻译请求序号：关闭抽屉 / 切换编辑后丢弃在途结果 */
  const translateSeq = useRef(0);

  /** 原文是否已经改过、导致译文过期 */
  const stale = translationFor !== content.trim();

  const loadQuotes = useCallback(async () => {
    try {
      const list = await invoke<Quote[]>('get_all_quotes');
      setQuotes(list);
    } catch (e) {
      showMsgRef.current('加载 Quotes 失败：' + String(e), 'error', 4000);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuotes();
    invoke<boolean>('translate_config_status')
      .then(setConfigOk)
      .catch(() => setConfigOk(null));
  }, [loadQuotes]);

  useEffect(() => {
    quoteRef.current?.focus();
  }, []);

  /** 关闭译文抽屉（保留输入框里的原文，方便修改后再次 Enter） */
  const closeTranslation = () => {
    translateSeq.current += 1;
    setTranslationOpen(false);
    setTranslation('');
    setTranslationFor('');
    setTranslated(false);
    setEditingId(null);
    setTranslateError('');
    setTranslating(false);
    setTimeout(() => quoteRef.current?.focus(), 0);
  };

  /** 保存成功后清空草稿 */
  const clearDraft = () => {
    setContent('');
    closeTranslation();
  };

  /** 调用百度翻译，译文抽屉立即展开，结果回来后可编辑 */
  const translate = async () => {
    const text = content.trim();
    if (!text) {
      showMsgRef.current('请先输入 Quote', 'error', 2500);
      return;
    }

    const seq = ++translateSeq.current;
    setTranslating(true);
    setTranslateError('');
    setTranslated(false);
    setTranslationFor(text);
    setTranslationOpen(true);
    setListOpen(false);

    try {
      const result = await invoke<TranslationResult>('translate_text', {
        text,
        from: null,
        to: null,
      });
      if (seq !== translateSeq.current) return;
      setTranslation(result.target);
      setTranslated(true);
      setTimeout(() => translationRef.current?.focus(), 0);
    } catch (e) {
      if (seq !== translateSeq.current) return;
      setTranslateError(String(e));
      setTranslated(true);
      // 保留已有译文，避免重新翻译失败时把用户改过的内容清掉
      showMsgRef.current('翻译失败，可手动填写译文后保存', 'error', 4000);
      setTimeout(() => translationRef.current?.focus(), 0);
    } finally {
      if (seq === translateSeq.current) setTranslating(false);
    }
  };

  /** 保存（新建或更新） */
  const save = async () => {
    const text = content.trim();
    if (!text) return;
    if (translating || saving || !translated || stale) return;

    setSaving(true);
    try {
      if (editingId !== null) {
        await invoke<Quote>('update_quote', {
          id: editingId,
          content: text,
          translation: translation.trim(),
        });
        showMsgRef.current('Quote 已更新', 'success', 2000);
      } else {
        await invoke<Quote>('add_quote', {
          content: text,
          translation: translation.trim(),
        });
        showMsgRef.current('Quote 已保存', 'success', 2000);
      }
      await loadQuotes();
      clearDraft();
    } catch (e) {
      showMsgRef.current('保存失败：' + String(e), 'error', 4000);
    } finally {
      setSaving(false);
    }
  };

  /** 输入框回车：开始翻译 */
  const handleQuoteKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (translating || saving) return;
    void translate();
  };

  /** 译文框回车：直接保存；Shift+Enter 换行 */
  const handleTranslationKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      void save();
    }
  };

  const startEdit = (quote: Quote) => {
    translateSeq.current += 1;
    setEditingId(quote.id);
    setContent(quote.content);
    setTranslation(quote.translation);
    setTranslationFor(quote.content);
    setTranslated(true);
    setTranslating(false);
    setTranslateError('');
    setListOpen(false);
    setTranslationOpen(true);
    setTimeout(() => translationRef.current?.focus(), 0);
  };

  const remove = async (quote: Quote) => {
    if (!window.confirm('确定删除这条 Quote？')) return;
    try {
      await invoke('delete_quote', { id: quote.id });
      if (editingId === quote.id) closeTranslation();
      await loadQuotes();
      showMsgRef.current('Quote 已删除', 'success', 2000);
    } catch (e) {
      showMsgRef.current('删除失败：' + String(e), 'error', 4000);
    }
  };

  return (
    <PageBox>
      <div className="mx-auto max-w-3xl p-6">
        {/* ---- 顶部 ---- */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-700 text-white">Quotes</h1>
            <p className="mt-1 text-xs text-neutral-500">
              收集喜欢的句子，自动翻译后保存。
            </p>
          </div>

          {/* 右上角：已保存 Quotes */}
          <button
            type="button"
            className="cursor-pointer rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 transition-colors hover:bg-red-500/20"
            onClick={() => setListOpen(true)}
          >
            已保存 Quotes
            <span className="ml-2 rounded-full bg-black/20 px-1.5 py-0.5 text-10px">
              {quotes.length}
            </span>
          </button>
        </header>

        {configOk === false && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
            百度翻译未配置，自动翻译会失败；请在 .env 中设置 BAIDU_TRANS_APPID /
            BAIDU_TRANS_KEY。
          </div>
        )}

        {/* ---- 输入 ---- */}
        <div className="mt-10 rounded-2xl border border-red-500/20 bg-neutral-900/50 p-6">
          <textarea
            ref={quoteRef}
            rows={3}
            className="w-full resize-none bg-transparent text-lg leading-8 text-neutral-100 placeholder-neutral-600 outline-none"
            placeholder="按下 Enter 继续"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={handleQuoteKeyDown}
          />
        </div>
      </div>

      {/* ---- 译文抽屉（右侧） ---- */}
      <Drawer
        isOpen={translationOpen}
        onClose={closeTranslation}
        title={editingId !== null ? '编辑 Quote' : '译文'}
        position="right"
        width={DRAWER_WIDTH}
        showCloseButton={false}
      >
        <div className="flex min-h-full flex-col gap-3">
          <p className="rounded-lg bg-neutral-900/60 px-3 py-2 text-xs leading-5 whitespace-pre-wrap break-words text-neutral-400">
            {translationFor}
          </p>

          {translating && <p className="text-xs text-neutral-500">翻译中…</p>}
          {translateError && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {translateError}
            </div>
          )}
          {stale && (
            <div className="text-10px text-amber-300">
              原文已修改，请重新翻译后再保存。
            </div>
          )}

          <textarea
            ref={translationRef}
            rows={5}
            className="min-h-40 w-full flex-1 resize-none rounded-lg border border-neutral-700 bg-neutral-900/70 px-3 py-3 text-sm leading-6 text-neutral-200 placeholder-neutral-600 outline-none transition-colors focus:border-red-500/60"
            placeholder={translating ? '翻译中…' : '译文可编辑，按 Enter 保存'}
            value={translation}
            disabled={translating}
            onChange={(e) => setTranslation(e.target.value)}
            onKeyDown={handleTranslationKeyDown}
          />

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
            <span className="text-10px text-neutral-600">
              Enter 保存 · Shift+Enter 换行
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="cursor-pointer rounded-lg bg-neutral-800 px-3 py-2 text-xs text-neutral-400 transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={saving}
                onClick={closeTranslation}
              >
                取消
              </button>
              <button
                type="button"
                className="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-xs text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={saving || translating || stale}
                onClick={() => void save()}
              >
                {saving ? '保存中…' : editingId !== null ? '保存修改' : '保存'}
              </button>
            </div>
          </div>
        </div>
      </Drawer>

      {/* ---- 已保存列表抽屉（右侧） ---- */}
      <Drawer
        isOpen={listOpen}
        onClose={() => setListOpen(false)}
        title="已保存的 Quotes"
        position="right"
        width={DRAWER_WIDTH}
        showCloseButton={false}
      >
        <div className="flex min-h-full flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-10px text-neutral-500">
              {quotes.length} 条
            </span>
            <button
              type="button"
              className="cursor-pointer rounded-md px-2 py-1 text-10px text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
              onClick={() => setListOpen(false)}
            >
              关闭
            </button>
          </div>

          {loading ? (
            <p className="py-10 text-center text-xs text-neutral-500">
              加载中…
            </p>
          ) : quotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-700 px-4 py-12 text-center">
              <p className="text-sm text-neutral-400">还没有保存的 Quote</p>
              <p className="mt-1 text-xs text-neutral-600">
                关闭抽屉，在输入框里写一句，按 Enter 开始翻译。
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {quotes.map((quote) => (
                <li
                  key={quote.id}
                  className="rounded-xl border border-neutral-800 bg-neutral-900/45 p-3 transition-colors hover:border-red-500/25"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-100">
                      “{quote.content}”
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="cursor-pointer rounded-md px-2 py-1 text-10px text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-200"
                        onClick={() => startEdit(quote)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="cursor-pointer rounded-md px-2 py-1 text-10px text-neutral-500 transition-colors hover:bg-red-500/10 hover:text-red-300"
                        onClick={() => void remove(quote)}
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  <p
                    className={`mt-1.5 whitespace-pre-wrap break-words text-xs leading-5 ${
                      quote.translation
                        ? 'text-neutral-400'
                        : 'text-neutral-600'
                    }`}
                  >
                    {quote.translation || '未填写译文'}
                  </p>

                  <p className="mt-1.5 text-10px text-neutral-600">
                    {quote.created_at}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Drawer>
    </PageBox>
  );
};

export default Quotes;
