import { useCallback, useEffect, useState } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import {
  addSpotifyPlaybackListener,
  canUseNativeSpotifyPlayback,
  connectSpotifyPlayback,
  getSpotifyPlaybackState,
  openSpotifyApp,
  skipSpotifyNext,
  skipSpotifyPrevious,
  toggleSpotifyPlayback,
} from "../native/spotifyPlayback";

function SpotifyIcon({ size = 22 }) {
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 24 24" width={size}>
      <path
        d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0Zm5.505 17.302a.747.747 0 0 1-1.028.249c-2.817-1.722-6.365-2.111-10.541-1.157a.748.748 0 1 1-.333-1.458c4.57-1.045 8.492-.595 11.653 1.337a.747.747 0 0 1 .249 1.029Zm1.469-3.268a.936.936 0 0 1-1.287.308c-3.225-1.982-8.137-2.557-11.953-1.399a.936.936 0 1 1-.543-1.79c4.363-1.324 9.776-.682 13.475 1.591.44.271.578.848.308 1.29Zm.126-3.404C15.233 8.333 8.85 8.121 5.159 9.242a1.123 1.123 0 1 1-.652-2.149c4.239-1.287 11.289-1.038 15.738 1.602a1.123 1.123 0 0 1-1.145 1.935Z"
        fill="currentColor"
      />
    </svg>
  );
}

export default function OutdoorSpotifyControls() {
  const [state, setState] = useState({
    authorized: false,
    available: false,
    connected: false,
  });
  const [busy, setBusy] = useState(false);

  const updateState = useCallback((next) => {
    setState((current) => {
      const merged = { ...current, ...next };
      if (next?.connected && !next?.error) delete merged.error;
      return merged;
    });
  }, []);

  useEffect(() => {
    if (!canUseNativeSpotifyPlayback()) return undefined;

    let disposed = false;
    let listenerHandle;
    void getSpotifyPlaybackState()
      .then((next) => {
        if (!disposed) updateState(next);
      })
      .catch((error) => {
        if (!disposed) updateState({
          available: true,
          error: error?.message || "Unable to read Spotify playback state.",
        });
      });
    void addSpotifyPlaybackListener((next) => {
      if (!disposed) {
        updateState(next);
        setBusy(false);
      }
    }).then((handle) => {
      listenerHandle = handle;
      if (disposed) void handle.remove();
    });

    return () => {
      disposed = true;
      if (listenerHandle) void listenerHandle.remove();
    };
  }, [updateState]);

  const runCommand = async (command, fallbackError) => {
    if (busy) return;
    setBusy(true);
    try {
      updateState(await command());
    } catch (error) {
      updateState({ error: error?.message || fallbackError });
    } finally {
      setBusy(false);
    }
  };

  if (!canUseNativeSpotifyPlayback()) return null;

  const isPlaying = state.connected && state.isPaused === false;
  const title = state.trackName || (state.connected
    ? "Spotify connected"
    : state.error
      ? "Reconnect Spotify"
      : state.authorized
        ? "Connecting to Spotify…"
        : "Connect Spotify");
  const subtitle = state.error || state.artistName || "Control playback without leaving your walk or run";
  const unavailable = busy || !state.connected;

  return (
    <section
      aria-label="Spotify playback controls"
      className="outdoor-spotify-controls"
      style={{
        background: "color-mix(in srgb, #1db954 8%, var(--surface-raised))",
        border: "1px solid var(--border)",
        borderRadius: "12px",
        display: "grid",
        gap: "8px",
        padding: "10px",
      }}
    >
      <div style={{ alignItems: "center", display: "grid", gap: "8px", gridTemplateColumns: "40px minmax(0, 1fr)" }}>
        <button
          aria-label="Open Spotify"
          onClick={() => void runCommand(openSpotifyApp, "Unable to open Spotify.")}
          style={{ alignItems: "center", background: "transparent", border: 0, color: "#1db954", display: "inline-flex", height: "40px", justifyContent: "center", padding: 0, width: "40px" }}
          title="Open Spotify"
          type="button"
        >
          <SpotifyIcon />
        </button>
        <div style={{ display: "grid", gap: "2px", minWidth: 0 }}>
          <strong style={{ fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</strong>
          <span style={{ color: state.error ? "var(--danger, #b42318)" : "var(--text-muted)", fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subtitle}</span>
        </div>
      </div>
      <div style={{ alignItems: "center", display: "grid", gap: "7px", gridTemplateColumns: "1fr auto auto auto" }}>
        <button
          className="app-secondary-action"
          disabled={busy}
          onClick={() => void runCommand(state.connected ? toggleSpotifyPlayback : connectSpotifyPlayback, "Spotify playback control failed.")}
          style={{ justifyContent: "center", minHeight: "40px" }}
          type="button"
        >
          {isPlaying ? <Pause size={17} /> : <Play size={17} />}
          {busy ? "Connecting…" : isPlaying ? "Pause" : state.connected ? "Play" : "Connect Spotify"}
        </button>
        <button aria-label="Previous Spotify track" disabled={unavailable || !state.canSkipPrevious} onClick={() => void runCommand(skipSpotifyPrevious, "Unable to skip to the previous track.")} style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }} title="Previous track" type="button"><SkipBack size={17} /></button>
        <button aria-label="Next Spotify track" disabled={unavailable || !state.canSkipNext} onClick={() => void runCommand(skipSpotifyNext, "Unable to skip to the next track.")} style={{ minHeight: "40px", minWidth: "40px", padding: "8px" }} title="Next track" type="button"><SkipForward size={17} /></button>
      </div>
    </section>
  );
}
