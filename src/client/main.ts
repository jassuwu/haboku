import { startApp } from './app/app.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#ink')!;
const root = document.querySelector<HTMLElement>('#ui') ?? document.body;
const wait = document.querySelector<HTMLElement>('#wait');
try {
  (window as unknown as { haboku: unknown }).haboku = startApp(canvas, root);
  wait?.remove();
} catch (err) {
  if (wait) {
    wait.textContent = document.createElement('canvas').getContext('webgl2')
      ? 'Haboku could not start. Reload the page to try again.'
      : 'Haboku needs WebGL 2 to paint. Update this browser, or turn on hardware acceleration in its settings.';
  }
  throw err;
}
