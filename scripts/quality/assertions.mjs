import ts from 'typescript';

// Follow only the callee, never arguments or the contents of comments and strings.
function names(node) {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) return [...names(node.expression), node.name.text];
  if (ts.isTaggedTemplateExpression(node)) return names(node.tag);
  if (ts.isCallExpression(node) || ts.isParenthesizedExpression(node))
    return names(node.expression);
  return [];
}

function justified(node, file) {
  const title = node.arguments[1];
  if (file.startsWith('e2e/') && title && ts.isStringLiteralLike(title) && title.text.trim()) {
    // Playwright's test.skip(condition, reason) and test.fixme(condition, reason).
    return true;
  }
  return /\/\/\s*skip:\s*\S.*\n\s*$/i.test(
    node.getFullText().slice(0, node.getLeadingTriviaWidth()),
  );
}

function declaration(node, file) {
  const [runner, ...modifiers] = names(node.expression);
  if (['fit', 'ftest', 'fdescribe'].includes(runner)) return 'focused test';
  const disabled = ['xit', 'xtest', 'xdescribe'].includes(runner);
  if (!disabled && !['describe', 'suite', 'it', 'test'].includes(runner)) return;
  const options = node.arguments[1];
  if (options && ts.isObjectLiteralExpression(options)) {
    for (const option of options.properties) {
      if (ts.isPropertyAssignment(option) && option.initializer.kind === ts.SyntaxKind.TrueKeyword)
        modifiers.push(option.name.text);
    }
  }
  if (modifiers.includes('only')) return 'focused test';
  if (
    disabled ||
    modifiers.some((key) => ['skip', 'skipIf', 'runIf', 'todo', 'fixme'].includes(key))
  ) {
    if (!justified(node, file)) return 'disabled test without reason';
  }
}

// Playwright's retrying matchers are asynchronous. Its generic value matchers
// (toBe, toEqual, etc.) and Testing Library's DOM matchers are synchronous.
const retrying =
  /^to(Be(Attached|Checked|Disabled|Editable|Empty|Enabled|Focused|Hidden|InViewport|OK|Visible)|Contain(Class|Text)|Have(AccessibleDescription|AccessibleErrorMessage|AccessibleName|Attribute|CSS|Class|Count|Id|JSProperty|Role|Screenshot|Text|Title|URL|Value|Values)|MatchAriaSnapshot|Pass)$/;

function asyncAssertion(node, file) {
  const [root, ...parts] = names(node);
  if (root === 'waitFor' || (root === 'vi' && parts.includes('waitFor'))) return true;
  if (root === 'assert' && ['rejects', 'doesNotReject'].includes(parts.at(-1))) return true;
  if (root !== 'expect') return false;
  return (
    parts.some((key) => ['resolves', 'rejects', 'poll', 'element'].includes(key)) ||
    (file.startsWith('e2e/') && retrying.test(parts.at(-1)))
  );
}

export function assertionFindings(source) {
  const file = source.fileName;
  const findings = [];
  function visit(node) {
    // Visit the complete call chain once, including it.skipIf(...)(...) and it.only.each(...).
    const chained =
      (ts.isCallExpression(node.parent) || ts.isPropertyAccessExpression(node.parent)) &&
      node.parent.expression === node;
    if (ts.isCallExpression(node) && !chained) {
      let kind = declaration(node, file);
      let outer = node;
      while (ts.isParenthesizedExpression(outer.parent) || ts.isVoidExpression(outer.parent))
        outer = outer.parent;
      if (!kind && ts.isExpressionStatement(outer.parent) && asyncAssertion(node, file)) {
        kind = 'unawaited async assertion';
      }
      if (kind) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        findings.push({
          scope: 'tests',
          kind,
          symbol: names(node.expression).join('.'),
          content:
            kind === 'unawaited async assertion' ? node.getText() : node.arguments[0]?.getText(),
          locations: [{ file, line }],
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(source, visit);
  return findings;
}
