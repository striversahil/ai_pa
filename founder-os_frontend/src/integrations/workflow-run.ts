import { edgeId } from './workflow-editor';
import type { NodeTest } from './useWorkflowPreview';
import type { Trace } from './workflows';

// What the canvas knows about a test run. Every state comes from an engine
// event (mirror: RunEvent in modules/workflows/simulate.ts); nothing is guessed.
export type RunEvent=
  |{type:'started';seq:number;id:string;kind:string;from?:string;port?:string}
  |{type:'finished';seq:number;step:Trace};
export type RunFailure={node:string;message:string};
export type RunResult={trace:Trace[];failure?:RunFailure};
export type NodeTone='running'|'success'|'failed'|'waiting'|'skipped';
export type NodeRun={status:NodeTone;kind?:string;message?:string};
export type RunState={running:boolean;seq:number;trace:Trace[];nodes:Record<string,NodeRun>;
  crossed:string[];current?:string;active?:string;failure?:RunFailure;error?:string};

export const linkId=(from:string,port:string,to:string)=>edgeId({from,port,to});
export const idleRun:RunState={running:false,seq:0,trace:[],nodes:{},crossed:[]};
export const beginRun=():RunState=>({...idleRun,running:true});

export function stepTone(step:Trace):Exclude<NodeTone,'running'> {
  const outcome=String(step.outcome||'');
  if(step.port==='error'||['error','held','uncertain'].includes(outcome)) return 'failed';
  if(outcome==='skipped') return 'skipped';
  return ['waiting','approval','paused'].includes(outcome)?'waiting':'success';
}

function settle(previous:NodeRun|undefined,step:Trace):NodeRun {
  const status=stepTone(step);
  if(status==='failed') return {status,message:step.result};
  // One failed loop item must stay visible after later items succeed.
  return previous?.message?{status:'failed',message:previous.message}:{status};
}

export function applyEvent(state:RunState,event:RunEvent):RunState {
  if(event.seq<=state.seq) return state;
  if(event.type==='started') {
    const current=event.from?linkId(event.from,event.port||'next',event.id):undefined;
    return {...state,seq:event.seq,active:event.id,current,
      crossed:current&&!state.crossed.includes(current)?[...state.crossed,current]:state.crossed,
      nodes:{...state.nodes,[event.id]:{status:'running',kind:event.kind,message:state.nodes[event.id]?.message}}};
  }
  const {step}=event;
  return {...state,seq:event.seq,active:undefined,trace:[...state.trace,step],
    nodes:{...state.nodes,[step.id]:settle(state.nodes[step.id],step)}};
}

/** Step states of a finished or paused run. A retry that later worked is not a failure. */
export function traceRuns(trace:Trace[]):Record<string,NodeRun> {
  const runs:Record<string,NodeRun>={};
  trace.forEach((step,i)=>{
    if(step.outcome==='retrying'&&trace.slice(i+1).some(later=>later.id===step.id)) return;
    runs[step.id]=settle(runs[step.id],step);
  });
  return runs;
}

/** One step tested on its own, with the workflow it was tested against. */
export type StepTest={graphKey:string;result?:NodeTest;error?:string};
/** Results of single-step tests that still match the workflow on screen. */
export function stepRuns(tests:Record<string,StepTest>,graphKey:string,running?:string):Record<string,NodeRun> {
  const runs:Record<string,NodeRun>={};
  for(const [id,test] of Object.entries(tests)) {
    if(test.graphKey!==graphKey) continue;
    const status=test.result?stepTone(test.result.step):'failed';
    runs[id]={status,...(status==='failed'?{message:test.error||test.result?.step.result}:{})};
  }
  if(running) runs[running]={status:'running'};
  return runs;
}

/** One line on how the test is going, for the panel's bar. */
export function runSummary(run:RunState):string {
  const total=run.trace.length,steps=`${total} step${total===1?'':'s'}`;
  if(run.running) return `Running · ${steps} done`;
  const reason=run.failure?.message||run.error;
  if(reason) return `Failed · ${reason}`;
  if(!total) return 'No test run yet';
  const failed=run.trace.filter(step=>stepTone(step)==='failed').length;
  return failed?`Failed · ${failed} of ${steps}`:`Passed · ${steps}`;
}

/** Drop any step that started but never reported back. */
const settled=(nodes:RunState['nodes'])=>Object.fromEntries(Object.entries(nodes).filter(([,n])=>n.status!=='running'));

export function finishRun(state:RunState,{trace,failure}:RunResult):RunState {
  const nodes:RunState['nodes']=settled(state.nodes);
  if(failure?.node) nodes[failure.node]={status:'failed',message:failure.message};
  return {...state,running:false,current:undefined,active:undefined,trace,failure,nodes};
}

export const stopRun=(state:RunState,error:string):RunState=>
  ({...state,running:false,current:undefined,active:undefined,nodes:settled(state.nodes),error});
