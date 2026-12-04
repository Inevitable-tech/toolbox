export function xPostId(hostname: string, pathname: string) {
  if (!/^(?:www\.|mobile\.)?(?:x|twitter)\.com$/i.test(hostname)) return null;
  return /^\/(?:[\w]+|i\/web)\/status\/(\d{1,20})(?:\/(?:photo|video)\/\d+)?\/?$/i.exec(pathname)?.[1] ?? null;
}
