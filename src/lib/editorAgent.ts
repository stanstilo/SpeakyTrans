import { mediaApiRequest } from "./mediaGeneration";
import type { VideoEffectId } from "../types";

export type EditorAgentContext = {
  duration: number;
  playhead: number;
  captions: Array<{ text: string; start: number; end: number }>;
  effects: VideoEffectId[];
};

export type EditorAgentAction =
  | { type: "color"; values: Partial<Record<"brightness" | "exposure" | "contrast" | "saturation" | "temperature" | "tint", number>> }
  | { type: "effect"; id: VideoEffectId; enabled: boolean }
  | { type: "add-title"; text: string; start: number; end: number }
  | { type: "add-caption"; text: string; start: number; end: number };

export type EditorAgentPlan = {
  summary: string;
  actions: EditorAgentAction[];
};

export async function requestEditorAgentPlan(instruction: string, context: EditorAgentContext) {
  const response = await mediaApiRequest("/api/v1/editor/agent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ instruction, context }),
  });
  return await response.json() as EditorAgentPlan;
}
