import { useEffect, useRef, useState } from 'react';

async function readJob(path, init) {
  const response = await globalThis.__VIDEO_STUDIO_FETCH__(path, init);
  const job = await response.json().catch(() => null);
  if (!response.ok) throw new Error(job?.error ?? 'The editor session is unavailable. Reopen the project and try again.');
  if (!/^[a-f0-9]{48}$/.test(job?.id) || !['rendering', 'complete', 'failed'].includes(job.status)) {
    throw new Error('The editor returned an invalid export status.');
  }
  return job;
}

export function ExportDialog() {
  const dialog = useRef(null);
  const operation = useRef(null);
  const [message, setMessage] = useState('');
  const [download, setDownload] = useState(null);

  useEffect(() => {
    const start = async (project) => {
      if (!/^[a-f0-9]{48}$/.test(project) || dialog.current.open) return;
      const controller = new AbortController();
      operation.current = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(205_000)]);
      const path = `/api/projects/${project}/export`;
      setDownload(null);
      setMessage('Rendering the saved revision…');
      dialog.current.showModal();
      try {
        const job = await readJob(path, { method: 'POST', signal });
        const receipt = `${path}/${job.id}`;
        let current = job;
        while (current.status === 'rendering') {
          await new Promise((resolve) => setTimeout(resolve, 1_000));
          signal.throwIfAborted();
          current = await readJob(receipt, { signal });
        }
        if (current.status === 'failed') throw new Error(current.error);
        setMessage('Your MP4 is ready.');
        setDownload(`${receipt}/download`);
      } catch (error) {
        if (!controller.signal.aborted) setMessage(signal.aborted ? 'Export timed out. Reopen the export to check its status.' : error.message);
      }
    };
    globalThis.__VIDEO_STUDIO_START_EXPORT__ = start;
    return () => {
      operation.current?.abort();
      delete globalThis.__VIDEO_STUDIO_START_EXPORT__;
    };
  }, []);

  return (
    <dialog ref={dialog} className="export-dialog" aria-labelledby="export-title" onClose={() => operation.current?.abort()}>
      <h2 id="export-title">Export MP4</h2>
      <p role="status">{message}</p>
      <div className="export-dialog-actions">
        {download && <button type="button" onClick={() => void globalThis.__VIDEO_STUDIO_DOWNLOAD__(download)}>Download MP4</button>}
        <button type="button" onClick={() => dialog.current.close()}>Close</button>
      </div>
    </dialog>
  );
}
