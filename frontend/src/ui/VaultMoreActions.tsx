import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import ActionIcon from './ActionIcon';

type Action='history'|'tailor'|'rename'|'delete';
const actions:{value:Action;label:string;icon:'History'|'Tailor'|'Rename'|'Delete'}[]=[
  {value:'history',label:'Version history',icon:'History'},
  {value:'tailor',label:'Tailor',icon:'Tailor'},
  {value:'rename',label:'Rename',icon:'Rename'},
  {value:'delete',label:'Delete',icon:'Delete'}
];

export default function VaultMoreActions({filename,disabled,onAction}:{filename:string;disabled:boolean;onAction:(action:Action)=>void}){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 const menu=useRef<HTMLDivElement>(null);
 const id=useId();
 useEffect(()=>{
  if(!open)return;
  menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
  const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
  document.addEventListener('pointerdown',outside);
  return()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const keys=(e:KeyboardEvent<HTMLDivElement>)=>{
  if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus();return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();
  const items=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button')??[]);
  const current=items.indexOf(document.activeElement as HTMLButtonElement);
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:
    (current+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
  items[next]?.focus();
 };
 return <div className="vault-more" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}} onKeyDown={keys}>
  <button ref={trigger} type="button" className="button outline icon-only" aria-label={`More actions for ${filename}`}
   aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} disabled={disabled}
   onClick={()=>setOpen(v=>!v)} onKeyDown={e=>{if(!open&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();setOpen(true);}}}>
   <ActionIcon name="More"/>
  </button>
  {open&&<div className="vault-menu" id={id} ref={menu} role="menu" aria-label={`Actions for ${filename}`}>
   {actions.map(action=><button type="button" role="menuitem" key={action.value} className={action.value==='delete'?'danger-action':''}
    onClick={()=>{setOpen(false);trigger.current?.focus();onAction(action.value);}}>
    <ActionIcon name={action.icon}/>{action.label}
   </button>)}
  </div>}
 </div>;
}
