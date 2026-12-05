import {
  ArrowDownToLine,
  CheckCheck,
  Download,
  FolderOpen,
  History,
  Play,
  ShieldCheck,
} from 'lucide-react';
import type { ArchivePlan } from '../../shared/types';
import { bytes } from '../lib/format';

const labels = {
  ready: '待执行',
  running: '上次中断 · 可继续',
  completed: '归档完成',
  partial: '部分完成',
  cancelled: '已暂停',
};
export function TasksView({
  tasks,
  busy,
  onExecute,
  onFolder,
  onExport,
}: {
  tasks: ArchivePlan[];
  busy: boolean;
  onExecute: (id: string) => void;
  onFolder: (folder: string) => void;
  onExport: (id: string) => void;
}) {
  if (!tasks.length)
    return (
      <div className="simple-empty">
        <History size={46} strokeWidth={1.2} />
        <h2>每一次整理，都有迹可循</h2>
        <p>开始归档后，可以在这里查看结果、继续任务和导出报告。</p>
      </div>
    );
  return (
    <div className="tasks-view">
      <div className="explanation">
        <ShieldCheck size={18} />
        <div>
          <strong>复制归档，原件保留</strong>
          <p>任务记录包含每份文件的来源、目标和校验结果。中断任务可继续，目标文件不会被覆盖。</p>
        </div>
      </div>
      {tasks.map((task) => (
        <section className="task-card" key={task.id}>
          <div className="task-heading">
            <span className={`task-symbol ${task.status === 'completed' ? 'done' : ''}`}>
              {task.status === 'completed' ? (
                <CheckCheck size={23} />
              ) : (
                <ArrowDownToLine size={23} />
              )}
            </span>
            <div>
              <h3>
                按年月整理
                <span className={`pill ${task.status === 'completed' ? 'green' : 'amber'}`}>
                  {task.validationError ? '需要重新预览' : labels[task.status]}
                </span>
              </h3>
              <p>{new Date(task.createdAt).toLocaleString('zh-CN')}</p>
            </div>
            <small>#{task.id.slice(0, 8)}</small>
          </div>
          <div className="task-destination">
            <FolderOpen size={16} />
            <span title={task.target}>{task.target}</span>
          </div>
          <div className="task-metrics">
            <div>
              <strong>
                {task.items.filter((item) => ['copied', 'reused'].includes(item.status)).length} /{' '}
                {task.items.length}
              </strong>
              <span>已校验文件</span>
            </div>
            <div>
              <strong>{bytes(task.totalBytes)}</strong>
              <span>输出总容量</span>
            </div>
            <div>
              <strong>{task.duplicateCount}</strong>
              <span>跳过重复副本</span>
            </div>
            <div>
              <strong>{task.items.filter((item) => item.status === 'failed').length}</strong>
              <span>失败项目</span>
            </div>
          </div>
          {task.validationError && (
            <p className="task-validation-error">
              {task.validationError}
              <br />
              请重新扫描来源并生成新预览，原件保持不变。
            </p>
          )}
          {Boolean(task.deduplicated?.length) && (
            <details className="task-deduplicated">
              <summary>查看重复副本去向 · {task.deduplicated!.length} 份</summary>
              {task.deduplicated!.map((item) => (
                <div key={item.fileId}>
                  <strong>{item.source}</strong>
                  <span>归档到 → {item.destination}</span>
                  <small>{item.reason}</small>
                </div>
              ))}
            </details>
          )}
          {task.items.some((item) => item.error) && (
            <details className="task-errors">
              <summary>查看未完成项目</summary>
              {task.items
                .filter((item) => item.error)
                .map((item) => (
                  <p key={item.fileId}>
                    <strong>{item.source}</strong>
                    <br />
                    {item.error}
                  </p>
                ))}
            </details>
          )}
          <div className="task-actions">
            <button className="button secondary" onClick={() => onExport(task.id)}>
              <Download size={14} />
              导出报告
            </button>
            <button className="button secondary" onClick={() => onFolder(task.target)}>
              <FolderOpen size={14} />
              打开归档目录
            </button>
            {task.status !== 'completed' && (
              <button
                className="button primary"
                disabled={busy || Boolean(task.validationError)}
                onClick={() => onExecute(task.id)}
              >
                <Play size={14} />
                {task.validationError
                  ? '请重新生成计划'
                  : task.status === 'ready'
                    ? '执行归档'
                    : '继续 / 重试'}
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
