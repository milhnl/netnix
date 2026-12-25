import { StateUpdater } from "preact/hooks";

export interface EpisodeMeta {
  show: string;
  season: string;
  episode: string;
  title: string;
  language?: string;
}

export const isEpisode = (x: Pick<Item, "meta">): x is Item<EpisodeMeta> =>
  "show" in x.meta;

export interface FilmMeta {
  title: string;
  language?: string;
}

export const isFilm = (x: Pick<Item, "meta">): x is Item<FilmMeta> =>
  "title" in x.meta &&
  !("show" in x.meta) &&
  !("artist" in x.meta) &&
  !("creator" in x.meta);

export interface ContentMeta {
  creator: string;
  title: string;
  date: string;
}

export const isContent = (x: Pick<Item, "meta">): x is Item<ContentMeta> =>
  "creator" in x.meta;

export interface MusicMeta {
  artist: string;
  albumartist?: string;
  album?: string;
  title: string;
  discnumber?: number;
  tracknumber: number;
  genre?: string;
  date?: string;
}

export const isMusic = (
  x: Pick<Item, "meta">,
): x is Omit<Item, "meta"> & { meta: MusicMeta } => "artist" in x.meta;

export interface Item<
  Meta extends Record<never, never> | FilmMeta | EpisodeMeta | MusicMeta =
    Record<never, never> | FilmMeta | EpisodeMeta | MusicMeta,
> {
  meta: Meta;
  path: string;
  mime: string;
  id?: string;
  duration?: number;
}

export type HistoryItem = Pick<Item, "path"> & {
  date: Date;
  updated?: Date;
  action: "play" | "pause" | "end" | "skip";
  progress: number | { override: number };
  rate?: number;
  autoplay?: boolean;
};

const isDate = (x: unknown): x is Date =>
  !!x &&
  Object.prototype.toString.call(x) === "[object Date]" &&
  !isNaN(x as number);

export const isHistoryItem = (x: unknown): x is HistoryItem => {
  if (typeof x !== "object" || Array.isArray(x) || x === null) return false;
  const obj = x as Partial<HistoryItem>;
  return (
    isDate(obj.date) &&
    (obj.updated === undefined || isDate(obj.updated)) &&
    ["play", "pause", "end", "skip"].includes(obj.action as string) &&
    (typeof obj.progress === "number" ||
      (typeof obj.progress === "object" &&
        obj.progress !== null &&
        typeof obj.progress.override == "number")) &&
    (obj.rate === undefined || typeof obj.rate === "number") &&
    (obj.autoplay === undefined || typeof obj.autoplay === "boolean")
  );
};

export interface State {
  history: HistoryItem[];
}

export type StateUpdate = StateUpdater<HistoryItem[]> | HistoryItem;
