/**
 * Display width, in editor columns, using the same rule VS Code applies to
 * compute visible columns (`CursorColumns.visibleColumnFromColumn` in
 * `src/vs/editor/common/core/cursorColumns.ts`): walk grapheme clusters and
 * count a cluster as 2 columns if its first code point is fullwidth or an
 * emoji, otherwise 1. A base character followed by non-spacing marks is one
 * cluster, so it takes the width of its base.
 *
 * Tabs are not handled here; only `expandTabs` in `layout.ts` sees them.
 */

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function displayWidth(text: string): number {
  let width = 0;
  for (const { segment } of segmenter.segment(text)) {
    const codePoint = segment.codePointAt(0)!;
    width += isFullWidth(codePoint) || isEmojiImprecise(codePoint) ? 2 : 1;
  }
  return width;
}

/**
 * Verbatim from VS Code's `strings.isFullWidthCharacter`
 * (`src/vs/base/common/strings.ts`): CJK radicals through Hangul syllables,
 * CJK compatibility ideographs, fullwidth ASCII, and fullwidth symbol
 * variants. Like VS Code, supplementary-plane ideographs (U+20000 and up)
 * are not included and count as 1.
 */
function isFullWidth(codePoint: number): boolean {
  return (
    (codePoint >= 0x2e80 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xff01 && codePoint <= 0xff5e) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6)
  );
}

/** Verbatim from VS Code's `strings.isEmojiImprecise`. */
function isEmojiImprecise(x: number): boolean {
  return (
    (x >= 0x1f1e6 && x <= 0x1f1ff) ||
    x === 8986 ||
    x === 8987 ||
    x === 9200 ||
    x === 9203 ||
    (x >= 9728 && x <= 10175) ||
    x === 11088 ||
    x === 11093 ||
    (x >= 127744 && x <= 128591) ||
    (x >= 128640 && x <= 128764) ||
    (x >= 128992 && x <= 129008) ||
    (x >= 129280 && x <= 129535) ||
    (x >= 129648 && x <= 129782)
  );
}
