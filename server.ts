import express from "express";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import path from "path";
import yts from "yt-search";
import db from "./src/db.js";
import { fileURLToPath } from "url";

dotenv.config();

const getDirname = () => {
  if (typeof __dirname !== "undefined") {
    return __dirname;
  }
  // @ts-ignore
  return path.dirname(fileURLToPath(import.meta.url));
};

const appDir = getDirname();

interface AudioCandidate {
  videoId: string;
  title: string;
  author: string;
  seconds: number;
}

const audioCache = new Map<string, AudioCandidate[]>();

function findAllByKey(obj: any, key: string, out: any[] = []): any[] {
  if (!obj || typeof obj !== "object") return out;
  if (obj[key]) out.push(obj[key]);
  if (Array.isArray(obj)) {
    for (const item of obj) findAllByKey(item, key, out);
  } else {
    for (const val of Object.values(obj)) findAllByKey(val, key, out);
  }
  return out;
}

function parseDurationToMs(text?: string): number {
  if (!text || typeof text !== "string") return 0;
  const parts = text.trim().split(":").map((p) => Number(p));
  if (parts.some((n) => isNaN(n))) return 0;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return 0;
}

function extractSpotifyPlaylistId(rawUrl: string): string | null {
  const url = rawUrl.trim();
  if (url.includes("spotify:playlist:")) {
    const id = url.split("spotify:playlist:")[1]?.split(/[?/\s]/)[0];
    return id && /^[a-zA-Z0-9]+$/.test(id) ? id : null;
  }
  if (url.includes("spotify.com") && url.includes("/playlist/")) {
    const id = url.split("/playlist/")[1]?.split(/[?/\s]/)[0];
    return id && /^[a-zA-Z0-9]+$/.test(id) ? id : null;
  }
  return null;
}

function parseYouTubeUrl(rawUrl: string): {
  type: "playlist" | "video";
  id: string;
  canonicalUrl: string;
} | null {
  try {
    const trimmed = rawUrl.trim();
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.toLowerCase();

    if (!host.includes("youtube.com") && !host.includes("youtu.be")) {
      return null;
    }

    const listId = u.searchParams.get("list");
    let videoId = u.searchParams.get("v");

    if (host.includes("youtu.be")) {
      videoId = u.pathname.split("/").filter(Boolean)[0] || null;
    } else if (u.pathname.startsWith("/shorts/")) {
      videoId = u.pathname.split("/shorts/")[1]?.split(/[?/]/)[0] || null;
    } else if (u.pathname.startsWith("/embed/")) {
      videoId = u.pathname.split("/embed/")[1]?.split(/[?/]/)[0] || null;
    }

    // Explicit playlist URL or watch URL with a standard playlist ID
    if (
      listId &&
      (u.pathname.startsWith("/playlist") ||
        listId.startsWith("PL") ||
        listId.startsWith("OLAK") ||
        !videoId)
    ) {
      return {
        type: "playlist",
        id: listId,
        canonicalUrl: `https://www.youtube.com/playlist?list=${listId}`,
      };
    }

    if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return {
        type: "video",
        id: videoId,
        canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      };
    }

    return null;
  } catch {
    return null;
  }
}

async function fetchYouTubePlaylistTracks(listId: string) {
  const res = await axios.get(`https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
      Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+667",
    },
    timeout: 12000,
  });

  const match = res.data.match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!match) {
    throw new Error("Could not parse YouTube playlist data.");
  }

  const data = JSON.parse(match[1]);
  const playlistTitle =
    data?.metadata?.playlistMetadataRenderer?.title ||
    data?.header?.playlistHeaderRenderer?.title?.simpleText ||
    "YouTube Playlist";

  // New YouTube lockupViewModel layout
  const lockups = findAllByKey(data.contents, "lockupViewModel");
  let songs: any[] = [];

  if (lockups.length > 0) {
    songs = lockups
      .map((l: any, idx: number) => {
        const videoId = l.contentId;
        const title = l.metadata?.lockupMetadataViewModel?.title?.content || "";
        const artist =
          l.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
            ?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || "YouTube";
        const durationText =
          l.contentImage?.thumbnailViewModel?.overlays?.[0]
            ?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text || "";
        const thumb =
          l.contentImage?.thumbnailViewModel?.image?.sources?.slice(-1)?.[0]?.url ||
          (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");

        return {
          id: videoId || `yt-${listId}-${idx}`,
          videoId,
          source: "youtube",
          title,
          artist,
          full: artist && !title.toLowerCase().includes(artist.toLowerCase())
            ? `${title} - ${artist}`
            : title,
          albumArt: thumb,
          duration_ms: parseDurationToMs(durationText),
        };
      })
      .filter((s: any) => s.videoId && s.title);
  } else {
    // Classic playlistVideoRenderer layout fallback
    const renderers = findAllByKey(data.contents, "playlistVideoRenderer");
    songs = renderers
      .map((v: any, idx: number) => {
        const videoId = v.videoId;
        const title = v.title?.runs?.[0]?.text || v.title?.simpleText || "";
        const artist = v.shortBylineText?.runs?.[0]?.text || "YouTube";
        const seconds = Number(v.lengthSeconds) || 0;
        const thumb =
          v.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ||
          (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");

        return {
          id: videoId || `yt-${listId}-${idx}`,
          videoId,
          source: "youtube",
          title,
          artist,
          full: artist && !title.toLowerCase().includes(artist.toLowerCase())
            ? `${title} - ${artist}`
            : title,
          albumArt: thumb,
          duration_ms: seconds * 1000,
        };
      })
      .filter((s: any) => s.videoId && s.title);
  }

  const playlistImage = songs[0]?.albumArt || "";
  return { songs, playlistTitle, playlistImage };
}

function scoreVideoCandidate(
  video: any,
  queryLower: string,
  targetSeconds: number | null
): number {
  const titleLower = (video.title || "").toLowerCase();
  const authorLower = (video.author?.name || "").toLowerCase();
  const seconds = Number(video.seconds) || 0;

  let score = 0;

  if (seconds < 30 || seconds > 720) score -= 50;
  if (authorLower.includes("- topic")) score += 35;
  if (titleLower.includes("official audio")) score += 30;
  else if (titleLower.includes("audio")) score += 18;
  if (titleLower.includes("lyrics")) score += 12;

  if (
    !queryLower.includes("live") &&
    (titleLower.includes(" live") || titleLower.includes("(live"))
  ) {
    score -= 25;
  }
  if (!queryLower.includes("cover") && titleLower.includes("cover")) {
    score -= 25;
  }
  if (!queryLower.includes("remix") && titleLower.includes("remix")) {
    score -= 20;
  }
  if (
    titleLower.includes("official video") ||
    titleLower.includes("music video") ||
    titleLower.includes("official music video")
  ) {
    score -= 15;
  }
  if (
    titleLower.includes("1 hour") ||
    titleLower.includes("slowed") ||
    titleLower.includes("sped up") ||
    titleLower.includes("nightcore") ||
    titleLower.includes("instrumental") ||
    titleLower.includes("karaoke")
  ) {
    if (!queryLower.includes("instrumental") && !queryLower.includes("karaoke")) {
      score -= 35;
    }
  }

  if (targetSeconds && targetSeconds > 0 && seconds > 0) {
    const diff = Math.abs(seconds - targetSeconds);
    if (diff <= 5) score += 30;
    else if (diff <= 15) score += 15;
    else if (diff > 60) score -= 25;
  }

  return score;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());
  app.use(cookieParser());

  // ==========================================
  // Playlist & YouTube Link Save / History API
  // ==========================================
  app.post("/api/playlist/save", async (req, res) => {
    try {
      const rawUrl = req.body?.url;
      if (!rawUrl || typeof rawUrl !== "string" || !rawUrl.trim()) {
        return res.status(400).json({ error: "Please enter a Spotify or YouTube URL." });
      }

      const spotifyId = extractSpotifyPlaylistId(rawUrl);
      const ytParsed = !spotifyId ? parseYouTubeUrl(rawUrl) : null;

      if (!spotifyId && !ytParsed) {
        return res.status(400).json({
          error:
            "Unsupported link. Paste a Spotify playlist URL or a YouTube song/playlist URL.",
        });
      }

      if (spotifyId) {
        const canonicalUrl = `https://open.spotify.com/playlist/${spotifyId}`;
        const existing = db
          .prepare("SELECT * FROM spotify_requests WHERE playlist_url LIKE ? LIMIT 1")
          .get(`%${spotifyId}%`) as any;

        if (existing) {
          return res.json({
            status: "success",
            title: existing.playlist_title,
            image: existing.playlist_image,
            alreadySaved: true,
          });
        }

        const oembedRes = await axios.get(
          `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
          { timeout: 10000 }
        );
        const title = oembedRes.data?.title || "Spotify Playlist";
        const image = oembedRes.data?.thumbnail_url || "";

        db.prepare(
          "INSERT INTO spotify_requests (playlist_url, playlist_title, playlist_image) VALUES (?, ?, ?)"
        ).run(canonicalUrl, title, image);

        return res.json({ status: "success", title, image });
      }

      // YouTube Playlist or Single Video
      if (ytParsed) {
        const existing = db
          .prepare("SELECT * FROM spotify_requests WHERE playlist_url LIKE ? LIMIT 1")
          .get(`%${ytParsed.id}%`) as any;

        if (existing) {
          return res.json({
            status: "success",
            title: existing.playlist_title,
            image: existing.playlist_image,
            alreadySaved: true,
          });
        }

        let title = "YouTube Audio";
        let image = "";

        if (ytParsed.type === "playlist") {
          const ytData = await fetchYouTubePlaylistTracks(ytParsed.id);
          if (ytData.songs.length === 0) {
            return res.status(400).json({
              error: "No tracks found in this YouTube playlist. Make sure it is public.",
            });
          }
          title = ytData.playlistTitle;
          image = ytData.playlistImage;
        } else {
          const video = await yts({ videoId: ytParsed.id });
          title = video?.title || "YouTube Song";
          image =
            video?.thumbnail ||
            video?.image ||
            `https://i.ytimg.com/vi/${ytParsed.id}/hqdefault.jpg`;
        }

        db.prepare(
          "INSERT INTO spotify_requests (playlist_url, playlist_title, playlist_image) VALUES (?, ?, ?)"
        ).run(ytParsed.canonicalUrl, title, image);

        return res.json({ status: "success", title, image });
      }
    } catch (error: any) {
      console.error("Save playlist error:", error.message);
      res.status(500).json({
        error: "Failed to save link. Make sure the playlist or video is public.",
      });
    }
  });

  app.get("/api/playlist/history", (req, res) => {
    try {
      const stmt = db.prepare("SELECT * FROM spotify_requests ORDER BY id DESC");
      const history = stmt.all();
      res.json({ history });
    } catch {
      res.status(500).json({ error: "Failed to fetch history" });
    }
  });

  app.delete("/api/playlist/:id", (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ error: "Invalid playlist ID" });
      }
      const result = db.prepare("DELETE FROM spotify_requests WHERE id = ?").run(id);
      if (result.changes === 0) {
        return res.status(404).json({ error: "Playlist not found" });
      }
      res.json({ status: "success" });
    } catch {
      res.status(500).json({ error: "Failed to delete playlist" });
    }
  });

  // ==========================================
  // Tracks API (Spotify Playlists + YouTube Playlists/Songs)
  // ==========================================
  app.get("/api/tracks", async (req, res) => {
    try {
      const { url } = req.query;
      if (!url || typeof url !== "string") {
        return res.status(400).json({ error: "URL is required" });
      }

      const spotifyId = extractSpotifyPlaylistId(url);
      if (spotifyId) {
        const embedUrl = `https://open.spotify.com/embed/playlist/${spotifyId}`;
        let embedRes;
        let retries = 3;

        while (retries > 0) {
          try {
            embedRes = await axios.get(embedUrl, {
              headers: {
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
                "Accept-Language": "en-US,en;q=0.9",
              },
              timeout: 10000,
            });
            break;
          } catch (err: any) {
            retries--;
            if (retries === 0) throw err;
            await new Promise((r) => setTimeout(r, (3 - retries) * 800));
          }
        }

        if (!embedRes) {
          throw new Error("Failed to fetch playlist after retries");
        }

        const match = embedRes.data.match(
          /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/
        );
        let songs: any[] = [];
        let playlistTitle = "Playlist Tracks";
        let playlistImage = "";

        if (match) {
          const data = JSON.parse(match[1]);
          const entity = data?.props?.pageProps?.state?.data?.entity || {};
          playlistTitle = entity?.name || entity?.title || playlistTitle;
          playlistImage = entity?.coverArt?.sources?.[0]?.url || "";
          const trackList = entity?.trackList || [];

          songs = trackList
            .map((t: any, index: number) => {
              const title = t.title || "";
              const subtitle = t.subtitle || "";
              return {
                id: t.uri || t.id || `${spotifyId}-${index}`,
                source: "spotify",
                title,
                artist: subtitle,
                full: subtitle ? `${title} - ${subtitle}` : title,
                albumArt: t.coverArt?.sources?.[0]?.url || playlistImage || "",
                duration_ms: t.duration || 0,
              };
            })
            .filter((s: any) => s.title);
        }

        if (songs.length === 0) {
          return res.status(400).json({
            error: "No tracks found. Make sure the playlist is public and not empty.",
          });
        }

        return res.json({ songs, playlistTitle, playlistImage });
      }

      const ytParsed = parseYouTubeUrl(url);
      if (ytParsed) {
        if (ytParsed.type === "playlist") {
          const ytData = await fetchYouTubePlaylistTracks(ytParsed.id);
          if (ytData.songs.length === 0) {
            return res.status(400).json({
              error: "No tracks found in this YouTube playlist.",
            });
          }
          return res.json(ytData);
        } else {
          const video = await yts({ videoId: ytParsed.id });
          if (!video || !video.title) {
            return res.status(404).json({ error: "YouTube song not found." });
          }
          const track = {
            id: video.videoId,
            videoId: video.videoId,
            source: "youtube",
            title: video.title,
            artist: video.author?.name || "YouTube",
            full: video.title,
            albumArt:
              video.thumbnail ||
              video.image ||
              `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
            duration_ms: (video.seconds || 0) * 1000,
          };
          return res.json({
            songs: [track],
            playlistTitle: video.title,
            playlistImage: track.albumArt,
          });
        }
      }

      return res.status(400).json({ error: "Invalid Spotify or YouTube URL" });
    } catch (error: any) {
      console.error("Tracks fetch error:", error.message);
      res.status(500).json({ error: "Failed to fetch tracks." });
    }
  });

  // ==========================================
  // Direct YouTube Audio Search API
  // ==========================================
  app.get("/api/youtube/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      return res.status(400).json({ error: "Search query is required" });
    }

    try {
      let result = await yts(q);
      if (!result?.videos || result.videos.length === 0) {
        result = await yts(q);
      }
      const videos = (result?.videos || [])
        .filter((v: any) => v?.videoId && (v.seconds || 0) >= 20 && (v.seconds || 0) <= 1800)
        .slice(0, 20)
        .map((v: any) => ({
          id: v.videoId,
          videoId: v.videoId,
          source: "youtube",
          title: v.title,
          artist: v.author?.name || "YouTube",
          full: v.title,
          albumArt: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          duration_ms: (v.seconds || 0) * 1000,
        }));

      res.json({ songs: videos });
    } catch (error: any) {
      console.error("YouTube search error:", error.message);
      res.status(500).json({ error: "Failed to search YouTube" });
    }
  });

  // ==========================================
  // Audio-Only Resolution API
  // ==========================================
  app.get("/api/audio/resolve", async (req, res) => {
    const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
    const durationMs = Number(req.query.durationMs) || 0;
    const targetSeconds = durationMs > 0 ? Math.round(durationMs / 1000) : null;

    if (!query) {
      return res.status(400).json({ error: "Query is required" });
    }

    const cacheKey = `${query.toLowerCase()}::${targetSeconds || 0}`;
    if (audioCache.has(cacheKey)) {
      return res.json({ candidates: audioCache.get(cacheKey) });
    }

    try {
      const queryLower = query.toLowerCase();
      const [audioSearch, plainSearch] = await Promise.allSettled([
        yts(`${query} official audio`),
        yts(query),
      ]);

      const rawVideos: any[] = [];
      if (audioSearch.status === "fulfilled" && audioSearch.value?.videos) {
        rawVideos.push(...audioSearch.value.videos.slice(0, 6));
      }
      if (plainSearch.status === "fulfilled" && plainSearch.value?.videos) {
        rawVideos.push(...plainSearch.value.videos.slice(0, 6));
      }

      const seenIds = new Set<string>();
      const uniqueVideos = rawVideos.filter((v) => {
        if (!v?.videoId || seenIds.has(v.videoId)) return false;
        seenIds.add(v.videoId);
        return true;
      });

      const ranked = uniqueVideos
        .map((v) => ({
          video: v,
          score: scoreVideoCandidate(v, queryLower, targetSeconds),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(({ video }) => ({
          videoId: video.videoId as string,
          title: video.title as string,
          author: (video.author?.name || "") as string,
          seconds: Number(video.seconds) || 0,
        }));

      if (ranked.length === 0) {
        return res.status(404).json({ error: "No matching audio source found" });
      }

      if (audioCache.size >= 500) {
        const firstKey = audioCache.keys().next().value;
        if (firstKey) audioCache.delete(firstKey);
      }
      audioCache.set(cacheKey, ranked);

      res.json({ candidates: ranked });
    } catch (error: any) {
      console.error("Audio resolve error:", error.message);
      res.status(500).json({ error: "Failed to resolve audio track" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(appDir, "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
