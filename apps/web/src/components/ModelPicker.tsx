import type { ModelProvider, ModelSource } from '@gantrix/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from './Icon.tsx';

const OTHER = '__other__';

export interface ProviderBadgeMeta {
  short: string;
  label: string;
  locality: 'local' | 'cloud';
  tone: string;
}

export const PROVIDER_META: Record<ModelProvider, ProviderBadgeMeta> = {
  ollama: { short: 'Ollama', label: 'Local Ollama', locality: 'local', tone: 'provider-ollama' },
  gemini: { short: 'Gemini', label: 'Google Gemini', locality: 'cloud', tone: 'provider-gemini' },
  openai: {
    short: 'OpenAI',
    label: 'ChatGPT / OpenAI',
    locality: 'cloud',
    tone: 'provider-openai',
  },
  anthropic: {
    short: 'Claude',
    label: 'Anthropic Claude',
    locality: 'cloud',
    tone: 'provider-anthropic',
  },
  'claude-code': {
    short: 'Claude CLI',
    label: 'Claude Code CLI',
    locality: 'cloud',
    tone: 'provider-anthropic',
  },
  codex: {
    short: 'Codex CLI',
    label: 'ChatGPT Codex CLI',
    locality: 'cloud',
    tone: 'provider-openai',
  },
  http: { short: 'HTTP', label: 'Custom HTTP', locality: 'cloud', tone: 'provider-http' },
};

export function providerBadge(provider: ModelProvider): ProviderBadgeMeta {
  return PROVIDER_META[provider] ?? PROVIDER_META.http;
}

/**
 * A dropdown of models. A name that isn't in the list (a model not installed yet, or one saved
 * on an agent) stays selectable instead of turning the control into a text box; typing a name by
 * hand is something you choose with "Other…", and "Back to the list" undoes it. `typeOnly` is for
 * servers that have no list to offer, where a name has to be typed.
 */
export function ModelSelect({
  models,
  value,
  onChange,
  emptyLabel,
  placeholder = 'model name',
  label,
  typeOnly = false,
}: {
  models: readonly string[];
  value: string;
  onChange: (model: string) => void;
  /** The choice that means "no model chosen": the default, or a prompt to pick. */
  emptyLabel: string;
  placeholder?: string;
  /** For screen readers, when no visible label wraps it. */
  label?: string;
  typeOnly?: boolean;
}) {
  const [typing, setTyping] = useState(false);
  if (typing || typeOnly) {
    return (
      <span className="model-typed">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={label ?? 'Model name'}
        />
        {!typeOnly && (
          <button
            type="button"
            className="link small"
            onClick={() => {
              setTyping(false);
              if (value && !models.includes(value)) onChange('');
            }}
          >
            Back to the list
          </button>
        )}
      </span>
    );
  }
  return (
    <select
      value={value}
      aria-label={label}
      onChange={(e) => (e.target.value === OTHER ? setTyping(true) : onChange(e.target.value))}
    >
      <option value="">{emptyLabel}</option>
      {value && !models.includes(value) && (
        <option value={value}>{models.length ? `${value} (not in the list)` : value}</option>
      )}
      {models.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
      <option value={OTHER}>Other…</option>
    </select>
  );
}

/** The models each place offers, loaded once; `refresh` asks the servers again. */
export function useModelSources() {
  const [sources, setSources] = useState<ModelSource[] | null>(null);
  const load = (fresh = false) =>
    api
      .get<ModelSource[]>(`/api/models${fresh ? '?fresh=true' : ''}`)
      .then(setSources, () => setSources([]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on mount
  useEffect(() => void load(), []);
  return { sources, refresh: () => load(true) };
}

export interface ModelOptionItem {
  connectionId: string;
  connectionName: string;
  provider: ModelProvider;
  model: string;
  locality: 'local' | 'cloud';
}

export function filterModelOptions(
  sources: readonly ModelSource[],
  query: string,
  modelServersOnly = false,
): ModelOptionItem[] {
  const q = query.trim().toLowerCase();
  const items: ModelOptionItem[] = [];
  for (const s of sources) {
    if (modelServersOnly && !['ollama', 'openai', 'anthropic', 'gemini'].includes(s.provider)) {
      continue;
    }
    const meta = providerBadge(s.provider);
    const models = s.models.length ? s.models : s.provider === 'http' ? [] : ['default'];
    for (const model of models) {
      const hay = `${model} ${s.name} ${s.provider} ${meta.label} ${meta.locality}`.toLowerCase();
      if (!q || hay.includes(q)) {
        items.push({
          connectionId: s.connectionId ?? '',
          connectionName: s.name,
          provider: s.provider,
          model: model === 'default' ? '' : model,
          locality: meta.locality,
        });
      }
    }
  }
  return items;
}

/**
 * Searchable T3 Code–style model combobox with provider & local/cloud badges.
 * Lets the user pick both the connection and model in one fast interaction.
 */
export function ModelCombobox({
  connectionId,
  model,
  onChange,
  modelServersOnly = false,
  placeholder = 'Search local or cloud models…',
  compact = false,
  onClose,
}: {
  connectionId: string;
  model: string;
  onChange: (v: { connectionId: string; model: string }) => void;
  modelServersOnly?: boolean;
  placeholder?: string;
  compact?: boolean;
  onClose?: () => void;
}) {
  const { sources, refresh } = useModelSources();
  const [open, setOpen] = useState(compact);
  const [query, setQuery] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [customConn, setCustomConn] = useState(connectionId);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || compact) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, compact]);

  const filteredSources = useMemo(
    () =>
      (sources ?? []).filter(
        (s) =>
          !modelServersOnly || ['ollama', 'openai', 'anthropic', 'gemini'].includes(s.provider),
      ),
    [sources, modelServersOnly],
  );
  const options = useMemo(
    () => filterModelOptions(filteredSources, query, modelServersOnly),
    [filteredSources, query, modelServersOnly],
  );
  const activeSource = filteredSources.find((s) => (s.connectionId ?? '') === connectionId);
  const activeMeta = activeSource ? providerBadge(activeSource.provider) : PROVIDER_META.ollama;

  const pick = (next: { connectionId: string; model: string }) => {
    onChange(next);
    if (!compact) setOpen(false);
    onClose?.();
  };

  const panel = (
    <div className={`model-combo-panel${compact ? ' inline-panel' : ''}`}>
      <div className="model-combo-search">
        <Icon name="search" size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          aria-label="Filter models"
        />
        <button
          type="button"
          className="icon-btn"
          title="Refresh model catalog"
          aria-label="Refresh model catalog"
          onClick={() => void refresh()}
        >
          <Icon name="refresh" size={13} />
        </button>
      </div>
      <div className="model-combo-list" role="listbox" aria-label="Available models">
        {options.length === 0 ? (
          <p className="muted small model-combo-empty">
            No matching models found. Add a provider in <a href="#/connections">Models</a> or enter
            a custom model below.
          </p>
        ) : (
          options.slice(0, 60).map((opt) => {
            const meta = providerBadge(opt.provider);
            const selected = opt.connectionId === connectionId && opt.model === model;
            return (
              <button
                key={`${opt.connectionId}:${opt.model || 'default'}`}
                type="button"
                role="option"
                aria-selected={selected}
                className={`model-combo-item${selected ? ' active' : ''}`}
                onClick={() => pick({ connectionId: opt.connectionId, model: opt.model })}
              >
                <span className={`provider-dot ${meta.tone}`} aria-hidden="true" />
                <span className="model-combo-main">
                  <span className="mono">{opt.model || 'default model'}</span>
                  <span className="muted small">{opt.connectionName}</span>
                </span>
                <span className={`locality-pill ${opt.locality}`}>{meta.short}</span>
              </button>
            );
          })
        )}
      </div>
      <div className="model-combo-custom">
        <select
          value={customConn}
          onChange={(e) => setCustomConn(e.target.value)}
          aria-label="Custom model connection"
        >
          {(filteredSources.length
            ? filteredSources
            : [
                {
                  connectionId: null,
                  name: 'Ollama (default)',
                  provider: 'ollama' as const,
                  models: [],
                },
              ]
          ).map((s) => (
            <option key={s.connectionId ?? ''} value={s.connectionId ?? ''}>
              {s.name}
            </option>
          ))}
        </select>
        <input
          value={customModel}
          onChange={(e) => setCustomModel(e.target.value)}
          placeholder="Custom model ID…"
          aria-label="Custom model ID"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && customModel.trim()) {
              e.preventDefault();
              pick({ connectionId: customConn, model: customModel.trim() });
            }
          }}
        />
        <button
          type="button"
          className="ghost small"
          disabled={!customModel.trim()}
          onClick={() => pick({ connectionId: customConn, model: customModel.trim() })}
        >
          Use
        </button>
      </div>
    </div>
  );

  if (compact) return panel;

  return (
    <div className="model-combo" ref={boxRef}>
      <button
        type="button"
        className="model-combo-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`provider-dot ${activeMeta.tone}`} aria-hidden="true" />
        <span className="mono">{model || 'Default model'}</span>
        <span className={`locality-pill ${activeMeta.locality}`}>
          {activeSource?.name ?? activeMeta.short}
        </span>
        <Icon name="chevronDown" size={14} className="push" />
      </button>
      {open && panel}
    </div>
  );
}

/** Where the agent runs, then one of that place's models, chosen from a searchable picker. */
export function ModelPicker({
  connectionId,
  model,
  onChange,
  emptyLabel,
  modelServersOnly = false,
}: {
  connectionId: string;
  model: string;
  onChange: (v: { connectionId: string; model: string }) => void;
  /** What "no model chosen" means here. Default: "The default model". */
  emptyLabel?: string;
  /** Only places that can plan and judge (Ollama, OpenAI, Anthropic, Gemini), for choosing the default. */
  modelServersOnly?: boolean;
}) {
  const { sources: all, refresh } = useModelSources();
  const sources = all
    ? all.filter(
        (s) =>
          !modelServersOnly || ['ollama', 'openai', 'anthropic', 'gemini'].includes(s.provider),
      )
    : all;
  const source = sources?.find((s) => (s.connectionId ?? '') === connectionId);
  const models = source?.models ?? [];
  return (
    <div className="model-picker-modern">
      <ModelCombobox
        connectionId={connectionId}
        model={model}
        onChange={onChange}
        modelServersOnly={modelServersOnly}
      />
      <details className="model-picker-advanced">
        <summary className="muted small">Manual server & model selectors</summary>
        <label>
          Runs on
          <select
            value={connectionId}
            onChange={(e) => onChange({ connectionId: e.target.value, model: '' })}
          >
            {(
              sources ?? [
                { connectionId: null, name: 'Ollama (default)', provider: 'ollama', models: [] },
              ]
            ).map((s) => (
              <option key={s.connectionId ?? ''} value={s.connectionId ?? ''}>
                {s.name} · {s.provider}
              </option>
            ))}
          </select>
        </label>
        <label>
          Model{' '}
          <button type="button" className="link small" onClick={() => void refresh()}>
            refresh
          </button>
          <ModelSelect
            models={models}
            value={model}
            onChange={(m) => onChange({ connectionId, model: m })}
            emptyLabel={connectionId ? 'Choose a model' : (emptyLabel ?? 'The default model')}
            placeholder={
              source?.provider === 'claude-code'
                ? 'sonnet'
                : source?.provider === 'codex'
                  ? 'gpt-5.4'
                  : source?.provider === 'gemini'
                    ? 'gemini-2.5-pro'
                    : 'model name'
            }
            typeOnly={source?.provider === 'http'}
          />
          {source?.error && (
            <span className="muted small">
              Couldn't list models: {source.error}. Start it and press refresh, or choose Other… to
              type a name.
            </span>
          )}
          {source && !source.error && !models.length && source.provider !== 'http' && (
            <span className="muted small">
              No models found here yet. Press refresh, or choose Other… to type a name.
            </span>
          )}
        </label>
      </details>
    </div>
  );
}
