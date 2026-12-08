import { createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StudioApp } from '@hyperframes/studio';
import { ExportDialog } from './export-dialog.jsx';
import '@hyperframes/studio/styles.css';
import './shell.css';

createRoot(document.getElementById('root')).render(createElement(
  StrictMode,
  null,
  createElement(StudioApp),
  globalThis.__VIDEO_STUDIO_EXPORT_ENABLED__ ? createElement(ExportDialog) : null,
));
