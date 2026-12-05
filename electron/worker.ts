import { parentPort, workerData } from 'node:worker_threads';
import type { WorkerRequest, Progress } from '../shared/types';
import { scanLibrary } from './core/scanner';
import { createPlan, executePlan } from './core/archive';
import { errorMessage } from './core/files';

const input = workerData as WorkerRequest;
const controller = new AbortController();
parentPort?.on('message', (message) => {
  if (message === 'cancel') controller.abort();
});
const progress = (value: Progress) => parentPort?.postMessage({ progress: value });
async function run() {
  if (input.type === 'scan') return scanLibrary(input.roots!, progress, controller.signal);
  if (input.type === 'plan') return createPlan(input.library!, input.options!, controller.signal);
  return executePlan(input.plan!, input.dataDir, progress, controller.signal);
}
run()
  .then((result) => parentPort?.postMessage({ result }))
  .catch((error) => parentPort?.postMessage({ error: errorMessage(error) }))
  .finally(() => parentPort?.close());
