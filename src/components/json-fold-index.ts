import type { EditorState, Text } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>;
export type FoldRange = { from: number; to: number };
export type FoldEntry = FoldRange & { summary: string };
export type FoldIndex = { entries: FoldEntry[]; summaries: Map<number, FoldEntry>; visitedNodes: number };
type Container = { name: string; from: number; to: number; depth: number; count: number; items: string[]; entry?: FoldEntry };

function truncate(value: string, limit: number): string {
  let result = '';
  let count = 0;
  for (const character of value) {
    if (count++ === limit) return `${result}…`;
    result += character;
  }
  return result;
}

function stringPreview(doc: Text, node: SyntaxNode): string {
  const start = node.from + 1;
  const end = node.to - 1;
  const raw = doc.sliceString(start, Math.min(end, start + 52 * 6));
  let offset = 0;
  let units = 0;
  while (offset < raw.length && units++ < 52) offset += raw[offset] === '\\' ? raw[offset + 1] === 'u' ? 6 : 2 : 1;
  const decoded = JSON.parse(`"${raw.slice(0, offset)}"`) as string;
  const shortened = truncate(decoded, 24);
  return JSON.stringify(shortened === decoded && start + offset < end ? `${shortened}…` : shortened);
}

function preview(doc: Text, node: SyntaxNode): string {
  if (node.name === 'Object') return '{…}';
  if (node.name === 'Array') return '[…]';
  if (node.name === 'String') return `str ${stringPreview(doc, node)}`;
  return truncate(doc.sliceString(node.from, Math.min(node.to, node.from + 101)), 100);
}

function addChild(doc: Text, container: Container, node: SyntaxNode) {
  if (container.name === 'Object') {
    if (node.name !== 'Property') return;
    container.count++;
    if (container.items.length < 3 && node.firstChild && node.lastChild) {
      container.items.push(`${stringPreview(doc, node.firstChild)}: ${preview(doc, node.lastChild)}`);
    }
  } else if (['Object', 'Array', 'String', 'Number', 'True', 'False', 'Null'].includes(node.name)) {
    container.count++;
    if (container.items.length < 3) container.items.push(preview(doc, node));
  }
}

function summary(container: Container): string {
  const array = container.name === 'Array';
  const content = `${container.items.join(', ')}${container.count > 3 ? ', …' : ''}`;
  return truncate(`${array ? 'array' : 'object'}: ${container.count} ${array ? '[' : '{'}${content}${array ? ']' : '}'}`, 100);
}

export function* createFoldIndex(state: EditorState, tree = syntaxTree(state)): Generator<void, FoldIndex> {
  const result: FoldIndex = { entries: [], summaries: new Map(), visitedNodes: 0 };
  const containers: Container[] = [];
  const cursor = tree.cursor();
  let depth = 0;
  for (;;) {
    const parent = containers.at(-1);
    if (parent && parent.depth + 1 === depth) addChild(state.doc, parent, cursor.node);
    if (cursor.name === 'Object' || cursor.name === 'Array') {
      const entry = { from: cursor.from + 1, to: cursor.to - 1, summary: '' };
      const container: Container = { name: cursor.name, ...entry, depth, count: 0, items: [] };
      if (entry.from < entry.to) {
        container.entry = entry;
        result.entries.push(entry);
        result.summaries.set(entry.from, entry);
      }
      containers.push(container);
    }
    result.visitedNodes++;
    yield;
    if (cursor.firstChild()) { depth++; continue; }
    for (;;) {
      const container = containers.at(-1);
      if (container?.depth === depth) {
        containers.pop();
        if (container.entry) container.entry.summary = summary(container);
      }
      if (cursor.nextSibling()) break;
      if (!cursor.parent()) return result;
      depth--;
    }
  }
}

export function foldSummary(state: EditorState, range: FoldRange): string {
  let node: SyntaxNode | null = syntaxTree(state).resolve(range.from - 1, 1);
  while (node && !((node.name === 'Object' || node.name === 'Array') && node.from + 1 === range.from && node.to - 1 === range.to)) node = node.parent;
  if (!node) return '…';
  const container: Container = { name: node.name, ...range, depth: 0, count: 0, items: [] };
  try {
    for (let child = node.firstChild; child; child = child.nextSibling) addChild(state.doc, container, child);
    return summary(container);
  } catch { return '…'; }
}
