import { describe, expect, it } from 'vitest';
import { EpisodeSchema } from './episode.js';
import { createInitialSnapshot, StateSnapshotSchema } from './state.js';
import { ClientCommandSchema } from './commands.js';
import { ROLE_COMMAND_ALLOWLIST } from './roles.js';

const sample = {
  schemaVersion: 1 as const,
  id: 'academy-001',
  title: 'Why You Should Own Your Website',
  youtube: {
    title: 'Why You Should Own Your Website',
    description: 'A practical introduction to website ownership.',
  },
  sections: [
    {
      id: 'hook',
      title: 'Opening hook',
      mode: 'scripted' as const,
      spokenText: 'What if you could launch your website and own it yourself?',
      notes: 'Look into the lens.',
      cues: [{ type: 'scene.set' as const, sceneKey: 'camera' as const }],
    },
  ],
};

describe('EpisodeSchema', () => {
  it('accepts sample episode', () => {
    expect(EpisodeSchema.parse(sample).id).toBe('academy-001');
  });

  it('rejects unsupported schemaVersion', () => {
    expect(() => EpisodeSchema.parse({ ...sample, schemaVersion: 2 })).toThrow();
  });
});

describe('StateSnapshot', () => {
  it('creates valid initial snapshot', () => {
    const snap = createInitialSnapshot();
    expect(StateSnapshotSchema.parse(snap).revision).toBe(0);
    expect(snap.prompter.playing).toBe(false);
  });
});

describe('commands and roles', () => {
  it('parses client command', () => {
    const cmd = ClientCommandSchema.parse({
      commandId: '11111111-1111-4111-8111-111111111111',
      type: 'prompter.pause',
      payload: {},
    });
    expect(cmd.type).toBe('prompter.pause');
  });

  it('denies overlay role all commands', () => {
    expect(ROLE_COMMAND_ALLOWLIST.overlay.size).toBe(0);
  });

  it('allows remote scene.set but not record.stop', () => {
    expect(ROLE_COMMAND_ALLOWLIST.remote.has('scene.set')).toBe(true);
    expect(ROLE_COMMAND_ALLOWLIST.remote.has('record.stop')).toBe(false);
  });
});
