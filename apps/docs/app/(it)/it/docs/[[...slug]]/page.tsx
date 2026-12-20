import { DocsArticle, docsMetadata, docsParams } from '@/lib/docs';

export default async function Page({ params }: PageProps<'/it/docs/[[...slug]]'>) {
  return <DocsArticle language="it" slug={(await params).slug} />;
}

export const generateStaticParams = () => docsParams('it');

export async function generateMetadata({ params }: PageProps<'/it/docs/[[...slug]]'>) {
  return docsMetadata('it', (await params).slug);
}
