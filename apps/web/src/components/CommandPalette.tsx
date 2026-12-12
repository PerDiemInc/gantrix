import { useEffect, useMemo, useRef, useState } from 'react';
import { filterCommands, type PaletteCommand } from '../utils/commands.ts';
import { Icon } from './Icon.tsx';

export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: readonly PaletteCommand[];
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelected(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset selection when query changes
  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!open) return null;

  const runSelected = (cmd?: PaletteCommand) => {
    const target = cmd ?? filtered[selected];
    if (!target) return;
    onClose();
    target.run();
  };

  return (
    <div
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmdk-dialog">
        <div className="cmdk-input-row">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a thread, agent, model, or action…"
            aria-label="Command search"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelected((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelected((i) =>
                  filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runSelected();
              }
            }}
          />
          <kbd className="kbd">ESC</kbd>
        </div>

        <div className="cmdk-list" role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <p className="muted small cmdk-empty">No matching commands for “{query}”.</p>
          ) : (
            filtered.slice(0, 30).map((cmd, index) => {
              const prev = filtered[index - 1];
              const showGroup = !prev || prev.group !== cmd.group;
              return (
                <div key={cmd.id}>
                  {showGroup && <div className="cmdk-group">{cmd.group}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === selected}
                    className={`cmdk-item${index === selected ? ' active' : ''}`}
                    onMouseEnter={() => setSelected(index)}
                    onClick={() => runSelected(cmd)}
                  >
                    <Icon name={cmd.icon} size={15} />
                    <span className="cmdk-item-text">
                      <span className="cmdk-item-title">{cmd.title}</span>
                      {cmd.subtitle && (
                        <span className="cmdk-item-sub muted small">{cmd.subtitle}</span>
                      )}
                    </span>
                    {cmd.shortcut && <kbd className="kbd">{cmd.shortcut}</kbd>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <footer className="cmdk-footer muted small">
          <span>
            <kbd className="kbd">↑↓</kbd> navigate
          </span>
          <span>
            <kbd className="kbd">↵</kbd> select
          </span>
          <span>
            <kbd className="kbd">⌘K</kbd> toggle
          </span>
        </footer>
      </div>
    </div>
  );
}
