import { Check, Copy, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { DuplicateGroup, Library, MediaFile } from '../../shared/types';
import { bytes, dateLabel } from '../lib/format';
import { MediaThumbnail } from './Gallery';

interface Props {
  library?: Library;
  busy: boolean;
  onKeeper: (group: string, file: string) => void;
  onOpen: (file: MediaFile) => void;
}
export function DuplicateView({ library, busy, onKeeper, onOpen }: Props) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(30);
  const files = useMemo(
    () => new Map(library?.files.map((file) => [file.id, file]) ?? []),
    [library],
  );
  useEffect(() => setLimit(30), [filter, search, library?.id]);
  const protectedCount = library?.duplicates.filter((group) => group.protected).length ?? 0;
  const mergeableCount = (library?.duplicates.length ?? 0) - protectedCount;
  const groups = useMemo(
    () =>
      library?.duplicates.filter(
        (group) =>
          (filter === 'all' || (filter === 'protected' ? group.protected : !group.protected)) &&
          (!search ||
            group.fileIds.some((id) =>
              files.get(id)?.path.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
            )),
      ) ?? [],
    [library, filter, search, files],
  );

  if (!library || !library.duplicates.length)
    return (
      <div className="simple-empty">
        <ShieldCheck size={46} strokeWidth={1.2} />
        <h2>{!library ? '先打开一个媒体文件夹' : '未发现可确认的完全重复素材'}</h2>
        <p>
          {!library
            ? '扫描完成后，在这里检查重复与关联素材。'
            : library.issues.length
              ? '有文件未能完成扫描，请先在媒体库概览中查看扫描问题。'
              : '只有完整内容一致的文件才会合并；相似画面和不同元数据版本会保留。'}
        </p>
      </div>
    );
  return (
    <div className="duplicates-view">
      <div className="explanation">
        <ShieldCheck size={18} />
        <div>
          <strong>完全相同的内容，归档时保留一份</strong>
          <p>
            优先已确认或可信日期，选择最早可比较时间。原目录不会被删除，有关联组件的分组全部保留。
          </p>
        </div>
      </div>
      <div className="duplicate-summary">
        <span className="pill green">字节完全一致</span>
        <span>完整指纹 + 逐字节复核</span>
        <span>压缩、裁剪、改元数据的图片保留为独立文件</span>
        <span>结果基于最近扫描，归档前再次核验</span>
      </div>
      <div className="duplicate-toolbar">
        <div role="group" aria-label="重复分组筛选">
          {[
            ['all', '全部', library.duplicates.length],
            ['mergeable', '可合并', mergeableCount],
            ['protected', '关联保护', protectedCount],
          ].map(([value, label, count]) => (
            <button
              key={value}
              className={filter === value ? 'active' : ''}
              aria-pressed={filter === value}
              onClick={() => setFilter(String(value))}
            >
              {label}
              <span>{count}</span>
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={14} />
          <input
            aria-label="搜索重复素材"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索名称或路径…"
          />
        </label>
      </div>
      {!groups.length && (
        <p className="duplicate-no-results">当前条件下没有重复分组，试试其他筛选。</p>
      )}
      {groups.slice(0, limit).map((group, index) => (
        <DuplicateCard
          key={group.id}
          group={group}
          index={index}
          files={files}
          busy={busy}
          onKeeper={onKeeper}
          onOpen={onOpen}
        />
      ))}
      {groups.length > limit && (
        <button className="button load-more" onClick={() => setLimit(limit + 30)}>
          继续加载重复组 · 剩余 {groups.length - limit} 组
        </button>
      )}
    </div>
  );
}

function DuplicateCard({
  group,
  index,
  files,
  busy,
  onKeeper,
  onOpen,
}: Omit<Props, 'library'> & {
  group: DuplicateGroup;
  index: number;
  files: Map<string, MediaFile>;
}) {
  const [limit, setLimit] = useState(8);
  return (
    <section className="duplicate-group">
      <div className="duplicate-heading">
        <span className="duplicate-icon">
          <Copy size={18} />
        </span>
        <div>
          <h3>
            重复组 {String(index + 1).padStart(2, '0')}
            <span>{group.fileIds.length} 份文件</span>
          </h3>
          <p>{group.reason}</p>
        </div>
        <span className={`pill ${group.protected ? 'amber' : 'green'}`}>
          {group.protected ? '关联保护 · 全部保留' : `减少写入 ${bytes(group.reclaimableBytes)}`}
        </span>
      </div>
      <div className="duplicate-files">
        {group.fileIds.slice(0, limit).map((id) => {
          const file = files.get(id);
          if (!file)
            return (
              <p className="inline-warning" key={id}>
                文件索引缺失，请重新扫描。
              </p>
            );
          const keeper = group.keeperId === id;
          return (
            <div
              className={`duplicate-file ${keeper && !group.protected ? 'keeper' : ''}`}
              key={id}
            >
              <button
                className="duplicate-preview"
                onClick={() => onOpen(file)}
                aria-label={`预览重复项 ${file.name}`}
              >
                <MediaThumbnail file={file} />
              </button>
              <div>
                <strong title={file.path}>{file.name}</strong>
                <small title={file.path}>{file.path}</small>
                <span>
                  {dateLabel(file.date)} · {bytes(file.size)} · {file.date.source}
                </span>
                <span className="duplicate-modified">
                  文件修改：{new Date(file.mtimeMs).toLocaleString('zh-CN')}（不代表拍摄时间）
                </span>
              </div>
              <button
                className={`button ${keeper && !group.protected ? 'soft' : 'secondary'}`}
                disabled={busy || group.protected || keeper}
                onClick={() => onKeeper(group.id, id)}
              >
                {group.protected ? (
                  '关联保护 · 保留'
                ) : keeper ? (
                  <>
                    <Check size={14} />
                    当前保留
                  </>
                ) : (
                  '保留这份'
                )}
              </button>
            </div>
          );
        })}
      </div>
      {group.fileIds.length > limit && (
        <button className="button duplicate-show-more" onClick={() => setLimit(limit + 20)}>
          展开更多副本 · 剩余 {group.fileIds.length - limit} 份
        </button>
      )}
    </section>
  );
}
