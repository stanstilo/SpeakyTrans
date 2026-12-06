import { pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

// "base" balances size and accuracy. "onnx-community/whisper-small_timestamped" is more accurate but bigger and slower.
const MODEL = "onnx-community/whisper-base_timestamped";

let loading: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

/** Downloads on first use; the library then keeps the model files in the browser cache. */
function load() {
  loading ??= (pipeline("automatic-speech-recognition", MODEL) as Promise<AutomaticSpeechRecognitionPipeline>)
    .catch((error) => {
      loading = null; // allow a retry
      throw error;
    });
  return loading;
}

self.onmessage = async (event: MessageEvent<{ id: number; audio?: Float32Array; language?: string }>) => {
  const { id, audio, language } = event.data;
  try {
    const transcriber = await load();
    if (!audio) return self.postMessage({ id, chunks: [] });
    const output = await transcriber(audio, {
      language,
      task: "transcribe",
      return_timestamps: "word",
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    const result = Array.isArray(output) ? output[0] : output;
    self.postMessage({ id, chunks: result.chunks ?? [] });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};