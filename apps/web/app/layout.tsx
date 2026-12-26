import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AccountGate } from "./account";
import { Immersive } from "./immersive/immersive";

export const metadata: Metadata = {
  title: {
    default: "CourseMate AI",
    template: "%s · CourseMate AI",
  },
  description: "基于课程资料的学习助手：每个回答都能核对原文。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-scene="spine" suppressHydrationWarning>
      <body><Immersive><AccountGate>{children}</AccountGate></Immersive></body>
    </html>
  );
}
