// src/app/reset-password/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { AuthForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' }

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams
  return (
    <Shell narrow>
      <AuthForm mode="reset" token={typeof token === 'string' ? token : ''} />
    </Shell>
  )
}
