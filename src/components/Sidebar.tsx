import {
  Aperture,
  ArrowDownToLine,
  CalendarDays,
  ChevronDown,
  Copy,
  Film,
  FolderOpen,
  Images,
  LayoutGrid,
  LockKeyhole,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type { Library } from '../../shared/types';
import { monthKey, monthLabel } from '../lib/format';

export type View = 'all' | 'images' | 'videos' | 'duplicates' | 'dates' | 'tasks' | 'settings';
interface Props {
  libraries: Library[];
  library?: Library;
  activeId: string;
  onLibrary: (id: string) => void;
  view: View;
  onView: (view: View) => void;
  month: string;
  onMonth: (month: string) => void;
  onImport: () => void;
  busy: boolean;
}
export function Sidebar({
  libraries,
  library,
  activeId,
  onLibrary,
  view,
  onView,
  month,
  onMonth,
  onImport,
  busy,
}: Props) {
  const media = library?.files.filter((file) => file.kind !== 'sidecar') ?? [];
  const months = [...new Set(media.map((file) => monthKey(file.date)))]
    .filter((key) => key !== 'unknown')
    .sort()
    .reverse();
  const items = [
    { view: 'all' as View, icon: LayoutGrid, label: '所有素材', count: media.length },
    {
      view: 'images' as View,
      icon: Images,
      label: '照片',
      count: media.filter((file) => file.kind === 'image').length,
    },
    {
      view: 'videos' as View,
      icon: Film,
      label: '视频',
      count: media.filter((file) => file.kind === 'video').length,
    },
  ];
  function navigate(next: View) {
    onView(next);
    onMonth('');
  }
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-symbol">
          <Aperture size={27} strokeWidth={1.7} />
        </span>
        <div>
          <strong>
            拾光<span>SHIGUANG</span>
          </strong>
          <small>让回忆，井然有序</small>
        </div>
      </div>
      <button
        className="import-button"
        aria-label="打开文件夹"
        title="打开文件夹"
        onClick={onImport}
        disabled={busy}
      >
        <FolderOpen size={17} />
        <span className="import-label">打开文件夹</span>
        <span className="import-shortcut">＋</span>
      </button>
      <div className="side-section-label">我的媒体库</div>
      <nav aria-label="媒体库导航">
        {items.map((item) => (
          <button
            key={item.view}
            className={`nav-item ${view === item.view && !month ? 'active' : ''}`}
            aria-label={item.label}
            title={item.label}
            onClick={() => navigate(item.view)}
          >
            <item.icon size={18} />
            <span>{item.label}</span>
            <small>{item.count.toLocaleString()}</small>
          </button>
        ))}
      </nav>
      <div className="side-section-label organize-label">
        整理工具
        <Sparkles size={12} />
      </div>
      <nav aria-label="整理导航">
        <button
          className={`nav-item ${view === 'duplicates' ? 'active' : ''}`}
          aria-label="重复素材"
          title="重复素材"
          onClick={() => navigate('duplicates')}
        >
          <Copy size={18} />
          <span>重复素材</span>
          {Boolean(library?.duplicates.length) && (
            <small className="side-badge">{library!.duplicates.length}</small>
          )}
        </button>
        <button
          className={`nav-item ${view === 'dates' ? 'active' : ''}`}
          aria-label="日期待确认"
          title="日期待确认"
          onClick={() => navigate('dates')}
        >
          <CalendarDays size={18} />
          <span>日期待确认</span>
          <small>
            {media.filter((file) => ['unknown', 'inferred'].includes(file.date.confidence))
              .length || ''}
          </small>
        </button>
        <button
          className={`nav-item ${view === 'tasks' ? 'active' : ''}`}
          aria-label="整理记录"
          title="整理记录"
          onClick={() => navigate('tasks')}
        >
          <ArrowDownToLine size={18} />
          <span>整理记录</span>
        </button>
      </nav>
      <div className="side-section-label timeline-label">按时间浏览</div>
      <div className="month-navigation">
        {months.slice(0, 24).map((key) => (
          <button
            key={key}
            className={`nav-item month-nav ${month === key ? 'active' : ''}`}
            aria-label={monthLabel(key)}
            title={monthLabel(key)}
            onClick={() => {
              onView('all');
              onMonth(key);
            }}
          >
            <span className="timeline-dot" />
            <span>{monthLabel(key)}</span>
            <small>{media.filter((file) => monthKey(file.date) === key).length}</small>
          </button>
        ))}
        {!months.length && (
          <p className="sidebar-hint">
            打开文件夹后
            <br />
            在这里回看每段时光
          </p>
        )}
      </div>
      <div className="sidebar-bottom">
        {Boolean(libraries.length) && (
          <label className="library-select">
            <FolderOpen size={15} />
            <select
              aria-label="切换媒体库"
              title="切换媒体库"
              value={activeId}
              onChange={(event) => {
                onLibrary(event.target.value);
                onMonth('');
              }}
            >
              {libraries.map((lib) => (
                <option key={lib.id} value={lib.id}>
                  {lib.name}
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </label>
        )}
        <button
          className={`nav-item ${view === 'settings' ? 'active' : ''}`}
          aria-label="偏好设置"
          title="偏好设置"
          onClick={() => navigate('settings')}
        >
          <Settings2 size={18} />
          <span>偏好设置</span>
        </button>
        <div className="privacy-note">
          <LockKeyhole size={12} />
          <span>只在本地，安心收藏</span>
          <i />
        </div>
      </div>
    </aside>
  );
}
