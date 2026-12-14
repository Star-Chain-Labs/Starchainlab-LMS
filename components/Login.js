'use client';
import {useState} from 'react';
import {Field} from './ui';
export default function Login({crm}){
 const [em,setEm]=useState(''),[pw,setPw]=useState(''),[er,setEr]=useState(crm.err||''),[ld,setLd]=useState(false);
 const go=async ev=>{ev.preventDefault();if(!em.trim()||!pw)return setEr('Please enter both email and password');setLd(true);setEr('');
  try{await crm.login(em.trim(),pw)}catch(x){setEr(x.msg||'Login failed. Please try again.')}setLd(false)};
 return <div className="crm-login"><div className="card mb-0"><div className="card-body p-4">
  <img src="/logo.png" alt="StarChain Labs" className="crm-login-logo mb-2"/><p className="text-muted mb-4">Sign in to your account</p>
  <form onSubmit={go} noValidate>
   <Field l="Email"><div className="input-icon input-icon-start position-relative"><span className="input-icon-addon text-dark"><i className="ti ti-mail"/></span><input className="form-control" type="email" autoComplete="username" value={em} onChange={x=>setEm(x.target.value)} autoFocus/></div></Field>
   <Field l="Password"><div className="input-icon input-icon-start position-relative"><span className="input-icon-addon text-dark"><i className="ti ti-lock-square-rounded"/></span><input className="form-control" type="password" autoComplete="current-password" value={pw} onChange={x=>setPw(x.target.value)}/></div></Field>
   {er&&<p className="text-danger fw-medium">{er}</p>}
   <button className="btn btn-primary w-100" type="submit" disabled={ld}>{ld?'Signing in…':'Login'}</button>
  </form></div></div></div>}
