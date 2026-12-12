import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';

import '@study/ui/styles.css';
import './styles.css';
import { App } from './app/app';
import { initializeAppearance } from './lib/appearance';

const restoreAppearance = initializeAppearance(document);

import.meta.hot?.dispose(restoreAppearance);

// The worker build keeps its files in a service worker cache, so it also starts offline.
if (import.meta.env.MODE === 'worker' && import.meta.env.PROD)
  navigator.serviceWorker?.register(`${import.meta.env.BASE_URL}sw.js`).catch(reportError);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
