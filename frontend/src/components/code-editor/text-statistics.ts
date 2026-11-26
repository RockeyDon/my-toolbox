export type TextStatistics = { lines: number; characters: number };

export function textStatistics(text: string, lines: number): TextStatistics {
  let characters = 0;
  for (let offset = 0; offset < text.length; characters++) offset += text.codePointAt(offset)! > 0xffff ? 2 : 1;
  return { lines, characters };
}
