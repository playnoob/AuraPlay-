export interface SpotifyUser {
  display_name: string;
  email: string;
  images: { url: string }[];
  id: string;
  product: string;
}

export interface SpotifyTrack {
  id: string;
  name: string;
  artists: { name: string }[];
  album: {
    name: string;
    images: { url: string }[];
  };
  duration_ms: number;
  uri: string;
}

export interface SpotifyPlaybackState {
  is_playing: boolean;
  item: SpotifyTrack | null;
  progress_ms: number;
  shuffle_state: boolean;
  repeat_state: 'off' | 'track' | 'context';
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: any;
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface SpotXSettings {
  hidePodcasts: boolean;
  hideAudiobooks: boolean;
  hideLikedSongs: boolean;
  minimalPlayer: boolean;
  accentColor: string;
}
