import { cookies, headers } from "next/headers";
import { LANGUAGE_COOKIE, toLanguage, TRANSLATORS } from "./translate";

/** The language the student chose, or the first one their browser asks for. */
export async function serverT() {
  const chosen = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  return TRANSLATORS[toLanguage(chosen ?? (await headers()).get("accept-language"))];
}

export const pageTitle = async (title: string) => ({ title: (await serverT())(title) });
