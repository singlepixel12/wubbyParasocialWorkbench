import { Fragment } from 'react';
import type { TextSegment } from '@/lib/utils/emphasis';

/** Recap text with its titles in italics. Plain React text nodes, so the recap stays escaped. */
export function EmphasizedText({ segments }: { segments: TextSegment[] }) {
  return segments.map(({ text, em }, i) =>
    em ? <em key={i}>{text}</em> : <Fragment key={i}>{text}</Fragment>
  );
}
