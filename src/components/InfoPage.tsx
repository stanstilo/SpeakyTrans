import { ArrowRight, AudioLines, Camera, CircleHelp, Film, Globe2, LockKeyhole, Monitor, Settings2 } from "lucide-react";
import type { AppView } from "../lib/routes";

type Props = {
  page: "Help" | "Settings";
  onNavigate: (view: AppView) => void;
};

const pageContent = {
  Help: {
    icon: CircleHelp,
    eyebrow: "HERE WHEN YOU NEED IT",
    title: "Help center",
    description: "A few quick answers to help you get from recording to export.",
    cards: [
      { icon: Camera, title: "Camera and microphone", text: "Allow camera and microphone access when your browser asks. Pause and resume an active recording to keep it in one clip, or stop to save it. If capture is unavailable, you can import a video and add captions in Studio." },
      { icon: Monitor, title: "Screen sharing indicator", text: "Your browser manages the screen-sharing indicator and may provide a native control to switch the shared tab. SpeakyTrans does not draw a border into your recording, so it will not appear in the video or downloaded file." },
      { icon: Film, title: "Unsupported video codecs", text: "If your browser cannot play an imported video, Studio can convert a playback copy to WebM on this device. Your original file is not changed or uploaded." },
      { icon: AudioLines, title: "Track controls", text: "Studio's editor panel groups every tool by category; use All tools to search them. Mute or balance each sound in Audio → Mixer, and hide the picture in Settings. Extract video audio to its own timeline track, then edit it, download it, or merge it back into the video." },
      { icon: Globe2, title: "Captions and translation", text: "Speech recognition depends on browser support. Translation is optional and sends caption text to MyMemory when enabled." },
      { icon: LockKeyhole, title: "Where are my videos?", text: "Recordings are stored in this browser across refreshes. Clearing browser data or deleting a video removes the local copy. Choosing Share uploads a separate public copy." },
    ],
  },
  Settings: {
    icon: Settings2,
    eyebrow: "YOUR WORKSPACE",
    title: "Settings",
    description: "The studio keeps recordings in this browser and current editing work in this tab.",
    cards: [
      { icon: LockKeyhole, title: "Privacy", text: "Recordings are stored locally in this browser unless you share one. Sharing uploads a separate public copy; anyone with the link can watch it. Revoke a link from its share panel." },
      { icon: Globe2, title: "Languages", text: "Choose a spoken language and optional translation target from the Studio editing panel." },
      { icon: Camera, title: "Recording formats", text: "Available video formats depend on your browser. Choose a format in Studio before starting a recording." },
    ],
  },
} as const;

export function InfoPage({ page, onNavigate }: Props) {
  const content = pageContent[page];
  const PageIcon = content.icon;

  return (
    <section className="route-page info-page" aria-labelledby="info-page-title">
      <header className="route-page-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><PageIcon size={12} /></span> {content.eyebrow}</div>
          <h1 id="info-page-title">{content.title}</h1>
          <p>{content.description}</p>
        </div>
      </header>
      <div className="info-card-grid">
        {content.cards.map(({ icon: Icon, title, text }) => (
          <article className="info-card" key={title}>
            <span className="route-card-icon"><Icon size={17} /></span>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </div>
      <button type="button" className="route-primary-action info-studio-action" onClick={() => onNavigate("Studio")}>
        Open Studio <ArrowRight size={14} />
      </button>
    </section>
  );
}
