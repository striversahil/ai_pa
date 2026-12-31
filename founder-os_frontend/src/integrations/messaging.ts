import { api } from '@/api/client';

// Mirror: modules/ap-flow/messaging/{pure,store,service}.ts
export const titles = { quotation:'Quotation delivery', followup:'Quote follow-up', dispatch:'Dispatch invoice' };
export type Kind = keyof typeof titles;
export type Template = { id:string; name:string; language:string; category:string; status:string; variables:string[];
  header_type:string; header_text?:string; body_text:string; footer_text?:string; buttons?:{text:string}[] };
export type Rule = { kind:Kind; enabled:number; instanceKey:string; version:string;
  config:{template:Template; mapping:Record<string,string>; days:number; time:string; limit:number; region:string; minimum:number} };
export type Catalog = { templates:Template[]; rules:Rule[]; fields:Record<Kind,string[]> };
export type Job = { id:string; ref:string; kind:Kind; label:string; phone:string; state:string; sent:number; due:string; reason:string; lastMessage:string };
export type Schedule = { kind:Kind; state:string; sent:number; days:number; limit:number; due:string; time:string; reason:string; version:string; document:boolean };
export const messagingPath = '/integrations/ap-flow/messaging';
export const getCatalog = (account:string) => api.get<Catalog>(`${messagingPath}/rules?account=${encodeURIComponent(account)}`);
export const perform = <T = {message:string}>(action:string,body:object) => api.post<T>(`${messagingPath}/actions`,{...body, action});
const timing = (id:string) => `/core-quotes/${encodeURIComponent(id)}/messaging`;
export const getTiming = (id:string) => api.get<{ schedules:Schedule[]; needsPdf:boolean }>(timing(id));
export const setTiming = (id:string,body:object) => api.put<{ schedules:Schedule[] }>(timing(id),body);
export const scheduledJobs = (query: string) => api.get<{ rows: Job[]; total: number; page: number; totalPages: number }>(`${messagingPath}/jobs?${query}`);
export const pauseJob = (jobId:string) => perform('pauseJob',{jobId});
export const retryJob = (jobId:string) => perform('retry',{jobId});
export const setConsent = (jobId:string,evidence:string) => perform('consent',{jobId,evidence});
export const saveSnapshot = (id:string,form:FormData) => api.upload(`${timing(id)}/snapshot`,form);
