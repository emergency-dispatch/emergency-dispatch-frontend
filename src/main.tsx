import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { liveMapService } from './services/liveMapService';
import './index.css';
import 'mapbox-gl/dist/mapbox-gl.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Ẩn màn hình loading khởi động: chạy tối thiểu 2s và chờ BE sẵn sàng (tối đa 6s để không treo nếu BE ngủ lâu)
const dismissInitialSplash = () => {
  const splash = document.getElementById('resq-splash');
  if (!splash) return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const minDisplayMs = reducedMotion ? 250 : 2000;
  const maxWaitMs = reducedMotion ? 1500 : 6000;
  const startedAt = (window as { __RESQ_SPLASH_START__?: number }).__RESQ_SPLASH_START__ ?? Date.now();
  const elapsed = Date.now() - startedAt;

  const waitMin = new Promise<void>((resolve) =>
    window.setTimeout(resolve, Math.max(0, minDisplayMs - elapsed))
  );
  const waitBeOrCap = Promise.race([
    liveMapService.getServiceArea().then(() => undefined, () => undefined),
    new Promise<void>((resolve) =>
      window.setTimeout(resolve, Math.max(0, maxWaitMs - elapsed))
    ),
  ]);

  void Promise.all([waitMin, waitBeOrCap]).then(() => {
    splash.classList.add('resq-splash-hide');
    window.setTimeout(() => splash.remove(), reducedMotion ? 160 : 400);
  });
};

requestAnimationFrame(dismissInitialSplash);
