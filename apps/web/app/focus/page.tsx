import type { Metadata } from "next";
import Focus from "./focus";

export const metadata: Metadata = { title: "专注" };

export default function Page() {
  return <Focus />;
}
