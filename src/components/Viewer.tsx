import { ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, RotateCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MediaFile } from '../../shared/types';
import { api } from '../lib/api';
import { bytes, dateLabel } from '../lib/format';

export function Viewer({
  file,
  files,
  onFile,
  onClose,
  onReveal,
}: {
  file: MediaFile;
  files: MediaFile[];
  onFile: (file: MediaFile) => void;
  onClose: () => void;
  onReveal: (file: MediaFile) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [failed, setFailed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const index = files.findIndex((item) => item.id === file.id);
  function move(offset: number) {
    const next = files[index + offset];
    if (next) onFile(next);
  }
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setFailed(false);
    setPan({ x: 0, y: 0 });
  }, [file.id]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') move(1);
      if (event.key === 'ArrowLeft') move(-1);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="全屏查看素材">
      <div className="viewer-top">
        <div>
          <strong>{file.name}</strong>
          <span>
            {dateLabel(file.date)}
            <i />
            {bytes(file.size)}
          </span>
        </div>
        <div>
          {index + 1} / {files.length}
          <button className="viewer-button" aria-label="关闭大图" onClick={onClose} autoFocus>
            <X size={23} />
          </button>
        </div>
      </div>
      <div className="viewer-canvas">
        <button
          className="viewer-arrow previous"
          aria-label="上一张"
          disabled={index <= 0}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={28} />
        </button>
        {failed ? (
          <div className="viewer-error">
            <strong>此格式暂时无法在应用内预览</strong>
            <p>原文件完整保留，你可以在文件夹中用其他程序打开。</p>
            <button className="button secondary" onClick={() => onReveal(file)}>
              <ExternalLink size={15} />
              在文件夹中显示
            </button>
          </div>
        ) : file.kind === 'video' ? (
          <video
            key={file.id}
            src={api.original(file.id)}
            controls
            autoPlay
            onError={() => setFailed(true)}
          />
        ) : (
          <div
            className="zoom-canvas"
            style={{ cursor: zoom > 1 ? 'grab' : 'default', touchAction: 'none' }}
            onPointerDown={(event) => {
              if (zoom > 1) {
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { x: event.clientX, y: event.clientY, startX: pan.x, startY: pan.y };
              }
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (start)
                setPan({
                  x: start.startX + event.clientX - start.x,
                  y: start.startY + event.clientY - start.y,
                });
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onWheel={(event) =>
              setZoom((value) => Math.min(4, Math.max(0.25, value - event.deltaY * 0.001)))
            }
          >
            <img
              key={file.id}
              draggable={false}
              src={api.original(file.id)}
              alt={file.name}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              }}
              onError={() => setFailed(true)}
            />
          </div>
        )}
        <button
          className="viewer-arrow next"
          aria-label="下一张"
          disabled={index >= files.length - 1}
          onClick={() => move(1)}
        >
          <ChevronRight size={28} />
        </button>
      </div>
      <div className="viewer-bottom">
        {file.kind === 'image' && (
          <>
            <button
              className="viewer-button"
              aria-label="缩小"
              onClick={() => setZoom(Math.max(0.25, zoom - 0.25))}
            >
              <Minus size={18} />
            </button>
            <button
              className="viewer-button zoom-reset"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              className="viewer-button"
              aria-label="放大"
              onClick={() => setZoom(Math.min(4, zoom + 0.25))}
            >
              <Plus size={18} />
            </button>
            <span />
            <button
              className="viewer-button"
              aria-label="旋转显示"
              onClick={() => setRotation(rotation + 90)}
            >
              <RotateCw size={18} />
            </button>
          </>
        )}
        <button
          className="viewer-button"
          aria-label="在文件夹中显示"
          onClick={() => onReveal(file)}
        >
          <ExternalLink size={18} />
        </button>
        <small>← → 切换素材　Esc 退出</small>
      </div>
    </div>
  );
}
