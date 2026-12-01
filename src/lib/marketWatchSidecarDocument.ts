import { sidecarDirection, sidecarPhase, type SidecarNotice, type WatchCandidate, type WatchEvent } from './marketWatch';

const host = 'https://kind.krx.co.kr';
const documentLimit = 200_000;

// All three requests share a timeout and only use a KIND URL constructed here.
async function readHtml(url: string, request: typeof fetch, signal: AbortSignal): Promise<string> {
  const response = await request(url, {
    cache: 'no-store', redirect: 'error', signal,
    headers: { Accept: 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9' },
  });
  if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > documentLimit) {
    throw new Error('KIND notice unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.length;
      if (size > documentLimit) {
        await reader.cancel();
        throw new Error('KIND notice too large');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function matchesTitle(title: string, notice: SidecarNotice): boolean {
  const market = notice.market === 'KOSPI' ? '유가증권시장' : '코스닥시장';
  return title.includes(market) && /사이드\s*카|side\s*car/i.test(title)
    && /발동/.test(title) && !/미발동|예정|가능|조건|요건|임박/.test(title)
    && sidecarPhase(title) === 'triggered' && sidecarDirection(title) === notice.direction;
}

function textOnly(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Accept only the dated row on the two published sidecar forms, including seconds. */
export function parseSidecarTrigger(html: string, notice: SidecarNotice): string | null {
  if (notice.phase !== 'triggered' || !notice.direction || !matchesTitle(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '', notice)) return null;
  const rows = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), row => textOnly(row[1]));
  const controls = rows.join(' ').match(/프로그램\s*(매수|매도)\s*호가/g);
  if (!controls?.length || sidecarDirection(controls.join(' ')) !== notice.direction) return null;
  const times = rows.filter(row => /^(?:2\.\s*발동일시|1\.\s*일자 및 시각)\s/.test(row));
  if (times.length !== 1) return null;
  const match = times[0].match(/^(?:2\.\s*발동일시|1\.\s*일자 및 시각)\s+(\d{4})(?:년\s*|-)(\d{1,2})(?:월\s*|-)(\d{1,2})일?\s+(\d{1,2})(?:시\s*|:)(\d{2})(?:분\s*|:)(\d{2})초?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(part => part.padStart(2, '0'));
  if (year + month + day !== notice.receipt.slice(0, 8) || +hour > 23 || +minute > 59 || +second > 59) return null;
  const trigger = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}+09:00`);
  const published = Date.parse(notice.publishedAt);
  const cutoff = published % 60_000 === 0 ? published + 59_999 : published;
  if (!Number.isFinite(trigger) || !Number.isFinite(published) || trigger > cutoff) return null;
  return new Date(trigger).toISOString();
}

export async function readSidecarTrigger(notice: SidecarNotice, request: typeof fetch): Promise<string | null> {
  if (notice.phase !== 'triggered' || !notice.direction || !/^\d{14}$/.test(notice.receipt)) return null;
  const viewer = host + '/common/disclsviewer.do';
  const source = `${viewer}?method=searchInitInfo&acptNo=${notice.receipt}`;
  if (source !== notice.sourceUrl) return null;
  const signal = AbortSignal.timeout(6_000);
  const html = await readHtml(source, request, signal);
  const select = html.match(/<select\b[^>]*\bid=["']mainDoc["'][^>]*>([\s\S]*?)<\/select>/i)?.[1] ?? '';
  const matched = Array.from(select.matchAll(/<option\b([^>]*\bvalue=['"](\d{14})\|[YN]['"][^>]*)>([^<]*)<\/option>/gi))
    .filter(option => /selected\s*=/i.test(option[1]) && matchesTitle(option[3], notice));
  if (matched.length !== 1) return null;
  const docNo = matched[0][2];
  const receipt = notice.receipt;
  if (!docNo.startsWith(receipt.slice(0, 8))) return null;
  const location = await readHtml(`${viewer}?method=searchContents&docNo=${docNo}`, request, signal);
  const path = location.match(/\bparent\.setPath\(\s*['"]['"]\s*,\s*['"]([^'"]+)['"]/i)?.[1];
  const prefix = `${host}/external/${receipt.slice(0, 4)}/${receipt.slice(4, 6)}/${receipt.slice(6, 8)}/${receipt.slice(8)}/${docNo}/`;
  if (!path?.startsWith(prefix) || !/^\d{5}\.htm$/.test(path.slice(prefix.length))) return null;
  return parseSidecarTrigger(await readHtml(path, request, signal), notice);
}

/** One latest receipt per market/day. Reuse the published result on subsequent scans. */
export async function enrichSidecar(candidate: WatchCandidate, now: number, request: typeof fetch, previous?: WatchEvent): Promise<WatchCandidate> {
  const notice = candidate.sidecar;
  if (!notice || notice.phase !== 'triggered' || !notice.direction) return candidate;
  const prior = previous?.sidecar;
  let triggeredAt = prior?.phase === 'triggered' && prior.receipt === notice.receipt && prior.direction === notice.direction
    ? prior.triggeredAt : null;
  // Older unverified receipts remain dated history. Do not repeatedly fetch them.
  if (!triggeredAt && Math.abs(now - Date.parse(notice.publishedAt)) < 30 * 60_000) {
    try { triggeredAt = await readSidecarTrigger(notice, request); }
    catch { /* Preserve the official publication and leave the trigger clock unknown. */ }
  }
  return triggeredAt ? { ...candidate, sidecar: { ...notice, triggeredAt }, fingerprint: candidate.fingerprint + '|' + triggeredAt } : candidate;
}
