import { useState } from "react";
import { Clipboard, Instagram, Link2, Music2, X, Youtube } from "lucide-react";
import {
  FacebookIcon,
  FacebookShareButton,
  LinkedinIcon,
  LinkedinShareButton,
  WhatsappIcon,
  WhatsappShareButton,
  XIcon,
  XShareButton,
} from "react-share";
import type { HostedVideoLink } from "../lib/sharing";

type Props = {
  link: HostedVideoLink;
  title: string;
  onClose: () => void;
  onRevoke: () => void;
};

export function ShareLinkDialog({ link, title, onClose, onRevoke }: Props) {
  const [copyStatus, setCopyStatus] = useState("");

  const copyLink = async () => {
    if (!navigator.clipboard?.writeText) {
      setCopyStatus("Clipboard access is unavailable. Select the link below to copy it.");
      return;
    }

    try {
      await navigator.clipboard.writeText(link.videoUrl);
      setCopyStatus("Link copied.");
    } catch {
      setCopyStatus("Couldn’t copy automatically. Select the link below to copy it.");
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <button type="button" className="share-dialog-close" onClick={onClose} aria-label="Close sharing options" autoFocus>
          <X size={17} />
        </button>
        <span className="share-dialog-icon"><Link2 size={19} /></span>
        <h2 id="share-dialog-title">Share your recording</h2>
        <p className="share-dialog-description">
          Anyone with the link can watch or forward it. It expires automatically on{" "}
          <strong>{new Date(link.expiresAt).toLocaleString()}</strong>; you can revoke it sooner.
        </p>

        <div className="share-platform-grid" aria-label="Share link on a social platform">
          <FacebookShareButton url={link.shareUrl} className="share-platform-button" aria-label="Share link on Facebook">
            <FacebookIcon size={34} />
            <span>Facebook</span>
          </FacebookShareButton>
          <XShareButton url={link.shareUrl} text={title} className="share-platform-button" aria-label="Share link on X">
            <XIcon size={34} />
            <span>X</span>
          </XShareButton>
          <WhatsappShareButton url={link.shareUrl} message={title} className="share-platform-button" aria-label="Share link on WhatsApp">
            <WhatsappIcon size={34} />
            <span>WhatsApp</span>
          </WhatsappShareButton>
          <LinkedinShareButton url={link.shareUrl} className="share-platform-button" aria-label="Share link on LinkedIn">
            <LinkedinIcon size={34} />
            <span>LinkedIn</span>
          </LinkedinShareButton>
        </div>

        <div className="share-copy-section">
          <div className="share-copy-label"><span>Direct video link</span><small>Copies a playable video URL. Social buttons use the preview page.</small></div>
          <div className="share-copy-row">
            <input aria-label="Direct public video URL" readOnly value={link.videoUrl} onFocus={(event) => event.currentTarget.select()} />
            <button type="button" className="route-secondary-action" onClick={() => void copyLink()}><Clipboard size={14} /> Copy link</button>
          </div>
          <p className="share-copy-status" role="status" aria-live="polite">{copyStatus}</p>
        </div>

        <div className="share-dialog-footer">
          <span><Instagram size={13} /><Music2 size={13} /><Youtube size={14} /> Paste the link into those apps</span>
          <button type="button" className="share-revoke-button" onClick={onRevoke}>Revoke public link</button>
        </div>
      </section>
    </div>
  );
}
