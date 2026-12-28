import { mediaApiRequest } from "./mediaGeneration";

export type TranscriptAnalysis = {
  keyPoints: string[];
  resources: Array<{
    topic: string;
    website: string;
    url: string;
    reason: string;
  }>;
  beginnerContext: string[];
  nextSteps: string[];
};

export async function analyzeTranscript(transcript: string) {
  const response = await mediaApiRequest("/api/v1/editor/transcript-analysis", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ transcript }),
  });
  return await response.json() as TranscriptAnalysis;
}
