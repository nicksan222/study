import { DocsArticle, docsMetadata, docsParams } from '@/lib/docs';

export default async function Page({ params }: PageProps<'/docs/[[...slug]]'>) {
  return <DocsArticle language="en" slug={(await params).slug} />;
}

export const generateStaticParams = () => docsParams('en');

export async function generateMetadata({ params }: PageProps<'/docs/[[...slug]]'>) {
  return docsMetadata('en', (await params).slug);
}
