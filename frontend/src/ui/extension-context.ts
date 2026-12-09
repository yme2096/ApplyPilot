const PUBLIC_JOB_HOSTS = ['greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'ashbyhq.com'];

export function consumeExtensionJobContext(hash: string): string | undefined {
  const prefix = '#applypilot-job=';
  if (!hash.startsWith(prefix)) return undefined;
  try {
    const url = new URL(decodeURIComponent(hash.slice(prefix.length)));
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port
      || !PUBLIC_JOB_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return undefined;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}
