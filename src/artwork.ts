/**
 * Artwork ships in two widths (see scripts/optimise-artwork.ps1). Screens that
 * cannot show more than ~1300 device pixels across get the 960 px version.
 */
const files = import.meta.glob("./assets/art/*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

const smallByFull = new Map<string, string>();
const fullByName = new Map<string, string>();
for (const [path, url] of Object.entries(files)) {
  if (path.endsWith("-960.jpg")) continue;
  fullByName.set(path.slice(path.lastIndexOf("/") + 1, -".jpg".length), url);
  const small = files[path.replace(/\.jpg$/, "-960.jpg")];
  if (small) smallByFull.set(url, small);
}

/**
 * Artwork URLs get saved with the listening queue, but file names change
 * between builds (content hashes) and formats. Map any saved URL back to the
 * current file by its name: ".../feluda.png" or ".../feluda-Cp4ojkMG.jpg".
 */
function resolveArtwork(url: string) {
  if (smallByFull.has(url)) return url;
  const file = url.split(/[?#]/)[0].split("/").pop() ?? "";
  const stem = file.replace(/\.(png|jpe?g|webp|avif)$/i, "").replace(/-960$/, "");
  return fullByName.get(stem) ?? fullByName.get(stem.replace(/-[\w-]{8}$/, "").replace(/-960$/, "")) ?? url;
}

const prefersSmall = () => {
  if (typeof window === "undefined") return false;
  const longestEdge = Math.max(window.screen?.width ?? 0, window.innerWidth) * (window.devicePixelRatio || 1);
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  return saveData || longestEdge <= 1300;
};

export function sizedArtwork(url: string | undefined) {
  if (!url) return url;
  const current = resolveArtwork(url);
  return prefersSmall() ? smallByFull.get(current) ?? current : current;
}
