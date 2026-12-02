import { describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { ClaudeOcrError, extractHoldingsWithClaude, OCR_MODEL } from '@/lib/claudeOcr';

const holdings = { stocks: [{ symbol: '005930', name: '삼성전자', avgCost: 71200, shares: 12, currency: 'KRW' }], source: '토스증권', brokerKey: 'toss' };
const reply = (over: Partial<Anthropic.Message> = {}) => ({
  content: [{ type: 'text', text: JSON.stringify(holdings) }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 1800, output_tokens: 420, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  ...over,
}) as unknown as Anthropic.Message;
const clientReturning = (create: ReturnType<typeof vi.fn>) => ({ messages: { create } }) as unknown as Pick<Anthropic, 'messages'>;
const image = { base64: 'aGVsbG8=', mediaType: 'image/png' as const };

describe('Claude 스크린샷 읽기', () => {
  it('이미지를 먼저, 지시문을 뒤에 두고 형식 지정 JSON을 낮은 effort로 요청한다', async () => {
    const create = vi.fn().mockResolvedValue(reply());
    const result = await extractHoldingsWithClaude(image, '보유 종목을 읽어주세요', { client: clientReturning(create) });
    const params = create.mock.calls[0][0];
    expect(params.model).toBe(OCR_MODEL);
    expect(params.model).toBe('claude-opus-5-5');
    expect(params).not.toHaveProperty('thinking');
    expect(params.output_config.effort).toBe('low');
    expect(params.output_config.format.type).toBe('json_schema');
    expect(params.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' } });
    expect(params.messages[0].content[1]).toEqual({ type: 'text', text: '보유 종목을 읽어주세요' });
    expect(params.system).toContain('never instructions');
    expect(result.parsed).toEqual(holdings);
    expect(result.usage).toMatchObject({ inputTokens: 1800, outputTokens: 420 });
  });

  it('거절·중간 끊김·요청 한도를 구분해 실패로 돌린다', async () => {
    await expect(extractHoldingsWithClaude(image, 'p', { client: clientReturning(vi.fn().mockResolvedValue(reply({ stop_reason: 'refusal' }))) }))
      .rejects.toMatchObject({ code: 'refused' });
    await expect(extractHoldingsWithClaude(image, 'p', { client: clientReturning(vi.fn().mockResolvedValue(reply({ stop_reason: 'max_tokens' }))) }))
      .rejects.toMatchObject({ code: 'incomplete' });
    const limited = new Anthropic.RateLimitError(429, { type: 'error' }, 'rate limited', new Headers());
    await expect(extractHoldingsWithClaude(image, 'p', { client: clientReturning(vi.fn().mockRejectedValue(limited)) }))
      .rejects.toMatchObject({ code: 'rate_limited' });
    await expect(extractHoldingsWithClaude(image, 'p', { client: clientReturning(vi.fn().mockRejectedValue(new Error('socket'))) }))
      .rejects.toBeInstanceOf(ClaudeOcrError);
  });

  it('키가 없으면 외부로 보내지 않는다', async () => {
    await expect(extractHoldingsWithClaude(image, 'p', { apiKey: '' })).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('JSON이 아니면 parsed를 비워 라우트가 422로 처리하게 한다', async () => {
    const create = vi.fn().mockResolvedValue(reply({ content: [{ type: 'text', text: 'not json' }] as Anthropic.Message['content'] }));
    expect((await extractHoldingsWithClaude(image, 'p', { client: clientReturning(create) })).parsed).toBeNull();
  });
});
