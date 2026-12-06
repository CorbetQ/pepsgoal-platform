// Le serveur doit confirmer l’identité avant tout envoi d'une mutation en attente.
export class BookQueue{
  constructor(request){this.request=request;this.user=null;}
  prefix(){if(!this.user)throw Error('Compte indisponible.');return 'pepshome.account.'+this.user+'.';}
  key(id){return this.prefix()+'book.'+id;}
  get(id){return JSON.parse(localStorage.getItem(this.key(id))||'null');}
  put(id,row){localStorage.setItem(this.key(id),JSON.stringify(row));}
  lock(id,fn){return navigator.locks.request(this.key(id),fn);}
  async identify(){const me=await this.request('/v1/home/me');if(me.id!==this.user)throw Error('Le compte actif a changé. Reconnectez-vous.');}
  async read(id){
    return this.lock(id,async()=>{
      const prev=this.get(id);if(prev?.pending)return {records:prev.records,version:prev.local,status:prev.conflict?'Conflit de synchronisation':'Modifications en attente'};
      try{const b=await this.request('/v1/home/properties/'+id+'/book');this.put(id,{base:b.version,local:b.version,records:b.records});return b;}
      catch(e){if(!e.status && prev)return {records:prev.records,version:prev.local,status:'Consultation hors ligne'};throw e;}
    });
  }
  async stage(id,revision,records){
    await this.lock(id,async()=>{
      const old=this.get(id);if(!old||old.local!==revision||old.conflict)throw Error('Le dossier a changé. Actualisez-le.');
      this.put(id,{base:old.base,local:old.local+1,pending:true,records});
    });
    try{await this.flush(id);}catch(e){if(e.status && e.status!==409)throw e;}
  }
  async flush(id){return this.lock(id,async()=>{
    const row=this.get(id);if(!row?.pending||row.conflict)return;
    await this.identify();
    try{const saved=await this.request('/v1/home/properties/'+id+'/book','PUT',{version:row.base,records:row.records});
      this.put(id,{base:saved.version,local:saved.version,records:saved.records});}
    catch(e){if([400,404,409].includes(e.status))this.put(id,{...row,conflict:true});throw e;}
  });}
  pending(){const prefix=this.prefix()+'book.';return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>k.slice(prefix.length)).filter(id=>this.get(id)?.pending);}
  async reconnect(){for(const id of this.pending()){try{await this.flush(id);}catch(e){if(![400,404,409].includes(e.status))throw e;}}}
  async discard(id){await this.lock(id,async()=>{if(!this.get(id)?.conflict)return;await this.identify();localStorage.removeItem(this.key(id));});}
}
