import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';

const studioModule = normalizePath(fileURLToPath(import.meta.resolve('@hyperframes/studio')));

function replaceOnce(source, before, after) {
  const start = source.indexOf(before);
  if (start < 0 || source.indexOf(before, start + before.length) >= 0) {
    throw new Error(`Pinned editor package changed: ${before}`);
  }
  return source.slice(0, start) + after + source.slice(start + before.length);
}

export default defineConfig({
  base: './',
  build: { rollupOptions: { output: { entryFileNames: 'assets/[hash].js', chunkFileNames: 'assets/[hash].js', assetFileNames: 'assets/[hash][extname]' } } },
  define: { __STUDIO_VERSION__: JSON.stringify('video-studio') },
  plugins: [{
    name: 'video-editor-shell',
    enforce: 'pre',
    transform(source, id) {
      const module = normalizePath(id);
      if (module.endsWith('/@hyperframes/player/dist/hyperframes-player.js')) {
        return { code: replaceOnce(source, '"HyperFrames Composition"', '"Composition preview"'), map: null };
      }
      if (module.startsWith(studioModule.slice(0, studioModule.lastIndexOf('/') + 1)) &&
          source.includes('function studioApiFetch(input, init) {')) {
        source = replaceOnce(source,
          'return globalThis.fetch(input, { ...init, credentials: studioApiCredentials() });',
          'return globalThis.__VIDEO_STUDIO_FETCH__ ? globalThis.__VIDEO_STUDIO_FETCH__(input, init) : globalThis.fetch(input, { ...init, credentials: studioApiCredentials() });');
        source = replaceOnce(source,
          'return `/api/projects/${encodeProjectId(projectId)}${normalizedSuffix}`;',
          'return `${globalThis.__VIDEO_STUDIO_PREFIX__ ?? ""}/api/projects/${encodeProjectId(projectId)}${normalizedSuffix}`;');
        return { code: source, map: null };
      }
      if (module.startsWith(studioModule.slice(0, studioModule.lastIndexOf('/') + 1)) && source.includes('var PREVIEW_PATH = ')) {
        source = replaceOnce(source,
          'var PREVIEW_PATH = /^(\\/api\\/projects\\/[^/?#]+)\\/preview',
          'var PREVIEW_PATH = /^((?:\\/api\\/video-editor\\/runtime\\/[a-f0-9]{48})?\\/api\\/projects\\/[^/?#]+)\\/preview');
        return { code: source, map: null };
      }
      if (module !== studioModule) return;
      // Keep the editor intact. Adapt only the pinned launch and product shell.
      source = replaceOnce(source, 'jsx224(HyperframesLogo, {})', 'jsx224("strong", { children: "Video Studio" })');
      source = replaceOnce(source, 'className: "text-step-12 font-medium text-text-1", children: projectId', 'className: "text-step-12 font-medium text-text-1", children: "Video Studio"');
      // Hosted projects are revision-fenced and do not expose the local file watcher.
      source = replaceOnce(source, 'function sseFileChangeChannel(onDelivery, onReconnect) {',
        'function sseFileChangeChannel(onDelivery, onReconnect) {\n  if (globalThis.__VIDEO_STUDIO_PREFIX__) return () => {};');
      source = replaceOnce(source, '/* @__PURE__ */ jsx224(OpenInDesktopButton, {}),', '');
      source = replaceOnce(source, '/* @__PURE__ */ jsx98(OpenInDesktopButton, { placement: "storyboard" })', 'null');
      source = replaceOnce(source, '/* @__PURE__ */ jsx224(QuickShare, { beforeShare }),', '');
      source = replaceOnce(source, '/* @__PURE__ */ jsx128(StudioAgentTools, {}),', '');
      source = replaceOnce(source, 'children: /* @__PURE__ */ jsx211(StudioFeedbackCard, {})', 'children: null');
      source = replaceOnce(source, '"HyperFrame Lint Results"', '"Composition lint results"');
      source = replaceOnce(source, 'label: ffmpegMissing ? "FFmpeg is not installed. Opens the Renders panel with the install command."', 'label: globalThis.__VIDEO_STUDIO_EXPORT_ENABLED__ ? "Export the saved revision as MP4" : ffmpegMissing ? "Export is not available in this editor."');
      source = replaceOnce(source, '"data-testid": "header-export",\n              disabled: isRendering,', '"data-testid": "header-export",\n              disabled: !globalThis.__VIDEO_STUDIO_EXPORT_ENABLED__,');
      source = replaceOnce(source, 'if (isRendering) return;\n                setRightPanelTab("renders");', 'if (globalThis.__VIDEO_STUDIO_EXPORT_ENABLED__) { onExport?.(); return; }\n                if (isRendering) return;\n                setRightPanelTab("renders");');
      source = replaceOnce(source, 'then(() => renderQueue.startRender(void 0))', 'then(() => globalThis.__VIDEO_STUDIO_START_EXPORT__?.(projectId))');
      return { code: source, map: null };
    },
  }],
});
