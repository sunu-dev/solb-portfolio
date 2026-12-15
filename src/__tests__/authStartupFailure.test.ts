import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({effects:[] as Array<()=>void|(()=>void)>,values:[] as unknown[],index:0,getSession:vi.fn(),listen:vi.fn(),reset:vi.fn(),clear:vi.fn(),demo:vi.fn(),preserve:vi.fn(),handoff:vi.fn()}));
vi.mock('react',()=>({useState:(value:unknown)=>{const i=m.index++;m.values[i]=value;return [value,(next:unknown)=>{m.values[i]=typeof next==='function'?(next as (p:unknown)=>unknown)(m.values[i]):next}]},useRef:(current:unknown)=>({current}),useCallback:(fn:unknown)=>fn,useEffect:(fn:()=>void|(()=>void))=>m.effects.push(fn)}));
vi.mock('@/lib/supabase',()=>({supabase:{auth:{getSession:m.getSession,onAuthStateChange:m.listen}}}));
vi.mock('@/lib/userStorage',()=>({clearUserStorage:m.clear}));
vi.mock('@/lib/portfolioVaultHandoff',()=>({finishPortfolioVaultHandoff:m.handoff}));
vi.mock('@/lib/portfolioIdentity',()=>({preserveUnsyncedPortfolio:m.preserve}));
vi.mock('@/store/portfolioStore',()=>({usePortfolioStore:{getState:()=>({resetPortfolio:m.reset,clearGuestDemo:m.demo,clearGuestWatchView:vi.fn(),portfolioSyncStatus:'error'}),persist:{getOptions:()=>({partialize:()=>({portfolioOwnerId:'A',stocks:{investing:[{symbol:'AAPL',shares:2}]}})})}}}));
import {useAuth as invokeAuthHarness} from '@/hooks/useAuth';
let cleanup:(()=>void)|undefined;
let event:((type:string,session:unknown)=>void)|undefined;
beforeEach(()=>{vi.clearAllMocks();m.preserve.mockReset();m.handoff.mockReset().mockResolvedValue(false);vi.useFakeTimers();vi.stubGlobal('localStorage',{});vi.stubGlobal('window',{location:{reload:vi.fn()}});m.index=0;m.effects=[];m.values=[];m.listen.mockImplementation((listener)=>{event=listener;return {data:{subscription:{unsubscribe:vi.fn()}}}})});
afterEach(()=>{cleanup?.();vi.useRealTimers();vi.unstubAllGlobals()});
// React hooks are replaced by the deterministic harness above.
function mount(){const auth=invokeAuthHarness();cleanup=m.effects[0]()||undefined;return auth}
describe('authentication startup boundary',()=>{
 it('awaits encrypted handoff and only exposes the newest identity without a plaintext recovery copy',async()=>{
  let finish!:()=>void;
  const pending=new Promise<boolean>(resolve=>{finish=()=>resolve(true)});
  m.handoff.mockReturnValue(pending);
  m.getSession.mockResolvedValue({data:{session:{user:{id:'A'}}},error:null});mount();await vi.advanceTimersByTimeAsync(0);
  expect(event?.('SIGNED_IN',{user:{id:'B'}})).toBeUndefined();
  expect(m.values[2]).toBe(true);expect(m.values[0]).toEqual({id:'A'});
  await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_IN',{user:{id:'C'}});await vi.advanceTimersByTimeAsync(0);
  expect(m.clear).not.toHaveBeenCalled();
  finish();await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toEqual({id:'C'});expect(m.values[2]).toBe(false);
  expect(m.preserve).not.toHaveBeenCalled();expect(m.clear).toHaveBeenCalledTimes(1);
 });
 it('does not clear or expose a new account when encrypted local persistence fails',async()=>{
  m.handoff.mockRejectedValue(new Error('local_save_failed'));
  m.getSession.mockResolvedValue({data:{session:{user:{id:'A'}}},error:null});mount();await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_OUT',null);await vi.advanceTimersByTimeAsync(0);
  expect(m.values[3]).toBe(true);expect(m.values[0]).toEqual({id:'A'});
  expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();expect(m.preserve).not.toHaveBeenCalled();
 });
 it('recovers from a rejected lookup without clearing or adopting a portfolio',async()=>{
  m.getSession.mockRejectedValue(Error('offline'));const auth=mount();await vi.advanceTimersByTimeAsync(0);
  expect(m.values[2]).toBe(false);expect(m.values[3]).toBe(true);expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();
  await auth.retry();expect(window.location.reload).toHaveBeenCalledOnce();expect(m.getSession).toHaveBeenCalledOnce();expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();
 });
 it('says the check is slow at 6 s, shows a retryable error at 20 s, and recovers when the same lookup succeeds late',async()=>{
  let finish!:(value:unknown)=>void;m.getSession.mockReturnValue(new Promise(resolve=>{finish=resolve}));mount();
  await vi.advanceTimersByTimeAsync(6000);expect(m.values[3]).toBe(false);expect(m.values[4]).toBe(true);
  await vi.advanceTimersByTimeAsync(14000);expect(m.values[3]).toBe(true);
  finish({data:{session:{user:{id:'old'}}}});await vi.advanceTimersByTimeAsync(0);expect(m.values[0]).toEqual({id:'old'});expect(m.values[3]).toBe(false);expect(m.reset).not.toHaveBeenCalled();
 });
 it('does not turn an initial null event during a network failure into a guest',async()=>{
  m.getSession.mockRejectedValue(Error('offline'));mount();event?.('INITIAL_SESSION',null);await vi.advanceTimersByTimeAsync(0);
  expect(m.values[3]).toBe(true);expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();
 });
 it('still opens a genuine guest after a successful empty session lookup',async()=>{
  m.getSession.mockResolvedValue({data:{session:null},error:null});mount();event?.('INITIAL_SESSION',null);await vi.advanceTimersByTimeAsync(0);
  expect(m.values[2]).toBe(false);expect(m.values[3]).toBe(false);
 });
 it('does not resurrect a timed-out lookup after a newer sign-out event',async()=>{
  let finish!:(value:unknown)=>void;m.getSession.mockReturnValue(new Promise(resolve=>{finish=resolve}));mount();
  await vi.advanceTimersByTimeAsync(20000);event?.('SIGNED_OUT',null);finish({data:{session:{user:{id:'old'}}},error:null});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toBeNull();expect(m.values[3]).toBe(false);
 });
 it('keeps a newer auth event when the initial lookup resolves late',async()=>{
  let finish!:(value:unknown)=>void;m.getSession.mockReturnValue(new Promise(resolve=>{finish=resolve}));mount();
  event?.('SIGNED_IN',{user:{id:'new'}});finish({data:{session:{user:{id:'old'}}}});await vi.advanceTimersByTimeAsync(12000);
  expect(m.values[0]).toEqual({id:'new'});expect(m.values[3]).toBe(false);
 });
 it('treats session lookup errors as failure even if a payload exists',async()=>{
  m.getSession.mockResolvedValue({data:{session:null},error:Error('locked')});mount();await vi.advanceTimersByTimeAsync(0);expect(m.values[3]).toBe(true);
 });
 it('quarantines data on actual account switch and signout events',async()=>{
  m.getSession.mockResolvedValue({data:{session:{user:{id:'A'}}},error:null});mount();await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_IN',{user:{id:'B'}});await vi.advanceTimersByTimeAsync(0);expect(m.reset).toHaveBeenCalledTimes(1);event?.('SIGNED_OUT',null);await vi.advanceTimersByTimeAsync(0);expect(m.reset).toHaveBeenCalledTimes(2);
 });
 it('preserves pending edits before clearing the outgoing account',async()=>{
  const order:string[]=[];m.preserve.mockImplementation(()=>order.push('preserve'));m.clear.mockImplementation(()=>order.push('clear'));
  m.getSession.mockResolvedValue({data:{session:{user:{id:'A'}}},error:null});mount();await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_OUT',null);await vi.advanceTimersByTimeAsync(0);
  expect(order).toEqual(['preserve','clear']);expect(m.preserve).toHaveBeenCalledWith('A',expect.any(Object),'error',expect.any(Object));
 });
 it('closes the identity boundary without deleting pending edits when their recovery copy cannot be saved',async()=>{
  m.preserve.mockImplementation(()=>{throw Error('quota')});
  m.getSession.mockResolvedValue({data:{session:{user:{id:'A'}}},error:null});const auth=mount();await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_IN',{user:{id:'B'}});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[3]).toBe(true);expect(m.values[0]).toEqual({id:'A'});expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();
  await auth.signOut();expect(m.clear).not.toHaveBeenCalled();expect(m.reset).not.toHaveBeenCalled();
  await auth.retry();expect(window.location.reload).not.toHaveBeenCalled();
 });
});

// 2026-12-15: 홈은 저장된 로그인 기록으로 먼저 그리고(토큰 갱신 대기 없음), 갱신 결과가 오면 실제 값으로 바꾼다.
// 상태 순서: 0 user, 1 session, 2 loading, 3 error, 4 slow, 5 provisional.
describe('provisional home identity from the stored session',()=>{
 const KEY='sb-example-auth-token';
 function mountProvisional(stored:unknown){
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://example.supabase.co');
  vi.stubGlobal('window',{location:{reload:vi.fn()},localStorage:{getItem:(key:string)=>key===KEY&&stored?JSON.stringify(stored):null}});
  const auth=invokeAuthHarness({provisional:true});cleanup=m.effects[0]()||undefined;return auth;
 }
 afterEach(()=>vi.unstubAllEnvs());
 it('shows the stored account before the token refresh answers, without error screens',async()=>{
  m.getSession.mockReturnValue(new Promise(()=>{}));
  mountProvisional({refresh_token:'r',user:{id:'A'}});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toEqual({id:'A'});expect(m.values[2]).toBe(false);expect(m.values[5]).toBe(true);expect(m.values[1]).toBeNull();
  await vi.advanceTimersByTimeAsync(25000);expect(m.values[3]).toBe(false);expect(m.values[4]).toBe(false);
 });
 it('replaces the stored account with the refreshed session',async()=>{
  let finish!:(value:unknown)=>void;m.getSession.mockReturnValue(new Promise(resolve=>{finish=resolve}));
  mountProvisional({refresh_token:'r',user:{id:'A'}});await vi.advanceTimersByTimeAsync(0);
  finish({data:{session:{user:{id:'A'},access_token:'t'}},error:null});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[1]).toEqual({user:{id:'A'},access_token:'t'});expect(m.values[5]).toBe(false);
 });
 it('falls back to signed out when the refresh finds no session',async()=>{
  let finish!:(value:unknown)=>void;m.getSession.mockReturnValue(new Promise(resolve=>{finish=resolve}));
  mountProvisional({refresh_token:'r',user:{id:'A'}});await vi.advanceTimersByTimeAsync(0);
  finish({data:{session:null},error:null});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toBeNull();expect(m.values[5]).toBe(false);
 });
 it('runs the normal sign-out cleanup when the stored session is rejected',async()=>{
  m.getSession.mockReturnValue(new Promise(()=>{}));
  mountProvisional({refresh_token:'r',user:{id:'A'}});await vi.advanceTimersByTimeAsync(0);
  event?.('SIGNED_OUT',null);await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toBeNull();expect(m.reset).toHaveBeenCalledTimes(1);expect(m.values[5]).toBe(false);
 });
 it('waits as before without a usable stored session or outside the home screen',async()=>{
  m.getSession.mockReturnValue(new Promise(()=>{}));
  mountProvisional({user:{id:'A'}});await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toBeNull();expect(m.values[2]).toBe(true);
  m.index=0;m.effects=[];m.values=[];cleanup?.();
  vi.stubGlobal('window',{location:{reload:vi.fn()},localStorage:{getItem:()=>JSON.stringify({refresh_token:'r',user:{id:'A'}})}});
  invokeAuthHarness();cleanup=m.effects[0]()||undefined;await vi.advanceTimersByTimeAsync(0);
  expect(m.values[0]).toBeNull();expect(m.values[2]).toBe(true);
 });
});
