import { type AgentDto, isTerminal, type StreamEvent, type TaskDetailDto } from '@gantrix/shared';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.ts';
import { buildFileTree, type FileTreeNode } from '../utils/file-tree.ts';
import { FilePreview, previewKind } from './FilePreview.tsx';
import { Gallery } from './Gallery.tsx';
import { Gantt } from './Gantt.tsx';
import { Icon } from './Icon.tsx';
import { TaskBoard, TeamPanel } from './ProjectTeam.tsx';
import { PrScanSettings } from './PrScanSettings.tsx';

export type InspectorTab = 'board' | 'files' | 'preview' | 'team';

function FileTreeBranch({
  nodes,
  depth,
  selectedFile,
  onSelect,
}: {
  nodes: readonly FileTreeNode[];
  depth: number;
  selectedFile: string | null;
  onSelect: (path: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  return (
    <ul className="file-tree-list">
      {nodes.map((node) => {
        const isClosed = Boolean(collapsed[node.path]);
        if (node.kind === 'dir') {
          return (
            <li key={node.path}>
              <button
                type="button"
                className="file-tree-row is-dir"
                style={{ paddingLeft: `${8 + depth * 14}px` }}
                onClick={() => setCollapsed((c) => ({ ...c, [node.path]: !c[node.path] }))}
              >
                <Icon name="chevronDown" size={12} className={isClosed ? 'rot-neg90' : ''} />
                <Icon name="folder" size={13} />
                <span className="mono">{node.name}</span>
              </button>
              {!isClosed && (
                <FileTreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  selectedFile={selectedFile}
                  onSelect={onSelect}
                />
              )}
            </li>
          );
        }
        const active = selectedFile === node.path;
        return (
          <li key={node.path}>
            <button
              type="button"
              className={`file-tree-row is-file${active ? ' active' : ''}`}
              style={{ paddingLeft: `${22 + depth * 14}px` }}
              onClick={() => onSelect(node.path)}
            >
              <Icon name={previewKind(node.path) === 'text' ? 'code' : 'eye'} size={12} />
              <span className="mono">{node.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function WorkspaceInspector({
  task,
  events,
  agents,
  now,
  tab,
  onTab,
  selectedFile,
  onSelectFile,
  selectedStep,
  onSelectStep,
  onMessage,
  onExtend,
  onClose,
}: {
  task: TaskDetailDto;
  events: StreamEvent[];
  agents: Map<string, AgentDto>;
  now: number;
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  selectedFile: string | null;
  onSelectFile: (path: string | null) => void;
  selectedStep: string | null;
  onSelectStep: (stepId: string | null) => void;
  onMessage: (stepId: string) => void;
  onExtend: (add: { minutes?: number; tokens?: number; replans?: number }) => void;
  onClose: () => void;
}) {
  const [boardView, setBoardView] = useState<'board' | 'timeline'>('board');
  const [showOld, setShowOld] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const currentSteps = task.steps.filter((s) => s.status !== 'superseded');
  const allSteps = showOld ? task.steps : currentSteps;
  const fileVersion = useMemo(() => {
    let v = task.steps.filter((s) => s.status === 'succeeded').length;
    for (const e of events) {
      if (
        e.type === 'step.tool_call' &&
        (e.tool === 'write_file' || e.tool === 'deploy_site' || e.tool.includes('media'))
      ) {
        v++;
      }
    }
    return v;
  }, [task.steps, events]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh workspace files when file writes or steps succeed
  useEffect(() => {
    api
      .get<{ files: string[] }>(`/api/tasks/${task.id}/files`)
      .then((r) => setFiles(r.files))
      .catch(() => setFiles([]));
  }, [task.id, fileVersion]);

  const tree = useMemo(() => buildFileTree(files), [files]);
  const deployed = events.some((e) => e.type === 'step.tool_call' && e.tool === 'deploy_site');
  const previewUrl = `${location.protocol}//${location.hostname}:4702/`;

  const tabs: {
    id: InspectorTab;
    label: string;
    icon: Parameters<typeof Icon>[0]['name'];
    count?: number;
  }[] = [
    { id: 'board', label: 'Board', icon: 'layers', count: currentSteps.length },
    {
      id: 'files',
      label: 'Files',
      icon: 'code',
      count: files.filter((f) => !f.endsWith('/')).length,
    },
    { id: 'preview', label: 'Preview', icon: 'eye' },
    { id: 'team', label: 'Team', icon: 'users' },
  ];

  return (
    <aside className="ws-inspector" aria-label="Workspace inspector">
      <div className="ws-inspector-head">
        <div className="ws-inspector-tabs" role="tablist" aria-label="Inspector sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`ws-insp-tab${tab === t.id ? ' active' : ''}`}
              onClick={() => onTab(t.id)}
            >
              <Icon name={t.icon} size={13} />
              <span>{t.label}</span>
              {t.count !== undefined && t.count > 0 && (
                <span className="insp-count">{t.count}</span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn"
          title="Hide inspector (⌘J)"
          aria-label="Hide inspector"
          onClick={onClose}
        >
          <Icon name="x" size={14} />
        </button>
      </div>

      <div className="ws-inspector-body">
        {tab === 'board' && (
          <div className="stack">
            <div className="card-head">
              <div className="segmented tiny-seg" role="tablist" aria-label="Task view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={boardView === 'board'}
                  className={boardView === 'board' ? 'active' : ''}
                  onClick={() => setBoardView('board')}
                >
                  Kanban Board
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={boardView === 'timeline'}
                  className={boardView === 'timeline' ? 'active' : ''}
                  onClick={() => setBoardView('timeline')}
                >
                  Gantt Timeline
                </button>
              </div>
              <a className="button ghost small" href={`#/projects/${task.id}/logs`}>
                <Icon name="list" size={12} /> Full Logs
              </a>
            </div>
            {!allSteps.length ? (
              <p className="muted small">
                {isTerminal(task.status)
                  ? 'Stopped before the planner split the goal into tasks.'
                  : 'Planner is decomposing the goal into parallel tasks…'}
              </p>
            ) : boardView === 'board' ? (
              <TaskBoard steps={currentSteps} agents={agents} onOpen={onSelectStep} />
            ) : (
              <>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={showOld}
                    onChange={(e) => setShowOld(e.target.checked)}
                  />{' '}
                  Show replaced tasks
                </label>
                <Gantt
                  steps={allSteps}
                  agents={agents}
                  finishedAt={task.finishedAt}
                  selected={selectedStep}
                  onSelect={onSelectStep}
                />
              </>
            )}
          </div>
        )}

        {tab === 'files' && (
          <div className="inspector-files-pane">
            <div className="inspector-files-meta">
              <span className="mono small muted" title={task.workspacePath}>
                {task.workspacePath}
              </span>
            </div>
            {files.length === 0 ? (
              <p className="muted small">No files in workspace yet.</p>
            ) : (
              <div className="inspector-file-split">
                <div className="file-tree-box">
                  <FileTreeBranch
                    nodes={tree}
                    depth={0}
                    selectedFile={selectedFile}
                    onSelect={(p) => onSelectFile(p)}
                  />
                </div>
                {selectedFile ? (
                  <FilePreview taskId={task.id} path={selectedFile} />
                ) : (
                  <p className="muted small file-pick-hint">
                    Pick a file from the tree to inspect syntax-highlighted code, live diffs, or
                    HTML/Markdown previews.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'preview' && (
          <div className="stack">
            {deployed && (
              <section className="card live-preview-card">
                <div className="card-head">
                  <h3>Live Deployed Site</h3>
                  <div className="row-actions" style={{ marginTop: 0 }}>
                    <div className="segmented tiny-seg" role="tablist" aria-label="Viewport size">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewport === 'desktop'}
                        className={viewport === 'desktop' ? 'active' : ''}
                        onClick={() => setViewport('desktop')}
                      >
                        Desktop
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewport === 'mobile'}
                        className={viewport === 'mobile' ? 'active' : ''}
                        onClick={() => setViewport('mobile')}
                      >
                        Mobile
                      </button>
                    </div>
                    <a
                      className="button ghost small"
                      href={previewUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open ↗
                    </a>
                  </div>
                </div>
                <div className={`live-viewport vp-${viewport}`}>
                  <iframe
                    src={previewUrl}
                    title="Deployed site live preview"
                    className="live-preview-iframe"
                  />
                </div>
              </section>
            )}
            <Gallery taskId={task.id} version={fileVersion} />
            {!deployed && (
              <p className="muted small">
                When an agent calls <code>deploy_site</code> or creates HTML mockups/images under{' '}
                <code>design/</code> or <code>site/</code>, they render live here.
              </p>
            )}
          </div>
        )}

        {tab === 'team' && (
          <div className="stack">
            <TeamPanel
              task={task}
              agents={agents}
              now={now}
              onMessage={onMessage}
              onOpenTask={onSelectStep}
            />
            {(!isTerminal(task.status) || task.status === 'needs_attention') &&
              !task.budget.keepGoing && (
                <section className="card">
                  <h3>Extend Budget</h3>
                  <div className="row-actions">
                    {[15, 30, 60].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="ghost small"
                        onClick={() => onExtend({ minutes: m })}
                      >
                        +{m < 60 ? `${m} min` : '1 h'}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="ghost small"
                      onClick={() => onExtend({ tokens: 100_000 })}
                    >
                      +100k tokens
                    </button>
                  </div>
                </section>
              )}
            <PrScanSettings key={task.id} taskId={task.id} />
          </div>
        )}
      </div>
    </aside>
  );
}
