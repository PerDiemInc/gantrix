export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  children: FileTreeNode[];
}

/** Turns flat relative workspace paths into a sorted folder-first tree. */
export function buildFileTree(paths: readonly string[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  const findOrAdd = (list: FileTreeNode[], name: string, path: string, kind: 'dir' | 'file') => {
    let existing = list.find((n) => n.name === name && n.kind === kind);
    if (!existing) {
      existing = { name, path, kind, children: [] };
      list.push(existing);
    }
    return existing;
  };

  for (const raw of paths) {
    const isDir = raw.endsWith('/');
    const clean = raw.replace(/\/$/, '').replace(/@$/, '');
    if (!clean) continue;
    const segments = clean.split('/').filter(Boolean);
    let cursor = root;
    let accum = '';
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      accum = accum ? `${accum}/${seg}` : seg;
      const last = i === segments.length - 1;
      const node = findOrAdd(cursor, seg, accum, last && !isDir ? 'file' : 'dir');
      cursor = node.children;
    }
  }

  const sortNodes = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) if (n.children.length) sortNodes(n.children);
    return nodes;
  };

  return sortNodes(root);
}
