/**
 * One small demo in all three formats, typed so the type-check proves the formats hold
 * together: the timeline a run recorded, the script narrating it (one line edited by a
 * person and locked), and the composition the passes built from both.
 *
 * The footage is 1440×900, placed on a 1920×1080 canvas at 1.2× from left 96, so a point
 * on the timeline is (96 + 1.2 × left, 1.2 × top) on the composition.
 */
import type { AssetRef, Control, Timeline } from "#formats/timeline";
import type { Composition } from "#formats/composition";
import type { Script } from "#formats/script";

const HASH_LENGTH = 64,
  VOICE = "elevenlabs:eric",
  /**
   * A stand-in asset for the example: real ones carry the file's hash.
   * @param {string} path - Where the file would be, relative to the timeline.
   * @returns {AssetRef} The asset.
   */
  example = (path: string): AssetRef => ({ path, sha256: "0".repeat(HASH_LENGTH) }),
  name: Control = { name: "Name", nth: 0, rect: { height: 44, left: 480, top: 220, width: 480 }, role: "textbox" },
  phone: Control = { name: "Phone", nth: 0, rect: { height: 44, left: 480, top: 300, width: 480 }, role: "textbox" },
  save: Control = { name: "Save", nth: 0, rect: { height: 44, left: 840, top: 620, width: 120 }, role: "button" },
  addCustomer: Control = { name: "Add customer", nth: 0, rect: { height: 40, left: 1240, top: 96, width: 160 }, role: "button" },
  form = [name, phone, save],
  timeline: Timeline = {
  end: 9300,
  events: [
    { kind: "open", ready: 400, start: 0, url: "http://localhost:3000/customers" },
    {
      action: { kind: "click", target: { name: "Add customer", role: "button" } },
      before: "list",
      by: { kind: "judge", model: "jev" },
      end: 2300,
      id: "a1",
      judgment: { answer: 'click button "Add customer"', model: "jev", probability: 0.94, question: "Which action comes next?" },
      kind: "action",
      ok: true,
      pointer: { left: 1320, top: 116 },
      rect: addCustomer.rect,
      start: 1500,
      why: "open the form for a new customer",
    },
    {
      action: { kind: "type", target: { name: "Name", role: "textbox" }, text: "Omar" },
      before: "form",
      by: { kind: "judge", model: "jev" },
      end: 4200,
      id: "a2",
      kind: "action",
      ok: true,
      pointer: { left: 720, top: 242 },
      rect: name.rect,
      start: 3100,
      why: "enter his name",
    },
    {
      action: { kind: "type", target: { name: "Phone", role: "textbox" }, text: "555-0100" },
      before: "named",
      // Jev was unsure here (0.41), so the fallback middleware asked Claude.
      by: { kind: "writer", model: "claude-sonnet-5-5" },
      end: 6100,
      id: "a3",
      kind: "action",
      ok: true,
      pointer: { left: 720, top: 322 },
      rect: phone.rect,
      start: 4600,
      why: "enter his phone number",
    },
    {
      action: { kind: "click", target: { name: "Save", role: "button" } },
      before: "filled",
      by: { kind: "judge", model: "jev" },
      end: 7600,
      id: "a4",
      kind: "action",
      ok: true,
      pointer: { left: 900, top: 642 },
      rect: save.rect,
      start: 6800,
      why: "save the new customer",
    },
  ],
  footage: example("add-customer/footage.mp4"),
  goal: "Add a new customer named Omar with his phone number, and save.",
  id: "add-customer",
  outcome: "Omar is in the customer list.",
  recordedAt: "2026-10-19T15:04:00.000Z",
  result: { check: { answer: true, model: "jev", probability: 0.97, question: "Is Omar in the customer list?" }, reached: true },
  screens: {
    filled: {
      controls: form,
      screenshot: example("add-customer/filled.png"),
      text: '- textbox "Name": Omar\n- textbox "Phone": 555-0100\n- button "Save"',
      where: "/customers/new",
    },
    form: { controls: form, focused: null, screenshot: example("add-customer/form.png"), text: '- textbox "Name"\n- textbox "Phone"\n- button "Save"', where: "/customers/new" },
    list: { controls: [addCustomer], screenshot: example("add-customer/list.png"), text: '- heading "Customers"\n- button "Add customer"', where: "/customers" },
    named: {
      controls: form,
      // The name field still has focus from typing into it.
      focused: { name: "Name", role: "textbox" },
      screenshot: example("add-customer/named.png"),
      text: '- textbox "Name": Omar\n- textbox "Phone"\n- button "Save"',
      where: "/customers/new",
    },
  },
  surface: { kind: "browser", viewport: { height: 900, width: 1440 } },
  title: "Add a customer",
  values: { name: "Omar", phone: "555-0100" },
  version: 1,
  },
  script: Script = {
  language: "en",
  lines: [
    { anchor: "open", audio: { asset: example("add-customer/voice/0.mp3"), ms: 780, text: "Here's how to add a new customer.", voice: VOICE }, text: "Here's how to add a new customer." },
    { anchor: { action: "a1" }, audio: { asset: example("add-customer/voice/1.mp3"), ms: 1850, text: "Start from your customer list.", voice: VOICE }, for: 'click button "Add customer"', text: "Start from your customer list." },
    {
      anchor: { action: "a2" },
      audio: {
        asset: example("add-customer/voice/2.mp3"),
        ms: 2300,
        text: "Name and phone number are all you need.",
        voice: VOICE,
      },
      for: 'type textbox "Name"',
      locked: true,
      text: "Name and phone number are all you need.",
    },
    { anchor: { action: "a4" }, audio: { asset: example("add-customer/voice/3.mp3"), ms: 1000, text: "Save, and he's in your list.", voice: VOICE }, for: 'click button "Save"', text: "Save, and he's in your list." },
    { anchor: "close", audio: { asset: example("add-customer/voice/4.mp3"), ms: 1000, text: "That's it.", voice: VOICE }, text: "That's it." },
  ],
  timeline: "add-customer",
  version: 1,
  },
  composition: Composition = {
  audio: [
    { asset: example("add-customer/voice/0.mp3"), at: 0, kind: "voice" },
    { asset: example("add-customer/voice/1.mp3"), at: 800, kind: "voice" },
    { asset: example("add-customer/voice/2.mp3"), at: 2650, kind: "voice" },
    { asset: example("add-customer/voice/3.mp3"), at: 4975, kind: "voice" },
    { asset: example("add-customer/voice/4.mp3"), at: 6025, kind: "voice" },
  ],
  canvas: { background: "#F4F4F2", fps: 30, height: 1080, width: 1920 },
  captions: [
    { at: 0, duration: 800, style: "caption", text: "Here's how to add a new customer." },
    { at: 800, duration: 1850, style: "caption", text: "Start from your customer list." },
    { at: 2650, duration: 2300, style: "caption", text: "Name and phone number are all you need." },
    { at: 4975, duration: 1000, style: "caption", text: "Save, and he's in your list." },
    { at: 6025, duration: 1000, style: "caption", text: "That's it." },
  ],
  chapters: [
    { at: 0, title: "Open the form" },
    { at: 1850, title: "Fill in the details" },
    { at: 4975, title: "Save" },
  ],
  cursor: [
    { at: 0, left: 1200, top: 500 },
    { at: 1100, left: 1680, top: 139 },
    { at: 1300, down: true, left: 1680, top: 139 },
    { at: 1400, left: 1680, top: 139 },
    { at: 2000, down: true, left: 960, top: 290 },
    { at: 2100, left: 960, top: 290 },
    { at: 3300, down: true, left: 960, top: 386 },
    { at: 3400, left: 960, top: 386 },
    { at: 5100, down: true, left: 1176, top: 770 },
    { at: 5200, left: 1176, top: 770 },
  ],
  duration: 7525,
  footage: { asset: example("add-customer/footage.mp4"), rect: { height: 1080, left: 96, top: 0, width: 1728 } },
  overlays: [
    // Zoomed in on the form while it's filled in.
    { at: 1850, duration: 2225, kind: "camera", rect: { height: 648, left: 480, top: 180, width: 1152 } },
    { at: 4975, duration: 600, kind: "highlight", rect: { height: 53, left: 1080, top: 744, width: 192 } },
  ],
  source: { script: example("add-customer.script.json"), timeline: example("add-customer.timeline.json") },
  styles: {
    caption: { background: "#141414E6", box: { height: 120, left: 288, top: 880, width: 1344 }, color: "#FFFFFF", font: "Inter", size: 44 },
  },
  version: 1,
  video: [
    { at: 0, from: 700, to: 1500 },
    { at: 800, from: 1250, to: 2300 },
    { at: 1850, from: 2850, to: 4200 },
    // The phone number typed at double speed: the viewer doesn't need every key.
    { at: 3200, from: 4350, rate: 2, to: 6100 },
    // Held on the filled form while the locked line finishes.
    { at: 4075, duration: 900, hold: 6100 },
    { at: 4975, from: 6550, to: 7600 },
    { at: 6025, from: 7600, to: 9100 },
  ],
  };

export { composition, script, timeline };
