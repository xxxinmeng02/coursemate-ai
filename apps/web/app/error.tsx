"use client";

import { useT } from "./i18n";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useT();
  return (
    <main className="route-error">
      <span className="state-icon error-icon">!</span>
      <h1>{t("页面出错了")}</h1>
      <p>{t("可以重试一次。如果还是不行，请刷新页面。")}</p>
      <button className="button primary" type="button" onClick={reset}>{t("重试")}</button>
    </main>
  );
}