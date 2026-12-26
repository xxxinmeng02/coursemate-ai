import type { NextRequest } from "next/server";
import { isLinkType } from "../immersive/links";

const PICTURE_HOST = /^p\d+\.music\.126\.net$/;
const HEADERS = { "User-Agent": "CourseMate link preview" };
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

const nothing = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** The name and cover that a NetEase page offers for link previews. The browser cannot read them from another website itself. */
export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!isLinkType(type) || !/^\d{1,20}$/.test(id)) return nothing(400);
  try {
    const page = await fetch(`https://music.163.com/${type}?id=${id}`, { headers: HEADERS, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!page.ok) return nothing(502);
    const html = await page.text();
    const read = (name: string) => html.match(new RegExp(`<meta property="og:${name}" content="([^"]*)"`))?.[1].replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
    const address = read("image");
    if (!address) return nothing(404); // Albums and removed songs have none.
    const picture = new URL(address);
    if (!PICTURE_HOST.test(picture.host)) return nothing(502);
    const cover = await fetch(`https://${picture.host}${picture.pathname}?param=800y800`, { headers: HEADERS, redirect: "error", signal: AbortSignal.timeout(10_000) });
    const kind = cover.headers.get("content-type") ?? "";
    if (!cover.ok || !/^image\/(jpe?g|png|webp)/.test(kind)) return nothing(502); // NetEase says image/jpg.
    return new Response(cover.body, {
      headers: { "Content-Type": kind.replace("image/jpg", "image/jpeg"), "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff", "X-Title": encodeURIComponent(read("title") ?? "") },
    });
  } catch {
    return nothing(502);
  }
}
