import {
  ArrowRight,
  Check,
  FolderOpen,
  FolderTree,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { ArchivePlan, Library } from '../../shared/types';
import { api } from '../lib/api';
import { bytes } from '../lib/format';

interface Props {
  library: Library;
  busy: boolean;
  onClose: () => void;
  onPlan: (target: string, allowInferred: boolean) => Promise<ArchivePlan | undefined>;
  onExecute: (id: string) => void;
  onError: (message: string) => void;
}
export function OrganizeDialog({ library, busy, onClose, onPlan, onExecute, onError }: Props) {
  const [target, setTarget] = useState('');
  const [allowInferred, setAllowInferred] = useState(false);
  const [plan, setPlan] = useState<ArchivePlan>();
  async function selectTarget() {
    try {
      const selected = await api.pickDirectories(false);
      if (selected[0]) {
        setTarget(selected[0]);
        setPlan(undefined);
      }
    } catch (error) {
      onError((error as Error).message);
    }
  }
  return (
    <div className="modal-backdrop" onClick={() => !busy && onClose()}>
      <section
        className="organize-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="organize-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dialog-header">
          <span className="dialog-icon">
            <FolderTree size={23} />
          </span>
          <button
            className="icon-button"
            aria-label="关闭整理窗口"
            disabled={busy}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        <div className="dialog-heading">
          <span className="eyebrow">A PLACE FOR EVERY MEMORY</span>
          <h2 id="organize-title">给回忆，一个有序的家</h2>
          <p>按年月归档，跳过完全重复的副本。原始文件完整保留。</p>
        </div>
        <div className="dialog-body">
          <div className="source-summary">
            <FolderOpen size={18} />
            <div>
              <small>来源媒体库</small>
              <strong>{library.name}</strong>
            </div>
            <span>{library.files.length} 个文件</span>
          </div>
          <label className="field-label">
            归档到哪里？<small>请选择与来源相互独立的文件夹</small>
          </label>
          <button className="target-picker" onClick={selectTarget} disabled={busy}>
            <FolderOpen size={19} />
            <span title={target}>{target || '选择归档文件夹'}</span>
            <span>
              选择
              <ArrowRight size={14} />
            </span>
          </button>
          <div className="archive-rules">
            <div>
              <Check size={15} />
              <span>年 / 月两层目录</span>
              <code>2024 / 2024-06</code>
            </div>
            <div>
              <Check size={15} />
              <span>保留原名，同名冲突自动区分</span>
            </div>
            <div>
              <Check size={15} />
              <span>复制后校验，不删除来源</span>
            </div>
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={allowInferred}
              disabled={busy}
              onChange={(event) => {
                setAllowInferred(event.target.checked);
                setPlan(undefined);
              }}
            />
            <div>
              <strong>允许按推测日期归档</strong>
              <span>使用文件名或容器创建时间；关闭时放入“日期待确认”。</span>
            </div>
          </label>
          {plan && (
            <div className="plan-preview">
              <div className="plan-preview-title">
                <Sparkles size={16} />
                <strong>整理预览已准备好</strong>
                <span>{plan.items.length} 个输出文件</span>
              </div>
              <div className="plan-numbers">
                <div>
                  <strong>{bytes(plan.totalBytes)}</strong>
                  <span>输出文件总容量</span>
                </div>
                <div>
                  <strong>{plan.duplicateCount}</strong>
                  <span>跳过重复副本</span>
                </div>
                <div>
                  <strong>{plan.uncertainCount}</strong>
                  <span>日期待确认</span>
                </div>
              </div>
              <div className="plan-reuse">
                <span>
                  实际需复制 <strong>{bytes(plan.bytesToCopy ?? plan.totalBytes)}</strong>
                </span>
                <span>
                  复用目标已有 <strong>{plan.reuseCount ?? 0} 份</strong>
                </span>
              </div>
              <div className="plan-folders">
                {plan.folders.map((folder) => (
                  <div key={folder.path}>
                    <FolderOpen size={14} />
                    <span>{folder.path}</span>
                    <small>{folder.count} 个文件</small>
                  </div>
                ))}
              </div>
              <p>
                省略来源重复 {plan.duplicateCount} 份，减少写入{' '}
                {bytes(plan.savedBytes + (plan.reusedBytes ?? 0))}
                。仅复用同一归档月份内的精确副本；原目录保留。
              </p>
            </div>
          )}
        </div>
        <div className="dialog-footer">
          <span>
            <ShieldCheck size={15} />
            原件保护模式
          </span>
          {plan ? (
            <button className="button primary" disabled={busy} onClick={() => onExecute(plan.id)}>
              {busy ? <LoaderCircle className="spinning" size={16} /> : <FolderTree size={16} />}
              开始复制归档
            </button>
          ) : (
            <button
              className="button primary"
              disabled={!target || busy}
              onClick={async () => setPlan(await onPlan(target, allowInferred))}
            >
              {busy ? <LoaderCircle className="spinning" size={16} /> : <Sparkles size={16} />}
              预览整理结果
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
