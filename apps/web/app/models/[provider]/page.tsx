import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Connect from "../connect";
import { findProvider } from "../providers";

type Props = { params: Promise<{ provider: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = findProvider((await params).provider);
  return { title: guide ? `连接${guide.name}` : "连接大模型" };
}

export default async function ProviderPage({ params }: Props) {
  const { provider } = await params;
  if (!findProvider(provider)) notFound();
  return <Connect key={provider} id={provider} />;
}
