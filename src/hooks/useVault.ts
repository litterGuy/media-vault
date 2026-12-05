import { useCallback, useEffect, useState } from 'react';
import type { AppState, Progress } from '../../shared/types';
import { api } from '../lib/api';

export function useVault() {
  const [state, setState] = useState<AppState>({ libraries: [], tasks: [] });
  const [activeId, setActiveId] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const notify = useCallback((message: string, error = false) => setNotice({ message, error }), []);
  const refresh = useCallback(async () => {
    const next = await api.state();
    setState(next);
    return next;
  }, []);
  useEffect(() => {
    refresh()
      .then((next) => setActiveId(next.libraries[0]?.id ?? ''))
      .catch((error) => notify(error.message, true));
    return api.onProgress(setProgress);
  }, [refresh, notify]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(null), 6500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const run = useCallback(
    async <T>(label: string, action: () => Promise<T>): Promise<T | undefined> => {
      setBusy(label);
      setProgress(null);
      try {
        return await action();
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error), true);
      } finally {
        setBusy('');
        setProgress(null);
      }
    },
    [notify],
  );
  const importFolder = useCallback(
    async (roots?: string[]) =>
      run('扫描媒体文件', async () => {
        const selected = roots ?? (await api.pickDirectories(true));
        if (!selected.length) return;
        const lib = await api.scan({ roots: selected });
        await refresh();
        setActiveId(lib.id);
        notify(
          `已发现 ${lib.files.filter((file) => file.kind !== 'sidecar').length} 项素材${lib.issues.length ? `，${lib.issues.length} 项需检查` : ''}`,
        );
        return lib;
      }),
    [run, refresh, notify],
  );
  return {
    state,
    activeId,
    setActiveId,
    library: state.libraries.find((lib) => lib.id === activeId),
    busy,
    progress,
    notice,
    setNotice,
    notify,
    refresh,
    run,
    importFolder,
  };
}
