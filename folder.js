/* The original workbook is read-only. Each edit gets a separate journal file. */
const syncedCash = (() => {
  let directory, workbook, journal, seen = new Map(), fingerprint, version = '';
  const states = ['Realizado', 'Previsto', 'A conferir', 'Cancelado'];
  const clean = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  function validEvent(key,value) {
    if(key==='@abertura')return validDay(value?.day)&&Number.isSafeInteger(value.cents);
    if(key.startsWith('@cad:'))return value && ['party','category','account'].includes(value.kind) && typeof value.name==='string' && value.name.trim().length>0 && value.name.length<=120 && key==='@cad:'+value.kind+':'+encodeURIComponent(clean(value.name.trim()));
    return validRow(value)&&value.id===key&&(!value.settledOn||validDay(value.settledOn));
  }
  function validRow(row) {
    return row && typeof row.id === 'string' && validDay(row.date) && Number.isSafeInteger(row.cents) && states.includes(row.status) && ['description','party','account','category'].every(key=>typeof row[key]==='string');
  }
  // Remember only the permission handle. The financial records stay in OneDrive.
  async function handleStore(mode, action) {
    const db = await new Promise((resolve,reject) => {
      const req=indexedDB.open('caixa-permissao',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('permissoes');
      req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
    });
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('permissoes',mode),req=action(tx.objectStore('permissoes'));
        tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
      });
    } finally {db.close();}
  }
  let remembered;
  async function restore(){
    try {remembered=await handleStore('readonly',store=>store.get('pasta'));} catch {return null;}
    if(!remembered || await remembered.queryPermission({mode:'readwrite'})!=='granted')return null;
    return openDirectory(remembered);
  }
  async function pick() {
    if (!window.showDirectoryPicker) throw Error('Abra o painel em uma aba do Chrome ou Edge no computador para selecionar a pasta sincronizada.');
    if(remembered && await remembered.requestPermission({mode:'readwrite'})==='granted'){
      try {return await openDirectory(remembered);}catch(e){if(e.name!=='NotFoundError')throw e;}
    }
    const dir=await window.showDirectoryPicker({id:'aquino-caixa',mode:'readwrite'});
    const fresh=await openDirectory(dir);
    remembered=dir;
    try{await handleStore('readwrite',store=>store.put(dir,'pasta'));}catch{}
    return fresh;
  }
  async function openDirectory(dir){
    const candidates = [];
    for await (const item of dir.values()) {
      if (item.kind === 'file' && /^controle de fluxo de caixa.*\.xlsx$/.test(clean(item.name))) candidates.push(item);
    }
    if (candidates.length !== 1) throw Error('Selecione a pasta do OneDrive que contém um único arquivo Controle de fluxo de caixa (.xlsx).');
    directory = dir; workbook = candidates[0]; journal = undefined; fingerprint = undefined;
    try { journal = await dir.getDirectoryHandle('Registros do caixa'); }
    catch (e) { if (e.name !== 'NotFoundError') throw e; }
    return read();
  }
  async function read() {
    const file = await workbook.getFile(), mark = file.lastModified + '/' + file.size;
    const data = await readWorkbook(file);
    data.catalog = [];
    const catalog = new Map();
    const records = new Map(data.rows.map(r=>[r.id, r])), edits = [], names = [];
    if (!journal) {
      try { journal = await directory.getDirectoryHandle('Registros do caixa'); }
      catch(e) { if(e.name !== 'NotFoundError') throw e; }
    }
    if (journal) for await (const entry of journal.values()) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
      const ev = JSON.parse(await (await entry.getFile()).text());
      if (ev.schema !== 1 || typeof ev.id !== 'string' || entry.name !== ev.id + '.json' || typeof ev.key !== 'string' ||
          !(ev.parent === null || typeof ev.parent === 'string') ||
          !validEvent(ev.key,ev.value))
        throw Error('O histórico contém um registro incompatível. A gravação foi pausada.');
      edits.push(ev); names.push(entry.name);
    }
    const chains = new Map(), heads = new Map();
    for (const ev of edits) {
      if (!chains.has(ev.key)) chains.set(ev.key, new Map());
      const chain = chains.get(ev.key);
      if (chain.has(ev.parent)) throw Error('Duas sessões editaram o mesmo lançamento. As versões estão preservadas em Registros do caixa. A gravação foi pausada para conferência.');
      chain.set(ev.parent, ev);
    }
    for (const [key, chain] of chains) {
      let head = null, applied = 0;
      while (chain.has(head) && applied <= chain.size) {
        const ev = chain.get(head);
        if (key === '@abertura') data.anchor = ev.value; else if(key.startsWith('@cad:'))catalog.set(key,ev.value);else records.set(key,ev.value);
        head = ev.id; applied++;
      }
      if (applied !== chain.size) throw Error('Sincronização do histórico incompleta. Aguarde o OneDrive e reabra a pasta.');
      heads.set(key,head);
    }
    data.catalog=[...catalog.values()];data.rows = Array.from(records.values());seen = heads;fingerprint=mark;version=names.sort().join('|');return data;
  }
  async function save(key,value) {
    const prior = seen.get(key) || null, mark = fingerprint, before = version;
    const latest = await read();
    if (mark !== fingerprint || before !== version) {
      apply(latest);
      throw Error('Há alterações mais recentes. Feche e reabra o lançamento para conferir antes de salvar.');
    }
    if (!journal) journal=await directory.getDirectoryHandle('Registros do caixa',{create:true});
    const id = crypto.randomUUID(),entry=await journal.getFileHandle(id+'.json',{create:true});
    const f=await entry.createWritable();await f.write(JSON.stringify({schema:1,id,key,parent:prior,value}));await f.close();
    return read();
  }
  return {pick,read,save,restore};
})();
