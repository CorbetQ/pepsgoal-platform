import { randomUUID } from 'node:crypto';
import {
  POINTS,
  foodDay,
  type FoodCommand,
  type FoodBook,
} from '@pepsgoal/shared';
import { sql, type Tx } from '../db/client.js';

export async function recordFoodEvent(
  tx: Tx,
  household: string,
  actor: string,
  owner: string,
  goal: string | null,
  book: FoodBook,
  action: FoodCommand,
  opId: string,
) {
  const type =
    (
      {
        purchase: 'purchase.confirmed',
        householdPurchase: 'purchase.confirmed',
        receipt: 'purchase.confirmed',
        complete: 'meal.completed',
        reverse: 'meal.reversed',
      } as Record<string, string>
    )[action.type] ??
    (action.type === 'move' && action.kind === 'perte'
      ? 'waste.recorded'
      : null);
  if (!type) return;
  const now = new Date(),
    date = foodDay(book.zone, now),
    eventId = randomUUID();
  const meal =
    action.type === 'complete'
      ? book.meals.at(-1)?.id
      : action.type === 'reverse'
        ? action.meal
        : null;
  let pending = false;
  if (meal && action.type === 'complete' && goal && actor === owner) {
    await tx`insert into food_goal_progress(household,meal,goal,day) values(${household},${meal},${goal},${date})`;
    pending = true;
  }
  if (meal && action.type === 'reverse') {
    const updated =
      await tx`update food_goal_progress set active=false where household=${household} and meal=${meal} returning checkin`;
    pending = updated.length > 0;
  }
  const payload =
    action.type === 'householdPurchase'
      ? { amountCents: action.price, currency: book.currency??'EUR' }
      : action.type === 'purchase'
        ? { amountCents: action.line.price, currency: book.currency??'EUR' }
        : action.type === 'receipt'
          ? { amountCents: action.total, currency: book.currency??'EUR' }
          : {};
  const event = {
    eventId,
    type: 'food.' + type,
    schemaVersion: 1,
    sourceApp: 'food',
    subjectId: meal ?? opId,
    occurredAt: now.toISOString(),
    correlationId: opId,
    payload,
  };
  await tx`insert into food_outbox(event_id,household,event_type,correlation_id,payload,state) values(${eventId},${household},${event.type},${opId},${tx.json(event)},${pending ? 'pending' : 'local'})`;
}
export async function detachFoodGoal(tx: Tx, household: string, owner: string) {
  await tx`update checkins c set deleted_at=now(),updated_at=now(),rev=nextval('sync_rev_seq') from food_goal_progress p
  where p.household=${household} and c.id=p.checkin and c.user_id=${owner} and c.deleted_at is null`;
  await tx`update food_goal_progress set active=false where household=${household} and active`;
}
export async function consumeFoodEvents() {
  for (let n = 0; n < 40; n++) {
    const advanced = await sql.begin(async (tx) => {
      const [e] =
        await tx`select * from food_outbox where state='pending' and next_at<=now() order by next_at,event_id limit 1 for update skip locked`;
      if (!e) return false;
      try {
        await tx.savepoint(async (t) => {
          const [h] =
            await t`select owner_id,cooking_goal from food_households where id=${e.household} for share`;
          const [p] =
            await t`select * from food_goal_progress where household=${e.household} and meal=${e.payload.subjectId} for share`;
          if (!h || !p) return;
          const [g] =
            p.active && p.goal === h.cooking_goal
              ? await t`select id from goals where id=${p.goal} and owner_id=${h.owner_id}
       and visibility='private' and type='routine' and not archived and not buddy_verify and deleted_at is null for share`
              : [];
          if (g)
            await t`insert into checkins(id,goal_id,user_id,date,kind,value,points,pending,created_at,updated_at,rev)
       values(${p.checkin},${g.id},${h.owner_id},${p.day},'done',1,${POINTS.routine},false,now(),now(),nextval('sync_rev_seq'))
       on conflict(id) do nothing`;
          else
            await t`update checkins set deleted_at=now(),updated_at=now(),rev=nextval('sync_rev_seq') where id=${p.checkin} and user_id=${h.owner_id} and deleted_at is null`;
        });
        await tx`update food_outbox set state='done' where event_id=${e.event_id}`;
      } catch {
        const tries = e.attempts + 1;
        await tx`update food_outbox set attempts=${tries},state=${tries >= 5 ? 'dead' : 'pending'},next_at=now()+make_interval(secs=>${30 * 2 ** tries}) where event_id=${e.event_id}`;
      }
      return true;
    });
    if (!advanced) break;
  }
}
