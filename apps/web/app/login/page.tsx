import { AccountForm } from "../account-form";
import { pageTitle } from "../server-language";

export const generateMetadata = () => pageTitle("登录");

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <AccountForm key="login" mode="login" next={typeof next === "string" ? next : undefined} />;
}
