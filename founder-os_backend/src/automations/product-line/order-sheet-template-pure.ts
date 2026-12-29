// order-sheet-template-pure.ts — default Order Sheet HTML/CSS template, known
// placeholders and the script-stripping sanitizer. No DB/cache imports.
const MAX_TEMPLATE_CHARS = 200_000;

export const ORDER_SHEET_PLACEHOLDERS = [
  '{{logo_url}}', '{{product_name}}', '{{product_key}}', '{{category}}',
  '{{variant_tabs}}', '{{variant_label}}', '{{diagram_html}}', '{{photo_html}}',
  '{{video_html}}', '{{custom_html}}', '{{spec_rows_html}}', '{{contact_footer}}',
] as const;

export const DEFAULT_CONTACT_FOOTER = 'Brindavan Udyog India &nbsp;·&nbsp; +91 95558 49888 &nbsp;·&nbsp; sales@buimillparts.com &nbsp;·&nbsp; www.brindavanudyog.com';

export const DEFAULT_ORDER_SHEET_TEMPLATE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>{{product_name}} — Order Sheet</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#eef2f7;color:#16202e;font-family:Arial,Helvetica,sans-serif}
  .sheet{width:210mm;min-height:297mm;margin:0 auto;background:#fff;display:flex;flex-direction:column;overflow:hidden}
  .head{display:flex;align-items:center;gap:14px;background:#c5161d;color:#fff;padding:12px 18px}
  .head img{height:44px;width:auto;background:#fff;border-radius:6px;padding:3px 5px;object-fit:contain}
  .head .cat{font-size:10px;letter-spacing:.08em;text-transform:uppercase;opacity:.95}
  .head h1{margin:2px 0 0;font-size:22px;line-height:1.1}
  .head .sub{font-size:11px;opacity:.92;margin-top:2px}
  .variants{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:9px 18px;border-bottom:1px solid #f0c6c8;background:#fff7f7}
  .variants b{font-size:11px;margin-right:4px}
  .variant{display:inline-block;border:1px solid #c5161d;border-radius:6px;padding:3px 9px;font-size:10px;font-weight:700;color:#a81319;background:#fff}
  .variant.active{background:#c5161d;color:#fff}
  .body{flex:1;padding:12px 18px;display:flex;flex-direction:column;gap:10px}
  .media{display:grid;grid-template-columns:1.55fr 1fr;gap:10px}
  .card{border:1px solid #e3c4c6;border-radius:8px;overflow:hidden;background:#fff;min-height:170px;display:flex;flex-direction:column}
  .card h3{margin:0;background:#fff2f2;border-bottom:1px solid #f0d6d7;padding:5px 9px;font-size:10px;color:#7a1216;text-transform:none}
  .card .mediaBox{flex:1;display:flex;align-items:center;justify-content:center;padding:8px;min-height:140px}
  .card img{max-width:100%;max-height:210px;object-fit:contain}
  .videoCard{margin-top:0}
  .videoCard .mediaBox{gap:8px;flex-wrap:wrap}
  .videoCard video{max-width:100%;max-height:210px;border-radius:6px;background:#000}
  .videoLink{display:flex;align-items:center;gap:8px;border:1px solid #e6ebf1;border-radius:6px;padding:5px 8px;color:#142033;text-decoration:none;font-size:10px;font-weight:700}
  .videoLink img{max-height:38px;max-width:64px;object-fit:cover;border-radius:4px}
  .collaterals:empty{display:none}
  .collaterals{border:1px solid #e6ebf1;border-radius:8px;padding:8px 10px;font-size:10px}
  .collateralTitle{font-weight:700;color:#7a1216;margin-bottom:4px;text-transform:uppercase;letter-spacing:.03em;font-size:9px}
  .collateralItem{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:2px 0}
  .collateralItem .tag{background:#fff2f2;color:#7a1216;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700}
  .muted{color:#7b8794;font-size:10px;padding:8px;text-align:center}
  table{width:100%;border-collapse:collapse;font-size:10.5px}
  th{background:#0f1d2e;color:#fff;text-align:left;padding:5px 7px;font-size:9.5px;letter-spacing:.03em}
  th.num{width:28px;text-align:center} th.miss{width:58px;text-align:center}
  .section td{background:#fde8e8;color:#7a1216;font-weight:700;padding:4px 7px;font-size:10px}
  td{border-bottom:1px solid #e6ebf1;padding:5px 7px;vertical-align:middle}
  .specName{font-weight:700;color:#142033;font-size:11px}
  .specNote{color:#6b7280;font-size:9.5px;margin-top:1px;line-height:1.3}
  input[type=text],input[type=number],select{width:100%;border:1px solid #cbd5e1;border-radius:5px;padding:4px 6px;background:#fff;font-size:10px;color:#142033}
  .missBox{text-align:center}
  .missBox input{width:14px;height:14px}
  .foot{background:#0f1d2e;color:#fff;text-align:center;font-size:9.5px;padding:7px 12px;letter-spacing:.01em}
  @media print{html,body{background:#fff}.sheet{width:auto;min-height:0;margin:0}}
</style>
</head>
<body>
<div class="sheet">
  <div class="head">
    <img src="{{logo_url}}" alt="Logo" />
    <div>
      <div class="cat">{{category}}</div>
      <h1>{{product_name}}</h1>
      <div class="sub">Product key: {{product_key}} &nbsp;·&nbsp; Type: {{variant_label}}</div>
    </div>
  </div>
  <div class="variants">
    <b>Variant:</b>
    {{variant_tabs}}
  </div>
  <div class="body">
    <div class="media">
      <div class="card"><h3>What to measure</h3><div class="mediaBox">{{diagram_html}}</div></div>
      <div class="card"><h3>Product photo</h3><div class="mediaBox">{{photo_html}}</div></div>
    </div>
    <div class="card videoCard"><h3>Product video</h3><div class="mediaBox">{{video_html}}</div></div>
    <div class="collaterals">{{custom_html}}</div>
    <table>
      <thead>
        <tr><th class="num">No.</th><th>Specification</th><th>Your value</th><th class="miss">Missing</th></tr>
      </thead>
      <tbody>
        {{spec_rows_html}}
      </tbody>
    </table>
  </div>
  <div class="foot">{{contact_footer}}</div>
</div>
</body>
</html>`;

/** Strip script tags + inline handlers so a template cannot run code in the PDF frame. */
export function cleanOrderSheetTemplate(raw: unknown): string {
  const text = String(raw ?? '').replace(/\0/g, '').trim();
  if (!text) return '';
  if (text.length > MAX_TEMPLATE_CHARS) {
    throw Object.assign(new Error(`template is too large (max ${MAX_TEMPLATE_CHARS} characters)`), { status: 400 });
  }
  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .slice(0, MAX_TEMPLATE_CHARS);
}

export interface OrderSheetTemplatePayload {
  template: string;
  defaultTemplate: string;
  isDefault: boolean;
  updatedAt: string | null;
  updatedBy: string;
}
