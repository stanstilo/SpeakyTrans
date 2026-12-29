import { useEffect, useMemo, useState } from "react";

const PEAKS_PER_SECOND = 50;
const MAX_BARS = 1200;
const peakCache = new WeakMap<Blob, Promise<Float32Array>>();

function readPeaks(blob: Blob): Promise<Float32Array> {
  let peaks = peakCache.get(blob);
  if (!peaks) {
    peaks = (async () => {
      // A low sample rate is plenty for drawing and keeps long files light.
      const context = new OfflineAudioContext(1, 1, 8000);
      const buffer = await context.decodeAudioData(await blob.arrayBuffer());
      const samples = buffer.getChannelData(0);
      const step = buffer.sampleRate / PEAKS_PER_SECOND;
      const result = new Float32Array(Math.ceil(samples.length / step));
      samples.forEach((sample, index) => {
        const slot = Math.floor(index / step);
        result[slot] = Math.max(result[slot], Math.abs(sample));
      });
      const loudest = result.reduce((most, value) => Math.max(most, value), 0);
      return loudest > 0 ? result.map((value) => value / loudest) : result;
    })();
    peakCache.set(blob, peaks);
  }
  return peaks;
}

/** The shape of the sound in one timeline clip. */
export function ClipWaveform({ blob, offset, duration }: { blob: Blob; offset: number; duration: number }) {
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  useEffect(() => {
    let active = true;
    setPeaks(null);
    // The clip still works without its drawing.
    readPeaks(blob).then((result) => { if (active) setPeaks(result); }, () => undefined);
    return () => { active = false; };
  }, [blob]);

  const path = useMemo(() => {
    if (!peaks) return "";
    const first = offset * PEAKS_PER_SECOND;
    const count = duration * PEAKS_PER_SECOND;
    const bars = Math.max(1, Math.min(MAX_BARS, Math.round(count)));
    let line = "";
    for (let bar = 0; bar < bars; bar += 1) {
      let height = 0.02;
      const until = first + (bar + 1) / bars * count;
      for (let index = Math.floor(first + bar / bars * count); index < until; index += 1) height = Math.max(height, peaks[index] ?? 0);
      const x = (bar + 0.5) / bars * 100;
      line += `M${x.toFixed(3)} ${(50 - height * 48).toFixed(1)}V${(50 + height * 48).toFixed(1)}`;
    }
    return line;
  }, [duration, offset, peaks]);

  return <svg className="clip-waveform" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg>;
}
