import { DRIVE_API } from './config';
import { currentToken, onToken } from './auth';

function push(sw: ServiceWorker | null | undefined) {
  const token = currentToken();
  if (sw && token) sw.postMessage({ type: 'config', config: { token, api: DRIVE_API } });
}

export async function registerSW(): Promise<void> {
  if (!('serviceWorker' in navigator)) throw new Error('Service workers unsupported');
  const reg = await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js');
  await navigator.serviceWorker.ready;
  // First load: wait until this page is controlled so /stream/ requests are intercepted.
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((res) => navigator.serviceWorker.addEventListener('controllerchange', () => res(), { once: true }));
  }
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'need-config') {
      e.ports[0]?.postMessage({ token: currentToken(), api: DRIVE_API });
    }
  });
  onToken(() => push(navigator.serviceWorker.controller ?? reg.active));
  push(navigator.serviceWorker.controller ?? reg.active);
}
