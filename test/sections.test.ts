import { describe, expect, it } from "vitest";
import { DEFAULT_FORMATS } from "../src/config";
import { type CommentFormat, render } from "../src/format";
import { findSections, nestSections, type Section } from "../src/sections";

const PY = DEFAULT_FORMATS.python;
const JS = DEFAULT_FORMATS.javascript;
const C = DEFAULT_FORMATS.c;
const HTML = DEFAULT_FORMATS.html;

function banner(
  title: string,
  level: 0 | 1,
  format: CommentFormat = PY,
  { width = 80, indent = "" } = {},
): string[] {
  return render({
    title,
    level,
    format,
    width,
    indentWidth: indent.length,
    uppercaseLevel0: true,
  }).map((line) => indent + line);
}

function outline(sections: Section[]) {
  return sections.map(({ level, title, start, titleLine, end }) => ({
    level,
    title,
    start,
    titleLine,
    end,
  }));
}

describe("findSections", () => {
  it("finds level 0 and level 1 banners with their extents", () => {
    const lines = [
      ...banner("Database", 0), // 0-2
      "", // 3
      "import db", // 4
      "", // 5
      ...banner("Queries", 1), // 6
      "def q(): pass", // 7
      "", // 8
      ...banner("Helpers", 1), // 9
      "def h(): pass", // 10
      "", // 11
      "", // 12
      ...banner("Server", 0), // 13-15
      "serve()", // 16
    ];

    expect(outline(findSections(lines, PY, 4))).toEqual([
      { level: 0, title: "DATABASE", start: 0, titleLine: 1, end: 10 },
      { level: 1, title: "Queries", start: 6, titleLine: 6, end: 7 },
      { level: 1, title: "Helpers", start: 9, titleLine: 9, end: 10 },
      { level: 0, title: "SERVER", start: 13, titleLine: 14, end: 16 },
    ]);
  });

  it("ends a section with no content at its banner", () => {
    const lines = [...banner("Empty", 1), "", ...banner("Next", 1)];
    const [empty] = findSections(lines, PY, 4);
    expect(empty.end).toBe(empty.bannerEnd);
  });

  it("recognises banners regardless of the width they were made at", () => {
    const lines = [
      ...banner("Narrow", 0, PY, { width: 40 }),
      "x = 1",
      ...banner("Wide", 1, PY, { width: 120 }),
      "y = 2",
    ];
    expect(findSections(lines, PY, 4).map((s) => s.title)).toEqual([
      "NARROW",
      "Wide",
    ]);
  });

  it("lets a plain divider close open sections", () => {
    const lines = [
      ...banner("Top", 0), // 0-2
      ...banner("Sub", 1), // 3
      "a = 1", // 4
      "", // 5
      ...banner("", 0), // 6: divider
      "b = 2", // 7
    ];
    expect(findSections(lines, PY, 4).map((s) => s.end)).toEqual([4, 4]);
  });

  it("ends an indented section at the first dedented line", () => {
    const lines = [
      "class A:", // 0
      ...banner("Methods", 1, PY, { indent: "    " }), // 1
      "    def m(self): pass", // 2
      "", // 3
      "x = A()", // 4
    ];
    const [section] = findSections(lines, PY, 4);
    expect(section.end).toBe(2);
  });

  it("does not let a deeper banner close a shallower section", () => {
    const lines = [
      ...banner("Outer", 1), // 0
      "class A:", // 1
      ...banner("Inner", 1, PY, { indent: "    " }), // 2
      "    pass", // 3
      "z = 1", // 4
    ];
    expect(findSections(lines, PY, 4).map((s) => s.end)).toEqual([4, 3]);
  });

  it("compares indents by tab-expanded width", () => {
    const lines = [
      ...banner("Tabbed", 1, PY, { indent: "\t" }),
      "        body", // 8 spaces == one tab at tabSize 8
      "    shallower",
    ];
    expect(findSections(lines, PY, 8)[0].end).toBe(1);
  });

  it.each([
    ["javascript", JS],
    ["c", C],
    ["html", HTML],
  ])("works with %s comment tokens", (_, format) => {
    const lines = [
      ...banner("Alpha", 0, format),
      "x",
      ...banner("Beta", 1, format),
      "y",
    ];
    expect(outline(findSections(lines, format, 4))).toEqual([
      { level: 0, title: "ALPHA", start: 0, titleLine: 1, end: 5 },
      { level: 1, title: "Beta", start: 4, titleLine: 4, end: 5 },
    ]);
  });

  it("ignores ordinary comments that resemble banners", () => {
    const lines = [
      "# foo #",
      "## note ##",
      "#####",
      "# just a comment",
      "#!/usr/bin/env python",
      "// regular comment //",
      "/* block */",
    ];
    expect(findSections(lines, PY, 4)).toEqual([]);
    expect(findSections(lines, JS, 4)).toEqual([]);
    expect(findSections(lines, C, 4)).toEqual([]);
  });

  it("does not treat a lone level 0 title line as a banner", () => {
    expect(findSections([banner("Orphan", 0)[1], "x"], PY, 4)).toEqual([]);
  });

  it("tolerates trailing whitespace on banner lines", () => {
    const lines = banner("Spaced", 1).map((line) => `${line}  `);
    expect(findSections([...lines, "x"], PY, 4)).toHaveLength(1);
  });

  it("finds nothing when the fill is whitespace", () => {
    const format = { prefix: "#", fill: " ", suffix: "#" };
    expect(
      findSections(["#      #", "#  T   #", "#      #"], format, 4),
    ).toEqual([]);
  });
});

describe("nestSections", () => {
  it("nests level 1 sections under their level 0 section", () => {
    const lines = [
      ...banner("One", 0),
      ...banner("A", 1),
      "a",
      ...banner("B", 1),
      "b",
      ...banner("Two", 0),
      "c",
    ];
    const tree = nestSections(findSections(lines, PY, 4));
    expect(
      tree.map((node) => [node.title, node.children.map((c) => c.title)]),
    ).toEqual([
      ["ONE", ["A", "B"]],
      ["TWO", []],
    ]);
  });

  it("keeps top-level level 1 sections at the root", () => {
    const lines = [...banner("A", 1), "a", ...banner("B", 1), "b"];
    const tree = nestSections(findSections(lines, PY, 4));
    expect(tree.map((node) => node.title)).toEqual(["A", "B"]);
  });
});
