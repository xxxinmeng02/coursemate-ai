import type { Metadata } from "next";
import { AccountForm } from "../account-form";

export const metadata: Metadata = { title: "登录" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <AccountForm key="login" mode="login" next={typeof next === "string" ? next : undefined} />;
}
