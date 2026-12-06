import type { Caption } from "../types";
import { cleanTranscript } from "./captionText";

type Chunk = { text: string; timestamp: [number, number | null] };
type Reply = { id: number; chunks?: Chunk[]; error?: string };

const MAX_WORDS = 3; // short captions keep words close to the voice
const PAUSE_SECONDS = 0.5;

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, { resolve: (chunks: Chunk[]) => void; reject: (error: Error) => void }>();

function failAll(message: string) {
  waiting.forEach((request) => request.reject(new Error(message)));
  waiting.clear();
  worker?.terminate();
  worker = null;
}

function send(audio?: Float32Array, language?: string): Promise<Chunk[]> {
  if (!worker) {
    worker = new Worker(new URL("./transcribe.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const { id, chunks, error } = event.data;
      const request = waiting.get(id);
      waiting.delete(id);
      if (error) request?.reject(new Error(error));
      else request?.resolve(chunks ?? []);
    };
    worker.onerror = () => failAll("The transcription worker could not run.");
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ id, audio, language }, audio ? [audio.buffer] : []);
  });
}

/** Call once at startup so the model is ready before the first recording ends. */
export function preloadTranscriber(): void {
  void send().catch((error) => console.warn("Could not preload the transcription model:", error));
}

/** Whisper expects 16 kHz mono samples. */
async function decodeAudio(blob: Blob): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const mono = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) mono[i] += data[i] / buffer.numberOfChannels;
    }
    return mono;
  } finally {
    await context.close();
  }
}

function toCaptions(chunks: Chunk[], language: string): Caption[] {
  const captions: Caption[] = [];
  let words: string[] = [];
  let start = 0;
  let end = 0;
  const flush = () => {
    if (words.length) captions.push({ id: Date.now() + Math.random(), text: words.join(" "), start, end });
    words = [];
  };
  for (const chunk of chunks) {
    const text = cleanTranscript(chunk.text, language);
    if (!text) continue;
    const [from, to] = chunk.timestamp;
    if (words.length && from - end > PAUSE_SECONDS) flush();
    if (!words.length) start = from;
    words.push(text);
    end = Math.max(from + 0.1, to ?? from + 0.3);
    if (words.length >= MAX_WORDS || /[.!?]$/.test(text)) flush();
  }
  flush();
  return captions;
}

export async function transcribeRecording(blob: Blob, language: string): Promise<Caption[]> {
  const audio = await decodeAudio(blob);
  const chunks = await send(audio, language.split("-")[0].toLowerCase());
  return toCaptions(chunks, language);
}