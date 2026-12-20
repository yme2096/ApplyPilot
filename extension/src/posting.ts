// Only allow a public posting. Never send profile data to a search page or tracking link.
export function supportedUrl(value: string | undefined): string | null {
  try {
    const url = new URL(value ?? '');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        /%(?:2f|5c|00)/i.test(url.pathname)) return null;
    const host = url.hostname;
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
      const match = url.pathname.match(/^\/[^/]+\/jobs\/(\d+)(?:\/|$)/);
      if (!match || url.searchParams.getAll('gh_jid').some(id => id !== match[1])) return null;
    } else if (['jobs.lever.co','jobs.ashbyhq.com','jobs.smartrecruiters.com'].includes(host)) {
      if (parts.length < 2 || /^(jobs|search|careers)$/i.test(parts[1])) return null;
    } else if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.myworkdayjobs\.com$/.test(host) ||
               !/\/job\/[^/]+/i.test(url.pathname)) return null;
    url.hash = '';
    url.search = '';
    return url.href;
  } catch { return null; }
}

export function samePostingScope(original: string | undefined, current: string | undefined): boolean {
  const a = supportedUrl(original), b = supportedUrl(current);
  if (!a || !b) return false;
  const canonical = (value: string) => {
    const url = new URL(value);
    if (url.hostname === 'boards.greenhouse.io') url.hostname = 'job-boards.greenhouse.io';
    return url.origin + url.pathname.replace(/\/(apply|application)\/?$/i,'').replace(/\/$/,'');
  };
  const base = canonical(a), candidate = canonical(b);
  return candidate === base || candidate.startsWith(base + '/');
}
