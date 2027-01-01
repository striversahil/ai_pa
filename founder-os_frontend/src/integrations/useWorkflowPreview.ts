import { useEffect,useState } from 'react';
import { api } from '@/api/client';
import { path,type Graph } from './workflows';

export type Preview={
  fields:{path:string;value:string}[];
  rendered:{text:string;value?:string;error?:string}[];
};
export type RecordChoice={source:string;id:string;label:string};

export function testInput(graph:Graph,json:string,record?:RecordChoice) {
  return record?{graph,ref:record.id}:{graph,sample:JSON.parse(json)};
}

export function useWorkflowPreview(graph:Graph,node:string,json:string,record?:RecordChoice) {
  const [result,set]=useState<{graph:Graph;node:string;json:string;record?:RecordChoice;preview?:Preview;error?:string}>();
  useEffect(()=>{
    if(!node) return;
    let cancelled=false;
    const timer=setTimeout(async()=>{
      const key={graph,node,json,record};
      try {
        const {preview}=await api.post<{preview:Preview}>(path,{action:'test',previewNode:node,...testInput(graph,json,record)});
        if(!cancelled) set({...key,preview});
      } catch(e) {
        if(!cancelled) set({...key,error:e instanceof SyntaxError?'Invalid test JSON. Check Test workflow.':String(e instanceof Error?e.message:e)});
      }
    },300);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[graph,node,json,record]);
  if(result?.graph===graph&&result.node===node&&result.json===json&&result.record===record) return result;
  return {preview:undefined,error:undefined};
}
