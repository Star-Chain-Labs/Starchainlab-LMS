'use client';
import {useCallback,useEffect,useState} from 'react';
import {inr} from '../lib/store';
import {toast} from '../lib/toast';
import {PageHead,Empty,DataTable,Tr,Td,Badge,Avatar} from './ui';

const when=a=>a?new Date(a).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';

export default function Trash({crm}){
 const [tab,setTab]=useState('leads'),[data,setData]=useState(null),[bz,setBz]=useState('');
 const ld=useCallback(async()=>{try{setData(await crm.api('/trash'))}catch(e){toast.error(e.msg||'Failed to load trash')}},[]);
 useEffect(()=>{ld()},[ld]);

 const act=async(type,id,action)=>{
  setBz(type+'_'+id);
  try{
   await crm.api('/trash',{method:'POST',body:{type,id,action}});
   toast.success(action==='restore'?'Restored successfully':'Permanently deleted');
   if(type==='lead'&&action==='restore')crm.refresh?.();
   await ld();
  }catch(e){toast.error(e.msg||'Action failed')}
  setBz('');
 };

 const leads=data?.leads||[],wa=data?.whatsapp||[];

 return <>
  <PageHead title="Trash" count={leads.length+wa.length}/>
  <div className="d-flex gap-2 mb-3">
   <button type="button" className={'btn btn-sm '+(tab==='leads'?'btn-primary':'btn-outline-light text-dark')} onClick={()=>setTab('leads')}>Deleted Leads ({leads.length})</button>
   <button type="button" className={'btn btn-sm '+(tab==='wa'?'btn-primary':'btn-outline-light text-dark')} onClick={()=>setTab('wa')}>WhatsApp ({wa.length})</button>
  </div>
  {!data?<div className="center"><div className="spin"/></div>
  :tab==='leads'?(leads.length?<DataTable head={['Lead','Phone','Stage','Value','Deleted At','Action']}>{leads.map(l=><Tr key={l.id}>
    <Td><span className="d-flex align-items-center"><Avatar n={l.name}/><span><b>{l.name}</b><br/><small className="text-muted">{l.ownerName}</small></span></span></Td>
    <Td>{l.phone}</Td>
    <Td><Badge s={l.stage}/></Td>
    <Td>{inr(l.value)}</Td>
    <Td>{when(l.deletedAt)}</Td>
    <Td><div className="d-flex gap-2">
     <button type="button" className="btn btn-sm btn-outline-success" disabled={!!bz} onClick={()=>act('lead',l.id,'restore')}><i className="ti ti-rotate-clockwise me-1"/>Restore</button>
     <button type="button" className="btn btn-sm btn-outline-danger" disabled={!!bz} onClick={()=>window.confirm(`Permanently delete ${l.name}? This cannot be undone.`)&&act('lead',l.id,'permanent')}><i className="ti ti-trash me-1"/>Delete Forever</button>
    </div></Td>
   </Tr>)}</DataTable>:<div className="card"><Empty t="No deleted leads in Trash."/></div>)
  :(wa.length?<DataTable head={['Contact','Last Message','Deleted At','Action']}>{wa.map(w=><Tr key={w.id}>
    <Td><span className="d-flex align-items-center"><Avatar n={w.name}/><span><b>{w.name}</b><br/><small className="text-muted">{String(w.id).split('@')[0]}</small></span></span></Td>
    <Td wrap>{w.last||'—'}</Td>
    <Td>{when(w.deletedAt)}</Td>
    <Td><div className="d-flex gap-2">
     <button type="button" className="btn btn-sm btn-outline-success" disabled={!!bz} onClick={()=>act('wa',w.id,'restore')}><i className="ti ti-rotate-clockwise me-1"/>Restore</button>
     <button type="button" className="btn btn-sm btn-outline-danger" disabled={!!bz} onClick={()=>window.confirm(`Permanently delete WhatsApp chat with ${w.name}?`)&&act('wa',w.id,'permanent')}><i className="ti ti-trash me-1"/>Delete Forever</button>
    </div></Td>
   </Tr>)}</DataTable>:<div className="card"><Empty t="No deleted WhatsApp chats in Trash."/></div>)}
 </>;
}
