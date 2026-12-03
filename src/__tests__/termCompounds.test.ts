import { describe, expect, it } from 'vitest';
import { financialTermMatches } from '@/lib/financialTerms';

const linked = (text: string) => financialTermMatches(text).map(match => match.word);

describe('뜻이 그대로인 합성어는 자기 설명으로 연결된다', () => {
  it('기준금리·정책금리·소비자물가·분산투자', () => {
    expect(linked('한국은행이 기준금리를 동결했어요.')).toContain('기준금리');
    expect(linked('연준의 정책금리는 그대로예요.')).toContain('정책금리');
    expect(linked('소비자물가가 2% 올랐어요.')).toContain('소비자물가');
    expect(linked('분산투자는 손실을 없애지는 않아요.')).toContain('분산투자');
  });
  it('다른 낱말의 조각은 여전히 연결하지 않는다', () => {
    expect(linked('선물가격이 크게 움직였어요.')).not.toContain('물가');
    expect(linked('매출채권이 늘었어요.')).not.toContain('채권');
  });
});
