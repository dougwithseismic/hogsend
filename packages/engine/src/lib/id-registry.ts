/**
 * Generic id-keyed registry shared by all container-held provider registries
 * (email, SMS, analytics, CRM, enrichment, account-link).
 *
 * Last-writer-wins on the resolved id so consumer-supplied providers override
 * env-derived presets cleanly without duplicating Map boilerplate across six
 * registry classes.
 */
export class IdRegistry<T> {
  private readonly byId = new Map<string, T>();
  private readonly resolveId: (item: T) => string;

  constructor(resolveId: (item: T) => string, items: T[] = []) {
    this.resolveId = resolveId;
    for (const item of items) {
      this.register(item);
    }
  }

  /** Register (or replace) an item under its resolved id. Last-writer-wins. */
  register(item: T): void {
    const id = this.resolveId(item);
    this.byId.set(id, item);
  }

  get(id: string): T | undefined {
    return this.byId.get(id);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  getAll(): T[] {
    return [...this.byId.values()];
  }

  ids(): string[] {
    return [...this.byId.keys()];
  }

  count(): number {
    return this.byId.size;
  }
}
