export function bounds(item){
  const d=item.data,rot=['90°','270°'].includes(d.angle);
  return {x:Number(d.x),y:Number(d.y),w:Number(rot?d.depth:d.width),h:Number(rot?d.width:d.depth)};
}
export function overlaps(plan,objects){
  const messages=[];
  for(const [i,obj] of objects.entries()){
    const b=bounds(obj);
    if(b.x+b.w>Number(plan.data.width)+1e-8||b.y+b.h>Number(plan.data.depth)+1e-8)messages.push(obj.data.name+' dépasse le plan.');
    for(const other of objects.slice(i+1)){
      const c=bounds(other);
      if(b.x<c.x+c.w-1e-8&&c.x<b.x+b.w-1e-8&&b.y<c.y+c.h-1e-8&&c.y<b.y+b.h-1e-8)messages.push(obj.data.name+' et '+other.data.name+' se chevauchent.');
    }
  }return messages;
}
