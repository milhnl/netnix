import {
  Dispatch,
  StateUpdater,
  useContext,
  useEffect,
} from "preact/hooks";
import { Route, Switch, useLocation } from "wouter-preact";
import {
  EpisodeMeta,
  HistoryItem,
  isEpisode,
  isFilm,
  Item,
} from "./types.ts";
import { playNow } from "./playState.ts";
import { asURL, encodeURIAll, getCoverArt } from "./utility.ts";
import { AuthContext } from "./auth.tsx";
import { LibraryContext, StateContext } from "./context.ts";
import {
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
    <Route path="/Films">
      {() => <FilmsOverview setUiName={setUiName} />}
    </Route>
  </Switch>
);
