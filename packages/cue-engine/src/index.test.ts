import { describe, expect, it } from 'vitest';
import { cueEngine, resetCueDedupe, shouldPauseForManualDemo } from './index.js';

describe('cueEngine', () => {
  it('returns null for manual mode and dedupes visits', () => {
    resetCueDedupe();
    const cues = [{ type: 'scene.set' as const, sceneKey: 'camera' as const }];
    expect(cueEngine.planForSection({ sectionId: 'a', visit: 1, cues, mode: 'manual' })).toBeNull();
    const first = cueEngine.planForSection({ sectionId: 'a', visit: 1, cues, mode: 'assisted' });
    expect(first?.cues).toHaveLength(1);
    expect(cueEngine.planForSection({ sectionId: 'a', visit: 1, cues, mode: 'assisted' })).toBeNull();
  });

  it('pauses for manual-demo sections', () => {
    expect(shouldPauseForManualDemo('manual-demo')).toBe(true);
    expect(shouldPauseForManualDemo('scripted')).toBe(false);
  });

  it('peek does not consume visit', () => {
    resetCueDedupe();
    const cues = [{ type: 'overlay.hide' as const }];
    expect(cueEngine.peek({ sectionId: 'b', visit: 1, cues, mode: 'assisted' })?.cues).toHaveLength(1);
    expect(cueEngine.peek({ sectionId: 'b', visit: 1, cues, mode: 'assisted' })?.cues).toHaveLength(1);
    expect(cueEngine.planForSection({ sectionId: 'b', visit: 1, cues, mode: 'assisted' })?.cues).toHaveLength(1);
    expect(cueEngine.peek({ sectionId: 'b', visit: 1, cues, mode: 'assisted' })).toBeNull();
  });
});
