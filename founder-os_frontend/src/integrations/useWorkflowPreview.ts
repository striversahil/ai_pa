import { useEffect,useState } from 'react';
import { api } from '@/api/client';
import { path,type Graph,type Trace } from './workflows';

export type PreviewVariable={
  raw:string;path:string;operations:string[];optional:boolean;
  state:'resolved'|'invalid'|'unavailable';value:string;reason?:string;masked?:boolean;
};
export type Preview={
  fields:{path:string;value:string;type?:string;masked?:boolean}[];
  rendered:{text:string;value?:string;error?:string;status?:PreviewVariable['state'];variables?:PreviewVariable[]}[];
};
export type RecordChoice={source:string;id:string;label:string};

export function testInput(graph:Graph,json:string,record?:RecordChoice) {
  return record?{graph,ref:record.id}:{graph,sample:JSON.parse(json)};
}

export type NodeTest={input:unknown;output:unknown;step:Trace};
export function testStep(graph:Graph,node:string,json:string,record?:RecordChoice,id?:string) {
  return api.post<NodeTest>(path,{id,action:'test',testNode:true,previewNode:node,...testInput(graph,json,record)});
}
export function useWorkflowPreview(graph:Graph,node:string,json:string,record?:RecordChoice,id?:string) {
  const [result,set]=useState<{graph:Graph;node:string;json:string;record?:RecordChoice;preview?:Preview;error?:string}>();
  useEffect(()=>{
    if(!node) return;
    let cancelled=false;
    const timer=setTimeout(async()=>{
      const key={graph,node,json,record};
      try {
        const {preview}=await api.post<{preview:Preview}>(path,{id,action:'test',previewNode:node,...testInput(graph,json,record)});
        if(!cancelled) set({...key,preview});
      } catch(e) {
        if(!cancelled) set({...key,error:e instanceof SyntaxError?'Invalid test JSON. Check Test workflow.':String(e instanceof Error?e.message:e)});
      }
    },300);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[graph,node,json,record,id]);
  if(result?.graph===graph&&result.node===node&&result.json===json&&result.record===record) return result;
  return {preview:undefined,error:undefined};
}
