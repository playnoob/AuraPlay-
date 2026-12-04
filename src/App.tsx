import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Home as HomeIcon,
  Search,
  Library,
  Music,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ListMusic,
  Trash2,
  CheckCircle,
  AlertCircle,
  X,
  Shuffle,
  Repeat,
  Repeat1,
  Loader2,
  Headphones,
} from 'lucide-react';

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface PlaylistHistory {
  id: number;
  playlist_url: string;
  playlist_title: string;
  playlist_image: string;
}

interface Track {
  id: string;
  videoId?: string;
  source?: 'spotify' | 'youtube';
  title: string;
  artist: string;
  full: string;
  albumArt: string;
  duration_ms: number;
}

interface AudioCandidate {
  videoId: string;
  title: string;
  author: string;
  seconds: number;
}

type RepeatMode = 'off' | 'all' | 'one';

export default function App() {
  const [activeTab, setActiveTab] = useState<'home' | 'search' | 'library'>('home');
  const [urlInput, setUrlInput] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [history, setHistory] = useState<PlaylistHistory[]>([]);

  // Search YouTube State
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Library / Active Queue State
  const [activePlaylistUrl, setActivePlaylistUrl] = useState<string | null>(null);
  const [activePlaylistTitle, setActivePlaylistTitle] = useState<string>('Playlist Tracks');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [trackFilter, setTrackFilter] = useState('');
  const [loadingTracks, setLoadingTracks] = useState(false);

  // Player State
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [toasts, setToasts] = useState<Toast[]>([]);

  // Hidden Audio-Only Engine Refs
  const playerRef = useRef<any>(null);
  const playerReadyRef = useRef(false);
  const pendingVideoIdRef = useRef<string | null>(null);
  const playRequestIdRef = useRef(0);
  const candidatesRef = useRef<AudioCandidate[]>([]);
  const candidateIdxRef = useRef(0);
  const fallbackFetchedRef = useRef(false);

  // Fresh State Refs for YT callbacks
  const tracksRef = useRef<Track[]>(tracks);
  const currentIndexRef = useRef<number>(currentTrackIndex);
  const isShuffleRef = useRef(isShuffle);
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  const isSeekingRef = useRef(isSeeking);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);

  tracksRef.current = tracks;
  currentIndexRef.current = currentTrackIndex;
  isShuffleRef.current = isShuffle;
  repeatModeRef.current = repeatMode;
  isSeekingRef.current = isSeeking;
  volumeRef.current = volume;
  isMutedRef.current = isMuted;

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/playlist/history');
      if (!res.ok) throw new Error('Failed to load playlists');
      const data = await res.json();
      if (data.history) setHistory(data.history);
    } catch (err) {
      console.error('Failed to fetch history', err);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const loadVideoIntoPlayer = useCallback((videoId: string) => {
    if (playerReadyRef.current && playerRef.current) {
      try {
        playerRef.current.loadVideoById(videoId);
        playerRef.current.playVideo();
      } catch (e) {
        console.error('Player load error:', e);
      }
    } else {
      pendingVideoIdRef.current = videoId;
    }
  }, []);

  const playTrack = useCallback(
    async (index: number, overrideList?: Track[]) => {
      const list = overrideList ?? tracksRef.current;
      if (overrideList) {
        setTracks(overrideList);
        tracksRef.current = overrideList;
      }
      if (index < 0 || index >= list.length) return;

      const requestId = ++playRequestIdRef.current;
      const track = list[index];

      setCurrentTrackIndex(index);
      currentIndexRef.current = index;
      setIsLoadingAudio(true);
      setIsPlaying(false);
      setProgress(0);
      setDuration(track.duration_ms ? track.duration_ms / 1000 : 0);
      fallbackFetchedRef.current = false;

      // If track already has a YouTube videoId, start immediately!
      if (track.videoId) {
        candidatesRef.current = [
          {
            videoId: track.videoId,
            title: track.title,
            author: track.artist,
            seconds: Math.round((track.duration_ms || 0) / 1000),
          },
        ];
        candidateIdxRef.current = 0;
        loadVideoIntoPlayer(track.videoId);
        return;
      }

      try {
        const res = await fetch(
          `/api/audio/resolve?query=${encodeURIComponent(track.full)}&durationMs=${track.duration_ms || 0}`
        );
        const data = await res.json();

        if (requestId !== playRequestIdRef.current) return;

        if (!res.ok || !data.candidates?.length) {
          throw new Error(data.error || 'No audio source found');
        }

        candidatesRef.current = data.candidates;
        candidateIdxRef.current = 0;
        fallbackFetchedRef.current = true;
        loadVideoIntoPlayer(data.candidates[0].videoId);
      } catch (err) {
        if (requestId !== playRequestIdRef.current) return;
        console.error('Audio resolve error:', err);
        setIsLoadingAudio(false);
        showToast(`Could not play "${track.title}". Skipping...`, 'error');

        if (index + 1 < list.length) {
          setTimeout(() => {
            if (requestId === playRequestIdRef.current) {
              playTrack(index + 1);
            }
          }, 1200);
        }
      }
    },
    [loadVideoIntoPlayer, showToast]
  );

  const playNext = useCallback(() => {
    const list = tracksRef.current;
    if (list.length === 0) return;

    const current = currentIndexRef.current;

    if (isShuffleRef.current && list.length > 1) {
      let nextIdx = Math.floor(Math.random() * list.length);
      if (nextIdx === current) {
        nextIdx = (current + 1) % list.length;
      }
      playTrack(nextIdx);
      return;
    }

    if (current + 1 < list.length) {
      playTrack(current + 1);
    } else if (repeatModeRef.current === 'all') {
      playTrack(0);
    } else {
      setIsPlaying(false);
      setIsLoadingAudio(false);
    }
  }, [playTrack]);

  const playPrev = useCallback(() => {
    const list = tracksRef.current;
    if (list.length === 0) return;

    if (playerReadyRef.current && playerRef.current) {
      try {
        const currentTime = playerRef.current.getCurrentTime?.() || 0;
        if (currentTime > 3) {
          playerRef.current.seekTo(0, true);
          setProgress(0);
          return;
        }
      } catch {
        // ignore
      }
    }

    const current = currentIndexRef.current;
    if (current > 0) {
      playTrack(current - 1);
    } else if (repeatModeRef.current === 'all') {
      playTrack(list.length - 1);
    } else {
      playTrack(0);
    }
  }, [playTrack]);

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;

  // Initialize hidden YouTube Audio-Only IFrame API
  useEffect(() => {
    let destroyed = false;

    const initPlayer = () => {
      if (destroyed || !window.YT || !window.YT.Player) return;
      if (playerRef.current) return;

      playerRef.current = new window.YT.Player('spotx-audio-engine', {
        height: '1',
        width: '1',
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (event: any) => {
            if (destroyed) return;
            playerReadyRef.current = true;
            event.target.setVolume(Math.round(volumeRef.current * 100));
            if (isMutedRef.current) {
              event.target.mute();
            } else {
              event.target.unMute();
            }
            if (pendingVideoIdRef.current) {
              const vid = pendingVideoIdRef.current;
              pendingVideoIdRef.current = null;
              event.target.loadVideoById(vid);
              event.target.playVideo();
            }
          },
          onStateChange: (event: any) => {
            if (destroyed) return;
            const state = event.data;
            if (state === 1) {
              setIsPlaying(true);
              setIsLoadingAudio(false);
              const d = event.target.getDuration?.();
              if (d && d > 0) setDuration(d);
            } else if (state === 2) {
              setIsPlaying(false);
              setIsLoadingAudio(false);
            } else if (state === 3) {
              setIsLoadingAudio(true);
            } else if (state === 0) {
              setIsPlaying(false);
              setIsLoadingAudio(false);
              if (repeatModeRef.current === 'one') {
                event.target.seekTo(0, true);
                event.target.playVideo();
              } else {
                playNextRef.current();
              }
            }
          },
          onError: async () => {
            if (destroyed) return;
            const nextCandIdx = candidateIdxRef.current + 1;
            const candidates = candidatesRef.current;
            if (nextCandIdx < candidates.length) {
              candidateIdxRef.current = nextCandIdx;
              playerRef.current?.loadVideoById(candidates[nextCandIdx].videoId);
              playerRef.current?.playVideo();
              return;
            }

            // If primary YouTube videoId failed embed, resolve alternative audio uploads
            const currentTrack = tracksRef.current[currentIndexRef.current];
            if (currentTrack && !fallbackFetchedRef.current) {
              fallbackFetchedRef.current = true;
              const reqId = playRequestIdRef.current;
              try {
                const res = await fetch(
                  `/api/audio/resolve?query=${encodeURIComponent(currentTrack.full)}&durationMs=${currentTrack.duration_ms || 0}`
                );
                const data = await res.json();
                if (destroyed || reqId !== playRequestIdRef.current) return;
                const alts: AudioCandidate[] = (data.candidates || []).filter(
                  (c: AudioCandidate) => c.videoId !== currentTrack.videoId
                );
                if (alts.length > 0) {
                  candidatesRef.current = alts;
                  candidateIdxRef.current = 0;
                  playerRef.current?.loadVideoById(alts[0].videoId);
                  playerRef.current?.playVideo();
                  return;
                }
              } catch {
                // fall through to skip
              }
            }

            setIsLoadingAudio(false);
            setIsPlaying(false);
            showToast('Audio source unavailable for this track. Skipping...', 'error');
            playNextRef.current();
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
      if (!document.getElementById('yt-iframe-api-script')) {
        const script = document.createElement('script');
        script.id = 'yt-iframe-api-script';
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        document.head.appendChild(script);
      }
    }

    return () => {
      destroyed = true;
      if (playerRef.current?.destroy) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
        playerReadyRef.current = false;
      }
    };
  }, [showToast]);

  // Progress polling
  useEffect(() => {
    const interval = setInterval(() => {
      if (!playerReadyRef.current || !playerRef.current || isSeekingRef.current) return;
      try {
        const state = playerRef.current.getPlayerState?.();
        if (state === 1) {
          const currentTime = playerRef.current.getCurrentTime?.() || 0;
          const totalDuration = playerRef.current.getDuration?.() || 0;
          setProgress(currentTime);
          if (totalDuration > 0) setDuration(totalDuration);
        }
      } catch {
        // ignore
      }
    }, 250);

    return () => clearInterval(interval);
  }, []);

  // Volume & Mute Sync
  useEffect(() => {
    if (!playerReadyRef.current || !playerRef.current) return;
    try {
      playerRef.current.setVolume(Math.round(volume * 100));
      if (isMuted || volume === 0) {
        playerRef.current.mute();
      } else {
        playerRef.current.unMute();
      }
    } catch {
      // ignore
    }
  }, [volume, isMuted]);

  const handleSavePlaylist = async () => {
    if (!urlInput.trim() || savingPlaylist) return;
    setSavingPlaylist(true);
    try {
      const res = await fetch('/api/playlist/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setUrlInput('');
        await fetchHistory();
        showToast(
          data.alreadySaved ? 'Already in your saved library.' : 'Saved successfully!',
          data.alreadySaved ? 'info' : 'success'
        );
      } else {
        showToast(data.error || 'Failed to save link. Check the URL.', 'error');
      }
    } catch {
      showToast('Error saving link', 'error');
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handleDeletePlaylist = async (id: number, playlistUrl: string) => {
    try {
      const res = await fetch(`/api/playlist/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || 'Failed to remove item', 'error');
        return;
      }
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (activePlaylistUrl === playlistUrl) {
        setActivePlaylistUrl(null);
      }
      showToast('Removed from library', 'info');
    } catch {
      showToast('Error removing item', 'error');
    }
  };

  const loadTracks = async (url: string, fallbackTitle?: string) => {
    setLoadingTracks(true);
    setActivePlaylistUrl(url);
    setActivePlaylistTitle(fallbackTitle || 'Tracks');
    setTrackFilter('');
    setActiveTab('library');
    try {
      const res = await fetch(`/api/tracks?url=${encodeURIComponent(url)}`);
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Failed to load tracks', 'error');
        return;
      }
      if (data.songs) {
        setTracks(data.songs);
        tracksRef.current = data.songs;
        if (data.playlistTitle) setActivePlaylistTitle(data.playlistTitle);
        // If it's a single YouTube song link, start playing it immediately
        if (data.songs.length === 1 && data.songs[0].videoId) {
          playTrack(0, data.songs);
        }
      }
    } catch {
      showToast('Failed to load tracks. Please try again.', 'error');
    } finally {
      setLoadingTracks(false);
    }
  };

  const handleYouTubeSearch = async () => {
    if (!searchQuery.trim() || searching) return;
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Search failed', 'error');
        return;
      }
      setSearchResults(data.songs || []);
    } catch {
      showToast('Error searching YouTube', 'error');
    } finally {
      setSearching(false);
    }
  };

  const playSearchTrack = (index: number) => {
    setActivePlaylistUrl(null);
    setActivePlaylistTitle(`YouTube: ${searchQuery.trim() || 'Search Results'}`);
    playTrack(index, searchResults);
  };

  const togglePlayPause = () => {
    if (currentTrackIndex === -1) {
      if (tracks.length > 0) playTrack(0);
      return;
    }
    if (!playerReadyRef.current || !playerRef.current) return;
    try {
      if (isPlaying) {
        playerRef.current.pauseVideo();
      } else {
        playerRef.current.playVideo();
      }
    } catch (err) {
      console.error('Toggle play error:', err);
    }
  };

  const cycleRepeatMode = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const handleSeekChange = (newTime: number) => {
    setIsSeeking(true);
    setProgress(newTime);
  };

  const handleSeekCommit = (newTime: number) => {
    setIsSeeking(false);
    setProgress(newTime);
    if (playerReadyRef.current && playerRef.current) {
      try {
        playerRef.current.seekTo(newTime, true);
      } catch {
        // ignore
      }
    }
  };

  const formatTime = (seconds: number) => {
    if (!seconds || isNaN(seconds) || seconds < 0) return '0:00';
    const min = Math.floor(seconds / 60);
    const sec = Math.floor(seconds % 60);
    return `${min}:${sec.toString().padStart(2, '0')}`;
  };

  const getLinkSourceLabel = (url: string) => {
    if (url.includes('youtube.com/playlist')) return 'YouTube Playlist';
    if (url.includes('youtube.com') || url.includes('youtu.be')) return 'YouTube Song';
    return 'Spotify Playlist';
  };

  const currentTrack = currentTrackIndex >= 0 ? tracks[currentTrackIndex] : null;
  const effectiveDuration =
    duration || (currentTrack?.duration_ms ? currentTrack.duration_ms / 1000 : 0);

  const filteredTracks = tracks
    .map((track, originalIndex) => ({ track, originalIndex }))
    .filter(({ track }) => {
      if (!trackFilter.trim()) return true;
      const q = trackFilter.toLowerCase();
      return (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q)
      );
    });

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-spotify-black text-white font-sans">
      {/* Hidden Audio-Only Engine (Never displays video) */}
      <div
        className="fixed -left-[9999px] -top-[9999px] w-px h-px opacity-0 pointer-events-none overflow-hidden"
        aria-hidden="true"
      >
        <div id="spotx-audio-engine" />
      </div>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto pb-56 md:pb-44">
        <div className="max-w-6xl mx-auto p-6 space-y-8">
          <header className="flex items-center justify-between gap-4">
            <h1 className="text-3xl font-bold tracking-tighter italic">
              Aura<span className="text-spotify-green">Play</span>
            </h1>
            <div className="flex items-center gap-2 text-xs text-spotify-light-gray bg-white/5 px-3 py-1.5 rounded-full border border-white/10">
              <Headphones size={14} className="text-spotify-green" />
              <span>Audio-Only • Spotify & YouTube</span>
            </div>
          </header>

          <AnimatePresence mode="wait">
            {activeTab === 'home' && (
              <motion.div
                key="home"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-8"
              >
                <section className="bg-white/5 p-6 rounded-2xl border border-white/10">
                  <h2 className="text-xl font-bold mb-2 flex items-center gap-2">
                    <ListMusic className="text-spotify-green" /> Add Spotify or YouTube Link
                  </h2>
                  <p className="text-xs text-spotify-light-gray mb-4">
                    Paste a Spotify playlist link, a YouTube playlist link, or any YouTube song link. Plays audio only without video.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSavePlaylist();
                      }}
                      placeholder="https://open.spotify.com/playlist/... or https://youtu.be/..."
                      className="flex-1 bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-spotify-green transition-colors"
                    />
                    <button
                      onClick={handleSavePlaylist}
                      disabled={savingPlaylist || !urlInput.trim()}
                      className="bg-spotify-green text-black font-bold px-6 py-3 rounded-xl hover:scale-105 active:scale-95 transition-transform disabled:opacity-50 disabled:hover:scale-100 flex items-center justify-center gap-2"
                    >
                      {savingPlaylist ? <Loader2 size={18} className="animate-spin" /> : 'Save'}
                    </button>
                  </div>
                </section>

                <section>
                  <h2 className="text-2xl font-bold mb-6 tracking-tight">Saved Library</h2>
                  {history.length === 0 ? (
                    <div className="text-center text-spotify-light-gray py-12 bg-white/5 rounded-2xl border border-white/5 border-dashed space-y-3">
                      <p>No playlists or songs saved yet.</p>
                      <button
                        onClick={() => setActiveTab('search')}
                        className="text-sm text-spotify-green font-semibold hover:underline"
                      >
                        Or search YouTube directly for any song →
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {history.map((item) => {
                        const sourceLabel = getLinkSourceLabel(item.playlist_url);
                        const isYouTube = sourceLabel.startsWith('YouTube');
                        return (
                          <div
                            key={item.id}
                            className="bg-spotify-gray/40 hover:bg-spotify-gray/60 transition-colors duration-200 rounded-xl p-4 group relative"
                          >
                            <button
                              type="button"
                              aria-label="Remove item"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeletePlaylist(item.id, item.playlist_url);
                              }}
                              className="absolute top-3 right-3 p-2 bg-black/70 rounded-full opacity-90 md:opacity-0 md:group-hover:opacity-100 hover:bg-red-500 hover:text-white transition-all text-white/80 z-10"
                            >
                              <Trash2 size={16} />
                            </button>
                            <div
                              className="cursor-pointer relative z-0"
                              onClick={() => loadTracks(item.playlist_url, item.playlist_title)}
                            >
                              <div className="aspect-square rounded-lg bg-spotify-gray overflow-hidden mb-3 shadow-lg">
                                {item.playlist_image ? (
                                  <img
                                    src={item.playlist_image}
                                    alt={item.playlist_title}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Music className="text-white/20" size={32} />
                                  </div>
                                )}
                              </div>
                              <div className="font-bold text-sm truncate">{item.playlist_title}</div>
                              <div
                                className={`text-xs mt-1 font-medium ${
                                  isYouTube ? 'text-red-400' : 'text-spotify-green'
                                }`}
                              >
                                {sourceLabel}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </motion.div>
            )}

            {activeTab === 'search' && (
              <motion.div
                key="search"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-6"
              >
                <section className="bg-white/5 p-6 rounded-2xl border border-white/10">
                  <h2 className="text-xl font-bold mb-2 flex items-center gap-2">
                    <Search className="text-spotify-green" /> Search YouTube Songs
                  </h2>
                  <p className="text-xs text-spotify-light-gray mb-4">
                    Search any song or artist on YouTube and listen in audio-only mode without video.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleYouTubeSearch();
                      }}
                      placeholder="Search song name or artist (Arabic / English)..."
                      className="flex-1 bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-spotify-green transition-colors"
                    />
                    <button
                      onClick={handleYouTubeSearch}
                      disabled={searching || !searchQuery.trim()}
                      className="bg-spotify-green text-black font-bold px-6 py-3 rounded-xl hover:scale-105 active:scale-95 transition-transform disabled:opacity-50 disabled:hover:scale-100 flex items-center justify-center gap-2"
                    >
                      {searching ? <Loader2 size={18} className="animate-spin" /> : 'Search'}
                    </button>
                  </div>
                </section>

                {searching ? (
                  <div className="space-y-4">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="flex items-center gap-4 p-3 animate-pulse">
                        <div className="w-12 h-12 bg-white/10 rounded flex-shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 bg-white/10 rounded w-1/2" />
                          <div className="h-3 bg-white/5 rounded w-1/3" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-bold">Results</h3>
                      <button
                        onClick={() => playSearchTrack(0)}
                        className="bg-spotify-green text-black px-4 py-2 rounded-full font-bold text-xs flex items-center gap-1.5 hover:scale-105 transition-transform"
                      >
                        <Play size={14} fill="black" /> Play All
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {searchResults.map((track, idx) => {
                        const isCurrent =
                          currentTrack?.videoId && currentTrack.videoId === track.videoId;
                        return (
                          <div
                            key={track.id}
                            onClick={() => playSearchTrack(idx)}
                            className={`flex items-center gap-4 p-3 hover:bg-white/10 rounded-xl transition-colors cursor-pointer group ${
                              isCurrent ? 'bg-white/10' : ''
                            }`}
                          >
                            <div className="w-12 h-12 rounded bg-spotify-gray overflow-hidden flex-shrink-0 relative">
                              <img
                                src={track.albumArt}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <Play size={18} fill="white" className="text-white" />
                              </div>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div
                                className={`font-bold truncate ${
                                  isCurrent ? 'text-spotify-green' : ''
                                }`}
                              >
                                {track.title}
                              </div>
                              <div className="text-sm text-spotify-light-gray truncate">
                                {track.artist}
                              </div>
                            </div>
                            <div className="text-xs text-spotify-light-gray hidden sm:block tabular-nums">
                              {formatTime(track.duration_ms / 1000)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : hasSearched ? (
                  <div className="text-center py-12 text-spotify-light-gray">
                    No songs found for "{searchQuery}". Try another query.
                  </div>
                ) : (
                  <div className="text-center py-12 text-spotify-light-gray bg-white/5 rounded-2xl border border-white/5 border-dashed">
                    Type a song name above to search and listen on YouTube (audio only).
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'library' && (
              <motion.div
                key="library"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="space-y-6"
              >
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    onClick={() => setActiveTab('home')}
                    className="bg-white/10 hover:bg-white/20 p-2 rounded-full transition-colors"
                    aria-label="Back to playlists"
                  >
                    <SkipBack size={20} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-2xl font-bold tracking-tight truncate">
                      {activePlaylistTitle}
                    </h2>
                    {tracks.length > 0 && !loadingTracks && (
                      <p className="text-xs text-spotify-light-gray">
                        {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} • Audio only
                      </p>
                    )}
                  </div>
                  {tracks.length > 0 && !loadingTracks && (
                    <button
                      onClick={() => playTrack(0)}
                      className="bg-spotify-green text-black px-5 py-2.5 rounded-full font-bold text-sm flex items-center gap-2 hover:scale-105 active:scale-95 transition-transform"
                    >
                      <Play size={16} fill="black" /> Play All
                    </button>
                  )}
                </div>

                {tracks.length > 0 && !loadingTracks && (
                  <div className="relative">
                    <Search
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-spotify-light-gray"
                    />
                    <input
                      type="text"
                      value={trackFilter}
                      onChange={(e) => setTrackFilter(e.target.value)}
                      placeholder="Filter songs or artists..."
                      className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:border-spotify-green transition-colors"
                    />
                  </div>
                )}

                {loadingTracks ? (
                  <div className="space-y-4 pt-2">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <div key={i} className="flex items-center gap-4 p-3 animate-pulse">
                        <div className="w-8 h-4 bg-white/5 rounded" />
                        <div className="w-12 h-12 bg-white/10 rounded flex-shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 bg-white/10 rounded w-1/3" />
                          <div className="h-3 bg-white/5 rounded w-1/4" />
                        </div>
                        <div className="w-10 h-3 bg-white/5 rounded hidden md:block" />
                      </div>
                    ))}
                  </div>
                ) : tracks.length === 0 ? (
                  <div className="text-center py-12 text-spotify-light-gray bg-white/5 rounded-2xl border border-white/5 border-dashed">
                    Select a playlist from Playlists or search YouTube to play tracks.
                  </div>
                ) : filteredTracks.length === 0 ? (
                  <div className="text-center py-10 text-spotify-light-gray">
                    No tracks match "{trackFilter}".
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredTracks.map(({ track, originalIndex }) => {
                      const isCurrent = currentTrackIndex === originalIndex;
                      return (
                        <div
                          key={track.id || originalIndex}
                          onClick={() => playTrack(originalIndex)}
                          className={`flex items-center gap-4 p-3 hover:bg-white/10 rounded-xl transition-colors cursor-pointer group ${
                            isCurrent ? 'bg-white/10' : ''
                          }`}
                        >
                          <div className="w-8 text-center text-sm text-spotify-light-gray group-hover:hidden">
                            {isCurrent ? (
                              isLoadingAudio ? (
                                <Loader2
                                  size={16}
                                  className="text-spotify-green mx-auto animate-spin"
                                />
                              ) : (
                                <Music
                                  size={16}
                                  className={`text-spotify-green mx-auto ${
                                    isPlaying ? 'animate-pulse' : ''
                                  }`}
                                />
                              )
                            ) : (
                              originalIndex + 1
                            )}
                          </div>
                          <div className="w-8 text-center hidden group-hover:block">
                            <Play size={16} className="mx-auto text-white" />
                          </div>
                          <div className="w-12 h-12 rounded bg-spotify-gray overflow-hidden flex-shrink-0">
                            {track.albumArt ? (
                              <img
                                src={track.albumArt}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Music className="text-white/20" size={16} />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div
                              className={`font-bold truncate ${
                                isCurrent ? 'text-spotify-green' : ''
                              }`}
                            >
                              {track.title}
                            </div>
                            <div className="text-sm text-spotify-light-gray truncate">
                              {track.artist}
                            </div>
                          </div>
                          <div className="text-xs text-spotify-light-gray hidden sm:block tabular-nums">
                            {formatTime(track.duration_ms / 1000)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Toast Notifications */}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-sm">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -20, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-xl border ${
                toast.type === 'success'
                  ? 'bg-green-900/90 border-green-500/50 text-green-100'
                  : toast.type === 'error'
                  ? 'bg-red-900/90 border-red-500/50 text-red-100'
                  : 'bg-gray-800/90 border-gray-600/50 text-gray-100'
              } backdrop-blur-md`}
            >
              {toast.type === 'success' ? (
                <CheckCircle size={20} className="text-green-400 flex-shrink-0" />
              ) : (
                <AlertCircle
                  size={20}
                  className={`${
                    toast.type === 'error' ? 'text-red-400' : 'text-spotify-green'
                  } flex-shrink-0`}
                />
              )}
              <span className="text-sm font-medium">{toast.message}</span>
              <button
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="ml-auto opacity-50 hover:opacity-100 transition-opacity"
              >
                <X size={16} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Persistent Bottom Audio Player */}
      <div className="fixed bottom-20 left-0 right-0 z-50 bg-[#181818]/95 backdrop-blur-xl border-t border-[#282828]">
        <motion.div
          layout
          className="px-4 py-3 flex flex-col md:flex-row items-center gap-3 md:gap-4 w-full max-w-7xl mx-auto"
        >
          {/* Track Info */}
          <div className="flex items-center gap-3 w-full md:w-1/3">
            <div className="w-12 h-12 md:w-14 md:h-14 rounded-lg bg-spotify-gray flex-shrink-0 overflow-hidden shadow-md">
              {currentTrack?.albumArt ? (
                <img
                  src={currentTrack.albumArt}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gray-800">
                  <Music className="text-white/20" size={22} />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm truncate">
                {currentTrack?.title || 'No track playing'}
              </div>
              <div className="text-xs text-spotify-light-gray truncate">
                {currentTrack?.artist || 'Search YouTube or open a playlist'}
              </div>
            </div>
          </div>

          {/* Controls & Scrubber */}
          <div className="flex-1 w-full flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-5">
              <button
                onClick={() => setIsShuffle((s) => !s)}
                aria-label="Toggle shuffle"
                className={`transition-colors ${
                  isShuffle
                    ? 'text-spotify-green'
                    : 'text-spotify-light-gray hover:text-white'
                }`}
              >
                <Shuffle size={18} />
              </button>
              <button
                onClick={playPrev}
                aria-label="Previous track"
                className="text-spotify-light-gray hover:text-white transition-colors"
              >
                <SkipBack size={22} />
              </button>
              <button
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-11 h-11 bg-white text-black rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
              >
                {isLoadingAudio ? (
                  <Loader2 size={20} className="animate-spin text-black" />
                ) : isPlaying ? (
                  <Pause size={22} fill="black" />
                ) : (
                  <Play size={22} fill="black" className="ml-0.5" />
                )}
              </button>
              <button
                onClick={playNext}
                aria-label="Next track"
                className="text-spotify-light-gray hover:text-white transition-colors"
              >
                <SkipForward size={22} />
              </button>
              <button
                onClick={cycleRepeatMode}
                aria-label="Toggle repeat"
                className={`transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-spotify-green'
                    : 'text-spotify-light-gray hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
              </button>
            </div>
            <div className="flex items-center gap-3 w-full max-w-md">
              <span className="text-[11px] text-spotify-light-gray w-10 text-right tabular-nums">
                {formatTime(progress)}
              </span>
              <input
                type="range"
                min="0"
                max={effectiveDuration || 100}
                step="0.5"
                value={Math.min(progress, effectiveDuration || 100)}
                onChange={(e) => handleSeekChange(Number(e.target.value))}
                onMouseUp={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
                onTouchEnd={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
                disabled={!currentTrack}
                className="flex-1 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-spotify-green disabled:opacity-40"
              />
              <span className="text-[11px] text-spotify-light-gray w-10 tabular-nums">
                {formatTime(effectiveDuration)}
              </span>
            </div>
          </div>

          {/* Volume Control */}
          <div className="hidden md:flex items-center justify-end gap-3 w-1/3">
            <button
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-spotify-light-gray hover:text-white"
            >
              {isMuted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              className="w-24 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-white hover:accent-spotify-green transition-all"
            />
          </div>
        </motion.div>
      </div>

      {/* Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 h-20 bg-spotify-black/95 backdrop-blur-lg border-t border-white/10 px-8 flex items-center justify-around z-40">
        <button
          onClick={() => setActiveTab('home')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            activeTab === 'home' ? 'text-white' : 'text-spotify-light-gray hover:text-white'
          }`}
        >
          <HomeIcon size={24} />
          <span className="text-[10px] font-bold uppercase tracking-widest">Playlists</span>
        </button>
        <button
          onClick={() => setActiveTab('search')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            activeTab === 'search' ? 'text-white' : 'text-spotify-light-gray hover:text-white'
          }`}
        >
          <Search size={24} />
          <span className="text-[10px] font-bold uppercase tracking-widest">YouTube</span>
        </button>
        <button
          onClick={() => setActiveTab('library')}
          className={`flex flex-col items-center gap-1 transition-colors ${
            activeTab === 'library' ? 'text-white' : 'text-spotify-light-gray hover:text-white'
          }`}
        >
          <Library size={24} />
          <span className="text-[10px] font-bold uppercase tracking-widest">Tracks</span>
        </button>
      </nav>
    </div>
  );
}
