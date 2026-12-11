export type MediaKind = 'image' | 'video' | 'sidecar';
export type DateConfidence = 'confirmed' | 'capture' | 'inferred' | 'unknown';
export interface MediaDate {
  value: string | null; // Wall-clock representation; do not silently convert unknown zones.
  source: string;
  confidence: DateConfidence;
  offset?: string;
  precision?: 'day' | 'second' | 'subsecond';
}
export interface MediaFile {
  id: string;
  path: string;
  root: string;
  relativePath: string;
  name: string;
  extension: string;
  kind: MediaKind;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
  hash: string;
  date: MediaDate;
  width?: number;
  height?: number;
  duration?: number;
  camera?: string;
  groupId?: string;
  warning?: string;
}
export interface DuplicateGroup {
  id: string;
  fileIds: string[];
  keeperId: string;
  reason: string;
  reclaimableBytes: number;
  protected: boolean;
}
export interface Library {
  id: string;
  name: string;
  roots: string[];
  scannedAt: string;
  files: MediaFile[];
  duplicates: DuplicateGroup[];
  issues: { path: string; message: string }[];
  skipped: number;
}
export interface Progress {
  operation: 'scan' | 'archive';
  phase: string;
  current: number;
  total: number;
  file?: string;
}
export interface ArchiveOptions {
  target: string;
  allowInferred: boolean;
}
export interface PlanItem {
  fileId: string;
  source: string;
  destination: string;
  hash: string;
  size: number;
  mtimeMs: number;
  reuseExisting?: boolean;
  status: 'pending' | 'copied' | 'reused' | 'failed';
  error?: string;
}
export interface DeduplicatedFile {
  fileId: string;
  source: string;
  size: number;
  mtimeMs: number;
  hash: string;
  keeperId: string;
  destination: string;
  reason: string;
}
export interface ArchivePlan {
  id: string;
  libraryId: string;
  target: string;
  createdAt: string;
  items: PlanItem[];
  duplicateCount: number;
  savedBytes: number;
  uncertainCount: number;
  totalBytes: number;
  folders: { path: string; count: number }[];
  deduplicated?: DeduplicatedFile[];
  reuseCount?: number;
  reusedBytes?: number;
  bytesToCopy?: number;
  validationError?: string;
  status: 'ready' | 'running' | 'completed' | 'partial' | 'cancelled';
}
export interface AppState {
  libraries: Library[];
  tasks: ArchivePlan[];
}
export interface ScanOptions {
  roots: string[];
}
export interface WorkerRequest {
  type: 'scan' | 'plan' | 'archive';
  dataDir: string;
  roots?: string[];
  library?: Library;
  options?: ArchiveOptions;
  plan?: ArchivePlan;
}
export interface VaultAPI {
  platform: string;
  state(): Promise<AppState>;
  pickDirectories(multiple?: boolean): Promise<string[]>;
  scan(options: ScanOptions): Promise<Library>;
  cancel(): Promise<void>;
  setDate(libraryId: string, fileIds: string[], date: string): Promise<Library>;
  setKeeper(libraryId: string, groupId: string, keeperId: string): Promise<Library>;
  plan(libraryId: string, options: ArchiveOptions): Promise<ArchivePlan>;
  execute(planId: string): Promise<ArchivePlan>;
  reveal(fileId: string): Promise<void>;
  openFolder(path: string): Promise<void>;
  exportReport(planId: string): Promise<boolean>;
  onProgress(callback: (progress: Progress) => void): () => void;
  thumbnail(fileId: string): string;
  original(fileId: string): string;
}
