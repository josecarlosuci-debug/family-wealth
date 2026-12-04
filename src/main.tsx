import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Web instalada (https): funciona sin conexión y pide al navegador que no borre los datos.
if (location.protocol === 'https:') {
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js'); });
  void navigator.storage?.persist?.();
}
