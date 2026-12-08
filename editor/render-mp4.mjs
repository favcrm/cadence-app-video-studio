import { createRenderJob, executeRenderJob } from '@hyperframes/producer';

const [project, output] = process.argv.slice(2);
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
const job = createRenderJob({
  fps: 30,
  quality: 'standard',
  format: 'mp4',
  workers: 1,
  maxRenderMs: 180_000,
  allowOutsideProjectAssets: false,
  includeOutsideScripts: false,
});
await executeRenderJob(job, project, output, undefined, AbortSignal.any([stop.signal, AbortSignal.timeout(180_000)]));
if (job.status !== 'complete') process.exitCode = 1;
