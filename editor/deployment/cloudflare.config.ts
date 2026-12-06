// Set only to the operator-qualified, digest-pinned Cloudflare Registry image.
const image = process.env.EDITOR_IMAGE_REFERENCE;
if (!image || !/^registry\.cloudflare\.com\/87b59a40e130c425e35474687ad98a4f\/[a-z0-9][a-z0-9._/-]*@sha256:[a-f0-9]{64}$/.test(image)) {
  throw new Error('EDITOR_IMAGE_REFERENCE must be a digest-pinned image in the AgenticOS Cloudflare Registry');
}
const container = {
  name: 'video-editor-demo',
  schedulingPolicy: 'durable-object',
  images: { base: { reference: image } },
};
export default {
  accountId: '87b59a40e130c425e35474687ad98a4f',
  worker: {
    name: 'video-editor-demo',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-12-06',
    domains: ['video-editor-demo.agenticos.hk'],
    workersDev: false,
    previewUrls: false,
    observability: { enabled: false },
    env: {
      EDITOR_CONTAINER: { type: 'durable-object', worker: 'video-editor-demo', exportName: 'EditorContainer' },
      EDITOR_SERVICE_SECRET: { type: 'secret' },
    },
    exports: { EditorContainer: { type: 'durable-object', storage: 'sqlite', container } },
  },
  containers: [container],
};
