// A small EventEmitter, enough for the live price connections.
export class EventEmitter {
  #on = new Map();
  on(name, fn) { this.#on.set(name, [...(this.#on.get(name) || []), fn]); return this; }
  emit(name, ...args) { for (const fn of this.#on.get(name) || []) fn(...args); }
}
