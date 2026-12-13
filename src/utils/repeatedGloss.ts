/**
 * 한 화면에서 같은 용어 풀이를 두 번 하지 않는다. 'FSD(운전자 감독형 자율주행 기능)'를 앞 문단에서 풀었다면
 * 뒤 문단에서는 'FSD'만 남긴다. 같은 낱말이라도 풀이가 다르면(기반 모델·대규모 언어 모델) 서로 다른 뜻일 수 있어 그대로 둔다.
 */
export function withoutRepeatedGlosses(texts: readonly (string | undefined)[]): (string | undefined)[] {
  const seen = new Set<string>();
  return texts.map(text => text?.replace(/([0-9A-Za-z가-힣]+)\(([^()]{2,80})\)/g, (match, term: string, gloss: string) => {
    const key = `${term.toLowerCase()}(${gloss.trim()})`;
    if (seen.has(key)) return term;
    seen.add(key);
    return match;
  }));
}
