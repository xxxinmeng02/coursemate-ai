import type { ReactNode } from "react";
import "./globals.css";
import { AccountGate } from "./account";
import { LanguageProvider } from "./i18n";
import { Immersive } from "./immersive/immersive";
import { serverT } from "./server-language";
import { HTML_LANG } from "./translate";

export async function generateMetadata() {
  const t = await serverT();
  return {
    title: {
      default: "CourseMate AI",
      template: "%s · CourseMate AI",
    },
    description: t("基于课程资料的学习助手：每个回答都能核对原文。"),
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { language } = await serverT();
  return (
    <html lang={HTML_LANG[language]} data-scene="spine" suppressHydrationWarning>
      <body><LanguageProvider language={language}><Immersive><AccountGate>{children}</AccountGate></Immersive></LanguageProvider></body>
    </html>
  );
}
