// Set only to the operator-qualified, digest-pinned Cloudflare Registry image.
const image = process.env.EDITOR_IMAGE_REFERENCE;
if (!image || !/^registry\.cloudflare\.com\/87b59a40e130c425e35474687ad98a4f\/video-editor-runtime@sha256:[a-f0-9]{64}$/.test(image)) {
  throw new Error('EDITOR_IMAGE_REFERENCE must be a digest-pinned image in the AgenticOS Cloudflare Registry');
}
const container = {
  name: 'video-editor-runtime',
  schedulingPolicy: 'durable-object',
  images: { base: { reference: image } },
};
export default {
  accountId: '87b59a40e130c425e35474687ad98a4f',
  worker: {
    name: 'video-editor-runtime',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-12-06',
    workersDev: false,
    previewUrls: false,
    observability: { enabled: true },
    env: {
      EDITOR_CONTAINER: { type: 'durable-object', worker: 'video-editor-runtime', exportName: 'EditorContainer' },
    },
    exports: { EditorContainer: { type: 'durable-object', storage: 'sqlite', container } },
  },
  containers: [container],
};
