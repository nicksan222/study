import { createFileRoute, redirect } from '@tanstack/react-router';

/** Shorts were once part of Practice, so links kept from then still open them. */
export const Route = createFileRoute('/practice/shorts/')({
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/shorts', search, replace: true });
  }
});
