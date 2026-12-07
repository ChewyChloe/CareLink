import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
// Fonts are served from this site, not Google, so opening the app tells no third party who is using it.
import '@fontsource/huninn/400.css';
import '@fontsource-variable/material-symbols-outlined/fill.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
