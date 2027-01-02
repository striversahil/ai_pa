"use client";
import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { TabBar } from '@/components/ui';
import { Workflows } from '@/components/integrations/Workflows';
import { WorkflowInventory } from '@/components/integrations/WorkflowInventory';
import { WorkflowAnalytics } from '@/components/integrations/WorkflowAnalytics';
import { WorkflowOperations } from '@/components/integrations/WorkflowOperations';
import { OpsConsole } from '@/components/ops-console/OpsConsole';

export default function WorkflowDashboard() {
  const {me}=useAuth();
  const [tab,set]=useState('general');
  const [openId,setOpenId]=useState('');
  const tabs=[{key:'general',label:'Workflows'},{key:'sla',label:'Task SLAs'},
    {key:'scheduled',label:'Upcoming'},{key:'runs',label:'Executions'}];
  if(me?.isRoot) tabs.push({key:'operations',label:'Operations'},{key:'events',label:'Event rules'},{key:'inventory',label:'Ops migration'},{key:'analytics',label:'Analytics'});
  return <div className="mx-auto max-w-[1400px] space-y-5 pb-12 text-[var(--text-primary)]">
    <header><h1 className="font-heading text-xl font-bold">Workflow Automation</h1>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">Build from CRM events, test with records and track each published version.</p></header>
    <TabBar items={tabs} active={tab} onChange={set} ariaLabel="Workflow Automation"/>
    {tab==='operations'&&me?.isRoot?<WorkflowOperations/>:tab==='events'&&me?.isRoot?<OpsConsole embedded/>:tab==='inventory'&&me?.isRoot?<WorkflowInventory openWorkflow={id=>{setOpenId(id);set('general');}}/>:tab==='analytics'&&me?.isRoot?<WorkflowAnalytics/>:
      <Workflows key={tab} kind={['general','sla'].includes(tab)?'flows':tab} group={['general','sla'].includes(tab)?tab:''} openId={openId} onOpened={()=>setOpenId('')}/>}
  </div>;
}
