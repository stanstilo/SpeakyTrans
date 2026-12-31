export type SoundEffectPreset = "chime" | "whoosh" | "click" | "impact" | "ambient";

export async function generateSoundEffect(preset: SoundEffectPreset, duration: number): Promise<Blob> {
  const AudioContextConstructor = window.OfflineAudioContext;
  if (!AudioContextConstructor) throw new Error("Sound effect generation is not supported in this browser.");
  const sampleRate = 44_100;
  const length = Math.max(0.1, Math.min(4, duration));
  const context = new AudioContextConstructor(1, Math.ceil(sampleRate * length), sampleRate);
  const master = context.createGain();
  master.gain.value = 0.7;
  master.connect(context.destination);

  if (preset === "whoosh" || preset === "ambient" || preset === "impact") {
    const noise = context.createBufferSource();
    const buffer = context.createBuffer(1, context.length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) data[index] = Math.random() * 2 - 1;
    noise.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = preset === "impact" ? "lowpass" : "bandpass";
    filter.frequency.setValueAtTime(preset === "impact" ? 180 : 1200, 0);
    filter.frequency.exponentialRampToValueAtTime(preset === "whoosh" ? 7000 : 350, length);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.001, 0);
    envelope.gain.linearRampToValueAtTime(preset === "impact" ? 0.9 : 0.45, length * (preset === "impact" ? 0.04 : 0.45));
    envelope.gain.exponentialRampToValueAtTime(0.001, length);
    noise.connect(filter).connect(envelope).connect(master);
    noise.start(0);
    noise.stop(length);
  }

  if (preset === "chime" || preset === "click" || preset === "impact" || preset === "ambient") {
    const frequencies = preset === "chime" ? [880, 1320, 1760]
      : preset === "click" ? [1100]
        : preset === "impact" ? [65, 110]
          : [220, 330];
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = preset === "impact" ? "sine" : "triangle";
      oscillator.frequency.setValueAtTime(frequency, 0);
      if (preset === "chime") oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.72, length);
      envelope.gain.setValueAtTime(0.001, 0);
      envelope.gain.linearRampToValueAtTime(preset === "click" ? 0.7 : 0.3 / frequencies.length, preset === "click" ? 0.005 : 0.03);
      envelope.gain.exponentialRampToValueAtTime(0.001, length);
      oscillator.connect(envelope).connect(master);
      oscillator.start(index * 0.025);
      oscillator.stop(length);
    });
  }

  const rendered = await context.startRendering();
  return new Blob([encodeWav(rendered)], { type: "audio/wav" });
}

export function encodeWav(buffer: AudioBuffer): ArrayBuffer {
  const samples = buffer.getChannelData(0);
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const value = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  });
  return bytes;
}
