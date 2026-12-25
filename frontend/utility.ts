import { Auth } from "./auth.tsx";
import { isContent, isEpisode, isFilm, isMusic, Item } from "./types.ts";

export const encodeURIAll = <T extends string | undefined>(x: T) =>
  x
    ? encodeURIComponent(x).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      )
    : x;

export const asURL = <T extends string | undefined>(
  path: T,
  auth: Auth,
): T => {
  if (path === undefined) return path;
  const url = new URL(
    encodeURIAll(path).replaceAll(/%2F/g, "/"),
    location.href.replace(location.hash, "").replace(/[^\/]$/, "$&/"),
  );
  if (auth.type == "http") {
    url.username = auth.username;
    url.password = auth.password;
  }
  return url.toString() as T;
};

export const isAndroid = /(android)/i.test(navigator.userAgent);
export const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) &&
  !((window as { MSStream?: unknown }).MSStream as unknown);
export const isMobile = isIOS || isAndroid;

export const getCoverArt = (library: Item[], item: Pick<Item, "meta">) => {
  if (isContent(item)) {
    return library.find(
      (x) =>
        x.mime.startsWith("image") &&
        isContent(x) &&
        x.meta.creator === item.meta.creator &&
        x.meta.title === item.meta.title,
    );
  } else if (isEpisode(item)) {
    return library.find(
      (x) =>
        x.mime.startsWith("image") &&
        isEpisode(x) &&
        x.meta.show === item.meta.show,
    );
  } else if (isFilm(item)) {
    return library.find(
      (x) =>
        x.mime.startsWith("image") &&
        isFilm(x) &&
        x.meta.title === item.meta.title,
    );
  } else if (isMusic(item)) {
    return library.find(
      (x) =>
        x.mime.startsWith("image") &&
        isMusic(x) &&
        (x.meta.albumartist ?? x.meta.artist) ===
          (item.meta.albumartist ?? item.meta.artist) &&
        x.meta.album === item.meta.album,
    );
  } else return undefined;
};

export const shuffleArray = function <T>(array: T[]): T[] {
  let count = array.length;
  while (count) {
    const r = (Math.random() * count--) | 0;
    const temp = array[count];
    array[count] = array[r];
    array[r] = temp;
  }
  return array;
};
