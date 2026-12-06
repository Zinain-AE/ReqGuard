"use client";

// A voice note, as in docs/design/Messages.html: its transcript (or why there is none), a muted "Voice note ·
// transcribed in Bangla" line, Retry for failed ones, and a player row with Re-transcribe when the audio was kept
// (KEEP_AUDIO=true on the server, or not transcribed yet).

import { useRef, useState } from "react";
import { errorText } from "@/components/ui";
import { stageVars } from "@/lib/stages";
import {
  messageAudioUrl,
  retranscribe,
  retryTranscription,
  type Message,
  type TranscriptStatus,
  type VoiceInfo,
} from "@/lib/api";

function duration(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function VoiceBadge({ voice }: { voice?: VoiceInfo | null }) {
  const length = duration(voice?.duration);
  return (
    // Voice notes come in at the Collect stage: teal wherever the badge is shown
    <span
      style={stageVars("collect")}
      className="inline-flex items-center gap-1 rounded-sm border border-stage/25 bg-stage-tint px-1.5 py-px text-xs font-medium whitespace-nowrap text-stage"
      title={voice?.filename ?? "Voice note"}
    >
      <span aria-hidden>🎤</span> Voice{length && ` · ${length}`}
    </span>
  );
}

// Small ghost button of the player row
const smallButton =
  "inline-flex items-center rounded-md border border-line-strong bg-white/[0.04] px-3 py-1.5 text-[13px] font-medium text-ink transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

// Round play button, a position bar and the time; `children` go at the end of the row (Re-transcribe)
export function VoicePlayer({
  projectId,
  messageId,
  knownDuration,
  children,
}: {
  projectId: string;
  messageId: number;
  knownDuration?: number | null; // from the server, for formats whose length the browser cannot read up front
  children?: React.ReactNode;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState<number | null>(knownDuration ?? null);
  const progress = length ? Math.min(100, (time / length) * 100) : 0;

  function toggle() {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setPlaying(false));
    else a.pause();
  }

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-3">
      {/* No captions track: the transcript is shown above the player */}
      <audio
        ref={audio}
        preload="metadata"
        src={messageAudioUrl(projectId, messageId)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause voice note" : "Play voice note"}
        className="flex size-[34px] shrink-0 items-center justify-center rounded-full! bg-collect/20 text-sm text-[#7FE3D6] transition-colors hover:bg-collect/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
      </button>
      <input
        type="range"
        min={0}
        max={length ?? 0}
        step={0.1}
        value={Math.min(time, length ?? 0)}
        disabled={!length}
        onChange={(e) => {
          const t = Number(e.target.value);
          if (audio.current) audio.current.currentTime = t;
          setTime(t);
        }}
        aria-label="Position in the voice note"
        style={{ "--progress": `${progress}%` } as React.CSSProperties}
        className="voice-range min-w-24 flex-1"
      />
      <span className="text-[13px] text-muted tabular-nums">
        {duration(time) || "0:00"} / {duration(length) || "–:––"}
      </span>
      {children}
    </div>
  );
}

const WAITING: Partial<Record<TranscriptStatus, string>> = {
  pending: "Waiting to be transcribed...",
  transcribing: "Transcribing...",
};

const RETRANSCRIBE_LANGUAGES = [
  { value: "bn", label: "Bangla" },
  { value: "en", label: "English" },
] as const;

type Props = {
  projectId: string;
  message: Pick<
    Message,
    "id" | "text" | "transcript_status" | "transcript_error" | "has_audio" | "can_retranscribe" | "voice"
  >;
  // Shown instead of the plain transcript (e.g. the expandable text of the Messages list)
  transcript?: React.ReactNode;
  // After Retry or Re-transcribe changed the message
  onRetried?: (message: Message) => void;
};

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// "Voice note · 0:19 · transcribed in Bangla · auto-corrected from Hindi · 1 earlier transcript kept"
function VoiceLine({ voice, done }: { voice: VoiceInfo | null; done: boolean }) {
  const parts = ["Voice note"];
  const length = duration(voice?.duration);
  if (length) parts.push(length);
  if (done && voice?.language) {
    parts.push(`transcribed in ${voice.language[0].toUpperCase()}${voice.language.slice(1)}`);
    if (voice.retried) parts.push(`auto-corrected from ${voice.detected_language ?? "another language"}`);
    else if (voice.requested_language && voice.requested_language !== "auto") parts.push("language chosen");
    if (voice.previous_transcripts > 0) parts.push(`${plural(voice.previous_transcripts, "earlier transcript")} kept`);
  }
  return (
    <p
      className="mt-1 text-[13px] text-muted"
      title={[voice?.filename, voice?.retry_reason && `Transcribed again as Bangla: ${voice.retry_reason}`]
        .filter(Boolean)
        .join("\n") || undefined}
    >
      <span aria-hidden="true">🎤 </span>
      {parts.join(" · ")}
    </p>
  );
}

// "Re-transcribe", then a choice of language
function Retranscribe({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick: (language: "bn" | "en") => void;
}) {
  const [choosing, setChoosing] = useState(false);
  if (!choosing) {
    return (
      <button
        type="button"
        onClick={() => setChoosing(true)}
        disabled={!enabled}
        title={
          enabled
            ? "Transcribe this voice note again and extract its requirements again"
            : "The audio was deleted after transcription (KEEP_AUDIO=false). Upload the file again to re-transcribe."
        }
        className={smallButton}
      >
        Re-transcribe
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-muted">
      as
      {RETRANSCRIBE_LANGUAGES.map((l) => (
        <button
          key={l.value}
          type="button"
          onClick={() => {
            setChoosing(false);
            onPick(l.value);
          }}
          title={`Transcribe this voice note again as ${l.label} and extract its requirements again`}
          className={smallButton}
        >
          {l.label}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setChoosing(false)}
        aria-label="Cancel re-transcribe"
        className="rounded-md px-1.5 py-1 text-muted transition-colors hover:text-ink"
      >
        ✕
      </button>
    </span>
  );
}

export default function VoiceNote({ projectId, message, transcript, onRetried }: Props) {
  const [busy, setBusy] = useState<"" | "retry" | "bn" | "en">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const status = message.transcript_status;

  async function retry() {
    setBusy("retry");
    setError("");
    try {
      onRetried?.(await retryTranscription(projectId, message.id));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function transcribeAgain(language: "bn" | "en") {
    setBusy(language);
    setError("");
    setDone("");
    try {
      const result = await retranscribe(projectId, message.id, language);
      const found = result.extraction.requirements_created;
      setDone(`New transcript saved; ${found === 0 ? "no new requirements" : plural(found, "new requirement")}.`);
      onRetried?.(result.message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  const canTranscribeAgain = status === "done" || status === "failed";
  const again =
    canTranscribeAgain &&
    (busy === "bn" || busy === "en" ? (
      <span className="text-[13px] text-muted italic">Transcribing again...</span>
    ) : (
      <Retranscribe enabled={busy === "" && message.can_retranscribe} onPick={(l) => void transcribeAgain(l)} />
    ));

  return (
    <div>
      {status === "done" ? (
        message.text ? (
          (transcript ?? <p className="leading-relaxed whitespace-pre-line text-ink">{message.text}</p>)
        ) : (
          <p className="text-ink-2 italic">No speech was recognised.</p>
        )
      ) : status && WAITING[status] ? (
        <p className="text-ink-2 italic">
          {WAITING[status]}
          {message.transcript_error && (
            <span className="block text-xs text-muted not-italic">{message.transcript_error}</span>
          )}
        </p>
      ) : (
        <div className="text-sm">
          <p className="text-ink-2">Not transcribed</p>
          {message.transcript_error && <p className="mt-0.5 text-xs text-warn">{message.transcript_error}</p>}
          {status === "failed" && (
            <button type="button" onClick={retry} disabled={busy !== ""} className={`mt-1.5 ${smallButton}`}>
              {busy === "retry" ? "Retrying..." : "Retry"}
            </button>
          )}
        </div>
      )}

      <VoiceLine voice={message.voice} done={status === "done"} />

      {message.has_audio ? (
        <VoicePlayer projectId={projectId} messageId={message.id} knownDuration={message.voice?.duration}>
          {again}
        </VoicePlayer>
      ) : (
        again && <div className="mt-2.5">{again}</div>
      )}
      {done && <p className="mt-1.5 text-xs text-ok">{done}</p>}
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
    </div>
  );
}
