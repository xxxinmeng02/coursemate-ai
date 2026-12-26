import { EN } from "./en";

export type Language = "zh" | "en";
export type Values = Record<string, string | number | null | undefined>;
/** Turns the Chinese text in the code into the student's language. */
export type Translate = { (text: string, values?: Values): string; language: Language };

export const LANGUAGE_COOKIE = "coursemate.lang";
export const HTML_LANG = { zh: "zh-CN", en: "en" } as const;

export const toLanguage = (tag?: string | null): Language => /^zh\b/i.test(tag ?? "") ? "zh" : "en";

/** `{n}` is replaced by a value, and `{n|day|days}` picks a word by whether that value is 1. */
function fill(text: string, values: Values) {
  return text.replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, name, one, many) =>
    one === undefined ? String(values[name] ?? "") : Number(values[name]) === 1 ? one : many);
}

function translator(language: Language): Translate {
  // Text without a translation stays Chinese; app/i18n.test.mjs lists such text.
  return Object.assign((text: string, values: Values = {}) =>
    fill(language === "en" && Object.hasOwn(EN, text) ? EN[text] : text, values), { language });
}

export const TRANSLATORS: Record<Language, Translate> = { zh: translator("zh"), en: translator("en") };
