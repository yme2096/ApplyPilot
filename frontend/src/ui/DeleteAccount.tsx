import { useState, type FormEvent } from 'react';
import { api } from '../api';

export default function DeleteAccount({onDeleted}:{onDeleted:()=>void}) {
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function remove(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    setBusy(true); setMessage('');
    try {
      await api.delete('/account',{data:{password:form.get('password'),confirmation:form.get('confirmation')}});
      sessionStorage.clear(); onDeleted();
    } catch { setMessage('Account could not be deleted. Check your password and confirmation.'); }
    finally { setBusy(false); }
  }
  return <details><summary>Delete my account</summary>
    <p>This permanently removes your account, documents and application history.</p>
    <form onSubmit={remove}>
      <label>Current password<input name="password" type="password" autoComplete="current-password" required /></label>
      <label>Type DELETE MY ACCOUNT<input name="confirmation" required pattern="DELETE MY ACCOUNT" /></label>
      <button className="button outline" disabled={busy}>Permanently delete account</button>
    </form>
    {message&&<p role="alert">{message}</p>}
  </details>;
}
