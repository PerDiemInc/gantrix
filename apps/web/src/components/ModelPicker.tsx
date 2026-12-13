import type { ModelProvider, ModelSource } from '@gantrix/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from './Icon.tsx';

const OTHER = '__other__';
const FAVORITES_KEY = 'gantrix.favoriteModels.v1';
const THINKING_KEY = 'gantrix.thinkingLevels.v1';

export type ThinkingLevel = 'low' | 'medium' | 'high' | 'extra';

export const THINKING_LEVELS: { id: ThinkingLevel; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'extra', label: 'Extra' },
];

export type ProviderRailTab = 'favorites' | 'local' | 'openai' | 'anthropic' | 'gemini' | 'http';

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

/** Crisp brand glyphs matching T3Code's provider rail (Star, Local OSS, OpenAI, Claude, Gemini). */
export function ProviderGlyph({
  kind,
  size = 16,
}: {
  kind: ProviderRailTab | ModelProvider | string;
  size?: number;
}) {
  if (kind === 'favorites') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
        <path d="M12 2.8l2.8 5.7 6.3.9-4.5 4.4 1.1 6.3L12 17.1l-5.7 3 1.1-6.3-4.5-4.4 6.3-.9z" />
      </svg>
    );
  }
  if (kind === 'local' || kind === 'ollama') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="glyph-local"
        aria-hidden="true"
      >
        <rect x="4" y="4" width="16" height="16" rx="3.5" />
        <path d="M9 9.5l2.5 2.5L9 14.5M13.5 14.5H16" />
      </svg>
    );
  }
  if (kind === 'openai' || kind === 'codex') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="glyph-openai"
        aria-hidden="true"
      >
        <path d="M12 3.5a4.5 4.5 0 0 1 4.1 2.6 4.5 4.5 0 0 1 3.7 6.6 4.5 4.5 0 0 1-1.9 6 4.5 4.5 0 0 1-5.9 1.8 4.5 4.5 0 0 1-6.2-1.8 4.5 4.5 0 0 1-1.6-6.2 4.5 4.5 0 0 1 3.7-6.4A4.5 4.5 0 0 1 12 3.5z" />
        <polygon points="12,8.2 15.3,10.1 15.3,13.9 12,15.8 8.7,13.9 8.7,10.1" />
      </svg>
    );
  }
  if (kind === 'anthropic' || kind === 'claude-code') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="#e07b53"
        strokeWidth="2"
        strokeLinecap="round"
        className="glyph-anthropic"
        aria-hidden="true"
      >
        <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4M8.5 3.6l7 16.8M15.5 3.6l-7 16.8" />
      </svg>
    );
  }
  if (kind === 'gemini') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true">
        <defs>
          <linearGradient
            id="gantrix-gem-grad"
            x1="4"
            y1="20"
            x2="20"
            y2="4"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="52%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#f97316" />
          </linearGradient>
        </defs>
        <path
          d="M5 19.5C7.6 14 9.7 5 12 5s4.4 9 7 14.5"
          stroke="url(#gantrix-gem-grad)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M8.5 15.5c1.6-1.3 5.4-1.3 7 0"
          stroke="url(#gantrix-gem-grad)"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return <Icon name="globe" size={size} />;
}

function railGroupFor(opt: {
  provider: ModelProvider;
  locality: 'local' | 'cloud';
}): ProviderRailTab {
  if (opt.provider === 'ollama' || opt.locality === 'local') return 'local';
  if (opt.provider === 'openai' || opt.provider === 'codex') return 'openai';
  if (opt.provider === 'anthropic' || opt.provider === 'claude-code') return 'anthropic';
  if (opt.provider === 'gemini') return 'gemini';
  return 'http';
}

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveFavorites(ids: string[]) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids.slice(0, 12)));
  } catch {
    // ignore storage failures
  }
}

export function readThinkingLevel(key: string): ThinkingLevel {
  try {
    const raw = localStorage.getItem(THINKING_KEY);
    if (!raw) return 'high';
    const map = JSON.parse(raw) as Record<string, string>;
    const v = map[key];
    if (v === 'low' || v === 'medium' || v === 'high' || v === 'extra') return v;
  } catch {
    // ignore
  }
  return 'high';
}

export function saveThinkingLevel(key: string, level: ThinkingLevel) {
  try {
    const raw = localStorage.getItem(THINKING_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[key] = level;
    localStorage.setItem(THINKING_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function shortModelName(model: string): string {
  if (!model) return 'Default';
  const base = model.includes('/') ? (model.split('/').pop() ?? model) : model;
  return base.length > 18 ? `${base.slice(0, 17)}…` : base;
}

function isOpenSourceModel(opt: ModelOptionItem): boolean {
  if (opt.provider === 'ollama' || opt.locality === 'local') return true;
  return /(qwen|llama|deepseek|mistral|gemma|phi|mixtral|codellama|oss)/i.test(opt.model);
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

export const optionKey = (opt: Pick<ModelOptionItem, 'connectionId' | 'model'>) =>
  `${opt.connectionId}:${opt.model || 'default'}`;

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
    const isLocal = s.provider === 'ollama' || /127\.0\.0\.1|localhost|local/i.test(s.name);
    const locality: 'local' | 'cloud' = isLocal ? 'local' : meta.locality;
    const models = s.models.length ? s.models : s.provider === 'http' ? [] : ['default'];
    for (const model of models) {
      const hay =
        `${model} ${s.name} ${s.provider} ${meta.label} ${locality} ${locality === 'local' ? 'open source oss' : ''}`.toLowerCase();
      if (!q || hay.includes(q)) {
        items.push({
          connectionId: s.connectionId ?? '',
          connectionName: s.name,
          provider: s.provider,
          model: model === 'default' ? '' : model,
          locality,
        });
      }
    }
  }
  return items;
}

const RAIL_TABS: { id: ProviderRailTab; label: string }[] = [
  { id: 'favorites', label: 'Favorites' },
  { id: 'local', label: 'Local & Open Source' },
  { id: 'openai', label: 'OpenAI / ChatGPT' },
  { id: 'anthropic', label: 'Anthropic / Claude' },
  { id: 'gemini', label: 'Google Gemini' },
];

/**
 * T3Code-style 3-column model picker:
 * - Left vertical provider icon rail (Favorites, Local/OSS, OpenAI, Claude, Gemini)
 * - Center searchable model list with ⌘1-⌘9 favorite shortcuts & star pinning
 * - Right Thinking Level panel (Low / Medium / High / Extra)
 */
export function ModelCombobox({
  connectionId,
  model,
  onChange,
  modelServersOnly = false,
  placeholder = 'Search models...',
  compact = false,
  onClose,
  thinkingLevel: controlledThinking,
  onThinkingChange,
  accessLabel,
  onReset,
}: {
  connectionId: string;
  model: string;
  onChange: (v: { connectionId: string; model: string }) => void;
  modelServersOnly?: boolean;
  placeholder?: string;
  compact?: boolean;
  onClose?: () => void;
  thinkingLevel?: ThinkingLevel;
  onThinkingChange?: (level: ThinkingLevel) => void;
  accessLabel?: string;
  onReset?: () => void;
}) {
  const { sources, refresh } = useModelSources();
  const [open, setOpen] = useState(compact);
  const [rail, setRail] = useState<ProviderRailTab>('favorites');
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites());
  const [customModel, setCustomModel] = useState('');
  const [customConn, setCustomConn] = useState(connectionId);
  const [showCustom, setShowCustom] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const activeKey = `${connectionId}:${model || 'default'}`;
  const [localThinking, setLocalThinking] = useState<ThinkingLevel>(() =>
    readThinkingLevel(activeKey),
  );
  const thinking = controlledThinking ?? localThinking;

  useEffect(() => {
    setLocalThinking(readThinkingLevel(activeKey));
  }, [activeKey]);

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

  const allOptions = useMemo(
    () => filterModelOptions(filteredSources, query, modelServersOnly),
    [filteredSources, query, modelServersOnly],
  );

  const hasHttp = useMemo(
    () => filteredSources.some((s) => s.provider === 'http'),
    [filteredSources],
  );
  const railTabs = useMemo(
    () => (hasHttp ? [...RAIL_TABS, { id: 'http' as const, label: 'Custom HTTP' }] : RAIL_TABS),
    [hasHttp],
  );

  // Build visible list based on search or active provider rail tab.
  const visibleOptions = useMemo(() => {
    if (query.trim()) return allOptions;
    if (rail === 'favorites') {
      if (favorites.length > 0) {
        const pinned = favorites
          .map((k) => allOptions.find((o) => optionKey(o) === k))
          .filter((o): o is ModelOptionItem => Boolean(o));
        if (pinned.length > 0) return pinned;
      }
      // Smart default favorites: mix top local open-source model + one from each connected cloud provider.
      const picked: ModelOptionItem[] = [];
      const seenGroups = new Set<string>();
      for (const o of allOptions) {
        const g = railGroupFor(o);
        if (!seenGroups.has(g)) {
          seenGroups.add(g);
          picked.push(o);
        }
        if (picked.length >= 5) break;
      }
      // Fill up to 4 with extra local models if only Ollama is connected.
      if (picked.length < 4) {
        for (const o of allOptions) {
          if (!picked.some((p) => optionKey(p) === optionKey(o))) {
            picked.push(o);
            if (picked.length >= 4) break;
          }
        }
      }
      return picked;
    }
    return allOptions.filter((o) => railGroupFor(o) === rail);
  }, [allOptions, favorites, query, rail]);

  const activeSource = filteredSources.find((s) => (s.connectionId ?? '') === connectionId);
  const activeMeta = activeSource ? providerBadge(activeSource.provider) : PROVIDER_META.ollama;
  const activeIsLocal =
    !activeSource ||
    activeSource.provider === 'ollama' ||
    /127\.0\.0\.1|localhost|local/i.test(activeSource.name);

  const pick = (next: { connectionId: string; model: string }) => {
    onChange(next);
    if (!compact) setOpen(false);
    onClose?.();
  };

  const toggleFavorite = (opt: ModelOptionItem) => {
    const k = optionKey(opt);
    setFavorites((prev) => {
      const next = prev.includes(k) ? prev.filter((x) => x !== k) : [k, ...prev];
      saveFavorites(next);
      return next;
    });
  };

  const chooseThinking = (level: ThinkingLevel) => {
    setLocalThinking(level);
    saveThinkingLevel(activeKey, level);
    onThinkingChange?.(level);
  };

  // Support ⌘1–⌘9 quick model selection while the panel is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!compact) setOpen(false);
        onClose?.();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const targetOpt = visibleOptions[idx];
        if (targetOpt) {
          e.preventDefault();
          pick({ connectionId: targetOpt.connectionId, model: targetOpt.model });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const panel = (
    <div className={`t3-mp-shell${compact ? ' inline-panel' : ''}`}>
      <div className="t3-mp-grid">
        {/* Left Vertical Provider Rail */}
        <div className="t3-mp-rail" role="tablist" aria-label="Model providers">
          {railTabs.map((t) => {
            const active = rail === t.id && !query.trim();
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`t3-mp-rail-btn${active ? ' active' : ''}`}
                title={t.label}
                aria-label={t.label}
                onClick={() => {
                  setQuery('');
                  setRail(t.id);
                }}
              >
                <ProviderGlyph kind={t.id} size={17} />
              </button>
            );
          })}
        </div>

        {/* Center Search + Model List */}
        <div className="t3-mp-center">
          <div className="t3-mp-search">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              aria-label="Search models"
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

          <div className="t3-mp-list" role="listbox" aria-label="Available models">
            {visibleOptions.length === 0 ? (
              <div className="t3-mp-empty">
                <p className="muted small">
                  {rail === 'local'
                    ? 'No local Ollama models detected yet. Pull an open-source model like qwen3:8b or llama3.1:8b.'
                    : rail === 'openai' || rail === 'anthropic' || rail === 'gemini'
                      ? `No ${RAIL_TABS.find((r) => r.id === rail)?.label} connection configured yet.`
                      : 'No matching models found.'}
                </p>
                <a href="#/connections" className="button ghost small">
                  <Icon name="plus" size={12} /> Connect provider
                </a>
              </div>
            ) : (
              visibleOptions.slice(0, 50).map((opt, idx) => {
                const k = optionKey(opt);
                const selected = opt.connectionId === connectionId && opt.model === model;
                const starred = favorites.includes(k);
                const oss = isOpenSourceModel(opt);
                const showShortcut = rail === 'favorites' && !query.trim() && idx < 9;
                return (
                  <div key={k} className={`t3-mp-row${selected ? ' active' : ''}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className="t3-mp-row-btn"
                      onClick={() => pick({ connectionId: opt.connectionId, model: opt.model })}
                    >
                      <span className="t3-mp-row-icon">
                        <ProviderGlyph kind={opt.provider} size={15} />
                      </span>
                      <span className="t3-mp-row-name">
                        {opt.model || `${opt.connectionName} (default)`}
                      </span>
                      {selected && (
                        <span className="t3-mp-check" aria-hidden="true">
                          <Icon name="check" size={13} />
                        </span>
                      )}
                      {opt.locality === 'local' ? (
                        <span className="t3-mp-tag local">Local{oss ? ' · OSS' : ''}</span>
                      ) : oss ? (
                        <span className="t3-mp-tag oss">OSS</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={`t3-mp-star${starred ? ' starred' : ''}`}
                      title={starred ? 'Remove from favorites' : 'Pin to favorites'}
                      aria-label={starred ? 'Remove from favorites' : 'Pin to favorites'}
                      onClick={() => toggleFavorite(opt)}
                    >
                      {starred ? '★' : '☆'}
                    </button>
                    {showShortcut && <kbd className="t3-mp-kbd">⌘{idx + 1}</kbd>}
                  </div>
                );
              })
            )}
          </div>

          {showCustom && (
            <div className="t3-mp-custom">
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
                        name: 'Ollama (local)',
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
                placeholder="Model ID (e.g. qwen3:8b, gemini-2.5-pro)"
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
          )}
        </div>

        {/* Right Column: Thinking Level */}
        <fieldset className="t3-mp-thinking" aria-label="Thinking Level">
          <div className="t3-mp-thinking-head">
            <span>Thinking Level</span>
            <span className="muted mono">{shortModelName(model)}</span>
          </div>
          <div className="t3-mp-thinking-list">
            {THINKING_LEVELS.map((lvl) => {
              const active = thinking === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  aria-pressed={active}
                  className={`t3-mp-thinking-opt${active ? ' active' : ''}`}
                  onClick={() => chooseThinking(lvl.id)}
                >
                  <span>{lvl.label}</span>
                  {active && <Icon name="check" size={13} />}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      {/* Sleek Bottom Footer */}
      <div className="t3-mp-footer">
        <div className="t3-mp-footer-left">
          <span
            className={`locality-dot ${activeIsLocal ? 'local' : 'cloud'}`}
            aria-hidden="true"
          />
          <span className="muted small">
            {activeIsLocal ? 'Local' : 'Cloud'} · {activeSource?.name ?? activeMeta.label}
          </span>
          <button type="button" className="link small" onClick={() => setShowCustom((v) => !v)}>
            {showCustom ? 'Hide custom' : 'Custom ID'}
          </button>
          <a href="#/connections" className="link small">
            Providers
          </a>
        </div>
        <div className="t3-mp-footer-right">
          {onReset && (
            <button type="button" className="link small" onClick={onReset}>
              Reset default
            </button>
          )}
          <span className="muted small t3-mp-access">{accessLabel ?? 'Full access'}</span>
        </div>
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
        <ProviderGlyph kind={activeSource?.provider ?? 'ollama'} size={15} />
        <span className="mono">{model || 'Default model'}</span>
        <span className={`locality-pill ${activeIsLocal ? 'local' : 'cloud'}`}>
          {activeIsLocal ? 'Local' : 'Cloud'} · {activeMeta.short}
        </span>
        <Icon name="chevronDown" size={14} className="push" />
      </button>
      {open && panel}
    </div>
  );
}

/** Where the agent runs, then one of that place's models, chosen from the T3Code 3-column picker. */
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
