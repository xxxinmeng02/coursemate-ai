import { pageTitle } from "../server-language";
import Console from "./console";

export const generateMetadata = () => pageTitle("评测后台");

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <Console tab={(await searchParams).tab ?? "evals"} />;
}
