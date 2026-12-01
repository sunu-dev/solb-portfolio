import { notFound } from 'next/navigation';
import StageScenePreview from './StageScenePreview';
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <StageScenePreview />;
}
