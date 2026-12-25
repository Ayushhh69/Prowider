// src/app/track/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import TrackView from './View'

export const metadata: Metadata = { title: 'Track a request' }

export default async function TrackPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams
  return (
    <Shell narrow>
      <TrackView initialReference={typeof ref === 'string' ? ref.slice(0, 20) : ''} />
    </Shell>
  )
}
