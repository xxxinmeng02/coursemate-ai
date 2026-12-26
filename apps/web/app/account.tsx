"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { errorText } from "./api";
import { announceAccount, onAccountChange, request, setAccount, type Account } from "./course-api";
import { useT } from "./i18n";
import { ErrorNote, Loading } from "./ui";

/** `courses_for_first_account` is a number only while nobody has registered yet. */
type Session = { user: Account | null; courses_for_first_account: number | null };
type AccountState = { user: Account | null; waitingCourses: number | null; signedIn: (user: Account) => void };

const AccountContext = createContext<AccountState>({ user: null, waitingCourses: null, signedIn: () => {} });
export const useAccount = () => useContext(AccountContext);

/** The page to return to after signing in. Only paths on this site are accepted. */
function returnPath() {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  return /^\/(?![/\\])/.test(next) ? next : "/";
}

/** Shows a page only once it is known who is using it. The API checks every request by itself. */
export function AccountGate({ children }: { children: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const isEntrance = pathname === "/login" || pathname === "/register";
  const user = session?.user ?? null;

  useEffect(() => {
    const controller = new AbortController();
    request<Session>("/auth/session", { signal: controller.signal })
      .then((data) => { setAccount(data.user); setSession(data); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(errorText(reason)); });
    return () => controller.abort();
  }, [attempt]);

  // A full reload also clears songs, answers and timers that belong to the previous person.
  useEffect(() => onAccountChange(() => window.location.reload()), []);

  useEffect(() => {
    if (!session) return;
    if (user && isEntrance) router.replace(returnPath());
    if (!user && !isEntrance) {
      const here = window.location.pathname + window.location.search;
      const page = session.courses_for_first_account === null ? "/login" : "/register";
      router.replace(here === "/" ? page : `${page}?next=${encodeURIComponent(here)}`);
    }
  }, [session, user, isEntrance, router]);

  function signedIn(account: Account) {
    setAccount(account);
    announceAccount(account);
    setSession({ user: account, courses_for_first_account: null });
  }

  if (error && !session) {
    return (
      <main className="route-error"><ErrorNote>{error}</ErrorNote>
        <button className="button secondary" type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("重试")}</button></main>
    );
  }
  if (!session || Boolean(user) === isEntrance) return <main className="route-loading"><Loading /></main>;
  return (
    <AccountContext value={{ user, waitingCourses: session.courses_for_first_account, signedIn }}>{children}</AccountContext>
  );
}

export function AccountMenu() {
  const t = useT();
  const { user } = useAccount();
  const [error, setError] = useState("");
  if (!user) return null;

  async function signOut() {
    try {
      await request("/auth/logout", { method: "POST" });
      announceAccount(null);
      // Leave the page completely, so nothing of this person stays in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  return (
    <details className="account-menu">
      <summary className="button secondary">{t("账号")}</summary>
      <div className="account-card">
        <p>{user.email}</p>
        <ErrorNote>{error}</ErrorNote>
        <button className="button primary" type="button" onClick={() => void signOut()}>{t("退出登录")}</button>
      </div>
    </details>
  );
}
