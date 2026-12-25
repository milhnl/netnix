import { FunctionComponent as FC } from "preact";
import {
  Dispatch,
  StateUpdater,
  useContext,
  useEffect,
  useMemo,
} from "preact/hooks";
import { styled } from "goober";
import { Route, Switch, useLocation } from "wouter-preact";
import {
  ContentMeta,
  EpisodeMeta,
  FilmMeta,
  HistoryItem,
  isContent,
  isEpisode,
  isFilm,
  Item,
} from "./types.ts";
import { playNow, readProgress } from "./playState.ts";
import { asURL, encodeURIAll, getCoverArt } from "./utility.ts";
import { AuthContext } from "./auth.tsx";
import { LibraryContext, StateContext } from "./context.ts";
import {
  BodyHeading,
  BodyNavigationLink,
  DesktopRoute,
  fileContainerClass,
  ItemContainer,
  LeftMenuContainer,
  LeftMenuItem,
  useScrolledActive,
} from "./ui.tsx";

export const EpisodeItem = ({
  item,
  history,
}: {
  item: Item<EpisodeMeta>;
  bg?: string;
  history: HistoryItem[];
}) => {
  const [, setState] = useContext(StateContext);
  const library = useContext(LibraryContext);
  return (
    <ItemContainer>
      <span class="square">{item.meta.season}</span>
      <span class="square">{item.meta.episode}</span>
      <a
        class="grow"
        style={
          history.some(
            (x) =>
              (x instanceof Object
                ? (x as Exclude<typeof x, string>).path
                : x) == item.path,
          )
            ? { opacity: 0.5 }
            : undefined
        }
        onClick={() => setState(playNow(library, item))}
      >
        {"title" in item.meta ? item.meta.title : "No title"}
      </a>
    </ItemContainer>
  );
};

export const SeriesEpisodeList = ({
  name,
  setUiName,
}: {
  name: string;
  setUiName: Dispatch<StateUpdater<string>>;
}) => {
  useEffect(() => setUiName(name), [name]);
  const library = useContext(LibraryContext);
  const [{ history }] = useContext(StateContext);
  return (
    <main className={fileContainerClass}>
      {library
        .filter(isEpisode)
        .filter((x) => x.mime.startsWith("video") && x.meta.show == name)
        .sort(
          (a, b) =>
            (a.meta.season ?? "").localeCompare(b.meta.season ?? "") ||
            (a.meta.episode ?? "").localeCompare(b.meta.episode ?? ""),
        )
        .map((x) => (
          <EpisodeItem item={x} history={history} />
        ))}
    </main>
  );
};

const VideoShelf = styled("div")`
  display: flex;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  gap: var(--gap);
  padding: var(--gap);
  scroll-padding-left: var(--gap);
  & > * {
    flex: 0 0 min(85%, 30rem);
    scroll-snap-align: start;
  }
`;

const VideoGrid = styled("div")`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 40rem), 1fr));
  gap: var(--gap);
  padding: var(--gap);
`;

const VideoCardContainer = styled("div")`
  --progress-height: 0.4rem;
  min-width: 0;
  overflow-wrap: anywhere;
  & > .with-progress {
    position: relative;
    z-index: -1;
    border-radius: var(--border-radius);
    overflow: hidden;
    & > img {
      display: block;
    }
    & > progress {
      position: absolute;
      bottom: 0;
      width: 100%;
      height: var(--progress-height);
      display: block;
      vertical-align: top;
      -webkit-appearance: none;
      background-color: transparent;
      border: none;

      &::-webkit-progress-bar {
        background-color: transparent;
        border-radius: 0;
      }
      &::-webkit-progress-value {
        background-color: red;
      }
      &::-moz-progress-bar {
        background-color: red;
      }
    }
    & > span {
      position: absolute;
      bottom: 0;
      right: 0;
      padding-left: 0.6em;
      padding-top: 0.3em;
      border-radius: var(--border-radius) 0 0 0;
      padding-bottom: calc(var(--progress-height) + 0.2em);
      padding-right: calc(var(--progress-height) + 0.2em);
      background-color: rgba(0, 0, 0, 0.5);
      color: white;
    }
    /*& > span:has(+ progress[value="0"]) {
      padding-bottom: 0.2em;
    }*/
  }
  & > span {
    display: block;
    margin-top: 0.5rem;
    font-size: var(--label-size);
    line-height: 2.5rem;
  }
`;

type VideoState<Meta extends Item["meta"]> = {
  progress: number;
  item: Item<Meta>;
  action: HistoryItem["action"];
};

const VideoCard = <Meta extends FilmMeta | EpisodeMeta | ContentMeta>({
  progress,
  item,
}: Omit<VideoState<Meta>, "progress" | "action"> & { progress?: number }) => {
  const [{ history }, setState] = useContext(StateContext);
  const library = useContext(LibraryContext);
  const auth = useContext(AuthContext);
  const thumbnail = asURL(getCoverArt(library, item)?.path, auth);

  if (progress === undefined) {
    const lastPlay = history.findLast((x) => x.path === item.path);
    progress = ["skip", "pause", "play"].includes(lastPlay?.action ?? "")
      ? readProgress(lastPlay!.progress)
      : lastPlay?.action === "end"
        ? 100000000
        : 0;
  }
  return (
    <VideoCardContainer onClick={() => setState(playNow(library, item))}>
      <div className="with-progress">
        {thumbnail && (
          <img loading="lazy" src={thumbnail} style={{ width: "100%" }} />
        )}
        {item.duration && (
          <span>
            {Math.floor(item.duration / 60)}:
            {Math.floor(item.duration % 60)
              .toString()
              .padStart(2, "0")}
          </span>
        )}
        <progress value={progress} max={item.duration ?? progress} />
      </div>
      <span>{item.meta.title}</span>
    </VideoCardContainer>
  );
};

const RecentlyPlayed: FC<{ creator?: string }> = ({ creator }) => {
  const library = useContext(LibraryContext);
  const [{ history }] = useContext(StateContext);
  const items = useMemo(
    () =>
      history
        .slice(-1000)
        .reverse()
        .map(({ path, progress, action }) => ({
          item: library.find((x) => x.path == path),
          progress: readProgress(progress),
          action: action,
        }))
        .filter(
          (x): x is VideoState<ContentMeta> =>
            x.item !== undefined &&
            isContent(x.item) &&
            (creator === undefined || creator === x.item.meta.creator) &&
            !["play", "pause"].includes(x.action),
        )
        .reduce((a, n) => {
          const i = a.findIndex(
            ({ item }) =>
              item.meta.creator === n.item.meta.creator &&
              item.meta.title === n.item.meta.title,
          );
          if (i === -1) a.push(n);
          return a;
        }, [] as VideoState<ContentMeta>[])
        .slice(0, 20)
        .filter((x) => ["skip", "play", "pause"].includes(x.action)),
    [creator, library, history.length],
  );
  return (
    items.length > 0 && (
      <>
        <BodyHeading>Continue watching</BodyHeading>
        <VideoShelf>
          {items.map((meta) => (
            <VideoCard {...meta} />
          ))}
        </VideoShelf>
      </>
    )
  );
};

export const SeriesOverview = ({
  setUiName,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
}) => {
  const [path] = useLocation();
  const selected = decodeURIComponent(path.slice(1));
  useEffect(() => {
    if (!selected) setUiName("Series");
  }, [selected]);
  const auth = useContext(AuthContext);
  const library = useContext(LibraryContext);
  const menuRef = useScrolledActive({}, [selected, library]);
  return (
    <LeftMenuContainer ref={menuRef}>
      {library
        .filter(isEpisode)
        .filter((x) => x.mime.startsWith("video"))
        .reduce(
          (a, n) => (a.includes(n.meta.show) ? a : [...a, n.meta.show]),
          [] as string[],
        )
        .sort((a, b) => a.localeCompare(b))
        .map((show) => (
          <LeftMenuItem
            key={show}
            text={show}
            active={show === selected}
            to={"~/TV/Series/" + encodeURIAll(show)}
            bg={asURL(getCoverArt(library, { meta: { show } })?.path, auth)}
          />
        ))}
    </LeftMenuContainer>
  );
};

export const ContentItem = ({
  item,
  history,
}: {
  item: Item<ContentMeta>;
  bg?: string;
  history: HistoryItem[];
}) => {
  const [, setState] = useContext(StateContext);
  const library = useContext(LibraryContext);
  return (
    <ItemContainer>
      <span>{item.meta.date.toString()}</span>
      <a
        class="grow"
        style={
          history.some(
            (x) =>
              (x instanceof Object
                ? (x as Exclude<typeof x, string>).path
                : x) == item.path,
          )
            ? { opacity: 0.5 }
            : undefined
        }
        onClick={() => setState(playNow(library, item))}
      >
        {item.meta.title}
      </a>
    </ItemContainer>
  );
};

export const ContentOverview = ({
  setUiName,
  creator,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
  creator?: string;
}) => {
  useEffect(() => setUiName("Creators"), []);
  const library = useContext(LibraryContext);
  const content = useMemo(
    () =>
      library
        .filter(isContent)
        .filter((x) => x.mime.startsWith("video"))
        .filter((x) => creator === undefined || x.meta.creator == creator)
        .sort((a, b) => -a.meta.date.localeCompare(b.meta.date))
        .slice(undefined, 400),
    [library, creator],
  );
  console.log("rerendering main view");
  return (
    <div>
      <RecentlyPlayed creator={creator} />
      {creator !== undefined || (
        <BodyNavigationLink to="~/TV/Creators/creator">
          All Creators
        </BodyNavigationLink>
      )}
      <VideoGrid>
        {content.map((item) => (
          <VideoCard item={item} />
        ))}
      </VideoGrid>
    </div>
  );
};

const ContentCreators: FC<{
  setUiName: Dispatch<StateUpdater<string>>;
}> = () => {
  const auth = useContext(AuthContext);
  const library = useContext(LibraryContext);
  const content = useMemo(
    () =>
      library
        .filter(isContent)
        .filter((x) => x.mime.startsWith("video"))
        .sort((a, b) => -a.meta.date.localeCompare(b.meta.date)),
    [library],
  );
  const creators = useMemo(
    () =>
      [{ creator: "All", bg: undefined as string | undefined }].concat(
        content
          .reduce(
            (a, n) =>
              a.includes(n.meta.creator) ? a : [...a, n.meta.creator],
            [] as string[],
          )
          .sort((a, b) => a.localeCompare(b))
          .map((creator) => ({
            creator,
            bg: asURL(getCoverArt(library, { meta: { creator } })?.path, auth),
          })),
      ),
    [content, library, auth],
  );

  const [path] = useLocation();
  const selected = path.split("/").filter(Boolean).map(decodeURIComponent)[0];
  const menuRef = useScrolledActive({}, [selected, library]);

  return (
    <>
      <LeftMenuContainer ref={menuRef}>
        {creators.map(({ creator, bg }) => (
          <LeftMenuItem
            text={creator}
            to={"~/TV/Creators/creator/" + encodeURIAll(creator)}
            bg={bg}
            active={selected === creator}
          />
        ))}
      </LeftMenuContainer>
    </>
  );
};

export const FilmsOverview = ({
  setUiName,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
}) => {
  useEffect(() => setUiName("Films"), []);
  const auth = useContext(AuthContext);
  const library = useContext(LibraryContext);
  const [, setState] = useContext(StateContext);
  return (
    <main className={fileContainerClass}>
      {library
        .filter(isFilm)
        .filter((x) => x.mime.startsWith("video"))
        .sort((a, b) => a.meta.title.localeCompare(b.meta.title))
        .map((x) => {
          const poster = asURL(getCoverArt(library, x)?.path, auth);
          return (
            <ItemContainer key={x.path}>
              {poster && <img loading="lazy" alt="" src={poster} />}
              <a class="grow" onClick={() => setState(playNow(library, x))}>
                {x.meta.title}
              </a>
            </ItemContainer>
          );
        })}
    </main>
  );
};

export const VideoRoutes = ({
  setUiName,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
}) => (
  <Switch>
    <Route path="/Series" nest>
      <DesktopRoute path="/">
        {() => <SeriesOverview setUiName={setUiName} />}
      </DesktopRoute>
      <Route path="/:name" nest>
        {({ name }: { name: string }) => (
          <>
            <DesktopRoute path="/">
              <SeriesEpisodeList
                setUiName={setUiName}
                name={decodeURIComponent(name)}
              />
            </DesktopRoute>
          </>
        )}
      </Route>
    </Route>
    <Route path="/Creators" nest>
      <Route path="/home">
        {() => (
          <>
            <DesktopRoute>
              {() => <ContentCreators setUiName={setUiName} />}
            </DesktopRoute>
            <ContentOverview setUiName={setUiName} />
          </>
        )}
      </Route>
      <Route path="/creator" nest>
        <DesktopRoute path="/">
          {() => <ContentCreators setUiName={setUiName} />}
        </DesktopRoute>
        <Route path="/:name" nest>
          {({ name }: { name: string }) => (
            <ContentOverview
              setUiName={setUiName}
              creator={name === "All" ? undefined : decodeURIComponent(name)}
            />
          )}
        </Route>
      </Route>
    </Route>
    <Route path="/Films">
      {() => <FilmsOverview setUiName={setUiName} />}
    </Route>
  </Switch>
);
