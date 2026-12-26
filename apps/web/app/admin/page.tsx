import type { Metadata } from "next";
import Console from "./console";

export const metadata: Metadata = { title: "评测后台" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <Console tab={(await searchParams).tab ?? "evals"} />;
}
