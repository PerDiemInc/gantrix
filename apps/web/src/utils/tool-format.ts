export interface ParsedToolCall {
  tool: string;
  kind: 'shell' | 'write' | 'read' | 'web' | 'deploy' | 'other';
  headline: string;
  detail: string;
  filePath?: string;
  command?: string;
}

/** Parses an event tool call ("write_file {\"path\":\"site/index.html\"}") into structured UI fields. */
export function parseToolCall(tool: string | undefined, text: string): ParsedToolCall {
  const name = tool ?? text.split(/\s+/)[0] ?? 'tool';
  const rawRest = text.startsWith(name) ? text.slice(name.length).trim() : text.trim();
  let parsed: Record<string, unknown> | null = null;
  if (rawRest.startsWith('{')) {
    try {
      const obj = JSON.parse(rawRest);
      if (obj && typeof obj === 'object') parsed = obj as Record<string, unknown>;
    } catch {
      // truncated JSON summary — fall back to regex extraction below
    }
  }

  const str = (key: string): string | undefined => {
    const val = parsed?.[key];
    if (typeof val === 'string') return val;
    const match = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`).exec(rawRest);
    return match?.[1];
  };

  if (name === 'shell') {
    const command = str('command') ?? rawRest;
    return {
      tool: name,
      kind: 'shell',
      headline: 'Run shell command',
      detail: command,
      command,
    };
  }
  if (name === 'write_file' || name === 'edit_file') {
    const filePath = str('path');
    return {
      tool: name,
      kind: 'write',
      headline: filePath
        ? `${name === 'edit_file' ? 'Edited' : 'Wrote'} ${filePath}`
        : name === 'edit_file'
          ? 'Edited file'
          : 'Wrote file',
      detail: filePath ?? rawRest,
      ...(filePath ? { filePath } : {}),
    };
  }
  if (name === 'read_file' || name === 'list_files' || name === 'search_files') {
    const filePath = str('path');
    const query = str('query');
    return {
      tool: name,
      kind: 'read',
      headline:
        name === 'list_files'
          ? `Listed ${filePath || 'workspace'}`
          : name === 'search_files'
            ? `Searched "${query || '...'}"${filePath ? ` in ${filePath}` : ''}`
            : `Read ${filePath || 'file'}`,
      detail: filePath ?? query ?? rawRest,
      ...(filePath ? { filePath } : {}),
    };
  }
  if (name === 'web_fetch') {
    const url = str('url');
    return {
      tool: name,
      kind: 'web',
      headline: url ? `Fetched ${url}` : 'Web fetch',
      detail: url ?? rawRest,
    };
  }
  if (name === 'deploy_site') {
    const folder = str('folder') ?? str('name');
    return {
      tool: name,
      kind: 'deploy',
      headline: folder ? `Deployed ${folder}` : 'Deployed site',
      detail: rawRest,
    };
  }
  return {
    tool: name,
    kind: 'other',
    headline: name,
    detail: rawRest,
  };
}
