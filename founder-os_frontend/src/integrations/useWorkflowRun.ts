import { useCallback,useEffect,useRef,useState } from 'react';
import { streamPost } from '@/api/client';
import { path } from './workflows';
import { applyEvent,beginRun,finishRun,idleRun,stopRun,type RunEvent,type RunResult,type RunState } from './workflow-run';

// Most steps finish in under a millisecond. Hold each spinner just long enough
// to be seen; long loops stop holding so the canvas never trails far behind.
const MIN_SPINNER_MS=150,HELD_STEPS=40;
type Message=RunEvent|{type:'done';result:RunResult}|{type:'error';error:string};

export function useWorkflowRun() {
  const [state,set]=useState<RunState>(idleRun);
  const live=useRef<AbortController|null>(null);
  const cancel=useCallback(()=>{live.current?.abort();live.current=null;},[]);
  useEffect(()=>cancel,[cancel]);
  const clear=useCallback(()=>{cancel();set(idleRun);},[cancel]);
  const start=useCallback(async(params:object):Promise<RunResult|undefined>=>{
    cancel();
    const run=live.current=new AbortController();
    let now=beginRun(),shownAt=0,held=0;
    const show=(next:RunState)=>{if(live.current===run) set(now=next);};
    show(now);
    try {
      for await(const message of streamPost<Message>(path,{action:'test',stream:true,...params},run.signal)) {
        if(live.current!==run) return;
        if(message.type==='error') throw new Error(message.error);
        if(message.type==='done') {show(finishRun(now,message.result));return message.result;}
        if(message.type==='started') shownAt=performance.now();
        else if(held<HELD_STEPS) {
          const rest=MIN_SPINNER_MS-(performance.now()-shownAt);
          if(rest>0) {held++;await new Promise(done=>setTimeout(done,rest));}
        }
        show(applyEvent(now,message));
      }
      throw new Error('The test stopped before it finished. Try again.');
    } catch(e) {
      if(live.current!==run) return;
      show(stopRun(now,e instanceof Error?e.message:String(e)));
      throw e;
    }
  },[cancel]);
  return {state,start,clear};
}
