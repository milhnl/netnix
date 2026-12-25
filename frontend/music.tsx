import {
  useEffect,
  useMemo,
  useContext,
  Dispatch,
  StateUpdater,
} from "preact/hooks";
import { Switch, Route, Router, useRouter } from "wouter-preact";
import { styled, css } from "goober";
import { Link, useLocation } from "wouter-preact";
import { AuthContext } from "./auth.tsx";
import { LibraryContext, StateContext } from "./context.ts";
import { isMusic, MusicMeta, Item } from "./types.ts";
import { asURL, encodeURIAll, getCoverArt, shuffleArray } from "./utility.ts";
import {
  mobileMediaQuery,
  LeftMenuContainer,
  LeftMenuItem,
  ItemContainer,
  fileContainerClass,
  useMediaQuery,
  DesktopRoute,
  useScrolledActive,
} from "./ui.tsx";
import { playNow } from "./playState.ts";

export const albumCss = css`
  & > img,
  & > div.img {
    width: 100%;
    aspect-ratio: 1;
    background-color: rgba(128, 128, 128, 0.1);
    object-fit: cover;
    border-radius: var(--border-radius);
  }
  & > span {
    font-size: var(--label-size);
    line-height: 1.3;
    color: contrast-color(var(--header-color));
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  & > span.second {
    color: color-mix(
      in oklab,
      contrast-color(var(--header-color)) 50%,
      var(--header-color)
    );
  }
  cursor: pointer;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: end;
  justify-items: stretch;
  text-decoration: none;
`;

export const Album = ({
  lines,
  className,
  ...props
}: {
  artist: string;
  album?: string;
  title?: string;
  date?: string;
  lines?: ("name" | "artist" | "album" | "title" | "date")[];
  className?: string;
}) => {
  const library = useContext(LibraryContext);
  const auth = useContext(AuthContext);
  const bg = asURL(
    getCoverArt(library, {
      meta: { artist: props.artist, album: props.album },
    })?.path,
    auth,
  );
  return (
    <Link
      to={`~/Music/artists/${encodeURIAll(props.artist)}/${encodeURIAll(props.album ?? "")}`}
      className={[albumCss, className].join(" ")}
    >
      {bg ? <img loading="lazy" src={bg} /> : <div className="img" />}
      {(lines ?? ["album" as const, "artist" as const]).map((x, i) => (
        <span className={i ? "second" : undefined}>
          {x === "name" ? (props.album ?? props.title) : props[x]}
        </span>
      ))}
    </Link>
  );
};

const AlbumListing = styled("div")<{ wrap: "wrap" | "nowrap" }>`
  display: grid;
  --card-width: min(100%, calc(var(--album-size) - var(--gap)));
  grid-template-columns: ${({ wrap }) =>
    wrap === "wrap" ? "repeat(auto-fill, minmax(var(--card-width), 1fr))" : "none"};
  grid-auto-flow: ${({ wrap }) => wrap === "wrap" ? "row" : "column"};
  grid-auto-columns: var(--card-width);
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  gap: var(--gap);
  padding: var(--gap);
  scroll-padding-left: var(--gap);
  align-items: flex-start;
  & > * {
    scroll-snap-align: start;
  }
`;

const InPageTitle = styled("h3")`
  margin-left: var(--gap);
  margin-top: 2rem;
  margin-bottom: 0.2rem;
  font-size: 2.4rem;
`;

const RecentlyPlayed = () => {
  const library = useContext(LibraryContext);
  const [{ history }] = useContext(StateContext);
  const recents = history
    .slice(-1000)
    .reverse()
    .filter(
      (item) =>
        !item.autoplay &&
        ["skip", "end", "play", "pause"].includes(item.action),
    )
    .map(({ path }) => library.find((x) => x.path == path))
    .filter((item): item is Item => item !== undefined)
    .filter((item) => isMusic(item))
    .map(({ meta }) => meta)
    .reduce(
      (a, n) => {
        const i = a.findIndex(
          (x) =>
            (x.albumartist ?? x.artist) === (n.albumartist ?? n.artist) &&
            n.album !== undefined &&
            x.album === n.album,
        );
        if (i !== -1) a[i] = { ...a[i], title: undefined };
        else a.push(n);
        return a;
      },
      [] as (Omit<MusicMeta, "title"> & { title?: string })[],
    )
    .slice(0, 20);

  const matchables = history
    .slice(-1000)
    .filter(
      (item) =>
        !item.autoplay && ["end", "play", "pause"].includes(item.action),
    )
    .map(({ path }) => library.find((x) => x.path == path))
    .filter((item): item is Item => item !== undefined)
    .filter((item) => isMusic(item))
    .map(({ meta }) => ({
      genre: meta.genre,
      artist: meta.albumartist ?? meta.artist,
    }))
    .reverse()
    .reduce(
      (a, n) => {
        if (!a.artists.includes(n.artist)) a.artists.push(n.artist);
        if (!a.genres.includes(n.genre ?? "") && n.genre)
          a.genres.push(n.genre);
        return a;
      },
      { artists: [] as string[], genres: [] as string[] },
    );

  const shuffledMusic = useMemo<Item<MusicMeta>[]>(
    () => shuffleArray(library.filter(isMusic)),
    [library],
  );
  const suggestions = [
    ...matchables.artists.map((artist) =>
      shuffledMusic.find(
        (x) =>
          (x.meta.albumartist ?? x.meta.artist) === artist &&
          recents.every((recent) => recent.album !== x.meta.album),
      ),
    ),
    ...matchables.genres.map((genre) =>
      shuffledMusic.find(
        (x) =>
          x.meta.genre === genre &&
          recents.every(
            (recent) =>
              recent.artist !== (x.meta.albumartist ?? x.meta.artist),
          ),
      ),
    ),
  ].filter((x) => x !== undefined);
  return recents.length ? (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <InPageTitle>Recently Played</InPageTitle>
      <AlbumListing wrap="nowrap">
        {recents.map((meta) => (
          <Album
            artist={meta.albumartist ?? meta.artist}
            album={meta.album}
            title={meta.title}
            lines={["name", "artist"]}
          />
        ))}
      </AlbumListing>
      <InPageTitle>Suggestions</InPageTitle>
      <AlbumListing wrap="nowrap">
        {suggestions.map(({ meta }) => (
          <Album
            artist={meta.albumartist ?? meta.artist}
            album={meta.album}
            title={meta.title}
            lines={["name", "artist"]}
          />
        ))}
      </AlbumListing>
    </div>
  ) : null;
};

export const ArtistsOverview = ({
  setUiName: _setUiName,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
}) => {
  const library = useContext(LibraryContext);
  const auth = useContext(AuthContext);
  const [path] = useLocation();
  const selected = path.split("/").filter(Boolean).map(decodeURIComponent)[0];
  const menuRef = useScrolledActive<HTMLElement>({}, [selected, library]);

  return (
    <LeftMenuContainer ref={menuRef}>
      {library
        .filter(isMusic)
        .filter(
          ({ mime }) => mime.startsWith("audio") || mime.startsWith("video"),
        )
        .reduce((a, n) => {
          const artist = n.meta.albumartist ?? n.meta.artist;
          return a.includes(artist) ? a : [...a, artist];
        }, [] as string[])
        .sort((a, b) => a.localeCompare(b))
        .map((artist) => (
          <LeftMenuItem
            to={`/${encodeURIAll(artist)}`}
            bg={asURL(
              (
                getCoverArt(library, {
                  meta: { albumartist: artist, artist },
                }) ??
                library.find(
                  (item) =>
                    isMusic(item) &&
                    (item.meta.albumartist ?? item.meta.artist) === artist &&
                    item.mime.startsWith("image"),
                )
              )?.path,
              auth,
            )}
            text={artist}
            active={artist === selected}
          />
        ))}
    </LeftMenuContainer>
  );
};

export const AlbumsOverview = ({
  setUiName,
  artist,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
  artist: string;
}) => {
  useEffect(() => setUiName(artist), [artist]);
  const library = useContext(LibraryContext);
  const [, setState] = useContext(StateContext);

  const all = useMemo(
    () =>
      library
        .filter(isMusic)
        .filter(
          (x) =>
            (x.mime.startsWith("audio") || x.mime.startsWith("video")) &&
            (x.meta.albumartist ?? x.meta.artist) == artist,
        ),
    [library, artist],
  );

  const albums = all
    .reduce(
      (a, n) => {
        const album = n.meta.album;
        return !album || a.some((x) => x[0] === album)
          ? a
          : [...a, [album!, n.meta.date] as [string, string | undefined]];
      },
      [] as [string, string | undefined][],
    )
    .sort(
      (a, b) =>
        (a[1] ?? "").localeCompare(b[1] ?? "") || a[0].localeCompare(b[0]),
    );

  const tracks = all.filter((x) => !x.meta.album);

  const showSections = albums.length > 0 && tracks.length > 0;

  return (
    <>
      {showSections && <h2>Albums</h2>}
      <AlbumListing wrap="wrap">
        {albums.map(([album, date]) => (
          <Album
            key={`${artist} - ${album}`}
            artist={artist}
            album={album}
            date={date?.replace(/.*([0-9]{4}).*/, "$1")}
            lines={["album", "date"]}
          />
        ))}
      </AlbumListing>
      {showSections && <h2>Singles/other tracks</h2>}
      <main className={fileContainerClass}>
        {tracks.map((item) => (
          <ItemContainer>
            <a class="grow" onClick={() => setState(playNow(library, item))}>
              {"title" in item.meta ? item.meta.title : "No title"}
            </a>
          </ItemContainer>
        ))}
      </main>
    </>
  );
};

const AlbumOverviewContainer = styled("div")`
  display: flex;
  flex-direction: column;
  /*flex-wrap: wrap;*/
  @media not ${mobileMediaQuery} {
    flex-direction: row;
    gap: var(--gap);
  }
  & > img,
  & > div.img {
    margin-top: var(--gap);
    width: calc(var(--album-size) - var(--gap));
    height: calc(var(--album-size) - var(--gap));
    aspect-ratio: 1;
    flex-shrink: 0;
    background-color: rgba(128, 128, 128, 0.1);
    object-fit: cover;
    border-radius: var(--border-radius);
  }
  & hr {
    height: 0;
    border: none;
    border-top: 1px solid;
    border-color: color-mix(
      in oklab,
      contrast-color(var(--header-color)) 50%,
      var(--header-color)
    );
    @media ${mobileMediaQuery} {
      width: calc(100vw - 2 * var(--gap));
      align-self: center;
    }
  }
  @media ${mobileMediaQuery} {
    & > img {
      height: unset;
      width: 70%;
      aspect-ratio: 1;
      align-self: center;
    }
    & > div.img {
      display: none;
    }
  }
  & h2,
  & h3 {
    @media ${mobileMediaQuery} {
      text-align: center;
    }
  }
  & a {
    display: flex;
    flex-direction: column;
    & > span {
      height: 50%;
    }
  }
`;

export const AlbumOverview = ({
  setUiName,
  artist,
  album,
  className,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
  artist: string;
  album: string | undefined;
  className?: string;
}) => {
  useEffect(() => setUiName(`${artist} – ${album}`), [artist, album]);
  const library = useContext(LibraryContext);
  const [, setState] = useContext(StateContext);

  const auth = useContext(AuthContext);

  const bg = asURL(
    getCoverArt(library, {
      meta: { artist: artist, album: album },
    })?.path,
    auth,
  );

  const tracks = useMemo(
    () =>
      library
        .filter(isMusic)
        .filter(
          (x) =>
            (x.mime.startsWith("audio") || x.mime.startsWith("video")) &&
            (x.meta.albumartist ?? x.meta.artist) == artist &&
            x.meta.album == album,
        )
        .sort(
          ({ meta: a }, { meta: b }) =>
            (a.discnumber ?? 0) - (b.discnumber ?? 0) ||
            a.tracknumber - b.tracknumber,
        ),
    [library, artist, album],
  );

  const genre = Object.entries(
    tracks
      .map((x) => x.meta.genre)
      .filter((x) => x !== undefined)
      .reduce(
        (a, n) => ((a[n] = (a[n] ?? 0) + 1), a),
        {} as Record<string, number>,
      ),
  ).toSorted(([, a], [, b]) => b - a)[0]?.[0];

  const date = Object.entries(
    tracks
      .map((x) => x.meta.date)
      .filter((x) => x !== undefined)
      .reduce(
        (a, n) => ((a[n] = (a[n] ?? 0) + 1), a),
        {} as Record<string, number>,
      ),
  ).toSorted(([, a], [, b]) => b - a)[0]?.[0];

  const showArtist = tracks.some(
    (item) =>
      "albumartist" in item.meta && item.meta.albumartist != item.meta.artist,
  );

  const path = useLocation()[0]
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);

  const selectedTrack = path[0] === "~" ? undefined : path[0];
  console.log("base", path, selectedTrack);

  return (
    <AlbumOverviewContainer className={className}>
      {bg ? <img loading="lazy" src={bg} /> : <div className="img" />}
      <div style={{ width: "100%" }}>
        <h2>{album}</h2>
        {(genre || date) && (
          <h3>
            {[genre, date]
              .filter(Boolean)
              .join("\u00a0\u00a0\u00a0\u00b7\u00a0\u00a0\u00a0")}
          </h3>
        )}
        <hr />
        {tracks.map((item) => (
          <ItemContainer>
            <span className="square">{item.meta.tracknumber}</span>
            <a
              class={[
                "grow",
                ...(item.meta.title === selectedTrack ? ["active"] : []),
              ].join(" ")}
              onClick={() => setState(playNow(library, item))}
            >
              {showArtist ? (
                <>
                  <span>
                    {"title" in item.meta ? item.meta.title : "No title"}
                  </span>
                  <span style={{ color: "gray" }}>{item.meta.artist}</span>
                </>
              ) : "title" in item.meta ? (
                item.meta.title
              ) : (
                "No title"
              )}
            </a>
          </ItemContainer>
        ))}
      </div>
    </AlbumOverviewContainer>
  );
};

export const LongArtistOverview = ({
  setUiName,
  artist,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
  artist: string;
}) => {
  useEffect(() => setUiName(artist), []);
  const library = useContext(LibraryContext);
  const [, setState] = useContext(StateContext);
  const [path] = useLocation();
  const { base } = useRouter();
  const [selectedAlbum, selectedTrack] = path
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  const menuRef = useScrolledActive<HTMLDivElement>({ block: "start" }, [
    selectedAlbum,
    library,
  ]);

  const all = useMemo(
    () =>
      library
        .filter(isMusic)
        .filter(
          (x) =>
            (x.mime.startsWith("audio") || x.mime.startsWith("video")) &&
            (x.meta.albumartist ?? x.meta.artist) == artist,
        ),
    [library, artist],
  );

  const albums = all
    .reduce(
      (a, n) => {
        const album = n.meta.album;
        return !album || a.some((x) => x[0] === album)
          ? a
          : [...a, [album!, n.meta.date] as [string, string | undefined]];
      },
      [] as [string, string | undefined][],
    )
    .sort(
      (a, b) =>
        (a[1] ?? "").localeCompare(b[1] ?? "") || a[0].localeCompare(b[0]),
    );

  const tracks = all.filter((x) => !x.meta.album);

  const showSections = albums.length > 0 && tracks.length > 0;

  return (
    <div style={{ display: "flex", justifyContent: "center" }}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          margin: "var(--gap) 0",
          gap: "var(--gap)",
        }}
        ref={menuRef}
      >
        {albums.map(([album, date]) => (
          <Router base={`/${encodeURIAll(album)}`}>
            <AlbumOverview
              artist={artist}
              album={album}
              setUiName={setUiName}
              className={album === selectedAlbum ? "active" : undefined}
            />
          </Router>
        ))}
        {showSections && <h2>Singles/other tracks</h2>}
        <main className={fileContainerClass}>
          {tracks.map((item) => (
            <ItemContainer>
              <a
                className={[
                  "grow",
                  ...(item.meta.title === selectedTrack ? ["active"] : []),
                ].join(" ")}
                onClick={() => setState(playNow(library, item))}
              >
                {"title" in item.meta ? item.meta.title : "No title"}
              </a>
            </ItemContainer>
          ))}
        </main>
      </div>
    </div>
  );
};

export const MusicRoutes = ({
  setUiName,
}: {
  setUiName: Dispatch<StateUpdater<string>>;
}) => {
  const [path, navigate] = useLocation();
  const components = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (components.length > 0 && !["artists", "home"].includes(components[0]))
    navigate(`/artists${path}`, { replace: true });
  const isMobile = useMediaQuery(mobileMediaQuery);
  return (
    <Switch>
      <Route path="/home">
        <RecentlyPlayed />
      </Route>
      <Route path="/artists" nest>
        <DesktopRoute path="/">
          <ArtistsOverview setUiName={setUiName} />
        </DesktopRoute>
        <Route path="/:artist" nest>
          {({ artist }: { artist: string }) =>
            isMobile ? (
              <Switch>
                <Route path="/">
                  <AlbumsOverview
                    setUiName={setUiName}
                    artist={decodeURIComponent(artist)}
                  />
                </Route>
                <Route path="/:album" nest>
                  {({ album }: { album: string }) => (
                    <AlbumOverview
                      setUiName={setUiName}
                      artist={decodeURIComponent(artist)}
                      album={decodeURIComponent(album)}
                    />
                  )}
                </Route>
              </Switch>
            ) : (
              <LongArtistOverview
                setUiName={setUiName}
                artist={decodeURIComponent(artist)}
              />
            )
          }
        </Route>
      </Route>
    </Switch>
  );
};
