import { createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StudioApp } from '@hyperframes/studio';
import '@hyperframes/studio/styles.css';
import './shell.css';

createRoot(document.getElementById('root')).render(createElement(StrictMode, null, createElement(StudioApp)));
