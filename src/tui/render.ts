import { Option } from 'effect';
import { countDescendants, type NodeWithPath } from '../data/nodes';
import type { Node } from '../data/schema';
import { truncate } from '../format';
import { getBreadcrumbPath, getCurrentList, getSelectedIndex, getSelectedNode } from './navigation';
import type { AppState, Dialog, DialogFocus, TaskChoice, TitleDialog } from './state';

/** The keys the help dialog lists, in order. */
export const KEY_BINDINGS: ReadonlyArray<readonly [keys: string, action: string]> = [
  ['↑ k', 'Move up'],
  ['↓ j', 'Move down'],
  ['→ l Enter Space', 'Open the task'],
  ['← h', 'Back to the parent task'],
  ['n', 'New task'],
  ['e', 'Edit the title'],
  ['d', 'Mark done or open'],
  ['x', 'Delete'],
  ['v', 'Move under another task'],
  ['/ f', 'Search'],
  ['m', 'Switch Zen and List view'],
  ['Cmd+C', 'Copy the title'],
  ['?', 'This help'],
  ['q', 'Quit'],
];

export const KEY_HINTS = '/ search  m view  n new  e edit  v move  x delete  d done  ? help';

const EMPTY_LIST = "No tasks. Press 'n' to create one.";

function allDescendantsDone(node: Node): boolean {
  return node.children.every((child) => child.status === 'done' && allDescendantsDone(child));
}

function statusLabel(node: Node): string {
  if (node.status !== 'done') return '';
  return allDescendantsDone(node) ? ' (done)' : ' (done, partial)';
}

function countLabel(node: Node): string {
  const count = countDescendants(node);
  return count === 0 ? '' : ` [${count}]`;
}

/** One task as a line of text: title, subtask count, and status. */
export function formatTaskLine(node: Node, maxTitleLength: number): string {
  return `${truncate(node.title, maxTitleLength)}${countLabel(node)}${statusLabel(node)}`;
}

export function formatBreadcrumb(state: AppState, width: number): string {
  const path = getBreadcrumbPath(state);
  if (path.length === 0) return truncate(state.project.project_name, width - 2);

  const segments = path.map((node) => truncate(node.title, 20));
  let breadcrumb = segments.join(' > ');
  while (segments.length > 1 && breadcrumb.length > width - 2) {
    segments.shift();
    breadcrumb = `... > ${segments.join(' > ')}`;
  }
  return breadcrumb;
}

/** Zen view: only the selected task. */
export function formatZen(state: AppState, width: number): string {
  return Option.match(getSelectedNode(state), {
    onNone: () => EMPTY_LIST,
    onSome: (selected) => `> ${formatTaskLine(selected, width - 4)}`,
  });
}

/** List view: every task at this level, scrolled so the selection stays visible. */
export function formatList(state: AppState, width: number, rows: number): string {
  const list = getCurrentList(state);
  if (list.length === 0) return EMPTY_LIST;

  const selectedIndex = getSelectedIndex(state);
  const visible = Math.max(Math.min(list.length, rows), 1);
  const start = Math.max(selectedIndex - visible + 1, 0);
  const lines = list.slice(start, start + visible).map((node, offset) => {
    const marker = start + offset === selectedIndex ? '>' : ' ';
    return `${marker} ${formatTaskLine(node, width - 25)}`;
  });

  const below = list.length - start - visible;
  if (below > 0) lines.push(`  +${below} more`);
  return lines.join('\n');
}

export function toTaskChoice({ node, path }: NodeWithPath): TaskChoice {
  return {
    nodeId: node.id,
    title: path.length === 1 ? 'Top level' : node.title,
    pathTitles: path.slice(1, -1).map((ancestor) => ancestor.title),
  };
}

function formatChoices(
  choices: ReadonlyArray<TaskChoice>,
  index: number,
  width: number
): ReadonlyArray<string> {
  return choices.map((choice, position) => {
    const marker = position === index ? '>' : ' ';
    const where = choice.pathTitles.length > 0 ? ` (${choice.pathTitles.join(' > ')})` : '';
    return `${marker} ${truncate(choice.title, width - 8)}${where}`;
  });
}

function formatButtons(confirmLabel: string, focus: DialogFocus): string {
  return focus === 'confirm' ? `[${confirmLabel}]  Cancel` : ` ${confirmLabel}  [Cancel]`;
}

export type DialogView = { title: string; body: string; height: number };

function titleDialog(title: string, confirmLabel: string, dialog: TitleDialog): DialogView {
  const field = dialog.input === '' ? '(type here)' : dialog.input;
  const body = [
    `Title: ${field}`,
    Option.getOrElse(dialog.error, () => ''),
    '',
    formatButtons(confirmLabel, dialog.focus),
    '',
    'Tab: switch  Enter: confirm  Esc: cancel',
  ];
  return { title, body: body.join('\n'), height: 10 };
}

/** The text of the open dialog, sized to fit a terminal `width` columns wide. */
export function describeDialog(state: AppState, dialog: Dialog, width: number): DialogView {
  switch (dialog._tag) {
    case 'NewTask':
      return titleDialog('New Task', 'Create', dialog);
    case 'EditTask':
      return titleDialog('Edit Task', 'Save', dialog);
    case 'DeleteTask': {
      const selected = getSelectedNode(state);
      const count = Option.match(selected, { onNone: () => 0, onSome: countDescendants });
      const title = Option.match(selected, { onNone: () => '', onSome: (node) => node.title });
      const body = [
        `"${truncate(title, width - 4)}"`,
        count > 0 ? `This deletes it and ${count} subtasks.` : 'This deletes the task.',
        '',
        formatButtons('Delete', dialog.focus),
        '',
        'Tab: switch  Enter: confirm  Esc: cancel',
      ];
      return { title: 'Delete Task?', body: body.join('\n'), height: 10 };
    }
    case 'Help': {
      const keyWidth = Math.max(...KEY_BINDINGS.map(([keys]) => keys.length)) + 2;
      const lines = KEY_BINDINGS.map(([keys, action]) => `${keys.padEnd(keyWidth)}${action}`);
      return {
        title: 'Keys',
        body: [...lines, '', 'Press any key to close'].join('\n'),
        height: KEY_BINDINGS.length + 6,
      };
    }
    case 'MoveTask': {
      const lines = formatChoices(dialog.targets, dialog.index, width);
      return {
        title: 'Move to',
        body: [...lines, '', '↑↓: select  Enter: move  Esc: cancel'].join('\n'),
        height: Math.min(dialog.targets.length + 6, 16),
      };
    }
    case 'Search': {
      const lines = formatChoices(dialog.results, dialog.index, width);
      const noMatches = lines.length === 0 && dialog.query.trim() !== '' ? ['No matches.'] : [];
      const body = [
        `Search: ${dialog.query}`,
        '',
        ...lines,
        ...noMatches,
        '',
        'Type to search  ↑↓: select  Enter: go  Esc: cancel',
      ];
      return {
        title: 'Search',
        body: body.join('\n'),
        height: Math.min(dialog.results.length + 8, 18),
      };
    }
  }
}
