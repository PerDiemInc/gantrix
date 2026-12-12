import { MODEL_PROVIDERS } from '@gantrix/shared';
import { ChatOllama } from '@langchain/ollama';
import { ChatOpenAI } from '@langchain/openai';
import { describe, expect, it } from 'vitest';
import { effectiveUrl, needsModel } from '../../src/models/connections.ts';
import { createChatModel, DEFAULT_URLS, MAX_OUTPUT_TOKENS } from '../../src/models/provider.ts';

const defaults = { defaultModel: 'qwen3:8b', ollamaBaseUrl: 'http://127.0.0.1:11434' };

describe('createChatModel', () => {
  it('caps output per role so a looping model frees its slot', () => {
    const judge = createChatModel({ model: null, baseUrl: null }, 'judge', defaults);
    expect(judge).toBeInstanceOf(ChatOllama);
    expect((judge as ChatOllama).numPredict).toBe(MAX_OUTPUT_TOKENS.judge);
    const worker = createChatModel(
      { model: 'openai/llama', baseUrl: 'http://127.0.0.1:8000/v1' },
      'worker',
      defaults,
    );
    expect(worker).toBeInstanceOf(ChatOpenAI);
    expect((worker as ChatOpenAI).maxTokens).toBe(MAX_OUTPUT_TOKENS.worker);
  });

  it('supports Google Gemini as a first-class remote model provider', () => {
    expect(MODEL_PROVIDERS).toContain('gemini');
    expect(needsModel('gemini')).toBe(true);
    expect(effectiveUrl({ provider: 'gemini', baseUrl: null }, defaults.ollamaBaseUrl)).toBe(
      DEFAULT_URLS.gemini,
    );
    const gemini = createChatModel(
      {
        provider: 'gemini',
        model: 'gemini-2.5-pro',
        baseUrl: null,
        headers: { Authorization: 'Bearer test-key' },
      },
      'worker',
      defaults,
    );
    expect(gemini).toBeInstanceOf(ChatOpenAI);
    expect((gemini as ChatOpenAI).maxTokens).toBe(MAX_OUTPUT_TOKENS.worker);
  });
});
