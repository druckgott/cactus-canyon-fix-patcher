declare const __APP_VERSION__: string;
// from the desktop app's preload; missing in the browser
interface Window {
  ccfp?: { pathOf: (file: File) => string };
}
