export type AssistantFollowUpStyle = 'simpler' | 'example';

/** Only a standalone rewrite request: naming a new topic must still retrieve its own evidence. */
export function assistantFollowUpStyleText(input: string): AssistantFollowUpStyle | null {
  const text = input.replace(/\s+/g, '').replace(/[.!?。？！,，]/g, '')
    .replace(/^(?:아직|조금|좀)?(?:어려워요?|어렵네|이해가안돼요?|이해가안되네)/, '')
    .replace(/^(?:그럼|그러면)/, '');
  const ending = '(?:설명(?:해줘|해주세요|해줄래|해줄래요)|말해줘|알려줘|알려주세요)';
  const firstCheck = '(?:내가)?먼저확인할것부터';
  if (new RegExp(`^(?:좀)?(?:예를(?:하나)?들어(?:서)?|예시로)(?:${firstCheck})?${ending}$`).test(text)) return 'example';
  if (new RegExp(`^(?:좀)?(?:더)?(?:쉽게|쉬운말로)(?:${firstCheck})?${ending}$`).test(text)) return 'simpler';
  return null;
}

// A country-only follow-up changes the market but keeps the last sector.
export function followUpMarket(text: string) {
  const country = text.trim().match(/^(?:(?:그럼|그러면|이번엔|이번에는)\s*)?(국내|한국|미국)(?:은|는|도|에서는)?\s*(.*)$/);
  if (!country) return;
  const rest = country[2];
  const status = /^(?:어때(?:요)?|어떤가요|어떨까(?:요)?|어떨\s*(?:거|것)\s*같(?:아|아요|나요))?[?!？.\s]*$/;
  const price = /^(?:주가|가격)(?:는|은|가|이|도)?\s*(?:(?:어떻게\s*)?(?:움직였|올랐|내렸)(?:어|어요|나요)|어때(?:요)?)?[?!？.\s]*$/;
  if (status.test(rest) || price.test(rest)) return country[1] === '미국' ? 'us' : 'kr';
}
