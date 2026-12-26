import { AccountForm } from "../account-form";
import { pageTitle } from "../server-language";

export const generateMetadata = () => pageTitle("注册");

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <AccountForm key="register" mode="register" next={typeof next === "string" ? next : undefined} />;
}
