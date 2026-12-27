/**
 * Video Helper Utilities
 * Date formatting and video URL parsing functions
 * Ported from: src/vodDiary.js
 */

import { format, parseISO } from 'date-fns';
import { logger } from './logger';
import { lastNDays } from './date-range';
import { parseEmphasis, truncateSegments, visibleText, type TextSegment } from './emphasis';

/**
 * Determine date format based on locale/timezone
 * Returns 'dmy' for Australian locale, 'mdy' for US/other
 */
export function getLocaleFormat(): 'dmy' | 'mdy' {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const lang = navigator.language || 'en-US';
  const isAU = tz.startsWith('Australia') || lang.toLowerCase().includes('-au');
  return isAU ? 'dmy' : 'mdy';
}

/**
 * Format date for display based on locale
 * Returns DD/MM/YYYY for AU, MM/DD/YYYY for US
 */
export function formatDateDisplay(dateObj: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = pad(dateObj.getDate());
  const m = pad(dateObj.getMonth() + 1);
  const y = dateObj.getFullYear();
  return getLocaleFormat() === 'dmy' ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}

/**
 * Extract original title from video URL
 * Removes timestamp suffix (_1753659052_000) and decodes URL encoding
 * Returns clean title for display without technical artifacts
 *
 * Example:
 * Input: "https://archive.wubby.tv/vods/public/jul_2025/27_MEDIA%20SHARE_1753659052_000.mp4"
 * Output: "27_MEDIA SHARE"
 */
export function extractOriginalTitle(videoUrl: string): string {
  if (!videoUrl || videoUrl === '#') return '';

  try {
    // Get the filename from the URL
    const url = new URL(videoUrl);
    const pathParts = url.pathname.split('/');
    const filename = pathParts[pathParts.length - 1];

    // Remove the file extension
    const nameWithoutExt = filename.replace(/\.(mp4|webm|avi|mov)$/i, '');

    // Decode URL encoding and replace %20 with spaces
    const decodedName = decodeURIComponent(nameWithoutExt);

    // Remove timestamp suffix (e.g., _1753659052_000)
    const nameWithoutTimestamp = decodedName.replace(/_\d+_\d+$/, '');

    return nameWithoutTimestamp;
  } catch (error) {
    logger.error('Error extracting original title:', error);
    return '';
  }
}

/**
 * Get date range for "This Week" preset
 * Returns { from: 7 days ago, to: today } as whole local days (see date-range.ts)
 */
export function getThisWeekRange(): { from: Date; to: Date } {
  return lastNDays(7);
}

/**
 * Format date for Flatpickr/date picker based on locale
 * Returns format string for date picker library
 */
export function getDatePickerFormat(): string {
  return getLocaleFormat() === 'dmy' ? 'd/M/y' : 'M/d/y';
}

/**
 * Formats a date for display in a long format
 *
 * @param dateString - ISO date string or Date object
 * @returns Formatted date (e.g., "January 18, 2025")
 *
 * @example
 * ```ts
 * formatDateLong('2025-01-18T20:00:00Z'); // "January 18, 2025"
 * formatDateLong(new Date()); // "November 8, 2025"
 * ```
 */
export function formatDateLong(dateString: string | Date): string {
  try {
    const date = typeof dateString === 'string' ? parseISO(dateString) : dateString;
    return format(date, 'MMMM d, yyyy');
  } catch (error) {
    logger.error('Error formatting date:', error);
    return new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
}

/**
 * Formats summary text for better readability
 *
 * Splits text by newlines and formats paragraphs with proper spacing
 *
 * @param summaryText - Raw summary text (may contain newlines)
 * @returns Formatted summary text with proper paragraph spacing
 *
 * @example
 * ```ts
 * formatSummaryText('First paragraph\n\nSecond paragraph');
 * // "First paragraph\n\nSecond paragraph"
 *
 * formatSummaryText(null);
 * // "- This vod has no summary -"
 * ```
 */
export function formatSummaryText(summaryText: string | null | undefined): string {
  try {
    if (!summaryText) return '- This vod has no summary -';

    // Validate input type
    if (typeof summaryText !== 'string') {
      logger.warn('Summary text is not a string:', typeof summaryText);
      return '- This vod has no summary -';
    }

    // Split by newlines, trim whitespace, and rejoin with double newlines
    return summaryText
      .split(/\n+/)
      .map((paragraph) => paragraph.trim())
      .filter((paragraph) => paragraph.length > 0)
      .join('\n\n');
  } catch (error) {
    logger.error('Error formatting summary text:', error);
    return '- This vod has no summary -';
  }
}

/**
 * Extract hook (1-2 sentences) from summary for browse cards
 *
 * This creates a scannable "hook" by taking the first 1-2 sentences
 * of a summary, making browse pages easier to scan.
 *
 * Works on what the reader sees: `*title*` markers don't count towards the length, a
 * sentence never ends inside a title, and a title cut by the length limit stays italic.
 *
 * @param summary - Full AI-generated summary text
 * @param maxLength - Maximum visible length before the "..." (default: 100)
 * @returns Short 1-2 sentence hook, as segments for `EmphasizedText`
 *
 * @example
 * ```ts
 * extractHook('He watches *Inside Man* with the chat for most of the night. Then bed.');
 * // [{ text: 'He watches ', em: false }, { text: 'Inside Man', em: true },
 * //  { text: ' with the chat for most of the night', em: false }, { text: '.', em: false }]
 * ```
 */
export function extractHook(summary: string, maxLength: number = 100): TextSegment[] {
  if (!summary || typeof summary !== 'string') {
    return [];
  }

  const plain = (text: string): TextSegment => ({ text, em: false });
  const segments = parseEmphasis(summary);
  const sentences = splitSentences(segments);

  if (sentences.length === 0) {
    const cut = truncateSegments(segments, maxLength);
    return summary.length > maxLength ? [...cut, plain('...')] : cut;
  }

  let hook = sentences[0];

  // If first sentence is too short (< 50 chars), add second sentence
  if (visibleText(hook).length < 50 && sentences[1]) {
    hook = [...hook, plain('. '), ...sentences[1]];
  }

  // Add period if missing
  if (!/[.!?]$/.test(visibleText(hook))) {
    hook = [...hook, plain('.')];
  }

  // Trim to max length if needed
  if (visibleText(hook).length > maxLength) {
    const cut = visibleText(hook).substring(0, maxLength);
    const indent = cut.length - cut.trimStart().length;
    const words = cut.trim();
    // Only trim to the last complete word if that doesn't make it too short
    const lastSpace = words.lastIndexOf(' ');
    const length = lastSpace > maxLength * 0.8 ? lastSpace : words.length;
    hook = [...truncateSegments(hook, indent + length), plain('...')];
  }

  return hook;
}

/** Split at a period, exclamation or question mark followed by space, outside titles only. */
function splitSentences(segments: TextSegment[]): TextSegment[][] {
  const sentences: TextSegment[][] = [[]];
  for (const segment of segments) {
    const parts = segment.em ? [segment.text] : segment.text.split(/[.!?]+\s+/);
    parts.forEach((text, i) => {
      if (i > 0) sentences.push([]);
      if (text) sentences[sentences.length - 1].push({ text, em: segment.em });
    });
  }
  return sentences.filter((sentence) => visibleText(sentence).trim().length > 0);
}
