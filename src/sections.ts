import type { CommentFormat } from "./format";
import { expandTabs, leadingWhitespace } from "./layout";

/**
 * Minimum run of fill characters required on each side of a level 1 title,
 * and half the minimum length of a rule. Banners are recognised by shape, not
 * by exact width, so this is what keeps ordinary comments such as `# foo #`
 * from being mistaken for banners.
 */
export const MIN_FILL_RUN = 3;

/** A section: a titled banner plus the lines it governs. */
export interface Section {
  level: 0 | 1;
  /** The title as written in the banner, trimmed. */
  title: string;
  /** First line of the banner. */
  start: number;
  /** The line holding the title (the middle line of a level 0 banner). */
  titleLine: number;
  /** Last line of the banner itself. */
  bannerEnd: number;
  /**
   * Last line of the section, inclusive, with trailing blank lines dropped.
   * Equals `bannerEnd` when the section has no content.
   */
  end: number;
}

export interface SectionNode extends Section {
  children: SectionNode[];
}

/**
 * A recognised banner. Dividers (a lone rule) are not sections, but they
 * close any open section at their indent. `rank` orders what closes what: a
 * banner closes open sections at the same indent whose level is >= its rank.
 */
interface Banner {
  section?: Omit<Section, "end">;
  rank: 0 | 1;
  line: number;
  indent: number;
}

/** The text between `prefix` and `suffix`, or undefined if not delimited. */
function inner(text: string, format: CommentFormat): string | undefined {
  const { prefix, suffix } = format;
  if (
    text.length < prefix.length + suffix.length ||
    !text.startsWith(prefix) ||
    !text.endsWith(suffix)
  ) {
    return undefined;
  }
  return text.slice(prefix.length, text.length - suffix.length);
}

function isRule(text: string, format: CommentFormat): boolean {
  const middle = inner(text, format);
  return (
    middle !== undefined &&
    middle.length >= 2 * MIN_FILL_RUN &&
    [...middle].every((char) => char === format.fill)
  );
}

/** The title of a level 1 banner (`fill… Title …fill`), if `text` is one. */
function level1Title(text: string, format: CommentFormat): string | undefined {
  const middle = inner(text, format);
  if (middle === undefined) {
    return undefined;
  }
  const { fill } = format;
  let left = 0;
  while (left < middle.length && middle[left] === fill) {
    left++;
  }
  let right = middle.length;
  while (right > left && middle[right - 1] === fill) {
    right--;
  }
  if (left < MIN_FILL_RUN || middle.length - right < MIN_FILL_RUN) {
    return undefined;
  }
  const rest = middle.slice(left, right);
  const title = rest.trim();
  return rest.startsWith(" ") && rest.endsWith(" ") && title.length > 0
    ? title
    : undefined;
}

/** The title of a level 0 banner's middle line, if `text` can be one. */
function level0Title(text: string, format: CommentFormat): string | undefined {
  const middle = inner(text, format);
  const title = middle?.trim();
  return title ? title : undefined;
}

function splitIndent(line: string, tabSize: number) {
  const indent = leadingWhitespace(line);
  return {
    indent,
    width: expandTabs(indent, tabSize),
    body: line.slice(indent.length).trimEnd(),
  };
}

function findBanners(
  lines: string[],
  format: CommentFormat,
  tabSize: number,
): Banner[] {
  const banners: Banner[] = [];

  for (let i = 0; i < lines.length; i++) {
    const { indent, width, body } = splitIndent(lines[i], tabSize);

    if (isRule(body, format)) {
      if (i + 2 < lines.length) {
        const middle = splitIndent(lines[i + 1], tabSize);
        const bottom = splitIndent(lines[i + 2], tabSize);
        const title = level0Title(middle.body, format);
        if (
          title !== undefined &&
          !isRule(middle.body, format) &&
          middle.indent === indent &&
          bottom.indent === indent &&
          bottom.body === body
        ) {
          banners.push({
            section: {
              level: 0,
              title,
              start: i,
              titleLine: i + 1,
              bannerEnd: i + 2,
            },
            rank: 0,
            line: i,
            indent: width,
          });
          i += 2;
          continue;
        }
      }
      banners.push({ rank: 0, line: i, indent: width });
      continue;
    }

    const title = level1Title(body, format);
    if (title !== undefined) {
      banners.push({
        section: { level: 1, title, start: i, titleLine: i, bannerEnd: i },
        rank: 1,
        line: i,
        indent: width,
      });
    }
  }
  return banners;
}

/**
 * Finds every section banner in `lines` and works out where each section
 * ends. Banners are matched by shape rather than exact width, so banners
 * created at another width (or edited by hand) are still found.
 *
 * A section ends just before the next banner at the same indent that is of
 * the same or a higher level (a level 0 banner or a plain divider closes
 * everything; a level 1 banner closes only level 1), or before the first
 * non-blank line indented less than the banner. Trailing blank lines are not
 * part of the section.
 */
export function findSections(
  lines: string[],
  format: CommentFormat,
  tabSize: number,
): Section[] {
  // A whitespace fill would make every indented blank-ish comment a banner.
  if (format.fill.trim() === "") {
    return [];
  }

  const banners = findBanners(lines, format, tabSize);
  const sections: Section[] = [];

  banners.forEach((banner, index) => {
    const { section } = banner;
    if (!section) {
      return;
    }

    let limit = lines.length;
    for (const next of banners.slice(index + 1)) {
      if (
        next.indent < banner.indent ||
        (next.indent === banner.indent && next.rank <= section.level)
      ) {
        limit = next.line;
        break;
      }
    }

    let end = section.bannerEnd;
    for (let line = section.bannerEnd + 1; line < limit; line++) {
      const text = lines[line];
      if (text.trim() === "") {
        continue;
      }
      if (splitIndent(text, tabSize).width < banner.indent) {
        break;
      }
      end = line;
    }

    sections.push({ ...section, end });
  });

  return sections;
}

/**
 * Arranges sections into a tree by line containment, e.g. level 1 sections
 * under the level 0 section they fall in. Expects sections in document order,
 * as returned by `findSections`.
 */
export function nestSections(sections: Section[]): SectionNode[] {
  const roots: SectionNode[] = [];
  const stack: SectionNode[] = [];

  for (const section of sections) {
    const node: SectionNode = { ...section, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].end < node.start) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent && node.end <= parent.end) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }
  return roots;
}
