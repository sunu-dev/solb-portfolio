import { getReleaseSchedule } from '@/lib/economicFeed';
import type { NewYearDay } from './days';
import { newYearDays } from './daysData';

/** 화면과 달력 파일이 함께 쓰는 목록(서버). 공식 일정이 옮겨지면 따라가고, 못 가져오면 저장해 둔 일정을 쓴다. */
export const loadNewYearDays = async (): Promise<NewYearDay[]> => newYearDays(await getReleaseSchedule(5500, ['bls', 'bea', 'fed', 'bok']));
