const MODEL = "@cf/baai/bge-m3"; // reads about 100 languages, 1024 numbers per text

export async function embed(ai: Ai, texts: string[]): Promise<number[][]> {
  const result = (await ai.run(MODEL, { text: texts })) as { data?: number[][] };
  return result.data ?? [];
}
