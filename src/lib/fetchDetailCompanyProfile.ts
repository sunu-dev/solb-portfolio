import { readDetailCompanyProfile } from './companyBusinessProfile';

/** Both the detail and linked articles honor the same publication decision. */
export async function fetchDetailCompanyProfile(symbol: string, signal: AbortSignal) {
  try {
    const response = await fetch('/api/company-profile?symbol=' + encodeURIComponent(symbol), {
      // Include connection and cold-start time in addition to the server's 3s database budget.
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    const json = await response.json();
    return readDetailCompanyProfile(symbol, response.status, json?.data);
  } catch {
    return readDetailCompanyProfile(symbol, 0);
  }
}
