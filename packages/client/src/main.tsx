import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';

import '@study/ui/styles.css';
import './styles.css';
import backend from 'study:backend';

import { App } from './app/app';
import { connectBackend } from './lib/api/index.ts';
import { initializeAppearance } from './lib/appearance';

connectBackend(backend);

const restoreAppearance = initializeAppearance(document);

import.meta.hot?.dispose(restoreAppearance);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
