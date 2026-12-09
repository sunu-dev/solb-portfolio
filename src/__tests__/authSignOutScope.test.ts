import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// 2026-12-09 audit: the SDK default ('global') signed every device out, and those devices kept
// receiving the account's push alerts. Logging out here must only end this browser's session.
it('signs out this browser only and releases push when a logout is detected', () => {
  const source = readFileSync('src/hooks/useAuth.ts', 'utf8');
  expect(source).toContain("supabase.auth.signOut({ scope: 'local' })");
  expect(source).not.toMatch(/await supabase\.auth\.signOut\(\s*\)/);
  const logoutBranch = source.slice(source.indexOf('if (prevId && !newId)'));
  expect(logoutBranch.slice(0, 600)).toContain('releaseBrowserPushOnSignOut(null)');
});
