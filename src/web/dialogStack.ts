/** Stack of open dialogs: Esc closes only the topmost visible dialog. */

// E.g. "Position" inside "Search" closes on its own. Dialogs in hidden tabs are skipped.

export interface DialogEntry {
  /** close handler (the dialog's current onClose) */
  close: () => void;
  /** whether the dialog is visible (not in a hidden tab) */
  visible: () => boolean;
}

export class DialogStack {
  private entries: Array<{ id: number; entry: DialogEntry }> = [];
  private seq = 0;

  /** Pushes a new dialog onto the top; returns its key. */
  push(entry: DialogEntry): number {
    const id = ++this.seq;
    this.entries.push({ id, entry });
    return id;
  }

  remove(id: number): void {
    this.entries = this.entries.filter((e) => e.id !== id);
  }

  get size(): number {
    return this.entries.length;
  }

  /** The topmost visible dialog. */
  topId(): number | null {
    for (let i = this.entries.length - 1; i >= 0; i--) if (this.entries[i].entry.visible()) return this.entries[i].id;
    return null;
  }

  /** Esc: closes the topmost visible dialog; `false` if none is open. */
  escape(): boolean {
    const id = this.topId();
    if (id === null) return false;
    this.entries.find((e) => e.id === id)?.entry.close();
    return true;
  }
}
