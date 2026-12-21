import React from 'react';
import ReactDOM from 'react-dom/client';
import { installTauriBridgeIfNeeded } from './api/tauriBridge';
import { App } from './App';
import './index.css';

installTauriBridgeIfNeeded();

window.addEventListener('error', (event) => {
  const msg = `${event.message || 'Unknown error'} (${event.filename || 'unknown'}:${event.lineno || 0}:${event.colno || 0})`;
  window.dcsCam?.logError?.('renderer', msg).catch(() => {});
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error
    ? `${event.reason.message} | ${event.reason.stack ?? ''}`
    : String(event.reason);
  window.dcsCam?.logError?.('renderer-promise', reason).catch(() => {});
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
