import type { Profile } from '../types/job';

// One queue per account session. Profile route mounts share the dirty draft and save order.
export function createProfileAutosave() {
  let draft: Profile | null = null;
  let tail = Promise.resolve();
  let active = true;
  let generation = 0;

  return {
    getDraft: () => draft,
    stage(snapshot: Profile) {
      if (active) draft = snapshot;
    },
    enqueue(snapshot: Profile, save: (snapshot: Profile) => Promise<boolean>) {
      if (!active) return Promise.resolve();
      const scheduledGeneration = generation;
      const task = tail.then(async () => {
        if (!active || generation !== scheduledGeneration) return;
        const saved = await save(snapshot);
        if (saved && generation === scheduledGeneration && draft === snapshot) draft = null;
      });
      // A failed save must not block later snapshots.
      tail = task.catch(() => undefined);
      return tail;
    },
    activate() {
      active = true;
    },
    discard() {
      active = false;
      generation += 1;
      draft = null;
      tail = Promise.resolve();
    },
  };
}

export type ProfileAutosave = ReturnType<typeof createProfileAutosave>;
