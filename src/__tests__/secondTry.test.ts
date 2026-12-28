import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { failureReason, secondTry } from '@/lib/secondTry';

const later = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms));
const fails = (ms: number, message: string) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('reads once when the first answer comes in time', async () => {
  const read = vi.fn(() => later(2_900, 'first')), second = vi.fn();
  const result = secondTry(read, 3_000, second);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await result).toBe('first');
  expect(read).toHaveBeenCalledTimes(1); expect(second).not.toHaveBeenCalled();
});
it('reads again at once after a failure', async () => {
  const read = vi.fn().mockImplementationOnce(() => fails(10, 'socket closed')).mockImplementationOnce(() => later(400, 'second')), second = vi.fn();
  const result = secondTry(read, 3_000, second);
  await vi.advanceTimersByTimeAsync(410);
  expect(await result).toBe('second');
  expect(second).toHaveBeenCalledExactlyOnceWith('socket closed');
});
it('does not wait for a first read that hangs', async () => {
  const read = vi.fn().mockImplementationOnce(() => fails(9_000, 'aborted')).mockImplementationOnce(() => later(400, 'second')), second = vi.fn();
  const result = secondTry(read, 3_000, second);
  await vi.advanceTimersByTimeAsync(3_400);
  expect(await result).toBe('second');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(read).toHaveBeenCalledTimes(2); expect(second).toHaveBeenCalledTimes(1); // 늦게 온 실패가 세 번째를 부르지 않는다
});
it('uses a slow first answer that beats the second', async () => {
  const read = vi.fn().mockImplementationOnce(() => later(3_200, 'first')).mockImplementationOnce(() => later(900, 'second'));
  const result = secondTry(read, 3_000);
  await vi.advanceTimersByTimeAsync(3_200);
  expect(await result).toBe('first');
});
it('names the cause that fetch hides behind "fetch failed"', () => {
  expect(failureReason(new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }))).toBe('fetch failed (ENOTFOUND)');
  expect(failureReason(new TypeError('fetch failed', { cause: new Error('other side closed') }))).toBe('fetch failed (other side closed)');
  expect(failureReason('closed')).toBe('closed');
});
it('fails only when both fail, with both reasons', async () => {
  const read = vi.fn().mockImplementationOnce(() => fails(10, 'one')).mockImplementationOnce(() => fails(10, 'two'));
  const result = secondTry(read, 3_000).then(() => 'none', failureReason);
  await vi.advanceTimersByTimeAsync(20);
  expect(await result).toBe('one / two');
});
