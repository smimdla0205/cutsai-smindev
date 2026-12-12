import { redirect } from 'next/navigation';
import ReviewEpisodesPage from './episodes/page';

export { metadata } from './episodes/page';

export default async function HomePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  if (params.sample) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) value.forEach(item => search.append(key, item));
      else if (value !== undefined) search.set(key, value);
    }
    redirect('/studio?' + search.toString());
  }
  return <ReviewEpisodesPage />;
}
