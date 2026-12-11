import {
  Check,
  ChevronDown,
  Film,
  FolderOpen,
  ImageOff,
  Images,
  Layers3,
  Maximize2,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { MediaFile } from '../../shared/types';
import { api } from '../lib/api';
import { dateLabel, duration, monthKey, monthLabel } from '../lib/format';

export function MediaThumbnail({ file, className = '' }: { file: MediaFile; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [file.id]);
  return failed ? (
    <div className={`thumbnail-fallback ${className}`}>
      <ImageOff size={25} strokeWidth={1.3} />
      <span>{file.extension.toUpperCase()} · 暂无预览</span>
    </div>
  ) : (
    <img
      className={className}
      src={api.thumbnail(file.id)}
      alt={file.name}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

interface GalleryProps {
  files: MediaFile[];
  selected: Set<string>;
  onSelect: (id: string) => void;
  onInspect: (file: MediaFile) => void;
  onOpen: (file: MediaFile) => void;
  activeId?: string;
  size: string;
  onImport: () => void;
  busy: boolean;
  hasLibrary: boolean;
}
export function Gallery({
  files,
  selected,
  onSelect,
  onInspect,
  onOpen,
  activeId,
  size,
  onImport,
  busy,
  hasLibrary,
}: GalleryProps) {
  const [limit, setLimit] = useState(120);
  useEffect(() => setLimit(120), [files]);
  const groups = useMemo(() => {
    const result = new Map<string, MediaFile[]>();
    for (const file of files.slice(0, limit)) {
      const key = monthKey(file.date);
      const group = result.get(key);
      if (group) group.push(file);
      else result.set(key, [file]);
    }
    return [...result];
  }, [files, limit]);
  const monthCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of files) {
      const key = monthKey(file.date);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [files]);
  if (!files.length)
    return (
      <div className="empty-state">
        <div className="empty-art">
          <div className="empty-photo back" />
          <div className="empty-photo front">
            <Images size={46} strokeWidth={1} />
          </div>
          <span className="empty-spark">✦</span>
        </div>
        <h2>{hasLibrary ? '这里暂时没有素材' : '每一段时光，都值得好好收藏'}</h2>
        <p>
          {hasLibrary
            ? '试试调整搜索条件，或打开另一个文件夹。'
            : '打开手机相册导出的文件夹，开始浏览、去重与归档。'}
          <br />
          照片与视频，都能在这里找到自己的位置。
        </p>
        <button className="button primary" onClick={onImport} disabled={busy}>
          <FolderOpen size={17} />
          打开文件夹
        </button>
        <span className="empty-foot">
          <ShieldCheck size={14} />
          离线整理 · 原件保护 · 普通目录存储
        </span>
      </div>
    );
  return (
    <div className={`gallery gallery-${size}`}>
      {groups.map(([key, members]) => (
        <section className="month-group" key={key}>
          <div className="month-heading">
            <h2>{monthLabel(key)}</h2>
            <span>{monthCounts.get(key) ?? 0} 项素材</span>
            <div />
            <ChevronDown size={14} />
          </div>
          <div className="photo-grid">
            {members.map((file) => (
              <article
                tabIndex={0}
                role="button"
                aria-label={`查看 ${file.name}`}
                aria-pressed={selected.has(file.id)}
                key={file.id}
                className={`media-card ${activeId === file.id ? 'focused' : ''} ${selected.has(file.id) ? 'selected' : ''}`}
                onClick={() => onInspect(file)}
                onDoubleClick={() => onOpen(file)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter') onOpen(file);
                  if (event.key === ' ') {
                    event.preventDefault();
                    onSelect(file.id);
                  }
                }}
              >
                <div className="media-image">
                  <MediaThumbnail file={file} />
                  <button
                    aria-label={`选择 ${file.name}`}
                    className={`selection-check ${selected.has(file.id) ? 'checked' : ''}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(file.id);
                    }}
                  >
                    {selected.has(file.id) && <Check size={13} />}
                  </button>
                  {file.groupId && (
                    <span className="media-badge group-badge">
                      <Layers3 size={11} />
                      关联素材
                    </span>
                  )}
                  {file.kind === 'video' && (
                    <span className="media-badge video-badge">
                      <Film size={11} />
                      {duration(file.duration)}
                    </span>
                  )}
                  <button
                    className="open-photo"
                    aria-label={`全屏查看 ${file.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(file);
                    }}
                  >
                    <Maximize2 size={14} />
                  </button>
                  {['unknown', 'inferred'].includes(file.date.confidence) && (
                    <span className="date-dot" title={file.date.source} />
                  )}
                </div>
                <div className="media-caption">
                  <span title={file.name}>{file.name}</span>
                  <small>{dateLabel(file.date)}</small>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {files.length > limit && (
        <button className="button load-more" onClick={() => setLimit(limit + 120)}>
          继续浏览下一页 · 剩余 {files.length - limit} 项
        </button>
      )}
      <div className="gallery-end">
        <span />
        {files.length > limit ? `已展示 ${limit} / ${files.length} 项` : '每一刻，都被妥善收藏'}
        <span />
      </div>
    </div>
  );
}
