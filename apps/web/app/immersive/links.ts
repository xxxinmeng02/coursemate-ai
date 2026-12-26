/** Links to NetEase Cloud Music that its own web player can open. */
export const LINK_TYPES = { playlist: 0, album: 1, song: 2 } as const;
export type LinkType = keyof typeof LINK_TYPES;
export type NeteaseLink = { type: LinkType; id: string };

export const isLinkType = (value: unknown): value is LinkType => typeof value === "string" && Object.hasOwn(LINK_TYPES, value);

/** Find a song, album or playlist in whatever the student copied: an address, a share text or the player's own code. */
export function readLink(text: string): NeteaseLink | null {
  const clean = text.replaceAll("&amp;", "&");
  const player = clean.match(/music\.163\.com\/outchain\/player\?([^\s"'#]+)/);
  if (player) {
    const query = new URLSearchParams(player[1]);
    const type = (Object.keys(LINK_TYPES) as LinkType[]).find((key) => String(LINK_TYPES[key]) === query.get("type"));
    const id = query.get("id") ?? "";
    return type && /^\d{1,20}$/.test(id) ? { type, id } : null;
  }
  const page = clean.match(/music\.163\.com\/(?:#\/)?(?:m\/)?(song|album|playlist)(?:\/(\d{1,20})(?!\d)|\/?\?(?:[^\s#]*&)?id=(\d{1,20})(?!\d))/);
  return page ? { type: page[1] as LinkType, id: page[2] ?? page[3] } : null;
}

/** The phone app shares short links. Only NetEase knows where they lead. */
export const isShortLink = (text: string) => /163cn\.tv\//.test(text);

export const playerUrl = ({ type, id }: NeteaseLink) =>
  `https://music.163.com/outchain/player?type=${LINK_TYPES[type]}&id=${id}&auto=0&height=${type === "song" ? 66 : 430}`;
