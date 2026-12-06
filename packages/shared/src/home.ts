import { z } from 'zod';

export const HomeInspection = z.object({
  id: z.string().uuid(),
  at: z.string().datetime(),
  note: z.string().trim().max(1000),
}).strict();

export const HomeProperty = z.object({
  archived:z.boolean().optional(),
  name: z.string().trim().min(1).max(100),
  zone: z.string().max(80).refine(zone => {
    try { new Intl.DateTimeFormat('fr', { timeZone: zone }); return true; } catch { return false; }
  }),
  contractEnd: z.string().date().nullable(),
  inspections: z.array(HomeInspection).max(250).refine(items =>
    new Set(items.map(item => item.id)).size === items.length, 'Rendez-vous en double.'),
}).strict();

import catalog from './home-catalog.json' with { type: 'json' };
import { validateBook } from './home-domain.js';
export const HomeBook = z.array(z.object({
  id: z.string().uuid(), kind: z.string().max(32), data: z.record(z.string().max(2000))
}).strict()).max(1200).superRefine((records, ctx) => {
  try { validateBook(records, catalog); }
  catch (error) { ctx.addIssue({code:'custom',message: error instanceof Error ? error.message : 'Dossier invalide.'}); }
});
export { changes as homeChanges } from './home-domain.js';

// Contrat de l’adaptateur Budget. Aucun transport n’est activé sans API consentie.
export const HomeBudgetEvent = z.object({
  eventId: z.string().uuid(),
  type: z.enum(['home.bill.confirmed','home.bill.corrected','home.bill.cancelled',
    'home.asset.purchased','home.asset.corrected','home.asset.cancelled']),
  schemaVersion: z.literal(1),
  sourceApp: z.literal('home'),
  subjectId: z.string().uuid(),
  occurredAt: z.string().datetime(),
  correlationId: z.string().uuid(),
  payload: z.object({
    amountMinor: z.number().int().safe(),
    currency: z.literal('EUR'),
    date: z.string().date(),
    category: z.enum(['energy','household-equipment']),
    reference: z.string().uuid(),
  }).strict(),
}).strict();
