/*
 * Public surface of Quentin: the formats, the contracts plugins implement, the engine,
 * the passes and presets, and the renderers that need nothing outside Node. Adapters that
 * reach a browser, a simulator, ffmpeg or a vendor are separate entry points
 * (quentin/browser, quentin/ffmpeg, ...), so the core never loads one it wasn't asked for.
 * What a third-party pass or renderer builds with is in quentin/plugin.
 */

export * from "#formats/timeline";
export * from "#formats/script";
export * from "#formats/composition";
export type * from "#formats/scenario";
export { checkComposition, checkScript, checkTimeline } from "#formats/validate";
export type * from "#contracts/models";
export type * from "#contracts/plugins";

export { record } from "#core/record";
export type { RecordOptions } from "#core/record";
export { judgeDirector, noModel, replayDirector, writerDirector } from "#core/directors";
export { fallback, retry, trace } from "#core/middleware";
export { build, folderCache } from "#core/build";
export type { BuildOptions, Cache } from "#core/build";
export { openProject } from "#core/project";
export type { Project } from "#core/project";
export { folderStore } from "#core/store";
export { checkConfig, defineConfig } from "#core/config";
export type { BrandFiles, QuentinConfig } from "#core/config";
export { quentin } from "#core/quentin";
export type { Quentin } from "#core/quentin";

export { backdrop } from "#passes/backdrop";
export type { BackdropOptions } from "#passes/backdrop";
export { browserWindow, windowFrame } from "#passes/browser-window";
export type { WindowOptions } from "#passes/browser-window";
export { camera } from "#passes/camera";
export { cursor } from "#passes/cursor";
export { cut } from "#passes/cut";
export type { CutOptions } from "#passes/cut";
export { highlight } from "#passes/highlight";
export { narrate } from "#passes/narrate";
export type { NarrateOptions } from "#passes/narrate";
export { outro } from "#passes/outro";
export type { OutroOptions } from "#passes/outro";
export { redact } from "#passes/redact";
export type { RedactOptions } from "#passes/redact";
export { ripple } from "#passes/ripple";
export { stage } from "#passes/stage";
export { voice } from "#passes/voice";

export { phoneStage } from "#presets/phone-stage";
export type { PhoneStageOptions } from "#presets/phone-stage";
export { plain } from "#presets/plain";
export type { CaptionLook, PlainOptions } from "#presets/plain";
export { vertical } from "#presets/vertical";

export { guide } from "#renderers/guide";
export { vtt } from "#renderers/vtt";
