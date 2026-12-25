import { TargetedEvent, FunctionComponent as FC, RefObject } from "preact";
import { State, StateUpdate } from "./types.ts";
import {
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  Dispatch,
  StateUpdater,
} from "preact/hooks";
import { forwardRef, useSyncExternalStore } from "preact/compat";
import { css, styled } from "goober";
import { Link, Route, useRoute } from "wouter-preact";
import {
  MusicMeta,
  EpisodeMeta,
  FilmMeta,
  isMusic,
  isEpisode,
  isFilm,
  isContent,
  isHistoryItem,
  Item,
  HistoryItem,
} from "./types.ts";
import { PlayerElement } from "./player.tsx";
import { useActionHandlers } from "./mediasessionHook.ts";
import {
  endOrSkip,
  playState,
  playProgress,
  playContinue,
  playRate,
} from "./playState.ts";
import {
  mergeState,
  serializeState,
  deserializeState,
} from "./playStateSync.ts";
import { LibraryContext, StateContext } from "./context.ts";
import { AuthContext } from "./auth.tsx";
import { asURL, getCoverArt } from "./utility.ts";

export const useMediaQuery = (query: string) =>
  useSyncExternalStore(
    useCallback(
      (callback: () => void) => {
        const matchMedia = globalThis.matchMedia(query);
        matchMedia.addEventListener("change", callback);
        return () => matchMedia.removeEventListener("change", callback);
      },
      [query],
    ),
    () => globalThis.matchMedia(query).matches,
  );

export const mobileMediaQuery = "(width <= 600px)";

export const directoryContainerClass = css`
  display: flex;
  flex-wrap: wrap;
  & > * {
    cursor: pointer;
    width: var(--album-size);
    height: var(--album-size);
    background-color: rgba(128, 128, 128, 0.1);
    background-size: cover;
    background-position: center;
    display: grid;
    align-items: end;
    justify-items: stretch;
  }
  & > * > span {
    padding: 0.2em 0.5em;
    background-color: rgba(0, 0, 0, 0.75);
    text-align: center;
  }
  @media (prefers-color-scheme: light) {
    & > * > span {
      color: white;
    }
  }
  a.nodefault {
    font-size: var(--label-size);
    line-height: 1.3;
    color: inherit;
    text-decoration: none;
  }
`;

export const Directory = ({
  name,
  path,
  bg,
}: {
  name: string;
  path: string;
  bg?: string | undefined;
}) => (
  <Link
    to={path}
    className="nodefault"
    style={bg && { backgroundImage: `url(${bg})` }}
  >
    <span>{name}</span>
  </Link>
);

export const fileContainerClass = css`
  display: flex;
  flex-direction: column;
  & > *:nth-child(even) {
    background-color: rgba(128, 128, 128, 0.1);
  }
`;

export const ItemContainer = styled("div")`
  display: flex;
  height: 4.2rem;
  & > * {
    padding: 0.5rem 1rem;
    font-size: var(--label-size);
    line-height: 3.2rem;
    color: inherit;
    text-decoration: none;
  }
  & > .square {
    box-sizing: border-box;
    width: 4.2rem;
    color: rgba(128, 128, 128, 0.3);
    text-align: right;
  }
  & > img.square {
    padding: 0;
  }
  & > .grow {
    flex-grow: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  & > .active {
    background-color: rgba(128, 128, 128, 0.1);
  }
`;

const Header = styled("header")`
  display: flex;
  flex-direction: row;
  min-height: var(--header-height);
  vertical-align: middle;
  background-color: var(--header-color);
  font-size: calc(var(--header-height) * 0.5);
  padding: 0 var(--header-height);
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  & > span {
    flex: 1;
    text-align: center;
    line-height: var(--header-height);
  }
`;

const Footer = styled("div")`
  display: flex;
  flex-direction: row;
  height: var(--footer-height);
  vertical-align: middle;
  background-color: var(--header-color);
  font-size: calc(var(--header-height) * 0.5);
  padding: 0 0;
  position: fixed;
  bottom: 0;
  left: 0;
  width: 100%;
`;

const ControlsContainer = styled("div")`
  height: var(--footer-height);
  width: 100%;
`;

const InnerControlsContainer = styled("div")`
  display: flex;
  flex-direction: row;
  vertical-align: middle;
  font-size: calc(var(--header-height) * 0.5);
  padding: 0;
  & > span {
    flex: 1;
    text-align: center;
    line-height: calc(var(--footer-height) - 6px);
  }
  & > span.button {
    flex: 0;
    min-width: var(--header-height);
    cursor: pointer;
  }
`;

const ProgressBar = styled("input", forwardRef)`
  --progress-color: rgba(0.5, 0.5, 0.5, 0.3);
  display: block;
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  cursor: pointer;
  outline: none;
  border-radius: 0;
  margin: 0;

  height: 6px;
  background: transparent;
  border-radius: 0;
  transition: 0.2s ease-in-out;
  &:hover {
    height: 12px;
  }

  &::-webkit-slider-thumb,
  &::-moz-range-thumb {
    -webkit-appearance: none;
    appearance: none;
    height: 0;
    width: 0;
    border: none;
  }
`;

const HeaderLink = styled("a")<{ position: "left" | "right" }>`
  position: absolute;
  ${({ position }) => position}: 0;
  display: block;
  flex: 0 var(--header-height);
  line-height: var(--header-height);
  height: var(--header-height);
  width: var(--header-height);
  font-size: calc(var(--header-height) * 0.7);
  text-align: center;
  & > svg {
    display: inline-block;
    vertical-align: middle;
    height: 75%;
  }
`;

export const BodyHeading = styled("h3")`
  font-size: 2.4rem;
  text-decoration: none;
  font-weight: inherit;
  margin: 0 0;
  height: 3rem;
  margin-left: var(--gap);
  width: calc(100% - var(--gap));
  align-items: center;

  color: color-mix(
    in oklab,
    contrast-color(var(--header-color)) 50%,
    var(--header-color)
  );
`;

export const BodyNavigationLink = styled(Link)<Parameters<typeof Link>[0]>`
  font-size: 2.4rem;
  display: inline-flex;
  text-decoration: none;
  margin-left: var(--gap);
  width: calc(100% - var(--gap));
  align-items: center;

  color: color-mix(
    in oklab,
    contrast-color(var(--header-color)) 50%,
    var(--header-color)
  );
  &::after {
    content: "";
    display: inline-block;
    margin-left: auto;
    margin-right: calc(var(--gap) * 2);

    width: 0.4em;
    height: 0.4em;

    border-top: 2px solid currentColor;
    border-right: 2px solid currentColor;

    transform: rotate(45deg) translateX(0);
    transition: transform 0.2s ease;
  }

  &:hover::after {
    transform: rotate(45deg) translateX(3px) translateY(-3px);
  }
`;

export const Menu = styled("nav")`
  display: flex;
  flex-direction: column;
`;

export const MainMenuContainer = styled("nav")`
  display: flex;
  flex-direction: column;
  padding: 0 1rem;
  @media not all and ${mobileMediaQuery} {
    min-width: 15rem;
  }
  & > a {
    font-size: 3rem;
    text-decoration: none;
    color: inherit;
  }
  & > h3 {
    color: color-mix(
      in oklab,
      contrast-color(var(--header-color)) 50%,
      var(--header-color)
    );
  }
`;

const InnerDesktopMainContainer = styled("div")`
  display: flex;
  width: 100vw;
  & > * {
    height: calc(100dvh - var(--header-height) - var(--footer-height));
    overflow: scroll;
  }
  & > :last-child:not(nav) {
    flex: 1 1 0;
    min-width: 0;
  }
`;

export const DesktopMainContainer: FC = ({ children }) => {
  const isMobile = useMediaQuery(mobileMediaQuery);
  return isMobile ? (
    children
  ) : (
    <InnerDesktopMainContainer>{children}</InnerDesktopMainContainer>
  );
};

export const DesktopRoute: FC<{ path?: string }> = ({ path, children }) => {
  const isMobile = useMediaQuery(mobileMediaQuery);
  const [match] = useRoute(isMobile ? (path ?? "") : `${path ?? ""}*`);
  return match && (path ?? !isMobile) ? (
    <Route nest path={path}>
      {children}
    </Route>
  ) : null;
};

export const MainMenu = () => {
  const isMobileWidth = useMediaQuery(mobileMediaQuery);
  const library = useContext(LibraryContext);
  const { music, films, series, content } = useMemo(
    () =>
      library.reduce(
        (a, n) => ({
          music: a.music || isMusic(n),
          films: a.films || isFilm(n),
          series: a.series || isEpisode(n),
          content: a.content || isContent(n),
        }),
        {
          music: false,
          films: false,
          series: false,
          content: false,
        },
      ),
    [library],
  );
  return (
    <MainMenuContainer>
      {music && (
        <>
          <h3>Music</h3>
          <Link to="~/Music/home">Home</Link>
          <Link to="~/Music/artists">Artists</Link>
        </>
      )}
      {(films || series || content) && <h3>TV</h3>}
      {films && <Link to="~/TV/Films">Films</Link>}
      {series && <Link to="~/TV/Series">Series</Link>}
      {content && (
        <Link
          to={
            isMobileWidth ? "~/TV/Creators/home" : "~/TV/Creators/creator/All"
          }
        >
          Creators
        </Link>
      )}
      {(music || films || series || content) && <h3>Other</h3>}
      <Link to="~/Files">Files</Link>
    </MainMenuContainer>
  );
};

const menuLink = css`
  height: 4em;
  line-height: 4em;
  display: flex;
  gap: var(--gap);
  align-items: center;
  text-decoration: none;
  color: inherit;
  &.active {
    background-color: rgba(128, 128, 128, 0.1);
  }
  & > img,
  & > div.img {
    height: 100%;
    border-radius: 50%;
    aspect-ratio: 1;
    object-fit: cover;
  }
  & > span {
    font-size: var(--label-size);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export const LeftMenuContainer = styled("nav", forwardRef)`
  display: flex;
  flex-direction: column;
  margin-left: var(--gap);
  gap: 0.5rem;
  flex-basis: 30rem;
  @media not all and ${mobileMediaQuery} {
    min-width: var(--album-size);
  }
`;

export const LeftMenuItem: FC<{
  to: string;
  bg?: string;
  text: string;
  active: boolean;
}> = ({ to, bg, text, active }) => (
  <Link className={() => `${active ? "active " : ""}${menuLink}`} to={to}>
    {bg ? <img loading="lazy" src={bg} /> : <div className="img" />}
    <span>{text}</span>
  </Link>
);

export const useScrolledActive = <T extends HTMLElement>(
  { block }: { block?: ScrollLogicalPosition },
  deps: unknown[],
): RefObject<T> => {
  const container = useRef<T>(null);
  useEffect(() => {
    const link = container.current?.querySelector(".active");
    if (!link) return;
    const elRect = link.getBoundingClientRect();
    const cRect = container.current!.getBoundingClientRect();

    if (!(elRect.top >= cRect.top && elRect.bottom <= cRect.bottom))
      link.scrollIntoView({ block: block ?? "center" });
  }, deps);
  return container;
};

const Progress: FC<{
  current: Item | null;
  currentLog?: HistoryItem;
  setState: Dispatch<StateUpdate>;
}> = ({ current, currentLog, setState }) => {
  const progressRef = useRef<HTMLInputElement | null>(null);
  const playing = currentLog?.action === "play";
  const progress =
    (currentLog?.progress instanceof Object
      ? currentLog?.progress.override
      : currentLog?.progress) ?? 0;
  const [progressOverride, setProgressOverride] = useState(
    undefined as number | undefined,
  );
  useEffect(() => {
    const callback = () => {
      if (playing && current && progressRef.current) {
        const actualProgress =
          progressOverride ??
          progress +
            ((new Date().getTime() - currentLog.updated!.getTime()) / 1000) *
              (currentLog.rate ?? 1);
        progressRef.current.value = String(actualProgress);
        progressRef.current.style.background = `linear-gradient(to right, var(--progress-color) ${(actualProgress / (current?.duration ?? 0)) * 100}%, rgba(128, 128, 128, 0.1) ${(actualProgress / (current?.duration ?? 0)) * 100}%)`;
        if ("mediaSession" in navigator) {
          navigator.mediaSession.setPositionState({
            duration: current.duration ?? 0,
            position: actualProgress,
            playbackRate: currentLog.rate ?? 1,
          });
        }
      }
    };
    const interval = setInterval(callback, 100);
    return () => clearInterval(interval);
  }, [progress, progressOverride, progressRef, currentLog, playing]);
  return (
    <ProgressBar
      ref={progressRef}
      type="range"
      value={progressOverride ?? progress}
      style={{
        background: `linear-gradient(to right, var(--progress-color) ${((progressOverride ?? progress) / (current?.duration ?? 0)) * 100}%, rgba(128, 128, 128, 0.1) ${((progressOverride ?? progress) / (current?.duration ?? 0)) * 100}%)`,
      }}
      max={current?.duration}
      step="any"
      onChange={(ev: TargetedEvent<HTMLInputElement, Event>) => {
        setProgressOverride(undefined);
        setState(
          playProgress({
            override: Number((ev.target as HTMLInputElement).value),
          }),
        );
      }}
      onInput={(ev: TargetedEvent<HTMLInputElement, Event>) => {
        setProgressOverride(Number((ev.target as HTMLInputElement).value));
      }}
    />
  );
};

const Controls: FC = () => {
  const [state, setState] = useContext(StateContext);
  const library = useContext(LibraryContext);
  const auth = useContext(AuthContext);
  const actionHandlers: {
    [K in MediaSessionAction]?: MediaSessionActionHandler;
  } = useMemo(
    () =>
      setState
        ? {
            play: () => setState(playState(library, "play")),
            pause: () => setState(playState(library, "pause")),
            stop: () => setState(playState(library, "stop")),
            nexttrack: () => setState(playContinue(library)),
            seekto: ({ seekTime }) =>
              setState(playProgress({ override: seekTime! })),
          }
        : {},
    [setState, library],
  );
  useActionHandlers(actionHandlers);
  const currentLog = state.history.find((x) =>
    ["play", "pause"].includes(x.action),
  );
  const current = library.find((x) => x.path === currentLog?.path) ?? null;
  useEffect(() => {
    if (current && "mediaSession" in navigator) {
      const meta = current.meta as Record<
        keyof (MusicMeta & FilmMeta & EpisodeMeta),
        string | undefined
      >;
      const artwork = getCoverArt(library, current);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: meta.title,
        artist: meta.artist,
        album: meta.title,
        artwork: artwork
          ? [{ src: asURL(artwork.path, auth), type: artwork.mime }]
          : [],
      });
    }
  }, [current]);
  const playing = currentLog?.action === "play";
  return (
    <ControlsContainer>
      <Progress
        current={current}
        currentLog={currentLog}
        setState={setState}
      />
      <InnerControlsContainer>
        {playing ? (
          <span
            className="button"
            style={{ fontSize: "150%" }}
            onClick={() => setState(playState(library, "pause"))}
          >
            ⏸︎
          </span>
        ) : (
          <span
            className="button"
            onClick={() => setState(playState(library, "play"))}
          >
            ▶︎
          </span>
        )}
        {current && isContent(current) ? (
          <select
            style={{
              border: "none",
              background: "none",
              width: "3em",
            }}
            value={currentLog!.rate ?? 1}
            onChange={(ev) =>
              setState(
                playRate(
                  Number((ev.target as unknown as { value: string }).value),
                ),
              )
            }
          >
            {[0.5, 1, 1.25, 1.5, 2, 3, 4].map((x) => (
              <option value={x}>{`${x}×`}</option>
            ))}
          </select>
        ) : undefined}
        <span>
          {"title" in (current?.meta ?? {})
            ? (current?.meta as { title: string }).title
            : undefined}
        </span>
      </InnerControlsContainer>
    </ControlsContainer>
  );
};

const syncState = (
  [{ history: state }, setState]: [State, Dispatch<StateUpdate>],
  setSerializedState: Dispatch<StateUpdater<string | undefined>>,
) => {
  if (globalThis.isSecureContext) {
    navigator.clipboard
      .read()
      .then(async (items) => {
        for (const item of items) {
          const mime =
            item.types.find((mime) => mime == "text/json") ||
            item.types.find((mime) => mime == "text/plain");
          if (mime) {
            const text = await item.getType(mime).then((blob) => blob.text());

            try {
              const newState = deserializeState(text);
              if (newState.every(isHistoryItem)) return newState;
              else console.log("Parsed state as JSON, but type is invalid");
            } catch {
              console.log("Clipboard did not contain JSON");
            }
          }
        }
        console.log("No state found in clipboard");
      })
      .then((newState) => {
        if (newState) {
          const mergedState = mergeState(
            newState.map((x) =>
              ["play", "pause"].includes(x.action)
                ? { ...x, action: "skip" }
                : x,
            ),
            state,
          );
          setState(mergedState);
          return mergedState;
        } else {
          return state;
        }
      })
      .then((state) => setSerializedState(serializeState(state)));
  }
};

const Dialog = styled("dialog", forwardRef)`
  & {
    border: none;
    border-radius: var(--border-radius);
    padding: 1.5rem;
    max-width: 400px;
    flex-direction: column;
    gap: var(--gap);
    & > * {
      width: auto;
    }
  }
  &[open] {
    display: flex;
  }
  &::backdrop {
    background: rgba(0, 0, 0, 0.5);
  }
  & > button {
    font-size: 2.4rem;
  }
`;

export const Chrome: FC<{
  name: string;
}> = ({ name, children }) => {
  const [state, setState] = useContext(StateContext);
  const stateDialogRef = useRef<HTMLDialogElement | null>(null);
  const [serializedState, setSerializedState] = useState<string | undefined>(
    undefined,
  );
  useEffect(() => {
    serializedState && stateDialogRef.current?.showModal();
    return () => stateDialogRef.current && stateDialogRef.current?.close();
  }, [serializedState, stateDialogRef]);
  return (
    <>
      <Header>
        {location.hash && (
          <HeaderLink position="left" onClick={() => history.back()}>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 10">
              <polyline
                points="4,2 1,5 4,8"
                stroke="blue"
                stroke-linecap="round"
                fill="none"
              />
            </svg>
          </HeaderLink>
        )}
        <span>{name}</span>
        <HeaderLink
          position="right"
          onClick={() => syncState([state, setState], setSerializedState)}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
            <circle r="3.5" cx="5" cy="5" fill="none" stroke="blue" />
          </svg>
        </HeaderLink>
      </Header>
      <div style={{ height: "var(--header-height)" }} />

      <Dialog ref={stateDialogRef}>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard
              .write([
                //new ClipboardItem({ "text/plain": json }),
                new ClipboardItem({ "text/plain": serializedState! }),
              ])
              .then(() => setSerializedState(undefined));
          }}
        >
          Write updated state to clipboard
        </button>
        <button type="button" onClick={() => setSerializedState(undefined)}>
          Cancel
        </button>
      </Dialog>
      {children}
      <div style={{ height: "var(--footer-height)" }} />
      <Footer>
        <PlayerElement />
        <Controls />
      </Footer>
    </>
  );
};
