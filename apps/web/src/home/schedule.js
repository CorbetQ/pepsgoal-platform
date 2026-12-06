const dateParts = new Intl.DateTimeFormat('fr', {dateStyle:'full', timeZone:'UTC'});
const monthTitle = new Intl.DateTimeFormat('fr', {month:'long', year:'numeric', timeZone:'UTC'});

function civil(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const day = new Date(value + 'T12:00:00Z');
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0,10) === value ? day : null;
}

function clock(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function button(label, run) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label;
  b.addEventListener('click',run);
  return b;
}

export function scheduleControl(label, input, kind) {
  const withDate = kind !== 'time';
  const withTime = kind !== 'date';
  const format = withDate && withTime ? 'AAAA-MM-JJTHH:mm' : withDate ? 'AAAA-MM-JJ' : 'HH:mm';
  input.type = 'text';
  input.placeholder = format;
  const valid = () => {
    const [day, time] = input.value.split('T');
    const ok = (!withDate || !!civil(day)) && (!withTime || clock(withDate ? time : day))
      && (kind === 'datetime-local' ? input.value.length === 16 : !input.value.includes('T'));
    input.setCustomValidity(!input.value || ok ? '' : 'Vérifiez la saisie au format ' + format + '.');
  };
  valid(); input.addEventListener('input',valid);
  const title = label.textContent;
  const wrapper = document.createElement('div'); wrapper.className = 'schedule-field';
  const open = button(withDate ? 'Calendrier' : 'Choisir l’heure', () => {
    const dialog = document.createElement('dialog'); dialog.className = 'schedule-dialog';
    const form = document.createElement('form'); form.method = 'dialog';
    const heading = document.createElement('h2'); heading.textContent = title;
    heading.id = 'schedule-title';dialog.setAttribute('aria-labelledby',heading.id);
    const body = document.createElement('div'); body.className = 'schedule-body';
    const now = new Date();
    const localDate = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
    let selected = civil(input.value.slice(0,10)) || civil(localDate);
    let first = new Date(selected); first.setUTCDate(1);
    const calendar = document.createElement('div');
    function draw() {
      const strip = document.createElement('div'); strip.className = 'month-strip';
      const name = document.createElement('strong'); name.textContent = monthTitle.format(first);
      const shift = delta => { first.setUTCMonth(first.getUTCMonth()+delta); draw();
        calendar.querySelector(delta < 0 ? '.previous' : '.next').focus(); };
      const prior=button('‹',()=>shift(-1)), next=button('›',()=>shift(1));
      prior.className='previous'; next.className='next';
      prior.setAttribute('aria-label','Mois précédent');next.setAttribute('aria-label','Mois suivant');
      prior.disabled = first.getUTCFullYear()===1 && first.getUTCMonth()===0;
      next.disabled = first.getUTCFullYear()===9999 && first.getUTCMonth()===11;
      strip.append(prior,name,next);
      const grid=document.createElement('div');grid.className='month-grid';
      for(const day of ['lu','ma','me','je','ve','sa','di']) {
        const name=document.createElement('small');name.textContent=day;grid.append(name);
      }
      for(let i=0;i<(first.getUTCDay()+6)%7;i++)grid.append(document.createElement('span'));
      const day=new Date(first);
      while(day.getUTCMonth()===first.getUTCMonth()) {
        const current=new Date(day);
        const item=button(String(current.getUTCDate()),()=>{
          selected=current;
          for(const cell of grid.querySelectorAll('button'))cell.setAttribute('aria-pressed',String(cell===item));
        });
        item.setAttribute('aria-label',dateParts.format(day));
        item.setAttribute('aria-pressed',String(day.getTime()===selected.getTime()));
        grid.append(item);day.setUTCDate(day.getUTCDate()+1);
      }
      calendar.replaceChildren(strip,grid);
    }
    if(withDate){draw();body.append(calendar);}
    const initialTime=kind==='time'?input.value:input.value.split('T')[1];
    const parts=(clock(initialTime)?initialTime:'09:00').split(':');
    function number(label, max, value) {
      const container=document.createElement('label');container.textContent=label;
      const n=document.createElement('input');n.type='text';n.inputMode='numeric';n.required=true;
      n.pattern=max===23?'([01]?[0-9]|2[0-3])':'[0-5]?[0-9]';n.maxLength=2;n.value=value;
      container.append(n);return [container,n];
    }
    const [hours,hour]=number('Heure (0 à 23)',23,parts[0]),[minutes,minute]=number('Minutes (0 à 59)',59,parts[1]);
    if(withTime)body.append(hours,minutes);
    const footer=document.createElement('footer');
    const accept=document.createElement('button');accept.type='submit';accept.textContent='Choisir';
    footer.append(button('Annuler',()=>dialog.close()),accept);
    form.append(heading,body,footer);dialog.append(form);document.body.append(dialog);
    form.onsubmit=e=>{
      e.preventDefault();
      const day=selected.toISOString().slice(0,10),time=hour.value.padStart(2,'0')+':'+minute.value.padStart(2,'0');
      input.value=kind==='time'?time:kind==='date'?day:day+'T'+time;
      input.dispatchEvent(new Event('input',{bubbles:true}));dialog.close();
    };
    dialog.addEventListener('close',()=>{dialog.remove();open.focus();},{once:true});
    dialog.showModal();
  });
  open.setAttribute('aria-label',(withDate?'Calendrier':'Choisir l’heure')+' · '+title);
  wrapper.append(label,open);
  return wrapper;
}
