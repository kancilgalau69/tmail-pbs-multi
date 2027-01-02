'use client';

import {createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';

const Confirmation=createContext(null);
export const useConfirm=()=>useContext(Confirmation);

export function Feedback({children}) {
  const [question,setQuestion]=useState(null);
  const dialog=useRef(null);
  const cancel=useRef(null);
  const pending=useRef(null);
  const ask=useCallback(options=>new Promise(resolve=>{
    if (pending.current) return resolve(false);
    pending.current=resolve;
    setQuestion(options);
  }),[]);

  useEffect(()=>{
    if (!question) return;
    dialog.current.showModal();
    cancel.current.focus();
  },[question]);
  useEffect(()=>()=>{
    pending.current?.(false);
    pending.current=null;
  },[]);

  function finish(accepted) {
    dialog.current.close();
    pending.current?.(accepted);
    pending.current=null;
    setQuestion(null);
  }

  return <Confirmation.Provider value={ask}>
    {children}
    <dialog ref={dialog} className="tm-action-dialog" role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-detail"
      onCancel={e=>{e.preventDefault();finish(false);}} onClick={e=>{if (e.target===e.currentTarget) finish(false);}}>
      {question&&<div className="tm-confirm-body" data-danger={question.danger||undefined}>
        <div className="tm-confirm-icon"><i className={`bi ${question.danger?'bi-exclamation-triangle':'bi-question-circle'}`} aria-hidden="true"/></div>
        <button type="button" className="tm-confirm-close" aria-label="Tutup" onClick={()=>finish(false)}><i className="bi bi-x-lg" aria-hidden="true"/></button>
        <h2 id="confirm-title">{question.title}</h2>
        <p id="confirm-detail">{question.detail}</p>
        <div className="tm-confirm-actions">
          <button type="button" ref={cancel} onClick={()=>finish(false)}>Batal</button>
          <button type="button" onClick={()=>finish(true)}>{question.action}</button>
        </div>
      </div>}
    </dialog>
  </Confirmation.Provider>;
}

export function Toast({message,dismiss,success}) {
  const failure=!success;
  return <div className="tm-feedback-toast" data-error={failure} role={failure?'alert':'status'}>
    <i className={`bi ${failure?'bi-exclamation-circle':'bi-check-circle'}`} aria-hidden="true"/>
    <span>{message.replace(/^✓\s*/, '')}</span>
    <button type="button" aria-label="Tutup notifikasi" onClick={dismiss}><i className="bi bi-x-lg" aria-hidden="true"/></button>
  </div>;
}
