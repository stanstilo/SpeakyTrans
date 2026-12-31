import { useCallback, useEffect, useRef, useState } from "react";
import { loadEditedPreviews, saveEditedPreview, type StoredEditedPreview } from "../lib/recordingStorage";

export type EditedPreview = StoredEditedPreview & { posterUrl: string };

const withUrl = (preview: StoredEditedPreview): EditedPreview => ({ ...preview, posterUrl: URL.createObjectURL(preview.poster) });
const revokeUrl = ({ posterUrl }: EditedPreview) => URL.revokeObjectURL(posterUrl);

/** Pictures of edited recordings, kept in this browser until the edits change. */
export function useEditedPreviews() {
  const previewsRef = useRef(new Map<string, EditedPreview>());
  const [previews, setPreviews] = useState<ReadonlyMap<string, EditedPreview>>(previewsRef.current);
  const [isLoaded, setIsLoaded] = useState(false);

  const update = useCallback((recordingId: string, preview: EditedPreview | null) => {
    const next = new Map(previewsRef.current);
    const previous = next.get(recordingId);
    if (preview) next.set(recordingId, preview);
    else next.delete(recordingId);
    previewsRef.current = next;
    setPreviews(next);
    // Wait for the page to stop showing the old files.
    if (previous) window.setTimeout(() => revokeUrl(previous), 1000);
  }, []);

  useEffect(() => {
    let active = true;
    void loadEditedPreviews().catch(() => []).then((stored) => {
      if (!active) return;
      const next = new Map(stored.filter((preview) => preview.poster).map((preview) => [preview.recordingId, withUrl(preview)]));
      previewsRef.current.forEach((preview, recordingId) => {
        const older = next.get(recordingId);
        if (older) revokeUrl(older);
        next.set(recordingId, preview);
      });
      previewsRef.current = next;
      setPreviews(next);
      setIsLoaded(true);
    });
    return () => {
      active = false;
      previewsRef.current.forEach(revokeUrl);
      previewsRef.current = new Map();
    };
  }, []);

  /** Keeps a picture of the edited version named by `key`, replacing that of an older version. */
  const savePreview = useCallback((recordingId: string, key: string, poster: Blob) => {
    const preview: StoredEditedPreview = { recordingId, key, poster };
    update(recordingId, withUrl(preview));
    // It still works for this visit if it can't be stored.
    void saveEditedPreview(preview).catch(() => undefined);
  }, [update]);

  /** Forgets a preview. Its stored copy goes together with the recording or its edits. */
  const forgetPreview = useCallback((recordingId: string) => update(recordingId, null), [update]);

  return { previews, isLoaded, savePreview, forgetPreview };
}
