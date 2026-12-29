import {useEffect,useState} from 'react';
import {LayoutDashboard,Target,Search,FileSearch,Files,Bookmark,BriefcaseBusiness,MessageSquare,Settings,Sun,Moon,LogOut,PanelLeftClose,PanelLeftOpen} from 'lucide-react';
import {api} from '../api';
import RecommendationDashboard from './RecommendationDashboard';
import ResumeAnalyzer from './ResumeAnalyzer';
import SavedJobs from './SavedJobs';
import ApplicationsDashboard from './ApplicationsDashboard';
import ApplicationBundles from './ApplicationBundles';
import ChatWorkspace from './ChatWorkspace';
import ProfileRecords from './ProfileRecords';
import CertificationVault from './CertificationVault';
import DeleteAccount from './DeleteAccount';
import DiscoveryDiagnostics from './DiscoveryDiagnostics';
import './product.css';

const pages=[
  ['Overview',LayoutDashboard],['Recommended Jobs',Target],['Explore Jobs',Search],
  ['Resume Analyzer',FileSearch],['Resume Vault',Files],['Saved Jobs',Bookmark],
  ['Applications',BriefcaseBusiness],['AI Assistant',MessageSquare],['Settings',Settings]
] as const;
type Page=typeof pages[number][0];

export default function ProductWorkspace({onSignout,guest=false}:{onSignout:()=>void;guest?:boolean}) {
  const [page,setPage]=useState<Page>('Overview');
  const [theme,setTheme]=useState<'light'|'dark'>(()=>localStorage.getItem('applypilot-theme')==='dark'?'dark':'light');
  const [mobile,setMobile]=useState(false); const [tab,setTab]=useState<'tracking'|'bundles'>('tracking');
  const [collapsed,setCollapsed]=useState(()=>localStorage.getItem('applypilot-sidebar')==='collapsed');
  const [targetJob,setTargetJob]=useState<{title:string;company:string|null;description:string|null}|null>(null);
  const [stats,setStats]=useState<{saved:number;applications:number;resumes:number}|null>(null);
  const [statsError,setStatsError]=useState(false);
  useEffect(()=>{localStorage.setItem('applypilot-theme',theme);document.documentElement.dataset.applypilotTheme=theme;},[theme]);
  useEffect(()=>{if(page!=='Overview')return;let live=true;
    void Promise.all([api.get('/jobs'),api.get('/applications'),api.get('/resumes')]).then(([j,a,r])=>{
      if(live){setStats({saved:j.data.length,applications:a.data.length,resumes:r.data.length});setStatsError(false);}
    }).catch(()=>{if(live)setStatsError(true);});return()=>{live=false;};
  },[page]);
  const navigate=(name:string)=>{const found=pages.find(([n])=>n===name);if(found){setTargetJob(null);setPage(found[0]);setMobile(false);}};
  return <div className={'product-shell '+(collapsed?'sidebar-collapsed':'')}>
    <aside className={'product-sidebar '+(mobile?'mobile-open':'')}>
      <div className="product-brand"><span>✦</span><b>ApplyPilot</b></div>
      <nav aria-label="Main navigation">{pages.filter(([name])=>!guest||name!=='Settings').map(([name,Icon])=><button key={name} title={name} aria-label={name} className={page===name?'active':''}
        aria-current={page===name?'page':undefined} onClick={()=>navigate(name)}><Icon size={18}/>{name}</button>)}</nav>
      <div className="product-sidebar-bottom">{guest&&<span>Fictional demo account</span>}
        <button aria-label={theme==='light'?'Dark theme':'Light theme'} title="Change theme" onClick={()=>setTheme(t=>t==='light'?'dark':'light')}>{theme==='light'?<Moon size={17}/>:<Sun size={17}/>} <span>{theme==='light'?'Dark':'Light'} theme</span></button>
        <button aria-label="Sign out" title="Sign out" onClick={onSignout}><LogOut size={17}/> <span>Sign out</span></button></div>
    </aside>
    <div className="product-main">
      <header className="product-topbar"><button className="product-menu" aria-expanded={mobile} onClick={()=>setMobile(!mobile)}>Menu</button>
        <button className="sidebar-toggle" aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} onClick={()=>{setCollapsed(!collapsed);localStorage.setItem('applypilot-sidebar',collapsed?'expanded':'collapsed');}}>{collapsed?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button>
        <span><b>{page}</b></span>{guest&&<small>Demo</small>}</header>
      <main className={'product-content '+(page==='AI Assistant'?'product-chat':'')} key={page}>
        {page==='Overview'&&<>
          <header className="product-heading"><div><h1>Overview</h1></div></header>
          {stats&&<div className="product-stats">{[['Saved jobs',stats.saved,'Saved Jobs'],['Applications',stats.applications,'Applications'],['Resumes',stats.resumes,'Resume Vault']].map(([name,count,dest])=>
            <button key={String(name)} onClick={()=>navigate(String(dest))}><strong>{count}</strong><span>{name}</span></button>)}</div>}
          {statsError&&<p role="alert">Workspace counts are temporarily unavailable.</p>}
          <RecommendationDashboard embedded onNavigate={navigate}/>
        </>}
        {page==='Recommended Jobs'&&<RecommendationDashboard onNavigate={navigate}/>}
        {page==='Explore Jobs'&&<RecommendationDashboard explore onNavigate={navigate}/>}
        {page==='Resume Analyzer'&&<ResumeAnalyzer guest={guest}/>}
        {page==='Resume Vault'&&<ResumeAnalyzer vault guest={guest} targetJob={targetJob}/>}
        {page==='Saved Jobs'&&<><h1>Saved Jobs</h1><SavedJobs onPrepareBundle={()=>{setTab('bundles');navigate('Applications');}}
          onTailorJob={job=>{setTargetJob(job);setPage('Resume Vault');setMobile(false);}}/></>}
        {page==='Applications'&&<><h1>Applications</h1><div className="product-tabs"><button className={'button '+(tab==='tracking'?'dark':'outline')} aria-pressed={tab==='tracking'} onClick={()=>setTab('tracking')}>Application tracking</button>
          <button className={'button '+(tab==='bundles'?'dark':'outline')} aria-pressed={tab==='bundles'} onClick={()=>setTab('bundles')}>Preparation bundles</button></div>
          {tab==='tracking'?<ApplicationsDashboard guest={guest}/>:<ApplicationBundles/>}</>}
        {page==='AI Assistant'&&<div className="chat-only-shell chat-embed"><ChatWorkspace/></div>}
        {page==='Settings'&&<><h1>Settings</h1><div className="settings-sections">
          <details><summary>Profile records</summary><ProfileRecords/></details>
          <details><summary>Certifications</summary><CertificationVault/></details>
          <details><summary>Service information</summary><DiscoveryDiagnostics/></details>
          <details><summary>Account management</summary><DeleteAccount onDeleted={onSignout}/></details>
        </div></>}
      </main>
    </div>
  </div>;
}
