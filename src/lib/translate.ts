type MyMemoryResponse = {
  responseStatus: number;
  responseData?: { translatedText?: string };
};

export async function translateCaption(
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
  signal?: AbortSignal,
): Promise<string> {
  const query = new URLSearchParams({
    q: text,
    langpair: `${sourceLanguage}|${targetLanguage}`,
  });
  const response = await fetch(`https://api.mymemory.translated.net/get?${query}`, { signal });
  if (!response.ok) throw new Error("Translation service is unavailable. Try again in a moment.");

  const result = (await response.json()) as MyMemoryResponse;
  if (result.responseStatus !== 200 || !result.responseData?.translatedText) {
    throw new Error("This caption could not be translated. Check the selected languages and try again.");
  }
  return result.responseData.translatedText;
}
