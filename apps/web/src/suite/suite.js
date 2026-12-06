import {apiOrigin} from '../home/config.js';

async function read(path) {
  const response = await fetch(new URL('/v1/suite/' + path, apiOrigin), {
    credentials: 'include',
    headers: {'x-pepshome-client': 'web'},
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(response.status === 401
    ? 'Connectez-vous dans PepsHome pour ouvrir votre tableau.'
    : 'Votre tableau est momentanément indisponible.');
  return response.json();
}

function add(parent, tag, content) {
  const element = document.createElement(tag);
  element.textContent = content;
  parent.append(element);
  return element;
}

const status = document.querySelector('#status');
const summary = document.querySelector('#summary');
try {
  const [registry, preferences, data] = await Promise.all(['apps','preferences','summary'].map(read));
  const names = {home: 'PepsHome', goal: 'PepsGoal', food: 'PepsFood', budget: 'Budget', mobility: 'Mobilité'};
  for (const app of registry.apps) {
    add(document.querySelector('#apps'), 'li', names[app.id] + (app.status === 'available' ? ' · Disponible' : ' · Indisponible'));
  }
  add(summary, 'h2', 'Mon logement');
  if (data.home) {
    const home = data.home;
    add(summary, 'p', home.tasksDue + ' tâches dues · ' + home.warrantiesNear + ' garanties à échéance sous 30 jours');
    if (home.confirmedMonthlyCents != null) {
      const currency = new Intl.NumberFormat('fr', {style: 'currency', currency: 'EUR'});
      add(summary, 'p', 'Dépenses confirmées ce mois-ci · ' + currency.format(Number(home.confirmedMonthlyCents) / 100));
    }
    for (const item of home.consumption ?? []) {
      add(summary, 'p', 'Écarts de relevés entièrement compris dans le mois · ' + item.unit + ' · ' + Number(item.quantity).toLocaleString('fr'));
    }
    add(summary, 'p', 'Dernière actualisation · ' + new Date(home.updatedAt).toLocaleString('fr'));
  } else {
    add(summary, 'p', preferences.homeSummary ? 'Aucun dossier à résumer.' : 'Le partage du résumé est désactivé dans les paramètres de PepsHome.');
  }
  if (data.food) {
    add(summary, 'h2', 'Mon alimentation');
    add(summary, 'p', data.food.priority+' lots prioritaires · '+data.food.remaining+' articles à prendre');
    add(summary, 'p', data.food.confirmedCents==null?'Dépenses incomplètes':new Intl.NumberFormat('fr',{style:'currency',currency:data.food.currency??'EUR'}).format(data.food.confirmedCents/100)+' confirmés ce mois-ci');
  }
  status.textContent = '';
} catch (error) {
  status.textContent = error.message;
}
