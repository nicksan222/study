import { DocsRoot } from '@/lib/docs';

export default function Layout({ children }: LayoutProps<'/'>) {
  return <DocsRoot language="it">{children}</DocsRoot>;
}
