import {randomUUID} from 'node:crypto';
import {expect, test} from 'vitest';
import {HomeBudgetEvent} from '../src/home.js';

test('le contrat Budget conserve les centimes et interdit les données domestiques', () => {
  const purchase = {
    eventId: randomUUID(), subjectId: randomUUID(), correlationId: randomUUID(),
    occurredAt: new Date().toISOString(), type: 'home.asset.purchased', sourceApp: 'home', schemaVersion: 1,
    payload: {amountMinor: 1549, currency: 'EUR', date: '2026-03-01',
      category: 'household-equipment', reference: randomUUID()},
  };
  expect(HomeBudgetEvent.safeParse(purchase).success).toBe(true);
  for (const payload of [{...purchase.payload, amountMinor: 1.5}, {...purchase.payload, address: 'privée'}]) {
    expect(HomeBudgetEvent.safeParse({...purchase, payload}).success).toBe(false);
  }
  expect(HomeBudgetEvent.parse({...purchase, type: 'home.asset.corrected',
    payload: {...purchase.payload, amountMinor: 1399}}).payload.reference).toBe(purchase.payload.reference);
});
