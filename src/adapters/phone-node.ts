/**
 * One element of an iOS screen, as the phone reads it from XCTest's snapshot: its kind,
 * what it is called, what it holds and where it is. Types only, so the files that parse
 * elements and the files that walk them can share the shape.
 */
import type { Rect } from "#formats/timeline";

interface PhoneNode {
  children: PhoneNode[];
  enabled: boolean;
  /** In screen points. */
  frame: Rect;
  identifier: string;
  /** XCUIElement.ElementType's raw value. */
  kind: number;
  label: string;
  /** A field's hint, shown while it is empty. */
  placeholder: string;
  title: string;
  value: string;
}

export type { PhoneNode };
