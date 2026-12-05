export function confirmAction(question) {
  const trigger = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'confirmation';
  const form = document.createElement('form');
  form.method = 'dialog';
  const title = document.createElement('h2');
  title.id = 'confirmation-title';
  title.textContent = 'Confirmer l’action';
  const details = document.createElement('p');
  details.id = 'confirmation-question';
  details.textContent = question;
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.setAttribute('aria-describedby', details.id);
  const buttons = document.createElement('footer');
  for (const [label, value] of [['Annuler','cancel'], ['Confirmer','confirm']]) {
    const button = document.createElement('button');
    button.value = value;
    button.textContent = label;
    button.className = value === 'confirm' ? 'primary' : 'secondary';
    if (value === 'confirm' && /^(Supprimer|Abandonner|Révoquer)/u.test(question)) button.classList.add('danger');
    button.autofocus = value === 'cancel';
    buttons.append(button);
  }
  form.append(title, details, buttons);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.remove();
      if (trigger?.isConnected) trigger.focus();
      resolve(confirmed);
    }, {once: true});
    dialog.showModal();
  });
}
