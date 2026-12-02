import { describe, expect, it } from 'vitest';
import { isOcrProviderEnabled } from '@/lib/ocrAvailability';

describe('isOcrProviderEnabled', () => {
  it('fails closed unless the UI flag is on and Anthropic is chosen as the provider', () => {
    expect(isOcrProviderEnabled({})).toBe(false);
    expect(isOcrProviderEnabled({ NEXT_PUBLIC_OCR_ENABLED: 'true' })).toBe(false);
    expect(isOcrProviderEnabled({ OCR_PROVIDER: 'anthropic' })).toBe(false);
    // The old free-Gemini attestation no longer opens image transfer.
    expect(isOcrProviderEnabled({ NEXT_PUBLIC_OCR_ENABLED: 'true', GEMINI_PAID_SERVICE: 'true' })).toBe(false);
    expect(isOcrProviderEnabled({ NEXT_PUBLIC_OCR_ENABLED: 'true', OCR_PROVIDER: 'Anthropic' })).toBe(false);
    expect(isOcrProviderEnabled({ NEXT_PUBLIC_OCR_ENABLED: 'true', OCR_PROVIDER: 'anthropic' })).toBe(true);
  });
});
