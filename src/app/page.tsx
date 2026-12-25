// src/app/page.tsx
import Link from 'next/link'
import Shell from '@/components/Shell'
import { prisma } from '@/lib/db'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const [services, providers, reviews] = await Promise.all([
    prisma.service.findMany({ orderBy: { id: 'asc' } }),
    prisma.provider.count({ where: { status: 'active' } }),
    prisma.review.count({ where: { hidden: false } }),
  ])

  return (
    <Shell>
      <div className="overview">
        <div className="overview-intro">
          <h1>One request, up to three local providers</h1>
          <p className="lead">
            Say what you need done. We pass it to providers who cover your area and have room for the work, and they call you back.
          </p>
          <div className="actions">
            <Link href="/request-service" className="btn btn-primary">
              Request a service
            </Link>
            <Link href="/track" className="btn">
              Track a request
            </Link>
          </div>
        </div>

        <dl className="stats stats-3">
          <div>
            <dt>Services</dt>
            <dd>{services.length}</dd>
          </div>
          <div>
            <dt>Providers</dt>
            <dd>{providers}</dd>
          </div>
          <div>
            <dt>Customer reviews</dt>
            <dd>{reviews}</dd>
          </div>
        </dl>
      </div>

      <section className="steps" aria-label="How it works">
        <ol>
          <li>
            <h3>Send one request</h3>
            <p>Name, phone, city and what you need. We confirm your number with a code, so providers know the request is real.</p>
          </li>
          <li>
            <h3>Providers call you</h3>
            <p>Your request goes to at most three providers, in turn, so no one firm takes every job. You get a reference to follow it.</p>
          </li>
          <li>
            <h3>Choose, then review</h3>
            <p>Pick who you like. Once the job is agreed you can leave a review that other customers see on the provider&rsquo;s profile.</p>
          </li>
        </ol>
      </section>

      <section className="split" aria-labelledby="pro-title">
        <div>
          <h2 id="pro-title">For providers</h2>
          <p>Leads come to you by email the moment they are assigned. Set the areas you cover, pause when you are busy, and report a bad lead to get the credit back.</p>
        </div>
        <div className="actions">
          <Link href="/apply" className="btn">
            Apply to join
          </Link>
          <Link href="/providers" className="btn">
            See our providers
          </Link>
        </div>
      </section>
    </Shell>
  )
}
