// Dot notation in {{ }}: typed methods, never code, and older expressions untouched.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleToFile,bundleWorkerToFile} from './_bundle.mjs';

const be=await import(await bundleWorkerToFile([
  ['parseExpression,formatVariable','modules/workflows/expression-codec.ts'],
  ['interpolate,resolveExpression','modules/workflows/expressions.ts'],
  ['METHODS','modules/workflows/expression-methods.ts'],
  ['validate','modules/workflows/engine.ts'],
]));
const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const su=await load('workflow-suggest.ts');
const fe=await load('workflow-expression.ts'),ed=await load('workflow-editor.ts');

const data={client:'  asha STEEL works ',number:'Q-7',total:1234567.891,paid:'2500',price:'₹1,50,000',note:'Mail a.b+c@example.co.in now',blank:'',none:null,flag:true,
  at:'2027-01-31T20:00:00.000Z',day:'31/01/2027',stored:'2027-01-04 04:30:00',tags:['b','a','b',''],customer:{id:'C1',email:'x@y.in'},api_token:'abc123',
  nodes:{find:{records:[{name:'One',amount:10,status:'Open'},{name:'Two',amount:32,status:'closed'}],count:2}}};
const run=inner=>be.interpolate(`{{${inner}}}`,data);

test('each type has its own methods and they can be chained',()=>{
  for(const [inner,want] of Object.entries({
    'client.trim().toTitleCase()':'Asha Steel Works',
    'number.toLowerCase().replace("q-", "Quote ")':'Quote 7',
    'client.trim().slice(0, 4).length':'4','number.length':'3',
    'number.padStart(6, "0")':'000Q-7',
    'note.extractEmail()':'a.b+c@example.co.in',
    'total.round(1)':'1234567.9','total.round().format()':'12,34,568','total.toFixed(2)':'1234567.89',
    'paid.toNumber().add(500)':'3000','total.subtract(paid).floor()':'1232067','price.toNumber().divide(3)':'50000',
    'at.format("dd MMM yyyy, hh:mm a")':'01 Feb 2027, 01:30 AM','at.format("yyyy-MM-dd\'T\'HH")':'2027-02-01T01',
    'day.toDateTime().plus(1, "month").format("dd/MM/yyyy")':'28/02/2027',
    'day.minus(2, "days").format()':'29 Jan 2027','day.isBefore(at)':'true','stored.hour()':'10',
    'stored.diffTo(at, "weeks")':'3.95','day.isWeekend()':'true','flag.toNumber()':'1',
    'tags.compact().unique().sort().join(" + ")':'a + b','tags.length':'4','tags.includes("a")':'true',
    'nodes.find.records.sum("amount")':'42','nodes.find.records.filter("status", "open").first().name':'One',
    'nodes.find.records.pluck("name").join()':'One, Two','nodes.find.records[1].name.toUpperCase()':'TWO',
    'customer.keys().join("/")':'id/email','customer.hasField("email")':'true','$json.number.toLowerCase()':'q-7',
    'number.concat(" | ")':'Q-7 | ',"number.replace('Q', \"it's \\\"q\\\"\")":'it\'s "q"-7',
  })) assert.equal(run(inner),want,inner);
  assert.match(run('now.format("yyyy")'),/^\d{4}$/);
});

test('blank fields stop with a reason unless the expression handles them',()=>{
  assert.throws(()=>run('blank.toUpperCase()'),/Empty field: blank/);
  assert.equal(run('blank.ifEmpty("No name").toUpperCase()'),'NO NAME');
  assert.equal(run('missing.ifEmpty(number)'),'Q-7');
  assert.equal(run('none.isEmpty()'),'true');assert.equal(run('number.isNotEmpty()'),'true');
  assert.equal(run('blank?.toUpperCase()'),'');
  assert.equal(run('blank.format("dd") | default:no date'),'no date');
  assert.equal(run('number.toLowerCase() | default:none | upper'),'Q-7');
});

test('mistakes are refused with a plain reason',()=>{
  for(const [inner,why] of [
    ['client.shout()',/shout\(\).*not available/],['client.constructor("x")',/not available/],['client.__proto__()',/not available/],
    ['client.replace("a")',/needs 2/],['client.trim(',/quotes, a number|Close the bracket/],['client.trim() client',/Could not read/],
    ['client.trim(alert(1))',/Close the bracket/],['records.filter(x => x.a)',/Close the bracket/],['trim(client)',/Start with a field/],
    ['client.includes(urgent)',/Missing field: urgent\. Put plain text in quotes/],['client.round()',/works on a number/],
    ['client.plus(1, "days")',/works on a date/],['number.join()',/works on a list/],['total.divide(0)',/divide by zero/],
    ['at.format("foo")',/Unknown date part/],['client.toUpperCase',/Add brackets: \.toUpperCase\(\)/],['day.plus(1, "moons")',/minutes, hours/],
    ['customer.trim()',/works on text/],['customer.constructor.name.trim()',/Missing field/],
  ]) assert.throws(()=>run(inner),why,inner);
  const big='x'.repeat(80000);
  assert.throws(()=>be.interpolate('{{a.replaceAll("x", a)}}',{a:big}),/too long/);
  const started=performance.now();
  be.interpolate('{{a.extractEmail()}}-{{a.toTitleCase().length}}',{a:big});
  assert.ok(performance.now()-started<1500,'long text stays fast');
});

test('every listed method exists and its suggested text is valid',()=>{
  const source=readFileSync(join(BACKEND_DIR,'src/modules/workflows/expression-call.ts'),'utf8');
  for(const m of be.METHODS) {
    if(m.name!=='length') assert.match(source,new RegExp(`\\n  ${m.name}: \\(`),m.name);
    assert.equal(be.parseExpression(`{{x.${m.insert}.ifEmpty("")}}`).valid,true,m.insert);
  }
});

test('editor and engine read expressions the same way and keep them exactly',()=>{
  const strip=f=>readFileSync(f,'utf8').replace(/^\/\/ mirror:.*$/m,'');
  assert.equal(strip(join(FRONTEND_SRC,'integrations/workflow-methods.ts')),strip(join(BACKEND_DIR,'src/modules/workflows/expression-methods.ts')));
  for(const text of ['Hi {{ client.trim() . toTitleCase() }}!','{{a?.slice(0, 2)}}','{{a.b().c}}','{{x.join("|") | upper}}','{{x | replace:(:[}}','{{x | join:(}}']) {
    const parsed=be.parseExpression(text);
    assert.deepEqual(parsed,fe.parseExpression(text),text);
    assert.equal(fe.serializeExpression(parsed.parts),text);
  }
  const [v]=fe.parseExpression('{{x.join("|") | upper}}').parts;
  assert.equal(fe.formatVariable(v.path,v.operations,v.optional),'{{x.join("|") | upper}}');
  assert.equal(fe.rewriteVariableAt('A {{x}} B {{y}}',1,'y.trim()'),'A {{x}} B {{y.trim()}}');
});

test('older expressions keep their exact results',()=>{
  for(const [inner,want] of Object.entries({'number | lower':'q-7','total | round | number':'12,34,568','missing? | upper':'','blank | default:a(b':'a(b',
    'nodes.find.records | where:status=open | pluck:name | first':'One','number | replace:Q:(q':'(q-7'})) assert.equal(run(inner),want,inner);
});

test('fields used as arguments are checked, hidden when secret, and follow copied steps',()=>{
  const secret=inner=>be.resolveExpression(`{{${inner}}}`,data).variables[0];
  for(const inner of ['api_token.slice(0, 2)','number.concat(api_token)']) assert.equal(secret(inner).masked,true,inner);
  assert.equal(secret('number.trim()').masked,undefined);
  const graph=body=>({name:'t',account:'',nodes:[{id:'s',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'n',kind:'notify',x:1,y:0,recipient:'explicit',employee:'e',body},{id:'e',kind:'stop',x:2,y:0}],
  edges:[{from:'s',port:'next',to:'n'},{from:'n',port:'next',to:'e'}]});
  assert.throws(()=>be.validate(graph('{{number.concat(nodes.gone.id)}}')),/gone is missing or not upstream/);
  assert.throws(()=>be.validate(graph('{{number.shout()}}')),/not available/);
  be.validate(graph('{{number.concat(client)}}'));
  const ids=new Map([['a','b']]);
  assert.equal(ed.remapNodes('{{x.concat(nodes.a.id)}} {{ $json.nodes.a.id }} nodes.a.id',ids),'{{x.concat(nodes.b.id)}} {{ $json.nodes.b.id }} nodes.a.id');
  assert.equal(ed.remapNodes('nodes.a.records',ids),'nodes.b.records');
});

test('typing offers fields, then only the methods that fit the value before the dot',()=>{
  const fields=[{path:'client',label:'Start › Client',value:'Asha',type:'text'},{path:'total',label:'Start › Total',value:'150',type:'number'},
    {path:'createdAt',label:'Start › CreatedAt',value:'2027-01-04T10:00:00+05:30',type:'text'},{path:'customer.email',label:'Start › Email',value:'a@b.in',type:'text'},
    {path:'nodes.find.records.0.name',label:'Find › Name',value:'One',type:'text'},{path:'later',label:'Later'}];
  const at=text=>su.suggest(text,fields),names=text=>at(text)?.items.map(i=>i.insert)||[];
  assert.deepEqual(names('cli'),['client']);
  assert.deepEqual(su.suggest('cli',[...fields,{path:'nodes.s.client',label:'Start › Client'}]).items.map(i=>i.insert),['client'],'one field, listed once');
  assert.ok(names('client.').includes('toUpperCase()')&&!names('client.').includes('round(2)'));
  assert.deepEqual(names('total.ro'),['round(2)']);assert.equal(at('total.ro').from,6);
  assert.equal(names('createdAt.')[0],'format("dd MMM yyyy")');
  assert.ok(names('client.toNumber().').includes('add(1)'),'the type follows each step');
  assert.ok(names('client.length.').includes('add(1)'));
  assert.equal(names('customer.')[0],'email');
  assert.ok(names('nodes.find.records.').includes('first()'));
  assert.ok(names('later.').includes('toUpperCase()')&&names('later.').includes('round(2)'),'a step that has not run offers everything');
  assert.deepEqual(names('total.subtract(tot'),['total'],'fields inside brackets');
  assert.deepEqual(names('client.replace("a.'),[],'quiet inside quotes');assert.deepEqual(names('total | ro'),[]);assert.deepEqual(names('typo.'),[]);
  const replace=at('client.repl').items[0];assert.equal(replace.insert.slice(0,replace.caret),'replace("');
});

test('an expression is finished only when it is complete',()=>{
  assert.equal(su.openAt('Hi {{cli',8),5);assert.equal(su.openAt('Hi {{a}} x',10),null);assert.equal(su.openAt('Hi {',4),null);
  assert.deepEqual(su.closeOpen('Hi {{client.trim()',18),{text:'Hi {{client.trim()}}',caret:20});
  assert.equal(su.closeOpen('Hi {{client.trim(',17),null);assert.equal(su.closeOpen('Hi {{',5),null);assert.equal(su.closeOpen('{{a}}',3),null);
  assert.equal(su.unfinished('a {{b'),true);assert.equal(su.unfinished('a {{b}} c'),false);
});
