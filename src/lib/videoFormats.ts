export type VideoFormat = "mp4" | "webm";

export type RecordingFormatOption = {
  id: VideoFormat;
  label: string;
  mimeType: string;
};

const FORMAT_CANDIDATES: { id: VideoFormat; label: string; mimeTypes: string[] }[] = [
  {
    id: "mp4",
    label: "MP4",
    mimeTypes: ["video/mp4", "video/mp4;codecs=avc1.42E01E"],
  },
  {
    id: "webm",
    label: "WebM",
    mimeTypes: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"],
  },
];

export function getSupportedRecordingFormats(): RecordingFormatOption[] {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return [];

  return FORMAT_CANDIDATES.flatMap(({ id, label, mimeTypes }) => {
    const mimeType = mimeTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate));
    return mimeType ? [{ id, label, mimeType }] : [];
  });
}
