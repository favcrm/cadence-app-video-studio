import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const runner = fileURLToPath(new URL('./render-mp4.mjs', import.meta.url));
const response = (message, status) => Response.json({ error: message }, { status });

export async function renderMp4(source, output, signal) {
  await run(process.execPath, [runner, source, output], { signal, timeout: 190_000 });
}

// One active encoder per workspace process. Inputs and outputs are outside the
// editor's mutable tree and live only for the authenticated editor session.
export function createExportJobs(render) {
  let active = false;
  const remove = async (session) => {
    const job = session.exportJob;
    if (!job) return;
    session.exportJob = undefined;
    job.abort.abort();
    await job.finished;
    await rm(job.root, { recursive: true, force: true });
  };
  const state = (job, status = 200) => Response.json({
    id: job.id, revision: job.revision, status: job.status,
    ...(job.status === 'failed' ? { error: 'Could not render this saved revision.' } : {}),
  }, { status });
  return {
    remove,
    async start(session, revision, materialize) {
      const previous = session.exportJob;
      if (previous?.revision === revision && previous.status !== 'failed') return state(previous, 202);
      if (active) return response('Another export is in progress. Try again when it finishes.', 409);
      active = true;
      let root;
      try {
        await remove(session);
        root = await mkdtemp(join(session.root, 'export-'));
        const input = join(root, 'input');
        await mkdir(input);
        await materialize(input);
        const job = {
          id: randomBytes(24).toString('hex'), revision, root, output: join(root, 'video.mp4'),
          abort: new AbortController(), status: 'rendering',
        };
        session.exportJob = job;
        job.finished = (async () => {
          try {
            await render(input, job.output, job.abort.signal);
            const file = await stat(job.output);
            if (!file.isFile() || !file.size) throw new Error('Missing MP4');
            job.size = file.size;
            job.status = 'complete';
          } catch {
            job.status = 'failed';
            await rm(job.output, { force: true });
          } finally {
            active = false;
            await rm(input, { recursive: true, force: true });
          }
        })();
        return state(job, 202);
      } catch {
        active = false;
        if (root) await rm(root, { recursive: true, force: true });
        return response('Could not read the saved revision.', 502);
      }
    },
    async read(session, id, download) {
      const job = session.exportJob;
      if (!job || job.id !== id) return response('Export not found. Start a new export.', 404);
      if (!download) return state(job);
      if (job.status !== 'complete') return response('The MP4 is not ready.', 409);
      const file = await open(job.output, 'r');
      return new Response(Readable.toWeb(file.createReadStream()), { headers: {
        'Content-Type': 'video/mp4', 'Content-Length': String(job.size),
        'Content-Disposition': 'attachment; filename="video.mp4"',
      } });
    },
  };
}
