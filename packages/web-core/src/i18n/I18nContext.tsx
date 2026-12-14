import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

export type UiLanguage = 'zh' | 'en';

const LANG_STORAGE_KEY = 'arb_v4_ui_lang';

export interface I18nContextValue {
  lang: UiLanguage;
  isEn: boolean;
  t: (zh: string, en: string) => string;
  setLang: (next: UiLanguage) => void;
  toggleLanguage: () => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'zh',
  isEn: false,
  t: (zh) => zh,
  setLang: () => {},
  toggleLanguage: () => {},
});

/**
 * 中英双语上下文提供者，持久化操作员语言偏好并同步更新文档 `lang` 属性。
 */
export function I18nProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [lang, setLangState] = useState<UiLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'en' || saved === 'zh') return saved;
    } catch {
      // 忽略无存储环境
    }
    return 'zh';
  });

  const setLang = useCallback((next: UiLanguage) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // 忽略无存储环境
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
    }
  }, []);

  const toggleLanguage = useCallback(() => {
    setLang(lang === 'zh' ? 'en' : 'zh');
  }, [lang, setLang]);

  const t = useCallback(
    (zh: string, en: string): string => (lang === 'en' ? en : zh),
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      isEn: lang === 'en',
      t,
      setLang,
      toggleLanguage,
    }),
    [lang, setLang, t, toggleLanguage]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
