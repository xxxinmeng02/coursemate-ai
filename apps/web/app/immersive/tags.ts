export type SongTags = { title?: string; artist?: string; cover?: Blob };

const ENCODINGS = ["iso-8859-1", "utf-16", "utf-16be", "utf-8"];
const HEADER = 10;

function decode(encoding: number, bytes: Uint8Array) {
  return new TextDecoder(ENCODINGS[encoding] ?? "utf-8").decode(bytes).replace(/\0/g, "").trim();
}

/** Read a "synchsafe" number, which keeps the top bit of each byte empty. */
function synchsafe(view: DataView, at: number) {
  return [0, 1, 2, 3].reduce((sum, index) => (sum << 7) | (view.getUint8(at + index) & 127), 0);
}

function readPicture(frame: Uint8Array) {
  let at = frame.indexOf(0, 1);
  if (at < 0) return undefined;
  const type = decode(0, frame.subarray(1, at)) || "image/jpeg";
  at += 2; // The byte after the type says which picture this is, such as the front cover.
  const wide = frame[0] === 1 || frame[0] === 2;
  while (at < frame.length && (frame[at] || (wide && frame[at + 1]))) at += wide ? 2 : 1;
  const image = frame.slice(at + (wide ? 2 : 1));
  return image.length ? new Blob([image], { type }) : undefined;
}

/** Title, artist and cover stored in an MP3 (ID3v2.3 and 2.4). Other files give an empty result. */
export async function readTags(file: Blob): Promise<SongTags> {
  const tags: SongTags = {};
  try {
    const header = new DataView(await file.slice(0, HEADER).arrayBuffer());
    if (header.getUint32(0) >>> 8 !== 0x494433) return tags; // "ID3"
    const version = header.getUint8(3);
    if (version < 3) return tags;
    const buffer = await file.slice(HEADER, HEADER + synchsafe(header, 6)).arrayBuffer();
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    for (let at = 0; at + HEADER < bytes.length && bytes[at];) {
      const id = String.fromCharCode(...bytes.subarray(at, at + 4));
      const size = version === 4 ? synchsafe(view, at + 4) : view.getUint32(at + 4);
      if (!size) break;
      const frame = bytes.subarray(at + HEADER, at + HEADER + size);
      if (id === "TIT2") tags.title = decode(frame[0], frame.subarray(1));
      if (id === "TPE1") tags.artist = decode(frame[0], frame.subarray(1));
      if (id === "APIC") tags.cover = readPicture(frame);
      at += HEADER + size;
    }
  } catch {
    // A damaged tag only costs the title and the cover; the song may still play.
  }
  return tags;
}
