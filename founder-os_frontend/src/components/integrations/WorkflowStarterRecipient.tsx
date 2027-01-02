import { useState } from 'react';
import { Button,Modal,SearchSelect } from '@/components/ui';
import { withRecipient,type Graph,type Library } from '@/integrations/workflows';

/** Some starters begin from a record that names nobody, so ask who to notify. */
export function WorkflowStarterRecipient({graph,library,use,close}:{graph:Graph;library:Library;use:(graph:Graph)=>void;close:()=>void}) {
  const [by,choose]=useState<'person'|'role'>('person'),[value,set]=useState('');
  const options=by==='person'?library.employees.map(e=>({value:e.id,label:e.name})):(library.roles||[]).map(r=>({value:r.key,label:r.label}));
  return <Modal title={`${graph.name} · who should be notified?`} onClose={close}>
    {/* Room for the open picker, which the scrolling modal body would otherwise clip. */}
    <div className="min-h-[24rem] space-y-4 text-xs">
      <p>This record does not name a person to notify, so choose one. You can change it later in the notification step.</p>
      <div className="flex gap-4" role="radiogroup" aria-label="Notify by">{(['person','role'] as const).map(k=><label key={k} className="flex items-center gap-2">
        <input type="radio" name="starter-recipient" checked={by===k} onChange={()=>{choose(k);set('');}}/>{k==='person'?'A person':'A role'}</label>)}</div>
      <SearchSelect options={options} value={value} onChange={set} placeholder={by==='person'?'Choose a person…':'Choose a role…'} clearLabel={null}/>
      {by==='role'&&<p>Exactly one active person must hold this role. If several do, the step stops and asks for a named person.</p>}
      <Button disabled={!value} onClick={()=>use(withRecipient(graph,by==='person'?{recipient:'explicit',employee:value}:{recipient:'role',role:value}))}>Open starter</Button>
    </div>
  </Modal>;
}
