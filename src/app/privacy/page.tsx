// src/app/privacy/page.tsx
import type { Metadata } from 'next'
import Legal from '@/components/Legal'

export const metadata: Metadata = { title: 'Privacy notice (draft)' }

export default function PrivacyPage() {
  return (
    <Legal title="Privacy notice">
      <h2>What we collect from customers</h2>
      <p>When you send a request we store what you type into the form: your name, phone number, city, pincode if you give one, the service you chose, when you need it and the size of the job if you say, and your description of the work. We also store the time of the request and whether your phone number was confirmed with a one-time code.</p>
      <p>Customers do not have accounts. We do not ask for an email address, a postal address or payment details from customers.</p>

      <h2>Who sees it</h2>
      <p>Your request, including your name and phone number, is shown to the providers it is assigned to (at most three) and to the operator of this service. It is sent to those providers by email and, where the operator has enabled them, by text message or WhatsApp. It is not shown to other providers or published.</p>
      <p>If you leave a review, your first name and the initial of your last name, your rating and your comment are published on the provider&rsquo;s profile.</p>

      <h2>One-time codes and spam checks</h2>
      <p>To confirm your phone number we send it a code by text message through a messaging gateway chosen by the operator. We keep a scrambled copy of the code for ten minutes. To limit abuse we count requests per network address and per phone number for up to a day, and we check the text of a request for signs of spam.</p>

      <h2>What we collect from providers</h2>
      <p>The business name, city, service areas, description, contact email and phone, the sign-in email and a one-way hash of the password (never the password itself), the status and private notes a provider records on its leads, reports of bad leads, and a record of plan and top-up payments. Card details are entered on the payment provider&rsquo;s own page and never reach this service.</p>

      <h2>Cookies</h2>
      <p>One cookie, set only when a provider or the operator signs in, keeps them signed in for up to seven days. There are no advertising or analytics cookies. Fonts are loaded from Google Fonts, which receives your network address when the page loads.</p>

      <h2>How long we keep it</h2>
      <p>The software does not delete requests automatically. <em>The owner must decide and state a retention period here.</em></p>

      <h2>Your choices</h2>
      <p>You can ask for a copy of your request or for it to be corrected or deleted. <em>The owner must add the contact address for such requests here.</em></p>
    </Legal>
  )
}
