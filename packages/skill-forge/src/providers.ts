import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompleteOptions, Provider } from './types.ts';

const TEN_MINUTES = 10 * 60_000;

export function runCommand(
  bin: string,
  args: string[],
  input: string,
  cwd: string,
  timeoutMs = TEN_MINUTES,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${bin} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.stdin.on('error', () => {});
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`${bin} exited with ${code}: ${stderr.slice(-500)}`));
    });
    child.stdin.end(input);
  });
}

export function withSystem(prompt: string, options?: CompleteOptions): string {
  return options?.system ? `${options.system}\n\n---\n\n${prompt}` : prompt;
}

export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

export function claudeProvider(model: string | null, bin = 'claude'): Provider {
  return {
    id: model ? `claude:${model}` : 'claude',
    async complete(prompt, options) {
      const dir = await mkdtemp(join(tmpdir(), 'skill-forge-claude-'));
      try {
        const args = [
          '-p',
          '--output-format',
          'text',
          '--tools',
          '',
          '--disable-slash-commands',
          '--no-session-persistence',
        ];
        if (model) args.push('--model', model);
        const out = await runCommand(bin, args, withSystem(prompt, options), dir);
        return out.trim();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export function chatgptProvider(model: string | null, bin = 'codex'): Provider {
  return {
    id: model ? `chatgpt:${model}` : 'chatgpt',
    async complete(prompt, options) {
      const dir = await mkdtemp(join(tmpdir(), 'skill-forge-codex-'));
      try {
        const reply = join(dir, 'reply.txt');
        const args = [
          'exec',
          '--skip-git-repo-check',
          '--sandbox',
          'read-only',
          '--ephemeral',
          '-o',
          reply,
        ];
        if (model) args.push('--model', model);
        args.push('-');
        await runCommand(bin, args, withSystem(prompt, options), dir);
        return (await readFile(reply, 'utf8')).trim();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export function ollamaProvider(
  model: string,
  baseUrl = 'http://127.0.0.1:11434',
  timeoutMs = TEN_MINUTES,
): Provider {
  return {
    id: `ollama:${model}`,
    async complete(prompt, options) {
      const messages = [
        ...(options?.system ? [{ role: 'system', content: options.system }] : []),
        { role: 'user', content: prompt },
      ];
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          think: false,
          options: { temperature: 0.2, num_ctx: 8192 },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        throw new Error(
          `Ollama answered ${response.status}: ${(await response.text()).slice(0, 300)}`,
        );
      }
      const body = (await response.json()) as { message?: { content?: string } };
      return stripThinking(body.message?.content ?? '');
    },
  };
}
