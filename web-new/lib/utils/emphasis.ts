/**
 * Emphasis in AI-written recaps. Film, show and game titles arrive as `*Inside Man*`; this
 * splits the text into plain and emphasised runs so they can be drawn as real `<em>` elements
 * (see EmphasizedText) and the text stays escaped.
 */

export interface TextSegment {
  text: string;
  em: boolean;
}

/**
 * A title pair: asterisks hugging their text, on one line, not touching a letter, digit or
 * another asterisk on the outside. Anything else (`5 * 3`, `f*ck`, `**bold**`, a lone `*`) is
 * left as typed.
 */
const EMPHASIS = /(?<![\p{L}\p{N}_*])\*(?!\s)([^*\n]*[^*\s])\*(?![\p{L}\p{N}_*])/gu;

/** Split text into plain and emphasised segments. Text without titles is one plain segment. */
export function parseEmphasis(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(EMPHASIS)) {
    if (match.index > end) segments.push({ text: text.slice(end, match.index), em: false });
    segments.push({ text: match[1], em: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) segments.push({ text: text.slice(end), em: false });
  return segments;
}

/** The text a reader sees, without the title markers. */
export function visibleText(segments: TextSegment[]): string {
  return segments.map((segment) => segment.text).join('');
}

/** The first `length` visible characters, keeping each segment's emphasis. */
export function truncateSegments(segments: TextSegment[], length: number): TextSegment[] {
  const kept: TextSegment[] = [];
  let left = length;
  for (const { text, em } of segments) {
    if (left <= 0) break;
    kept.push({ text: text.slice(0, left), em });
    left -= text.length;
  }
  return kept;
}
