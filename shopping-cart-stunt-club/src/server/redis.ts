import { redis } from '@devvit/web/server';
import { read, type Change, type Store } from './store.ts';

export class RedisStore implements Store {
  async get<T>(key: string) {
    return read<T>((await redis.get(key)) ?? undefined);
  }

  range(key: string, start: number, end: number, { reverse = false, byScore = false } = {}) {
    return redis.zRange(key, start, end, { reverse, by: byScore ? 'score' : 'rank' });
  }

  size(key: string) {
    return redis.zCard(key);
  }

  async change<T>(keys: string[], fn: (values: (string | undefined)[]) => Change<T>) {
    for (let attempt = 0; attempt < 7; attempt++) {
      const txn = await redis.watch(...keys);
      let finished = false;
      let queued = false;
      try {
        const current = await Promise.all(keys.map(async (key) => (await redis.get(key)) ?? undefined));
        const { result, writes } = fn(current);
        if (!writes?.length) return result;
        await txn.multi();
        queued = true;
        for (const write of writes) {
          if ('value' in write) await txn.set(write.key, JSON.stringify(write.value));
          else if ('add' in write) await txn.zAdd(write.key, write.add);
          else await txn.zRem(write.key, [write.remove]);
        }
        const confirmation = await txn.exec();
        finished = true;
        if (confirmation?.length === writes.length) return result;
      } finally {
        if (!finished) await (queued ? txn.discard() : txn.unwatch()).catch(() => undefined);
      }
    }
    throw new Error('The edition is busy. Try again.');
  }
}
