export type CharacterGender = "female" | "male";
export type CharacterMode = "animated" | "realistic";

export type AiCharacter = { id: string; name: string; gender: CharacterGender; look: string };

/** The people in the gallery. All of them are invented: their pictures were made with an image model. */
export const AI_CHARACTERS: readonly AiCharacter[] = [
  { id: "zaviela", name: "Zaviela", gender: "female", look: "Bright and confident" },
  { id: "kaivorn", name: "Kaivorn", gender: "male", look: "Calm and modern" },
  { id: "maristelle", name: "Maristelle", gender: "female", look: "Warm and natural" },
  { id: "thalorin", name: "Thalorin", gender: "male", look: "Relaxed and friendly" },
  { id: "ishvari", name: "Ishvari", gender: "female", look: "Poised and elegant" },
  { id: "azhariel", name: "Azhariel", gender: "male", look: "Creative and easygoing" },
  { id: "noemira", name: "Noemira", gender: "female", look: "Lively and casual" },
  { id: "renjiro", name: "Renjiro", gender: "male", look: "Young and laid-back" },
  { id: "sunhwa", name: "Sunhwa", gender: "female", look: "Sharp and professional" },
  { id: "mateovar", name: "Mateovar", gender: "male", look: "Steady and experienced" },
  { id: "odalynde", name: "Odalynde", gender: "female", look: "Wise and composed" },
  { id: "bramwick", name: "Bramwick", gender: "male", look: "Scholarly and kind" },
];

const asset = (path: string) => `${import.meta.env.BASE_URL}characters/${path}`;

export const getCharacter = (id: string) => AI_CHARACTERS.find((character) => character.id === id);
/** Small square picture for the gallery. */
export const characterThumbnail = (id: string) => asset(`${id}-thumb.webp`);
/** Cut-out picture, with transparency, that the animated version is drawn from. */
export const characterCutout = (id: string) => asset(`${id}.webp`);
/** Ordinary picture sent to the realistic swap. The Worker accepts only these exact files. */
export const characterPortrait = (id: string) => asset(`${id}.jpg`);
