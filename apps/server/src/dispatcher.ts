import {
  ClientCommandSchema,
  ROLE_COMMAND_ALLOWLIST,
  SceneSetPayloadSchema,
  InputMutePayloadSchema,
  PrompterSpeedPayloadSchema,
  PrompterFontPayloadSchema,
  PrompterSeekPayloadSchema,
  SectionSelectPayloadSchema,
  OverlayShowPayloadSchema,
  ChapterAddPayloadSchema,
  EpisodeLoadPayloadSchema,
  CueSetModePayloadSchema,
  type ClientCommand,
  type CommandResult,
  type Cue,
  type DeviceRole,
  type ObsAdapter,
} from '@laos/contracts';
import { randomBytes } from 'node:crypto';
import { shouldPauseForManualDemo, cueEngine, resetCueDedupe } from '@laos/cue-engine';
import { prompterEngine } from '@laos/prompter-engine';
import type { Db } from './db.js';
import type { StateStore } from './state-store.js';
import { getEpisode } from './episodes.js';
import {
  addMarker,
  endOwnedSession,
  getActiveSessionId,
  startOwnedSession,
} from './sessions.js';

const DEFAULT_SCENE_MAP: Record<string, string> = {
  starting: 'Starting Soon',
  camera: 'Talking Head',
  teaching: 'Teaching',
  demo: 'Live Demo + Camera',
  demoFull: 'Full Demo',
  slides: 'Slides',
  cta: 'CTA',
  outro: 'Outro',
};

interface StopConfirmation {
  token: string;
  deviceId: string;
  expiresAt: number;
  recordingGeneration: number;
}

export class CommandDispatcher {
  private obsQueue: Promise<void> = Promise.resolve();
  private stopConfirm: StopConfirmation | null = null;
  private recordingGeneration = 0;
  private sectionVisits = new Map<string, number>();
  private ownedSessionId: string | null = null;

  constructor(
    private store: StateStore,
    private obs: ObsAdapter,
    private db: Db,
  ) {
    this.ownedSessionId = getActiveSessionId(db) || null;
  }

  loadSceneMap(): Record<string, string> {
    const rows = this.db.raw
      .prepare(`SELECT key, obs_scene_name FROM scene_mappings`)
      .all() as unknown as { key: string; obs_scene_name: string }[];
    if (rows.length === 0) return { ...DEFAULT_SCENE_MAP };
    return Object.fromEntries(rows.map((r) => [r.key, r.obs_scene_name]));
  }

  async dispatch(args: {
    deviceId: string;
    role: DeviceRole;
    raw: unknown;
  }): Promise<CommandResult> {
    const parsed = ClientCommandSchema.safeParse(args.raw);
    if (!parsed.success) {
      return {
        commandId: (args.raw as { commandId?: string })?.commandId ??
          '00000000-0000-4000-8000-000000000000',
        status: 'rejected',
        revision: this.store.get().revision,
        errorCode: 'invalid_command',
        message: parsed.error.message,
      };
    }
    const command = parsed.data;
    const allow = ROLE_COMMAND_ALLOWLIST[args.role];
    if (!allow.has(command.type)) {
      return this.reject(command, 'unauthorized', 'Role cannot run this command');
    }

    const receipt = this.db.saveCommandReceipt({
      deviceId: args.deviceId,
      commandId: command.commandId,
      status: 'accepted',
      revision: this.store.get().revision,
      expiresAt: Date.now() + 24 * 60 * 60_000,
    });
    if (!receipt.inserted) {
      return {
        commandId: command.commandId,
        status: (receipt.existingStatus as CommandResult['status']) ?? 'applied',
        revision: receipt.existingRevision ?? this.store.get().revision,
        message: 'deduped',
      };
    }

    if (
      command.expectedRevision != null &&
      command.expectedRevision !== this.store.get().revision &&
      this.isRevisionSensitive(command.type)
    ) {
      return this.reject(command, 'stale_revision', 'State changed; refresh and retry');
    }

    try {
      return await this.execute(args.deviceId, command);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      return {
        commandId: command.commandId,
        status: 'unknown',
        revision: this.store.get().revision,
        errorCode: 'execution_uncertain',
        message,
      };
    }
  }

  /** Periodic ticks check for section end without churning revisions.
   * Explicit pause/speed materializes fractional position (`force`).
   */
  materializeCursor(force = false, nowMs = Date.now()): void {
    const snap = this.store.get();
    if (!snap.prompter.playing) return;
    const episode = snap.session.episodeId
      ? getEpisode(this.db, snap.session.episodeId)
      : null;
    const section = episode?.sections.find((s) => s.id === snap.session.sectionId);
    const words = prompterEngine.tokenize(section?.spokenText ?? '');
    const elapsed = Math.max(0, nowMs - snap.prompter.anchorTimeMs);
    const advanced = prompterEngine.advance({
      words,
      anchorWord: snap.prompter.anchorWord,
      elapsedMs: elapsed,
      wpm: snap.prompter.wpm,
    });
    if (!force && !advanced.atEnd && snap.session.mode !== 'manual-demo') return;
    this.store.update((d) => {
      d.prompter.anchorWord =
        snap.session.mode === 'manual-demo' ? snap.prompter.anchorWord : advanced.anchorWord;
      d.prompter.anchorTimeMs = nowMs;
      if (advanced.atEnd || snap.session.mode === 'manual-demo') {
        d.prompter.playing = false;
      }
    });
  }

  private startPrompter(): string | null {
    const snap = this.store.get();
    if (snap.session.mode === 'manual-demo') return 'Manual demonstration remains paused';
    if (snap.prompter.playing) return null; // repeated play must not reset the clock
    const episode = snap.session.episodeId ? getEpisode(this.db, snap.session.episodeId) : null;
    const section = episode?.sections.find((s) => s.id === snap.session.sectionId);
    if (
      section &&
      snap.prompter.anchorWord >= prompterEngine.tokenize(section.spokenText).length
    ) {
      return 'Section ended; restart or select another section';
    }
    this.store.update((d) => {
      d.prompter.playing = true;
      d.prompter.anchorTimeMs = Date.now();
    });
    return null;
  }

  private isRevisionSensitive(type: string): boolean {
    return (
      type.startsWith('section.') ||
      type.startsWith('overlay.') ||
      type === 'episode.load' ||
      type === 'cue.apply'
    );
  }

  private async execute(deviceId: string, command: ClientCommand): Promise<CommandResult> {
    switch (command.type) {
      case 'scene.set': {
        const payload = SceneSetPayloadSchema.parse(command.payload);
        const sceneMap = this.loadSceneMap();
        const obsName = sceneMap[payload.sceneKey];
        if (!obsName) {
          return this.reject(command, 'unmapped_scene', `No mapping for ${payload.sceneKey}`);
        }
        if (!this.store.get().obs.scenes.includes(obsName)) {
          return this.reject(
            command,
            'scene_unavailable',
            `OBS scene "${obsName}" is not available`,
          );
        }
        await this.enqueueObs(() => this.obs.setCurrentProgramScene(obsName));
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        return this.applied(command);
      }
      case 'record.start': {
        await this.enqueueObs(() => this.obs.startRecord());
        this.recordingGeneration += 1;
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        const snap = this.store.get();
        const episode = snap.session.episodeId
          ? getEpisode(this.db, snap.session.episodeId)
          : null;
        this.ownedSessionId = startOwnedSession(this.db, {
          deviceId,
          episode,
          sectionId: snap.session.sectionId,
        });
        return this.applied(command);
      }
      case 'record.stop': {
        const snap = this.store.get();
        if (!snap.obs.recordingActive) {
          return this.reject(command, 'not_recording', 'Recording is not active');
        }
        if (!command.confirmationToken) {
          const token = randomBytes(16).toString('base64url');
          this.stopConfirm = {
            token,
            deviceId,
            expiresAt: Date.now() + 30_000,
            recordingGeneration: this.recordingGeneration,
          };
          return {
            commandId: command.commandId,
            status: 'accepted',
            revision: snap.revision,
            confirmationToken: token,
            message: 'Confirm stop with confirmationToken',
          };
        }
        if (
          !this.stopConfirm ||
          this.stopConfirm.token !== command.confirmationToken ||
          this.stopConfirm.deviceId !== deviceId ||
          this.stopConfirm.expiresAt < Date.now() ||
          this.stopConfirm.recordingGeneration !== this.recordingGeneration
        ) {
          return this.reject(command, 'invalid_confirmation', 'Stop confirmation invalid or expired');
        }
        this.stopConfirm = null;
        await this.enqueueObs(() => this.obs.stopRecord());
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        if (this.ownedSessionId) {
          endOwnedSession(this.db, this.ownedSessionId);
          this.ownedSessionId = null;
        }
        return this.applied(command);
      }
      case 'record.pause': {
        await this.enqueueObs(() => this.obs.pauseRecord());
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        return this.applied(command);
      }
      case 'record.resume': {
        await this.enqueueObs(() => this.obs.resumeRecord());
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        return this.applied(command);
      }
      case 'input.setMute': {
        const payload = InputMutePayloadSchema.parse(command.payload);
        await this.enqueueObs(() => this.obs.setInputMute(payload.inputName, payload.muted));
        this.store.applyObsSnapshot(this.obs.getSnapshot());
        return this.applied(command);
      }
      case 'prompter.play': {
        const error = this.startPrompter();
        if (error) return this.reject(command, 'prompter_unavailable', error);
        return this.applied(command);
      }
      case 'prompter.pause': {
        this.materializeCursor(true);
        this.store.update((d) => {
          d.prompter.playing = false;
        });
        return this.applied(command);
      }
      case 'prompter.setSpeed': {
        const payload = PrompterSpeedPayloadSchema.parse(command.payload);
        this.materializeCursor(true);
        this.store.update((d) => {
          d.prompter.wpm = payload.wpm;
        });
        return this.applied(command);
      }
      case 'prompter.setFont': {
        const payload = PrompterFontPayloadSchema.parse(command.payload);
        this.store.update((d) => {
          if (payload.fontPx != null) d.prompter.fontPx = payload.fontPx;
          if (payload.textWidth != null) d.prompter.textWidth = payload.textWidth;
        });
        return this.applied(command);
      }
      case 'prompter.seek': {
        const payload = PrompterSeekPayloadSchema.parse(command.payload);
        this.store.update((d) => {
          const episode = d.session.episodeId ? getEpisode(this.db, d.session.episodeId) : null;
          const section = episode?.sections.find((s) => s.id === d.session.sectionId);
          const count = prompterEngine.tokenize(section?.spokenText ?? '').length;
          d.prompter.anchorWord = Math.min(count, payload.anchorWord);
          if (d.prompter.anchorWord >= count) d.prompter.playing = false;
          d.prompter.anchorTimeMs = Date.now();
        });
        return this.applied(command);
      }
      case 'section.next':
      case 'section.previous':
      case 'section.restart':
      case 'section.select': {
        this.materializeCursor(true);
        const snap = this.store.get();
        const episode = snap.session.episodeId
          ? getEpisode(this.db, snap.session.episodeId)
          : null;
        if (command.type === 'section.select') {
          const payload = SectionSelectPayloadSchema.parse(command.payload);
          const section = episode?.sections.find((s) => s.id === payload.sectionId);
          await this.enterSection(payload.sectionId, section?.mode ?? null, false);
        } else if (command.type === 'section.restart') {
          this.store.update((d) => {
            d.prompter.anchorWord = 0;
            d.prompter.playing = false;
            d.prompter.anchorTimeMs = Date.now();
          });
        } else if (episode) {
          const idx = episode.sections.findIndex((s) => s.id === snap.session.sectionId);
          const nextIdx =
            command.type === 'section.next'
              ? Math.min(episode.sections.length - 1, Math.max(0, idx) + (idx < 0 ? 0 : 1))
              : Math.max(0, (idx < 0 ? 0 : idx) - 1);
          const section = episode.sections[nextIdx];
          if (section) {
            await this.enterSection(section.id, section.mode, command.type === 'section.next');
          }
        } else {
          this.store.update((d) => {
            d.prompter.anchorWord = 0;
            d.prompter.playing = false;
            d.prompter.anchorTimeMs = Date.now();
          });
        }
        return this.applied(command);
      }
      case 'overlay.show': {
        const payload = OverlayShowPayloadSchema.parse(command.payload);
        const durationMs = payload.durationMs ?? 10_000;
        this.store.update((d) => {
          d.overlay.visible = true;
          d.overlay.kind = payload.overlay;
          d.overlay.payload = {
            title: payload.title,
            subtitle: payload.subtitle,
          };
          d.overlay.expiresAt = Date.now() + durationMs;
          d.overlay.generation += 1;
        });
        return this.applied(command);
      }
      case 'overlay.hide': {
        this.store.update((d) => {
          d.overlay.visible = false;
          d.overlay.kind = null;
          d.overlay.payload = null;
          d.overlay.expiresAt = null;
          d.overlay.generation += 1;
        });
        return this.applied(command);
      }
      case 'chapter.add': {
        const payload = ChapterAddPayloadSchema.parse(command.payload);
        return this.persistMarker(command, 'chapter', payload.title);
      }
      case 'retake.add': {
        return this.persistMarker(command, 'retake', 'Retake');
      }
      case 'episode.load': {
        const payload = EpisodeLoadPayloadSchema.parse(command.payload);
        const snap = this.store.get();
        if (snap.obs.recordingActive) {
          return this.reject(command, 'recording_active', 'Cannot load episode while recording');
        }
        const episode = getEpisode(this.db, payload.episodeId);
        if (!episode) {
          return this.reject(command, 'episode_missing', 'Episode not found');
        }
        const first = episode.sections[0];
        resetCueDedupe();
        this.sectionVisits.clear();
        this.store.update((d) => {
          d.session.episodeId = payload.episodeId;
          d.session.sectionId = first?.id ?? null;
          d.session.mode = first?.mode ?? null;
          d.session.status = 'ready';
          d.prompter.playing = false;
          d.prompter.anchorWord = 0;
          d.prompter.anchorTimeMs = Date.now();
        });
        if (first) {
          this.sectionVisits.set(first.id, 1);
        }
        return this.applied(command);
      }
      case 'cue.apply': {
        const snap = this.store.get();
        if (!snap.session.episodeId || !snap.session.sectionId) {
          return this.reject(command, 'no_section', 'No active section');
        }
        const episode = getEpisode(this.db, snap.session.episodeId);
        const section = episode?.sections.find((s) => s.id === snap.session.sectionId);
        if (!section) {
          return this.reject(command, 'missing_section', 'Section not found');
        }
        const visit = this.sectionVisits.get(section.id) ?? 1;
        const plan = cueEngine.planForSection({
          sectionId: section.id,
          visit,
          cues: section.cues,
          mode: snap.session.cueMode,
        });
        if (!plan) {
          return this.reject(command, 'no_cues', 'No pending cues (manual mode or already applied)');
        }
        const cueResult = await this.runCues(plan.cues, section.id);
        return cueResult.status === 'failed'
          ? this.reject(command, 'cue_failed', cueResult.message ?? 'Cue failed')
          : this.applied(command);
      }
      case 'cue.setMode': {
        const payload = CueSetModePayloadSchema.parse(command.payload);
        this.store.update((d) => {
          d.session.cueMode = payload.mode;
        });
        return this.applied(command);
      }
      default:
        return this.reject(command, 'unsupported', 'Command type not implemented');
    }
  }

  /** Non-mutating pending cue preview for assisted Studio UI. */
  peekPendingCues(): {
    sectionId: string | null;
    mode: string;
    cues: Cue[];
    alreadyApplied: boolean;
  } {
    const snap = this.store.get();
    if (!snap.session.episodeId || !snap.session.sectionId) {
      return {
        sectionId: null,
        mode: snap.session.cueMode,
        cues: [],
        alreadyApplied: false,
      };
    }
    const episode = getEpisode(this.db, snap.session.episodeId);
    const section = episode?.sections.find((s) => s.id === snap.session.sectionId);
    if (!section) {
      return {
        sectionId: snap.session.sectionId,
        mode: snap.session.cueMode,
        cues: [],
        alreadyApplied: false,
      };
    }
    const visit = this.sectionVisits.get(section.id) ?? 1;
    const peek = cueEngine.peek({
      sectionId: section.id,
      visit,
      cues: section.cues,
      mode: snap.session.cueMode,
    });
    return {
      sectionId: section.id,
      mode: snap.session.cueMode,
      cues: peek?.cues ?? [],
      alreadyApplied: snap.session.cueMode !== 'manual' && !peek && section.cues.length > 0,
    };
  }

  private async persistMarker(
    command: ClientCommand,
    type: 'chapter' | 'retake',
    title: string,
  ): Promise<CommandResult> {
    const snap = this.store.get();
    if (!snap.obs.recordingActive || !this.ownedSessionId) {
      return this.reject(
        command,
        'no_owned_recording',
        'Markers require an owned active recording session',
      );
    }
    const offset = await this.obs.getRecordingDurationMs();
    addMarker(this.db, {
      sessionId: this.ownedSessionId,
      type,
      title,
      recordingOffsetMs: offset,
    });
    return this.applied(command);
  }

  private async runCues(
    cues: Cue[],
    sectionId: string,
  ): Promise<{ status: 'ok' | 'partial' | 'failed'; message?: string }> {
    let applied = 0;
    for (const cue of cues) {
      try {
        if (cue.type === 'scene.set') {
          const sceneMap = this.loadSceneMap();
          const obsName = sceneMap[cue.sceneKey];
          if (!obsName) {
            throw new Error(`Unmapped scene key ${cue.sceneKey}`);
          }
          if (!this.store.get().obs.scenes.includes(obsName)) {
            throw new Error(`OBS scene unavailable: ${obsName}`);
          }
          await this.enqueueObs(() => this.obs.setCurrentProgramScene(obsName));
          this.store.applyObsSnapshot(this.obs.getSnapshot());
        } else if (cue.type === 'prompter.pause') {
          this.materializeCursor(true);
          this.store.update((d) => {
            d.prompter.playing = false;
          });
        } else if (cue.type === 'prompter.play') {
          const error = this.startPrompter();
          if (error) throw new Error(error);
        } else if (cue.type === 'overlay.show') {
          const durationMs = cue.durationMs ?? 10_000;
          this.store.update((d) => {
            d.overlay.visible = true;
            d.overlay.kind = cue.overlay;
            d.overlay.payload = {};
            d.overlay.expiresAt = Date.now() + durationMs;
            d.overlay.generation += 1;
          });
        } else if (cue.type === 'overlay.hide') {
          this.store.update((d) => {
            d.overlay.visible = false;
            d.overlay.kind = null;
            d.overlay.payload = null;
            d.overlay.expiresAt = null;
            d.overlay.generation += 1;
          });
        } else if (cue.type === 'chapter.add') {
          if (!this.store.get().obs.recordingActive || !this.ownedSessionId) {
            throw new Error('chapter cue requires owned recording');
          }
          const offset = await this.obs.getRecordingDurationMs();
          addMarker(this.db, {
            sessionId: this.ownedSessionId,
            type: 'chapter',
            title: cue.title,
            recordingOffsetMs: offset,
          });
        }
        applied += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'cue failed';
        const status = applied > 0 ? 'partial' : 'failed';
        this.store.update((d) => {
          d.lastCueResult = { sectionId, status, message };
        });
        return { status, message };
      }
    }
    this.store.update((d) => {
      d.lastCueResult = { sectionId, status: 'ok' };
    });
    return { status: 'ok' };
  }

  private async enterSection(
    sectionId: string,
    mode: 'scripted' | 'manual-demo' | null,
    autoCueForward: boolean,
  ): Promise<void> {
    const visit = (this.sectionVisits.get(sectionId) ?? 0) + 1;
    this.sectionVisits.set(sectionId, visit);
    this.store.update((d) => {
      d.session.sectionId = sectionId;
      d.session.mode = mode;
      d.prompter.anchorWord = 0;
      d.prompter.anchorTimeMs = Date.now();
      d.prompter.playing = false;
      if (shouldPauseForManualDemo(mode)) {
        d.prompter.playing = false;
      }
    });
    if (autoCueForward && this.store.get().session.cueMode === 'automatic') {
      const snap = this.store.get();
      const episode = snap.session.episodeId
        ? getEpisode(this.db, snap.session.episodeId)
        : null;
      const section = episode?.sections.find((s) => s.id === sectionId);
      if (section) {
        const plan = cueEngine.planForSection({
          sectionId,
          visit,
          cues: section.cues,
          mode: 'automatic',
        });
        if (plan) {
          await this.runCues(plan.cues, sectionId);
        }
      }
    }
  }

  private enqueueObs(fn: () => Promise<void>): Promise<void> {
    const run = this.obsQueue.then(fn, fn);
    this.obsQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private applied(command: ClientCommand): CommandResult {
    const revision = this.store.get().revision;
    this.db.saveCommandReceipt({
      deviceId: 'system',
      commandId: `${command.commandId}:final`,
      status: 'applied',
      revision,
      expiresAt: Date.now() + 24 * 60 * 60_000,
    });
    return { commandId: command.commandId, status: 'applied', revision };
  }

  private reject(
    command: ClientCommand,
    errorCode: string,
    message: string,
  ): CommandResult {
    return {
      commandId: command.commandId,
      status: 'rejected',
      revision: this.store.get().revision,
      errorCode,
      message,
    };
  }
}
