// src/app/forgot-password/page.tsx
import type { Metadata } from 'next'
import Shell from '@/components/Shell'
import { AuthForm } from '@/components/AuthForms'

export const metadata: Metadata = { title: 'Reset your password' }

export default function ForgotPasswordPage() {
  return (
    <Shell narrow>
      <AuthForm mode="forgot" />
    </Shell>
  )
}
