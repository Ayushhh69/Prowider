// src/components/Legal.tsx
// The frame of the two legal pages: a title, the draft notice, the text.
import Shell from './Shell'

export default function Legal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Shell narrow>
      <article className="prose legal">
        <h1>{title}</h1>
        <p className="alert" role="note">
          <strong>Draft for the owner&rsquo;s legal review.</strong> This page describes what the software does. It names no company, address or governing law because the owner has not supplied them; a lawyer should complete and approve it before the service is offered to the public.
        </p>
        {children}
      </article>
    </Shell>
  )
}
