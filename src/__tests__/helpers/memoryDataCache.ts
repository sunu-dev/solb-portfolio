import { AsyncLocalStorage } from 'node:async_hooks';
import { vi } from 'vitest';

// Next 서버는 next/cache를 읽기 전에 이것을 준비한다. 시험에서도 먼저 준비되게 이 파일을 다른 모듈보다 앞에서 import한다.
Object.assign(globalThis, { AsyncLocalStorage });

/** Next 데이터 캐시를 메모리로 대신한다. unstable_cache는 실제 함수를 쓰므로 열쇠를 만드는 방법과 빈 칸을 다루는 순서까지 함께 시험된다. */
export function memoryDataCache() {
  const entries = new Map<string, { value: unknown; at: number }>();
  let writes = 0;
  vi.stubGlobal('__incrementalCache', {
    isOnDemandRevalidate: false,
    generateSimpleCacheKey: async (key: string) => key,
    get: async (key: string, { revalidate }: { revalidate: number }) => {
      const entry = entries.get(key);
      return entry ? { value: entry.value, isStale: Date.now() - entry.at > revalidate * 1000 } : null;
    },
    set: async (key: string, value: unknown) => { writes++; entries.set(key, { value, at: Date.now() }); },
  });
  return { writes: () => writes, keys: () => [...entries.keys()] };
}
