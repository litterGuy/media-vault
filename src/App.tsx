import {
  ArrowDownWideNarrow,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  Grid2X2,
  Image,
  Info,
  LayoutGrid,
  LoaderCircle,
  PanelRight,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { version as appVersion } from '../package.json';
import type { MediaFile } from '../shared/types';
import { Sidebar, type View } from './components/Sidebar';
import { Gallery } from './components/Gallery';
import { DuplicateView } from './components/DuplicateView';
import { Inspector } from './components/Inspector';
import { Viewer } from './components/Viewer';
import { OrganizeDialog } from './components/OrganizeDialog';
import { TasksView } from './components/TasksView';
import { SettingsView } from './components/SettingsView';
import { useVault } from './hooks/useVault';
import { api, isDemo, isDesktop } from './lib/api';
import { bytes, monthKey, monthLabel } from './lib/format';

const titles: Record<View, [string, string]> = {
  all: ['所有素材', '把散落的时光，收藏在一起'],
  images: ['照片', '每一帧，都是生活的切片'],
  videos: ['视频', '让那些瞬间，再次流动起来'],
  duplicates: ['重复素材', '给回忆留空间，让收藏更轻盈'],
  dates: ['日期待确认', '为散落的回忆，找回时间的坐标'],
  tasks: ['整理记录', '每一份归档，都清晰可追溯'],
  settings: ['偏好设置', '让整理成为一件轻松的事'],
};
export function App() {
  const vault = useVault();
  const { library, busy } = vault;
  const [view, setView] = useState<View>('all');
  const [month, setMonth] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [size, setSize] = useState('comfortable');
  const [inspector, setInspector] = useState(true);
  const [inspectedId, setInspectedId] = useState('');
  const [selected, setSelected] = useState(new Set<string>());
  const [viewedFile, setViewedFile] = useState<MediaFile>();
  const [organize, setOrganize] = useState(false);
  const [batchDate, setBatchDate] = useState('');
  const [dateDialog, setDateDialog] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const isGallery = ['all', 'images', 'videos', 'dates'].includes(view);
  const allMedia = useMemo(
    () => library?.files.filter((file) => file.kind !== 'sidecar') ?? [],
    [library],
  );
  const inspected = library?.files.find((file) => file.id === inspectedId);
  const filtered = useMemo(() => {
    const result = allMedia.filter(
      (file) =>
        (view !== 'images' || file.kind === 'image') &&
        (view !== 'videos' || file.kind === 'video') &&
        (view !== 'dates' || ['unknown', 'inferred'].includes(file.date.confidence)) &&
        (!month || monthKey(file.date) === month) &&
        (!search || file.name.toLowerCase().includes(search.toLowerCase())),
    );
    return result.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      if (sort === 'size') return b.size - a.size;
      // Unknown dates stay at the end in either direction so they do not
      // appear to be the newest or oldest captures by accident.
      const aDate = a.date.value;
      const bDate = b.date.value;
      if (!aDate && !bDate) return a.name.localeCompare(b.name, 'zh-CN');
      if (!aDate) return 1;
      if (!bDate) return -1;
      return (sort === 'oldest' ? 1 : -1) * aDate.localeCompare(bDate);
    });
  }, [allMedia, view, month, search, sort]);
  const totalBytes = allMedia.reduce((sum, file) => sum + file.size, 0);
  const savedBytes =
    library?.duplicates.reduce((sum, group) => sum + group.reclaimableBytes, 0) ?? 0;
  const uncertain = allMedia.filter((file) =>
    ['inferred', 'unknown'].includes(file.date.confidence),
  ).length;
  useEffect(() => {
    setSelected(new Set());
    setInspectedId('');
  }, [vault.activeId, view, month]);
  useEffect(() => {
    const visible = new Set(filtered.map((file) => file.id));
    setSelected((previous) => {
      const next = new Set([...previous].filter((id) => visible.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [filtered]);
  useEffect(() => {
    if (!busy) setCancelling(false);
  }, [busy]);
  function toggleSelect(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function changeDate(fileIds: string[], date: string) {
    if (!library) return;
    await vault.run('保存日期', async () => {
      await api.setDate(library.id, fileIds, date);
      await vault.refresh();
      setSelected((previous) => {
        const next = new Set(previous);
        fileIds.forEach((id) => next.delete(id));
        return next;
      });
      vault.notify('日期已更新，原文件保持不变');
    });
  }
  function reveal(file: MediaFile) {
    void api.reveal(file.id).catch((error) => vault.notify(error.message, true));
  }
  async function execute(id: string) {
    setOrganize(false);
    setView('tasks');
    await vault.run('复制并校验素材', async () => {
      let result;
      try {
        result = await api.execute(id);
      } finally {
        await vault.refresh();
      }
      vault.notify(
        result.status === 'completed'
          ? '归档完成，原始素材已完整保留'
          : '任务已保存，可在整理记录中继续',
        result.status === 'partial',
      );
    });
  }
  async function importFolder() {
    const result = await vault.importFolder();
    if (result) {
      setView('all');
      setMonth('');
      setSearch('');
    }
  }
  return (
    <div className="app-shell">
      <Sidebar
        libraries={vault.state.libraries}
        library={library}
        activeId={vault.activeId}
        onLibrary={vault.setActiveId}
        view={view}
        onView={setView}
        month={month}
        onMonth={setMonth}
        onImport={importFolder}
        busy={Boolean(busy)}
      />
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <span>我的媒体库</span>
            <span>/</span>
            <strong>{month ? monthLabel(month) : titles[view][0]}</strong>
          </div>
          <div className="topbar-actions">
            {!isDesktop && (
              <span className="preview-label">{isDemo ? '示例媒体 · 界面预览' : '浏览器预览'}</span>
            )}
            <span className="local-label">
              <span />
              本地空间
            </span>
            <button
              className={`icon-button ${inspector ? 'toggled' : ''}`}
              aria-label="切换详情面板"
              onClick={() => setInspector(!inspector)}
            >
              <PanelRight size={18} />
            </button>
          </div>
        </header>
        <main className={`main-content ${inspector && isGallery ? 'with-inspector' : ''}`}>
          <div className="content-column">
            <div className="page-heading">
              <div>
                <span className="eyebrow">YOUR MEMORIES, BEAUTIFULLY ORGANIZED</span>
                <h1>
                  {month ? monthLabel(month) : titles[view][0]}
                  <span className="heading-dot" />
                </h1>
                <p>{titles[view][1]}</p>
              </div>
              <div className="page-actions">
                {library && (
                  <button
                    className="button secondary rescan-button"
                    title="重新扫描当前目录"
                    disabled={Boolean(busy)}
                    onClick={() => void vault.importFolder(library.roots)}
                  >
                    <RefreshCw size={15} />
                    <span>重新扫描</span>
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={!library || Boolean(busy)}
                  onClick={() => setOrganize(true)}
                >
                  <Sparkles size={16} />
                  整理媒体库
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
            {isGallery && (
              <>
                <div className="stats-row">
                  <div className="stat-card">
                    <span className="stat-icon green">
                      <Image size={19} />
                    </span>
                    <div>
                      <span>珍藏素材</span>
                      <strong>
                        {allMedia.length.toLocaleString()}
                        <small>项</small>
                      </strong>
                    </div>
                    <span className="stat-trend">{bytes(totalBytes)}</span>
                  </div>
                  <button className="stat-card" onClick={() => setView('duplicates')}>
                    <span className="stat-icon peach">
                      <Copy size={19} />
                    </span>
                    <div>
                      <span>发现重复</span>
                      <strong>
                        {library?.duplicates.length ?? 0}
                        <small>组</small>
                      </strong>
                    </div>
                    <span className="stat-description">可减少写入 {bytes(savedBytes)}</span>
                  </button>
                  <button className="stat-card" onClick={() => setView('dates')}>
                    <span className="stat-icon lavender">
                      <CalendarDays size={19} />
                    </span>
                    <div>
                      <span>日期待确认</span>
                      <strong>
                        {uncertain}
                        <small>项</small>
                      </strong>
                    </div>
                    <span className="stat-description">补全回忆的时间</span>
                  </button>
                </div>
                {view === 'dates' && (
                  <div className="explanation date-explanation">
                    <Info size={17} />
                    <div>
                      <strong>日期有依据，归档更安心</strong>
                      <p>
                        文件名与视频创建时间仅作推测。选择素材后可批量确认日期，修改不会写入原件。
                      </p>
                    </div>
                  </div>
                )}
                <div className="gallery-toolbar">
                  <div className="gallery-tabs">
                    <button className="active">
                      <LayoutGrid size={15} />
                      {view === 'dates' ? '待确认素材' : '时间线'}
                      <span>{filtered.length}</span>
                    </button>
                  </div>
                  <div className="gallery-controls">
                    <label className="search-field">
                      <Search size={15} />
                      <input
                        aria-label="搜索素材"
                        placeholder="搜索文件名…"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                      {search && (
                        <button aria-label="清空搜索" onClick={() => setSearch('')}>
                          <X size={12} />
                        </button>
                      )}
                    </label>
                    <label className="sort-control">
                      <ArrowDownWideNarrow size={15} />
                      <select
                        aria-label="排序方式"
                        value={sort}
                        onChange={(event) => setSort(event.target.value)}
                      >
                        <option value="newest">最新优先</option>
                        <option value="oldest">最早优先</option>
                        <option value="name">文件名称</option>
                        <option value="size">文件大小</option>
                      </select>
                      <ChevronDown size={12} />
                    </label>
                    <span className="toolbar-divider" />
                    <button
                      className={`icon-button ${size === 'comfortable' ? 'toggled' : ''}`}
                      title="舒适网格"
                      aria-label="舒适网格"
                      onClick={() => setSize('comfortable')}
                    >
                      <Grid2X2 size={16} />
                    </button>
                    <button
                      className={`icon-button ${size === 'compact' ? 'toggled' : ''}`}
                      title="紧凑网格"
                      aria-label="紧凑网格"
                      onClick={() => setSize('compact')}
                    >
                      <LayoutGrid size={16} />
                    </button>
                  </div>
                </div>
                {selected.size > 0 && (
                  <div className="selection-bar">
                    <span>
                      <Check size={14} />
                      已选择 {selected.size} 项
                    </span>
                    <button onClick={() => setDateDialog(true)} disabled={Boolean(busy)}>
                      <CalendarDays size={14} />
                      确认日期
                    </button>
                    <button onClick={() => setSelected(new Set())}>取消选择</button>
                  </div>
                )}
                <Gallery
                  files={filtered}
                  selected={selected}
                  onSelect={toggleSelect}
                  onInspect={(file) => {
                    setInspectedId(file.id);
                    setInspector(true);
                  }}
                  onOpen={setViewedFile}
                  activeId={inspectedId}
                  size={size}
                  onImport={importFolder}
                  busy={Boolean(busy)}
                  hasLibrary={Boolean(library)}
                />
              </>
            )}
            {view === 'duplicates' && (
              <DuplicateView
                library={library}
                busy={Boolean(busy)}
                onOpen={setViewedFile}
                onKeeper={(group, file) =>
                  void vault.run('更新保留项', async () => {
                    await api.setKeeper(library!.id, group, file);
                    await vault.refresh();
                  })
                }
              />
            )}
            {view === 'tasks' && (
              <TasksView
                tasks={vault.state.tasks}
                busy={Boolean(busy)}
                onExecute={execute}
                onFolder={(folder) =>
                  void api.openFolder(folder).catch((error) => vault.notify(error.message, true))
                }
                onExport={(id) =>
                  void api
                    .exportReport(id)
                    .then((saved) => {
                      if (saved) vault.notify('整理报告已导出');
                    })
                    .catch((error) => vault.notify(error.message, true))
                }
              />
            )}
            {view === 'settings' && <SettingsView />}
          </div>
          {inspector && isGallery && (
            <Inspector
              key={inspectedId}
              file={inspected}
              library={library}
              busy={Boolean(busy)}
              onClose={() => setInspector(false)}
              onOpen={setViewedFile}
              onReveal={reveal}
              onDate={(file, date) => void changeDate([file.id], date)}
            />
          )}
        </main>
        <footer className="statusbar">
          <span>
            <ShieldCheck size={12} />
            原始文件保护已开启
          </span>
          <span>
            {library ? `${allMedia.length} 项素材 · ${bytes(totalBytes)}` : '等待打开文件夹'}
            <i />
            拾光 {appVersion}
          </span>
        </footer>
      </div>
      {busy && (
        <div className="progress-panel" role="status">
          <div className="progress-icon">
            <LoaderCircle size={23} className="spinning" />
          </div>
          <div className="progress-content">
            <strong>{cancelling ? '正在安全停止…' : (vault.progress?.phase ?? busy)}</strong>
            <span title={vault.progress?.file}>
              {vault.progress?.file?.split(/[\\/]/).pop() ?? '准备中，请稍候'}
            </span>
            <div className="progress-track">
              <span
                className={!vault.progress?.total ? 'indeterminate' : ''}
                style={{
                  width: vault.progress?.total
                    ? `${Math.max(2, (vault.progress.current / vault.progress.total) * 100)}%`
                    : '35%',
                }}
              />
            </div>
            <small>
              {vault.progress?.total
                ? `${vault.progress.current} / ${vault.progress.total}`
                : '正在发现素材'}
            </small>
          </div>
          <button
            disabled={cancelling}
            className="button secondary"
            onClick={() => {
              setCancelling(true);
              void api.cancel();
            }}
          >
            取消
          </button>
        </div>
      )}
      {vault.notice && (
        <div
          className={`toast ${vault.notice.error ? 'error' : ''}`}
          role={vault.notice.error ? 'alert' : 'status'}
        >
          {vault.notice.error ? <Info size={18} /> : <Check size={18} />}
          <span>{vault.notice.message}</span>
          <button aria-label="关闭提示" onClick={() => vault.setNotice(null)}>
            <X size={15} />
          </button>
        </div>
      )}
      {organize && library && (
        <OrganizeDialog
          library={library}
          busy={Boolean(busy)}
          onClose={() => setOrganize(false)}
          onError={(message) => vault.notify(message, true)}
          onPlan={(target, allowInferred) =>
            vault.run('生成整理预览', async () => {
              const plan = await api.plan(library.id, { target, allowInferred });
              await vault.refresh();
              return plan;
            })
          }
          onExecute={execute}
        />
      )}
      {viewedFile && (
        <Viewer
          file={viewedFile}
          files={
            isGallery && filtered.some((file) => file.id === viewedFile.id) ? filtered : allMedia
          }
          onFile={setViewedFile}
          onClose={() => setViewedFile(undefined)}
          onReveal={reveal}
        />
      )}
      {dateDialog && (
        <div className="modal-backdrop">
          <form
            className="date-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="批量确认日期"
            onSubmit={(event) => {
              event.preventDefault();
              if (batchDate) {
                void changeDate([...selected], batchDate);
                setDateDialog(false);
                setBatchDate('');
              }
            }}
          >
            <span className="dialog-icon">
              <CalendarDays size={23} />
            </span>
            <h2>为回忆补上日期</h2>
            <p>将选中的 {selected.size} 项素材设置为同一天，关联组件会一起更新。</p>
            <input
              type="date"
              aria-label="批量拍摄日期"
              required
              value={batchDate}
              onChange={(event) => setBatchDate(event.target.value)}
            />
            <div>
              <button
                type="button"
                className="button secondary"
                onClick={() => setDateDialog(false)}
              >
                取消
              </button>
              <button className="button primary" disabled={Boolean(busy)}>
                确认日期
              </button>
            </div>
            <small>仅修改本地索引，不改写原件。</small>
          </form>
        </div>
      )}
    </div>
  );
}
