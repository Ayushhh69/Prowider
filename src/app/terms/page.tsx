// src/app/terms/page.tsx
import type { Metadata } from 'next'
import Legal from '@/components/Legal'

export const metadata: Metadata = { title: 'Terms of use (draft)' }

export default function TermsPage() {
  return (
    <Legal title="Terms of use">
      <h2>What the service does</h2>
      <p>Prowider passes a customer&rsquo;s request for a service to up to three independent providers. It does not carry out the work, set the price or take payment from customers. Any agreement for the work is between the customer and the provider they choose.</p>

      <h2>For customers</h2>
      <p>Sending a request is free. Give a phone number you can be reached on; you will be asked to confirm it with a code. By sending a request you agree that the matched providers may contact you about it. Send requests only for work you actually want done. The same phone number can ask for the same service once in a set period.</p>
      <p>A review can be left only for a provider who took on your job, and should describe your own experience. The operator may hide a review that is abusive or unrelated to the job.</p>

      <h2>For providers</h2>
      <p>A provider account is approved by the operator. Leads are shared with up to three providers and are distributed in turn within each service, within the provider&rsquo;s service areas and its lead allowance. A plan sets the number of leads in a billing cycle of one month; top-up credits are used once the allowance is spent. Unused allowance does not carry over; unused credits do.</p>
      <p>A provider may report a lead as bad (for example a wrong number or a duplicate) within 14 days of receiving it. If the operator accepts the report, one lead credit is returned. Customer details may be used only to respond to that customer&rsquo;s request.</p>
      <p><em>Prices, refunds, cancellation and tax terms are for the owner to state here.</em></p>

      <h2>Availability</h2>
      <p>The service is provided as it is. A request may not be matched when no provider covers the area or has allowance left; in that case the request is kept for the operator to follow up.</p>

      <h2>Liability, governing law and contact</h2>
      <p><em>To be completed by the owner&rsquo;s lawyer: the legal entity that runs the service, its address and contact details, limits of liability, and the governing law.</em></p>
    </Legal>
  )
}
