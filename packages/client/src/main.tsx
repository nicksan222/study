import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';

import '@study/ui/styles.css';
import './styles.css';
import backend from 'study:backend';

import { App } from './app/app';
import { backendSignInReturn, connectBackend } from './lib/api/backend.ts';
import { initializeAppearance } from './lib/appearance';
import { watchWebInstall } from './lib/web-install.ts';

connectBackend(backend);

// Only an app that runs its own server in the page is worth installing.
const stopWatching = backendSignInReturn() === 'page' ? watchWebInstall() : undefined;

const restoreAppearance = initializeAppearance(document);

import.meta.hot?.dispose(() => {
  stopWatching?.();
  restoreAppearance();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
