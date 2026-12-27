/**
 * Recap italics: `*Inside Man*` in an AI-written recap is shown as an italic title.
 *
 * WHAT THIS FILE CANNOT COVER (jsdom has no layout, fonts or paint). Needs a human:
 * - that the italics are legible at card size on the dark theme;
 * - that the slant looks right in the font really painted. On 2026-12-27 that was the system font,
 *   not Hanken Grotesk (--font-sans is Tailwind's default). If that is fixed, load its italic too;
 * - that the two-line clamp on a collapsed card still cuts cleanly.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmphasizedText } from '@/components/video/EmphasizedText';
import { VideoCard } from '@/components/vod-diary/VideoCard';
import { VideoDetailView } from '@/components/video/VideoDetailView';
import { VideoMetadata } from '@/components/video/VideoMetadata';
import { parseEmphasis } from '@/lib/utils/emphasis';
import { extractHook } from '@/lib/utils/video-helpers';
import { createMockVideo, renderWithProviders } from '../test-utils';

/** Rendered HTML of a recap: shows exactly what is italic and what is escaped. */
const html = (text: string) => render(<EmphasizedText segments={parseEmphasis(text)} />).container.innerHTML;
const hookHtml = (text: string, max = 120) =>
  render(<EmphasizedText segments={extractHook(text, max)} />).container.innerHTML;

describe('recap text', () => {
  it('italicises one pair', () => {
    expect(html('He watches *Inside Man* tonight.')).toBe('He watches <em>Inside Man</em> tonight.');
  });

  it('italicises several pairs', () => {
    expect(html('*Inside Man* then *Playrooms*')).toBe('<em>Inside Man</em> then <em>Playrooms</em>');
  });

  it.each([
    ['(*Jaws*), *Alien*.', '(<em>Jaws</em>), <em>Alien</em>.'],
    ["*Jaws*'s shark", "<em>Jaws</em>'s shark"],
    ['"*Jaws*"—*Alien*!', '"<em>Jaws</em>"—<em>Alien</em>!'],
    ['*Jeopardy!* night', '<em>Jeopardy!</em> night'],
  ])('italicises a pair next to punctuation: %s', (text, expected) => {
    expect(html(text)).toBe(expected);
  });

  it.each([
    '5 * 3',
    '5 * 3 * 2',
    '5*3*2',
    'a lone *star in a recap',
    'a trailing star* in a recap',
    'what the f*ck, holy sh*t',
    '*ss and sh*t',
    '**not our format**',
    'an *open star\n\nand a close* in the next paragraph',
    '* a list item\n* another',
    '**',
    '*',
  ])('shows asterisks that are not a title pair as typed: %j', (text) => {
    expect(html(text)).toBe(text);
  });

  it('still italicises a title after a stray asterisk', () => {
    expect(html('*approx 5 films, *Jaws* first')).toBe('*approx 5 films, <em>Jaws</em> first');
  });

  it('leaves a recap without asterisks as one untouched text', () => {
    const text = 'First paragraph.\n\nSecond paragraph.';
    expect(parseEmphasis(text)).toEqual([{ text, em: false }]);
    expect(html(text)).toBe(text);
  });

  it('keeps HTML escaped, inside and outside a title', () => {
    const { container } = render(
      <EmphasizedText segments={parseEmphasis('<img src=x onerror=alert(1)> *<b>Jaws</b>*')} />
    );
    expect(container.querySelector('img, b')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror=alert(1)> <b>Jaws</b>');
  });
});

describe('extractHook', () => {
  it('italicises a title in the hook', () => {
    expect(hookHtml('Wubby and the chat sit down for a rewatch of *Austin Powers* tonight. More.')).toBe(
      'Wubby and the chat sit down for a rewatch of <em>Austin Powers</em> tonight.'
    );
  });

  it('closes the italics when the length limit cuts inside a title', () => {
    expect(hookHtml('He starts watching *The Good the Bad and the Ugly* tonight', 30)).toBe(
      'He starts watching <em>The Good</em>...'
    );
  });

  it('does not count asterisks towards the limit', () => {
    const text = 'He spends the whole evening on *Inside Man* now.';
    expect(hookHtml(text, text.length - 2)).toBe('He spends the whole evening on <em>Inside Man</em> now.');
  });

  it('does not end a sentence inside a title', () => {
    expect(hookHtml('Tonight the whole chat settles in to watch *Mr. Robot* together. More.')).toBe(
      'Tonight the whole chat settles in to watch <em>Mr. Robot</em> together.'
    );
  });

  it('adds no full stop after a title that ends in its own punctuation', () => {
    expect(hookHtml('Tonight the whole chat settles in to watch *Jeopardy!*')).toBe(
      'Tonight the whole chat settles in to watch <em>Jeopardy!</em>'
    );
  });

  // Expected values recorded from extractHook before it understood italics.
  it.each([
    ['', 120, ''],
    ['Short one! Second one here. Third.', 120, 'Short one. Second one here.'],
    ['A first sentence that is comfortably past fifty characters long. Next.', 120, 'A first sentence that is comfortably past fifty characters long.'],
    ['No punctuation', 120, 'No punctuation.'],
    ['Wubby reacts to Reddit posts and laughs', 20, 'Wubby reacts to Redd...'],
    [' One more thing', 11, ' One more t...'],
    ['... ', 120, '... '],
    ['5 * 3 is fifteen', 120, '5 * 3 is fifteen.'],
  ])('leaves a hook without titles as it was: %j', (text, max, expected) => {
    expect(hookHtml(text, max)).toBe(expected);
  });
});

describe('where recaps are shown', () => {
  const summary = 'Wubby watches *Inside Man* with the chat for most of the night. Then *Playrooms*.\n\nThe end.';
  const italics = (root: HTMLElement) => [...root.querySelectorAll('em')].map((el) => el.textContent);

  it('diary card: italic in the hook and in the expanded recap', async () => {
    const { container } = renderWithProviders(<VideoCard video={createMockVideo({ summary })} />);
    expect(italics(container)).toEqual(['Inside Man']);
    expect(container.querySelector('p')).toHaveClass('line-clamp-2');

    await userEvent.click(screen.getByRole('button', { name: /read more/i }));
    expect(italics(container)).toEqual(['Inside Man', 'Playrooms']);
    expect(container.textContent).not.toContain('*');
  });

  it('/watch: italic, paragraph breaks kept', () => {
    const { container } = renderWithProviders(<VideoDetailView video={createMockVideo({ summary })} />);
    expect(italics(container)).toEqual(['Inside Man', 'Playrooms']);
    const recap = container.querySelector('p.whitespace-pre-line');
    expect(recap?.textContent).toBe(summary.replaceAll('*', ''));
  });

  it('/transcript: italic, paragraph breaks kept', () => {
    const { container } = renderWithProviders(<VideoMetadata video={createMockVideo({ summary })} />);
    expect(italics(container)).toEqual(['Inside Man', 'Playrooms']);
    const recap = container.querySelector('p.whitespace-pre-line');
    expect(recap?.textContent).toBe(summary.replaceAll('*', ''));
  });

  it('keeps the "no summary" fallbacks', async () => {
    const video = createMockVideo({ summary: '' });
    const card = renderWithProviders(<VideoCard video={video} />);
    await userEvent.click(screen.getByRole('button', { name: /read more/i }));
    expect(screen.getByText('No summary available for this video.')).toBeInTheDocument();
    card.unmount();

    const watch = renderWithProviders(<VideoDetailView video={video} />);
    expect(screen.getByText('No summary available for this video.')).toBeInTheDocument();
    watch.unmount();

    renderWithProviders(<VideoMetadata video={video} />);
    expect(screen.getByText('- This vod has no summary -')).toBeInTheDocument();
  });
});
