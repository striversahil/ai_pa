import { useState } from 'react';
import { Button,Modal } from '@/components/ui';
import { CLASSIFICATIONS,command,type ListRow,type Library } from '@/integrations/workflows';
import { inputClass,selectClass } from './gateway-ui';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';

export function WorkflowAccess({row,library,close}:{row:ListRow;library:Library;close:()=>void}) {
  const [ownerId,owner]=useState(row.ownerId),[folder,move]=useState(row.folder);
  const [labels,tag]=useState(row.labels.join(', ')),[grants,set]=useState(row.grants);
  const [classification,setClass]=useState(row.classification||'general-automation');
  const [busy,lock]=useState(false),[error,warn]=useState('');
  const dirty=ownerId!==row.ownerId||folder!==row.folder||labels!==row.labels.join(', ')||grants!==row.grants||classification!==(row.classification||'general-automation');
  useUnsavedWork('workflow-access',dirty);
  function toggle(key:string,right:string) {
    const next={...grants},all=new Set(next[key]||[]);
    if(all.has(right)) {
      if(right==='view') all.clear();else all.delete(right);
    } else {all.add('view');all.add(right);}
    if(all.size) next[key]=[...all];else delete next[key];
    set(next);
  }
  async function save() {
    lock(true);warn('');
    try {
      await command('organize',{id:row.id,accessVersion:row.accessVersion,ownerId,folder,grants,classification,labels:labels.split(',').map(v=>v.trim()).filter(Boolean)});
      close();
    } catch(e) {warn(e instanceof Error?e.message:String(e));}
    finally {lock(false);}
  }
  return <Modal title={`Organize · ${row.name}`} onClose={()=>{if(!busy&&(!dirty||window.confirm('Discard changes?')))close();}}>
    <div className="space-y-4 text-xs">
      <label className="block">Owner · all workflow permissions<select className={selectClass} value={ownerId} onChange={e=>owner(e.target.value)}>
        <option value="">Root only</option>{library.owners?.map(u=><option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
      </select></label>
      <label className="block">Folder<input className={inputClass} value={folder} maxLength={64} onChange={e=>move(e.target.value)}/></label>
      <label className="block">Classification<select className={selectClass} value={classification} onChange={e=>setClass(e.target.value)}>{CLASSIFICATIONS.map(c=><option key={c} value={c}>{c.replace(/-/g,' ')}</option>)}</select></label>
      <p>Classification is stable when drafts change, so SLA and event policies stay in their workspace.</p>
      <label className="block">Labels · comma separated<input className={inputClass} value={labels} onChange={e=>tag(e.target.value)}/></label>
      <p>View includes execution data. Edit, publish and run each require View. CRM record browsing and access changes are root-only.</p>
      <div className="max-h-64 overflow-auto"><table className="w-full text-center">
        <thead className="sticky top-0 bg-[var(--bg-card)]"><tr><th className="text-left">Role</th><th>View</th><th>Edit</th><th>Publish</th><th>Run</th></tr></thead>
        <tbody>{library.roles?.map(r=><tr key={r.key} className="border-t border-[var(--border-card)]"><td className="py-2 text-left">{r.label}</td>
          {['view','edit','publish','run'].map(p=><td key={p}><input type="checkbox" aria-label={`${r.label} ${p}`} checked={grants[r.key]?.includes(p)||false} onChange={()=>toggle(r.key,p)}/></td>)}
        </tr>)}</tbody>
      </table></div>
      {error&&<p role="alert" className="text-rose-500">{error}</p>}
      <Button disabled={busy||!dirty} onClick={()=>void save()}>Save access</Button>
    </div>
  </Modal>;
}
