import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import JoobiLoadingCharacter from '@/components/learning/JoobiLoadingCharacter';
import AccountAccessStatus from '@/components/auth/AccountAccessStatus';
describe('startup loading and recovery',()=>{
 it('keeps a native reload fallback in initial HTML before JavaScript is ready',()=>{
  const html=renderToStaticMarkup(createElement(AccountAccessStatus));
  expect(html).toContain('role="status"');expect(html).toContain('연결 중');
  expect(html).toContain('action="/"');expect(html).toContain('method="get"');
  expect(html).not.toContain('주비를 준비하고 있어요');expect(html).not.toContain('로그인과 계정 정보를');
 });
 it('exposes the failure reason and retry without requiring a disclosure',()=>{
  const html=renderToStaticMarkup(createElement(AccountAccessStatus,{error:true,message:'연결 확인 필요',onRetry:()=>{},onSwitchAccount:()=>{}}));
  expect(html).toContain('role="alert"');expect(html).toContain('연결 확인 필요');expect(html).toContain('다시 연결하기');
  expect(html).toContain('다른 계정으로 로그인');expect(html).not.toContain('<details');expect(html).not.toContain('role="status"');
 });
 it('identifies account checks without presenting a server failure as a user connection problem',()=>{
  const pending=renderToStaticMarkup(createElement(AccountAccessStatus,{phase:'consent'}));
  expect(pending).toContain('이용 동의 내역을 확인하고 있어요.');
  expect(pending).toContain('data-mood="privacy"');
  const failed=renderToStaticMarkup(createElement(AccountAccessStatus,{phase:'session',error:true,onRetry:()=>{}}));
  expect(failed).toContain('지금 계정을 확인할 수 없어요');
  expect(failed).toContain('data-mood="retry"');
  expect(failed).toContain('서버 응답을 받지 못했어요');
  expect(failed).toContain('다시 연결하기');
 });
 it.each([
  ['consent', '이용 동의를 확인하지 못했어요', '저장된 동의 내역'],
  ['invite', '이용 권한을 확인하지 못했어요', '초대 기록'],
 ] as const)('identifies which signed-in check needs a retry for %s', (phase, title, detail) => {
  const html = renderToStaticMarkup(createElement(AccountAccessStatus, { phase, error: true, onRetry: () => {} }));
  expect(html).toContain(title);
  expect(html).toContain(detail);
  expect(html).toContain('다시 연결하기');
 });
});

describe('service mode screens', () => {
 it('says the service is paused for maintenance instead of showing a connection error', () => {
  const html = renderToStaticMarkup(createElement(AccountAccessStatus, { phase: 'maintenance', error: true, onRetry: () => {} }));
  expect(html).toContain('주비를 잠시 점검하고 있어요');
  expect(html).toContain('다시 확인하기');
  expect(html).not.toContain('다시 연결하기');
 });
});

describe('articulated loading character', () => {
 it('keeps SVG resources unique when more than one loading surface is mounted', () => {
  const html = renderToStaticMarkup(createElement('div', null, createElement(JoobiLoadingCharacter), createElement(JoobiLoadingCharacter, {error:true})));
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  for (const match of html.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(match[1]);
  expect(html).toContain('data-state="pending"');
  expect(html).toContain('data-state="error"');
  expect(html).not.toContain('↻');
 });
});
