import { z } from 'zod';

export const HomeInspection = z.object({
  id: z.string().uuid(),
  at: z.string().datetime(),
  note: z.string().trim().max(1000),
}).strict();

export const HomeProperty = z.object({
  name: z.string().trim().min(1).max(100),
  zone: z.string().max(80).refine(zone => {
    try { new Intl.DateTimeFormat('fr', { timeZone: zone }); return true; } catch { return false; }
  }),
  contractEnd: z.string().date().nullable(),
  inspections: z.array(HomeInspection).max(250).refine(items =>
    new Set(items.map(item => item.id)).size === items.length, 'Rendez-vous en double.'),
}).strict();
