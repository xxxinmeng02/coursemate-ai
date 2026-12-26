import type { Metadata } from "next";
import ModelList from "./list";

export const metadata: Metadata = { title: "连接大模型" };

export default function ModelsPage() {
  return <ModelList />;
}
