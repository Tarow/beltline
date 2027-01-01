import { countOf } from '../core/format';
import { isBuilt, remaining, withBuilt, type Built, type Step } from '../plan/progress';
import type { ViewContext } from './context';

/** "7 of 9 steps built", or "Built". Empty as long as nothing was ticked. */
export const progressText = ({ network }: ViewContext['planner'], plan: string) => {
  const { done, total, isTracked } = network.progress(plan);
  if (!isTracked) return '';
  return done < total ? `${done} of ${total} steps built` : 'Built';
};

export const toggleBuilt = ({ planner, state: { built } }: ViewContext, step: Step) => {
  if (!isBuilt(built, step)) {
    planner.change({ built: withBuilt(built, [step]) });
    return;
  }
  const next = { ...built };
  delete next[step.id];
  planner.change({ built: next });
};

/** What is left to do once some of the machines stand, and `whole` before that. */
export const stepText = (built: Built, step: Step, whole: string) => {
  const { counts, machines, shards } = remaining(built, step);
  if (!counts.some(Boolean) || isBuilt(built, step)) return whole;
  const missing = () => {
    if (!machines.length) return shards ? `Add ${countOf(shards, 'power shard')}` : '';
    if (counts.length > 1) return `Add ${machines.map((m) => countOf(m.count, m.machine)).join(' and ')}`;
    return `${counts[0]} of ${countOf(step.machines[0].count, step.machines[0].machine)} built`;
  };
  if (built[step.id].recipe === step.recipe) return missing();
  return missing() ? `${missing()}, switch to ${step.recipe}` : `Switch to ${step.recipe}`;
};
