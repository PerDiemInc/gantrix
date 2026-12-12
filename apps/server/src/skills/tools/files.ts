import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { asToolResult, resolveInWorkspace, ToolError, walk } from '../workspace.ts';

const MAX_READ_BYTES = 256 * 1024;
const MAX_WRITE_BYTES = 1024 * 1024;
const MAX_LIST_ENTRIES = 500;
const SKIP_DIRS = new Set(['.git', 'node_modules']);

const pathArg = z.string().describe('path relative to the task workspace');

export function fileTools(workspace: string) {
  const readFileTool = tool(
    ({ path }) =>
      asToolResult(async () => {
        const file = await resolveInWorkspace(workspace, path);
        const info = await stat(file);
        if (!info.isFile()) throw new ToolError(`"${path}" is not a file.`);
        if (info.size > MAX_READ_BYTES) {
          throw new ToolError(`"${path}" is ${info.size} bytes; the limit is ${MAX_READ_BYTES}.`);
        }
        const data = await readFile(file);
        if (data.subarray(0, 8192).includes(0)) throw new ToolError(`"${path}" is a binary file.`);
        return data.toString('utf8');
      }),
    {
      name: 'read_file',
      description: 'Read a UTF-8 text file from the task workspace.',
      schema: z.object({ path: pathArg }),
    },
  );

  const writeFileTool = tool(
    ({ path, content }) =>
      asToolResult(async () => {
        const bytes = Buffer.byteLength(content, 'utf8');
        if (bytes > MAX_WRITE_BYTES) {
          throw new ToolError(`Content is ${bytes} bytes; the limit is ${MAX_WRITE_BYTES}.`);
        }
        const file = await resolveInWorkspace(workspace, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content, 'utf8');
        return `Wrote ${bytes} bytes to ${path}.`;
      }),
    {
      name: 'write_file',
      description:
        'Create or overwrite a UTF-8 text file in the task workspace. Folders are created.',
      schema: z.object({ path: pathArg, content: z.string() }),
    },
  );

  const listFilesTool = tool(
    ({ path }) =>
      asToolResult(async () => {
        const dir = await resolveInWorkspace(workspace, path ?? '.');
        // Symlinks are shown (name@) but never followed; they may point outside the workspace.
        const entries = await walk(dir, SKIP_DIRS, MAX_LIST_ENTRIES + 1);
        const lines = entries
          .slice(0, MAX_LIST_ENTRIES)
          .map((e) =>
            e.kind === 'link' ? `${e.path}@` : e.kind === 'dir' ? `${e.path}/` : e.path,
          );
        if (entries.length > MAX_LIST_ENTRIES)
          lines.push(`[stopped at ${MAX_LIST_ENTRIES} entries]`);
        return lines.length ? lines.sort().join('\n') : '(empty)';
      }),
    {
      name: 'list_files',
      description: 'List files under a folder of the task workspace (recursive).',
      schema: z.object({ path: pathArg.optional() }),
    },
  );

  const editFileTool = tool(
    ({ path, target, replacement, replaceAll }) =>
      asToolResult(async () => {
        if (!target) throw new ToolError('target must not be empty.');
        const file = await resolveInWorkspace(workspace, path);
        const info = await stat(file);
        if (!info.isFile()) throw new ToolError(`"${path}" is not a file.`);
        if (info.size > MAX_READ_BYTES) {
          throw new ToolError(`"${path}" is ${info.size} bytes; the limit is ${MAX_READ_BYTES}.`);
        }
        const raw = await readFile(file);
        if (raw.subarray(0, 8192).includes(0)) throw new ToolError(`"${path}" is a binary file.`);
        const text = raw.toString('utf8');
        const count = text.split(target).length - 1;
        if (count === 0) {
          throw new ToolError(
            `Target text not found in "${path}". Read the file and match exact text.`,
          );
        }
        if (count > 1 && !replaceAll) {
          throw new ToolError(
            `Target text appears ${count} times in "${path}". Include more surrounding context or pass replaceAll: true.`,
          );
        }
        const updated = replaceAll
          ? text.replaceAll(target, replacement)
          : text.replace(target, replacement);
        const bytes = Buffer.byteLength(updated, 'utf8');
        if (bytes > MAX_WRITE_BYTES) {
          throw new ToolError(
            `Edited file would be ${bytes} bytes; the limit is ${MAX_WRITE_BYTES}.`,
          );
        }
        await writeFile(file, updated, 'utf8');
        return `Updated ${path} (${replaceAll ? count : 1} replacement${count === 1 || !replaceAll ? '' : 's'}, ${bytes} bytes).`;
      }),
    {
      name: 'edit_file',
      description:
        'Apply a targeted search-and-replace edit to an existing UTF-8 text file in the workspace instead of rewriting the whole file.',
      schema: z.object({
        path: pathArg,
        target: z.string().min(1).describe('Exact existing text to replace'),
        replacement: z.string().describe('Replacement text (empty string to delete)'),
        replaceAll: z
          .boolean()
          .optional()
          .describe('Replace every occurrence instead of requiring a unique match'),
      }),
    },
  );

  const searchFilesTool = tool(
    ({ query, path, caseSensitive }) =>
      asToolResult(async () => {
        const needle = query.trim();
        if (!needle) throw new ToolError('query must not be empty.');
        const dir = await resolveInWorkspace(workspace, path ?? '.');
        const entries = await walk(dir, SKIP_DIRS, MAX_LIST_ENTRIES);
        const hits: string[] = [];
        const needleCmp = caseSensitive ? needle : needle.toLowerCase();
        for (const entry of entries) {
          if (entry.kind !== 'file') continue;
          if (hits.length >= 60) break;
          const full = await resolveInWorkspace(dir, entry.path).catch(() => null);
          if (!full) continue;
          const info = await stat(full).catch(() => null);
          if (!info || !info.isFile() || info.size > MAX_READ_BYTES) continue;
          const raw = await readFile(full).catch(() => null);
          if (!raw || raw.subarray(0, 4096).includes(0)) continue;
          const lines = raw.toString('utf8').split('\n');
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i] ?? '';
            const hay = caseSensitive ? line : line.toLowerCase();
            if (hay.includes(needleCmp)) {
              const rel =
                path && path !== '.' ? `${path.replace(/\/$/, '')}/${entry.path}` : entry.path;
              hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 180)}`);
              if (hits.length >= 60) break;
            }
          }
        }
        return hits.length
          ? `${hits.join('\n')}${hits.length >= 60 ? '\n[stopped at 60 matches]' : ''}`
          : 'No matches found.';
      }),
    {
      name: 'search_files',
      description: 'Search text across workspace files and return matching file:line snippets.',
      schema: z.object({
        query: z.string().min(1).describe('Text to search for'),
        path: pathArg.optional().describe('Optional subfolder to restrict search'),
        caseSensitive: z.boolean().optional(),
      }),
    },
  );

  return [readFileTool, writeFileTool, editFileTool, searchFilesTool, listFilesTool];
}
