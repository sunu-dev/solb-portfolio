import { notFound } from 'next/navigation';
import HeaderPreview from './HeaderPreview';
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <HeaderPreview />;
}
