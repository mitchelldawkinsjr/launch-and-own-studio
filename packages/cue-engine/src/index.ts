import {
  AUTOMATIC_CUE_DENYLIST,
  type Cue,
  type CueEngine,
  type CueExecutionPlan,
  type CueMode,
} from '@laos/contracts';

const seen = new Set<string>();

export function resetCueDedupe(): void {
  seen.clear();
}

function executionIdFor(sectionId: string, visit: number): string {
  return `${sectionId}:${visit}`;
}

export function filterCuesForMode(cues: Cue[], mode: CueMode): Cue[] {
  if (mode === 'manual') return [];
  if (mode === 'automatic') {
    return cues.filter((c) => !AUTOMATIC_CUE_DENYLIST.has(c.type));
  }
  return [...cues];
}

export const cueEngine: CueEngine & {
  peek(args: {
    sectionId: string;
    visit: number;
    cues: Cue[];
    mode: CueMode;
  }): CueExecutionPlan | null;
} = {
  planForSection({ sectionId, visit, cues, mode }) {
    if (mode === 'manual') return null;
    const executionId = executionIdFor(sectionId, visit);
    if (seen.has(executionId)) return null;
    seen.add(executionId);
    const list = filterCuesForMode(cues, mode);
    return { executionId, sectionId, visit, cues: list } satisfies CueExecutionPlan;
  },
  /** Non-consuming preview for UI; does not mark visit as applied. */
  peek({ sectionId, visit, cues, mode }) {
    if (mode === 'manual') return null;
    const executionId = executionIdFor(sectionId, visit);
    if (seen.has(executionId)) return null;
    return {
      executionId,
      sectionId,
      visit,
      cues: filterCuesForMode(cues, mode),
    };
  },
};

export function shouldPauseForManualDemo(mode: string | null | undefined): boolean {
  return mode === 'manual-demo';
}
