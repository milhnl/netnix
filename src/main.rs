use directories::ProjectDirs;
use lazy_static::lazy_static;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::env;
use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::{Component, Path, PathBuf};
use symphonia::core::formats::{probe::Hint, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::StandardTag;
use walkdir::WalkDir;

#[derive(PartialEq)]
enum FileType {
    Music,
    Episode,
    Film,
    Content,
    Unknown,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(untagged, deny_unknown_fields)]
enum Metadata {
    Music {
        #[serde(skip_serializing_if = "Option::is_none")]
        artist: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        albumartist: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        album: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        discnumber: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        tracknumber: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        genre: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        date: Option<String>,
    },
    Film {
        title: String,
    },
    Episode {
        #[serde(skip_serializing_if = "Option::is_none")]
        show: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        season: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        episode: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        language: Option<String>,
    },
    Content {
        #[serde(skip_serializing_if = "Option::is_none")]
        creator: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        date: Option<String>,
    },
    Unknown {},
}

#[derive(Clone, Serialize, Deserialize)]
struct Item {
    path: PathBuf,
    mime: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    meta: Metadata,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration: Option<f64>,
}

#[derive(Serialize)]
struct Library {
    version: u8,
    items: Vec<Item>,
}

mod none_string {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D>(
        deserializer: D,
    ) -> Result<Option<String>, D::Error>
    where
        D: Deserializer<'de>,
    {
        Option::<String>::deserialize(deserializer)
            .map(|codec| codec.filter(|x| x != "none"))
    }
}

#[derive(Deserialize)]
struct YoutubeDl {
    #[serde(default)]
    categories: Vec<String>,
    title: String,
    id: Option<String>,
    extractor: Option<String>,
    channel: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    album_artist: Option<String>,
    track: Option<String>,
    upload_date: Option<String>,
    release_date: Option<String>,
    timestamp: Option<i64>,
    duration: Option<f64>,
    #[serde(default, with = "none_string")]
    vcodec: Option<String>,
    #[serde(default, with = "none_string")]
    acodec: Option<String>,
}

impl YoutubeDl {
    fn archive_id(&self) -> Option<String> {
        let id = self.id.as_deref()?;
        Some(match self.extractor.as_deref() {
            Some(extractor) => format!("{extractor} {id}"),
            None => id.to_string(),
        })
    }
}

#[derive(Serialize, Deserialize)]
struct CachedItem {
    item_id: (u64, std::time::SystemTime),
    sidecar_id: Option<(u64, std::time::SystemTime)>,
    indexed: (Item, Vec<(PathBuf, Metadata)>),
}

type Stamp = (u64, std::time::SystemTime);

fn stamp(path: &Path) -> std::io::Result<Stamp> {
    let meta = fs::metadata(path)?;
    Ok((meta.len(), meta.modified()?))
}

fn find_sidecar(media: &Path) -> std::io::Result<Option<(PathBuf, Stamp)>> {
    use std::ffi::OsString;
    use std::io::ErrorKind;

    let Some(stem) = media.file_stem() else {
        return Ok(None);
    };
    for hidden in [".", ""] {
        let mut name = OsString::from(hidden);
        name.push(stem);
        name.push(".info.json");
        let path = media.with_file_name(name);

        match stamp(&path) {
            Ok(stamp) => return Ok(Some((path, stamp))),
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        }
    }
    Ok(None)
}

fn reuse_or_index_item(
    path: PathBuf,
    cached: Option<CachedItem>,
) -> Option<(PathBuf, CachedItem)> {
    let item_id = stamp(&path).ok()?;
    let (sidecar_path, sidecar_id) = find_sidecar(&path)
        .ok()
        .flatten()
        .map(|(sidecar_path, sidecar_id)| {
            (Some(sidecar_path), Some(sidecar_id))
        })
        .unwrap_or((None, None));
    let entry = match cached {
        Some(x) if x.item_id == item_id && x.sidecar_id == sidecar_id => x,
        _ => CachedItem {
            item_id,
            sidecar_id,
            indexed: get_type(path.clone(), sidecar_path)?,
        },
    };
    Some((path, entry))
}

fn get_mime_type_from_path(path: &Path) -> &'static str {
    match path.extension().and_then(|x| x.to_str()) {
        Some("mkv") => "video/matroska",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("aac") => "audio/aac",
        Some("flac") => "audio/flac",
        Some("m4a") => "audio/mp4",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("jpg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("srt") => "application/x-subrip",
        _ => "application/octet-stream",
    }
}

fn get_mime_type(
    path: &Path,
    vcodec: Option<&str>,
    acodec: Option<&str>,
) -> String {
    if vcodec.is_none() && acodec.is_none() {
        get_mime_type_from_path(path).to_owned()
    } else {
        format!(
            "{};codecs={}",
            get_mime_type_from_path(path),
            (vcodec.into_iter())
                .chain(acodec.into_iter())
                .collect::<Vec<&str>>()
                .join(",")
        )
    }
}

fn get_file_type_from_path(path: &Path) -> FileType {
    path.components()
        .rev()
        .find_map(|x| {
            if let Component::Normal(os_str) = x {
                match os_str
                    .to_str()
                    .unwrap_or_default()
                    .to_lowercase()
                    .as_str()
                {
                    "tv" | "series" | "tv series" => Some(FileType::Episode),
                    "music" => Some(FileType::Music),
                    "films" | "movies" => Some(FileType::Film),
                    "channels" | "creators" | "podcasts" => {
                        Some(FileType::Content)
                    }
                    _ => None,
                }
            } else {
                None
            }
        })
        .unwrap_or(FileType::Unknown)
}

fn parse_song_title(fulltitle: &str) -> (Option<String>, Option<String>) {
    lazy_static! {
        static ref WORKABLE: Regex = Regex::new(" - ").unwrap();
        static ref EXTRACT: Regex = Regex::new("(.*) - (.*)").unwrap();
    };
    (WORKABLE.find_iter(fulltitle).count() == 1)
        .then(|| EXTRACT.captures_iter(fulltitle).next())
        .flatten()
        .map_or((None, None), |cap| {
            (Some((cap[1]).to_string()), Some((cap[2]).to_string()))
        })
}

fn parse_episode_title(path: &Path) -> Metadata {
    lazy_static! {
        static ref EXTRACT: Regex = Regex::new(concat!(
            r"(?:[Ss](?P<s1>[[:digit:]]{2})[Ee](?P<e1>[[:digit:]]{2}))|",
            r"(?:(?P<s2>[[:digit:]]{2})[Xx](?P<e2>[[:digit:]]{2}))|",
            r"(?:(?P<s3>[[:digit:]]{2})\.(?P<e3>[[:digit:]]{2}))",
            r" ?(?P<title>.*)"
        ))
        .unwrap();
    };
    let (language, stem) =
        if path.extension().and_then(|x| x.to_str()) == Some("srt") {
            (
                path.file_stem().and_then(|x| {
                    Some(Path::new(x).extension()?.to_str()?.to_string())
                }),
                path.file_stem().map(Path::new),
            )
        } else {
            (None, Some(path))
        };
    match stem.and_then(|stem| {
        EXTRACT.captures_iter(stem.file_stem()?.to_str()?).next()
    }) {
        Some(cap) => Metadata::Episode {
            show: path.canonicalize().ok().and_then(|x| {
                x.parent()
                    .and_then(|dir| dir.file_name()?.to_str())
                    .map(|x| x.to_string())
            }),
            season: cap
                .name("s1")
                .or_else(|| cap.name("s2"))
                .or_else(|| cap.name("s3"))
                .map(|x| x.as_str().to_string()),
            episode: cap
                .name("e1")
                .or_else(|| cap.name("e2"))
                .or_else(|| cap.name("e3"))
                .map(|x| x.as_str().to_string()),
            title: cap.name("title").map(|x| x.as_str().to_string()),
            language,
        },
        _ => Metadata::Unknown {},
    }
}

fn parse_ytdlp_date(date: Option<&str>) -> Option<String> {
    lazy_static! {
        static ref EXTRACT: Regex = Regex::new(concat!(
            r"(?:(?P<y1>[[:digit:]]{4})(?P<m1>[[:digit:]]{2}))(?P<d1>[[:digit:]]{2})|",
            r"(?:(?P<y2>[[:digit:]]{4})-(?P<m2>[[:digit:]]{2})-(?P<d2>[[:digit:]]{2}))|",
            r"(?:(?P<y3>[[:digit:]]{4}))",
        ))
        .unwrap();
    };
    date.and_then(|date| EXTRACT.captures(date))
        .and_then(|caps| {
            match (
                caps.name("y1")
                    .or_else(|| caps.name("y2"))
                    .or_else(|| caps.name("y3")),
                caps.name("m1").or_else(|| caps.name("m2")),
                caps.name("d1").or_else(|| caps.name("d2")),
            ) {
                (Some(y), Some(m), Some(d)) => Some(format!(
                    "{}-{}-{}",
                    y.as_str(),
                    m.as_str(),
                    d.as_str()
                )),
                (Some(y), _, _) => Some(y.as_str().to_owned()),
                _ => None,
            }
        })
}

fn parse_ytdlp_timestamp(timestamp: Option<i64>) -> Option<String> {
    jiff::Timestamp::from_second(timestamp?)
        .map(|ts| ts.to_string())
        .ok()
}

fn parse_content_title(_path: &Path) -> Metadata {
    Metadata::Unknown {}
}

fn read_media_metadata(path: &Path) -> Option<(Metadata, Option<f64>)> {
    let source = MediaSourceStream::new(
        Box::new(File::open(path).ok()?),
        Default::default(),
    );
    let mut hint = Hint::new();
    if let Some(extension) = path.extension().and_then(|x| x.to_str()) {
        hint.with_extension(extension);
    }
    let mut format = symphonia::default::get_probe()
        .probe(&hint, source, Default::default(), Default::default())
        .ok()?;
    let duration = format
        .default_track(TrackType::Audio)
        .and_then(|track| track.time_base?.calc_duration(track.duration?))
        .map(|time| time.as_secs_f64())
        .filter(|duration| duration.is_finite() && *duration > 0.0);
    let mut artist = None;
    let mut albumartist = None;
    let mut album = None;
    let mut discnumber = None;
    let mut tracknumber = None;
    let mut title = None;
    let mut genre = None;
    let mut release_date = None;
    let mut recording_date = None;
    let mut metadata = format.metadata();
    while let Some(revision) = metadata.current() {
        for tag in &revision.media.tags {
            match &tag.std {
                Some(StandardTag::Artist(value)) => {
                    artist = Some(value.to_string())
                }
                Some(StandardTag::AlbumArtist(value)) => {
                    albumartist = Some(value.to_string())
                }
                Some(StandardTag::Album(value)) => {
                    album = Some(value.to_string())
                }
                Some(StandardTag::DiscNumber(value)) => {
                    discnumber = Some(value.to_string())
                }
                Some(StandardTag::TrackNumber(value)) => {
                    tracknumber = Some(value.to_string())
                }
                Some(StandardTag::TrackTitle(value)) => {
                    title = Some(value.to_string())
                }
                Some(StandardTag::Genre(value)) => {
                    genre = Some(value.to_string())
                }
                Some(StandardTag::ReleaseDate(value)) => {
                    release_date = Some(value.to_string())
                }
                Some(StandardTag::RecordingDate(value)) => {
                    recording_date = Some(value.to_string())
                }
                _ => {}
            }
        }
        if metadata.pop().is_none() {
            break;
        }
    }
    Some((
        Metadata::Music {
            artist,
            albumartist,
            album,
            discnumber,
            tracknumber,
            title,
            genre,
            date: release_date.or(recording_date),
        },
        duration,
    ))
}

fn starts_with_case_insensitive(s: &str, prefix: &str) -> bool {
    s.chars()
        .zip(prefix.chars())
        .all(|(a, b)| a.eq_ignore_ascii_case(&b))
        && s.chars().count() >= prefix.chars().count()
}

fn get_type(
    path: PathBuf,
    sidecar_path: Option<PathBuf>,
) -> Option<(Item, Vec<(PathBuf, Metadata)>)> {
    let get_sidecar = move || -> Option<YoutubeDl> {
        sidecar_path.and_then(|sidecar_path| {
            let reader = BufReader::new(File::open(&sidecar_path).ok()?);
            serde_json::from_reader::<_, YoutubeDl>(reader)
                .map_err(|x| {
                    eprintln!(
                        "Warning: Could not read {sidecar_path:?}: {x:?}",
                    )
                })
                .ok()
        })
    };
    let mut path_meta = Vec::new();
    let item = match path.extension()?.to_str()? {
        "aac" => {
            let mime = get_mime_type_from_path(&path).to_string();
            Some(Item {
                path,
                mime,
                id: None,
                meta: Metadata::Unknown {},
                duration: None,
            })
        }
        "flac" | "mp3" => {
            let (meta, duration) = read_media_metadata(&path)?;
            let (artist, albumartist, album) = match &meta {
                Metadata::Music {
                    artist,
                    albumartist,
                    album,
                    ..
                } => (artist, albumartist, album),
                _ => unreachable!(),
            };
            if let Some(parent) = path.parent() {
                path_meta.push((
                    parent.to_owned(),
                    Metadata::Music {
                        artist: artist.clone(),
                        albumartist: albumartist.clone(),
                        album: album.clone(),
                        discnumber: None,
                        tracknumber: None,
                        title: None,
                        genre: None,
                        date: None,
                    },
                ));
            }
            if let Some(parent) = path.parent().and_then(|x| x.parent()) {
                path_meta.push((
                    parent.to_owned(),
                    Metadata::Music {
                        artist: artist.clone(),
                        albumartist: albumartist.clone(),
                        album: None,
                        discnumber: None,
                        tracknumber: None,
                        title: None,
                        genre: None,
                        date: None,
                    },
                ));
            }
            let mime = get_mime_type_from_path(&path).to_string();
            Some(Item {
                path,
                mime,
                id: None,
                duration,
                meta,
            })
        }
        "wav" => {
            let (meta, duration) = read_media_metadata(&path)
                .unwrap_or((Metadata::Unknown {}, None));
            let mime = get_mime_type_from_path(&path).to_string();
            Some(Item {
                path,
                mime,
                id: None,
                duration,
                meta,
            })
        }
        "m4a" | "mkv" | "mp4" | "webm" => match get_sidecar() {
            Some(yt_json)
                if yt_json.categories.iter().any(|x| x == "Music")
                    || get_file_type_from_path(&path) == FileType::Music =>
            {
                let id = yt_json.archive_id();
                let YoutubeDl {
                    artist,
                    title,
                    track,
                    album,
                    release_date,
                    timestamp,
                    vcodec,
                    acodec,
                    channel,
                    ..
                } = yt_json;
                let (artist, title) = match (artist, track) {
                    (Some(artist), Some(title)) => (Some(artist), Some(title)),
                    (_, _) => parse_song_title(&title),
                };
                let mime =
                    get_mime_type(&path, vcodec.as_deref(), acodec.as_deref());
                let albumartist = yt_json.album_artist.or_else(|| {
                    let channel = channel?;
                    let channel = channel.trim_end_matches(" - Topic");
                    if starts_with_case_insensitive(artist.as_ref()?, channel)
                    {
                        Some(channel.to_string())
                    } else {
                        None
                    }
                });

                let meta = Metadata::Music {
                    artist,
                    albumartist,
                    album,
                    discnumber: None,
                    tracknumber: None,
                    title,
                    genre: None,
                    date: parse_ytdlp_date(release_date.as_deref())
                        .or_else(|| parse_ytdlp_timestamp(timestamp)),
                };
                path_meta.push((path.with_extension(""), meta.clone()));
                Some(Item {
                    path,
                    mime,
                    id,
                    duration: yt_json.duration,
                    meta,
                })
            }
            Some(yt_json)
                if get_file_type_from_path(&path) == FileType::Content =>
            {
                if let Some(parent) = path.parent() {
                    path_meta.push((
                        parent.to_owned(),
                        Metadata::Content {
                            creator: yt_json.channel.clone(),
                            title: None,
                            date: None,
                        },
                    ));
                }
                let date = yt_json
                    .timestamp
                    .and_then(|ts| parse_ytdlp_timestamp(Some(ts)))
                    .or_else(|| {
                        parse_ytdlp_date(yt_json.upload_date.as_deref())
                    });
                let id = yt_json.archive_id();
                let meta = Metadata::Content {
                    creator: yt_json.channel,
                    title: Some(yt_json.title),
                    date: date,
                };
                path_meta.push((path.with_extension(""), meta.clone()));
                let mime = get_mime_type(
                    &path,
                    yt_json.vcodec.as_deref(),
                    yt_json.acodec.as_deref(),
                );
                Some(Item {
                    path,
                    mime,
                    id,
                    duration: yt_json.duration,
                    meta,
                })
            }
            _ => {
                let mime = get_mime_type_from_path(&path).to_string();
                match get_file_type_from_path(&path) {
                    FileType::Music => {
                        let (artist, title) =
                            match path.file_stem().and_then(|x| x.to_str()) {
                                Some(fulltitle) => parse_song_title(fulltitle),
                                _ => (None, None),
                            };
                        Some(Item {
                            path,
                            mime,
                            id: None,
                            duration: None,
                            meta: {
                                Metadata::Music {
                                    artist,
                                    albumartist: None,
                                    album: None,
                                    discnumber: None,
                                    tracknumber: None,
                                    title,
                                    genre: None,
                                    date: None,
                                }
                            },
                        })
                    }
                    FileType::Film => {
                        let title = path.file_stem()?.to_str()?.to_string();
                        Some(Item {
                            path,
                            mime,
                            id: None,
                            duration: None,
                            meta: Metadata::Film { title },
                        })
                    }
                    FileType::Episode => {
                        let meta = parse_episode_title(&path);
                        if let (Some(parent), Metadata::Episode { show, .. }) =
                            (path.parent(), &meta)
                        {
                            path_meta.push((
                                parent.to_owned(),
                                Metadata::Episode {
                                    show: show.clone(),
                                    title: None,
                                    season: None,
                                    episode: None,
                                    language: None,
                                },
                            ));
                        }
                        Some(Item {
                            path,
                            mime,
                            id: None,
                            duration: None,
                            meta,
                        })
                    }
                    FileType::Content => {
                        let meta = parse_content_title(&path);
                        if let Some(parent) = path.parent() {
                            path_meta.push((parent.to_owned(), meta.clone()));
                        }
                        Some(Item {
                            path,
                            mime,
                            id: None,
                            duration: None,
                            meta,
                        })
                    }
                    FileType::Unknown => {
                        eprintln!("Info: Skipping, type unknown: {path:?}");
                        None
                    }
                }
            }
        },
        "srt" => {
            let mime = get_mime_type_from_path(&path).to_string();
            let meta = match get_file_type_from_path(&path) {
                FileType::Film => Metadata::Film {
                    title: path.file_stem()?.to_str()?.to_string(),
                },
                FileType::Episode => parse_episode_title(&path),
                _ => Metadata::Unknown {},
            };
            Some(Item {
                path,
                mime,
                id: None,
                duration: None,
                meta,
            })
        }
        "jpg" | "webp" | "png" => Some(Item {
            mime: get_mime_type_from_path(&path).to_string(),
            path,
            id: None,
            duration: None,
            meta: Metadata::Unknown {},
        }),
        _ => None,
    }?;
    Some((item, path_meta))
}

fn resolve_artwork(
    mut item: Item,
    path_meta: &HashMap<PathBuf, Metadata>,
) -> Option<Item> {
    let path = &item.path;
    match path.extension().and_then(|x| x.to_str()) {
        Some("jpg" | "webp" | "png") => {
            if path.file_stem() == Some(OsStr::new("folder")) {
                if let Some(folder) = path.parent() {
                    if let Some(meta) = path_meta.get(folder) {
                        item.meta = meta.clone();
                        return Some(item);
                    }
                }
            } else if let Some(meta) = (if let (Some(folder), Some(stem)) =
                (path.parent(), path.file_stem())
            {
                stem.to_str()
                    .map(|x| x.replacen('.', "", 1))
                    .map(|x| folder.join(x))
            } else {
                None
            })
            .and_then(|x| path_meta.get(&x))
            {
                item.meta = meta.clone();
                return Some(item);
            }
            None
        }
        _ => Some(item),
    }
}

fn atomic_write(path: &Path, content: &impl Serialize) -> io::Result<()> {
    let tmp = path.with_added_extension(format!("{}.tmp", std::process::id()));
    let file = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
    let mut writer = BufWriter::new(file);
    let result = serde_json::to_writer(&mut writer, content)
        .map_err(io::Error::other)
        .and_then(|_| writer.write_all(b"\n"))
        .and_then(|_| writer.flush());
    drop(writer);
    result
        .and_then(|_| fs::rename(&tmp, path))
        .inspect_err(|_| {
            let _ = fs::remove_file(&tmp);
        })
}

fn main() {
    let root = env::args()
        .nth(1)
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(&env::var("NETNIX_LOCAL_ROOT").ok()?)))
        .or_else(|| {
            Some(
                ProjectDirs::from("nl", "milh", "netnix")?
                    .cache_dir()
                    .to_path_buf()
                    .join("library"),
            )
        })
        .expect("Could not determine default library, provide one manually.");
    let root = std::path::absolute(root).unwrap();
    assert!(root.is_dir(), "Library is not a folder");
    let cache_path = root.join(".ump-cache.json");
    let mut cache = File::open(&cache_path)
        .ok()
        .and_then(|file| {
            serde_json::from_reader::<_, HashMap<PathBuf, CachedItem>>(
                BufReader::new(file),
            )
            .ok()
        })
        .unwrap_or_default();
    let (items, path_meta, new_cache) = WalkDir::new(&root)
        .min_depth(1)
        .into_iter()
        .filter_map(|v| v.ok())
        .map(|entry| {
            let path = entry.into_path();
            let cached = cache.remove(&path);
            (path, cached)
        })
        .filter_map(|(path, cached)| reuse_or_index_item(path, cached))
        .fold(
            (Vec::new(), HashMap::new(), HashMap::new()),
            |(mut items, mut path_meta, mut new_cache), (path, entry)| {
                let (item, metadata) = entry.indexed.clone();
                new_cache.insert(path, entry);
                items.push(item);
                for (path, meta) in metadata {
                    path_meta.entry(path).or_insert(meta);
                }
                (items, path_meta, new_cache)
            },
        );
    let library = Library {
        version: 0,
        items: items
            .into_iter()
            .filter_map(|item| resolve_artwork(item, &path_meta))
            .map(|mut item| {
                item.path =
                    item.path.strip_prefix(&root).unwrap().to_path_buf();
                item
            })
            .collect(),
    };
    atomic_write(&root.join(".ump-library.json"), &library)
        .expect("Could not write library index");
    let _ = atomic_write(&cache_path, &new_cache);
}
