import * as vscode from "vscode";

import { resolveFormat, resolveWidth } from "./config";
import { buildTitle, render } from "./format";
import {
  assembleSection,
  expandTabs,
  type LineRange,
  leadingWhitespace,
  mergeRanges,
} from "./layout";
import { findSections, nestSections, type SectionNode } from "./sections";

export function activate(context: vscode.ExtensionContext): void {
  // Formats are user-configurable for any language id, so the providers are
  // registered for every document and simply return nothing when the
  // language has no format.
  const everything: vscode.DocumentSelector = "*";
  const foldingChanged = new vscode.EventEmitter<void>();

  // VS Code has no change event for document symbols, so the outline is
  // refreshed by re-registering the provider, which makes it re-query.
  let symbolProvider = registerSymbolProvider(everything);

  // A section folds from the banner's first line. Language servers often fold
  // the banner's comment lines from that same line (rust-analyzer does), and
  // VS Code keeps only one fold per start line: the one from the provider it
  // ranks first. It ranks language-specific selectors above "*", then newer
  // registrations above older ones, so the provider is registered per
  // language and re-registered after other extensions come up, to rank first.
  let foldingProvider: vscode.Disposable | undefined;
  let activeExtensions = -1;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const refreshFolding = async () => {
    activeExtensions = countActiveExtensions();
    const languages = await vscode.languages.getLanguages();
    foldingProvider?.dispose();
    foldingProvider = registerFoldingProvider(languages, foldingChanged.event);
  };
  const scheduleFoldingRefresh = (onlyIfExtensionsChanged: boolean) => {
    if (
      onlyIfExtensionsChanged &&
      countActiveExtensions() === activeExtensions
    ) {
      return;
    }
    clearTimeout(pending);
    pending = setTimeout(() => void refreshFolding(), 300);
  };
  void refreshFolding();

  context.subscriptions.push(
    foldingChanged,
    { dispose: () => symbolProvider.dispose() },
    {
      dispose: () => {
        clearTimeout(pending);
        foldingProvider?.dispose();
      },
    },
    // A language server typically registers its providers when its document
    // is shown, and starts publishing diagnostics soon after it registers.
    vscode.window.onDidChangeActiveTextEditor(() =>
      scheduleFoldingRefresh(false),
    ),
    vscode.languages.onDidChangeDiagnostics(() => scheduleFoldingRefresh(true)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      const parsing =
        event.affectsConfiguration("sectionizr.formats") ||
        event.affectsConfiguration("editor.tabSize");
      if (parsing || event.affectsConfiguration("sectionizr.folding")) {
        foldingChanged.fire();
      }
      if (parsing || event.affectsConfiguration("sectionizr.outline")) {
        symbolProvider.dispose();
        symbolProvider = registerSymbolProvider(everything);
      }
    }),

    vscode.commands.registerCommand("sectionizr.createSection0", () =>
      createSection(0),
    ),
    vscode.commands.registerCommand("sectionizr.createSection1", () =>
      createSection(1),
    ),
  );
}

export function deactivate(): void {
  // Nothing to clean up; all disposables are owned by the context.
}

function countActiveExtensions(): number {
  return vscode.extensions.all.filter((extension) => extension.isActive).length;
}

function registerFoldingProvider(
  languages: string[],
  onDidChangeFoldingRanges: vscode.Event<void>,
): vscode.Disposable {
  // An exact language match scores as high as a language server's own
  // selector; "*" still covers languages registered after this call.
  const selector: vscode.DocumentSelector = [
    ...languages.map((language) => ({ language })),
    "*",
  ];
  return vscode.languages.registerFoldingRangeProvider(selector, {
    onDidChangeFoldingRanges,
    provideFoldingRanges: (document) =>
      sectionsOf(document, "folding")
        .filter((section) => section.end > section.bannerEnd)
        .map(
          (section) =>
            new vscode.FoldingRange(
              section.start,
              section.end,
              vscode.FoldingRangeKind.Region,
            ),
        ),
  });
}

function registerSymbolProvider(
  selector: vscode.DocumentSelector,
): vscode.Disposable {
  return vscode.languages.registerDocumentSymbolProvider(
    selector,
    {
      provideDocumentSymbols: (document) =>
        nestSections(sectionsOf(document, "outline")).map((node) =>
          toSymbol(document, node),
        ),
    },
    { label: "Sectionizr" },
  );
}

/**
 * The document's sections, or none if `feature` is switched off for the
 * document or its language has no comment format.
 */
function sectionsOf(
  document: vscode.TextDocument,
  feature: "folding" | "outline",
) {
  const scope = { uri: document.uri, languageId: document.languageId };
  if (
    !vscode.workspace
      .getConfiguration("sectionizr", scope)
      .get<boolean>(feature, true)
  ) {
    return [];
  }
  const format = resolveFormat(
    document.languageId,
    vscode.workspace
      .getConfiguration("sectionizr", scope)
      .get<Record<string, unknown>>("formats", {}),
  );
  if (!format) {
    return [];
  }
  // Providers have no editor, so `editor.tabSize` stands in for the editor's
  // (possibly auto-detected) tab size. It only matters for tab-indented banners.
  const tabSize = vscode.workspace
    .getConfiguration("editor", scope)
    .get<unknown>("tabSize");
  const lines: string[] = [];
  for (let line = 0; line < document.lineCount; line++) {
    lines.push(document.lineAt(line).text);
  }
  return findSections(lines, format, typeof tabSize === "number" ? tabSize : 4);
}

function toSymbol(
  document: vscode.TextDocument,
  node: SectionNode,
): vscode.DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(
    node.title,
    node.level === 0 ? "section" : "subsection",
    vscode.SymbolKind.Namespace,
    new vscode.Range(
      node.start,
      0,
      node.end,
      document.lineAt(node.end).text.length,
    ),
    document.lineAt(node.titleLine).range,
  );
  symbol.children = node.children.map((child) => toSymbol(document, child));
  return symbol;
}

function tabSizeOf(editor: vscode.TextEditor): number {
  const { tabSize } = editor.options;
  return typeof tabSize === "number" ? tabSize : 4;
}

async function createSection(level: 0 | 1): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }

  const document = editor.document;
  const scope = { uri: document.uri, languageId: document.languageId };
  const editorConfig = vscode.workspace.getConfiguration("editor", scope);
  const ownConfig = vscode.workspace.getConfiguration("sectionizr", scope);

  const format = resolveFormat(
    document.languageId,
    ownConfig.get<Record<string, unknown>>("formats", {}),
  );
  if (!format) {
    void vscode.window.showWarningMessage(
      `Sectionizr: no comment format for language "${document.languageId}". ` +
        'Add one under the "sectionizr.formats" setting.',
    );
    return;
  }

  const width = resolveWidth(
    ownConfig.get("width"),
    editorConfig.get("rulers"),
    editorConfig.get("wordWrapColumn"),
  );
  const tabSize = tabSizeOf(editor);
  const uppercaseLevel0 = ownConfig.get<boolean>("uppercaseLevel0", true);
  const blankLines = ownConfig.get<boolean>("blankLines", true);
  const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";

  const ranges: LineRange[] = mergeRanges(
    editor.selections.map((selection) => ({
      start: selection.start.line,
      end: selection.end.line,
    })),
  );

  const edits = ranges.map((range) => {
    const lines: string[] = [];
    for (let line = range.start; line <= range.end; line++) {
      lines.push(document.lineAt(line).text);
    }

    const indent = leadingWhitespace(lines[0]);
    const body = render({
      title: buildTitle(lines),
      level,
      format,
      width,
      indentWidth: expandTabs(indent, tabSize),
      uppercaseLevel0,
    });

    return {
      range: new vscode.Range(
        range.start,
        0,
        range.end,
        document.lineAt(range.end).text.length,
      ),
      text: assembleSection(body, indent, blankLines).join(eol),
    };
  });

  // One edit call, so the whole thing is a single undo step.
  const applied = await editor.edit((builder) => {
    for (const edit of edits) {
      builder.replace(edit.range, edit.text);
    }
  });
  if (!applied) {
    void vscode.window.showWarningMessage(
      "Sectionizr: the edit could not be applied (the document may be read-only).",
    );
  }
}
