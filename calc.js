function daySummary(data,day){
 const dated=data.rows.map(r=>r.status==='Realizado'&&r.settledOn?{...r,date:r.settledOn}:r);
 const past=dated.filter(r=>r.date<=day&&r.status!=='Cancelado');
 const sum=a=>a.reduce((t,r)=>t+r.cents,0);
 const realized=past.filter(r=>r.status==='Realizado');
 const pending=past.filter(r=>r.status!=='Realizado');
 const a=data.anchor;const hasAnchor=a&&a.day<=day&&Number.isSafeInteger(a.cents);
 const effective=hasAnchor?a.cents+sum(realized.filter(r=>r.date>=a.day)):data.openConfirmed===true?data.open+sum(realized):null;
 return {realizedNet:sum(realized),confirmed:effective,projection:hasAnchor?a.cents+sum(past.filter(r=>r.date>=a.day)):data.open+sum(past),pending:sum(pending),pendingCount:hasAnchor?pending.filter(r=>r.date>=a.day).length:pending.length,todayIn:sum(realized.filter(r=>r.date===day&&r.cents>0)),todayOut:sum(realized.filter(r=>r.date===day&&r.cents<0))};}
