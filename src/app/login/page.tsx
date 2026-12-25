// src/app/login/page.tsx
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Shell from '@/components/Shell'
import { currentUser } from '@/lib/auth'
import { AuthForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Sign in' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await currentUser()
  if (user) redirect(user.role === 'admin' ? '/admin' : '/dashboard')
  const { next } = await searchParams
  // Only a path on this site is accepted as the place to go next
  const safeNext = typeof next === 'string' && /^\/[a-z0-9\-/]*$/i.test(next) ? next : ''
  return (
    <Shell user={null} narrow>
      <AuthForm mode="login" next={safeNext} />
    </Shell>
  )
}
