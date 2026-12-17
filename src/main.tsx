import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './ui/App';
import { initApp, installLifecycleHandlers } from './ui/controller';

// Block browser zoom gestures; the galaxy implements its own zoom.
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);
document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false } as AddEventListenerOptions);
createRoot(document.getElementById('root') as HTMLElement).render(<App />);
installLifecycleHandlers();
void initApp();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => undefined);
  });
}
