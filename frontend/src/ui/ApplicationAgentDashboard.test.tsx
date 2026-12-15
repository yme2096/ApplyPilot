// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ApplicationAgentDashboard from './ApplicationAgentDashboard';
import { api } from '../api';

vi.mock('../api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const put = vi.mocked(api.put);
const settings = {
  userId: 'synthetic-user', mode: 'MANUAL', enabled: false, discoveryEnabled: false,
  autoSubmissionEnabled: false, dailyApplicationLimit: 0, searchQuery: 'java internship',
  targetRoles: ['backend engineer'], targetLocations: [], graduationYear: 2028,
  internshipsOnly: true, discoveryIntervalMinutes: 720,
  globalAutopilotEnabled: false, realSubmissionEnabled: false,
};

describe('Application agent controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockImplementation(async path => ({ data: path === '/agent/settings' ? settings : path === '/jobs' ? [{id:'job-1',title:'Java Developer Intern'}] : path === '/resumes' ? [{id:'resume-1',filename:'synthetic.pdf'}] : [] }) as any);
    post.mockResolvedValue({ data: { taskId: 'task-1', status: 'QUEUED' } } as any);
    put.mockResolvedValue({ data: settings } as any);
  });
  afterEach(cleanup);

  it('shows that unattended work and employer submission are disabled by default', async () => {
    render(<ApplicationAgentDashboard/>);
    expect(await screen.findByText(/Autopilot is disabled until safety and overnight tests pass/)).toBeTruthy();
    expect(screen.getByText(/Automatic employer submission is disabled/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: /Submit application/ })).toBeNull();
  });

  it('saves candidate target preferences without enabling submissions', async () => {
    const user = userEvent.setup();
    render(<ApplicationAgentDashboard/>);
    await user.click(await screen.findByRole('button', { name: 'Save preferences' }));
    expect(put).toHaveBeenCalledWith('/agent/settings', expect.objectContaining({
      mode: 'MANUAL', enabled: false, autoSubmissionEnabled: false, graduationYear: 2028,
    }));
    expect(await screen.findByText(/Preferences saved/)).toBeTruthy();
  });

  it('queues public discovery only after an explicit user action', async () => {
    const user = userEvent.setup();
    render(<ApplicationAgentDashboard/>);
    await user.click(await screen.findByRole('button', { name: /Discover jobs now/ }));
    expect(post).toHaveBeenCalledWith('/agent/tasks/discover');
    expect(await screen.findByText(/A discovery task was queued/)).toBeTruthy();
  });

  it('queues preparation only after selecting an owned job, resume and exact version', async () => {
    const user = userEvent.setup();
    get.mockImplementation(async path => ({ data: path === '/agent/settings' ? settings : path === '/jobs' ? [{id:'job-1',title:'Java Developer Intern'}] : path === '/resumes' ? [{id:'resume-1',filename:'synthetic.pdf'}] : path === '/resumes/resume-1/versions' ? [{version:3}] : [] }) as any);
    render(<ApplicationAgentDashboard/>);
    await user.selectOptions(await screen.findByLabelText('Saved job'), 'job-1');
    await user.selectOptions(screen.getByLabelText('Source resume'), 'resume-1');
    await user.click(await screen.findByRole('button', {name:'Queue preparation'}));
    expect(post).toHaveBeenCalledWith('/agent/tasks/prepare', expect.objectContaining({jobId:'job-1',resumeId:'resume-1',resumeVersion:3}));
    expect(await screen.findByText(/result stays DRAFT/)).toBeTruthy();
  });
});
