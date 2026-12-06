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
  define: { __STUDIO_VERSION__: JSON.stringify('video-studio') },
  plugins: [{
    name: 'video-editor-shell',
    enforce: 'pre',
    transform(source, id) {
      const module = normalizePath(id);
      if (module.endsWith('/@hyperframes/player/dist/hyperframes-player.js')) {
        return { code: replaceOnce(source, '"HyperFrames Composition"', '"Composition preview"'), map: null };
      }
      if (module !== studioModule) return;
      // Keep the editor intact. Adapt only the pinned launch and product shell.
      source = replaceOnce(source, 'jsx224(HyperframesLogo, {})', 'jsx224("strong", { children: "Video Studio" })');
      source = replaceOnce(source, 'className: "text-step-12 font-medium text-text-1", children: projectId', 'className: "text-step-12 font-medium text-text-1", children: globalThis.__VIDEO_STUDIO_PROJECT_TITLE__');
      source = replaceOnce(source, '/* @__PURE__ */ jsx224(OpenInDesktopButton, {}),', '');
      source = replaceOnce(source, '/* @__PURE__ */ jsx98(OpenInDesktopButton, { placement: "storyboard" })', 'null');
      source = replaceOnce(source, '/* @__PURE__ */ jsx224(QuickShare, { beforeShare }),', '');
      source = replaceOnce(source, '/* @__PURE__ */ jsx128(StudioAgentTools, {}),', '');
      source = replaceOnce(source, 'children: /* @__PURE__ */ jsx211(StudioFeedbackCard, {})', 'children: null');
      // Video export in this host is not provisioned. Do not offer a cloud substitute.
      source = replaceOnce(source, 'label: ffmpegMissing ? "FFmpeg is not installed. Opens the Renders panel with the install command."', 'label: ffmpegMissing ? "Export is not available in this editor."');
      source = replaceOnce(source, '"data-testid": "header-export",\n              disabled: isRendering,', '"data-testid": "header-export",\n              disabled: true,');
      return { code: source, map: null };
    },
  }],
});
