'use client';
import {useEffect,useState} from 'react';
import {playSync} from '../lib/sound';
import {PageHead,Btn} from './ui';
import BusinessCatalogModal from './BusinessCatalogModal';
export default function Integrations({crm}){
 const [rows,setRows]=useState(null),[res,setRes]=useState({}),[bz,setBz]=useState(''),[e,setE]=useState(''),[cat,setCat]=useState(false);
 const ld=async()=>{try{const r=await crm.api('/integrations');setRows(Array.isArray(r.integrations)?r.integrations:[]);setE('')}catch(x){setE(x.msg||'Failed to load status')}};
 useEffect(()=>{ld()},[]);
 const test=async k=>{setBz('t'+k);try{const r=await crm.api('/integrations/test',{method:'POST',body:{key:k}});setRes(o=>({...o,[k]:r}))}catch(x){setRes(o=>({...o,[k]:{ok:false,error:x.msg||'Test failed'}}))}setBz('')};
 const run=async(k,t)=>{setBz('r'+k);try{const r=await crm.api('/admin/run',{method:'POST',body:{task:t}});const o=r[t];if(o?.ok!==false){playSync();crm.refresh?.()}setRes(x=>({...x,[k]:o?.ok===false?{ok:false,error:o.error}:{ok:true,detail:'Sync: '+JSON.stringify(o).slice(0,160)}}))}catch(x){setRes(o=>({...o,[k]:{ok:false,error:x.msg||'Sync failed'}}))}setBz('')};
 const origin=typeof window!=='undefined'?window.location.origin:'';
 return <><PageHead title="Integrations"><Btn i="table" onClick={()=>setCat(true)}>Business & Product Sheet</Btn></PageHead>{e&&<p className="text-danger fw-medium">{e}</p>}
  {!rows?<div className="center"><div className="spin"/></div>:<div className="row">{rows.map(r=>{const x=res[r.key];return <div key={r.key} className="col-lg-6 mb-3"><div className="card h-100"><div className="card-body">
   <div className="d-flex justify-content-between align-items-center mb-2"><h5 className="mb-0">{r.name}</h5><span className={'badge badge-soft-'+(r.connected?'success':'warning')}>{r.connected?'Connected':'Not connected'}</span></div>
   {!r.connected&&<small className="text-muted d-block mb-2">Missing in .env: <code>{r.missing.join(', ')}</code></small>}
   {r.key==='whatsapp'&&<small className="text-muted d-block mb-2">Webhook URL: <code>{origin}/api/webhooks/whatsapp</code> (fields: messages, smb_message_echoes)</small>}
   {r.key==='sheet'&&<div className="mb-2">
    <div className="form-check d-flex align-items-center gap-2 mb-1" style={{paddingLeft:0}}><input id="au-sheet" type="checkbox" checked={!!crm.auto} disabled={!r.connected} onChange={ev=>crm.setCfg({auto:ev.target.checked})} style={{width:18,height:18,accentColor:'#e41f07',appearance:'auto',WebkitAppearance:'checkbox',cursor:r.connected?'pointer':'not-allowed',opacity:r.connected?1:0.5}}/><label className="form-check-label mb-0" htmlFor="au-sheet" style={{cursor:r.connected?'pointer':'not-allowed'}}>Auto-sync every 5 seconds</label></div>
    <small className="text-muted d-block">Last sync: {crm.last||'Never'}</small>
   </div>}
   <div className="d-flex gap-2 flex-wrap"><Btn i="plug-connected" disabled={!!bz} onClick={()=>test(r.key)}>{bz==='t'+r.key?'Testing…':'Test'}</Btn>{r.key==='sarvam'&&<Btn i="table" onClick={()=>setCat(true)}>Business & Product Sheet</Btn>}{r.task&&r.connected&&<Btn i="refresh" disabled={!!bz} onClick={()=>run(r.key,r.task)}>{bz==='r'+r.key?'Syncing…':'Sync now'}</Btn>}{(r.key==='sheet'||r.key==='drive')&&r.url&&<a href={r.url} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-outline-light shadow"><i className="ti ti-external-link me-1"/>{r.key==='drive'?'Open Drive':'Open Sheet'}</a>}</div>
   {x&&<p className={'mt-2 mb-0 fw-medium '+(x.ok?'text-success':'text-danger')}>{x.ok?'OK — '+(x.detail||''):x.error}</p>}</div></div></div>})}</div>}
  {cat&&<BusinessCatalogModal crm={crm} onClose={()=>setCat(false)}/>}
  </>}
