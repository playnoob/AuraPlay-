# AuraPlay

**AuraPlay** is a modern, audio-only music streaming web application that lets you play **Spotify playlists**, **YouTube playlists**, and **YouTube songs** cleanly without any video distraction.

---

## Features

- **Audio-Only Playback (No Video):** Streams music through an invisible audio engine with full playback controls and zero video clutter.
- **Spotify & YouTube Link Support:** Paste any public Spotify playlist URL, YouTube playlist URL, or single YouTube song link to save and play it.
- **Direct YouTube Song Search:** Search for Arabic or international songs and artists directly inside the **YouTube** tab and start listening instantly.
- **Persistent Bottom Audio Player:** Always-accessible player bar with Play/Pause, Next/Previous, interactive seek bar, shuffle, repeat (`off`, `all`, `one`), and volume/mute controls.
- **Saved Library (SQLite):** Stores your favorite Spotify and YouTube playlists/songs locally in SQLite for quick access, with one-click removal.
- **Fast Track Filtering & Skeleton Loaders:** Filter songs inside any playlist in real time with smooth loading skeletons and toast notifications.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Motion, Lucide React
- **Backend:** Node.js, Express, `tsx`, `yt-search`, Axios
- **Database:** SQLite (`better-sqlite3`)
- **Build Tool:** Vite + esbuild

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Run in Development

```bash
npm run dev
```

The app will start on `http://localhost:3000`.

### 3. Build for Production

```bash
npm run build
npm start
```

---

## Project Structure

- `server.ts` — Express server handling playlist saving, Spotify/YouTube track extraction, YouTube search, and audio resolution.
- `src/App.tsx` — Main React UI with Saved Library, YouTube Search, Tracks view, Toast notifications, and the Persistent Bottom Audio Player.
- `src/db.ts` — SQLite initialization (`history.db`) for saved playlists and songs.
- `src/index.css` — Tailwind CSS v4 theme and base styling.

---

## API Endpoints

- `GET /api/playlist/history` — Fetch all saved Spotify and YouTube items.
- `POST /api/playlist/save` — Save a Spotify playlist, YouTube playlist, or YouTube song URL.
- `DELETE /api/playlist/:id` — Remove a saved item from the library.
- `GET /api/tracks?url=...` — Load tracks from a Spotify playlist or YouTube song/playlist URL.
- `GET /api/youtube/search?q=...` — Search YouTube tracks directly.
- `GET /api/audio/resolve?query=...` — Resolve audio-optimized track candidates for playback.
