import type { ApplicationBundleData } from '../types';

export const CHAT_WORKSPACE_URL = 'http://localhost:5174';

const PUBLIC_JOB_HOSTS = ['greenhouse.io', 'lever.co', 'myworkdayjobs.com', 'ashbyhq.com', 'jobs.smartrecruiters.com'];

/** Keep only a public ATS posting URL. Query strings and fragments may contain tracking or personal data. */
export function safePublicJobUrl(input: string): string | undefined {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined;
    const hostname = url.hostname.toLowerCase();
    if (!PUBLIC_JOB_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))) return undefined;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

export function chatUrlForPublicJob(jobUrl: string): string | undefined {
  const safeUrl = safePublicJobUrl(jobUrl);
  return safeUrl ? `${CHAT_WORKSPACE_URL}/#applypilot-job=${encodeURIComponent(safeUrl)}` : undefined;
}

export function selectableBundles(bundles: ApplicationBundleData[]): ApplicationBundleData[] {
  const submittedJobIds = new Set(bundles
    .filter((bundle) => bundle.status === 'SUBMITTED_BY_CANDIDATE')
    .map((bundle) => bundle.jobId));
  const seenJobIds = new Set<string>();
  return bundles.filter((bundle) => {
    if (!['READY', 'IN_REVIEW'].includes(bundle.status) || submittedJobIds.has(bundle.jobId) || seenJobIds.has(bundle.jobId)) return false;
    seenJobIds.add(bundle.jobId);
    return true;
  });
}

export function matchesBundleResume(bundle: ApplicationBundleData, file: { bundleId?: string; resumeId?: string; version?: number; success?: boolean }): boolean {
  return file.success === true && ['READY', 'IN_REVIEW'].includes(bundle.status) && Boolean(bundle.resumeId) && Number.isInteger(bundle.resumeVersionNumber)
    && file.bundleId === bundle.id && file.resumeId === bundle.resumeId && file.version === bundle.resumeVersionNumber;
}
