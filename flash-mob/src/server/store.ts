export type Member = { member: string; score: number };
type Write = { key: string; value: unknown } | { key: string; add: Member } | { key: string; remove: string };

export type Change<T> = { result: T; writes?: Write[] };

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  range(key: string, start: number, end: number, options?: { reverse?: boolean; byScore?: boolean }): Promise<Member[]>;
  size(key: string): Promise<number>;
  scoreCounts(key: string, score: number): Promise<{ count: number; below: number; above: number }>;
  change<T>(keys: string[], fn: (values: (string | undefined)[]) => Change<T>): Promise<T>;
}

export function read<T>(value: string | undefined): T | undefined {
  return value === undefined ? undefined : JSON.parse(value) as T;
}

export class MemoryStore implements Store {
  private values = new Map<string, string>();
  private lists = new Map<string, Map<string, number>>();

  async get<T>(key: string) {
    return read<T>(this.values.get(key));
  }

  async range(key: string, start: number, end: number, { reverse = false, byScore = false } = {}) {
    const rows = [...(this.lists.get(key) ?? new Map<string, number>())]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0));
    if (reverse) rows.reverse();
    if (byScore) return rows.filter((row) => row.score >= start && row.score <= end);
    return rows.slice(start, end < 0 ? undefined : end + 1);
  }

  async size(key: string) {
    return this.lists.get(key)?.size ?? 0;
  }

  async scoreCounts(key: string, score: number) {
    const scores = this.lists.get(key);
    let below = 0;
    let above = 0;
    for (const value of scores?.values() ?? []) {
      if (value < score) below++;
      if (value > score) above++;
    }
    return { count: scores?.size ?? 0, below, above };
  }

  async change<T>(keys: string[], fn: (values: (string | undefined)[]) => Change<T>) {
    const { result, writes } = fn(keys.map((key) => this.values.get(key)));
    for (const write of writes ?? []) {
      if ('value' in write) this.values.set(write.key, JSON.stringify(write.value));
      else if ('add' in write) {
        const list = this.lists.get(write.key) ?? new Map<string, number>();
        list.set(write.add.member, write.add.score);
        this.lists.set(write.key, list);
      } else this.lists.get(write.key)?.delete(write.remove);
    }
    return result;
  }
}
