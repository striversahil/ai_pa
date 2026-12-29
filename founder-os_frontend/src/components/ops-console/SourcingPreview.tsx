"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { previewSourcing, type PilotRow } from "@/ops/api";
import { SourcingPolicy } from "./SourcingPolicy";
import { when } from "./shared";

export function SourcingPreview() {
  const [event, setEvent] = useState("updated");
  const [added,setAdded] = useState(true);
  const [revision,setRevision] = useState(false);
  const [mode,setMode] = useState("all");
  const [rows,setRows] = useState<PilotRow[]>();
  const [next,setNext] = useState<number|null>(null);
  const [chosen,setChosen] = useState<string[]>([]);
  const [ceiling,setCeiling] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const conditions = [...(added ? [{field:"addedUnquoted",value:1}] : []),
        ...(revision ? [{field:"revision",value:true}] : [])];
  async function preview(cursor = 0) {
    setBusy(true); setError(false);
    try {
      const page = await previewSourcing({eventType:"enquiry."+event,conditions,cursor,mode});
      setCeiling(page.ceiling); setRows(page.rows); setNext(page.next); setChosen([]);
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <section className="space-y-4 rounded-xl border p-4 text-sm">
    <h2 className="font-semibold">Preview procurement assignments</h2>
    <p>Review only. Selections stay on this page. No tasks or notifications will be sent.</p>
    <fieldset disabled={busy} className="flex flex-wrap items-center gap-4" onChange={() => {
      setRows(undefined); setChosen([]); setNext(null);
    }}>
      <label>Enquiry event <select value={event} onChange={e=>setEvent(e.target.value)}>
        {["created","updated","reopened","rates_received","sent_for_rates","concluded"].map(v=>
          <option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}
      </select></label>
      <label>Match <select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="all">all conditions</option><option value="any">any condition</option>
      </select></label>
      <label><input type="checkbox" checked={added} onChange={e=>setAdded(e.target.checked)} /> New unquoted line</label>
      <label><input type="checkbox" checked={revision} onChange={e=>setRevision(e.target.checked)} /> In revision</label>
    </fieldset>
    <Button disabled={busy} onClick={()=>preview()}>Preview matches</Button>
    {error && <p role="alert">Could not load the preview. Try again.</p>}
    {rows && <>
      <p role="status">{chosen.length} selected</p>
      {!rows.length && <p>No matches on this page.</p>}
      {["verified match","current work only","same current request","no confirmed open work"].map(status=>{
        const group=rows.filter(r=>r.status===status);
        return group.length ? <div key={status} className="space-y-2">
          <h3 className="font-semibold capitalize">{status} ({group.length})</h3>
          {status==="current work only" && <p>History is incomplete. Review the current enquiry before assigning work.</p>}
          {group.map(r=><label key={r.source} className="flex flex-wrap gap-2">
            <input type="checkbox" disabled={!r.version || status==="same current request"}
              checked={chosen.includes(r.source)} onChange={e=>setChosen(e.target.checked ? [...chosen,r.source] : chosen.filter(id=>id!==r.source))}/>
            <span>#{r.sequence} · {r.enquiry}</span><span>{when(r.at)}</span>
          </label>)}
        </div> : null;
      })}
      <SourcingPolicy query={{eventType:"enquiry."+event,conditions,cursor:ceiling,mode}} selection={rows.filter(r=>chosen.includes(r.source))}/>
      {next && <Button disabled={busy} onClick={()=>preview(next)}>Older events</Button>}
    </>}
  </section>;
}
