import type { ApplicationBundleData } from '../types';
import { supportedUrl } from '../posting';

export const CHAT_WORKSPACE_URL = 'http://localhost:5174';

/** Keep only a public ATS posting URL. Query strings and fragments may contain tracking or personal data. */
export function safePublicJobUrl(input: string): string | undefined {
  return supportedUrl(input) ?? undefined;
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
