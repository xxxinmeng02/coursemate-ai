"use client";

import { useRouter } from "next/navigation";
import { createContext, ReactNode, useContext, useSyncExternalStore } from "react";
import { HTML_LANG, LANGUAGE_COOKIE, toLanguage, TRANSLATORS, type Language, type Values } from "./translate";

const ServerLanguage = createContext<Language>("zh");
const listeners = new Set<() => void>();

/** The language of the page itself, so every part of the browser code agrees on it. */
const pageLanguage = () => toLanguage(document.documentElement.lang);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function LanguageProvider({ language, children }: { language: Language; children: ReactNode }) {
  return <ServerLanguage value={language}>{children}</ServerLanguage>;
}

/** Use in components: the text changes at once when the student switches language. */
export function useT() {
  const server = useContext(ServerLanguage);
  return TRANSLATORS[useSyncExternalStore(subscribe, pageLanguage, () => server)];
}

/** Use in browser code outside components, such as event handlers in a store. */
export const translate = (text: string, values?: Values) => TRANSLATORS[pageLanguage()](text, values);

function setLanguage(language: Language) {
  document.cookie = `${LANGUAGE_COOKIE}=${language}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = HTML_LANG[language];
  listeners.forEach((listener) => listener());
}

/** Shows the other language in its own words, so a student who cannot read this one still finds it. */
export function LanguageSwitch() {
  const router = useRouter();
  const [other, name, label] = useT().language === "zh" ? ["en", "English", "Switch to English"] as const : ["zh", "中文", "切换到中文"] as const;
  return (
    <button className="button secondary" type="button" lang={HTML_LANG[other]} aria-label={label}
      onClick={() => { setLanguage(other); router.refresh(); /* The page title comes from the server. */ }}>{name}</button>
  );
}
