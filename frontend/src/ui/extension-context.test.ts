import { describe, expect, it } from 'vitest';
import { consumeExtensionJobContext } from './extension-context';

describe('extension job handoff', () => {
  it('accepts a supported public ATS URL and removes query and fragment data', () => {
    expect(consumeExtensionJobContext('#applypilot-job=https%3A%2F%2Fboards.greenhouse.io%2Facme%2Fjobs%2F42%3Femail%3Dprivate%2540example.com%23apply'))
      .toBe('https://boards.greenhouse.io/acme/jobs/42');
  });

  it('rejects malformed, non-HTTPS, and unsupported job links', () => {
    expect(consumeExtensionJobContext('#applypilot-job=%not-a-url')).toBeUndefined();
    expect(consumeExtensionJobContext('#applypilot-job=http%3A%2F%2Fjobs.lever.co%2Facme%2F42')).toBeUndefined();
    expect(consumeExtensionJobContext('#applypilot-job=https%3A%2F%2Fevil.example%2Fjobs%2F42')).toBeUndefined();
    expect(consumeExtensionJobContext('#applypilot-job=https%3A%2F%2Fjobs.lever.co%3A8443%2Facme%2F42')).toBeUndefined();
    expect(consumeExtensionJobContext('#other=none')).toBeUndefined();
  });
});
