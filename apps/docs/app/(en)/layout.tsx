import { DocsRoot } from '@/lib/docs';

export default function Layout({ children }: LayoutProps<'/'>) {
  return <DocsRoot language="en">{children}</DocsRoot>;
}
