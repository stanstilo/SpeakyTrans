import { AudioLines, Captions, Clapperboard, Download, Film, FolderOpen, HelpCircle, Layers2, Settings2, Sparkles, type LucideIcon } from "lucide-react";
import type { AppView } from "../lib/routes";

type Props = {
  activeView: AppView;
  recordingCount: number;
  userEmail: string;
  onChangeView: (view: AppView) => void;
};

const primaryLinks: { name: AppView; icon: LucideIcon }[] = [
  { name: "Studio", icon: Clapperboard },
  { name: "My videos", icon: Film },
  { name: "Export", icon: Download },
];

export function StudioSidebar({ activeView, recordingCount, userEmail, onChangeView }: Props) {
  const initials = userEmail.split("@")[0].slice(0, 2).toUpperCase() || "ST";

  return (
    <aside className="sidebar" aria-label="Main navigation">
      <button className="brand" type="button" onClick={() => onChangeView("Studio")} aria-label="SpeakyTrans home">
        <span className="brand-mark"><AudioLines size={18} strokeWidth={2.5} /></span>
        <span>speaky<span>trans</span></span>
      </button>

      <button className="workspace-picker" type="button" aria-label="Current workspace: Personal workspace">
        <span className="workspace-avatar">S</span>
        <span className="workspace-copy"><strong>Personal space</strong><small>Free plan</small></span>
        <Layers2 size={15} className="workspace-layers" />
      </button>

      <div className="nav-label">WORKSPACE</div>
      <nav className="nav-links">
        {primaryLinks.map(({ name, icon: Icon }) => (
          <button
            className={`nav-link${activeView === name ? " active" : ""}`}
            key={name}
            onClick={() => onChangeView(name)}
            aria-label={name}
            aria-current={activeView === name ? "page" : undefined}
            type="button"
          >
            <Icon size={17} strokeWidth={1.8} /><span>{name}</span>
            {name === "My videos" && <span className="nav-count">{recordingCount}</span>}
          </button>
        ))}
        <button className={`nav-link${activeView === "Templates" ? " active" : ""}`} onClick={() => onChangeView("Templates")} aria-label="Templates" aria-current={activeView === "Templates" ? "page" : undefined} type="button">
          <FolderOpen size={17} strokeWidth={1.8} /><span>Templates</span>
        </button>
      </nav>

      <div className="sidebar-promo">
        <div className="promo-icon"><Sparkles size={16} /></div>
        <strong>Your voice, everywhere.</strong>
        <p>Make every video easier to watch and understand.</p>
        <button type="button" onClick={() => onChangeView("Studio")}>Explore studio <span aria-hidden="true">↗</span></button>
        <div className="promo-art" aria-hidden="true"><span /><span /><span /></div>
      </div>

      <div className="sidebar-bottom">
        <button className={`nav-link${activeView === "Help" ? " active" : ""}`} type="button" aria-label="Help center" aria-current={activeView === "Help" ? "page" : undefined} onClick={() => onChangeView("Help")}><HelpCircle size={17} /><span>Help center</span></button>
        <button className={`nav-link${activeView === "Settings" ? " active" : ""}`} type="button" aria-label="Settings" aria-current={activeView === "Settings" ? "page" : undefined} onClick={() => onChangeView("Settings")}><Settings2 size={17} /><span>Settings</span></button>
        <div className="profile-row">
          <span className="profile-avatar">{initials}</span>
          <span className="profile-copy"><strong>Signed in</strong><small>{userEmail}</small></span>
        </div>
      </div>
      <span className="sidebar-caption-icon" aria-hidden="true"><Captions size={15} /></span>
    </aside>
  );
}
