import type { CaptionStyle, VideoFilter } from "../types";

export const templateCategories = ["All", "Creator", "Podcast", "Education", "Travel", "Business", "Lifestyle", "Gaming", "Product"] as const;
export type TemplateCategory = (typeof templateCategories)[number];

export type TemplatePreset = {
  id: string;
  name: string;
  category: Exclude<TemplateCategory, "All">;
  description: string;
  style: CaptionStyle;
  filter: VideoFilter;
  scene: string;
  caption: [string, string];
  filterLabel: string;
};

export const templates: TemplatePreset[] = [
  { id: "classic", name: "Classic", category: "Creator", description: "A crisp, confident look for everyday clips.", style: "classic", filter: "none", scene: "studio", caption: ["MAKE IT", "CLEAR"], filterLabel: "Original" },
  { id: "pop", name: "Pop", category: "Creator", description: "A lively highlight that keeps every word in focus.", style: "highlight", filter: "warm", scene: "sunset", caption: ["SAY IT", "LOUD"], filterLabel: "Warm" },
  { id: "minimal", name: "Minimal", category: "Education", description: "Quiet subtitles for explainers and thoughtful stories.", style: "minimal", filter: "cool", scene: "mist", caption: ["LESS", "BUT BETTER"], filterLabel: "Cool" },
  { id: "podcast-focus", name: "Podcast Focus", category: "Podcast", description: "Bold, readable captions for interviews and hot takes.", style: "highlight", filter: "none", scene: "podcast", caption: ["THE", "BIG IDEA"], filterLabel: "Original" },
  { id: "travel-postcard", name: "Travel Postcard", category: "Travel", description: "Warm tones and a relaxed title-card feel.", style: "classic", filter: "warm", scene: "coast", caption: ["TAKE THE", "SCENIC ROUTE"], filterLabel: "Warm" },
  { id: "business-brief", name: "Business Brief", category: "Business", description: "Polished, high-contrast captions for your next pitch.", style: "minimal", filter: "none", scene: "office", caption: ["IDEAS INTO", "ACTION"], filterLabel: "Original" },
  { id: "soft-story", name: "Soft Story", category: "Lifestyle", description: "A gentle color grade for personal moments.", style: "classic", filter: "warm", scene: "soft", caption: ["A LITTLE", "MOMENT"], filterLabel: "Warm" },
  { id: "game-on", name: "Game On", category: "Gaming", description: "Cool contrast and punchy captions for big plays.", style: "highlight", filter: "cool", scene: "neon", caption: ["LEVEL", "UP"], filterLabel: "Cool" },
  { id: "product-story", name: "Product Story", category: "Product", description: "A clean showcase that lets the details breathe.", style: "minimal", filter: "cool", scene: "product", caption: ["MADE FOR", "YOUR EVERYDAY"], filterLabel: "Cool" },
  { id: "study-mode", name: "Study Mode", category: "Education", description: "A calm, distraction-light style for learning clips.", style: "classic", filter: "cool", scene: "paper", caption: ["HERE'S THE", "SHORT VERSION"], filterLabel: "Cool" },
  { id: "after-hours", name: "After Hours", category: "Creator", description: "A cinematic monochrome mood with clear subtitles.", style: "minimal", filter: "mono", scene: "noir", caption: ["STAY FOR", "THE STORY"], filterLabel: "Mono" },
  { id: "glow-up", name: "Glow Up", category: "Lifestyle", description: "Warm, bright captions made for a before-and-after.", style: "highlight", filter: "warm", scene: "glow", caption: ["A NEW", "PERSPECTIVE"], filterLabel: "Warm" },
];
