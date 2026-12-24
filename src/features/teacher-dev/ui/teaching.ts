/**
 * The tile of teacher training (docs/adr/062, 063) on the Teaching page (#/inst/teaching; src/ui/screens/inst/teaching.ts
 * explains a tile). The page's list (src/features/planning/ui/inst-teaching-tiles.ts) already names this module: a tile
 * is added here only. Orders: lesson plans 10–19, the catalogue 20–29, training 30–39.
 *
 * Training's way in counts the teacher's own suggestions (tdev.get_training_suggestions, worked out for them alone,
 * less those put off "Not now" on this device);
 * it is shown always, with its icon when the count cannot be read (training switched off answers no number).
 */
import type { TeachingTile } from '../../../ui/screens/inst/teaching.ts';
import { deviceStore, laterCodes } from './model.ts';

export const TRAINING_TILES: readonly TeachingTile[] = [
  {
    id: 'training.home',
    screen: 'training.home',
    label: 'inst.tdev.tile',
    icon: 'target',
    order: 30,
    roles: ['owner', 'admin', 'teacher'],
    always: true,
    // the suggestions the training home shows: those put off "Not now" on this device left out (review S3-11)
    count: async ctx => {
      const later = laterCodes(deviceStore(), ctx.person, ctx.tenant.id, Date.now());
      return (await ctx.ops.tdevGetTrainingSuggestions({ tenantId: ctx.tenant.id })).suggestions.filter(s => !later.has(s.code)).length;
    },
  },
];
