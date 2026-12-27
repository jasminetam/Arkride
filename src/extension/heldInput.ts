import { parseKey, type KeyPress } from './keys.ts';
import type { Spot } from './page.ts';

type Button = 'left' | 'middle' | 'right';
const masks = { left: 1, right: 2, middle: 4 };
const modifiers = [
  { key: 'Alt', windowsVirtualKeyCode: 18, bit: 1 },
  { key: 'Control', windowsVirtualKeyCode: 17, bit: 2 },
  { key: 'Meta', windowsVirtualKeyCode: 91, bit: 4 },
  { key: 'Shift', windowsVirtualKeyCode: 16, bit: 8 },
];

/** Only inputs sent through this attachment may be released by it. */
export class HeldInput {
  #keys = new Map<string, KeyPress>();
  #buttons = new Set<Button>();
  spot?: Spot;

  #modifiers() {
    let bits = 0;
    for (const { key, bit } of modifiers) if (this.#keys.has(`${key}Left`)) bits |= bit;
    return bits;
  }

  key(input: string, down: boolean) {
    const name = input
      .toLowerCase()
      .replace(/^ctrl$/, 'control')
      .replace(/^(cmd|command)$/, 'meta');
    const modifier = modifiers.find(item => item.key.toLowerCase() === name);
    let key: KeyPress;
    if (modifier) {
      key = { key: modifier.key, code: `${modifier.key}Left`, windowsVirtualKeyCode: modifier.windowsVirtualKeyCode, modifiers: 0 };
    } else {
      const held = modifiers.filter(item => this.#keys.has(`${item.key}Left`));
      key = parseKey(held.length ? held.map(item => `${item.key}+`).join('') + input : input);
    }
    if (!down) return this.#up(key.code);
    if (this.#keys.has(key.code)) throw new Error('That key is already held. Release it first.');
    this.#keys.set(key.code, key);
    return { ...key, modifiers: key.modifiers | this.#modifiers(), type: key.text ? 'keyDown' : 'rawKeyDown' };
  }

  #up(code: string) {
    const key = this.#keys.get(code);
    if (!key) throw new Error('That key is not held by Arkride.');
    this.#keys.delete(code);
    return { type: 'keyUp', code, key: key.key, windowsVirtualKeyCode: key.windowsVirtualKeyCode, modifiers: this.#modifiers() };
  }

  mouse(type: string, spot: Spot, extra: { button?: Button; clickCount?: number; deltaX?: number; deltaY?: number }) {
    const { button } = extra;
    if (button && type === 'mousePressed') {
      if (this.#buttons.has(button)) throw new Error('That button is already held. Release it first.');
      this.#buttons.add(button);
    }
    if (button && type === 'mouseReleased' && !this.#buttons.delete(button)) throw new Error('That button is not held by Arkride.');
    this.spot = spot;
    let buttons = 0;
    for (const held of this.#buttons) buttons |= masks[held];
    const bits = this.#modifiers();
    return {
      type,
      x: spot.x,
      y: spot.y,
      ...extra,
      ...(buttons || type === 'mouseReleased' ? { buttons } : {}),
      ...(bits ? { modifiers: bits } : {}),
    };
  }

  release(send: (method: string, event: object) => void) {
    for (const button of this.#buttons) send('Input.dispatchMouseEvent', this.mouse('mouseReleased', this.spot!, { button, clickCount: 1 }));
    for (const code of [...this.#keys.keys()].reverse()) send('Input.dispatchKeyEvent', this.#up(code));
  }
}
