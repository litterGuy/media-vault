import {
  CalendarDays,
  Camera,
  Check,
  ChevronRight,
  ExternalLink,
  FileImage,
  Folder,
  HardDrive,
  Info,
  Layers3,
  Maximize2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { Library, MediaFile } from '../../shared/types';
import { bytes, confidenceLabel, dateTimeLabel } from '../lib/format';
import { MediaThumbnail } from './Gallery';

interface Props {
  file?: MediaFile;
  library?: Library;
  busy: boolean;
  onClose: () => void;
  onOpen: (file: MediaFile) => void;
  onReveal: (file: MediaFile) => void;
  onDate: (file: MediaFile, date: string) => void;
}
export function Inspector({ file, library, busy, onClose, onOpen, onReveal, onDate }: Props) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState('');
  const components = file?.groupId
    ? (library?.files.filter((item) => item.groupId === file.groupId && item.id !== file.id) ?? [])
    : [];
  return (
    <aside className="inspector">
      <div className="inspector-heading">
        <h3>{file ? '素材详情' : '媒体库概览'}</h3>
        <button className="icon-button" aria-label="关闭详情" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {file ? (
        <>
          <button className="inspector-preview" onClick={() => onOpen(file)}>
            <MediaThumbnail file={file} />
            <span>
              <Maximize2 size={13} />
              打开大图
            </span>
          </button>
          <div className="inspector-title">
            <h3 title={file.name}>{file.name}</h3>
            <span>
              {file.extension.toUpperCase()} · {bytes(file.size)}
            </span>
          </div>
          <div
            className={`date-card ${['unknown', 'inferred'].includes(file.date.confidence) ? 'uncertain' : ''}`}
          >
            <div>
              <CalendarDays size={16} />
              <span>拍摄日期</span>
              <span className="pill">{confidenceLabel[file.date.confidence]}</span>
            </div>
            <strong>{dateTimeLabel(file.date)}</strong>
            <small>
              {file.date.source}
              {file.date.offset ? ` · ${file.date.offset}` : file.date.value ? ' · 时区未知' : ''}
            </small>
            {!editing ? (
              <button
                onClick={() => {
                  setDate(file.date.value?.slice(0, 10) ?? '');
                  setEditing(true);
                }}
                disabled={busy}
              >
                调整日期
                <ChevronRight size={13} />
              </button>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (date) {
                    onDate(file, date);
                    setEditing(false);
                  }
                }}
              >
                <input
                  type="date"
                  aria-label="拍摄日期"
                  required
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
                <button className="icon-button" aria-label="保存日期" disabled={busy}>
                  <Check size={16} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="取消修改"
                  onClick={() => setEditing(false)}
                >
                  <X size={15} />
                </button>
              </form>
            )}
          </div>
          <div className="details-list">
            <div>
              <Maximize2 size={14} />
              <span>分辨率</span>
              <strong>
                {file.width && file.height ? `${file.width} × ${file.height}` : '暂未读取'}
              </strong>
            </div>
            <div>
              <Camera size={14} />
              <span>拍摄设备</span>
              <strong>{file.camera || '未记录'}</strong>
            </div>
            <div>
              <FileImage size={14} />
              <span>素材类型</span>
              <strong>{file.kind === 'image' ? '照片' : '视频'}</strong>
            </div>
          </div>
          <div className="inspector-section">
            <h4>文件位置</h4>
            <div className="file-location">
              <Folder size={16} />
              <span title={file.path}>{file.relativePath}</span>
            </div>
            <button className="text-button" onClick={() => onReveal(file)}>
              在文件夹中显示
              <ExternalLink size={12} />
            </button>
          </div>
          {Boolean(components.length) && (
            <div className="inspector-section">
              <h4>
                <Layers3 size={14} />
                关联文件 · {components.length}
              </h4>
              {components.map((component) => (
                <div className="component-row" key={component.id}>
                  <FileImage size={13} />
                  <span title={component.name}>{component.name}</span>
                  <small>{bytes(component.size)}</small>
                </div>
              ))}
              <p className="microcopy">同目录同名保护组。整理时一起保留，不自动清理。</p>
            </div>
          )}
          {file.warning && (
            <p className="inline-warning">
              <Info size={14} />
              {file.warning}
            </p>
          )}
          <div className="inspector-safety">
            <ShieldCheck size={16} />
            <div>
              <strong>原始文件受到保护</strong>
              <p>
                日期调整仅保存在本地索引，
                <br />
                不会改写原文件。
              </p>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="overview-art">
            <span>
              <Layers3 size={42} strokeWidth={1} />
            </span>
            <h3>时光有迹，回忆有序</h3>
            <p>
              把散落的照片与视频
              <br />
              整理成可以慢慢回看的日常。
            </p>
          </div>
          <div className="overview-stats">
            <div>
              <span>素材总数</span>
              <strong>
                {library?.files.filter((file) => file.kind !== 'sidecar').length.toLocaleString() ??
                  '—'}
              </strong>
            </div>
            <div>
              <span>文件总容量</span>
              <strong>
                {bytes(library?.files.reduce((sum, file) => sum + file.size, 0) ?? 0)}
              </strong>
            </div>
            <div>
              <span>关联文件</span>
              <strong>
                {library?.files.filter((file) => file.kind === 'sidecar').length ?? 0}
              </strong>
            </div>
          </div>
          <div className="inspector-section">
            <h4>
              <Folder size={14} />
              当前目录
            </h4>
            {library?.roots.map((root) => (
              <p className="root-path" title={root} key={root}>
                {root}
              </p>
            )) ?? <p className="microcopy">尚未打开文件夹</p>}
          </div>
          {Boolean(library?.issues.length) && (
            <details className="scan-issues">
              <summary>{library!.issues.length} 项扫描问题</summary>
              {library!.issues.map((issue, index) => (
                <p key={index} title={issue.path}>
                  {issue.path}
                  <br />
                  {issue.message}
                </p>
              ))}
            </details>
          )}
          {library && (
            <div className="inspector-section">
              <p className="microcopy">
                跳过非媒体或系统项目：{library.skipped}
                <br />
                最近扫描：{new Date(library.scannedAt).toLocaleString('zh-CN')}
              </p>
            </div>
          )}
          <div className="inspector-safety">
            <HardDrive size={17} />
            <div>
              <strong>你的回忆，只属于你</strong>
              <p>
                无需账号，也无需上传。
                <br />
                文件始终保存在你的设备上。
              </p>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
