// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {api} from '../api';
import RecommendationDashboard from './RecommendationDashboard';
vi.mock('../api',()=>({api:{get:vi.fn(),post:vi.fn()}}));
const item={job:{title:'Java Backend Engineer',company:'Example Board',location:'Bengaluru, India',
  description:'Requirements: Java and SQL',applicationUrl:'https://example.org/job/1',sourceUrl:'https://example.org',
  postedAt:'2026-12-01',tags:[]},match:{matchingRequirements:['Java'],missingRequirements:['SQL'],partialMatches:[],
  eligibilityStatus:'UNKNOWN',eligibilityReasons:['Confirm graduation date'],score:50},
  score:{value:62,components:{'Required skills (45)':23},explanations:['Evidence coverage']},
  eligibility:'UNKNOWN',verifiedAt:'2026-12-02'};
describe('Personal recommendations',()=>{
  beforeEach(()=>{vi.resetAllMocks();vi.mocked(api.get).mockImplementation(async (path:string)=>
    ({data:path==='/recommendations'?{status:'READY',categories:['java-backend'],items:[item]}:[]}) as any);});
  afterEach(cleanup);
  it('shows actual evidence and opens the official posting details',async()=>{
    render(<RecommendationDashboard/>);
    expect(await screen.findByText('Java Backend Engineer')).toBeTruthy();
    expect(screen.getByText(/Missing skills/).parentElement?.textContent).toContain('SQL');
    fireEvent.click(screen.getByRole('button',{name:'View details'}));
    expect(screen.getByRole('dialog').textContent).toContain('Confirm graduation date');
    expect(screen.getByRole('link',{name:'Open official application'}).getAttribute('href')).toBe(item.job.applicationUrl);
  });
  it('filters results and saves only on request',async()=>{
    render(<RecommendationDashboard/>);
    await screen.findByText('Java Backend Engineer');
    fireEvent.change(screen.getByLabelText('Min score'),{target:{value:'80'}});
    expect(screen.queryByText('Java Backend Engineer')).toBeNull();
    fireEvent.change(screen.getByLabelText('Min score'),{target:{value:'0'}});
    vi.mocked(api.post).mockResolvedValue({data:{}} as any);
    fireEvent.click(screen.getByRole('button',{name:'Save job'}));
    await waitFor(()=>expect(api.post).toHaveBeenCalledWith('/jobs',expect.objectContaining({jobUrl:item.job.applicationUrl})));
  });
  it('shows source failures without claiming a successful refresh',async()=>{
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    render(<RecommendationDashboard/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
