import {confirmAction} from './confirmation.js';
export function privacy(pane,ui){
  const {node,action,form,field,request,loggedIn,homes,read,file}=ui;
  const panel=node('article');panel.append(node('h2','Mes données'),node('p',loggedIn()?'Les dossiers du compte sont privés. Les invitations et les partages avec Peps Suite se gèrent séparément.':'Les dossiers invités restent dans ce navigateur. La suppression des données du site les efface.'));
  panel.append(action('Exporter mes logements en JSON',async()=>{
    const result=[];
    for(const h of homes().filter(h=>!h.share)){
      const book=await read(h);const attachments=[];
      for(const d of book.records.filter(r=>r.kind==='document')){
        const f=await file(h,d.id);if(f)attachments.push({documentId:d.id,version:f.version,mime:f.mime,content:f.content});
      }
      result.push({id:h.id,name:h.name,zone:h.zone,archived:Boolean(h.archived),contractEnd:h.contractEnd,inspections:h.inspections,records:book.records,attachments});
    }
    const a=node('a'),url=URL.createObjectURL(new Blob([JSON.stringify({schemaVersion:1,properties:result},null,2)],{type:'application/json'}));a.href=url;a.download='PepsHome-export.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }));
  if(loggedIn())panel.append(action('Appareils et sessions',async()=>{
    const {items}=await request('/v1/suite/sessions');const s=node('div');
    for(const r of items)s.append(node('p',r.device+' · '+new Date(r.createdAt).toLocaleDateString('fr')),action('Révoquer cette session',async()=>{
      if(await confirmAction('Révoquer le renouvellement de cette session ?')){await request('/v1/suite/sessions/'+r.id,'DELETE');ui.render();}
    }));
    s.append(action('Déconnecter tous les appareils',async()=>{if(await confirmAction('Révoquer toutes les sessions PepsGoal et PepsHome ? Les accès déjà émis expirent sous 15 minutes.')){
      await request('/v1/suite/sessions/revoke-all','POST',{confirm:true});await ui.logout();}}));panel.append(s);
  }));
  panel.append(action('Supprimer mes données PepsHome',()=>form('Effacer les données PepsHome',[
    node('p','Les logements, rendez-vous, dossiers et fichiers de cet espace seront supprimés. Pour confirmer, saisissez SUPPRIMER PEPSHOME.'),
    field('confirm','Confirmation','text','',true)],async d=>{
      if(d.get('confirm')!=='SUPPRIMER PEPSHOME')throw Error('Confirmation incorrecte.');await ui.erase();
    },'Supprimer définitivement')));pane.append(panel);
}
