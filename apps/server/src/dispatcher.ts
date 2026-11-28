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
  type ClientCommand,
  type CommandResult,
  type DeviceRole,
  type ObsAdapter,
} from '@laos/contracts';
import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import type { StateStore } from './state-store.js';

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

  constructor(
    private store: StateStore,
    private obs: ObsAdapter,
    private db: Db,
  ) {}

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
        this.store.update((d) => {
          d.prompter.playing = true;
          d.prompter.anchorTimeMs = Date.now();
        });
        return this.applied(command);
      }
      case 'prompter.pause': {
        this.store.update((d) => {
          d.prompter.playing = false;
        });
        return this.applied(command);
      }
      case 'prompter.setSpeed': {
        const payload = PrompterSpeedPayloadSchema.parse(command.payload);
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
          d.prompter.anchorWord = payload.anchorWord;
          d.prompter.anchorTimeMs = Date.now();
        });
        return this.applied(command);
      }
      case 'section.next':
      case 'section.previous':
      case 'section.restart':
      case 'section.select': {
        if (command.type === 'section.select') {
          const payload = SectionSelectPayloadSchema.parse(command.payload);
          this.store.update((d) => {
            d.session.sectionId = payload.sectionId;
            d.prompter.anchorWord = 0;
            d.prompter.playing = false;
            d.prompter.anchorTimeMs = Date.now();
          });
        } else if (command.type === 'section.restart') {
          this.store.update((d) => {
            d.prompter.anchorWord = 0;
            d.prompter.playing = false;
            d.prompter.anchorTimeMs = Date.now();
          });
        } else {
          // Full episode section graph lands in Track C; foundation stubs next/previous.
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
        ChapterAddPayloadSchema.parse(command.payload);
        // Marker persistence wired in Track C/D; accept for contract smoke.
        return this.applied(command);
      }
      case 'retake.add': {
        return this.applied(command);
      }
      case 'episode.load': {
        const payload = EpisodeLoadPayloadSchema.parse(command.payload);
        const snap = this.store.get();
        if (snap.obs.recordingActive) {
          return this.reject(command, 'recording_active', 'Cannot load episode while recording');
        }
        this.store.update((d) => {
          d.session.episodeId = payload.episodeId;
          d.session.sectionId = null;
          d.session.status = 'ready';
          d.prompter.playing = false;
          d.prompter.anchorWord = 0;
        });
        return this.applied(command);
      }
      case 'cue.apply': {
        // Cue engine lands in Track C; accept no-op applied for contract path.
        return this.applied(command);
      }
      default:
        return this.reject(command, 'unsupported', 'Command type not implemented');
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
