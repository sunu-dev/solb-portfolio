'use client';

import { useSyncExternalStore } from 'react';
import { BLANK_PAGE, readNewYearPage, watchNewYearPage, type NewYearPage } from '@/lib/newYear/store';

const blank = () => BLANK_PAGE;
/** 이 브라우저에 적어 둔 새해 첫 장. 서버가 만든 화면과 맞추려고 처음 한 번은 빈 장이다. */
export const useNewYearPage = (): NewYearPage => useSyncExternalStore(watchNewYearPage, readNewYearPage, blank);

const never = () => () => {};
/** 브라우저에서 그린 뒤인가. 서버가 만든 화면과 첫 그림에서는 false다. */
export const useMounted = (): boolean => useSyncExternalStore(never, () => true, () => false);
