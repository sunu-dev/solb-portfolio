/**
 * 먼저 보낸 읽기가 늦거나 실패하면 한 번 더 보내고, 먼저 온 답을 쓴다.
 * 쉬고 있던 서버가 이미 끊긴 DB 연결을 다시 쓰면 첫 읽기만 실패하거나 멈출 수 있다. 두 번 보내도 되는 읽기에만 쓴다.
 */
export function secondTry<T>(read: () => Promise<T>, patienceMs: number, onSecond?: (reason: string) => void): Promise<T> {
  const first = read();
  const second = new Promise<T>((resolve, reject) => {
    let sent = false;
    const again = (reason: string) => {
      if (sent) return;
      sent = true;
      onSecond?.(reason);
      read().then(resolve, reject);
    };
    const timer = setTimeout(() => again(`no answer in ${patienceMs}ms`), patienceMs);
    first.then(() => clearTimeout(timer), error => { clearTimeout(timer); again(failureReason(error)); });
  });
  return Promise.any([first, second]);
}

/** 서버 기록에 남길 실패 이유. 두 번 다 실패했으면 둘 다 적는다. */
export function failureReason(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(failureReason).join(' / ');
  if (!(error instanceof Error)) return String(error).slice(0, 200);
  // 연결이 안 되면 fetch는 'fetch failed'라고만 하고 까닭은 cause에 둔다.
  const cause = error.cause instanceof Error ? ` (${(error.cause as Error & { code?: string }).code ?? error.cause.message})` : '';
  return (error.message + cause).slice(0, 200);
}
