'use client';

import { useEffect, useMemo, useState } from 'react';
import { getSearchCatalogState, subscribeSearchCatalog } from '@/lib/stockSearchClient';
import { bareListingCode, sidecarHoldings } from '@/lib/sidecarPresentation';
import type { StockItem } from '@/config/constants';

export function useSidecarHoldings(investing: StockItem[], enabled: boolean) {
  const [catalog, setCatalog] = useState(getSearchCatalogState);
  const needsCatalog = enabled && investing.some(item => !item.demo && item.shares > 0 && bareListingCode(item.symbol));
  useEffect(() => {
    if (needsCatalog) return subscribeSearchCatalog(setCatalog);
  }, [needsCatalog]);
  return useMemo(() => {
    const listings = needsCatalog && !catalog.loading ? catalog.index.map(row => ({ symbol: row.item.symbol, name: row.item.description })) : undefined;
    return sidecarHoldings(enabled ? investing : [], listings);
  }, [investing, catalog, needsCatalog, enabled]);
}
