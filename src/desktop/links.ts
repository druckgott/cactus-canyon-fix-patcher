// Only web pages leave the app (to the browser); file:, smb:, javascript: and the like never reach the system.
export const isWebLink = (url: string) => ['https:', 'http:'].includes(URL.parse(url)?.protocol ?? '');

// Same origin, not just the same beginning (http://localhost:1@evil.example starts alike).
export function isOwnPage(url: string, own: string): boolean {
  const origin = URL.parse(url)?.origin;
  return !!origin && origin !== 'null' && origin === URL.parse(own)?.origin;
}
