 // @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MaintenanceDashboard from './MaintenanceDashboard';
import { api } from '../api';
vi.mock('../api',()=>({api:{get:vi.fn(),post:vi.fn()}}));
const status={backend:'UP',database:'UP',mode:'OVERNIGHT',resourcesNormal:true,ai:'DISABLED',
  settings:{mode:'AUTOPILOT',enabled:false},tasks:[{type:'PREPARE',status:'FAILED',count:1}],
  failedTasks:[{id:'task-1',task_type:'PREPARE',status:'FAILED',last_error_code:'TASK_FAILED'}],
  lastTick:null,lastPrepared:null,lastDiscovery:null,contacts:[],publicFeed:[],imports:[],
  documentBytes:1024,documentLimitBytes:33554432};
describe('maintenance dashboard',()=>{
  beforeEach(()=>{vi.resetAllMocks();vi.mocked(api.get).mockResolvedValue({data:status} as any);
    vi.mocked(api.post).mockResolvedValue({data:{status:'QUEUED'}} as any);});
  afterEach(cleanup);
  it('shows honest unavailable and unreported states and retries only failed preparation',async()=>{
    const user=userEvent.setup();render(<MaintenanceDashboard/>);
    expect(await screen.findByText('DISABLED')).toBeTruthy();
    expect(screen.getAllByText('Not recorded').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button',{name:'Retry preparation'}));
    expect(api.post).toHaveBeenCalledWith('/system/retry/task-1');
    expect(await screen.findByRole('status')).toBeTruthy();
  });
  it('offers a recovery action when status cannot load',async()=>{
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    render(<MaintenanceDashboard/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button',{name:'Refresh status'})).toBeTruthy();
  });
});
