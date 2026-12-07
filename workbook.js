async function readWorkbook(file) {
 if(file.size>24000000)throw Error('Selecione um controle de até 24 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()), v=new DataView(bytes.buffer), files=new Map(), td=new TextDecoder();
 let end=bytes.length-22;
 while(end>=0 && end>=bytes.length-65557 && v.getUint32(end,true)!==0x06054b50)end--;
 if(end<0||v.getUint32(end,true)!==0x06054b50)throw Error('Arquivo Excel inválido.');
 let off=v.getUint32(end+16,true);
 for(let i=0;i<v.getUint16(end+10,true);i++){const n=v.getUint16(off+28,true);
 files.set(td.decode(bytes.subarray(off+46,off+46+n)),{p:v.getUint32(off+42,true),m:v.getUint16(off+10,true),size:v.getUint32(off+20,true),len:v.getUint32(off+24,true)});
 off+=46+n+v.getUint16(off+30,true)+v.getUint16(off+32,true);}
 async function xml(path){let f=files.get(path);if(!f||f.len>32000000)throw Error('Estrutura do controle incompatível.');
 let a=f.p+30+v.getUint16(f.p+26,true)+v.getUint16(f.p+28,true),b=new Blob([bytes.subarray(a,a+f.size)]);
 let str=f.m===0?await b.text():await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
 return new DOMParser().parseFromString(str,'application/xml');}
 const wb=await xml('xl/workbook.xml'),rels=await xml('xl/_rels/workbook.xml.rels'),norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const list=(x,tag)=>Array.from(x.getElementsByTagName(tag)),strings=files.has('xl/sharedStrings.xml')?list(await xml('xl/sharedStrings.xml'),'si').map(x=>list(x,'t').map(t=>t.textContent).join('')):[];
 async function sheet(name){let s=list(wb,'sheet').find(x=>norm(x.getAttribute('name'))===name);if(!s)throw Error('Selecione o controle com as abas Lançamentos e Parâmetros.');
 let path=list(rels,'Relationship').find(x=>x.getAttribute('Id')===s.getAttribute('r:id')).getAttribute('Target');return xml(path.startsWith('/')?path.slice(1):'xl/'+path);}
 function val(c){if(!c)return '';let x=c.getElementsByTagName('v')[0]?.textContent||'';return c.getAttribute('t')==='s'?strings[Number(x)]:c.getAttribute('t')==='inlineStr'?list(c,'t').map(t=>t.textContent).join(''):x;}
 let p=await sheet('parametros'),l=await sheet('lancamentos'),opening=val(p.querySelector('c[r="B5"]'));if(!opening||!Number.isFinite(+opening))throw Error('Saldo inicial indisponível.');
 let rows=[],hdr=new Map();
 for(const r of list(l,'row')){let cells=new Map(list(r,'c').map(c=>[c.getAttribute('r').replace(/\d/g,''),val(c)]));
 if(!hdr.size){if([...cells.values()].some(x=>norm(x)==='descricao'))hdr=new Map([...cells].map(([c,t])=>[norm(t),c]));continue;}
 const get=(...names)=>names.map(n=>cells.get(hdr.get(n))).find(x=>x!==undefined&&x!=='')||'';
 let d=get('data'),n=get('valor');if(d===''&&n==='')continue;if(!d||n===''||!Number.isFinite(+n))throw Error('Dados incompletos na linha '+r.getAttribute('r'));
 let date=/^\d{4}-\d{2}-\d{2}/.test(d)?d.slice(0,10):new Date(Date.UTC(1899,11,30)+Math.round(+d)*86400000).toISOString().slice(0,10);
 rows.push({id:'excel-'+r.getAttribute('r'),date,cents:Math.round(+n*100),description:get('descricao'),party:get('pago a / recebido de','favorecido / pagador','favorecido','contraparte'),category:get('categoria'),status:get('situacao')||'A conferir',source:get('origem'),account:get('conta','conta bancaria'),order:rows.length});}
 if(!hdr.size)throw Error('Cabeçalho de lançamentos não localizado.');
 if (list(wb,'sheet').some(x=>norm(x.getAttribute('name'))==='registrar')) {
   const manual=await sheet('registrar');
   for (const row of list(manual,'row')) {
     const pos=Number(row.getAttribute('r'));if(pos<7)continue;
     const cells=Object.fromEntries(list(row,'c').map(c=>[c.getAttribute('r').replace(/\d/g,''),val(c)]));
     if (!['A','B','C','D','E','F','H','I','J','K'].some(c=>cells[c])) continue;
     if (!cells.A || !['Entrada','Saída'].includes(cells.B) || !cells.C || !cells.D ||
         !Number.isFinite(+cells.E) || +cells.E<=0 || !['Previsto','Realizado','Cancelado','A conferir'].includes(cells.F) || (cells.J==='Assistente' && !cells.K))
       throw Error('Confira o lançamento incompleto na aba Registrar, linha '+pos+'.');
     const date=/^\d{4}-\d{2}-\d{2}/.test(cells.A)?cells.A.slice(0,10):new Date(Date.UTC(1899,11,30)+Math.round(+cells.A)*86400000).toISOString().slice(0,10);
     rows.push({id:'registrar-'+pos,date,cents:Math.round(+cells.E*100)*(cells.B==='Saída'?-1:1),description:cells.D,party:cells.C,category:cells.H||'',status:cells.F,account:cells.I||'',source:'Registrar!'+pos,order:rows.length});
   }
 }
 return {open:Math.round(+opening*100),rows};}
