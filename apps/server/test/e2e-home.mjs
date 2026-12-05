import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Serveur de développement dédié, avec HOME_ENABLED=true.
const base = new URL(process.env.API_URL || 'http://127.0.0.1:8080');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw Error('Serveur de test local requis.');
async function call(method, path, status, token, body) {
  const response = await fetch(new URL(path,base), {method,headers:{
    ...(token && {authorization:'Bearer '+token}), ...(body && {'content-type':'application/json'})
  },body:body && JSON.stringify(body)});
  assert.equal(response.status,status,method+' '+path);
  return response.status === 204 ? null : response.json();
}
async function account() {
  const username = 'h'+randomUUID().replaceAll('-','').slice(0,12);
  const credentials = {username,password:'temporary-local-test'};
  await call('POST','/v1/auth/register',201,null,{...credentials,displayName:'Test Home',acceptTerms:true});
  return (await call('POST','/v1/auth/login',200,null,credentials)).accessToken;
}
const a = await account(), b = await account();
const root = '/v1/home/properties', id = randomUUID(), url = root+'/'+id;
const doc = {name:'Départ',zone:'Europe/Paris',contractEnd:'2027-01-31',version:0,
  inspections:[{id:randomUUID(),at:'2027-01-30T09:00:00Z',note:'Clés'}]};
await call('GET',root,401);
const created = await call('PUT',url,201,a,doc);
assert.equal(created.version,1);
assert.deepEqual(created.inspections,doc.inspections);
await call('PUT',root+'/'+randomUUID(),201,a,{...doc,name:'Arrivée',contractEnd:null,inspections:[]});
assert.equal((await call('GET',root,200,a)).items.length,2);
assert.equal((await call('GET',root,200,b)).items.length,0);
await call('PUT',url,409,b,{...doc,version:1});
await call('DELETE',url+'?version=1',404,b);
await call('PUT',url,400,a,{...doc,contractEnd:'2027-02-29'});
await call('PUT',url,400,a,{...doc,inspections:[...doc.inspections,...doc.inspections]});
await call('PUT',url,200,a,{...doc,version:1,contractEnd:null,inspections:[]});
await call('PUT',url,409,a,{...doc,version:1});
await call('DELETE',url+'?version=1',409,a);
await call('DELETE',url+'?version=2',204,a);
assert.equal((await call('GET',root,200,a)).items.length,1);
console.log('Multi-logements, échéances, conflits et isolation des comptes validés.');
