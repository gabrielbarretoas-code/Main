'use strict';
const $ = id => document.getElementById(id);
const titles = {painel:'Painel',registros:'Registros',lancamento:'Novo lançamento',cadastros:'Cadastros',conciliacao:'Conciliação'};
const types = {party:'Pessoas e empresas',account:'Contas financeiras',category:'Categorias'};
const currency = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money = n => currency.format(n/100);
const dateBR = d => d.split('-').reverse().join('/');
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const normal = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const cashDate = r => r.status === 'Realizado' && r.settledOn ? r.settledOn : r.date;
const sum = list => list.reduce((s,r)=>s+r.cents,0);
function node(tag,text='',style=''){const out=document.createElement(tag);out.textContent=text;if(style)out.className=style;return out;}
function button(label,run){const b=node('button',label,'secondary');b.type='button';b.onclick=run;return b;}
function note(text){$('notice').textContent=text;$('notice').hidden=!text;}
function emptyTable(body,cols,text){const tr=node('tr'),td=node('td',text,'hint');td.colSpan=cols;tr.append(td);body.append(tr);}
let data={rows:[],catalog:[],open:0},loaded=false,linked=false,page='',editing=null,matching=null,formID='',catalogKind='party',recordLimit=35,matchLimit=35;
const f=$('form'),field=k=>f.elements.namedItem(k);
for(const key of ['month','recordsMonth','reconMonth']) $(key).value=today().slice(0,7);
function apply(next){
  if(!Number.isSafeInteger(next.open)||!Array.isArray(next.rows))throw Error('A base selecionada é incompatível.');
  data={...next,catalog:next.catalog||[]};loaded=true;render();
}
function catalogEntries(kind){
  const names=new Map();
  for(const row of data.rows){const label=(row[kind]||'').trim();if(!label)continue;const k=normal(label),v=names.get(k)||{name:label,count:0};v.count++;names.set(k,v);}
  for(const item of data.catalog){if(item.kind!==kind)continue;const k=normal(item.name);if(!names.has(k))names.set(k,{name:item.name,count:0});}
  return [...names.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}
function suggestions(){
  for(const [list,key] of [['peers','party'],['accounts','account'],['cats','category']])$(list).replaceChildren(...catalogEntries(key).map(v=>new Option(v.name,v.name)));
  const labels=new Set(data.rows.map(r=>r.description).filter(Boolean));$('descs').replaceChildren(...[...labels].sort().map(v=>new Option(v,v)));
}
const storage=syncedCash;
// The standard file picker also works on phones. Consultations never upload data.
const workbookInput = document.createElement('input');
workbookInput.type = 'file';
workbookInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
workbookInput.hidden = true;
const consultButton = button('Consultar arquivo do OneDrive', () => workbookInput.click());
$('accessGate').append(consultButton, workbookInput);
const canEditFolder = typeof window.showDirectoryPicker === 'function';
workbookInput.onchange = async () => {
  const file = workbookInput.files[0];
  if (!file) return;
  consultButton.disabled = true;
  try {
    const next = await readWorkbook(file);
    if (!next.rows.length) throw Error('O arquivo escolhido não contém lançamentos.');
    linked = false;
    apply(next);
    $('connection').textContent = next.rows.length + ' lançamentos do arquivo · Somente consulta';
    route('painel');
  } catch (error) {
    note(errorText(error));
  } finally {
    consultButton.disabled = false;
    workbookInput.value = '';
  }
};
function access(){
  const needConnection=!linked;
  $('accessGate').hidden=!needConnection;
  $('enableEditor').hidden=!canEditFolder;
  $('accessGate').querySelector('h2').textContent=loaded?'Consulta do arquivo':'Abrir seu fluxo de caixa';
  consultButton.textContent=loaded?'Escolher outro arquivo':'Consultar arquivo do OneDrive';
  for(const name of Object.keys(titles)) $('page-'+name).hidden=!loaded || name!==page;
  $('newLink').hidden=!linked || page==='lancamento';
  $('enableEditor').textContent='Abrir pasta do caixa';
  $('accessText').textContent='' + (loaded ? 'O painel mostra os valores da planilha selecionada. Alterações gravadas separadamente na pasta Registros do caixa só aparecem no modo de edição por pasta.' : (canEditFolder ? 'Para lançar e editar, abra a pasta Fluxo de caixa sincronizada neste computador. Para consultar, selecione a planilha do OneDrive.' : 'Selecione a planilha do caixa em Arquivos ou OneDrive. A consulta abre neste navegador.')) ;
  $('launchEditor').hidden=true;
  $('editLink').hidden=true;
  for(const form of [f,$('catalogForm')])for(const control of form.elements)control.disabled=needConnection;
  $('reconcile').disabled=needConnection;
  if(linked && page==='lancamento' && location.hash.includes('/') && !editing)$('save').disabled=true;
}
function connected(fresh){
  linked=true;apply(fresh);$('connection').textContent='Base aberta · pasta do OneDrive';$('connect').hidden=true;$('reloadFolder').hidden=false;$('editLink').hidden=true;note('');access();
}
async function connect(){
  if(!linked)throw Error('Conecte o OneDrive antes de editar.');
}
$('enableEditor').onclick=async()=>{
  const b=$('enableEditor');b.disabled=true;
  try{connected(await syncedCash.pick());route(location.hash.slice(1));}
  catch(e){note(errorText(e));}finally{b.disabled=false;}
};
function errorText(e){
  if(e.name==='AbortError')return 'A seleção da pasta foi cancelada. Os dados digitados continuam na tela.';
  if(e.name==='SecurityError'||e.name==='NotAllowedError')return 'Abra o editor no Chrome e selecione a pasta sincronizada do OneDrive para gravar.';
  return e.message||'A operação não foi concluída.';
}
async function save(key,value,prior){
  await connect();
  if(!key.startsWith('@')){
    const existing=data.rows.find(r=>r.id===key)||null;
    if(JSON.stringify(existing)!==JSON.stringify(prior) && !(existing&&prior&&['date','cents','status','description','party','account','category','reference','settledOn'].every(k=>(existing[k]??'')===(prior[k]??''))))
      throw Error('O registro mudou desde a consulta. Reabra-o para conferir a versão atual.');
  }
  if(key.startsWith('@cad:') && catalogEntries(value.kind).some(v=>normal(v.name)===normal(value.name)))throw Error('Este nome já consta neste cadastro.');
  apply(await storage.save(key,value));
}
$('connect').onclick=()=>connect().catch(e=>note(errorText(e)));
$('reloadFolder').onclick=async()=>{try{apply(await storage.read());note('Dados atualizados.');}catch(e){note(errorText(e));}};
function route(path=location.hash.slice(1)){
  const [key,id]=path.split('/');
  page=Object.hasOwn(titles,key)?key:'painel';
  for(const name of Object.keys(titles))$('page-'+name).hidden=name!==page;
  for(const a of document.querySelectorAll('nav [data-route]')){if(a.dataset.route===page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  $('title').textContent=titles[page];document.title=titles[page]+' · Caixa Aquino';
  $('newLink').hidden=page==='lancamento';note('');
  if(page==='lancamento')initForm(id);
  render();access();window.scrollTo(0,0);
}
function go(key){
  if(window.self===window.top && location.hash!=='#'+key){
    try{history.pushState(null,'','#'+key);}catch(e){/* Some document previews have an opaque origin. */}
  }
  route(key);
}
for(const a of document.querySelectorAll('nav [data-route], #newLink')){
  a.addEventListener('click',e=>{e.preventDefault();go(a.getAttribute('href').slice(1));});
}
window.addEventListener('hashchange',()=>route());
window.addEventListener('popstate',()=>route());
function render(){
  if(page==='painel')dashboard();else if(page==='registros')records();else if(page==='cadastros')catalog();else if(page==='conciliacao')matches();
  suggestions();
}
function dashboard(){
  if(!loaded)return;
  const day=today(),s=daySummary(data,day),end=day.slice(0,7)+'-31';
  const book=data.open+s.realizedNet;
  $('todaydate').textContent=dateBR(day);$('actual').textContent=money(s.confirmed??book);$('actualTitle').textContent='Saldo realizado até hoje';
  $('actualnote').textContent=s.confirmed===null?'Abertura da base mais entradas e saídas realizadas até hoje.':'Saldo de abertura conferido e movimentos realizados desde a abertura.';
  $('proj').textContent=money(daySummary(data,end).projection);$('projectnote').textContent='Estimativa até o último dia do mês, incluindo os movimentos previstos.';
  const month=$('month').value;if(!month)return;
  const begin=month+'-01',days=new Date(+month.slice(0,4),+month.slice(5),0).getDate(),prev=new Date(Date.parse(begin+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const all=data.rows.filter(r=>cashDate(r).startsWith(month)&&r.status!=='Cancelado');
  const at=d=>daySummary(data,d).projection,opening=at(prev),closing=at(month+'-'+days);
  $('stats').replaceChildren(...[['Abertura projetada',opening],['Entradas do mês',sum(all.filter(r=>r.cents>0))],['Saídas do mês',sum(all.filter(r=>r.cents<0))],['Fechamento projetado',closing]].map(([label,v],i)=>{const c=node('article','',i===3?'accent':'');c.append(node('label',label),node('strong',money(v)));return c;}));
  const line=[opening,...Array.from({length:days},(_,i)=>at(month+'-'+String(i+1).padStart(2,'0')))];
  const lo=Math.min(...line),hi=Math.max(...line),points=line.map((v,i)=>(15+870*i/days)+','+(110-90*(v-lo)/(hi-lo||1))).join(' ');
  const svg=$('chart');svg.setAttribute('viewBox','0 0 900 125');svg.setAttribute('preserveAspectRatio','none');svg.innerHTML='<path d="M15 110H885 M15 65H885 M15 20H885" stroke="#dfe9e4" fill="none"/><polygon points="15,120 '+points+' 885,120" fill="#dcefe5"/><polyline points="'+points+'" stroke="#227456" stroke-width="3" fill="none"/>';
  $('first').textContent='Abertura · '+money(opening);$('last').textContent=days+'/'+month.slice(5)+' · '+money(closing);
}
function statusCell(r){
  const cell=node('td'),select=document.createElement('select');
  select.setAttribute('aria-label','Situação de '+r.description);
  for(const state of ['Realizado','Previsto','A conferir','Cancelado'])select.add(new Option(state,state));
  select.value=r.status;select.disabled=!!r.matched||!linked;
  select.onchange=async()=>{
    const status=select.value;select.disabled=true;
    try{
      if(status==='Realizado'&&(r.settledOn||r.date)>today())throw Error('A data deste movimento é futura. Ajuste a data antes de marcá-lo como realizado.');
      await save(r.id,{...r,status},r);note('Situação salva.');
    } catch(e){select.value=r.status;note(errorText(e));}
    finally{select.disabled=!!r.matched||!linked;}
  };
  cell.append(select);return cell;
}
function records(){
  const month=$('recordsMonth').value,filter=$('filter').value,q=normal($('search').value);
  const items=data.rows.filter(r=>r.date.startsWith(month)&&(!filter||r.status===filter)&&normal([r.party,r.description,r.account,r.reference].join(' ')).includes(q)).sort((a,b)=>b.date.localeCompare(a.date)||b.order-a.order);
  $('count').textContent=items.length+' movimentos';const body=$('body');body.replaceChildren();
  for(const r of items.slice(0,recordLimit)){const tr=node('tr'),action=node('td');action.append(button('Abrir',()=>go('lancamento/'+encodeURIComponent(r.id))));tr.append(node('td',dateBR(r.date),'datestr'),node('td',r.party||'A identificar'),node('td',r.description),statusCell(r),node('td',money(r.cents),'money '+(r.cents>0?'positive':'negative')),action);body.append(tr);}
  if(!items.length)emptyTable(body,6,'Nenhum registro para os filtros selecionados.');$('more').hidden=items.length<=recordLimit;
}
function initForm(id){
  editing=id?data.rows.find(r=>r.id===id)||null:null;formID=editing?.id||crypto.randomUUID();f.reset();$('categoryInline').hidden=true;
  const r=editing;field('date').value=r?.date||today();
  if(r){for(const k of ['party','description','status','category','account','reference'])field(k).value=r[k]||'';field('kind').value=r.cents<0?'Saída':'Entrada';field('amount').value=Math.abs(r.cents)/100;}
  $('formtitle').textContent=r?'Editar lançamento':'Dados do lançamento';$('title').textContent=r?'Editar lançamento':'Novo lançamento';
  $('formnote').textContent=r?.source?'Origem · '+r.source:'Escolha a situação de acordo com o movimento no extrato.';
  $('save').textContent='Salvar lançamento';$('save').disabled=!!id&&!r;if(id&&!r)$('formnote').textContent='Este lançamento não está disponível na base aberta.';
}
$('addCategory').onclick=()=>{$('categoryInline').hidden=false;$('categoryName').value=field('category').value;$('categoryName').focus();};
$('cancelCategory').onclick=()=>{$('categoryInline').hidden=true;field('category').focus();};
async function useCategory(){
  const name=$('categoryName').value.trim(),b=$('useCategory');
  if(!name)throw Error('Informe o nome da nova categoria.');
  b.disabled=true;
  try{
    const known=catalogEntries('category').find(x=>normal(x.name)===normal(name));
    if(!known)await save('@cad:category:'+encodeURIComponent(normal(name)),{kind:'category',name},null);
    field('category').value=known?.name||name;$('categoryInline').hidden=true;
    $('formnote').textContent=known?'Categoria selecionada.':'Categoria cadastrada e selecionada.';
  }finally{b.disabled=false;}
}
$('useCategory').onclick=()=>useCategory().catch(e=>{$('formnote').textContent=errorText(e);});
$('categoryName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('useCategory').click();}});
$('cancel').onclick=()=>go('registros');
f.onsubmit=async e=>{
  e.preventDefault();const b=$('save');b.disabled=true;
  try{
    if(!$('categoryInline').hidden)await useCategory();
    const r={...editing,id:formID,order:editing?.order??data.rows.length};
    for(const k of ['party','date','description','status','category','account','reference'])r[k]=field(k).value.trim();
    r.cents=Math.round(Number(field('amount').value)*100)*(field('kind').value==='Saída'?-1:1);
    if(!r.party||!r.description||!Number.isSafeInteger(r.cents)||!r.cents)throw Error('Informe a pessoa, a descrição e o valor.');
    if(editing?.matched && ['date','cents','status','account','reference'].some(k=>(editing[k]??'')!==(r[k]??'')))throw Error('Os dados bancários deste registro já foram conciliados. Preserve a baixa e registre eventuais ajustes separadamente.');
    if(r.status==='Realizado' && (r.settledOn||r.date)>today())throw Error('Um movimento realizado precisa ter data efetiva até hoje.');
    await save(r.id,r,editing);$('recordsMonth').value=r.date.slice(0,7);go('registros');note('Lançamento salvo.');
  }catch(err){$('formnote').textContent=errorText(err);}finally{b.disabled=false;}
};
function catalog(){
  const q=normal($('catalogSearch').value),items=catalogEntries(catalogKind).filter(x=>normal(x.name).includes(q));
  $('catalogCount').textContent=items.length+' nomes';const box=$('catalogList');box.replaceChildren();
  for(const [k] of Object.entries(types))$('tab-'+k).setAttribute('aria-pressed',String(k===catalogKind));
  for(const item of items){const row=node('div','','cardline');row.append(node('span',item.name),node('span',item.count+' registros','mini'));box.append(row);}
  if(!items.length)box.append(node('p','Nenhum cadastro encontrado.','hint'));
}
for(const [k,label] of Object.entries(types)){const b=button(label,()=>{catalogKind=k;$('catalogKind').value=k;$('catalogSearch').value='';catalog();});b.id='tab-'+k;$('catalogTabs').append(b);}
$('catalogForm').onsubmit=async e=>{
  e.preventDefault();const b=e.submitter;b.disabled=true;
  try{const kind=$('catalogKind').value,name=$('catalogName').value.trim();
    if(!name)throw Error('Informe o nome do cadastro.');
    if(catalogEntries(kind).some(x=>normal(x.name)===normal(name)))throw Error('Este nome já consta neste cadastro.');
    await save('@cad:'+kind+':'+encodeURIComponent(normal(name)),{kind,name},null);catalogKind=kind;$('catalogSearch').value='';$('catalogName').value='';catalog();note('Cadastro salvo. O nome já aparece nas sugestões.');
  }catch(err){note(errorText(err));}finally{b.disabled=false;}
};
function matches(){
  const done=$('reconFilter').value==='done',q=normal($('reconSearch').value),month=$('reconMonth').value;
  const list=data.rows.filter(r=>r.status!=='Cancelado'&&(!!r.matched===done)&&(done?cashDate(r):r.date).startsWith(month)&&normal([r.description,r.party,r.account,r.reference].join(' ')).includes(q)).sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order);
  const body=$('reconBody');body.replaceChildren();$('reconCount').textContent=list.length+(done?' conciliados':' pendentes de conferência');
  for(const r of list.slice(0,matchLimit)){const tr=node('tr'),action=node('td');action.append(button(done?'Ver registro':'Conferir',()=>done?go('lancamento/'+encodeURIComponent(r.id)):openMatch(r)));tr.append(node('td',dateBR(done?cashDate(r):r.date),'datestr'),node('td',r.description),node('td',r.account||'—'),node('td',money(r.cents),'money'),node('td',done?'Conciliado':r.status),action);body.append(tr);}
  if(!list.length)emptyTable(body,6,done?'Nenhum movimento conciliado neste filtro.':'Nenhum movimento pendente neste filtro.');$('reconMore').hidden=list.length<=matchLimit;
}
function openMatch(r){
  matching=r;$('reconcileForm').reset();$('matchText').textContent=r.description+' · '+money(r.cents);
  $('matchDate').max=today();$('matchDate').value=r.date<=today()?r.date:today();$('matchAccount').value=r.account||'';$('matchRef').value=r.reference||'';$('matchNote').textContent='Confira o valor e o identificador no extrato antes de confirmar.';$('matchDialog').showModal();
}
$('matchCancel').onclick=()=>$('matchDialog').close();
$('reconcileForm').onsubmit=async e=>{
  e.preventDefault();const b=e.submitter;b.disabled=true;
  try{const r=matching,settledOn=$('matchDate').value,account=$('matchAccount').value.trim(),reference=$('matchRef').value.trim();
    if(!r||!account||!reference||!settledOn||settledOn>today())throw Error('Informe data efetiva, conta e referência válidas.');
    if(Math.round(Number($('matchValue').value)*100)!==Math.abs(r.cents))throw Error('O valor diverge do lançamento. Confira a diferença antes de dar baixa.');
    const duplicate=()=>data.rows.some(x=>x.id!==r.id&&x.matched&&normal(x.account)===normal(account)&&normal(x.reference)===normal(reference));
    if(duplicate())throw Error('Essa referência já foi conciliada nesta conta.');await connect();if(duplicate())throw Error('Essa referência já foi conciliada nesta conta.');
    await save(r.id,{...r,status:'Realizado',settledOn,account,reference,matched:true},r);$('matchDialog').close();note('Movimento conciliado e salvo.');matches();
  }catch(err){$('matchNote').textContent=errorText(err);}finally{b.disabled=false;}
};
$('reconcile').onclick=()=>{$('anchorDay').max=today();$('anchorDay').value=data.anchor?.day||today();$('anchorAmount').value=data.anchor?data.anchor.cents/100:'';$('anchorNote').textContent='Use o saldo de abertura do extrato, antes dos movimentos do dia.';$('anchorDialog').showModal();};
$('anchorCancel').onclick=()=>$('anchorDialog').close();
$('anchorForm').onsubmit=async e=>{e.preventDefault();const b=$('anchorSubmit');b.disabled=true;try{const day=$('anchorDay').value,cents=Math.round(100*Number($('anchorAmount').value));if(!day||day>today()||!Number.isSafeInteger(cents))throw Error('Confira a data e o saldo.');await save('@abertura',{day,cents},null);$('anchorDialog').close();note('Saldo de abertura salvo.');}catch(err){$('anchorNote').textContent=errorText(err);}finally{b.disabled=false;}};
$('more').onclick=()=>{recordLimit+=35;records();};$('reconMore').onclick=()=>{matchLimit+=35;matches();};
$('month').oninput=dashboard;for(const k of ['recordsMonth','search','filter'])$(k).oninput=()=>{recordLimit=35;records();};
$('catalogSearch').oninput=catalog;for(const k of ['reconMonth','reconSearch','reconFilter'])$(k).oninput=()=>{matchLimit=35;matches();};
route();

storage.restore().then(fresh=>{
  if(fresh&&!loaded){connected(fresh);route(location.hash.slice(1));}
}).catch(e=>note(errorText(e)));
