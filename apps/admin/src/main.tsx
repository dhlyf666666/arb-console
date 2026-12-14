import React from 'react';
import ReactDOM from 'react-dom/client';
import { I18nProvider } from '@arb/web-core';
import '@arb/web-core/apple-hig.css';
import './strategy.css';
import { App } from './App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount container');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
